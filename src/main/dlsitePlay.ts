import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { app, net, session } from 'electron';
import type { MediaViewerPayload, PlayMediaKind, PlayTreeNode, PlayWorkContentResult } from '../shared/types';
import { getSettings, getWork, saveSettings } from './db';
import { ensureDlsitePlaySession } from './dlsite';

const playCookieCache = new Map<string, { cookie: string; workId: string; ts: number }>();
const playWorkTreeCache = new Map<string, { result: PlayWorkContentResult; ts: number }>();
const playWorkInFlight = new Map<string, Promise<PlayWorkContentResult>>();
const playSignRefreshInFlight = new Map<string, Promise<string>>();

const PLAY_SIGN_TIMEOUT_MS = 12_000;
const PLAY_TREE_TIMEOUT_MS = 15_000;
const PLAY_CDN_MEDIA_TIMEOUT_MS = 20_000;
const PLAY_TREE_CACHE_TTL_MS = 15 * 60 * 1000;

export function clearPlayRuntimeCaches(): void {
  playCookieCache.clear();
  playWorkTreeCache.clear();
  playWorkInFlight.clear();
  playSignRefreshInFlight.clear();
}

const localPlayToken = crypto.randomBytes(16).toString('hex');
const localVideoSessions = new Map<string, MediaViewerPayload>();
const localVideoAllowedPaths = new Set<string>();
let localPlayServer: http.Server | null = null;
let localPlayPort = 0;

function inferMimeFromName(nameOrUrl: string): string {
  const clean = nameOrUrl.split('?')[0].toLowerCase();
  if (clean.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (clean.endsWith('.mp4') || clean.endsWith('.m4v')) return 'video/mp4';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.mov')) return 'video/quicktime';
  if (clean.endsWith('.mkv')) return 'video/x-matroska';
  if (clean.endsWith('.avi')) return 'video/x-msvideo';
  if (clean.endsWith('.wmv')) return 'video/x-ms-wmv';
  if (clean.endsWith('.ts') || clean.endsWith('.m2ts')) return 'video/mp2t';
  if (clean.endsWith('.mpg') || clean.endsWith('.mpeg')) return 'video/mpeg';
  if (clean.endsWith('.pdf')) return 'application/pdf';
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.endsWith('.wav')) return 'audio/wav';
  if (clean.endsWith('.flac')) return 'audio/flac';
  if (clean.endsWith('.m4a')) return 'audio/mp4';
  if (clean.endsWith('.ogg')) return 'audio/ogg';
  if (clean.endsWith('.aac')) return 'audio/aac';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.bmp')) return 'image/bmp';
  if (clean.endsWith('.opus')) return 'audio/opus';
  if (clean.endsWith('.txt') || clean.endsWith('.lrc') || clean.endsWith('.srt') || clean.endsWith('.vtt') || clean.endsWith('.md')) {
    return 'text/plain; charset=utf-8';
  }
  if (clean.endsWith('.html') || clean.endsWith('.htm')) return 'text/html; charset=utf-8';
  return '';
}

function unwrapProxyUrl(mediaUrl: string): { targetUrl: string; fileName: string; localPath?: string } {
  if (mediaUrl.startsWith('dlsite-play://')) {
    try {
      const u = new URL(mediaUrl);
      if (u.hostname === 'local-file') {
        const localPath = u.searchParams.get('path') || '';
        return {
          targetUrl: '',
          fileName: localPath ? path.basename(localPath) : '',
          localPath
        };
      }
      return {
        targetUrl: u.searchParams.get('url') || '',
        fileName: u.searchParams.get('name') || ''
      };
    } catch {
      return { targetUrl: '', fileName: '' };
    }
  }
  return { targetUrl: mediaUrl, fileName: '' };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function rewriteM3u8Playlist(rawText: string, playlistUrl: string, token: string): string {
  const wrapUrl = (ref: string): string => {
    try {
      const abs = new URL(ref, playlistUrl).href;
      const baseName = abs.split('?')[0].split('/').pop() || 'seg.ts';
      return `/stream?token=${encodeURIComponent(token)}&url=${encodeURIComponent(abs)}&name=${encodeURIComponent(baseName)}`;
    } catch {
      return ref;
    }
  };

  return rawText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${wrapUrl(uri)}"`);
      }
      return wrapUrl(trimmed);
    })
    .join('\n');
}

function resolveHlsJsPath(): string {
  const candidates = [
    path.join(process.cwd(), 'node_modules', 'hls.js', 'dist', 'hls.min.js'),
    path.join(app.getAppPath(), 'node_modules', 'hls.js', 'dist', 'hls.min.js'),
    path.join(__dirname, '../../node_modules/hls.js/dist/hls.min.js')
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

function normalizeVideoQualityPref(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'auto' || s === 'highest') return s;
  if (/^\d{3,4}$/.test(s)) return s;
  return 'highest';
}

function normalizeVideoUpscalePref(raw: unknown): 'off' | 'anime' | 'anime_strong' | 'cas' {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'anime' || s === 'anime_strong' || s === 'cas') return s;
  return 'off';
}

