import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { app, net, session } from 'electron';
import type { MediaViewerPayload, PlayMediaKind, PlayTreeNode, PlayWorkContentResult } from '../shared/types';
import { getWork } from './db';
import { ensureDlsitePlaySession } from './dlsite';

const playCookieCache = new Map<string, string>();
const PLAY_SIGN_TIMEOUT_MS = 15_000;
const PLAY_TREE_TIMEOUT_MS = 20_000;
const localPlayToken = crypto.randomBytes(16).toString('hex');
const localVideoSessions = new Map<string, MediaViewerPayload>();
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

function unwrapProxyUrl(mediaUrl: string): { targetUrl: string; fileName: string } {
  if (mediaUrl.startsWith('dlsite-play://')) {
    try {
      const u = new URL(mediaUrl);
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

function buildLocalVideoPlayerHtml(payload: MediaViewerPayload, token: string): string {
  const items = payload.items.map((item) => {
    const { targetUrl, fileName } = unwrapProxyUrl(item.mediaUrl || '');
    const effectiveName = fileName || item.name || 'video.mp4';
    const isHls = /\.m3u8(?:$|\?)/i.test(targetUrl) || /\.m3u8$/i.test(item.optimizedName || '');
    const streamUrl = `/stream?token=${encodeURIComponent(token)}&url=${encodeURIComponent(targetUrl)}&name=${encodeURIComponent(effectiveName)}`;
    return { name: item.name, streamUrl, isHls };
  });
  const initIdx = Math.max(0, Math.min(items.length - 1, payload.initialIndex || 0));
  const dataJson = JSON.stringify({
    workTitle: payload.workTitle || payload.workId,
    items,
    initialIndex: initIdx
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(payload.workTitle || payload.workId)} - 动画播放</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; background: #070b14; color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; overflow: hidden; }
  .app { display: flex; flex-direction: column; width: 100%; height: 100%; }
  .topbar { height: 48px; padding: 0 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; background: rgba(15, 23, 42, 0.92); border-bottom: 1px solid rgba(255,255,255,0.08); flex-shrink: 0; }
  .left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .badge { padding: 2px 8px; border-radius: 5px; background: rgba(14,165,233,0.22); border: 1px solid rgba(56,189,248,0.35); color: #7dd3fc; font-size: 11px; font-weight: 700; flex-shrink: 0; }
  .title { font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 340px; }
  .sub { font-size: 12px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 280px; }
  .actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  select, button { padding: 5px 10px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.16); background: rgba(30,41,59,0.85); color: #e2e8f0; font-size: 12px; font-weight: 600; cursor: pointer; }
  select { max-width: 220px; }
  button:hover:not(:disabled) { background: rgba(51,65,85,0.95); border-color: rgba(125,211,252,0.45); }
  button:disabled { opacity: 0.4; cursor: not-allowed; }
  .stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: #000; position: relative; }
  video { width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain; outline: none; background: #000; }
  .err { position: absolute; padding: 12px 18px; border-radius: 10px; background: rgba(127,29,29,0.88); color: #fecaca; font-size: 13px; display: none; }
</style>
</head>
<body>
<div class="app">
  <div class="topbar">
    <div class="left">
      <span class="badge">硬件解码播放</span>
      <span class="title" id="workTitle"></span>
      <span class="sub" id="epName"></span>
    </div>
    <div class="actions">
      <button id="prevBtn" type="button">上一集</button>
      <select id="epSelect" style="display:none"></select>
      <button id="nextBtn" type="button">下一集</button>
      <button id="fsBtn" type="button">全屏</button>
    </div>
  </div>
  <div class="stage">
    <video id="vid" controls autoplay playsinline></video>
    <div id="errBox" class="err"></div>
  </div>
</div>
<script src="/hls.min.js?token=${encodeURIComponent(token)}"></script>
<script>
  const DATA = ${dataJson};
  let idx = DATA.initialIndex || 0;
  let hlsInstance = null;
  const vid = document.getElementById('vid');
  const epName = document.getElementById('epName');
  const workTitle = document.getElementById('workTitle');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const epSelect = document.getElementById('epSelect');
  const fsBtn = document.getElementById('fsBtn');
  const errBox = document.getElementById('errBox');

  workTitle.textContent = DATA.workTitle;
  if (DATA.items.length > 1) {
    epSelect.style.display = 'inline-block';
    DATA.items.forEach((it, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = String(i + 1).padStart(2, '0') + '. ' + it.name;
      epSelect.appendChild(opt);
    });
    epSelect.onchange = () => loadIndex(Number(epSelect.value));
  } else {
    prevBtn.style.display = 'none';
    nextBtn.style.display = 'none';
  }

  function loadIndex(nextIdx) {
    idx = Math.max(0, Math.min(DATA.items.length - 1, nextIdx));
    const item = DATA.items[idx];
    if (!item) return;
    errBox.style.display = 'none';
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch {}
      hlsInstance = null;
    }
    epName.textContent = item.name + (DATA.items.length > 1 ? ' (' + (idx + 1) + '/' + DATA.items.length + ')' : '');
    if (DATA.items.length > 1) epSelect.value = String(idx);
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx >= DATA.items.length - 1;

    if (item.isHls && window.Hls && window.Hls.isSupported()) {
      hlsInstance = new window.Hls({ enableWorker: true, lowLatencyMode: false });
      hlsInstance.loadSource(item.streamUrl);
      hlsInstance.attachMedia(vid);
      hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
        vid.play().catch(() => {});
      });
      hlsInstance.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (data && data.fatal) {
          errBox.textContent = 'HLS 视频流加载失败（' + (data.details || data.type || 'unknown') + '）';
          errBox.style.display = 'block';
        }
      });
    } else {
      vid.src = item.streamUrl;
      vid.play().catch(() => {});
    }
  }

  prevBtn.onclick = () => loadIndex(idx - 1);
  nextBtn.onclick = () => loadIndex(idx + 1);
  fsBtn.onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  };
  vid.onended = () => { if (idx + 1 < DATA.items.length) loadIndex(idx + 1); };
  vid.onerror = () => {
    errBox.textContent = '视频加载或解码失败（代码 ' + (vid.error ? vid.error.code : '?') + '），请确认作品是否支持在线播放。';
    errBox.style.display = 'block';
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') fsBtn.click();
  });
  loadIndex(idx);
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

export function getPlayCookieHeaderForUrl(targetUrl: string): string {
  let bestPrefix = '';
  let bestCookie = '';
  for (const [prefix, cookie] of playCookieCache.entries()) {
    if (targetUrl.startsWith(prefix) && prefix.length > bestPrefix.length) {
      bestPrefix = prefix;
      bestCookie = cookie;
    }
  }
  return bestCookie;
}

/**
 * Fetches a CloudFront-signed DLsite Play CDN resource via Electron net.request
 * with useSessionCookies: false so the exact per-work CloudFront Cookie header
 * is never stripped by Fetch forbidden-header rules or polluted by stale jar cookies.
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
      // Only guard the wait for response headers; already-streaming bodies are unaffected.
      timeoutTimer = setTimeout(() => {
        settle(() => {
          try {
            req.abort();
          } catch {
            // Ignore abort errors on an already closed request
          }
          const timeoutError = new Error(
            `请求超时（${Math.max(1, Math.round(timeoutMs / 1000))} 秒未收到响应）`
          );
          timeoutError.name = 'TimeoutError';
          reject(timeoutError);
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

      const status = res.statusCode || 200;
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

function toProxyUrl(targetUrl: string, fileName?: string): string {
  const namePart = fileName ? `&name=${encodeURIComponent(fileName)}` : '';
  return `dlsite-play://proxy?url=${encodeURIComponent(targetUrl)}${namePart}`;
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
  downloadPrefix: string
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
    mediaUrl = toProxyUrl(`${downloadPrefix}optimized/${optimizedName}`, fileName);
  } else if (hashname) {
    mediaUrl = toProxyUrl(`${downloadPrefix}files/${hashname}`, fileName);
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
 */
export async function fetchPlayWorkContent(workId: string): Promise<PlayWorkContentResult> {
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

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) {
    if (hasLocalDir && localWork?.installDir) {
      return buildLocalWorkContent(id, localWork.installDir);
    }
    return {
      ok: false,
      workId: id,
      tree: [],
      totalFiles: 0,
      message: '尚未完成 DLsite Play 授权，请先在库中点击一次同步或确认已登录'
    };
  }

  try {
    const signUrl = `https://play.dlsite.com/api/v3/download/sign/cookie?workno=${encodeURIComponent(id)}`;
    let signRes: Response;
    try {
      signRes = await session.defaultSession.fetch(signUrl, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json, */*',
          Referer: 'https://play.dlsite.com/'
        },
        signal: AbortSignal.timeout(PLAY_SIGN_TIMEOUT_MS)
      });
    } catch (signErr) {
      if (hasLocalDir && localWork?.installDir) {
        return buildLocalWorkContent(id, localWork.installDir);
      }
      const signTimedOut =
        signErr instanceof Error &&
        (signErr.name === 'TimeoutError' || signErr.name === 'AbortError');
      console.log('[dlsitePlay] sign/cookie request failed:', {
        workId: id,
        error: signErr instanceof Error ? signErr.message : String(signErr)
      });
      return {
        ok: false,
        workId: id,
        tree: [],
        totalFiles: 0,
        message: signTimedOut
          ? '连接 DLsite Play 超时，请检查网络后重试'
          : `获取 DLsite Play 授权失败：${signErr instanceof Error ? signErr.message : String(signErr)}`
      };
    }

    if (!signRes.ok) {
      if (hasLocalDir && localWork?.installDir) {
        return buildLocalWorkContent(id, localWork.installDir);
      }
      return {
        ok: false,
        workId: id,
        tree: [],
        totalFiles: 0,
        message: `该作品暂不支持 DLsite Play 在线内容（HTTP ${signRes.status}）`
      };
    }

    const signJson = (await signRes.json().catch(() => null)) as Record<string, unknown> | null;
    const downloadPrefix = normalizePrefix(signJson?.url);
    if (!downloadPrefix) {
      return {
        ok: false,
        workId: id,
        tree: [],
        totalFiles: 0,
        message: '未能获取到 DLsite Play 在线资源地址'
      };
    }

    // Extract ONLY the fresh per-work CloudFront signed cookies from signJson.cookies (fallback Set-Cookie)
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
      playCookieCache.set(downloadPrefix, cookieHeader);
    }

    console.log('[dlsitePlay] sign/cookie:', {
      workId: id,
      downloadPrefix,
      signedCookieKeys: Object.keys(signedCookieMap)
    });

    let treeRes: Response;
    try {
      treeRes = await fetchPlayCdnResponse(
        `${downloadPrefix}ziptree.json`,
        'GET',
        null,
        cookieHeader,
        undefined,
        PLAY_TREE_TIMEOUT_MS
      );
    } catch (treeErr) {
      if (hasLocalDir && localWork?.installDir) {
        return buildLocalWorkContent(id, localWork.installDir);
      }
      const treeTimedOut = treeErr instanceof Error && treeErr.name === 'TimeoutError';
      console.log('[dlsitePlay] ziptree.json request failed:', {
        workId: id,
        error: treeErr instanceof Error ? treeErr.message : String(treeErr)
      });
      return {
        ok: false,
        workId: id,
        tree: [],
        totalFiles: 0,
        message: treeTimedOut
          ? '获取 DLsite Play 作品目录超时，请检查网络后重试'
          : `加载作品目录失败：${treeErr instanceof Error ? treeErr.message : String(treeErr)}`
      };
    }

    if (!treeRes.ok) {
      const errSnippet = await treeRes.text().catch(() => '');
      console.log('[dlsitePlay] ziptree.json failed:', {
        workId: id,
        status: treeRes.status,
        bodySnippet: errSnippet.slice(0, 200)
      });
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
          const meta = resolveFileMeta(name, hashname, playfileMap, downloadPrefix);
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
    return {
      ok: true,
      workId: id,
      tree,
      totalFiles
    };
  } catch (err) {
    return {
      ok: false,
      workId: id,
      tree: [],
      totalFiles: 0,
      message: err instanceof Error ? err.message : String(err)
    };
  }
}