function buildLocalVideoPlayerHtml(payload: MediaViewerPayload, token: string): string {
  const settings = getSettings();
  const qualityPref = normalizeVideoQualityPref(settings.videoQualityPref);
  const upscalePref = normalizeVideoUpscalePref(settings.videoUpscalePref);
  const savedVolume =
    typeof settings.videoVolume === 'number' && Number.isFinite(settings.videoVolume)
      ? Math.max(0, Math.min(2, settings.videoVolume))
      : 1;

  // Compute clean folder labels for each video item (strip common top-level wrapper folder when multiple folders exist)
  const rawDirParts = payload.items.map((item) => {
    const norm = String(item.path || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '');
    const segs = norm.split('/').filter(Boolean);
    return segs.length > 1 ? segs.slice(0, -1) : [];
  });
  let commonPrefixLen = 0;
  if (rawDirParts.length > 1 && rawDirParts.every((p) => p.length > 0)) {
    const minLen = Math.min(...rawDirParts.map((p) => p.length));
    for (let d = 0; d < minLen; d++) {
      const firstSeg = rawDirParts[0][d];
      if (rawDirParts.every((p) => p[d] === firstSeg)) {
        commonPrefixLen = d + 1;
      } else {
        break;
      }
    }
    // Avoid stripping away the only folder name if every single video is in the exact same folder
    if (rawDirParts.every((p) => p.length === commonPrefixLen)) {
      commonPrefixLen = Math.max(0, commonPrefixLen - 1);
    }
  }

  const items = payload.items.map((item, i) => {
    const { targetUrl, fileName, localPath } = unwrapProxyUrl(item.mediaUrl || '');
    const effectiveName = fileName || item.name || 'video.mp4';
    const trimmedDirs = rawDirParts[i].slice(commonPrefixLen);
    const folder = trimmedDirs.length > 0 ? trimmedDirs.join(' / ') : '默认目录';
    if (localPath) {
      localVideoAllowedPaths.add(path.resolve(localPath));
      const streamUrl = `/local-stream?token=${encodeURIComponent(token)}&path=${encodeURIComponent(path.resolve(localPath))}`;
      return { name: item.name, folder, streamUrl, isHls: false };
    }
    const isHls = /\.m3u8(?:$|\?)/i.test(targetUrl) || /\.m3u8$/i.test(item.optimizedName || '');
    const streamUrl = `/stream?token=${encodeURIComponent(token)}&url=${encodeURIComponent(targetUrl)}&name=${encodeURIComponent(effectiveName)}`;
    return { name: item.name, folder, streamUrl, isHls };
  });
  const initIdx = Math.max(0, Math.min(items.length - 1, payload.initialIndex || 0));
  const dataJson = JSON.stringify({
    workTitle: payload.workTitle || payload.workId,
    items,
    initialIndex: initIdx,
    initialTimeSec:
      typeof payload.initialTimeSec === 'number' &&
      Number.isFinite(payload.initialTimeSec) &&
      payload.initialTimeSec > 0
        ? payload.initialTimeSec
        : 0,
    qualityPref,
    upscalePref,
    volume: savedVolume
  }).replace(/</g, '\\u003c');
  const tokenJson = JSON.stringify(token).replace(/</g, '\\u003c');

  const initialTitle = items[initIdx]?.name || payload.workTitle || payload.workId;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="color-scheme" content="dark" />
<meta name="theme-color" content="#0a0c10" />
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%231890ff'/%3E%3Cpolygon points='12,9 24,16 12,23' fill='%23fff'/%3E%3C/svg%3E" />
<title>${escapeHtml(initialTitle)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
  html, body {
    width: 100%;
    height: 100%;
    background: #000;
    color: #eef2f7;
    font-family: "Segoe UI", "Microsoft YaHei UI", -apple-system, BlinkMacSystemFont, sans-serif;
    overflow: clip;
  }
  .player-root {
    position: relative;
    width: 100%;
    height: 100%;
    background: #000;
    overflow: clip;
  }
  .player-root.hide-cursor .stage,
  .player-root.hide-cursor video {
    cursor: none;
  }
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #000;
    overflow: clip;
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #000;
    outline: none;
  }
  .upscale-canvas {
    position: absolute;
    display: none;
    pointer-events: none;
    z-index: 2;
    background: #000;
  }

  /* Floating Top Title Bar (Frameless Hover Mode & Fullscreen Mode) */
  .top-overlay {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 46px;
    z-index: 36;
    padding: 0 10px 0 16px;
    display: none;
    align-items: center;
    justify-content: flex-end;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0.34) 68%, rgba(0, 0, 0, 0) 100%);
    opacity: 1;
    transform: translateY(0);
    transition: opacity 0.22s ease, transform 0.22s ease;
    pointer-events: auto;
    cursor: default;
  }
  .player-root.is-frameless .top-overlay,
  .player-root.is-fullscreen .top-overlay {
    display: flex;
  }
  .player-root.chrome-hidden .top-overlay {
    opacity: 0;
    transform: translateY(-8px);
    pointer-events: none;
  }
  .top-ep {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    max-width: calc(100% - 320px);
    font-size: 13.5px;
    font-weight: 600;
    color: #f8fafc;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: center;
    text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
    pointer-events: none;
  }
  .player-root.is-fullscreen .top-ep {
    max-width: 82vw;
  }
  .win-controls {
    display: none;
    align-items: center;
    gap: 2px;
    z-index: 2;
  }
  .player-root.is-frameless:not(.is-fullscreen) .win-controls {
    display: inline-flex;
  }
  .win-btn {
    width: 34px;
    height: 30px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #e2e8f0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }
  .win-btn:hover {
    background: rgba(255, 255, 255, 0.14);
    color: #ffffff;
  }
  .win-btn.active {
    color: #38a3ff;
    background: rgba(24, 144, 255, 0.18);
  }
  .win-btn.close:hover {
    background: #e81123;
    color: #ffffff;
  }

  /* 8-Direction Invisible Resize Handles for Frameless Window */
  .resize-handle {
    position: absolute;
    z-index: 48;
    display: none;
  }
  .player-root.is-frameless:not(.is-maximized):not(.is-fullscreen) .resize-handle {
    display: block;
  }
  .rh-t { top: 0; left: 10px; right: 10px; height: 5px; cursor: ns-resize; }
  .rh-b { bottom: 0; left: 10px; right: 10px; height: 5px; cursor: ns-resize; }
  .rh-l { left: 0; top: 10px; bottom: 10px; width: 5px; cursor: ew-resize; }
  .rh-r { right: 0; top: 10px; bottom: 10px; width: 5px; cursor: ew-resize; }
  .rh-tl { top: 0; left: 0; width: 10px; height: 10px; cursor: nwse-resize; z-index: 49; }
  .rh-tr { top: 0; right: 0; width: 10px; height: 10px; cursor: nesw-resize; z-index: 49; }
  .rh-bl { bottom: 0; left: 0; width: 10px; height: 10px; cursor: nesw-resize; z-index: 49; }
  .rh-br { bottom: 0; right: 0; width: 10px; height: 10px; cursor: nwse-resize; z-index: 49; }

  /* Center Spinner, Pause Indicator & OSD Toast */
  .center-spinner {
    position: absolute;
    inset: 0;
    margin: auto;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 3px solid rgba(255, 255, 255, 0.18);
    border-top-color: #1890ff;
    animation: spin 0.75s linear infinite;
    display: none;
    pointer-events: none;
    z-index: 15;
  }
  .center-spinner.show { display: block; }
  @keyframes spin { to { transform: rotate(360deg); } }

  .center-osd {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%) scale(0.96);
    padding: 10px 20px;
    border-radius: 10px;
    background: rgba(12, 16, 24, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(8px);
    color: #f8fafc;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.2px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.18s ease, transform 0.18s ease;
    z-index: 25;
    white-space: nowrap;
  }
  .center-osd.show {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }

  .err-banner {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    max-width: min(520px, 88vw);
    padding: 14px 20px;
    border-radius: 10px;
    background: rgba(127, 29, 29, 0.92);
    border: 1px solid rgba(248, 113, 113, 0.4);
    color: #fee2e2;
    font-size: 13px;
    line-height: 1.5;
    text-align: center;
    display: none;
    z-index: 26;
  }

  /* Right-Edge Floating Tab to Pop Out Playlist */
  .drawer-edge-btn {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    z-index: 49;
    width: 24px;
    height: 68px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-right: none;
    border-radius: 10px 0 0 10px;
    background: rgba(15, 20, 30, 0.72);
    backdrop-filter: blur(6px);
    color: rgba(241, 245, 249, 0.85);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0.88;
    transition: opacity 0.2s ease, background-color 0.15s ease, width 0.15s ease, right 0.22s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .drawer-edge-btn:hover {
    background: rgba(24, 144, 255, 0.82);
    color: #fff;
    width: 28px;
  }
  .player-root.chrome-hidden .drawer-edge-btn {
    opacity: 0;
    pointer-events: none;
  }
  .player-root.drawer-open .drawer-edge-btn {
    right: 244px;
    opacity: 0.92;
    pointer-events: auto;
  }

  /* Right Slide-out Episode Drawer */
  .playlist-drawer {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 244px;
    z-index: 38;
    background: rgba(8, 10, 15, 0.6);
    backdrop-filter: blur(8px);
    border-left: 1px solid rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    transform: translateX(100%);
    transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
    box-shadow: -8px 0 24px rgba(0, 0, 0, 0.36);
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.72);
  }
  .player-root.drawer-open .playlist-drawer {
    transform: translateX(0);
  }
  .drawer-head {
    height: 46px;
    padding: 0 10px 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    flex-shrink: 0;
  }
  .drawer-title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 700;
    color: #f8fafc;
  }
  .drawer-count {
    font-size: 11.5px;
    font-weight: 600;
    color: #94a3b8;
    font-variant-numeric: tabular-nums;
  }
  .drawer-close {
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #94a3b8;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }
  .drawer-close:hover {
    background: rgba(255, 255, 255, 0.1);
    color: #fff;
  }
  .drawer-folder-wrap {
    padding: 8px 10px 4px;
    flex-shrink: 0;
    display: none;
  }
  .drawer-folder-wrap.show { display: block; }
  .drawer-folder-select {
    width: 100%;
    height: 32px;
    padding: 0 26px 0 9px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background-color: rgba(255, 255, 255, 0.08);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 9px center;
    appearance: none;
    -webkit-appearance: none;
    color: #f1f5f9;
    font-size: 12px;
    font-weight: 600;
    outline: none;
    cursor: pointer;
    text-overflow: ellipsis;
  }
  .drawer-folder-select:hover {
    border-color: rgba(255, 255, 255, 0.28);
    background-color: rgba(255, 255, 255, 0.12);
  }
  .drawer-folder-select:focus {
    border-color: rgba(24, 144, 255, 0.78);
  }
  .drawer-folder-select option {
    background: #141923;
    color: #f1f5f9;
  }
  .drawer-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .drawer-list::-webkit-scrollbar { width: 10px; }
  .drawer-list::-webkit-scrollbar-track { background: transparent; }
  .drawer-list::-webkit-scrollbar-thumb {
    background: rgba(148, 163, 184, 0.35);
    border-radius: 999px;
    border: 2px solid transparent;
    background-clip: content-box;
    min-height: 36px;
  }
  .drawer-list::-webkit-scrollbar-thumb:hover {
    background: rgba(148, 163, 184, 0.65);
    background-clip: content-box;
  }
  .ep-item {
    position: relative;
    width: 100%;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: #e2e8f0;
    padding: 7px 10px 7px 11px;
    display: flex;
    align-items: center;
    gap: 7px;
    text-align: left;
    cursor: pointer;
    min-width: 0;
    transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
  }
  .ep-item:hover {
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
  }
  .ep-item.active {
    background: rgba(24, 144, 255, 0.26);
    border-color: rgba(56, 163, 255, 0.55);
    color: #fff;
  }
  .ep-item.active::before {
    content: "";
    position: absolute;
    left: 0;
    top: 6px;
    bottom: 6px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: #1890ff;
  }
  .ep-num {
    font-size: 11px;
    font-weight: 700;
    color: #64748b;
    font-variant-numeric: tabular-nums;
    min-width: 19px;
    flex-shrink: 0;
  }
  .ep-item.active .ep-num { color: #38a3ff; }
  .ep-name {
    font-size: 11.5px;
    line-height: 1.35;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }

  /* Subtitle Overlay */
  .sub-overlay {
    position: absolute;
    left: 5%;
    right: 5%;
    bottom: 12%;
    z-index: 16;
    display: flex;
    justify-content: center;
    pointer-events: none;
    text-align: center;
  }
  .sub-text {
    display: none;
    max-width: 92%;
    padding: 3px 10px;
    border-radius: 4px;
    color: #ffffff;
    font-size: 24px;
    font-weight: 600;
    line-height: 1.4;
    white-space: pre-wrap;
    text-shadow: 0 2px 6px rgba(0, 0, 0, 0.92), 0 0 2px rgba(0, 0, 0, 0.95);
  }
  .sub-text.show { display: inline-block; }

  /* Screen Lock Floating Unlock Button */
  .lock-float-btn {
    position: absolute;
    left: 22px;
    bottom: 26px;
    z-index: 46;
    width: 44px;
    height: 44px;
    border: none;
    border-radius: 50%;
    background: rgba(15, 20, 30, 0.68);
    backdrop-filter: blur(8px);
    color: #60b8ff;
    display: none;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.48);
    transition: opacity 0.22s ease, transform 0.14s ease, background-color 0.14s ease;
  }
  .lock-float-btn:hover {
    background: rgba(24, 144, 255, 0.85);
    color: #ffffff;
    transform: scale(1.06);
  }
  .player-root.ui-locked .lock-float-btn {
    display: inline-flex;
  }
  .player-root.ui-locked.chrome-hidden .lock-float-btn {
    opacity: 0;
    pointer-events: none;
  }
  .player-root.ui-locked .top-overlay,
  .player-root.ui-locked .bottom-overlay,
  .player-root.ui-locked .drawer-edge-btn,
  .player-root.ui-locked .playlist-drawer {
    opacity: 0 !important;
    pointer-events: none !important;
  }

  /* Compact Frosted Settings Panel (Unified Borderless Style) */
  .settings-panel {
    position: absolute;
    right: 22px;
    bottom: 80px;
    z-index: 44;
    width: 388px;
    max-width: calc(100vw - 28px);
    height: 304px;
    max-height: calc(100vh - 130px);
    border-radius: 10px;
    background: rgba(12, 16, 24, 0.78);
    backdrop-filter: blur(14px);
    box-shadow: 0 14px 38px rgba(0, 0, 0, 0.62);
    display: flex;
    overflow: hidden;
    opacity: 0;
    transform: translateY(8px) scale(0.98);
    pointer-events: none;
    transition: opacity 0.16s ease, transform 0.16s ease;
  }
  .settings-panel.open {
    opacity: 1;
    transform: translateY(0) scale(1);
    pointer-events: auto;
  }
  .sp-nav {
    width: 78px;
    background: rgba(8, 11, 18, 0.56);
    padding: 36px 6px 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex-shrink: 0;
  }
  .sp-tab {
    position: relative;
    width: 100%;
    height: 36px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #94a3b8;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.14s ease, color 0.14s ease;
  }
  .sp-tab:hover {
    color: #f8fafc;
    background: rgba(255, 255, 255, 0.08);
  }
  .sp-tab.active {
    background: rgba(24, 144, 255, 0.24);
    color: #60b8ff;
  }
  .sp-tab.active::before {
    content: "";
    position: absolute;
    left: 0;
    top: 7px;
    bottom: 7px;
    width: 3px;
    border-radius: 0 3px 3px 0;
    background: #1890ff;
  }
  .sp-body {
    position: relative;
    flex: 1;
    min-width: 0;
    padding: 15px 16px 36px;
    overflow-y: auto;
  }
  .sp-close {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #94a3b8;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .sp-close:hover {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.1);
  }
  .sp-pane {
    display: none;
    flex-direction: column;
    gap: 12px;
  }
  .sp-pane.active { display: flex; }
  .sp-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .sp-label {
    font-size: 12px;
    font-weight: 700;
    color: #cbd5e1;
  }
  .sp-row {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .sp-select {
    height: 26px;
    padding: 0 22px 0 8px;
    border-radius: 6px;
    border: none;
    background-color: rgba(255, 255, 255, 0.09);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 7px center;
    appearance: none;
    -webkit-appearance: none;
    color: #e2e8f0;
    font-size: 11.5px;
    outline: none;
    cursor: pointer;
  }
  .sp-select:hover { background-color: rgba(255, 255, 255, 0.14); }
  .sp-select option { background: #121620; color: #f1f5f9; }
  .sp-btn {
    height: 26px;
    padding: 0 10px;
    border-radius: 6px;
    border: none;
    background: rgba(255, 255, 255, 0.09);
    color: #e2e8f0;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 0.14s ease, color 0.14s ease;
  }
  .sp-btn:hover {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.16);
  }
  .sp-btn.active {
    color: #60b8ff;
    background: rgba(24, 144, 255, 0.26);
  }
  .sp-step-btn {
    width: 24px;
    height: 24px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .sp-num-input {
    width: 48px;
    height: 24px;
    border-radius: 6px;
    border: none;
    background: rgba(255, 255, 255, 0.09);
    color: #f1f5f9;
    text-align: center;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    outline: none;
  }
  .sp-num-input:focus { background: rgba(255, 255, 255, 0.15); }
  .sp-check-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: #cbd5e1;
    cursor: pointer;
  }
  .sp-check-label input {
    accent-color: #1890ff;
    width: 13px;
    height: 13px;
    cursor: pointer;
  }
  .sp-radio-grid {
    display: grid;
    grid-template-columns: repeat(3, auto);
    gap: 8px 12px;
    align-items: center;
  }
  .sp-radio-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    color: #cbd5e1;
    cursor: pointer;
    white-space: nowrap;
  }
  .sp-radio-item input {
    accent-color: #1890ff;
    width: 13px;
    height: 13px;
    cursor: pointer;
  }
  .sp-slider-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    color: #94a3b8;
  }
  .sp-range {
    flex: 1;
    accent-color: #1890ff;
    height: 4px;
    cursor: pointer;
  }
  .sp-switch-row {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: #cbd5e1;
  }
  .sp-switch {
    position: relative;
    width: 34px;
    height: 18px;
    border-radius: 999px;
    border: none;
    background: rgba(255, 255, 255, 0.22);
    cursor: pointer;
    transition: background-color 0.16s ease;
    padding: 0;
  }
  .sp-switch::after {
    content: "";
    position: absolute;
    left: 2px;
    top: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #ffffff;
    transition: transform 0.16s ease;
  }
  .sp-switch.on {
    background: #1890ff;
  }
  .sp-switch.on::after {
    transform: translateX(16px);
  }
  .sp-color-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
    color: #cbd5e1;
  }
  .sp-color-val {
    font-variant-numeric: tabular-nums;
    color: #94a3b8;
    min-width: 24px;
    text-align: right;
  }
  .sp-reset-btn {
    position: absolute;
    right: 12px;
    bottom: 8px;
    border: none;
    background: transparent;
    color: #94a3b8;
    font-size: 11.5px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    padding: 4px 7px;
    border-radius: 6px;
  }
  .sp-reset-btn:hover {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.08);
  }

  /* Bottom Thunder-style Control Bar (Borderless Clean Style) */
  .bottom-overlay {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 24;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(6, 9, 14, 0.72) 24%, rgba(6, 8, 13, 0.94) 100%);
    padding-top: 16px;
    padding-bottom: 4px;
    opacity: 1;
    transform: translateY(0);
    transition: opacity 0.22s ease, transform 0.22s ease;
  }
  .player-root.chrome-hidden .bottom-overlay {
    opacity: 0;
    transform: translateY(10px);
    pointer-events: none;
  }

  /* Full-width Progress Bar */
  .progress-wrap {
    position: relative;
    width: 100%;
    height: 18px;
    display: flex;
    align-items: center;
    cursor: pointer;
    padding: 0;
  }
  .progress-track {
    position: relative;
    width: 100%;
    height: 4.5px;
    background: rgba(255, 255, 255, 0.22);
    transition: height 0.14s ease;
  }
  .progress-wrap:hover .progress-track,
  .progress-wrap.dragging .progress-track {
    height: 6.5px;
  }
  .progress-buffered {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 0%;
    background: rgba(255, 255, 255, 0.36);
    pointer-events: none;
  }
  .progress-played {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 0%;
    background: linear-gradient(90deg, #1677ff 0%, #38bdf8 100%);
    box-shadow: 0 0 10px rgba(24, 144, 255, 0.52);
    pointer-events: none;
  }
  .progress-thumb {
    position: absolute;
    top: 50%;
    left: 0%;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 0 0 4px rgba(24, 144, 255, 0.46), 0 2px 6px rgba(0, 0, 0, 0.65);
    transform: translate(-50%, -50%) scale(0.94);
    transition: transform 0.14s ease, box-shadow 0.14s ease;
    pointer-events: none;
  }
  .progress-wrap:hover .progress-thumb,
  .progress-wrap.dragging .progress-thumb {
    transform: translate(-50%, -50%) scale(1.15);
    box-shadow: 0 0 0 5px rgba(56, 189, 248, 0.54), 0 2px 8px rgba(0, 0, 0, 0.78);
  }
  .progress-tooltip {
    position: absolute;
    bottom: 24px;
    left: 0;
    transform: translateX(-50%);
    padding: 4px 10px;
    border-radius: 6px;
    background: rgba(14, 18, 28, 0.92);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.5);
    color: #f8fafc;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.12s ease;
  }
  .progress-tooltip::after {
    content: "";
    position: absolute;
    left: 50%;
    top: 100%;
    transform: translateX(-50%);
    border: 5px solid transparent;
    border-top-color: rgba(14, 18, 28, 0.92);
  }
  .progress-wrap:hover .progress-tooltip,
  .progress-wrap.dragging .progress-tooltip {
    opacity: 1;
  }

  /* 3-Section Controls Row (Clean & Borderless) */
  .controls-row {
    position: relative;
    height: 64px;
    padding: 0 26px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .ctrl-left {
    display: flex;
    align-items: center;
    min-width: 158px;
    z-index: 2;
  }
  .time-display {
    font-size: 14px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: #9ca3af;
    letter-spacing: 0.3px;
    white-space: nowrap;
  }
  .time-display .time-cur {
    color: #f1f5f9;
  }

  .ctrl-center {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    gap: 14px;
    z-index: 2;
  }
  .icon-btn {
    border: none;
    background: transparent;
    color: #e2e8f0;
    width: 38px;
    height: 38px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: color 0.14s ease, background-color 0.14s ease, transform 0.12s ease, filter 0.14s ease;
  }
  .icon-btn:hover:not(:disabled) {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.08);
  }
  .icon-btn:active:not(:disabled) {
    transform: scale(0.92);
  }
  .icon-btn:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
  .icon-btn.play-main {
    width: 46px;
    height: 46px;
    border-radius: 50%;
    color: #ffffff;
    background: transparent;
  }
  .icon-btn.play-main:hover {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.1);
    filter: drop-shadow(0 0 10px rgba(56, 189, 248, 0.65));
    transform: scale(1.06);
  }
  .icon-btn.play-main:active {
    transform: scale(0.94);
  }
  .icon-btn.active {
    color: #38a3ff;
    background: rgba(24, 144, 255, 0.16);
  }

  /* Volume Group (0-200%, Borderless) */
  .vol-group {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: 6px;
  }
  .vol-slider-wrap {
    position: relative;
    width: 108px;
    height: 24px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }
  .vol-track {
    position: relative;
    width: 100%;
    height: 4.5px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.24);
  }
  .vol-mark-100 {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 2px;
    height: 8px;
    border-radius: 1px;
    background: rgba(255, 255, 255, 0.42);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
  .vol-fill {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 50%;
    border-radius: 999px;
    background: linear-gradient(90deg, #1677ff 0%, #38bdf8 100%);
  }
  .vol-fill.boost {
    background: linear-gradient(90deg, #1677ff 0%, #38bdf8 55%, #f59e0b 100%);
  }
  .vol-thumb {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 0 0 3.5px rgba(24, 144, 255, 0.45);
    transform: translate(-50%, -50%);
    transition: transform 0.12s ease;
  }
  .vol-slider-wrap:hover .vol-thumb {
    transform: translate(-50%, -50%) scale(1.16);
  }
  .vol-pct {
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: #94a3b8;
    min-width: 36px;
    cursor: pointer;
    transition: color 0.14s ease;
  }
  .vol-pct:hover { color: #ffffff; }
  .vol-pct.boost { color: #fbbf24; }

  /* Right Controls (Borderless Clean Text & Icons) */
  .ctrl-right {
    display: flex;
    align-items: center;
    gap: 6px;
    z-index: 3;
  }
  .menu-anchor {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .pill-btn {
    height: 32px;
    padding: 0 11px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: #d1d5db;
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.14s ease, background-color 0.14s ease;
  }
  .pill-btn:hover {
    color: #ffffff;
    background: rgba(255, 255, 255, 0.1);
  }
  .pill-btn.accent {
    color: #5eb5ff;
    background: rgba(24, 144, 255, 0.14);
  }
  .pill-btn.accent:hover {
    color: #8ccaff;
    background: rgba(24, 144, 255, 0.24);
  }

  /* Popover Menus (Quality & Speed) */
  .pop-menu {
    position: absolute;
    bottom: calc(100% + 12px);
    left: 50%;
    transform: translateX(-50%) translateY(6px);
    min-width: 132px;
    padding: 6px;
    border-radius: 10px;
    background: rgba(18, 22, 32, 0.96);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(12px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.15s ease, transform 0.15s ease;
    z-index: 40;
  }
  .pop-menu.open {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
    pointer-events: auto;
  }
  .pop-menu-title {
    padding: 4px 10px 6px;
    font-size: 11px;
    font-weight: 600;
    color: #64748b;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    margin-bottom: 4px;
    white-space: nowrap;
  }
  .pop-sep {
    height: 1px;
    margin: 4px 6px;
    background: rgba(255, 255, 255, 0.08);
  }
  .pop-item {
    width: 100%;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #d1d5db;
    padding: 7px 10px;
    font-size: 12.5px;
    font-weight: 500;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 0.12s ease, color 0.12s ease;
  }
  .pop-item:hover {
    background: rgba(255, 255, 255, 0.09);
    color: #ffffff;
  }
  .pop-item.selected {
    color: #38a3ff;
    font-weight: 700;
    background: rgba(24, 144, 255, 0.14);
  }
  .pop-item-sub {
    font-size: 11px;
    color: #94a3b8;
    font-weight: 500;
  }
  .pop-check {
    font-size: 12px;
    color: #38a3ff;
    min-width: 14px;
    text-align: right;
  }

  @media (max-width: 1180px) {
    .controls-row {
      height: 60px;
      padding: 0 14px;
      gap: 8px;
    }
    .ctrl-left { min-width: auto; }
    .ctrl-center {
      position: static;
      transform: none;
      gap: 6px;
    }
    .vol-group { margin-left: 2px; gap: 6px; }
    .vol-slider-wrap { width: 72px; }
    .ctrl-right { gap: 3px; }
    .pill-btn { height: 29px; padding: 0 8px; font-size: 12px; }
    .icon-btn { width: 34px; height: 34px; }
    .icon-btn.play-main { width: 40px; height: 40px; }
  }
  @media (max-width: 860px) {
    .controls-row { height: 54px; padding: 0 10px; gap: 4px; }
    .time-display { font-size: 11.5px; }
    .vol-slider-wrap, .vol-pct { display: none; }
    .pill-btn { padding: 0 6px; height: 26px; font-size: 11.5px; }
    .ctrl-center { gap: 2px; }
    .ctrl-right { gap: 2px; }
    .icon-btn { width: 30px; height: 30px; }
    .icon-btn.play-main { width: 36px; height: 36px; }
  }
</style>
</head>
<body>
<div id="playerRoot" class="player-root">
  <!-- 8-Direction Frameless Resize Handles -->
  <div class="resize-handle rh-t" data-edge="top"></div>
  <div class="resize-handle rh-b" data-edge="bottom"></div>
  <div class="resize-handle rh-l" data-edge="left"></div>
  <div class="resize-handle rh-r" data-edge="right"></div>
  <div class="resize-handle rh-tl" data-edge="top-left"></div>
  <div class="resize-handle rh-tr" data-edge="top-right"></div>
  <div class="resize-handle rh-bl" data-edge="bottom-left"></div>
  <div class="resize-handle rh-br" data-edge="bottom-right"></div>

  <!-- Floating Centered Top Title Bar -->
  <div class="top-overlay" id="topOverlay">
    <span class="top-ep" id="epTitle"></span>
    <div class="win-controls" id="winControls">
      <button id="pinBtn" class="win-btn" type="button" title="置顶">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 17v5"></path>
          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>
        </svg>
      </button>
      <button id="minBtn" class="win-btn" type="button" title="最小化">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
      </button>
      <button id="maxBtn" class="win-btn" type="button" title="最大化">
        <svg id="maxIcon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="4" y="4" width="16" height="16" rx="1.5"></rect>
        </svg>
      </button>
      <button id="closeWinBtn" class="win-btn close" type="button" title="关闭">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="6" y1="6" x2="18" y2="18"></line>
          <line x1="18" y1="6" x2="6" y2="18"></line>
        </svg>
      </button>
    </div>
  </div>

  <!-- Video Stage -->
  <div class="stage" id="stage">
    <video id="vid" autoplay playsinline></video>
    <canvas id="upscaleCanvas" class="upscale-canvas"></canvas>
    <div id="subOverlay" class="sub-overlay"><span id="subText" class="sub-text"></span></div>
    <div id="spinner" class="center-spinner"></div>
    <div id="osd" class="center-osd"></div>
    <div id="errBox" class="err-banner"></div>
  </div>

  <!-- Screen Lock Floating Unlock Button -->
  <button id="unlockFloatBtn" class="lock-float-btn" type="button" title="解锁屏幕 (L)">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="4" y="11" width="16" height="10" rx="2"></rect>
      <path d="M8 11V7a4 4 0 0 1 8 0v4"></path>
    </svg>
  </button>

  <!-- Hidden File Inputs Fallback for Non-WebView2 Mode -->
  <input id="subFileInput" type="file" accept=".srt,.vtt,.ass,.ssa,.lrc" style="position:fixed;left:-9999px;top:-9999px;opacity:0" />
  <input id="audioFileInput" type="file" accept=".mp3,.wav,.flac,.m4a,.aac,.ogg,.opus" style="position:fixed;left:-9999px;top:-9999px;opacity:0" />

  <!-- Thunder-style Settings Panel -->
  <div id="settingsPanel" class="settings-panel" role="dialog" aria-label="播放设置">
    <div class="sp-nav">
      <button type="button" class="sp-tab active" data-tab="subtitle">字幕</button>
      <button type="button" class="sp-tab" data-tab="audio">声音</button>
      <button type="button" class="sp-tab" data-tab="video">画面</button>
      <button type="button" class="sp-tab" data-tab="color">色彩</button>
    </div>
    <div class="sp-body">
      <button id="spCloseBtn" class="sp-close" type="button" title="关闭">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>

      <!-- Tab 1: Subtitle -->
      <div class="sp-pane active" data-pane="subtitle">
        <div class="sp-group">
          <div class="sp-label">字幕选择</div>
          <div class="sp-row">
            <select id="spSubSelect" class="sp-select" style="flex:1;min-width:130px">
              <option value="">无外挂字幕</option>
            </select>
            <button id="spAddSubBtn" type="button" class="sp-btn">添加字幕</button>
          </div>
          <label class="sp-check-label">
            <input id="spSubHide" type="checkbox" />
            <span>隐藏字幕</span>
          </label>
        </div>

        <div class="sp-group">
          <div class="sp-label">字幕同步</div>
          <div class="sp-row">
            <button id="spSubSyncReset" type="button" class="sp-btn" style="min-width:56px">默认</button>
            <button id="spSubSyncMinus" type="button" class="sp-btn sp-step-btn">-</button>
            <input id="spSubSyncInput" type="number" step="0.5" value="0" class="sp-num-input" />
            <span style="font-size:11.5px;color:#94a3b8">秒</span>
            <button id="spSubSyncPlus" type="button" class="sp-btn sp-step-btn">+</button>
          </div>
        </div>

        <div class="sp-group">
          <div class="sp-label">字幕位置</div>
          <div class="sp-slider-row">
            <span>顶部</span>
            <input id="spSubPos" type="range" min="4" max="92" value="86" class="sp-range" />
            <span>底部</span>
          </div>
          <label class="sp-check-label">
            <input id="spSubOutside" type="checkbox" />
            <span>将字幕输出到画面范围以外</span>
          </label>
        </div>

        <div class="sp-group">
          <div class="sp-label">文字设置</div>
          <div class="sp-row">
            <select id="spSubFont" class="sp-select" style="flex:1">
              <option value="inherit">默认</option>
              <option value="'Microsoft YaHei UI', sans-serif">微软雅黑</option>
              <option value="SimHei, sans-serif">黑体</option>
              <option value="KaiTi, serif">楷体</option>
              <option value="FangSong, serif">仿宋</option>
            </select>
            <select id="spSubSize" class="sp-select" style="width:70px">
              <option value="16">16</option>
              <option value="20">20</option>
              <option value="24" selected>24</option>
              <option value="28">28</option>
              <option value="32">32</option>
              <option value="38">38</option>
              <option value="44">44</option>
            </select>
            <select id="spSubColor" class="sp-select" style="width:74px">
              <option value="#ffffff">白色</option>
              <option value="#fde047">黄色</option>
              <option value="#67e8f9">青色</option>
              <option value="#86efac">绿色</option>
              <option value="#f9a8d4">粉色</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Tab 2: Audio -->
      <div class="sp-pane" data-pane="audio">
        <div class="sp-group">
          <div class="sp-label">音轨选择</div>
          <div class="sp-row">
            <select id="spAudioTrackSelect" class="sp-select" style="flex:1;min-width:130px">
              <option value="main">原始视频音轨</option>
            </select>
            <button id="spAddAudioBtn" type="button" class="sp-btn">添加音轨</button>
          </div>
        </div>

        <div class="sp-group">
          <div class="sp-label">音轨同步</div>
          <div class="sp-row">
            <button id="spAudioSyncReset" type="button" class="sp-btn" style="min-width:56px">默认</button>
            <button id="spAudioSyncMinus" type="button" class="sp-btn sp-step-btn">-</button>
            <input id="spAudioSyncInput" type="number" step="0.1" value="0" class="sp-num-input" />
            <span style="font-size:11.5px;color:#94a3b8">秒</span>
            <button id="spAudioSyncPlus" type="button" class="sp-btn sp-step-btn">+</button>
          </div>
        </div>

        <div class="sp-group">
          <div class="sp-label">声道选择</div>
          <select id="spChannelSelect" class="sp-select" style="width:152px">
            <option value="original">原始声道</option>
            <option value="left">仅左声道</option>
            <option value="right">仅右声道</option>
            <option value="swap">左右互换</option>
          </select>
        </div>

        <div class="sp-group">
          <div class="sp-label">输出模式</div>
          <select id="spOutputMode" class="sp-select" style="width:152px">
            <option value="stereo">立体声</option>
            <option value="mono">单声道</option>
          </select>
        </div>

        <div class="sp-switch-row">
          <span>虚拟环绕声</span>
          <button id="spSurroundSwitch" type="button" class="sp-switch" aria-pressed="false"></button>
          <span id="spSurroundState" style="color:#9ca3af;font-size:12.5px">关</span>
        </div>
      </div>

      <!-- Tab 3: Video / Picture -->
      <div class="sp-pane" data-pane="video">
        <div class="sp-group">
          <div class="sp-label">画面比例</div>
          <div class="sp-radio-grid">
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="auto" checked /><span>原始比例</span></label>
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="4:3" /><span>4:3</span></label>
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="16:9" /><span>16:9</span></label>
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="2.35:1" /><span>2.35:1</span></label>
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="fill" /><span>铺满窗口</span></label>
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="21:9" /><span>21:9</span></label>
            <label class="sp-radio-item"><input type="radio" name="spAspect" value="sub_crop" /><span>字幕裁切</span></label>
          </div>
        </div>

        <div class="sp-group">
          <div class="sp-label">画面旋转</div>
          <div class="sp-row">
            <button id="spRotLeft" type="button" class="sp-btn" style="min-width:92px">向左旋转</button>
            <button id="spRotRight" type="button" class="sp-btn" style="min-width:92px">向右旋转</button>
          </div>
        </div>

        <div class="sp-group">
          <div class="sp-label">画面翻转</div>
          <div class="sp-row">
            <button id="spFlipH" type="button" class="sp-btn" style="min-width:92px">水平镜像</button>
            <button id="spFlipV" type="button" class="sp-btn" style="min-width:92px">垂直翻转</button>
          </div>
        </div>

        <div class="sp-switch-row">
          <span>画质增强</span>
          <button id="spEnhanceSwitch" type="button" class="sp-switch" aria-pressed="false"></button>
          <span id="spEnhanceState" style="color:#9ca3af;font-size:12.5px">关</span>
        </div>
      </div>

      <!-- Tab 4: Color -->
      <div class="sp-pane" data-pane="color">
        <div class="sp-label">画面均衡器</div>
        <div class="sp-group">
          <div class="sp-color-head"><span>亮度</span><span id="spBrightVal" class="sp-color-val">0</span></div>
          <input id="spBrightRange" type="range" min="-50" max="50" value="0" class="sp-range" />
        </div>
        <div class="sp-group">
          <div class="sp-color-head"><span>对比度</span><span id="spContrastVal" class="sp-color-val">0</span></div>
          <input id="spContrastRange" type="range" min="-50" max="50" value="0" class="sp-range" />
        </div>
        <div class="sp-group">
          <div class="sp-color-head"><span>饱和度</span><span id="spSatVal" class="sp-color-val">0</span></div>
          <input id="spSatRange" type="range" min="-50" max="50" value="0" class="sp-range" />
        </div>
      </div>

      <button id="spResetBtn" type="button" class="sp-reset-btn">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="1 4 1 10 7 10"></polyline>
          <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
        </svg>
        <span>重置</span>
      </button>
    </div>
  </div>

  <!-- Right-Edge Pull Tab -->
  <button id="drawerEdgeBtn" class="drawer-edge-btn" type="button" title="选集 (P)">
    <svg id="edgeArrowSvg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="15 18 9 12 15 6"></polyline>
    </svg>
  </button>

  <!-- Right Slide-Out Episode Drawer -->
  <aside id="playlistDrawer" class="playlist-drawer" aria-label="选集">
    <div class="drawer-head">
      <div class="drawer-title">
        <span>选集</span>
        <span class="drawer-count" id="drawerCount"></span>
      </div>
      <button id="drawerCloseBtn" class="drawer-close" type="button" title="关闭">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>
    </div>
    <div id="drawerFolderWrap" class="drawer-folder-wrap">
      <select id="drawerFolderSelect" class="drawer-folder-select" title="切换文件夹"></select>
    </div>
    <div id="drawerList" class="drawer-list"></div>
  </aside>

  <!-- Thunder-style Bottom Control Bar -->
  <div class="bottom-overlay" id="bottomOverlay">
    <div class="progress-wrap" id="progressWrap">
      <div class="progress-track">
        <div class="progress-buffered" id="progressBuffered"></div>
        <div class="progress-played" id="progressPlayed"></div>
        <div class="progress-thumb" id="progressThumb"></div>
      </div>
      <div class="progress-tooltip" id="progressTooltip">00:00:00</div>
    </div>

    <div class="controls-row">
      <div class="ctrl-left">
        <span class="time-display"><span class="time-cur" id="timeCur">00:00:00</span> / <span id="timeDur">00:00:00</span></span>
      </div>

      <div class="ctrl-center">
        <button id="stopBtn" class="icon-btn" type="button" title="停止">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <rect x="4" y="4" width="16" height="16" rx="2.2"></rect>
          </svg>
        </button>

        <button id="prevBtn" class="icon-btn" type="button" title="上一集 ([)">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
            <rect x="4" y="5" width="2.4" height="14" rx="1"></rect>
            <polygon points="19,5 8.5,12 19,19"></polygon>
          </svg>
        </button>

        <button id="playBtn" class="icon-btn play-main" type="button" title="播放 / 暂停 (Space)">
          <svg id="playIcon" width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="7,4 20,12 7,20"></polygon>
          </svg>
        </button>

        <button id="nextBtn" class="icon-btn" type="button" title="下一集 (])">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor">
            <polygon points="5,5 15.5,12 5,19"></polygon>
            <rect x="17.6" y="5" width="2.4" height="14" rx="1"></rect>
          </svg>
        </button>

        <div class="vol-group">
          <button id="muteBtn" class="icon-btn" type="button" title="静音 (M)">
            <svg id="volIcon" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <polygon points="3,9 8,9 14,4 14,20 8,15 3,15"></polygon>
              <path d="M17.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>
              <path d="M20 5.5a8.5 8.5 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>
            </svg>
          </button>
          <div class="vol-slider-wrap" id="volWrap" title="调节音量 (最高 200%)">
            <div class="vol-track">
              <div class="vol-mark-100"></div>
              <div class="vol-fill" id="volFill"></div>
              <div class="vol-thumb" id="volThumb"></div>
            </div>
          </div>
          <span id="volPct" class="vol-pct" title="双击恢复 100%">100%</span>
        </div>
      </div>

      <div class="ctrl-right">
        <div class="menu-anchor">
          <button id="upscaleBtn" class="pill-btn" type="button" title="本地超分">超分</button>
          <div id="upscaleMenu" class="pop-menu" style="min-width:118px"></div>
        </div>

        <div class="menu-anchor">
          <button id="qualityBtn" class="pill-btn accent" type="button" title="画质">
            <span id="qualityBtnText">最高画质</span>
          </button>
          <div id="qualityMenu" class="pop-menu"></div>
        </div>

        <div class="menu-anchor">
          <button id="speedBtn" class="pill-btn" type="button" title="倍速">倍速</button>
          <div id="speedMenu" class="pop-menu" style="min-width:94px"></div>
        </div>

        <button id="drawerBtn" class="icon-btn" type="button" title="选集 (P)">
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="4" y1="6" x2="20" y2="6"></line>
            <line x1="4" y1="12" x2="15" y2="12"></line>
            <line x1="4" y1="18" x2="15" y2="18"></line>
            <polygon points="18,12 22,15 18,18" fill="currentColor" stroke="none"></polygon>
          </svg>
        </button>

        <button id="settingsBtn" class="icon-btn" type="button" title="设置">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
        </button>

        <button id="lockBtn" class="icon-btn" type="button" title="锁定屏幕 (L)">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="4" y="11" width="16" height="10" rx="2"></rect>
            <path d="M8 11V7a4 4 0 0 1 8 0v4"></path>
          </svg>
        </button>

        <button id="fsBtn" class="icon-btn" type="button" title="全屏 (F)">
          <svg id="fsIcon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="4 9 4 4 9 4"></polyline>
            <polyline points="15 4 20 4 20 9"></polyline>
            <polyline points="20 15 20 20 15 20"></polyline>
            <polyline points="9 20 4 20 4 15"></polyline>
          </svg>
        </button>
      </div>
    </div>
  </div>
</div>

<script src="/hls.min.js?token=${encodeURIComponent(token)}"></script>
<script>
  const DATA = ${dataJson};
  const TOKEN = ${tokenJson};

  const root = document.getElementById('playerRoot');
  const stage = document.getElementById('stage');
  const vid = document.getElementById('vid');
  const upscaleCanvas = document.getElementById('upscaleCanvas');
  const epTitleEl = document.getElementById('epTitle');
  const pinBtn = document.getElementById('pinBtn');
  const minBtn = document.getElementById('minBtn');
  const maxBtn = document.getElementById('maxBtn');
  const maxIcon = document.getElementById('maxIcon');
  const closeWinBtn = document.getElementById('closeWinBtn');
  const spinner = document.getElementById('spinner');

  const hasWebViewHost = Boolean(window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function');
  if (hasWebViewHost) {
    root.classList.add('is-frameless');
  }
  function postHost(msg) {
    if (hasWebViewHost) {
      try { window.chrome.webview.postMessage(msg); } catch {}
    }
  }
  let hostFullscreen = false;
  function updateFullscreenUi(isFs) {
    root.classList.toggle('is-fullscreen', isFs);
    if (fsIcon) {
      fsIcon.innerHTML = isFs
        ? '<polyline points="9 4 9 9 4 9"></polyline><polyline points="20 9 15 9 15 4"></polyline><polyline points="15 20 15 15 20 15"></polyline><polyline points="4 15 9 15 9 20"></polyline>'
        : '<polyline points="4 9 4 4 9 4"></polyline><polyline points="15 4 20 4 20 9"></polyline><polyline points="20 15 20 20 15 20"></polyline><polyline points="9 20 4 20 4 15"></polyline>';
    }
    if (typeof upscaleMode !== 'undefined' && upscaleMode !== 'off' && typeof glReady !== 'undefined' && glReady) {
      setTimeout(() => { syncUpscaleCanvasSize(); drawUpscaleFrame(); }, 60);
    }
  }
  window.__dlboxHostState = function(st) {
    if (!st) return;
    hostFullscreen = Boolean(st.fullscreen);
    root.classList.toggle('is-maximized', Boolean(st.maximized));
    updateFullscreenUi(hostFullscreen);
    if (pinBtn) pinBtn.classList.toggle('active', Boolean(st.pinned));
    if (maxIcon) {
      maxIcon.innerHTML = st.maximized
        ? '<rect x="4" y="8" width="12" height="12" rx="1.2"></rect><path d="M8 8V5.5A1.5 1.5 0 0 1 9.5 4H18.5A1.5 1.5 0 0 1 20 5.5V14.5A1.5 1.5 0 0 1 18.5 16H16"></path>'
        : '<rect x="4" y="4" width="16" height="16" rx="1.5"></rect>';
    }
    if (maxBtn) maxBtn.title = st.maximized ? '还原' : '最大化';
  };
  const osd = document.getElementById('osd');
  const errBox = document.getElementById('errBox');
  const topOverlay = document.getElementById('topOverlay');
  const bottomOverlay = document.getElementById('bottomOverlay');

  const progressWrap = document.getElementById('progressWrap');
  const progressBuffered = document.getElementById('progressBuffered');
  const progressPlayed = document.getElementById('progressPlayed');
  const progressThumb = document.getElementById('progressThumb');
  const progressTooltip = document.getElementById('progressTooltip');
  const timeCur = document.getElementById('timeCur');
  const timeDur = document.getElementById('timeDur');

  const stopBtn = document.getElementById('stopBtn');
  const prevBtn = document.getElementById('prevBtn');
  const playBtn = document.getElementById('playBtn');
  const playIcon = document.getElementById('playIcon');
  const nextBtn = document.getElementById('nextBtn');
  const muteBtn = document.getElementById('muteBtn');
  const volIcon = document.getElementById('volIcon');
  const volWrap = document.getElementById('volWrap');
  const volFill = document.getElementById('volFill');
  const volThumb = document.getElementById('volThumb');
  const volPct = document.getElementById('volPct');

  const upscaleBtn = document.getElementById('upscaleBtn');
  const upscaleMenu = document.getElementById('upscaleMenu');
  const qualityBtn = document.getElementById('qualityBtn');
  const qualityBtnText = document.getElementById('qualityBtnText');
  const qualityMenu = document.getElementById('qualityMenu');
  const speedBtn = document.getElementById('speedBtn');
  const speedMenu = document.getElementById('speedMenu');
  const drawerBtn = document.getElementById('drawerBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const settingsPanel = document.getElementById('settingsPanel');
  const spCloseBtn = document.getElementById('spCloseBtn');
  const spResetBtn = document.getElementById('spResetBtn');
  const lockBtn = document.getElementById('lockBtn');
  const unlockFloatBtn = document.getElementById('unlockFloatBtn');
  const subOverlay = document.getElementById('subOverlay');
  const subText = document.getElementById('subText');
  const subFileInput = document.getElementById('subFileInput');
  const audioFileInput = document.getElementById('audioFileInput');
  const drawerEdgeBtn = document.getElementById('drawerEdgeBtn');
  const edgeArrowSvg = document.getElementById('edgeArrowSvg');
  const drawerCloseBtn = document.getElementById('drawerCloseBtn');
  const drawerCount = document.getElementById('drawerCount');
  const drawerFolderWrap = document.getElementById('drawerFolderWrap');
  const drawerFolderSelect = document.getElementById('drawerFolderSelect');
  const drawerList = document.getElementById('drawerList');
  const fsBtn = document.getElementById('fsBtn');
  const fsIcon = document.getElementById('fsIcon');

  let idx = DATA.initialIndex || 0;
  let pendingInitialSeekSec =
    typeof DATA.initialTimeSec === 'number' && Number.isFinite(DATA.initialTimeSec) && DATA.initialTimeSec > 0
      ? DATA.initialTimeSec
      : 0;
  let hlsInstance = null;
  let qualityPref = DATA.qualityPref || 'highest';
  let upscaleMode = DATA.upscalePref || 'off';

  // Folder grouping for multi-folder works
  const ALL_FOLDERS_KEY = '__ALL__';
  const folderList = [];
  const folderCountMap = new Map();
  DATA.items.forEach((it) => {
    const f = it.folder || '默认目录';
    if (!folderCountMap.has(f)) {
      folderList.push(f);
      folderCountMap.set(f, 0);
    }
    folderCountMap.set(f, folderCountMap.get(f) + 1);
  });
  const hasMultiFolders = folderList.length > 1;
  let selectedFolder = (DATA.items[idx] && DATA.items[idx].folder) || folderList[0] || ALL_FOLDERS_KEY;
  let activePlaybackFolder = selectedFolder;

  if (hasMultiFolders && drawerFolderWrap && drawerFolderSelect) {
    drawerFolderWrap.classList.add('show');
    folderList.forEach((f) => {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = f + ' (' + folderCountMap.get(f) + ')';
      drawerFolderSelect.appendChild(opt);
    });
    const allOpt = document.createElement('option');
    allOpt.value = ALL_FOLDERS_KEY;
    allOpt.textContent = '全部 (' + DATA.items.length + ')';
    drawerFolderSelect.appendChild(allOpt);
    drawerFolderSelect.value = selectedFolder;
    drawerFolderSelect.onchange = () => {
      selectedFolder = drawerFolderSelect.value;
      renderDrawerList();
    };
  }

  function getIndicesInFolder(folderKey) {
    const out = [];
    DATA.items.forEach((it, i) => {
      if (folderKey === ALL_FOLDERS_KEY || (it.folder || '默认目录') === folderKey) {
        out.push(i);
      }
    });
    return out;
  }

  function getAdjacentIndex(delta) {
    const scope = getIndicesInFolder(activePlaybackFolder);
    const pos = scope.indexOf(idx);
    if (pos < 0) {
      const next = idx + delta;
      return (next >= 0 && next < DATA.items.length) ? next : -1;
    }
    const targetPos = pos + delta;
    return (targetPos >= 0 && targetPos < scope.length) ? scope[targetPos] : -1;
  }
  let availableLevels = [];
  let lockedLevelIndex = -1;
  let currentActualHeight = 0;
  let currentActualLabel = '';
  let playbackRate = 1;
  let volumeLevel = typeof DATA.volume === 'number' ? Math.max(0, Math.min(2, DATA.volume)) : 1;
  let isMuted = volumeLevel <= 0.001;
  let lastNonZeroVolume = volumeLevel > 0.05 ? volumeLevel : 1;
  let draggingSeek = false;
  let draggingVol = false;
  let openMenuName = '';
  let drawerOpen = false;
  let settingsOpen = false;
  let activeSettingsTab = 'subtitle';
  let uiLocked = false;
  let lastActiveUpscaleMode = upscaleMode !== 'off' ? upscaleMode : 'anime';
  let chromeTimer = null;
  let osdTimer = null;
  let clickTimer = null;
  let pointerInControls = false;
  let networkRecoveryTries = 0;

  // Settings States
  const subTracks = []; // { id, name, cues: [{ start, end, text }] }
  let activeSubId = '';
  let subHidden = false;
  let subOffsetSec = 0;
  let subPositionPct = 86;
  let subOutside = false;
  let subFont = 'inherit';
  let subSize = 24;
  let subColor = '#ffffff';

  const extAudioTracks = []; // { id, name, url }
  let activeAudioTrackId = 'main';
  let audioSyncOffsetSec = 0;
  let audioChannelMode = 'original';
  let audioOutputMode = 'stereo';
  let virtualSurround = false;

  let videoAspectMode = 'auto';
  let videoRotateDeg = 0;
  let videoFlipH = false;
  let videoFlipV = false;
  let colorBrightness = 0;
  let colorContrast = 0;
  let colorSaturation = 0;

  // Web Audio Graph (0-200% Gain + Soft Limiter + Channel Matrix + Delay + Virtual Surround + External Audio Track)
  let audioCtx = null;
  let vidMediaSource = null;
  let extAudioEl = null;
  let extMediaSource = null;
  let mainSourceGain = null;
  let extSourceGain = null;
  let delayNode = null;
  let splitterNode = null;
  let mergerNode = null;
  let chLL = null;
  let chLR = null;
  let chRL = null;
  let chRR = null;
  let surroundDry = null;
  let surroundWet = null;
  let masterGainNode = null;
  let compressorNode = null;

  function ensureAudioGraph() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      audioCtx = new AC();
      vidMediaSource = audioCtx.createMediaElementSource(vid);
      mainSourceGain = audioCtx.createGain();
      extSourceGain = audioCtx.createGain();
      mainSourceGain.gain.value = 1;
      extSourceGain.gain.value = 0;

      delayNode = audioCtx.createDelay(5.0);
      delayNode.delayTime.value = 0;

      splitterNode = audioCtx.createChannelSplitter(2);
      mergerNode = audioCtx.createChannelMerger(2);
      chLL = audioCtx.createGain();
      chLR = audioCtx.createGain();
      chRL = audioCtx.createGain();
      chRR = audioCtx.createGain();

      // Virtual Surround (Stereo Widening with subtle Haas delay + highpass crossfeed)
      surroundDry = audioCtx.createGain();
      surroundWet = audioCtx.createGain();
      surroundDry.gain.value = 1;
      surroundWet.gain.value = 0;

      const surSplitter = audioCtx.createChannelSplitter(2);
      const surMerger = audioCtx.createChannelMerger(2);
      const surDelayL = audioCtx.createDelay(0.1);
      const surDelayR = audioCtx.createDelay(0.1);
      surDelayL.delayTime.value = 0.013;
      surDelayR.delayTime.value = 0.019;
      const surHpL = audioCtx.createBiquadFilter();
      const surHpR = audioCtx.createBiquadFilter();
      surHpL.type = 'highpass';
      surHpR.type = 'highpass';
      surHpL.frequency.value = 260;
      surHpR.frequency.value = 260;
      const invL = audioCtx.createGain();
      const invR = audioCtx.createGain();
      invL.gain.value = -0.32;
      invR.gain.value = -0.32;
      const posL = audioCtx.createGain();
      const posR = audioCtx.createGain();
      posL.gain.value = 0.42;
      posR.gain.value = 0.42;

      masterGainNode = audioCtx.createGain();
      compressorNode = audioCtx.createDynamicsCompressor();
      compressorNode.threshold.value = -3;
      compressorNode.knee.value = 12;
      compressorNode.ratio.value = 6;
      compressorNode.attack.value = 0.004;
      compressorNode.release.value = 0.14;

      vidMediaSource.connect(mainSourceGain);
      mainSourceGain.connect(delayNode);
      extSourceGain.connect(delayNode);

      delayNode.connect(splitterNode);
      splitterNode.connect(chLL, 0);
      splitterNode.connect(chLR, 0);
      splitterNode.connect(chRL, 1);
      splitterNode.connect(chRR, 1);
      chLL.connect(mergerNode, 0, 0);
      chRL.connect(mergerNode, 0, 0);
      chLR.connect(mergerNode, 0, 1);
      chRR.connect(mergerNode, 0, 1);

      mergerNode.connect(surroundDry);
      surroundDry.connect(masterGainNode);

      mergerNode.connect(surSplitter);
      surSplitter.connect(surHpL, 0);
      surSplitter.connect(surHpR, 1);
      surHpL.connect(surDelayL);
      surHpR.connect(surDelayR);
      surDelayL.connect(posL);
      surDelayL.connect(invR);
      surDelayR.connect(posR);
      surDelayR.connect(invL);
      posL.connect(surMerger, 0, 0);
      invL.connect(surMerger, 0, 0);
      posR.connect(surMerger, 0, 1);
      invR.connect(surMerger, 0, 1);
      surMerger.connect(surroundWet);
      surroundWet.connect(masterGainNode);

      masterGainNode.connect(compressorNode);
      compressorNode.connect(audioCtx.destination);

      vid.volume = 1;
      vid.muted = false;
      applyAudioSettings();
      return true;
    } catch {
      audioCtx = null;
      return false;
    }
  }

  function applyAudioSettings() {
    const effectiveVol = isMuted ? 0 : volumeLevel;
    const useExt = activeAudioTrackId !== 'main' && extAudioEl && extAudioEl.src;
    if (audioCtx && masterGainNode) {
      vid.volume = 1;
      vid.muted = false;
      if (extAudioEl) {
        extAudioEl.volume = 1;
        extAudioEl.muted = false;
      }
      mainSourceGain.gain.value = useExt ? 0 : 1;
      extSourceGain.gain.value = useExt ? 1 : 0;
      masterGainNode.gain.value = effectiveVol;

      // Delay node handles positive sync offset for main audio track (external audio seeks directly)
      delayNode.delayTime.value = useExt ? 0 : Math.max(0, Math.min(5, audioSyncOffsetSec));

      // Channel routing + stereo/mono output
      let ll = 1, lr = 0, rl = 0, rr = 1;
      if (audioChannelMode === 'left') { ll = 1; lr = 1; rl = 0; rr = 0; }
      else if (audioChannelMode === 'right') { ll = 0; lr = 0; rl = 1; rr = 1; }
      else if (audioChannelMode === 'swap') { ll = 0; lr = 1; rl = 1; rr = 0; }
      if (audioOutputMode === 'mono') {
        const lSum = (ll + lr) * 0.5;
        const rSum = (rl + rr) * 0.5;
        ll = lSum; lr = lSum; rl = rSum; rr = rSum;
      }
      chLL.gain.value = ll;
      chLR.gain.value = lr;
      chRL.gain.value = rl;
      chRR.gain.value = rr;

      surroundDry.gain.value = virtualSurround ? 0.92 : 1.0;
      surroundWet.gain.value = virtualSurround ? 0.85 : 0.0;
    } else {
      vid.muted = isMuted || useExt;
      vid.volume = Math.max(0, Math.min(1, effectiveVol));
      if (extAudioEl) {
        extAudioEl.muted = isMuted || !useExt;
        extAudioEl.volume = Math.max(0, Math.min(1, effectiveVol));
      }
    }
  }

  function syncExternalAudio(forceSeek) {
    if (!extAudioEl || !extAudioEl.src || activeAudioTrackId === 'main') return;
    extAudioEl.playbackRate = vid.playbackRate || 1;
    const target = Math.max(0, (vid.currentTime || 0) + audioSyncOffsetSec);
    if (forceSeek || Math.abs((extAudioEl.currentTime || 0) - target) > 0.28) {
      try { extAudioEl.currentTime = target; } catch {}
    }
    if (vid.paused) {
      if (!extAudioEl.paused) extAudioEl.pause();
    } else {
      if (extAudioEl.paused) extAudioEl.play().catch(() => {});
    }
  }

  const SPEED_OPTIONS = [2.0, 1.5, 1.25, 1.0, 0.75, 0.5];
  const LOCK_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path></svg>';

  vid.volume = Math.max(0, Math.min(1, volumeLevel));
  vid.muted = isMuted;

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00:00';
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function showOsd(text) {
    osd.textContent = text;
    osd.classList.add('show');
    if (osdTimer) clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      osd.classList.remove('show');
    }, 1450);
  }

  function savePref(patch) {
    fetch('/pref?token=' + encodeURIComponent(TOKEN), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
      keepalive: true
    }).catch(() => {});
  }

  function setChromeVisible(visible) {
    if (visible) {
      root.classList.remove('chrome-hidden');
      root.classList.remove('hide-cursor');
    } else {
      root.classList.add('chrome-hidden');
      root.classList.add('hide-cursor');
    }
  }

  function scheduleChromeHide() {
    if (chromeTimer) clearTimeout(chromeTimer);
    setChromeVisible(true);
    if (!uiLocked && (vid.paused || pointerInControls || openMenuName || drawerOpen || settingsOpen || draggingSeek || draggingVol)) {
      return;
    }
    chromeTimer = setTimeout(() => {
      if (uiLocked || (!vid.paused && !pointerInControls && !openMenuName && !drawerOpen && !settingsOpen && !draggingSeek && !draggingVol)) {
        setChromeVisible(false);
      }
    }, 2600);
  }

  function closeMenus() {
    openMenuName = '';
    upscaleMenu.classList.remove('open');
    qualityMenu.classList.remove('open');
    speedMenu.classList.remove('open');
    scheduleChromeHide();
  }

  function setSettingsOpen(next) {
    settingsOpen = Boolean(next);
    settingsPanel.classList.toggle('open', settingsOpen);
    settingsBtn.classList.toggle('active', settingsOpen);
    if (settingsOpen) {
      closeMenus();
      if (drawerOpen) setDrawerOpen(false);
      if (chromeTimer) clearTimeout(chromeTimer);
      setChromeVisible(true);
    } else {
      scheduleChromeHide();
    }
  }

  function setUiLocked(next) {
    uiLocked = Boolean(next);
    root.classList.toggle('ui-locked', uiLocked);
    if (uiLocked) {
      closeMenus();
      if (drawerOpen) setDrawerOpen(false);
      if (settingsOpen) setSettingsOpen(false);
      showOsd('已锁定');
      scheduleChromeHide();
    } else {
      showOsd('已解锁');
      scheduleChromeHide();
    }
  }

  function toggleMenu(name) {
    if (openMenuName === name) {
      closeMenus();
      return;
    }
    if (settingsOpen) setSettingsOpen(false);
    openMenuName = name;
    upscaleMenu.classList.toggle('open', name === 'upscale');
    qualityMenu.classList.toggle('open', name === 'quality');
    speedMenu.classList.toggle('open', name === 'speed');
    if (chromeTimer) clearTimeout(chromeTimer);
    setChromeVisible(true);
  }

  function setDrawerOpen(next) {
    drawerOpen = Boolean(next);
    root.classList.toggle('drawer-open', drawerOpen);
    drawerBtn.classList.toggle('active', drawerOpen);
    edgeArrowSvg.innerHTML = drawerOpen
      ? '<polyline points="9 18 15 12 9 6"></polyline>'
      : '<polyline points="15 18 9 12 15 6"></polyline>';
    if (drawerOpen) {
      closeMenus();
      if (chromeTimer) clearTimeout(chromeTimer);
      setChromeVisible(true);
      const activeEl = drawerList.querySelector('.ep-item.active');
      if (activeEl) {
        const top = activeEl.offsetTop;
        const bottom = top + activeEl.offsetHeight;
        if (top < drawerList.scrollTop) {
          drawerList.scrollTop = Math.max(0, top - 8);
        } else if (bottom > drawerList.scrollTop + drawerList.clientHeight) {
          drawerList.scrollTop = Math.max(0, bottom - drawerList.clientHeight + 8);
        }
      }
    } else {
      scheduleChromeHide();
    }
  }

  function renderDrawerList() {
    const visibleIndices = getIndicesInFolder(hasMultiFolders ? selectedFolder : ALL_FOLDERS_KEY);
    const curPosInVisible = visibleIndices.indexOf(idx);
    if (curPosInVisible >= 0) {
      drawerCount.textContent = (curPosInVisible + 1) + ' / ' + visibleIndices.length;
    } else {
      drawerCount.textContent = String(visibleIndices.length);
    }
    drawerList.innerHTML = '';
    visibleIndices.forEach((globalIdx, localOrder) => {
      const it = DATA.items[globalIdx];
      if (!it) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ep-item' + (globalIdx === idx ? ' active' : '');
      btn.title = it.name || ('视频 ' + (localOrder + 1));
      const num = document.createElement('span');
      num.className = 'ep-num';
      num.textContent = String(localOrder + 1).padStart(2, '0');
      const name = document.createElement('span');
      name.className = 'ep-name';
      name.textContent = it.name || ('视频 ' + (localOrder + 1));
      btn.appendChild(num);
      btn.appendChild(name);
      btn.onclick = () => {
        activePlaybackFolder = hasMultiFolders ? selectedFolder : ALL_FOLDERS_KEY;
        if (globalIdx !== idx) loadIndex(globalIdx);
      };
      drawerList.appendChild(btn);
    });
  }

  function updatePlayButton() {
    if (vid.paused) {
      playIcon.innerHTML = '<polygon points="6,4 20,12 6,20"></polygon>';
    } else {
      playIcon.innerHTML = '<rect x="5.5" y="4" width="4.5" height="16" rx="1.2"></rect><rect x="14" y="4" width="4.5" height="16" rx="1.2"></rect>';
    }
    scheduleChromeHide();
  }

  function updateVolumeUi() {
    const effectiveVol = isMuted ? 0 : volumeLevel;
    const pct = Math.round(effectiveVol * 100);
    const barPct = Math.max(0, Math.min(100, (effectiveVol / 2) * 100));
    volFill.style.width = barPct + '%';
    volFill.classList.toggle('boost', pct > 100);
    volThumb.style.left = barPct + '%';
    volWrap.title = '音量 ' + pct + '%';
    if (volPct) {
      volPct.textContent = pct + '%';
      volPct.classList.toggle('boost', pct > 100);
    }
    if (effectiveVol <= 0.001) {
      volIcon.innerHTML = '<polygon points="3,9 8,9 14,4 14,20 8,15 3,15"></polygon><line x1="17" y1="9" x2="22" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"></line><line x1="22" y1="9" x2="17" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"></line>';
    } else if (effectiveVol < 0.65) {
      volIcon.innerHTML = '<polygon points="3,9 8,9 14,4 14,20 8,15 3,15"></polygon><path d="M17.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>';
    } else {
      volIcon.innerHTML = '<polygon points="3,9 8,9 14,4 14,20 8,15 3,15"></polygon><path d="M17.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path><path d="M20 5.5a8.5 8.5 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>';
    }
  }

  function setVolumeLevel(nextVol, persist) {
    ensureAudioGraph();
    volumeLevel = Math.max(0, Math.min(2, nextVol));
    isMuted = volumeLevel <= 0.001;
    if (volumeLevel > 0.03) lastNonZeroVolume = volumeLevel;
    applyAudioSettings();
    updateVolumeUi();
    if (persist) savePref({ videoVolume: Number(volumeLevel.toFixed(3)) });
  }

  function updateProgressUi() {
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    const cur = Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
    if (!draggingSeek) {
      const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
      progressPlayed.style.width = pct + '%';
      progressThumb.style.left = pct + '%';
      timeCur.textContent = formatTime(cur);
    }
    timeDur.textContent = formatTime(dur);
    if (dur > 0 && vid.buffered && vid.buffered.length > 0) {
      let end = 0;
      for (let i = 0; i < vid.buffered.length; i++) {
        if (vid.buffered.start(i) <= cur + 1 && vid.buffered.end(i) > end) {
          end = vid.buffered.end(i);
        }
      }
      if (end === 0) end = vid.buffered.end(vid.buffered.length - 1);
      progressBuffered.style.width = Math.max(0, Math.min(100, (end / dur) * 100)) + '%';
    } else {
      progressBuffered.style.width = '0%';
    }
  }

  function levelLabel(lv) {
    if (!lv) return '原画';
    if (lv.height && lv.height > 0) return lv.height + 'p';
    if (lv.bitrate && lv.bitrate > 0) return (lv.bitrate / 1000000).toFixed(1) + 'M';
    return '画质 ' + (lv.index + 1);
  }

  function parseAvailableLevels(rawLevels) {
    const byKey = new Map();
    (rawLevels || []).forEach((lv, i) => {
      const height = Number(lv && lv.height) || 0;
      const bitrate = Number(lv && lv.bitrate) || 0;
      const key = height > 0 ? 'h_' + height : 'idx_' + i;
      const existing = byKey.get(key);
      if (!existing || bitrate > existing.bitrate) {
        byKey.set(key, { index: i, height, bitrate });
      }
    });
    return Array.from(byKey.values()).sort((a, b) => {
      if (b.height !== a.height) return b.height - a.height;
      return b.bitrate - a.bitrate;
    });
  }

  function pickLevelIndexForPref(pref, levels) {
    if (!levels || levels.length === 0) return -1;
    if (pref === 'auto') return -1;
    if (pref === 'highest') return levels[0].index;
    const targetH = parseInt(pref, 10);
    if (!Number.isFinite(targetH)) return levels[0].index;
    const exact = levels.find((l) => l.height === targetH);
    if (exact) return exact.index;
    const lowerOrEq = levels.find((l) => l.height > 0 && l.height <= targetH);
    if (lowerOrEq) return lowerOrEq.index;
    return levels[levels.length - 1].index;
  }

  function renderQualityUi() {
    const item = DATA.items[idx];
    const hasMultiLevels = Boolean(item && item.isHls && availableLevels.length > 0);
    if (!hasMultiLevels) {
      const singleLabel = currentActualLabel || '原画';
      qualityBtn.classList.remove('accent');
      qualityBtnText.textContent = singleLabel;
      qualityMenu.innerHTML =
        '<div class="pop-item selected"><span>' + singleLabel + '</span><span class="pop-check">✓</span></div>';
      return;
    }

    const topLv = availableLevels[0];
    const isLocked = qualityPref !== 'auto';
    const displayLabel = currentActualLabel || levelLabel(availableLevels.find((l) => l.index === lockedLevelIndex) || topLv);
    qualityBtn.classList.toggle('accent', isLocked);
    if (isLocked) {
      qualityBtnText.innerHTML = LOCK_SVG + '<span>' + displayLabel + '</span>';
    } else {
      qualityBtnText.textContent = displayLabel || '自动';
    }

    qualityMenu.innerHTML = '';

    const addOption = (label, selected, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-item' + (selected ? ' selected' : '');
      const left = document.createElement('span');
      left.style.display = 'inline-flex';
      left.style.alignItems = 'center';
      left.style.gap = '6px';
      left.innerHTML = label;
      const chk = document.createElement('span');
      chk.className = 'pop-check';
      chk.textContent = selected ? '✓' : '';
      btn.appendChild(left);
      btn.appendChild(chk);
      btn.onclick = onClick;
      qualityMenu.appendChild(btn);
    };

    addOption(
      LOCK_SVG + '<span>最高画质</span>',
      qualityPref === 'highest',
      () => selectQualityPref('highest')
    );

    const sep1 = document.createElement('div');
    sep1.className = 'pop-sep';
    qualityMenu.appendChild(sep1);

    availableLevels.forEach((lv) => {
      const key = lv.height > 0 ? String(lv.height) : 'highest';
      const selected = qualityPref === key && qualityPref !== 'highest';
      addOption(
        LOCK_SVG + '<span>' + levelLabel(lv) + '</span>',
        selected,
        () => selectQualityPref(key)
      );
    });

    const sep2 = document.createElement('div');
    sep2.className = 'pop-sep';
    qualityMenu.appendChild(sep2);

    addOption(
      '<span>自动</span>',
      qualityPref === 'auto',
      () => selectQualityPref('auto')
    );
  }

  function applyQualityToHls(immediate) {
    if (!hlsInstance || availableLevels.length === 0) return;
    if (qualityPref === 'auto') {
      lockedLevelIndex = -1;
      hlsInstance.autoLevelCapping = -1;
      hlsInstance.currentLevel = -1;
      hlsInstance.nextLevel = -1;
      hlsInstance.loadLevel = -1;
    } else {
      const targetIdx = pickLevelIndexForPref(qualityPref, availableLevels);
      lockedLevelIndex = targetIdx;
      hlsInstance.autoLevelCapping = -1;
      hlsInstance.loadLevel = targetIdx;
      hlsInstance.nextLevel = targetIdx;
      if (immediate) {
        hlsInstance.currentLevel = targetIdx;
      }
      const lv = availableLevels.find((l) => l.index === targetIdx);
      if (lv) {
        currentActualHeight = lv.height;
        currentActualLabel = levelLabel(lv);
      }
    }
    renderQualityUi();
  }

  function selectQualityPref(nextPref) {
    qualityPref = nextPref;
    savePref({ videoQualityPref: nextPref });
    closeMenus();
    applyQualityToHls(true);
    if (nextPref === 'auto') {
      showOsd('自动');
    } else if (nextPref === 'highest') {
      showOsd('最高画质 ' + (currentActualLabel || ''));
    } else {
      showOsd(currentActualLabel || (nextPref + 'p'));
    }
  }

  function renderSpeedMenu() {
    speedBtn.textContent = playbackRate === 1 ? '倍速' : playbackRate + 'x';
    speedBtn.classList.toggle('accent', playbackRate !== 1);
    speedMenu.innerHTML = '';
    SPEED_OPTIONS.forEach((rate) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-item' + (Math.abs(playbackRate - rate) < 0.01 ? ' selected' : '');
      btn.innerHTML = '<span>' + rate.toFixed(rate % 1 === 0 ? 1 : (rate * 100 % 10 === 0 ? 1 : 2)) + 'x</span><span class="pop-check">' + (Math.abs(playbackRate - rate) < 0.01 ? '✓' : '') + '</span>';
      btn.onclick = () => {
        playbackRate = rate;
        vid.playbackRate = rate;
        renderSpeedMenu();
        closeMenus();
        showOsd(rate + 'x');
      };
      speedMenu.appendChild(btn);
    });
  }

  function loadIndex(nextIdx, isInitialLoad) {
    if (!isInitialLoad) {
      pendingInitialSeekSec = 0;
    }
    idx = Math.max(0, Math.min(DATA.items.length - 1, nextIdx));
    const item = DATA.items[idx];
    if (!item) return;

    errBox.style.display = 'none';
    spinner.classList.add('show');
    availableLevels = [];
    lockedLevelIndex = -1;
    currentActualHeight = 0;
    currentActualLabel = '';
    networkRecoveryTries = 0;

    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch {}
      hlsInstance = null;
    }

    const scopeIndices = getIndicesInFolder(activePlaybackFolder);
    const posInScope = scopeIndices.indexOf(idx);
    const displayEpTitle =
      item.name +
      (scopeIndices.length > 1 && posInScope >= 0
        ? ' (' + (posInScope + 1) + '/' + scopeIndices.length + ')'
        : '');
    epTitleEl.textContent = displayEpTitle;
    document.title = displayEpTitle;
    postHost('title:' + displayEpTitle);
    prevBtn.disabled = getAdjacentIndex(-1) < 0;
    nextBtn.disabled = getAdjacentIndex(1) < 0;
    renderDrawerList();
    renderQualityUi();
    updateProgressUi();

    if (item.isHls && window.Hls && window.Hls.isSupported()) {
      hlsInstance = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        capLevelToPlayerSize: false,
        startLevel: -1,
        fragLoadingMaxRetry: 8,
        fragLoadingRetryDelay: 800,
        levelLoadingMaxRetry: 6,
        manifestLoadingMaxRetry: 5
      });
      hlsInstance.loadSource(item.streamUrl);
      hlsInstance.attachMedia(vid);

      hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, (_ev, data) => {
        availableLevels = parseAvailableLevels((data && data.levels) || hlsInstance.levels);
        applyQualityToHls(true);
        vid.playbackRate = playbackRate;
        vid.play().catch(() => {});
      });

      hlsInstance.on(window.Hls.Events.LEVEL_SWITCHED, (_ev, data) => {
        const lvIdx = data && typeof data.level === 'number' ? data.level : -1;
        if (qualityPref !== 'auto' && lockedLevelIndex >= 0 && lvIdx !== lockedLevelIndex) {
          hlsInstance.loadLevel = lockedLevelIndex;
          hlsInstance.nextLevel = lockedLevelIndex;
          hlsInstance.currentLevel = lockedLevelIndex;
          return;
        }
        const rawLv = hlsInstance && hlsInstance.levels && hlsInstance.levels[lvIdx];
        if (rawLv) {
          currentActualHeight = Number(rawLv.height) || 0;
          currentActualLabel = levelLabel({ index: lvIdx, height: currentActualHeight, bitrate: Number(rawLv.bitrate) || 0 });
          renderQualityUi();
        }
      });

      hlsInstance.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (!data || !data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && networkRecoveryTries < 3) {
          networkRecoveryTries += 1;
          spinner.classList.add('show');
          try { hlsInstance.startLoad(); } catch {}
          return;
        }
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          try { hlsInstance.recoverMediaError(); } catch {}
          return;
        }
        spinner.classList.remove('show');
        errBox.textContent = 'HLS 视频流加载失败（' + (data.details || data.type || 'unknown') + '），可尝试切换网络或重新打开。';
        errBox.style.display = 'block';
      });
    } else {
      vid.src = item.streamUrl;
      vid.playbackRate = playbackRate;
      vid.play().catch(() => {});
    }
  }

  /* Seek Bar Pointer Logic */
  function calcSeekRatio(clientX) {
    const rect = progressWrap.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  function updateTooltipAt(clientX) {
    const ratio = calcSeekRatio(clientX);
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    progressTooltip.textContent = formatTime(ratio * dur);
    const rect = progressWrap.getBoundingClientRect();
    const px = Math.max(38, Math.min(rect.width - 38, ratio * rect.width));
    progressTooltip.style.left = px + 'px';
    return ratio;
  }

  progressWrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    draggingSeek = true;
    progressWrap.classList.add('dragging');
    const ratio = updateTooltipAt(e.clientX);
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    progressPlayed.style.width = (ratio * 100) + '%';
    progressThumb.style.left = (ratio * 100) + '%';
    timeCur.textContent = formatTime(ratio * dur);
    if (chromeTimer) clearTimeout(chromeTimer);
  });
  progressWrap.addEventListener('pointermove', (e) => {
    updateTooltipAt(e.clientX);
  });

  /* Volume Pointer Logic (0-200% with gentle snap at 100%) */
  function applyVolumeFromClientX(clientX, persist) {
    const rect = volWrap.getBoundingClientRect();
    if (!rect.width) return;
    let ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    let nextVol = ratio * 2;
    if (Math.abs(nextVol - 1) < 0.05) nextVol = 1;
    setVolumeLevel(nextVol, persist);
  }

  volWrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    draggingVol = true;
    applyVolumeFromClientX(e.clientX, false);
    if (chromeTimer) clearTimeout(chromeTimer);
  });
  if (volPct) {
    volPct.ondblclick = () => {
      setVolumeLevel(1, true);
      showOsd('音量 100%');
    };
  }

  window.addEventListener('pointermove', (e) => {
    if (draggingSeek) {
      const ratio = updateTooltipAt(e.clientX);
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
      progressPlayed.style.width = (ratio * 100) + '%';
      progressThumb.style.left = (ratio * 100) + '%';
      timeCur.textContent = formatTime(ratio * dur);
    } else if (draggingVol) {
      applyVolumeFromClientX(e.clientX, false);
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (draggingSeek) {
      draggingSeek = false;
      progressWrap.classList.remove('dragging');
      const ratio = calcSeekRatio(e.clientX);
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        vid.currentTime = ratio * vid.duration;
        syncExternalAudio(true);
      }
      scheduleChromeHide();
    }
    if (draggingVol) {
      draggingVol = false;
      applyVolumeFromClientX(e.clientX, true);
      scheduleChromeHide();
    }
  });

  /* Button Actions */
  function togglePlayPause() {
    ensureAudioGraph();
    if (vid.paused) vid.play().catch(() => {});
    else vid.pause();
  }

  function stopPlayback() {
    try { vid.pause(); } catch {}
    if (extAudioEl) {
      try { extAudioEl.pause(); } catch {}
    }
    if (hasWebViewHost) postHost('close');
    window.close();
  }

  function toggleFullscreen() {
    if (hasWebViewHost) {
      postHost('toggle-fullscreen');
      return;
    }
    if (!document.fullscreenElement) root.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  }

  if (stopBtn) stopBtn.onclick = stopPlayback;
  playBtn.onclick = togglePlayPause;
  prevBtn.onclick = () => { const prevIdx = getAdjacentIndex(-1); if (prevIdx >= 0) loadIndex(prevIdx); };
  nextBtn.onclick = () => { const nextIdx = getAdjacentIndex(1); if (nextIdx >= 0) loadIndex(nextIdx); };
  muteBtn.onclick = () => {
    ensureAudioGraph();
    if (isMuted || volumeLevel <= 0.001) {
      isMuted = false;
      if (volumeLevel <= 0.001) volumeLevel = lastNonZeroVolume > 0.05 ? lastNonZeroVolume : 1;
    } else {
      lastNonZeroVolume = volumeLevel;
      isMuted = true;
    }
    applyAudioSettings();
    updateVolumeUi();
    savePref({ videoVolume: isMuted ? 0 : Number(volumeLevel.toFixed(3)) });
    showOsd(isMuted ? '静音' : '音量 ' + Math.round(volumeLevel * 100) + '%');
  };
  /* Local GPU Video Upscaling: True 2-Pass WebGL Pipeline (Catmull-Rom 16-tap Bicubic 2x + Dark-Line Thinning + Multi-Scale RCAS) */
  const UPSCALE_OPTIONS = [
    { key: 'off', label: '关闭', btnLabel: '超分' },
    { key: 'anime', label: '动漫超分', btnLabel: '动漫超分' },
    { key: 'anime_strong', label: '动漫超分+', btnLabel: '动漫超分+' },
    { key: 'cas', label: '锐化超分', btnLabel: '锐化超分' }
  ];
  let gl = null;
  let glProgPass1 = null;
  let glProgPass2 = null;
  let glVideoTex = null;
  let glFbo = null;
  let glFboTex = null;
  let glFboW = 0;
  let glFboH = 0;
  let glP1TexSize = null;
  let glP1Mode = null;
  let glP2Texel = null;
  let glP2Mode = null;
  let glReady = false;
  let glFailed = false;
  let comparingOriginal = false;
  let vfcHandle = null;
  let rafHandle = null;

  function initUpscaleWebGL() {
    if (glReady) return true;
    if (glFailed) return false;
    try {
      const ctx = upscaleCanvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance'
      });
      if (!ctx) {
        glFailed = true;
        return false;
      }

      const LF = String.fromCharCode(10);
      const vsFlipY = [
        'attribute vec2 a_pos;',
        'varying vec2 v_uv;',
        'void main() {',
        '  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);',
        '  gl_Position = vec4(a_pos, 0.0, 1.0);',
        '}'
      ].join(LF);

      const vsNoFlip = [
        'attribute vec2 a_pos;',
        'varying vec2 v_uv;',
        'void main() {',
        '  v_uv = a_pos * 0.5 + 0.5;',
        '  gl_Position = vec4(a_pos, 0.0, 1.0);',
        '}'
      ].join(LF);

      // Pass 1: 16-tap Catmull-Rom Bicubic Reconstruction + Anime4K Dark-Line Thinning & Edge Push
      const fsPass1 = [
        'precision highp float;',
        'uniform sampler2D u_tex;',
        'uniform vec2 u_texSize;',
        'uniform int u_mode;',
        'varying vec2 v_uv;',
        'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
        'vec4 cubicWeight(float v) {',
        '  float v2 = v * v;',
        '  float v3 = v2 * v;',
        '  return vec4(',
        '    -0.5 * v3 + v2 - 0.5 * v,',
        '     1.5 * v3 - 2.5 * v2 + 1.0,',
        '    -1.5 * v3 + 2.0 * v2 + 0.5 * v,',
        '     0.5 * v3 - 0.5 * v2',
        '  );',
        '}',
        'vec3 samplePx(vec2 px, vec2 invSize) {',
        '  return texture2D(u_tex, clamp((px + 0.5) * invSize, vec2(0.0), vec2(1.0))).rgb;',
        '}',
        'void main() {',
        '  vec2 invSize = 1.0 / u_texSize;',
        '  vec2 pos = v_uv * u_texSize - 0.5;',
        '  vec2 base = floor(pos);',
        '  vec2 f = pos - base;',
        '  vec4 wx = cubicWeight(f.x);',
        '  vec4 wy = cubicWeight(f.y);',
        '  vec3 bicubic = vec3(0.0);',
        '  vec3 minC = vec3(1.0);',
        '  vec3 maxC = vec3(0.0);',
        '  for (int j = -1; j <= 2; j++) {',
        '    float fy = (j == -1) ? wy.x : (j == 0 ? wy.y : (j == 1 ? wy.z : wy.w));',
        '    vec3 row = vec3(0.0);',
        '    for (int i = -1; i <= 2; i++) {',
        '      float fx = (i == -1) ? wx.x : (i == 0 ? wx.y : (i == 1 ? wx.z : wx.w));',
        '      vec3 s = samplePx(base + vec2(float(i), float(j)), invSize);',
        '      row += s * fx;',
        '      if (i >= 0 && i <= 1 && j >= 0 && j <= 1) {',
        '        minC = min(minC, s);',
        '        maxC = max(maxC, s);',
        '      }',
        '    }',
        '    bicubic += row * fy;',
        '  }',
        '  // Anti-ringing clamp with controlled headroom for crispness',
        '  vec3 pad = (maxC - minC) * 0.14;',
        '  vec3 res = clamp(bicubic, max(vec3(0.0), minC - pad), min(vec3(1.0), maxC + pad));',
        '  if (u_mode == 1 || u_mode == 2) {',
        '    // Anime4K-style dark-line thinning & deblur along source gradient',
        '    vec3 c0 = samplePx(base + vec2(0.0, 0.0), invSize);',
        '    vec3 tl = samplePx(base + vec2(-1.0, -1.0), invSize);',
        '    vec3 tc = samplePx(base + vec2( 0.0, -1.0), invSize);',
        '    vec3 tr = samplePx(base + vec2( 1.0, -1.0), invSize);',
        '    vec3 ml = samplePx(base + vec2(-1.0,  0.0), invSize);',
        '    vec3 mr = samplePx(base + vec2( 1.0,  0.0), invSize);',
        '    vec3 bl = samplePx(base + vec2(-1.0,  1.0), invSize);',
        '    vec3 bc = samplePx(base + vec2( 0.0,  1.0), invSize);',
        '    vec3 br = samplePx(base + vec2( 1.0,  1.0), invSize);',
        '    float ltl = luma(tl); float ltc = luma(tc); float ltr = luma(tr);',
        '    float lml = luma(ml); float lc  = luma(res); float lmr = luma(mr);',
        '    float lbl = luma(bl); float lbc = luma(bc); float lbr = luma(br);',
        '    float gx = (ltr + 2.0 * lmr + lbr) - (ltl + 2.0 * lml + lbl);',
        '    float gy = (lbl + 2.0 * lbc + lbr) - (ltl + 2.0 * ltc + ltr);',
        '    float grad = sqrt(gx * gx + gy * gy);',
        '    float lMin = min(min(min(ltl, ltr), min(lbl, lbr)), min(min(ltc, lbc), min(lml, lmr)));',
        '    float lMax = max(max(max(ltl, ltr), max(lbl, lbr)), max(max(ltc, lbc), max(lml, lmr)));',
        '    float range = lMax - lMin;',
        '    float gate = smoothstep(0.035, 0.14, range);',
        '    vec3 brightest = c0;',
        '    float bL = luma(c0);',
        '    if (ltc > bL) { bL = ltc; brightest = tc; }',
        '    if (lbc > bL) { bL = lbc; brightest = bc; }',
        '    if (lml > bL) { bL = lml; brightest = ml; }',
        '    if (lmr > bL) { bL = lmr; brightest = mr; }',
        '    vec3 darkest = c0;',
        '    float dL = luma(c0);',
        '    if (ltc < dL) { dL = ltc; darkest = tc; }',
        '    if (lbc < dL) { dL = lbc; darkest = bc; }',
        '    if (lml < dL) { dL = lml; darkest = ml; }',
        '    if (lmr < dL) { dL = lmr; darkest = mr; }',
        '    float midL = 0.5 * (lMin + lMax);',
        '    float strength = (u_mode == 2) ? 0.52 : 0.34;',
        '    float edgeW = smoothstep(0.08, 0.45, grad) * gate;',
        '    if (lc > midL) {',
        '      // Thin blurry fringe of dark lines by pushing bright side cleaner',
        '      res = mix(res, brightest, edgeW * strength * 0.65);',
        '    } else {',
        '      // Deepen & tighten the dark line core',
        '      res = mix(res, darkest, edgeW * strength * 0.72);',
        '    }',
        '  }',
        '  gl_FragColor = vec4(clamp(res, 0.0, 1.0), 1.0);',
        '}'
      ].join(LF);

      // Pass 2: Multi-Scale Detail Reconstruction + High-Impact RCAS with Soft Halo Guard
      const fsPass2 = [
        'precision highp float;',
        'uniform sampler2D u_tex;',
        'uniform vec2 u_texel;',
        'uniform int u_mode;',
        'varying vec2 v_uv;',
        'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
        'vec3 s(vec2 off) { return texture2D(u_tex, clamp(v_uv + off * u_texel, vec2(0.0), vec2(1.0))).rgb; }',
        'void main() {',
        '  vec3 c = texture2D(u_tex, v_uv).rgb;',
        '  // Radius-1 cross + diagonals (fine detail)',
        '  vec3 t1 = s(vec2( 0.0, -1.0)); vec3 b1 = s(vec2( 0.0,  1.0));',
        '  vec3 l1 = s(vec2(-1.0,  0.0)); vec3 r1 = s(vec2( 1.0,  0.0));',
        '  vec3 tl = s(vec2(-1.0, -1.0)); vec3 tr = s(vec2( 1.0, -1.0));',
        '  vec3 bl = s(vec2(-1.0,  1.0)); vec3 br = s(vec2( 1.0,  1.0));',
        '  // Radius-2 cross (deblurs 720p/480p compression softness)',
        '  vec3 t2 = s(vec2( 0.0, -2.0)); vec3 b2 = s(vec2( 0.0,  2.0));',
        '  vec3 l2 = s(vec2(-2.0,  0.0)); vec3 r2 = s(vec2( 2.0,  0.0));',
        '  vec3 min1 = min(min(min(t1, b1), min(l1, r1)), c);',
        '  vec3 max1 = max(max(max(t1, b1), max(l1, r1)), c);',
        '  vec3 minAll = min(min1, min(min(tl, tr), min(bl, br)));',
        '  vec3 maxAll = max(max1, max(max(tl, tr), max(bl, br)));',
        '  float localContrast = luma(maxAll - minAll);',
        '  float noiseGate = smoothstep(0.02, 0.085, localContrast);',
        '  vec3 blur1 = (tl + tr + bl + br + 2.0 * (t1 + b1 + l1 + r1) + 4.0 * c) / 16.0;',
        '  vec3 blur2 = (t2 + b2 + l2 + r2 + 2.0 * (t1 + b1 + l1 + r1) + 4.0 * c) / 16.0;',
        '  vec3 fineDetail = c - blur1;',
        '  vec3 medDetail = c - blur2;',
        '  vec3 outC = c;',
        '  if (u_mode == 3) {',
        '    // Strong RCAS + medium-radius clarity for 3D / CG / live-action',
        '    vec3 amp = clamp(min(min1, 1.0 - max1) / max(max1, vec3(0.0001)), 0.0, 1.0);',
        '    amp = sqrt(amp);',
        '    vec3 w = -amp * (0.21 * noiseGate);',
        '    vec3 rcas = ((t1 + b1 + l1 + r1) * w + c) / (1.0 + 4.0 * w);',
        '    outC = rcas + fineDetail * (0.65 * noiseGate) + medDetail * (0.48 * noiseGate);',
        '    vec3 halo = (maxAll - minAll) * 0.22 + vec3(0.02);',
        '    outC = clamp(outC, max(vec3(0.0), minAll - halo), min(vec3(1.0), maxAll + halo));',
        '  } else {',
        '    // Anime4K Pass 2: crisp line contrast + deblur + gentle saturation clarity',
        '    float isStrong = (u_mode == 2) ? 1.0 : 0.0;',
        '    float fineAmt = mix(1.05, 1.55, isStrong) * noiseGate;',
        '    float medAmt  = mix(0.55, 0.92, isStrong) * noiseGate;',
        '    outC = c + fineDetail * fineAmt + medDetail * medAmt;',
        '    // Subtle dark-line reinforcement without crushing shadows',
        '    float darkDelta = max(0.0, luma(blur2) - luma(c) - 0.012);',
        '    outC -= vec3(darkDelta * mix(0.45, 0.78, isStrong) * noiseGate);',
        '    vec3 halo = (maxAll - minAll) * mix(0.18, 0.28, isStrong) + vec3(0.018);',
        '    outC = clamp(outC, max(vec3(0.0), minAll - halo), min(vec3(1.0), maxAll + halo));',
        '  }',
        '  gl_FragColor = vec4(clamp(outC, 0.0, 1.0), 1.0);',
        '}'
      ].join(LF);

      const compile = (type, src) => {
        const sh = ctx.createShader(type);
        ctx.shaderSource(sh, src);
        ctx.compileShader(sh);
        if (!ctx.getShaderParameter(sh, ctx.COMPILE_STATUS)) {
          throw new Error(ctx.getShaderInfoLog(sh) || 'shader compile error');
        }
        return sh;
      };
      const linkProg = (vs, fs) => {
        const prog = ctx.createProgram();
        ctx.attachShader(prog, compile(ctx.VERTEX_SHADER, vs));
        ctx.attachShader(prog, compile(ctx.FRAGMENT_SHADER, fs));
        ctx.linkProgram(prog);
        if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
          throw new Error(ctx.getProgramInfoLog(prog) || 'program link error');
        }
        return prog;
      };

      const p1 = linkProg(vsFlipY, fsPass1);
      const p2 = linkProg(vsNoFlip, fsPass2);

      const buf = ctx.createBuffer();
      ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
      ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);

      const bindPos = (prog) => {
        ctx.useProgram(prog);
        const loc = ctx.getAttribLocation(prog, 'a_pos');
        ctx.enableVertexAttribArray(loc);
        ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
      };
      bindPos(p1);
      bindPos(p2);

      const vTex = ctx.createTexture();
      ctx.bindTexture(ctx.TEXTURE_2D, vTex);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.NEAREST);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.NEAREST);

      const fTex = ctx.createTexture();
      ctx.bindTexture(ctx.TEXTURE_2D, fTex);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

      const fbo = ctx.createFramebuffer();

      gl = ctx;
      glProgPass1 = p1;
      glProgPass2 = p2;
      glVideoTex = vTex;
      glFbo = fbo;
      glFboTex = fTex;
      glFboW = 0;
      glFboH = 0;
      glP1TexSize = ctx.getUniformLocation(p1, 'u_texSize');
      glP1Mode = ctx.getUniformLocation(p1, 'u_mode');
      glP2Texel = ctx.getUniformLocation(p2, 'u_texel');
      glP2Mode = ctx.getUniformLocation(p2, 'u_mode');
      glReady = true;

      upscaleCanvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        glReady = false;
        stopUpscaleLoop();
        upscaleCanvas.style.display = 'none';
        vid.style.opacity = '1';
      });
      return true;
    } catch (err) {
      glFailed = true;
      try { console.error('[DLbox Upscale]', err); } catch {}
      return false;
    }
  }

  function ensureFboSize(w, h) {
    if (!gl || !glFbo || !glFboTex) return;
    if (glFboW === w && glFboH === h) return;
    gl.bindTexture(gl.TEXTURE_2D, glFboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glFboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    glFboW = w;
    glFboH = h;
  }

  function computeDisplayBox() {
    const vw = vid.videoWidth || 16;
    const vh = vid.videoHeight || 9;
    const sw = stage.clientWidth || 0;
    const sh = stage.clientHeight || 0;
    if (!sw || !sh) return { drawW: 0, drawH: 0, rotScale: 1 };

    let targetAspect = vw / vh;
    if (videoAspectMode === '4:3') targetAspect = 4 / 3;
    else if (videoAspectMode === '16:9') targetAspect = 16 / 9;
    else if (videoAspectMode === '2.35:1') targetAspect = 2.35;
    else if (videoAspectMode === '21:9') targetAspect = 21 / 9;

    let drawW = sw;
    let drawH = sh;
    if (videoAspectMode !== 'fill') {
      const stageAspect = sw / sh;
      if (stageAspect > targetAspect) {
        drawH = sh;
        drawW = sh * targetAspect;
      } else {
        drawW = sw;
        drawH = sw / targetAspect;
      }
    }

    let rotScale = 1;
    const quarter = ((videoRotateDeg % 180) + 180) % 180 === 90;
    if (quarter && drawW > 0 && drawH > 0) {
      rotScale = Math.min(sw / drawH, sh / drawW);
    }
    return { drawW, drawH, rotScale };
  }

  function applyVisualStyle() {
    const box = computeDisplayBox();
    const b = 1 + colorBrightness / 100;
    const c = 1 + colorContrast / 100;
    const s = 1 + colorSaturation / 100;
    const filterStr =
      (colorBrightness === 0 && colorContrast === 0 && colorSaturation === 0)
        ? ''
        : ('brightness(' + b.toFixed(2) + ') contrast(' + c.toFixed(2) + ') saturate(' + s.toFixed(2) + ')');
    const sx = (videoFlipH ? -1 : 1) * box.rotScale;
    const sy = (videoFlipV ? -1 : 1) * box.rotScale;
    const transformStr =
      (videoRotateDeg === 0 && !videoFlipH && !videoFlipV)
        ? ''
        : ('rotate(' + videoRotateDeg + 'deg) scale(' + sx.toFixed(4) + ', ' + sy.toFixed(4) + ')');

    if (box.drawW > 0 && box.drawH > 0) {
      if (videoAspectMode === 'sub_crop') {
        vid.style.width = '100%';
        vid.style.height = '100%';
        vid.style.objectFit = 'cover';
        vid.style.objectPosition = '50% 94%';
        upscaleCanvas.style.width = '100%';
        upscaleCanvas.style.height = '100%';
        upscaleCanvas.style.objectFit = 'cover';
        upscaleCanvas.style.objectPosition = '50% 94%';
      } else if (videoAspectMode === 'auto') {
        vid.style.width = '100%';
        vid.style.height = '100%';
        vid.style.objectFit = 'contain';
        vid.style.objectPosition = '';
        upscaleCanvas.style.width = Math.round(box.drawW) + 'px';
        upscaleCanvas.style.height = Math.round(box.drawH) + 'px';
        upscaleCanvas.style.objectFit = '';
        upscaleCanvas.style.objectPosition = '';
      } else {
        vid.style.width = Math.round(box.drawW) + 'px';
        vid.style.height = Math.round(box.drawH) + 'px';
        vid.style.objectFit = 'fill';
        vid.style.objectPosition = '';
        upscaleCanvas.style.width = Math.round(box.drawW) + 'px';
        upscaleCanvas.style.height = Math.round(box.drawH) + 'px';
        upscaleCanvas.style.objectFit = '';
        upscaleCanvas.style.objectPosition = '';
      }
    }
    vid.style.filter = filterStr;
    vid.style.transform = transformStr;
    upscaleCanvas.style.filter = filterStr;
    upscaleCanvas.style.transform = transformStr;
    updateSubtitleLayout();
  }

  function syncUpscaleCanvasSize() {
    if (upscaleMode === 'off') return;
    const vw = vid.videoWidth || 0;
    const vh = vid.videoHeight || 0;
    const box = computeDisplayBox();
    if (!vw || !vh || !box.drawW || !box.drawH) return;

    upscaleCanvas.style.width = Math.round(box.drawW) + 'px';
    upscaleCanvas.style.height = Math.round(box.drawH) + 'px';

    // Always reconstruct at true high-res (at least 2x source up to 2560w, or display native up to 4K)
    const vidAspect = vw / vh;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.round(box.drawW * dpr);
    const superW = Math.min(2560, vw * 2);
    const targetW = Math.max(1, Math.min(3840, Math.max(displayW, superW)));
    const targetH = Math.max(1, Math.min(2160, Math.round(targetW / vidAspect)));
    if (upscaleCanvas.width !== targetW || upscaleCanvas.height !== targetH) {
      upscaleCanvas.width = targetW;
      upscaleCanvas.height = targetH;
    }
  }

  function drawUpscaleFrame() {
    if (upscaleMode === 'off' || comparingOriginal || !glReady || !gl || vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;
    syncUpscaleCanvasSize();
    const outW = upscaleCanvas.width;
    const outH = upscaleCanvas.height;
    if (!outW || !outH) return;
    const modeNum = upscaleMode === 'anime_strong' ? 2 : (upscaleMode === 'cas' ? 3 : 1);
    try {
      ensureFboSize(outW, outH);

      // Upload raw video frame
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glVideoTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vid);

      // Pass 1: Bicubic 2x + Dark-line thinning -> FBO
      gl.bindFramebuffer(gl.FRAMEBUFFER, glFbo);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(glProgPass1);
      gl.uniform2f(glP1TexSize, vid.videoWidth, vid.videoHeight);
      gl.uniform1i(glP1Mode, modeNum);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 2: Multi-scale detail & RCAS -> Screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(glProgPass2);
      gl.bindTexture(gl.TEXTURE_2D, glFboTex);
      gl.uniform2f(glP2Texel, 1.0 / outW, 1.0 / outH);
      gl.uniform1i(glP2Mode, modeNum);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } catch {
      // ignore transient texture upload errors
    }
  }

  function stopUpscaleLoop() {
    if (vfcHandle !== null && typeof vid.cancelVideoFrameCallback === 'function') {
      try { vid.cancelVideoFrameCallback(vfcHandle); } catch {}
      vfcHandle = null;
    }
    if (rafHandle !== null) {
      cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
  }

  function startUpscaleLoop() {
    stopUpscaleLoop();
    if (upscaleMode === 'off' || !glReady) return;
    drawUpscaleFrame();
    if (typeof vid.requestVideoFrameCallback === 'function') {
      const onFrame = () => {
        if (upscaleMode === 'off' || !glReady) {
          vfcHandle = null;
          return;
        }
        drawUpscaleFrame();
        vfcHandle = vid.requestVideoFrameCallback(onFrame);
      };
      vfcHandle = vid.requestVideoFrameCallback(onFrame);
    } else {
      const onRaf = () => {
        if (upscaleMode === 'off' || !glReady) {
          rafHandle = null;
          return;
        }
        if (!vid.paused) drawUpscaleFrame();
        rafHandle = requestAnimationFrame(onRaf);
      };
      rafHandle = requestAnimationFrame(onRaf);
    }
  }

  function applyUpscaleMode(nextMode, persist, notify) {
    upscaleMode = (nextMode === 'anime' || nextMode === 'anime_strong' || nextMode === 'cas') ? nextMode : 'off';
    if (upscaleMode !== 'off') lastActiveUpscaleMode = upscaleMode;
    comparingOriginal = false;
    if (persist) savePref({ videoUpscalePref: upscaleMode });
    if (upscaleMode === 'off') {
      stopUpscaleLoop();
      upscaleCanvas.style.display = 'none';
      vid.style.opacity = '1';
    } else if (initUpscaleWebGL()) {
      syncUpscaleCanvasSize();
      upscaleCanvas.style.display = 'block';
      vid.style.opacity = '0';
      startUpscaleLoop();
    } else {
      upscaleMode = 'off';
      upscaleCanvas.style.display = 'none';
      vid.style.opacity = '1';
      if (notify) showOsd('当前环境不支持 GPU 超分');
    }
    applyVisualStyle();
    renderUpscaleMenu();
    syncEnhanceSwitchUi();
    if (notify) {
      const opt = UPSCALE_OPTIONS.find((o) => o.key === upscaleMode);
      showOsd(upscaleMode === 'off' ? '关闭超分' : (opt ? opt.label : '超分'));
    }
  }

  function renderUpscaleMenu() {
    const cur = UPSCALE_OPTIONS.find((o) => o.key === upscaleMode) || UPSCALE_OPTIONS[0];
    upscaleBtn.textContent = cur.btnLabel;
    upscaleBtn.classList.toggle('accent', upscaleMode !== 'off');
    upscaleMenu.innerHTML = '';
    UPSCALE_OPTIONS.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pop-item' + (upscaleMode === opt.key ? ' selected' : '');
      btn.innerHTML = '<span>' + opt.label + '</span><span class="pop-check">' + (upscaleMode === opt.key ? '✓' : '') + '</span>';
      btn.onclick = () => {
        closeMenus();
        applyUpscaleMode(opt.key, true, true);
      };
      upscaleMenu.appendChild(btn);
    });
  }

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      applyVisualStyle();
      if (upscaleMode !== 'off' && glReady) {
        syncUpscaleCanvasSize();
        drawUpscaleFrame();
      }
    }).observe(stage);
  }

  /* Subtitle Parsing & Rendering */
  function decodeSubtitleBytes(buf) {
    const u8 = new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
      try { return new TextDecoder('utf-16le').decode(u8); } catch {}
    }
    if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
      try { return new TextDecoder('utf-16be').decode(u8); } catch {}
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(u8);
    } catch {}
    try {
      return new TextDecoder('gb18030').decode(u8);
    } catch {}
    try {
      return new TextDecoder('shift-jis').decode(u8);
    } catch {}
    return new TextDecoder('utf-8').decode(u8);
  }

  function parseTimestampSec(str) {
    const clean = String(str || '').trim().replace(',', '.');
    const parts = clean.split(':');
    if (parts.length === 3) {
      return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
    }
    if (parts.length === 2) {
      return Number(parts[0]) * 60 + Number(parts[1]);
    }
    return NaN;
  }

  function parseSubtitleText(rawText, fileName) {
    const LF = String.fromCharCode(10);
    const CR = String.fromCharCode(13);
    const text = String(rawText || '').replace(new RegExp(CR + LF, 'g'), LF).replace(new RegExp(CR, 'g'), LF);
    const lower = String(fileName || '').toLowerCase();
    const cues = [];

    if (lower.endsWith('.ass') || lower.endsWith('.ssa')) {
      const lines = text.split(LF);
      const tagRe = new RegExp('\\\\{[^}]*\\\\}', 'g');
      const brRe = new RegExp('\\\\\\\\[Nn]', 'g');
      lines.forEach((line) => {
        if (!line.startsWith('Dialogue:')) return;
        const rest = line.slice(9).trim();
        const cols = rest.split(',');
        if (cols.length < 10) return;
        const start = parseTimestampSec(cols[1]);
        const end = parseTimestampSec(cols[2]);
        const body = cols.slice(9).join(',').replace(tagRe, '').replace(brRe, LF).trim();
        if (Number.isFinite(start) && Number.isFinite(end) && body) {
          cues.push({ start, end, text: body });
        }
      });
    } else if (lower.endsWith('.lrc')) {
      const lines = text.split(LF);
      const lrcRe = new RegExp('\\\\[(\\\\d{1,2}:\\\\d{2}(?:\\\\.\\\\d{1,3})?)\\\\]', 'g');
      const rawPoints = [];
      lines.forEach((line) => {
        const times = [];
        let m;
        lrcRe.lastIndex = 0;
        while ((m = lrcRe.exec(line)) !== null) {
          const sec = parseTimestampSec(m[1]);
          if (Number.isFinite(sec)) times.push(sec);
        }
        const body = line.replace(lrcRe, '').trim();
        if (body && times.length > 0) {
          times.forEach((t) => rawPoints.push({ start: t, text: body }));
        }
      });
      rawPoints.sort((a, b) => a.start - b.start);
      for (let i = 0; i < rawPoints.length; i++) {
        const end = (i + 1 < rawPoints.length) ? rawPoints[i + 1].start : rawPoints[i].start + 5;
        cues.push({ start: rawPoints[i].start, end: Math.max(rawPoints[i].start + 0.4, end), text: rawPoints[i].text });
      }
    } else {
      const blocks = text.split(new RegExp(LF + '{2,}'));
      const timeRe = new RegExp('(\\\\d{1,2}:\\\\d{2}:\\\\d{2}[.,]\\\\d{1,3}|\\\\d{1,2}:\\\\d{2}[.,]\\\\d{1,3})\\\\s*-->\\\\s*(\\\\d{1,2}:\\\\d{2}:\\\\d{2}[.,]\\\\d{1,3}|\\\\d{1,2}:\\\\d{2}[.,]\\\\d{1,3})');
      const htmlTagRe = new RegExp('<[^>]+>', 'g');
      blocks.forEach((blk) => {
        const lines = blk.split(LF).map((l) => l.trim()).filter(Boolean);
        let tIdx = -1;
        let m = null;
        for (let i = 0; i < lines.length; i++) {
          const hit = lines[i].match(timeRe);
          if (hit) { tIdx = i; m = hit; break; }
        }
        if (tIdx < 0 || !m) return;
        const start = parseTimestampSec(m[1]);
        const end = parseTimestampSec(m[2]);
        const body = lines.slice(tIdx + 1).join(LF).replace(htmlTagRe, '').trim();
        if (Number.isFinite(start) && Number.isFinite(end) && body) {
          cues.push({ start, end, text: body });
        }
      });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function updateSubtitleLayout() {
    if (!subOverlay || !subText) return;
    const sw = stage.clientWidth || 0;
    const sh = stage.clientHeight || 0;
    const box = computeDisplayBox();
    if (subOutside || !box.drawH || !sh) {
      subOverlay.style.top = subPositionPct + '%';
      subOverlay.style.bottom = 'auto';
      subOverlay.style.transform = 'translateY(-50%)';
    } else {
      const padY = Math.max(0, (sh - box.drawH) / 2);
      const yPx = padY + (box.drawH * subPositionPct) / 100;
      subOverlay.style.top = Math.round(yPx) + 'px';
      subOverlay.style.bottom = 'auto';
      subOverlay.style.transform = 'translateY(-50%)';
    }
    subText.style.fontFamily = subFont;
    subText.style.fontSize = subSize + 'px';
    subText.style.color = subColor;
  }

  function renderCurrentSubtitle() {
    if (!subText) return;
    if (subHidden || !activeSubId) {
      subText.classList.remove('show');
      subText.textContent = '';
      return;
    }
    const track = subTracks.find((t) => t.id === activeSubId);
    if (!track || !track.cues || track.cues.length === 0) {
      subText.classList.remove('show');
      subText.textContent = '';
      return;
    }
    const t = (vid.currentTime || 0) - subOffsetSec;
    const activeLines = [];
    for (let i = 0; i < track.cues.length; i++) {
      const c = track.cues[i];
      if (t >= c.start && t <= c.end) {
        activeLines.push(c.text);
      } else if (c.start > t + 0.5) {
        break;
      }
    }
    if (activeLines.length > 0) {
      subText.textContent = activeLines.join(String.fromCharCode(10));
      subText.classList.add('show');
    } else {
      subText.classList.remove('show');
      subText.textContent = '';
    }
  }

  /* Settings Panel Wiring */
  const spSubSelect = document.getElementById('spSubSelect');
  const spAddSubBtn = document.getElementById('spAddSubBtn');
  const spSubHide = document.getElementById('spSubHide');
  const spSubSyncReset = document.getElementById('spSubSyncReset');
  const spSubSyncMinus = document.getElementById('spSubSyncMinus');
  const spSubSyncPlus = document.getElementById('spSubSyncPlus');
  const spSubSyncInput = document.getElementById('spSubSyncInput');
  const spSubPos = document.getElementById('spSubPos');
  const spSubOutside = document.getElementById('spSubOutside');
  const spSubFont = document.getElementById('spSubFont');
  const spSubSize = document.getElementById('spSubSize');
  const spSubColor = document.getElementById('spSubColor');

  const spAudioTrackSelect = document.getElementById('spAudioTrackSelect');
  const spAddAudioBtn = document.getElementById('spAddAudioBtn');
  const spAudioSyncReset = document.getElementById('spAudioSyncReset');
  const spAudioSyncMinus = document.getElementById('spAudioSyncMinus');
  const spAudioSyncPlus = document.getElementById('spAudioSyncPlus');
  const spAudioSyncInput = document.getElementById('spAudioSyncInput');
  const spChannelSelect = document.getElementById('spChannelSelect');
  const spOutputMode = document.getElementById('spOutputMode');
  const spSurroundSwitch = document.getElementById('spSurroundSwitch');
  const spSurroundState = document.getElementById('spSurroundState');

  const spRotLeft = document.getElementById('spRotLeft');
  const spRotRight = document.getElementById('spRotRight');
  const spFlipH = document.getElementById('spFlipH');
  const spFlipV = document.getElementById('spFlipV');
  const spEnhanceSwitch = document.getElementById('spEnhanceSwitch');
  const spEnhanceState = document.getElementById('spEnhanceState');

  const spBrightRange = document.getElementById('spBrightRange');
  const spBrightVal = document.getElementById('spBrightVal');
  const spContrastRange = document.getElementById('spContrastRange');
  const spContrastVal = document.getElementById('spContrastVal');
  const spSatRange = document.getElementById('spSatRange');
  const spSatVal = document.getElementById('spSatVal');

  function syncEnhanceSwitchUi() {
    const isOn = upscaleMode !== 'off';
    if (spEnhanceSwitch) {
      spEnhanceSwitch.classList.toggle('on', isOn);
      spEnhanceSwitch.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
    if (spEnhanceState) spEnhanceState.textContent = isOn ? '开' : '关';
  }

  function refreshSubSelectUi() {
    spSubSelect.innerHTML = '<option value="">无外挂字幕</option>';
    subTracks.forEach((tr) => {
      const opt = document.createElement('option');
      opt.value = tr.id;
      opt.textContent = tr.name;
      spSubSelect.appendChild(opt);
    });
    spSubSelect.value = activeSubId;
  }

  function refreshAudioTrackSelectUi() {
    spAudioTrackSelect.innerHTML = '<option value="main">原始视频音轨</option>';
    extAudioTracks.forEach((tr) => {
      const opt = document.createElement('option');
      opt.value = tr.id;
      opt.textContent = tr.name;
      spAudioTrackSelect.appendChild(opt);
    });
    spAudioTrackSelect.value = activeAudioTrackId;
  }

  function attachExternalAudioTrack(track) {
    ensureAudioGraph();
    if (!extAudioEl) {
      extAudioEl = document.createElement('audio');
      extAudioEl.preload = 'auto';
      if (audioCtx && extSourceGain) {
        try {
          extMediaSource = audioCtx.createMediaElementSource(extAudioEl);
          extMediaSource.connect(extSourceGain);
        } catch {}
      }
    }
    extAudioEl.src = track.url;
    activeAudioTrackId = track.id;
    applyAudioSettings();
    syncExternalAudio(true);
    refreshAudioTrackSelectUi();
  }

  document.querySelectorAll('.sp-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSettingsTab = btn.getAttribute('data-tab') || 'subtitle';
      document.querySelectorAll('.sp-tab').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.sp-pane').forEach((p) => {
        p.classList.toggle('active', p.getAttribute('data-pane') === activeSettingsTab);
      });
    });
  });

  function loadSubtitleFromBuffer(fileName, arrayBuffer) {
    try {
      const text = decodeSubtitleBytes(arrayBuffer);
      const cues = parseSubtitleText(text, fileName);
      const id = 'sub_' + Date.now();
      subTracks.push({ id, name: fileName, cues });
      activeSubId = id;
      subHidden = false;
      spSubHide.checked = false;
      refreshSubSelectUi();
      updateSubtitleLayout();
      renderCurrentSubtitle();
      showOsd('已加载字幕');
    } catch {
      showOsd('字幕解析失败');
    }
  }

  window.__dlboxPickedSubtitle = function(fileName, base64Data) {
    try {
      const bin = atob(base64Data || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      loadSubtitleFromBuffer(fileName || 'subtitle.srt', bytes.buffer);
    } catch {
      showOsd('字幕解析失败');
    }
  };

  window.__dlboxPickedAudio = function(fileName, filePath) {
    if (!filePath) return;
    fetch('/register-local-audio?token=' + encodeURIComponent(TOKEN), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath })
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((res) => {
        if (!res || !res.url) throw new Error('no url');
        const id = 'aud_' + Date.now();
        const tr = { id, name: fileName || '外挂音轨', url: res.url };
        extAudioTracks.push(tr);
        attachExternalAudioTrack(tr);
        showOsd('已挂载音轨');
      })
      .catch(() => {
        showOsd('音轨加载失败');
      });
  };

  spAddSubBtn.onclick = () => {
    if (hasWebViewHost) {
      postHost('pick-subtitle');
      return;
    }
    subFileInput.value = '';
    subFileInput.click();
  };
  subFileInput.onchange = () => {
    const file = subFileInput.files && subFileInput.files[0];
    if (!file) return;
    file.arrayBuffer().then((buf) => loadSubtitleFromBuffer(file.name, buf)).catch(() => {
      showOsd('字幕解析失败');
    });
  };
  spSubSelect.onchange = () => { activeSubId = spSubSelect.value; renderCurrentSubtitle(); };
  spSubHide.onchange = () => { subHidden = spSubHide.checked; renderCurrentSubtitle(); };
  function setSubSync(val) {
    subOffsetSec = Math.round((Number(val) || 0) * 10) / 10;
    spSubSyncInput.value = String(subOffsetSec);
    renderCurrentSubtitle();
  }
  spSubSyncReset.onclick = () => setSubSync(0);
  spSubSyncMinus.onclick = () => setSubSync(subOffsetSec - 0.5);
  spSubSyncPlus.onclick = () => setSubSync(subOffsetSec + 0.5);
  spSubSyncInput.onchange = () => setSubSync(spSubSyncInput.value);
  spSubPos.oninput = () => { subPositionPct = Number(spSubPos.value) || 86; updateSubtitleLayout(); };
  spSubOutside.onchange = () => { subOutside = spSubOutside.checked; updateSubtitleLayout(); };
  spSubFont.onchange = () => { subFont = spSubFont.value; updateSubtitleLayout(); };
  spSubSize.onchange = () => { subSize = Number(spSubSize.value) || 24; updateSubtitleLayout(); };
  spSubColor.onchange = () => { subColor = spSubColor.value; updateSubtitleLayout(); };

  spAddAudioBtn.onclick = () => {
    if (hasWebViewHost) {
      postHost('pick-audio');
      return;
    }
    audioFileInput.value = '';
    audioFileInput.click();
  };
  audioFileInput.onchange = () => {
    const file = audioFileInput.files && audioFileInput.files[0];
    if (!file) return;
    const id = 'aud_' + Date.now();
    const url = URL.createObjectURL(file);
    const tr = { id, name: file.name, url };
    extAudioTracks.push(tr);
    attachExternalAudioTrack(tr);
    showOsd('已挂载音轨');
  };
  spAudioTrackSelect.onchange = () => {
    const nextId = spAudioTrackSelect.value;
    if (nextId === 'main') {
      activeAudioTrackId = 'main';
      if (extAudioEl) extAudioEl.pause();
      applyAudioSettings();
    } else {
      const tr = extAudioTracks.find((t) => t.id === nextId);
      if (tr) attachExternalAudioTrack(tr);
    }
  };
  function setAudioSync(val) {
    ensureAudioGraph();
    const num = Math.round((Number(val) || 0) * 10) / 10;
    audioSyncOffsetSec = activeAudioTrackId === 'main' ? Math.max(0, Math.min(5, num)) : Math.max(-10, Math.min(10, num));
    spAudioSyncInput.value = String(audioSyncOffsetSec);
    applyAudioSettings();
    syncExternalAudio(true);
  }
  spAudioSyncReset.onclick = () => setAudioSync(0);
  spAudioSyncMinus.onclick = () => setAudioSync(audioSyncOffsetSec - 0.1);
  spAudioSyncPlus.onclick = () => setAudioSync(audioSyncOffsetSec + 0.1);
  spAudioSyncInput.onchange = () => setAudioSync(spAudioSyncInput.value);
  spChannelSelect.onchange = () => { ensureAudioGraph(); audioChannelMode = spChannelSelect.value; applyAudioSettings(); };
  spOutputMode.onchange = () => { ensureAudioGraph(); audioOutputMode = spOutputMode.value; applyAudioSettings(); };
  spSurroundSwitch.onclick = () => {
    ensureAudioGraph();
    virtualSurround = !virtualSurround;
    spSurroundSwitch.classList.toggle('on', virtualSurround);
    spSurroundSwitch.setAttribute('aria-pressed', virtualSurround ? 'true' : 'false');
    spSurroundState.textContent = virtualSurround ? '开' : '关';
    applyAudioSettings();
  };

  document.querySelectorAll('input[name="spAspect"]').forEach((inp) => {
    inp.addEventListener('change', () => {
      if (inp.checked) {
        videoAspectMode = inp.value;
        applyVisualStyle();
        if (upscaleMode !== 'off' && glReady) drawUpscaleFrame();
      }
    });
  });
  spRotLeft.onclick = () => {
    videoRotateDeg = (videoRotateDeg - 90 + 360) % 360;
    applyVisualStyle();
    showOsd('旋转 ' + videoRotateDeg + '°');
  };
  spRotRight.onclick = () => {
    videoRotateDeg = (videoRotateDeg + 90) % 360;
    applyVisualStyle();
    showOsd('旋转 ' + videoRotateDeg + '°');
  };
  spFlipH.onclick = () => {
    videoFlipH = !videoFlipH;
    spFlipH.classList.toggle('active', videoFlipH);
    applyVisualStyle();
  };
  spFlipV.onclick = () => {
    videoFlipV = !videoFlipV;
    spFlipV.classList.toggle('active', videoFlipV);
    applyVisualStyle();
  };
  spEnhanceSwitch.onclick = () => {
    if (upscaleMode === 'off') applyUpscaleMode(lastActiveUpscaleMode || 'anime', true, true);
    else applyUpscaleMode('off', true, true);
  };

  function updateColorUiAndApply() {
    spBrightVal.textContent = String(colorBrightness);
    spContrastVal.textContent = String(colorContrast);
    spSatVal.textContent = String(colorSaturation);
    applyVisualStyle();
  }
  spBrightRange.oninput = () => { colorBrightness = Number(spBrightRange.value) || 0; updateColorUiAndApply(); };
  spContrastRange.oninput = () => { colorContrast = Number(spContrastRange.value) || 0; updateColorUiAndApply(); };
  spSatRange.oninput = () => { colorSaturation = Number(spSatRange.value) || 0; updateColorUiAndApply(); };

  spResetBtn.onclick = () => {
    if (activeSettingsTab === 'subtitle') {
      subHidden = false; spSubHide.checked = false;
      setSubSync(0);
      subPositionPct = 86; spSubPos.value = '86';
      subOutside = false; spSubOutside.checked = false;
      subFont = 'inherit'; spSubFont.value = 'inherit';
      subSize = 24; spSubSize.value = '24';
      subColor = '#ffffff'; spSubColor.value = '#ffffff';
      updateSubtitleLayout();
      renderCurrentSubtitle();
    } else if (activeSettingsTab === 'audio') {
      activeAudioTrackId = 'main';
      if (extAudioEl) extAudioEl.pause();
      refreshAudioTrackSelectUi();
      setAudioSync(0);
      audioChannelMode = 'original'; spChannelSelect.value = 'original';
      audioOutputMode = 'stereo'; spOutputMode.value = 'stereo';
      virtualSurround = false;
      spSurroundSwitch.classList.remove('on');
      spSurroundSwitch.setAttribute('aria-pressed', 'false');
      spSurroundState.textContent = '关';
      applyAudioSettings();
    } else if (activeSettingsTab === 'video') {
      videoAspectMode = 'auto';
      const autoRadio = document.querySelector('input[name="spAspect"][value="auto"]');
      if (autoRadio) autoRadio.checked = true;
      videoRotateDeg = 0;
      videoFlipH = false; spFlipH.classList.remove('active');
      videoFlipV = false; spFlipV.classList.remove('active');
      applyUpscaleMode('off', true, false);
      applyVisualStyle();
    } else if (activeSettingsTab === 'color') {
      colorBrightness = 0; spBrightRange.value = '0';
      colorContrast = 0; spContrastRange.value = '0';
      colorSaturation = 0; spSatRange.value = '0';
      updateColorUiAndApply();
    }
    showOsd('已重置');
  };

  /* Frameless Host Window Drag, Double-Click Maximize & Edge Resize */
  if (hasWebViewHost) {
    let lastTopDownAt = 0;
    let lastTopDownX = 0;
    let lastTopDownY = 0;
    topOverlay.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('.win-controls')) return;
      if (hostFullscreen || document.fullscreenElement) return;
      const now = Date.now();
      const isDbl = (now - lastTopDownAt) < 330 && Math.abs(e.clientX - lastTopDownX) < 8 && Math.abs(e.clientY - lastTopDownY) < 8;
      lastTopDownAt = now;
      lastTopDownX = e.clientX;
      lastTopDownY = e.clientY;
      if (isDbl) {
        lastTopDownAt = 0;
        postHost('toggle-maximize');
      } else {
        postHost('drag');
      }
    });
    document.querySelectorAll('.resize-handle').forEach((el) => {
      el.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        const edge = el.getAttribute('data-edge');
        if (edge) {
          e.preventDefault();
          e.stopPropagation();
          postHost('resize:' + edge);
        }
      });
    });
    if (pinBtn) pinBtn.onclick = (e) => { e.stopPropagation(); postHost('toggle-pin'); };
    if (minBtn) minBtn.onclick = (e) => { e.stopPropagation(); postHost('minimize'); };
    if (maxBtn) maxBtn.onclick = (e) => { e.stopPropagation(); postHost('toggle-maximize'); };
    if (closeWinBtn) closeWinBtn.onclick = (e) => { e.stopPropagation(); try { vid.pause(); } catch {} postHost('close'); };
  }

  upscaleBtn.onclick = (e) => { e.stopPropagation(); toggleMenu('upscale'); };
  qualityBtn.onclick = (e) => { e.stopPropagation(); toggleMenu('quality'); };
  speedBtn.onclick = (e) => { e.stopPropagation(); toggleMenu('speed'); };
  drawerBtn.onclick = (e) => { e.stopPropagation(); drawerBtn.blur(); if (settingsOpen) setSettingsOpen(false); setDrawerOpen(!drawerOpen); };
  settingsBtn.onclick = (e) => { e.stopPropagation(); settingsBtn.blur(); setSettingsOpen(!settingsOpen); };
  spCloseBtn.onclick = () => setSettingsOpen(false);
  lockBtn.onclick = (e) => { e.stopPropagation(); lockBtn.blur(); setUiLocked(true); };
  unlockFloatBtn.onclick = (e) => { e.stopPropagation(); setUiLocked(false); };
  drawerEdgeBtn.onclick = (e) => { e.stopPropagation(); drawerEdgeBtn.blur(); setDrawerOpen(!drawerOpen); };
  drawerCloseBtn.onclick = () => setDrawerOpen(false);
  fsBtn.onclick = toggleFullscreen;

  document.addEventListener('fullscreenchange', () => {
    if (hasWebViewHost) return;
    updateFullscreenUi(Boolean(document.fullscreenElement));
  });

  /* Click / Double-Click Stage */
  stage.addEventListener('click', (e) => {
    if (uiLocked) { scheduleChromeHide(); return; }
    if (openMenuName) { closeMenus(); return; }
    if (settingsOpen) { setSettingsOpen(false); return; }
    if (drawerOpen) { setDrawerOpen(false); return; }
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
      return;
    }
    clickTimer = setTimeout(() => {
      clickTimer = null;
      togglePlayPause();
    }, 210);
  });
  stage.addEventListener('dblclick', () => {
    if (uiLocked) return;
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    toggleFullscreen();
  });

  document.addEventListener('click', (e) => {
    if (openMenuName && !e.target.closest('.menu-anchor')) {
      closeMenus();
    }
    if (settingsOpen && !e.target.closest('#settingsPanel') && !e.target.closest('#settingsBtn')) {
      setSettingsOpen(false);
    }
  });

  [topOverlay, bottomOverlay, drawerEdgeBtn, settingsPanel, unlockFloatBtn].forEach((el) => {
    if (!el) return;
    el.addEventListener('mouseenter', () => { pointerInControls = true; if (chromeTimer) clearTimeout(chromeTimer); setChromeVisible(true); });
    el.addEventListener('mouseleave', () => { pointerInControls = false; scheduleChromeHide(); });
  });
  root.addEventListener('mousemove', () => scheduleChromeHide());

  /* Video Events */
  vid.addEventListener('play', () => {
    if (volumeLevel > 1 || audioChannelMode !== 'original' || audioOutputMode !== 'stereo' || virtualSurround || audioSyncOffsetSec !== 0 || activeAudioTrackId !== 'main') {
      ensureAudioGraph();
    } else if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    updatePlayButton();
    syncExternalAudio(false);
  });
  vid.addEventListener('pause', () => {
    updatePlayButton();
    syncExternalAudio(false);
  });
  vid.addEventListener('timeupdate', () => {
    updateProgressUi();
    renderCurrentSubtitle();
    syncExternalAudio(false);
  });
  vid.addEventListener('progress', updateProgressUi);
  vid.addEventListener('loadedmetadata', () => {
    if (!DATA.items[idx].isHls && vid.videoHeight > 0) {
      currentActualHeight = vid.videoHeight;
      currentActualLabel = vid.videoHeight + 'p';
      renderQualityUi();
    }
    if (pendingInitialSeekSec > 0) {
      const targetSec =
        Number.isFinite(vid.duration) && vid.duration > 1
          ? Math.min(pendingInitialSeekSec, Math.max(0, vid.duration - 0.5))
          : pendingInitialSeekSec;
      pendingInitialSeekSec = 0;
      if (targetSec > 0.5) {
        try {
          vid.currentTime = targetSec;
          showOsd('已同步至 ' + formatTime(targetSec));
        } catch {}
      }
    }
    updateProgressUi();
    applyVisualStyle();
    if (upscaleMode !== 'off' && glReady) {
      syncUpscaleCanvasSize();
      drawUpscaleFrame();
    }
  });
  vid.addEventListener('seeked', () => {
    renderCurrentSubtitle();
    syncExternalAudio(true);
    if (upscaleMode !== 'off' && glReady) drawUpscaleFrame();
  });
  vid.addEventListener('ratechange', () => syncExternalAudio(false));
  vid.addEventListener('waiting', () => spinner.classList.add('show'));
  vid.addEventListener('playing', () => {
    spinner.classList.remove('show');
    errBox.style.display = 'none';
    if (upscaleMode !== 'off' && glReady) startUpscaleLoop();
  });
  vid.addEventListener('canplay', () => spinner.classList.remove('show'));
  vid.addEventListener('ended', () => {
    const nextIdx = getAdjacentIndex(1);
    if (nextIdx >= 0) loadIndex(nextIdx);
  });
  vid.addEventListener('error', () => {
    spinner.classList.remove('show');
    errBox.textContent = '视频加载或解码失败（代码 ' + (vid.error ? vid.error.code : '?') + '），请确认作品是否支持在线播放。';
    errBox.style.display = 'block';
  });

  /* Keyboard Shortcuts */
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') {
        document.activeElement.blur();
        if (settingsOpen) setSettingsOpen(false);
      }
      return;
    }
    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      setUiLocked(!uiLocked);
      return;
    }
    if (uiLocked) return;

    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      setDrawerOpen(!drawerOpen);
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      muteBtn.click();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const step = e.shiftKey ? 15 : 5;
      vid.currentTime = Math.min(vid.duration || vid.currentTime + step, vid.currentTime + step);
      showOsd('+' + step + 's');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const step = e.shiftKey ? 15 : 5;
      vid.currentTime = Math.max(0, vid.currentTime - step);
      showOsd('-' + step + 's');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setVolumeLevel(volumeLevel + 0.1, true);
      showOsd('音量 ' + Math.round(volumeLevel * 100) + '%');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setVolumeLevel(volumeLevel - 0.1, true);
      showOsd(isMuted ? '静音' : '音量 ' + Math.round(volumeLevel * 100) + '%');
    } else if (e.key === '[') {
      const prevIdx = getAdjacentIndex(-1);
      if (prevIdx >= 0) loadIndex(prevIdx);
    } else if (e.key === ']') {
      const nextIdx = getAdjacentIndex(1);
      if (nextIdx >= 0) loadIndex(nextIdx);
    } else if (e.key === 'c' || e.key === 'C') {
      if (upscaleMode !== 'off' && !comparingOriginal && !e.repeat) {
        comparingOriginal = true;
        upscaleCanvas.style.display = 'none';
        vid.style.opacity = '1';
        showOsd('原画');
      }
    } else if (e.key === 'Escape') {
      if (openMenuName) closeMenus();
      else if (settingsOpen) setSettingsOpen(false);
      else if (drawerOpen) setDrawerOpen(false);
      else if (hasWebViewHost && hostFullscreen) postHost('exit-fullscreen');
    }
  });
  window.addEventListener('keyup', (e) => {
    if ((e.key === 'c' || e.key === 'C') && comparingOriginal) {
      comparingOriginal = false;
      if (upscaleMode !== 'off' && glReady) {
        upscaleCanvas.style.display = 'block';
        vid.style.opacity = '0';
        drawUpscaleFrame();
        const opt = UPSCALE_OPTIONS.find((o) => o.key === upscaleMode);
        showOsd(opt ? opt.label : '超分');
      }
    }
  });

  renderSpeedMenu();
  applyUpscaleMode(upscaleMode, false, false);
  updateVolumeUi();
  updatePlayButton();
  loadIndex(idx, true);

  // Auto-close external player window when the main desktop app exits
  let pingFailCount = 0;
  setInterval(() => {
    fetch('/ping?token=' + encodeURIComponent(TOKEN), { cache: 'no-store' })
      .then((r) => {
        if (r.ok) pingFailCount = 0;
        else pingFailCount += 1;
      })
      .catch(() => {
        pingFailCount += 1;
      })
      .finally(() => {
        if (pingFailCount >= 2) {
          try { vid.pause(); } catch {}
          if (hasWebViewHost) postHost('close');
          window.close();
        }
      });
  }, 1500);
</script>
</body>
</html>`;
}

export function stopLocalPlayServer(): void {
  if (localPlayServer) {
    try {
      localPlayServer.close();
    } catch {
      // ignore
    }
    localPlayServer = null;
    localPlayPort = 0;
  }
}

export async function ensureLocalPlayServer(): Promise<number> {
  if (localPlayServer && localPlayPort > 0) return localPlayPort;

  localPlayServer = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const token = reqUrl.searchParams.get('token') || '';
      if (token !== localPlayToken) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (reqUrl.pathname === '/ping') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('ok');
        return;
      }

      if (reqUrl.pathname === '/pref' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              videoQualityPref?: unknown;
              videoVolume?: unknown;
              videoUpscalePref?: unknown;
            };
            const patch: { videoQualityPref?: string; videoVolume?: number; videoUpscalePref?: string } = {};
            if (parsed.videoQualityPref !== undefined) {
              patch.videoQualityPref = normalizeVideoQualityPref(parsed.videoQualityPref);
            }
            if (typeof parsed.videoVolume === 'number' && Number.isFinite(parsed.videoVolume)) {
              patch.videoVolume = Math.max(0, Math.min(2, parsed.videoVolume));
            }
            if (parsed.videoUpscalePref !== undefined) {
              patch.videoUpscalePref = normalizeVideoUpscalePref(parsed.videoUpscalePref);
            }
            if (Object.keys(patch).length > 0) {
              saveSettings(patch);
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(400);
            res.end('Bad Request');
          }
        });
        return;
      }

      if (reqUrl.pathname === '/register-local-audio' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { path?: unknown };
            const rawPath = typeof parsed.path === 'string' ? parsed.path.trim() : '';
            const resolved = rawPath ? path.resolve(rawPath) : '';
            if (
              !resolved ||
              !/\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(resolved) ||
              !fs.existsSync(resolved) ||
              !fs.statSync(resolved).isFile()
            ) {
              res.writeHead(400);
              res.end('Invalid audio path');
              return;
            }
            localVideoAllowedPaths.add(resolved);
            const streamUrl = `/local-stream?token=${encodeURIComponent(localPlayToken)}&path=${encodeURIComponent(resolved)}`;
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, url: streamUrl }));
          } catch {
            res.writeHead(400);
            res.end('Bad Request');
          }
        });
        return;
      }

      if (reqUrl.pathname === '/local-stream') {
        const rawPath = reqUrl.searchParams.get('path') || '';
        const resolved = rawPath ? path.resolve(rawPath) : '';
        if (!resolved || !localVideoAllowedPaths.has(resolved) || !fs.existsSync(resolved)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const stat = fs.statSync(resolved);
        const totalSize = stat.size;
        const mime = inferMimeFromName(resolved) || 'application/octet-stream';
        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
        if (rangeHeader) {
          const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
          let start = m && m[1] ? Number(m[1]) : 0;
          let end = m && m[2] ? Number(m[2]) : totalSize - 1;
          if (!Number.isFinite(start) || start < 0) start = 0;
          if (!Number.isFinite(end) || end >= totalSize) end = totalSize - 1;
          if (start > end || start >= totalSize) {
            res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            'Content-Type': mime,
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store'
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const rs = fs.createReadStream(resolved, { start, end });
          res.on('close', () => rs.destroy());
          rs.pipe(res);
          return;
        }
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': String(totalSize),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const rs = fs.createReadStream(resolved);
        res.on('close', () => rs.destroy());
        rs.pipe(res);
        return;
      }

      if (reqUrl.pathname === '/hls.min.js') {
        const hlsPath = resolveHlsJsPath();
        if (!hlsPath) {
          res.writeHead(404);
          res.end('hls.min.js not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        fs.createReadStream(hlsPath).pipe(res);
        return;
      }

      if (reqUrl.pathname === '/player') {
        const sid = reqUrl.searchParams.get('sid') || '';
        const payload = localVideoSessions.get(sid);
        if (!payload) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Video session not found');
          return;
        }
        const html = buildLocalVideoPlayerHtml(payload, localPlayToken);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }

      if (reqUrl.pathname === '/stream') {
        const targetUrl = reqUrl.searchParams.get('url') || '';
        const fileName = reqUrl.searchParams.get('name') || '';
        if (!targetUrl || !/^https:\/\/[a-z0-9.-]*(?:dlsite\.(?:com|jp)|cloudfront\.net)\//i.test(targetUrl)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        const upstream = net.request({
          method: req.method || 'GET',
          url: targetUrl,
          session: session.defaultSession,
          useSessionCookies: false
        });
        upstream.setHeader('Referer', 'https://play.dlsite.com/');
        upstream.setHeader('Origin', 'https://play.dlsite.com');
        upstream.setHeader('Accept', '*/*');
        const cookie = getPlayCookieHeaderForUrl(targetUrl);
        if (cookie) upstream.setHeader('Cookie', cookie);
        if (typeof req.headers.range === 'string' && req.headers.range) {
          upstream.setHeader('Range', req.headers.range);
        }

        res.on('close', () => {
          try {
            upstream.abort();
          } catch {
            // ignore
          }
        });

        upstream.on('response', (upRes) => {
          const status = upRes.statusCode || 200;
          if (status >= 400) {
            console.log('[localPlayServer] stream error:', { status, targetUrl, fileName });
          }

          const rawCt = String(upRes.headers['content-type'] || '').toLowerCase();
          const isPlaylist =
            status < 400 &&
            (/\.m3u8(?:$|\?)/i.test(targetUrl) || rawCt.includes('mpegurl'));

          if (isPlaylist) {
            const chunks: Buffer[] = [];
            upRes.on('data', (chunk: Buffer) => chunks.push(chunk));
            upRes.on('end', () => {
              if (res.destroyed) return;
              const rawText = Buffer.concat(chunks).toString('utf8');
              const rewritten = rewriteM3u8Playlist(rawText, targetUrl, localPlayToken);
              const buf = Buffer.from(rewritten, 'utf8');
              res.writeHead(200, {
                'content-type': 'application/vnd.apple.mpegurl',
                'content-length': String(buf.length),
                'access-control-allow-origin': '*',
                'cache-control': 'no-store'
              });
              res.end(buf);
            });
            upRes.on('error', () => {
              if (!res.destroyed) res.end();
            });
            return;
          }

          const outHeaders: Record<string, string | string[]> = {};
          for (const [k, v] of Object.entries(upRes.headers)) {
            const lk = k.toLowerCase();
            if (lk === 'content-disposition' || lk === 'transfer-encoding') continue;
            if (v !== undefined) outHeaders[lk] = v;
          }
          outHeaders['accept-ranges'] = 'bytes';
          outHeaders['access-control-allow-origin'] = '*';
          const existingCt = String(outHeaders['content-type'] || '').toLowerCase();
          if (!existingCt || existingCt.includes('octet-stream')) {
            const guessed = inferMimeFromName(fileName) || inferMimeFromName(targetUrl);
            if (guessed) outHeaders['content-type'] = guessed;
          }

          res.writeHead(status, outHeaders);
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          upRes.on('data', (chunk: Buffer) => {
            if (!res.destroyed) res.write(chunk);
          });
          upRes.on('end', () => {
            if (!res.destroyed) res.end();
          });
          upRes.on('error', () => {
            if (!res.destroyed) res.end();
          });
        });

        upstream.on('error', () => {
          if (!res.headersSent) res.writeHead(502);
          if (!res.destroyed) res.end('Upstream error');
        });

        upstream.end();
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end('Internal Error');
    }
  });

  await new Promise<void>((resolve, reject) => {
    localPlayServer!.once('error', reject);
    localPlayServer!.listen(0, '127.0.0.1', () => {
      const addr = localPlayServer!.address();
      if (addr && typeof addr === 'object') {
        localPlayPort = addr.port;
      }
      resolve();
    });
  });

  return localPlayPort;
}

export async function registerLocalVideoSession(payload: MediaViewerPayload): Promise<string> {
  const port = await ensureLocalPlayServer();
  const sid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  localVideoSessions.set(sid, payload);
  // Keep map bounded
  if (localVideoSessions.size > 20) {
    const firstKey = localVideoSessions.keys().next().value;
    if (firstKey) localVideoSessions.delete(firstKey);
  }
  return `http://127.0.0.1:${port}/player?token=${encodeURIComponent(localPlayToken)}&sid=${encodeURIComponent(sid)}`;
}

function getPlayCookieEntryForUrl(
  targetUrl: string
): { prefix: string; cookie: string; workId: string } | null {
  let bestPrefix = '';
  let bestEntry: { cookie: string; workId: string; ts: number } | null = null;
  for (const [prefix, entry] of playCookieCache.entries()) {
    if (targetUrl.startsWith(prefix) && prefix.length > bestPrefix.length) {
      bestPrefix = prefix;
      bestEntry = entry;
    }
  }
  return bestEntry ? { prefix: bestPrefix, cookie: bestEntry.cookie, workId: bestEntry.workId } : null;
}

export function getPlayCookieHeaderForUrl(targetUrl: string): string {
  return getPlayCookieEntryForUrl(targetUrl)?.cookie || '';
}

/**
 * Fetches a CloudFront-signed DLsite Play CDN resource via Electron net.request
 * with useSessionCookies: false so the exact per-work CloudFront Cookie header
 * is never stripped by Fetch forbidden-header rules or polluted by stale jar cookies.
 * Optional timeoutMs guards the wait for response headers without interrupting active streaming bodies.
 */
export function fetchPlayCdnResponse(
  targetUrl: string,
  method = 'GET',
  rangeHeader?: string | null,
  explicitCookieHeader?: string,
  fileNameHint?: string,
  timeoutMs?: number
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = net.request({
      method,
      url: targetUrl,
      session: session.defaultSession,
      useSessionCookies: false
    });
    req.setHeader('Referer', 'https://play.dlsite.com/');
    req.setHeader('Origin', 'https://play.dlsite.com');
    req.setHeader('Accept', '*/*');
    const cookie = explicitCookieHeader || getPlayCookieHeaderForUrl(targetUrl);
    if (cookie) {
      req.setHeader('Cookie', cookie);
    }
    if (rangeHeader) {
      req.setHeader('Range', rangeHeader);
    }

    let settled = false;
    let timeoutTimer: NodeJS.Timeout | null = null;
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      action();
    };

    if (timeoutMs && timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        settle(() => {
          try {
            req.abort();
          } catch {
            // Ignore abort errors on already closed requests
          }
          const err = new Error(`请求超时（${Math.max(1, Math.round(timeoutMs / 1000))} 秒未响应）`);
          err.name = 'TimeoutError';
          reject(err);
        });
      }, timeoutMs);
    }

    req.on('response', (res) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (k.toLowerCase() === 'content-disposition') continue;
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else if (typeof v === 'string') {
          headers.set(k, v);
        }
      }
      headers.set('Access-Control-Allow-Origin', '*');
      if (!headers.has('accept-ranges')) {
        headers.set('Accept-Ranges', 'bytes');
      }
      const status = res.statusCode || 200;
      if (status === 200 && !rangeHeader && !headers.has('cache-control')) {
        headers.set('Cache-Control', 'private, max-age=1800');
      }
      const ct = (headers.get('content-type') || '').toLowerCase();
      if (!ct || ct.includes('octet-stream')) {
        const guessed = (fileNameHint ? inferMimeFromName(fileNameHint) : '') || inferMimeFromName(targetUrl);
        if (guessed) headers.set('Content-Type', guessed);
      }

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          res.on('data', (chunk: Buffer) => {
            try {
              controller.enqueue(new Uint8Array(chunk));
            } catch {
              // Stream already closed
            }
          });
          res.on('end', () => {
            try {
              controller.close();
            } catch {
              // Ignore
            }
          });
          res.on('error', (err) => {
            try {
              controller.error(err);
            } catch {
              // Ignore
            }
          });
        },
        cancel() {
          req.abort();
        }
      });

      const body = status === 204 || status === 304 || method === 'HEAD' ? null : stream;
      settle(() =>
        resolve(
          new Response(body, {
            status,
            statusText: res.statusMessage || '',
            headers
          })
        )
      );
    });

    req.on('error', (err) => settle(() => reject(err)));
    req.end();
  });
}

async function requestPlaySignCookieForWork(
  workId: string,
  allowSsoFallback = true
): Promise<{ ok: boolean; status: number; downloadPrefix: string; cookieHeader: string; errorMessage?: string }> {
  const id = workId.trim().toUpperCase();
  const signUrl = `https://play.dlsite.com/api/v3/download/sign/cookie?workno=${encodeURIComponent(id)}`;

  const fetchOnce = async (): Promise<Response> => {
    return await session.defaultSession.fetch(signUrl, {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json, */*',
        Referer: 'https://play.dlsite.com/'
      },
      signal: AbortSignal.timeout(PLAY_SIGN_TIMEOUT_MS)
    });
  };

  let signRes: Response;
  try {
    signRes = await fetchOnce();
  } catch (firstErr) {
    // One quick automatic retry on transient network/timeout hiccup
    await new Promise((r) => setTimeout(r, 300));
    try {
      signRes = await fetchOnce();
    } catch (retryErr) {
      const timedOut =
        retryErr instanceof Error &&
        (retryErr.name === 'TimeoutError' || retryErr.name === 'AbortError');
      return {
        ok: false,
        status: 0,
        downloadPrefix: '',
        cookieHeader: '',
        errorMessage: timedOut
          ? '连接 DLsite Play 超时，请检查网络或代理后重试'
          : `连接 DLsite Play 失败：${retryErr instanceof Error ? retryErr.message : String(retryErr)}`
      };
    }
  }

  let ct = (signRes.headers.get('content-type') || '').toLowerCase();
  if (allowSsoFallback && (signRes.status === 401 || signRes.status === 403 || !ct.includes('application/json'))) {
    const auth = await ensureDlsitePlaySession(15000, true);
    if (!auth.ok) {
      return {
        ok: false,
        status: signRes.status,
        downloadPrefix: '',
        cookieHeader: '',
        errorMessage: '尚未完成 DLsite Play 授权，请先确认已登录账号'
      };
    }
    try {
      signRes = await fetchOnce();
      ct = (signRes.headers.get('content-type') || '').toLowerCase();
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return {
        ok: false,
        status: 0,
        downloadPrefix: '',
        cookieHeader: '',
        errorMessage: timedOut
          ? '连接 DLsite Play 超时，请检查网络或代理后重试'
          : `获取授权失败：${err instanceof Error ? err.message : String(err)}`
      };
    }
  }

  if (!signRes.ok) {
    return {
      ok: false,
      status: signRes.status,
      downloadPrefix: '',
      cookieHeader: '',
      errorMessage: `该作品暂不支持 DLsite Play 在线内容（HTTP ${signRes.status}）`
    };
  }

  const signJson = (await signRes.json().catch(() => null)) as Record<string, unknown> | null;
  const downloadPrefix = normalizePrefix(signJson?.url);
  if (!downloadPrefix) {
    return {
      ok: false,
      status: signRes.status,
      downloadPrefix: '',
      cookieHeader: '',
      errorMessage: '未能获取到 DLsite Play 在线资源地址'
    };
  }

  const signedCookieMap: Record<string, string> = {};
  if (signJson?.cookies && typeof signJson.cookies === 'object' && !Array.isArray(signJson.cookies)) {
    for (const [k, v] of Object.entries(signJson.cookies as Record<string, unknown>)) {
      if (k && typeof v === 'string' && v.trim()) {
        signedCookieMap[k] = v.trim();
      }
    }
  }
  if (Object.keys(signedCookieMap).length === 0) {
    Object.assign(signedCookieMap, parseSetCookieHeaders(signRes));
  }
  const cookieHeader = Object.entries(signedCookieMap)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  if (cookieHeader) {
    playCookieCache.set(downloadPrefix, { cookie: cookieHeader, workId: id, ts: Date.now() });
  }
  return { ok: true, status: signRes.status, downloadPrefix, cookieHeader };
}

async function refreshWorkSignCookieSingleFlight(workId: string): Promise<string> {
  const id = workId.trim().toUpperCase();
  if (!id) return '';
  const existing = playSignRefreshInFlight.get(id);
  if (existing) return existing;
  const promise = requestPlaySignCookieForWork(id, true)
    .then((res) => (res.ok ? res.cookieHeader : ''))
    .catch(() => '')
    .finally(() => {
      if (playSignRefreshInFlight.get(id) === promise) {
        playSignRefreshInFlight.delete(id);
      }
    });
  playSignRefreshInFlight.set(id, promise);
  return promise;
}

/**
 * Proxies a DLsite Play CDN request with header-timeout protection, automatic CloudFront cookie
 * re-signing on 401/403 (e.g. expired cookies after idle or app restart), and 1 transient retry.
 */
export async function fetchPlayCdnWithAutoRetry(
  targetUrl: string,
  method = 'GET',
  rangeHeader?: string | null,
  fileNameHint?: string,
  workIdHint?: string
): Promise<Response> {
  const entry = getPlayCookieEntryForUrl(targetUrl);
  const resolvedWorkId = (workIdHint || entry?.workId || '').trim().toUpperCase();
  const isIdempotent = method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD';
  const timeoutMs = PLAY_CDN_MEDIA_TIMEOUT_MS;

  let cookie = entry?.cookie || '';
  if (!cookie && resolvedWorkId) {
    cookie = await refreshWorkSignCookieSingleFlight(resolvedWorkId);
  }

  let res: Response;
  try {
    res = await fetchPlayCdnResponse(targetUrl, method, rangeHeader, cookie || undefined, fileNameHint, timeoutMs);
  } catch (err) {
    if (!isIdempotent) throw err;
    await new Promise((r) => setTimeout(r, 350));
    const latestCookie = getPlayCookieHeaderForUrl(targetUrl) || cookie;
    res = await fetchPlayCdnResponse(
      targetUrl,
      method,
      rangeHeader,
      latestCookie || undefined,
      fileNameHint,
      timeoutMs
    );
  }

  if ((res.status === 401 || res.status === 403) && resolvedWorkId && isIdempotent) {
    try {
      await res.body?.cancel();
    } catch {
      // Ignore cancel error
    }
    const freshCookie = await refreshWorkSignCookieSingleFlight(resolvedWorkId);
    if (freshCookie) {
      return await fetchPlayCdnResponse(
        targetUrl,
        method,
        rangeHeader,
        freshCookie,
        fileNameHint,
        timeoutMs
      );
    }
  }

  return res;
}

function parseSetCookieHeaders(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  const headersAny = res.headers as unknown as { getSetCookie?: () => string[] };
  const rawList: string[] =
    typeof headersAny.getSetCookie === 'function'
      ? headersAny.getSetCookie()
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie') as string]
        : [];

  for (const line of rawList) {
    // Handle single or comma-joined Set-Cookie lines carefully by splitting on cookie name=value pairs
    const parts = line.split(/,(?=\s*[^;=,\s]+=)/g);
    for (const part of parts) {
      const firstSeg = part.split(';')[0]?.trim();
      if (!firstSeg) continue;
      const eq = firstSeg.indexOf('=');
      if (eq <= 0) continue;
      const name = firstSeg.slice(0, eq).trim();
      const value = firstSeg.slice(eq + 1).trim();
      if (name && value) {
        out[name] = value;
      }
    }
  }
  return out;
}

function normalizePrefix(url: unknown): string {
  if (typeof url !== 'string' || !url.trim()) return '';
  const trimmed = url.trim();
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

function toProxyUrl(targetUrl: string, fileName?: string, workId?: string): string {
  const namePart = fileName ? `&name=${encodeURIComponent(fileName)}` : '';
  const widPart = workId ? `&wid=${encodeURIComponent(workId)}` : '';
  return `dlsite-play://proxy?url=${encodeURIComponent(targetUrl)}${namePart}${widPart}`;
}

function parseDurationSeconds(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.round(val);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
    }
    const parts = trimmed.split(':').map((p) => Number(p));
    if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  return undefined;
}

function inferMediaKindFromName(name: string): PlayMediaKind {
  const lower = name.toLowerCase();
  if (/\.(mp3|wav|m4a|flac|ogg|aac|opus|wma)$/.test(lower)) return 'audio';
  if (/\.(mp4|webm|mov|m4v|mkv|avi|wmv|flv|ts|m2ts|mpg|mpeg)$/.test(lower)) return 'video';
  if (/\.(jpg|jpeg|png|webp|gif|bmp|avif)$/.test(lower)) return 'image';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.(txt|md|lrc|srt|vtt|csv|log)$/.test(lower)) return 'text';
  return 'other';
}

function resolveFileMeta(
  fileName: string,
  hashname: string,
  playfileMap: Record<string, any>,
  downloadPrefix: string,
  workId: string
): Partial<PlayTreeNode> {
  const pf = (hashname && playfileMap[hashname]) || null;
  const pfType = typeof pf?.type === 'string' ? pf.type.toLowerCase() : '';

  let mediaKind: PlayMediaKind = inferMediaKindFromName(fileName);
  if (pf?.audio?.optimized?.name || pfType === 'audio') mediaKind = 'audio';
  else if (pf?.video?.optimized?.name || pf?.movie?.optimized?.name || pfType === 'video' || pfType === 'movie') mediaKind = 'video';
  else if (pf?.image?.optimized?.name || pfType === 'image') mediaKind = 'image';
  else if (pf?.pdf?.optimized?.name || pfType === 'pdf') mediaKind = 'pdf';
  else if (pf?.text?.optimized?.name || pfType === 'text') mediaKind = 'text';

  let optimizedName = '';
  let durationSec: number | undefined;
  let fileSize: number | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let crypt = false;

  if (mediaKind === 'audio') {
    const opt = pf?.audio?.optimized || pf?.optimized;
    optimizedName = typeof opt?.name === 'string' ? opt.name : '';
    durationSec = parseDurationSeconds(opt?.duration ?? pf?.audio?.duration ?? pf?.duration);
    fileSize = Number(opt?.size ?? opt?.length ?? pf?.size ?? pf?.length) || undefined;
  } else if (mediaKind === 'video') {
    const opt = pf?.video?.optimized || pf?.movie?.optimized || pf?.optimized;
    const rawOptName = typeof opt?.name === 'string' ? opt.name : '';
    // Preserve optimized video (including HLS .m3u8 and direct .mp4/.webm) since DLsite Play CDN serves videos via optimized/
    optimizedName = rawOptName;
    durationSec = parseDurationSeconds(opt?.duration ?? pf?.video?.duration ?? pf?.movie?.duration ?? pf?.duration);
    fileSize = Number(opt?.size ?? opt?.length ?? pf?.size ?? pf?.length) || undefined;
  } else if (mediaKind === 'image') {
    const opt = pf?.image?.optimized || pf?.optimized;
    optimizedName = typeof opt?.name === 'string' ? opt.name : '';
    width = Number(opt?.width) || undefined;
    height = Number(opt?.height) || undefined;
    fileSize = Number(opt?.size ?? pf?.size) || undefined;
    // DLsite Play marks puzzle-scrambled images with crypt: true (or 12+ hex hash name with width/height)
    crypt =
      opt?.crypt === true ||
      (opt?.crypt !== false &&
        Boolean(optimizedName) &&
        Boolean(width && height) &&
        /^[a-z0-9]{12,}\.[a-z0-9]+$/i.test(optimizedName));
  } else if (mediaKind === 'pdf') {
    const opt = pf?.pdf?.optimized || pf?.optimized;
    const rawOptName = typeof opt?.name === 'string' ? opt.name : '';
    // Only use optimized PDF if it's actually a .pdf file; otherwise serve the original files/<hashname>
    optimizedName = /\.pdf$/i.test(rawOptName) ? rawOptName : '';
    fileSize = Number(opt?.size ?? opt?.length ?? pf?.size ?? pf?.length) || undefined;
  } else if (mediaKind === 'text') {
    const opt = pf?.text?.optimized || pf?.optimized;
    optimizedName = typeof opt?.name === 'string' ? opt.name : '';
    fileSize = Number(opt?.size ?? pf?.size) || undefined;
  }

  let mediaUrl = '';
  if (optimizedName) {
    mediaUrl = toProxyUrl(`${downloadPrefix}optimized/${optimizedName}`, fileName, workId);
  } else if (hashname) {
    mediaUrl = toProxyUrl(`${downloadPrefix}files/${hashname}`, fileName, workId);
  }

  return {
    hashname,
    mediaKind,
    mediaUrl,
    durationSec,
    fileSize,
    width,
    height,
    crypt,
    optimizedName
  };
}

/**
 * Serves a local installed media file over dlsite-play://local-file with Range (206) support.
 */
export function serveLocalPlayFile(
  localPath: string,
  method: string,
  rangeHeader: string | null
): Response {
  const stat = fs.statSync(localPath);
  const totalSize = stat.size;
  const mime = inferMimeFromName(localPath);
  const baseHeaders: Record<string, string> = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store'
  };

  if (method.toUpperCase() === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(totalSize)
      }
    });
  }

  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/i);
    if (match) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : totalSize - 1;
      if (!match[1] && match[2]) {
        // Suffix byte range: bytes=-N
        const suffix = Number(match[2]);
        start = Math.max(0, totalSize - suffix);
        end = totalSize - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= totalSize) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes */${totalSize}`
          }
        });
      }
      end = Math.min(end, totalSize - 1);
      const chunkSize = end - start + 1;
      const stream = Readable.toWeb(fs.createReadStream(localPath, { start, end })) as ReadableStream;
      return new Response(stream, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Content-Length': String(chunkSize)
        }
      });
    }
  }

  const stream = Readable.toWeb(fs.createReadStream(localPath)) as ReadableStream;
  return new Response(stream, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(totalSize)
    }
  });
}

function buildLocalWorkContent(workId: string, installDir: string): PlayWorkContentResult {
  let totalFiles = 0;
  const walkDir = (dir: string, relPrefix: string): PlayTreeNode[] => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    const nodes: PlayTreeNode[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        const children = walkDir(fullPath, relPath);
        if (children.length > 0) {
          nodes.push({
            type: 'folder',
            name: entry.name,
            path: relPath,
            children
          });
        }
      } else if (entry.isFile()) {
        totalFiles += 1;
        let fileSize: number | undefined;
        try {
          fileSize = fs.statSync(fullPath).size;
        } catch {
          // ignore
        }
        nodes.push({
          type: 'file',
          name: entry.name,
          path: relPath,
          mediaKind: inferMediaKindFromName(entry.name),
          mediaUrl: `dlsite-play://local-file?path=${encodeURIComponent(fullPath)}`,
          fileSize
        });
      }
    }
    return nodes;
  };

  const tree = walkDir(installDir, '');
  return {
    ok: true,
    workId,
    tree,
    totalFiles
  };
}

/**
 * Fetches the signed DLsite Play folder/file tree (ziptree.json) for native in-app playback/reading.
 * Fast-path: calls sign/cookie directly (skipping the heavy full-library /content/sales call),
 * with per-stage timeout protection, transient retry, 15-minute memory cache, and in-flight dedup.
 */
export async function fetchPlayWorkContent(
  workId: string,
  forceRefresh = false
): Promise<PlayWorkContentResult> {
  const id = String(workId || '').trim().toUpperCase();
  if (!id) {
    return { ok: false, workId: id, tree: [], totalFiles: 0, message: '无效的作品编号' };
  }

  const localWork = getWork(id);
  const hasLocalDir = Boolean(localWork?.installDir && fs.existsSync(localWork.installDir));
  if (localWork && (!localWork.isOwned || !/^[RVB]J\d{6,8}$/i.test(id))) {
    if (hasLocalDir && localWork.installDir) {
      return buildLocalWorkContent(id, localWork.installDir);
    }
    return {
      ok: false,
      workId: id,
      tree: [],
      totalFiles: 0,
      message: '请先下载安装后再在本地播放'
    };
  }

  if (!forceRefresh) {
    const cached = playWorkTreeCache.get(id);
    if (cached && cached.result.ok && Date.now() - cached.ts < PLAY_TREE_CACHE_TTL_MS) {
      return cached.result;
    }
    const existingFlight = playWorkInFlight.get(id);
    if (existingFlight) {
      return existingFlight;
    }
  } else {
    playWorkTreeCache.delete(id);
  }

  const task = (async (): Promise<PlayWorkContentResult> => {
    try {
      const signResult = await requestPlaySignCookieForWork(id, true);
      if (!signResult.ok) {
        if (hasLocalDir && localWork?.installDir) {
          return buildLocalWorkContent(id, localWork.installDir);
        }
        return {
          ok: false,
          workId: id,
          tree: [],
          totalFiles: 0,
          message: signResult.errorMessage || `获取作品授权失败（HTTP ${signResult.status}）`
        };
      }

      const { downloadPrefix, cookieHeader } = signResult;
      const treeUrl = `${downloadPrefix}ziptree.json`;

      let treeRes: Response;
      try {
        treeRes = await fetchPlayCdnResponse(
          treeUrl,
          'GET',
          null,
          cookieHeader,
          'ziptree.json',
          PLAY_TREE_TIMEOUT_MS
        );
      } catch (firstErr) {
        await new Promise((r) => setTimeout(r, 350));
        try {
          treeRes = await fetchPlayCdnResponse(
            treeUrl,
            'GET',
            null,
            cookieHeader,
            'ziptree.json',
            PLAY_TREE_TIMEOUT_MS
          );
        } catch (retryErr) {
          if (hasLocalDir && localWork?.installDir) {
            return buildLocalWorkContent(id, localWork.installDir);
          }
          const timedOut = retryErr instanceof Error && retryErr.name === 'TimeoutError';
          return {
            ok: false,
            workId: id,
            tree: [],
            totalFiles: 0,
            message: timedOut
              ? '获取 DLsite Play 作品目录超时，请检查网络后重试'
              : `加载作品目录失败：${retryErr instanceof Error ? retryErr.message : String(retryErr)}`
          };
        }
      }

      if (!treeRes.ok) {
        const errSnippet = await treeRes.text().catch(() => '');
        console.log('[dlsitePlay] ziptree.json failed:', {
          workId: id,
          status: treeRes.status,
          bodySnippet: errSnippet.slice(0, 200)
        });
        if (hasLocalDir && localWork?.installDir) {
          return buildLocalWorkContent(id, localWork.installDir);
        }
        return {
          ok: false,
          workId: id,
          tree: [],
          totalFiles: 0,
          message: `加载作品目录失败（HTTP ${treeRes.status}）`
        };
      }

      const ziptree = (await treeRes.json().catch(() => null)) as {
        tree?: any[];
        playfile?: Record<string, any>;
      } | null;

      if (!ziptree || !Array.isArray(ziptree.tree)) {
        return {
          ok: false,
          workId: id,
          tree: [],
          totalFiles: 0,
          message: '作品目录结构为空'
        };
      }

      const playfileMap = ziptree.playfile || {};
      let totalFiles = 0;

      const convertNodes = (rawNodes: any[], parentPath: string): PlayTreeNode[] => {
        const out: PlayTreeNode[] = [];
        for (const raw of rawNodes) {
          if (!raw || typeof raw !== 'object') continue;
          const name = String(raw.name || '').trim();
          if (!name) continue;
          const nodePath = parentPath ? `${parentPath}/${name}` : name;

          if (raw.type === 'folder') {
            const children = convertNodes(Array.isArray(raw.children) ? raw.children : [], nodePath);
            out.push({
              type: 'folder',
              name,
              path: nodePath,
              children
            });
          } else if (raw.type === 'file') {
            totalFiles += 1;
            const hashname = typeof raw.hashname === 'string' ? raw.hashname : '';
            const meta = resolveFileMeta(name, hashname, playfileMap, downloadPrefix, id);
            out.push({
              type: 'file',
              name,
              path: nodePath,
              ...meta
            });
          }
        }
        return out;
      };

      const tree = convertNodes(ziptree.tree, '');
      const result: PlayWorkContentResult = {
        ok: true,
        workId: id,
        tree,
        totalFiles
      };
      playWorkTreeCache.set(id, { result, ts: Date.now() });
      return result;
    } catch (err) {
      if (hasLocalDir && localWork?.installDir) {
        return buildLocalWorkContent(id, localWork.installDir);
      }
      return {
        ok: false,
        workId: id,
        tree: [],
        totalFiles: 0,
        message: err instanceof Error ? err.message : String(err)
      };
    }
  })();

  playWorkInFlight.set(id, task);
  try {
    return await task;
  } finally {
    if (playWorkInFlight.get(id) === task) {
      playWorkInFlight.delete(id);
    }
  }
}
