import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import tls from 'node:tls';
import { spawn } from 'node:child_process';
import { BrowserWindow, session } from 'electron';
import sevenBin from '7zip-bin';
import type { DownloadProgressEvent, WorkRecord } from '../shared/types';
import { addDownloadHistory, deleteWorkRow, getSettings, getWork, listWorks, upsertWork } from './db';
import { ensureDlsitePlaySession, extractWorkId, fetchWorkMetadata } from './dlsite';
import { backupSavesToVault, deleteVault, detectGameSaveLocation } from './saveVault';
import {
  detectLocalCoverForWork,
  detectLocalWorkType,
  findFuzzyMatchingWork,
  mergeWorkVersionSlot
} from './localMedia';

export interface DownloadController {
  isPaused: () => boolean;
  pause: () => void;
  resume: () => void;
  cancel: () => void;
}

interface PauseGate {
  isPaused: () => boolean;
  waitIfPaused: () => Promise<void>;
  isCancelled: () => boolean;
  signal: AbortSignal;
}

const activeDownloadControllers = new Map<string, DownloadController>();
const internalDownloaderWebContentsIds = new Set<number>();

export function isInternalDownloaderWebContents(webContentsId: number): boolean {
  return internalDownloaderWebContentsIds.has(webContentsId);
}

export function registerDownloadController(workId: string, ctrl: DownloadController): void {
  activeDownloadControllers.set(workId.toUpperCase(), ctrl);
}

export function unregisterDownloadController(workId: string, ctrl?: DownloadController): void {
  const key = workId.toUpperCase();
  if (!ctrl || activeDownloadControllers.get(key) === ctrl) {
    activeDownloadControllers.delete(key);
  }
}

export function pauseDownload(workId: string): { ok: boolean; paused: boolean } {
  const ctrl = activeDownloadControllers.get(workId.toUpperCase());
  if (!ctrl) return { ok: false, paused: false };
  ctrl.pause();
  return { ok: true, paused: ctrl.isPaused() };
}

export function resumeDownload(workId: string): { ok: boolean; paused: boolean } {
  const ctrl = activeDownloadControllers.get(workId.toUpperCase());
  if (!ctrl) return { ok: false, paused: false };
  ctrl.resume();
  return { ok: true, paused: ctrl.isPaused() };
}

export function cancelDownload(workId: string): { ok: boolean } {
  const ctrl = activeDownloadControllers.get(workId.toUpperCase());
  if (!ctrl) return { ok: false };
  ctrl.cancel();
  return { ok: true };
}

const IGNORED_EXE_PATTERNS = [
  /unins/i,
  /setup/i,
  /install/i,
  /config/i,
  /crash/i,
  /unitycrashhandler/i,
  /leproc/i,
  /vc_redist/i,
  /dxsetup/i,
  /notification/i,
  /helper/i
];

export function detectBestExecutable(installDir: string): string {
  if (!fs.existsSync(installDir)) return '';

  const candidates: { fullPath: string; depth: number; score: number }[] = [];

  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.exe')) {
        if (IGNORED_EXE_PATTERNS.some((re) => re.test(entry.name))) continue;
        let score = 10 - depth * 2;
        const lower = entry.name.toLowerCase();
        if (lower === 'game.exe') score += 100;
        else if (lower === 'start.exe' || lower === 'play.exe') score += 60;
        else if (lower.includes('game')) score += 30;
        candidates.push({ fullPath: full, depth, score });
      }
    }
  };

  walk(installDir, 0);
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.fullPath || '';
}

function getSevenZipBinary(): string {
  const { sevenZipPath } = getSettings();
  if (sevenZipPath && fs.existsSync(sevenZipPath)) {
    return sevenZipPath;
  }
  const unpacked = sevenBin.path7za.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) {
    return unpacked;
  }
  return sevenBin.path7za;
}

export function extractArchive(
  archivePath: string,
  destDir: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(destDir, { recursive: true });
    const bin = getSevenZipBinary();
    const child = spawn(bin, ['x', archivePath, `-o${destDir}`, '-y', '-bsp1'], {
      windowsHide: true
    });

    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      const match = text.match(/(\d{1,3})%/);
      if (match && onProgress) {
        onProgress(Math.min(100, Number(match[1])));
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`解压失败 (退出码 ${code}): ${stderr.slice(0, 300)}`));
    });
  });
}

function emitProgress(win: BrowserWindow | null, event: DownloadProgressEvent): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('download:progress', event);
  }
}

function emitWorkUpdated(win: BrowserWindow | null, work: WorkRecord): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('work:updated', work);
  }
}

function extractFileNameFromUrl(urlStr: string, fallback: string): string {
  try {
    const pathname = new URL(urlStr).pathname;
    const base = path.basename(pathname);
    if (base && /\.[a-z0-9]{2,5}$/i.test(base)) {
      return decodeURIComponent(base).replace(/[<>:"/\\|?*]/g, '_');
    }
  } catch {
    // ignore
  }
  return fallback;
}

function openProxiedRequest(
  targetUrl: URL,
  proxyUrlStr: string | undefined,
  headers: Record<string, string>
): Promise<http.IncomingMessage> {
  const isHttps = targetUrl.protocol === 'https:';
  const targetPort = targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80;
  const targetPath = `${targetUrl.pathname}${targetUrl.search}`;

  if (proxyUrlStr) {
    let proxyUrl: URL | null = null;
    try {
      proxyUrl = new URL(proxyUrlStr);
    } catch {
      proxyUrl = null;
    }
    if (proxyUrl && (proxyUrl.protocol === 'http:' || proxyUrl.protocol === 'https:')) {
      const proxyPort = proxyUrl.port ? Number(proxyUrl.port) : proxyUrl.protocol === 'https:' ? 443 : 80;
      const proxyHost = proxyUrl.hostname;
      if (isHttps) {
        return new Promise((resolve, reject) => {
          const connectReq = http.request({
            host: proxyHost,
            port: proxyPort,
            method: 'CONNECT',
            path: `${targetUrl.hostname}:${targetPort}`
          });
          connectReq.on('connect', (res, socket) => {
            if (res.statusCode !== 200) {
              socket.destroy();
              reject(new Error(`代理 CONNECT 失败 (HTTP ${res.statusCode})`));
              return;
            }
            const tlsSocket = tls.connect({
              socket,
              servername: targetUrl.hostname
            });
            const req = https.request(
              {
                hostname: targetUrl.hostname,
                port: targetPort,
                path: targetPath,
                method: 'GET',
                headers,
                createConnection: () => tlsSocket
              },
              (finalRes) => resolve(finalRes)
            );
            req.on('error', reject);
            req.end();
          });
          connectReq.on('error', reject);
          connectReq.end();
        });
      } else {
        return new Promise((resolve, reject) => {
          const req = http.request(
            {
              host: proxyHost,
              port: proxyPort,
              method: 'GET',
              path: targetUrl.toString(),
              headers: {
                ...headers,
                Host: targetUrl.host
              }
            },
            (finalRes) => resolve(finalRes)
          );
          req.on('error', reject);
          req.end();
        });
      }
    }
  }

  return new Promise((resolve, reject) => {
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        hostname: targetUrl.hostname,
        port: targetPort,
        path: targetPath,
        method: 'GET',
        headers
      },
      (finalRes) => resolve(finalRes)
    );
    req.on('error', reject);
    req.end();
  });
}

function parseDownloadLinksFromHtml(html: string, baseUrl: string, workId: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const addUrl = (raw: string) => {
    const cleaned = raw.replace(/&amp;/g, '&').trim();
    if (!cleaned || cleaned.startsWith('#') || cleaned.startsWith('javascript:')) return;
    try {
      const abs = new URL(cleaned, baseUrl).toString();
      if (abs === baseUrl || seen.has(abs)) return;
      seen.add(abs);
      found.push(abs);
    } catch {
      // ignore invalid url
    }
  };

  // 1) DLsite split-volume links (e.g. /maniax/download/split/=/product_id/RJ.../file_num/1)
  const splitRe = /href=["']([^"']*\/download\/split\/[^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = splitRe.exec(html)) !== null) {
    addUrl(m[1]);
  }
  if (found.length > 0) return found;

  // 2) Direct download.dlsite.com archive/part links
  const directRe = /href=["']([^"']*download\.dlsite\.com[^"']+)["']/gi;
  while ((m = directRe.exec(html)) !== null) {
    addUrl(m[1]);
  }
  if (found.length > 0) return found;

  // 3) Alternate download links referencing this workId
  const altRe = new RegExp(
    `href=["']([^"']*\\/download\\/[^"']*${workId}[^"']*)["']`,
    'gi'
  );
  while ((m = altRe.exec(html)) !== null) {
    if (!/\/download\/=\/product_id\//i.test(m[1])) {
      addUrl(m[1]);
    }
  }
  return found;
}

async function streamSingleUrlViaSession(
  url: string,
  downloadsDir: string,
  fallbackFileName: string,
  referer: string | undefined,
  onProgress: (receivedBytes: number, totalBytes: number) => void,
  pauseGate?: PauseGate
): Promise<
  | { ok: true; archivePath: string; totalBytes: number }
  | { ok: false; statusCode: number; html?: string; finalUrl?: string; reason?: string }
> {
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    Accept: '*/*'
  };
  if (referer && /dlsite\.com|ci-en\.(?:dlsite\.com|net)/i.test(url)) {
    headers.Referer = referer;
  }

  let res: Response;
  try {
    res = await session.defaultSession.fetch(url, {
      credentials: 'include',
      redirect: 'follow',
      referrerPolicy: 'unsafe-url',
      headers
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/ERR_BLOCKED_BY_CLIENT/i.test(msg) && headers.Referer) {
      const fallbackHeaders = { ...headers };
      delete fallbackHeaders.Referer;
      res = await session.defaultSession.fetch(url, {
        credentials: 'include',
        redirect: 'follow',
        referrerPolicy: 'no-referrer',
        headers: fallbackHeaders
      });
    } else {
      throw err;
    }
  }

  const statusCode = res.status;
  const finalUrl = res.url || url;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  if (statusCode === 429) {
    return {
      ok: false,
      statusCode: 429,
      finalUrl,
      reason: 'DLsite 触发了频率限制 (HTTP 429)，请切换代理节点或稍后再试。'
    };
  }

  if (statusCode < 200 || statusCode >= 300 || contentType.includes('text/html')) {
    const html = await res.text().catch(() => '');
    return { ok: false, statusCode, html, finalUrl };
  }

  fs.mkdirSync(downloadsDir, { recursive: true });
  const disposition = res.headers.get('content-disposition') || '';
  const nameMatch = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
  const fileName = nameMatch
    ? decodeURIComponent(nameMatch[1]).replace(/[<>:"/\\|?*]/g, '_')
    : extractFileNameFromUrl(finalUrl, fallbackFileName);
  const archivePath = path.join(downloadsDir, fileName);

  const totalBytes = Number(res.headers.get('content-length') || 0);
  let receivedBytes = 0;
  let lastEmitAt = 0;

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(archivePath, buf);
    onProgress(buf.byteLength, totalBytes || buf.byteLength);
    return { ok: true, archivePath, totalBytes: totalBytes || buf.byteLength };
  }

  const reader = res.body.getReader();
  const writer = fs.createWriteStream(archivePath);
  try {
    while (true) {
      if (pauseGate?.isCancelled()) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        writer.destroy();
        try {
          if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
        } catch {
          // ignore
        }
        return { ok: false, statusCode: 0, finalUrl, reason: 'DOWNLOAD_CANCELLED' };
      }
      if (pauseGate?.isPaused()) {
        await pauseGate.waitIfPaused();
        if (pauseGate.isCancelled()) continue;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const ok = writer.write(Buffer.from(value));
        if (!ok) {
          await new Promise<void>((resolve) => writer.once('drain', resolve));
        }
        receivedBytes += value.byteLength;
        const now = Date.now();
        if (now - lastEmitAt >= 120 || (totalBytes > 0 && receivedBytes >= totalBytes)) {
          lastEmitAt = now;
          onProgress(receivedBytes, totalBytes);
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.on('error', reject);
      writer.end(() => resolve());
    });
    onProgress(receivedBytes, totalBytes || receivedBytes);
    return { ok: true, archivePath, totalBytes: totalBytes || receivedBytes };
  } catch (err) {
    try {
      writer.destroy();
    } catch {
      // ignore
    }
    if (pauseGate?.isCancelled()) {
      try {
        if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
      } catch {
        // ignore
      }
      return { ok: false, statusCode: 0, finalUrl, reason: 'DOWNLOAD_CANCELLED' };
    }
    throw err;
  }
}

async function downloadFileViaElectronSession(
  startUrl: string,
  downloadsDir: string,
  fallbackId: string,
  referer: string | undefined,
  onProgress: (receivedBytes: number, totalBytes: number, partLabel?: string) => void,
  pauseGate?: PauseGate
): Promise<
  | { ok: true; archivePath: string; totalBytes: number }
  | { ok: false; isHtmlOrAuth: boolean; statusCode: number; reason?: string }
> {
  // Build candidate URLs (if standard DLsite work and maniax fails/403s, also try pro/home/books/girls/bl)
  const candidates = [startUrl];
  if (/^https:\/\/www\.dlsite\.com\/maniax\/download\/=\/product_id\//i.test(startUrl)) {
    if (fallbackId.startsWith('VJ')) {
      candidates.push(`https://www.dlsite.com/pro/download/=/product_id/${fallbackId}.html`);
      candidates.push(`https://www.dlsite.com/soft/download/=/product_id/${fallbackId}.html`);
    } else if (fallbackId.startsWith('BJ')) {
      candidates.push(`https://www.dlsite.com/books/download/=/product_id/${fallbackId}.html`);
      candidates.push(`https://www.dlsite.com/comic/download/=/product_id/${fallbackId}.html`);
    }
    candidates.push(`https://www.dlsite.com/home/download/=/product_id/${fallbackId}.html`);
    candidates.push(`https://www.dlsite.com/ai/download/=/product_id/${fallbackId}.html`);
    candidates.push(`https://www.dlsite.com/girls/download/=/product_id/${fallbackId}.html`);
    candidates.push(`https://www.dlsite.com/bl/download/=/product_id/${fallbackId}.html`);
  }

  // Always send mypage/userbuy as Referer for DLsite download URLs (404 work pages can trigger 403)
  const effectiveReferer =
    /dlsite\.com\/[^/]+\/download\//i.test(startUrl)
      ? 'https://www.dlsite.com/maniax/mypage/userbuy'
      : referer;

  let lastStatus = 0;
  let lastReason: string | undefined;

  for (const candidateUrl of candidates) {
    if (pauseGate?.isCancelled()) {
      return { ok: false, isHtmlOrAuth: false, statusCode: 0, reason: 'DOWNLOAD_CANCELLED' };
    }
    const first = await streamSingleUrlViaSession(
      candidateUrl,
      downloadsDir,
      `${fallbackId}.zip`,
      effectiveReferer,
      (rec, tot) => onProgress(rec, tot),
      pauseGate
    );
    if (!first.ok && first.reason === 'DOWNLOAD_CANCELLED') {
      return { ok: false, isHtmlOrAuth: false, statusCode: 0, reason: 'DOWNLOAD_CANCELLED' };
    }
    if (first.ok) {
      return first;
    }

    lastStatus = first.statusCode;
    if (first.reason) {
      return { ok: false, isHtmlOrAuth: true, statusCode: first.statusCode, reason: first.reason };
    }

    const html = first.html || '';
    const finalUrl = first.finalUrl || candidateUrl;
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    console.log('[downloader] candidate failed:', {
      workId: fallbackId,
      candidateUrl,
      finalUrl,
      statusCode: first.statusCode,
      pageTitle
    });

    if (/login\.dlsite\.com|\/login\b/i.test(finalUrl) || /name=["']login_id["']/i.test(html)) {
      lastReason = 'DLsite 登录状态已失效，请重新登录账号后再下载。';
      continue;
    }

    if (!lastReason && pageTitle) {
      lastReason = `DLsite 返回了网页而非压缩包流 (HTTP ${first.statusCode} · ${pageTitle})。`;
    }

    // Check for split-volume or direct download links inside the returned HTML page
    const subLinks = parseDownloadLinksFromHtml(html, finalUrl, fallbackId);
    if (subLinks.length > 0) {
      const partPaths: string[] = [];
      let totalDownloaded = 0;
      let allOk = true;
      for (let i = 0; i < subLinks.length; i++) {
        const partLabel = subLinks.length > 1 ? `分卷 ${i + 1}/${subLinks.length}` : undefined;
        const partRes = await streamSingleUrlViaSession(
          subLinks[i],
          downloadsDir,
          `${fallbackId}.part${i + 1}.rar`,
          finalUrl,
          (rec, tot) => onProgress(rec, tot, partLabel),
          pauseGate
        );
        if (!partRes.ok) {
          allOk = false;
          lastStatus = partRes.statusCode;
          if (partRes.reason) lastReason = partRes.reason;
          break;
        }
        partPaths.push(partRes.archivePath);
        totalDownloaded += partRes.totalBytes;
      }
      if (allOk && partPaths.length > 0) {
        // Pick .part1.exe / .part1.rar / first part as extraction entry point
        const entryArchive =
          partPaths.find((p) => /\.part0*1\.(exe|rar|zip|7z)$/i.test(p)) || partPaths[0];
        return { ok: true, archivePath: entryArchive, totalBytes: totalDownloaded };
      }
    }
  }

  return { ok: false, isHtmlOrAuth: true, statusCode: lastStatus, reason: lastReason };
}

async function downloadWorkViaDlsitePlay(
  workId: string,
  downloadsDir: string,
  onProgress: (receivedBytes: number, totalBytes: number, partLabel?: string) => void,
  pauseGate?: PauseGate,
  onPausedChange?: (paused: boolean, receivedBytes: number, totalBytes: number) => void
): Promise<
  | { ok: true; archivePath: string; totalBytes: number }
  | { ok: false; reason?: string }
> {
  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) {
    return { ok: false, reason: 'DLsite Play 登录态未就绪' };
  }

  fs.mkdirSync(downloadsDir, { recursive: true });

  const hidden = new BrowserWindow({
    width: 1100,
    height: 760,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });
  const hiddenWebContentsId = hidden.webContents.id;
  internalDownloaderWebContentsIds.add(hiddenWebContentsId);

  let downloadStarted = false;
  let capturedPopupUrl = '';
  let resolveDownload: ((res: { ok: true; archivePath: string; totalBytes: number } | { ok: false; reason?: string }) => void) | null = null;
  const downloadPromise = new Promise<
    { ok: true; archivePath: string; totalBytes: number } | { ok: false; reason?: string }
  >((resolve) => {
    resolveDownload = resolve;
  });

  const onWillDownload = (_event: Electron.Event, item: Electron.DownloadItem, webContents: Electron.WebContents) => {
    if (hidden.isDestroyed() || webContents.id !== hidden.webContents.id) return;
    if (downloadStarted) {
      item.cancel();
      return;
    }
    downloadStarted = true;
    const rawName = item.getFilename() || `${workId}.zip`;
    const safeName = rawName.replace(/[<>:"/\\|?*]/g, '_');
    const savePath = path.join(downloadsDir, safeName);
    item.setSavePath(savePath);
    console.log('[downloader] DLsite Play will-download started:', { workId, url: item.getURL(), savePath });

    const itemCtrl: DownloadController = {
      isPaused: () => item.isPaused(),
      pause: () => {
        if (!item.isPaused()) item.pause();
        onPausedChange?.(true, item.getReceivedBytes(), item.getTotalBytes());
      },
      resume: () => {
        if (item.canResume()) item.resume();
        onPausedChange?.(false, item.getReceivedBytes(), item.getTotalBytes());
      },
      cancel: () => {
        item.cancel();
      }
    };
    registerDownloadController(workId, itemCtrl);

    let lastEmitAt = 0;
    item.on('updated', (_e, state) => {
      if (state === 'progressing' && !item.isPaused()) {
        const now = Date.now();
        const rec = item.getReceivedBytes();
        const tot = item.getTotalBytes();
        if (now - lastEmitAt >= 120 || (tot > 0 && rec >= tot)) {
          lastEmitAt = now;
          onProgress(rec, tot);
        }
      }
    });

    item.once('done', (_e, state) => {
      unregisterDownloadController(workId, itemCtrl);
      if (state === 'completed') {
        const tot = item.getTotalBytes() || item.getReceivedBytes();
        onProgress(tot, tot);
        resolveDownload?.({ ok: true, archivePath: savePath, totalBytes: tot });
      } else if (state === 'cancelled') {
        try {
          if (fs.existsSync(savePath)) fs.unlinkSync(savePath);
        } catch {
          // ignore
        }
        resolveDownload?.({ ok: false, reason: 'DOWNLOAD_CANCELLED' });
      } else {
        resolveDownload?.({ ok: false, reason: `DLsite Play 下载中断 (${state})` });
      }
    });
  };

  session.defaultSession.on('will-download', onWillDownload);

  hidden.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:\/\//i.test(url)) {
      capturedPopupUrl = url;
      if (!hidden.isDestroyed()) {
        hidden.loadURL(url).catch(() => {});
      }
    }
    return { action: 'deny' };
  });

  try {
    await hidden.loadURL(`https://play.dlsite.com/work/${workId}`).catch(() => {});

    let clickedTrigger = false;
    let lastClickAt = 0;
    const deadline = Date.now() + 15000;

    while (Date.now() < deadline && !downloadStarted && !hidden.isDestroyed()) {
      if (pauseGate?.isCancelled()) {
        return { ok: false, reason: 'DOWNLOAD_CANCELLED' };
      }
      const curUrl = hidden.webContents.getURL();

      // Check if we landed on a split-volume HTML page or modal with direct download links
      const pageState = (await hidden.webContents
        .executeJavaScript(`
          (function(wid) {
            const hrefs = Array.from(document.querySelectorAll('a[href]'))
              .map((a) => a.href)
              .filter(Boolean);
            const splitLinks = hrefs.filter((h) => /\\/download\\/split\\//i.test(h));
            const directLinks = hrefs.filter((h) => /download\\.dlsite\\.com/i.test(h));
            return {
              url: location.href,
              splitLinks: Array.from(new Set(splitLinks)),
              directLinks: Array.from(new Set(directLinks))
            };
          })(${JSON.stringify(workId)})
        `)
        .catch(() => null)) as { url: string; splitLinks: string[]; directLinks: string[] } | null;

      const subLinks =
        pageState && pageState.splitLinks.length > 0
          ? pageState.splitLinks
          : pageState && pageState.directLinks.length > 0
            ? pageState.directLinks
            : [];

      if (subLinks.length > 0 && !downloadStarted) {
        console.log('[downloader] DLsite Play found split/direct links:', {
          workId,
          count: subLinks.length,
          first: subLinks[0]
        });
        const partPaths: string[] = [];
        let totalDownloaded = 0;
        let allOk = true;
        for (let i = 0; i < subLinks.length; i++) {
          const partLabel = subLinks.length > 1 ? `分卷 ${i + 1}/${subLinks.length}` : undefined;
          const partRes = await streamSingleUrlViaSession(
            subLinks[i],
            downloadsDir,
            `${workId}.part${i + 1}.rar`,
            pageState?.url || `https://play.dlsite.com/work/${workId}`,
            (rec, tot) => onProgress(rec, tot, partLabel),
            pauseGate
          );
          if (!partRes.ok) {
            allOk = false;
            break;
          }
          partPaths.push(partRes.archivePath);
          totalDownloaded += partRes.totalBytes;
        }
        if (allOk && partPaths.length > 0) {
          const entryArchive =
            partPaths.find((p) => /\.part0*1\.(exe|rar|zip|7z)$/i.test(p)) || partPaths[0];
          return { ok: true, archivePath: entryArchive, totalBytes: totalDownloaded };
        }
      }

      // Click DLsite Play's download button once rendered
      if (/play\.dlsite\.com/i.test(curUrl) && (!clickedTrigger || Date.now() - lastClickAt > 3500)) {
        const clicked = await hidden.webContents
          .executeJavaScript(`
            (function() {
              const directA = document.querySelector('a[href*="/download/"]');
              if (directA) { directA.click(); return 'a:' + directA.getAttribute('href'); }
              const candidates = Array.from(document.querySelectorAll('button, a, [role="button"]'));
              const btn = candidates.find((el) => {
                const txt = (el.textContent || '').trim();
                const aria = (el.getAttribute('aria-label') || '').trim();
                const cls = String(el.className || '');
                if (/app|android|ios|スマホ|アプリ/i.test(txt)) return false;
                return /^(ダウンロード|Download|下载|ZIPダウンロード|作品ダウンロード)$/i.test(txt)
                  || /ダウンロード|Download|下载/i.test(aria)
                  || (/download/i.test(cls) && /ダウンロード|Download|下载/i.test(txt));
              });
              if (btn) { btn.click(); return 'btn:' + (btn.textContent || btn.getAttribute('aria-label') || '').trim().slice(0, 40); }
              return '';
            })()
          `)
          .catch(() => '');
        if (clicked) {
          clickedTrigger = true;
          lastClickAt = Date.now();
          console.log('[downloader] DLsite Play clicked download button:', { workId, clicked });
        }
      }

      await new Promise((r) => setTimeout(r, 500));
    }

    if (downloadStarted) {
      return await downloadPromise;
    }

    console.log('[downloader] DLsite Play did not start download:', {
      workId,
      finalUrl: hidden.isDestroyed() ? '' : hidden.webContents.getURL(),
      capturedPopupUrl,
      clickedTrigger
    });
    return { ok: false };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  } finally {
    internalDownloaderWebContentsIds.delete(hiddenWebContentsId);
    session.defaultSession.removeListener('will-download', onWillDownload);
    if (!hidden.isDestroyed()) {
      hidden.destroy();
    }
  }
}

/**
 * Downloads the work archive from DLsite using the logged-in Electron session cookies,
 * or installs/updates directly from a local archive file if customArchivePath is provided.
 */
export async function installOrUpdateWork(
  workId: string,
  win: BrowserWindow | null,
  customArchivePath?: string
): Promise<{ ok: boolean; message: string }> {
  const id = workId.toUpperCase();
  const work = getWork(id);
  if (!work) {
    return { ok: false, message: `未找到作品 ${id}` };
  }

  const settings = getSettings();
  const downloadsDir = path.join(settings.gamesDir, '_downloads', id);
  const installDir = path.join(settings.gamesDir, id);

  // If updating an already installed game, back up saves first so nothing is lost!
  if (work.status === 'installed') {
    backupSavesToVault(id);
  }

  let archivePath = customArchivePath || '';
  let downloadedBytes = 0;
  const dlSource: 'dlsite' | 'trial' | 'cien' = id.startsWith('CIEN_')
    ? 'cien'
    : id.startsWith('TRIAL_')
      ? 'trial'
      : 'dlsite';

  try {
    if (!archivePath) {
      const downloadingWork = upsertWork({ workId: id, status: 'downloading' });
      emitWorkUpdated(win, downloadingWork);
      emitProgress(win, {
        workId: id,
        stage: 'downloading',
        percent: 0,
        message: work.libraryCategory === 'trial_cien' ? '正在请求下载地址...' : '正在请求 DLsite 下载地址...'
      });

      const reportProgress = (receivedBytes: number, totalBytes: number, partLabel?: string) => {
        lastReceivedBytes = receivedBytes;
        lastTotalBytes = totalBytes;
        lastPartLabel = partLabel;
        const percent = totalBytes > 0 ? Math.round((receivedBytes / totalBytes) * 100) : 0;
        const prefix = partLabel ? `正在下载${partLabel}` : '正在下载';
        emitProgress(win, {
          workId: id,
          stage: 'downloading',
          percent,
          receivedBytes,
          totalBytes,
          paused: false,
          message:
            totalBytes > 0
              ? `${prefix} (${percent}%)`
              : `${prefix} (${(receivedBytes / 1024 / 1024).toFixed(1)} MB)`
        });
      };

      let lastReceivedBytes = 0;
      let lastTotalBytes = 0;
      let lastPartLabel: string | undefined;
      let fetchPaused = false;
      let fetchCancelled = false;
      const abortController = new AbortController();
      let resumeResolvers: Array<() => void> = [];
      const pauseGate: PauseGate = {
        isPaused: () => fetchPaused,
        waitIfPaused: () =>
          fetchPaused
            ? new Promise<void>((resolve) => {
                resumeResolvers.push(resolve);
              })
            : Promise.resolve(),
        isCancelled: () => fetchCancelled,
        signal: abortController.signal
      };
      const emitPauseState = (paused: boolean, rec: number, tot: number, partLabel?: string) => {
        const percent = tot > 0 ? Math.round((rec / tot) * 100) : 0;
        const prefix = partLabel ? `${paused ? '已暂停' : '正在下载'}${partLabel}` : paused ? '已暂停' : '正在下载';
        emitProgress(win, {
          workId: id,
          stage: 'downloading',
          percent,
          receivedBytes: rec,
          totalBytes: tot,
          paused,
          message:
            tot > 0
              ? `${prefix} (${percent}%)`
              : `${prefix} (${(rec / 1024 / 1024).toFixed(1)} MB)`
        });
      };
      const fetchCtrl: DownloadController = {
        isPaused: () => fetchPaused,
        pause: () => {
          if (fetchPaused) return;
          fetchPaused = true;
          emitPauseState(true, lastReceivedBytes, lastTotalBytes, lastPartLabel);
        },
        resume: () => {
          if (!fetchPaused) return;
          fetchPaused = false;
          const resolvers = resumeResolvers;
          resumeResolvers = [];
          for (const r of resolvers) r();
          emitPauseState(false, lastReceivedBytes, lastTotalBytes, lastPartLabel);
        },
        cancel: () => {
          if (fetchCancelled) return;
          fetchCancelled = true;
          fetchPaused = false;
          const resolvers = resumeResolvers;
          resumeResolvers = [];
          for (const r of resolvers) r();
          abortController.abort();
        }
      };
      registerDownloadController(id, fetchCtrl);

      let dlResult:
        | { ok: true; archivePath: string; totalBytes: number }
        | { ok: false; isHtmlOrAuth: boolean; statusCode: number; reason?: string }
        | null = null;

      // For DLsite owned works, prioritize DLsite Play download flow (works for both active and delisted works)
      if (dlSource === 'dlsite') {
        emitProgress(win, {
          workId: id,
          stage: 'downloading',
          percent: 0,
          message: '正在通过 DLsite Play 获取下载地址...'
        });
        const playRes = await downloadWorkViaDlsitePlay(
          id,
          downloadsDir,
          reportProgress,
          pauseGate,
          (paused, rec, tot) => {
            lastReceivedBytes = rec;
            lastTotalBytes = tot;
            emitPauseState(paused, rec, tot);
          }
        );
        if (playRes.ok) {
          dlResult = playRes;
        } else if (playRes.reason === 'DOWNLOAD_CANCELLED') {
          dlResult = { ok: false, isHtmlOrAuth: false, statusCode: 0, reason: 'DOWNLOAD_CANCELLED' };
        }
      }

      if (!dlResult && !fetchCancelled) {
        const downloadUrl =
          work.downloadUrl || `https://www.dlsite.com/maniax/download/=/product_id/${id}.html`;
        dlResult = await downloadFileViaElectronSession(
          downloadUrl,
          downloadsDir,
          id,
          work.productUrl,
          reportProgress,
          pauseGate
        );
      }
      unregisterDownloadController(id, fetchCtrl);

      if (!dlResult || !dlResult.ok) {
        const reverted = upsertWork({
          workId: id,
          status: work.installDir && fs.existsSync(work.installDir) ? 'installed' : 'not_installed'
        });
        emitWorkUpdated(win, reverted);
        if (fetchCancelled || dlResult?.reason === 'DOWNLOAD_CANCELLED') {
          emitProgress(win, {
            workId: id,
            stage: 'cancelled',
            percent: 0,
            message: '已取消下载'
          });
          return { ok: false, message: '已取消下载' };
        }
        const isTrialCien = work.libraryCategory === 'trial_cien';
        const errMsg =
          dlResult?.reason ||
          (isTrialCien
            ? `下载链接已失效或需要重新鉴权 (HTTP ${dlResult?.statusCode || 403})，请前往 Ci-en 或体验版页面重新点击下载以刷新链接。`
            : `DLsite 返回了网页而非压缩包流 (HTTP ${dlResult?.statusCode || 0})。请确认已登录并拥有该作品，或直接点「导入本地压缩包」一键解压安装。`);
        addDownloadHistory({
          workId: id,
          title: work.title,
          coverUrl: work.coverUrl,
          source: dlSource,
          status: 'error',
          message: errMsg
        });
        emitProgress(win, {
          workId: id,
          stage: 'error',
          percent: 0,
          message: isTrialCien ? '下载链接已过期，请从原页面重新触发下载' : '未能直接拉取下载流（可能未登录、未购买，或为分卷下载包）'
        });
        return {
          ok: false,
          message: errMsg
        };
      }

      archivePath = dlResult.archivePath;
      downloadedBytes = dlResult.totalBytes;
    }

    // Extract phase (or direct copy if non-archive; support DLsite split .part1.exe SFX archives)
    const isArchive = /\.(zip|7z|rar|part0*1\.exe)$/i.test(archivePath);
    const extractingWork = upsertWork({ workId: id, status: 'extracting' });
    emitWorkUpdated(win, extractingWork);
    emitProgress(win, {
      workId: id,
      stage: 'extracting',
      percent: 0,
      message: isArchive ? '正在解压作品文件...' : '正在写入作品文件...'
    });

    // Replace existing installDir cleanly (independent saves in Saves/<workId> stay untouched!)
    if (fs.existsSync(installDir)) {
      fs.rmSync(installDir, { recursive: true, force: true });
    }
    fs.mkdirSync(installDir, { recursive: true });

    if (isArchive) {
      await extractArchive(archivePath, installDir, (percent) => {
        emitProgress(win, {
          workId: id,
          stage: 'extracting',
          percent,
          message: `正在解压 (${percent}%)`
        });
      });
    } else {
      fs.copyFileSync(archivePath, path.join(installDir, path.basename(archivePath)));
    }

    const exePath = detectBestExecutable(installDir);
    const detectedSave = detectGameSaveLocation(installDir, exePath);
    const isStandardDlsiteId = /^[RVB]J\d{6,8}$/i.test(id);
    const meta = isStandardDlsiteId
      ? await fetchWorkMetadata(id).catch(() => ({ workId: id, remoteUpdatedAt: work.remoteUpdatedAt }))
      : { workId: id, remoteUpdatedAt: work.remoteUpdatedAt };

    const installedWork = upsertWork({
      ...meta,
      workId: id,
      title: isStandardDlsiteId ? (meta as Partial<typeof work>).title || work.title : work.title,
      circleName: isStandardDlsiteId ? (meta as Partial<typeof work>).circleName || work.circleName : work.circleName,
      libraryCategory: work.libraryCategory,
      downloadUrl: work.downloadUrl,
      status: 'installed',
      installDir,
      exePath,
      installedVersion: meta.remoteUpdatedAt || work.remoteUpdatedAt || new Date().toISOString(),
      installedAt: new Date().toISOString(),
      hasUpdate: false,
      saveEngine: work.saveSourcePath ? work.saveEngine : detectedSave.engine,
      saveSourcePath: work.saveSourcePath || detectedSave.savePath
    });

    emitWorkUpdated(win, installedWork);
    let finalBytes = downloadedBytes;
    if (!finalBytes && archivePath && fs.existsSync(archivePath)) {
      try {
        finalBytes = fs.statSync(archivePath).size;
      } catch {
        // ignore
      }
    }
    addDownloadHistory({
      workId: id,
      title: installedWork.title,
      coverUrl: installedWork.coverUrl,
      source: dlSource,
      status: 'completed',
      message: '下载并安装完成',
      totalBytes: finalBytes || undefined,
      archivePath: archivePath || undefined
    });
    emitProgress(win, {
      workId: id,
      stage: 'done',
      percent: 100,
      message: '安装完成，可以开始游玩了'
    });

    return { ok: true, message: `${installedWork.title} 安装完成` };
  } catch (err) {
    unregisterDownloadController(id);
    const reverted = upsertWork({
      workId: id,
      status: work.installDir && fs.existsSync(work.installDir) ? 'installed' : 'not_installed'
    });
    emitWorkUpdated(win, reverted);
    const msg = err instanceof Error ? err.message : String(err);
    addDownloadHistory({
      workId: id,
      title: work.title,
      coverUrl: work.coverUrl,
      source: dlSource,
      status: 'error',
      message: msg
    });
    emitProgress(win, {
      workId: id,
      stage: 'error',
      percent: 0,
      message: msg
    });
    return { ok: false, message: msg };
  }
}

export async function uninstallWork(
  workId: string,
  deleteSaves: boolean,
  win: BrowserWindow | null
): Promise<{ ok: boolean; message: string }> {
  const id = workId.toUpperCase();
  const work = getWork(id);
  if (!work) return { ok: false, message: '未找到作品记录' };

  // Always back up saves before uninstalling unless the user explicitly requested deleting saves
  if (!deleteSaves && work.status === 'installed') {
    backupSavesToVault(id);
  }

  if (work.installDir && fs.existsSync(work.installDir)) {
    fs.rmSync(work.installDir, { recursive: true, force: true });
  }

  if (deleteSaves) {
    deleteVault(id);
  }

  const updated = upsertWork({
    workId: id,
    status: 'not_installed',
    installDir: '',
    exePath: '',
    installedVersion: '',
    installedAt: '',
    hasUpdate: false,
    saveSourcePath: deleteSaves ? '' : work.saveSourcePath
  });

  emitWorkUpdated(win, updated);
  return {
    ok: true,
    message: deleteSaves ? '已卸载游戏并删除独立存档' : '已卸载游戏本体，独立存档已安全保留'
  };
}

export async function removeWorkCompletely(
  workId: string,
  deleteFiles: boolean,
  deleteSaves: boolean
): Promise<{ ok: boolean }> {
  const id = workId.toUpperCase();
  const work = getWork(id);
  if (work) {
    if (!deleteSaves && work.status === 'installed') {
      backupSavesToVault(id);
    }
    if (deleteFiles && work.installDir && fs.existsSync(work.installDir)) {
      fs.rmSync(work.installDir, { recursive: true, force: true });
    }
    if (deleteSaves) {
      deleteVault(id);
    }
  }
  deleteWorkRow(id);
  return { ok: true };
}

function normalizeTitleForScan(raw: string, stripBrackets: boolean): string {
  let s = raw.normalize('NFKC').toLowerCase();
  if (stripBrackets) {
    s = s.replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ');
  }
  s = s
    .replace(/\b(?:ver\.?|v)\s*\d+(?:\.\d+)*[a-z0-9_-]*/gi, ' ')
    .replace(/(?:体験版|体验版|製品版|正式版|中文版|汉化版|繁中|简中|windows版|win版|pc版)/gi, ' ')
    .replace(/[\s\-_~!！?？。、,.·・:：;；'"“”‘’/\\|()（）[\]【】「」『』<>《》+]+/g, '');
  return s;
}

function findMatchingLibraryWorkByTitle(folderName: string, allWorks: WorkRecord[]): WorkRecord | null {
  const folderFull = normalizeTitleForScan(folderName, false);
  const folderCore = normalizeTitleForScan(folderName, true);
  if (folderFull.length < 2 && folderCore.length < 2) return null;

  let best: { work: WorkRecord; score: number } | null = null;
  for (const w of allWorks) {
    const tFull = normalizeTitleForScan(w.title || '', false);
    const tCore = normalizeTitleForScan(w.title || '', true);
    if (!tFull && !tCore) continue;

    let score = 0;
    if ((folderFull && folderFull === tFull) || (folderCore.length >= 2 && folderCore === tCore)) {
      score = 100;
    } else {
      const pairs: [string, string][] = [
        [folderCore, tCore],
        [folderFull, tFull],
        [folderCore, tFull],
        [folderFull, tCore]
      ];
      for (const [a, b] of pairs) {
        if (a.length < 4 || b.length < 4) continue;
        if (a.includes(b) || b.includes(a)) {
          const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
          if (ratio >= 0.55) {
            score = Math.max(score, Math.round(ratio * 90));
          }
        }
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { work: w, score };
    }
  }
  return best ? best.work : null;
}

function detectFolderWorkType(dir: string, exePath: string): 'game' | 'voice' | 'other' {
  if (exePath) return 'game';
  try {
    const entries = fs.readdirSync(dir);
    if (entries.some((n) => /\.(mp3|wav|flac|m4a|ogg)$/i.test(n))) return 'voice';
  } catch {
    // ignore
  }
  return 'other';
}

/**
 * Scans a local directory for folders matching RJ/VJ/BJ IDs or work titles,
 * and imports unmatched folders as local works.
 */
export async function scanLocalLibrary(
  targetFolder?: string
): Promise<{ imported: number; updated: number; message: string }> {
  const settings = getSettings();
  const scanRoot = targetFolder || settings.gamesDir;
  if (!fs.existsSync(scanRoot)) {
    return { imported: 0, updated: 0, message: `目录不存在：${scanRoot}` };
  }

  const allWorks = listWorks();
  let imported = 0;
  let updated = 0;

  for (const entry of fs.readdirSync(scanRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
    const fullDir = path.join(scanRoot, entry.name);
    const workIdFromName = extractWorkId(entry.name);

    if (workIdFromName) {
      const existing = getWork(workIdFromName);
      const meta: Partial<WorkRecord> & { workId: string } = await fetchWorkMetadata(workIdFromName).catch(() => ({
        workId: workIdFromName,
        title: entry.name
      }));
      const exePath =
        existing?.exePath && fs.existsSync(existing.exePath)
          ? existing.exePath
          : detectBestExecutable(fullDir);
      const detectedSave = detectGameSaveLocation(fullDir, exePath);

      upsertWork({
        ...meta,
        workId: workIdFromName,
        status: 'installed',
        installDir: fullDir,
        exePath,
        installedVersion: existing?.installedVersion || meta.remoteUpdatedAt || new Date().toISOString(),
        installedAt: existing?.installedAt || new Date().toISOString(),
        saveEngine: existing?.saveSourcePath ? existing.saveEngine : detectedSave.engine,
        saveSourcePath: existing?.saveSourcePath || detectedSave.savePath
      });

      if (existing) updated += 1;
      else imported += 1;
      continue;
    }

    // No RJ/VJ/BJ ID in folder name: try matching existing library works by installDir or title
    const existingByDir = allWorks.find(
      (w) => w.installDir && w.installDir.toLowerCase() === fullDir.toLowerCase()
    );
    const matched =
      existingByDir ||
      findFuzzyMatchingWork(entry.name, allWorks, 72)?.work ||
      findMatchingLibraryWorkByTitle(entry.name, allWorks);

    if (matched) {
      const exePath =
        matched.exePath && fs.existsSync(matched.exePath)
          ? matched.exePath
          : detectBestExecutable(fullDir);
      const detectedSave = detectGameSaveLocation(fullDir, exePath);
      const hasDifferentExistingDir =
        Boolean(matched.installDir) &&
        fs.existsSync(matched.installDir) &&
        path.resolve(matched.installDir).toLowerCase() !== path.resolve(fullDir).toLowerCase();
      const mergedVer = hasDifferentExistingDir
        ? mergeWorkVersionSlot(matched, fullDir, detectBestExecutable(fullDir))
        : {
            versions: matched.versions || [],
            installDir: fullDir,
            exePath
          };
      upsertWork({
        workId: matched.workId,
        status: 'installed',
        installDir: hasDifferentExistingDir ? matched.installDir : mergedVer.installDir,
        exePath: hasDifferentExistingDir ? matched.exePath || exePath : mergedVer.exePath,
        versions: mergedVer.versions,
        installedAt: matched.installedAt || new Date().toISOString(),
        saveEngine: matched.saveSourcePath ? matched.saveEngine : detectedSave.engine,
        saveSourcePath: matched.saveSourcePath || detectedSave.savePath
      });
      updated += 1;
      continue;
    }

    // Unmatched folder: import as a local library work
    const exePath = detectBestExecutable(fullDir);
    const detectedSave = detectGameSaveLocation(fullDir, exePath);
    const workType = detectLocalWorkType(fullDir, exePath) || detectFolderWorkType(fullDir, exePath);
    const slug = entry.name
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 12)
      .toUpperCase();
    const localId = `LOCAL_${Date.now().toString(36).toUpperCase()}_${slug || Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const coverUrl = await detectLocalCoverForWork(localId, fullDir, exePath);
    const created = upsertWork({
      workId: localId,
      title: entry.name,
      circleName: '本地导入',
      workType,
      coverUrl,
      libraryCategory: 'local',
      isOwned: false,
      status: 'installed',
      installDir: fullDir,
      exePath,
      installedAt: new Date().toISOString(),
      saveEngine: detectedSave.engine,
      saveSourcePath: detectedSave.savePath
    });
    allWorks.push(created);
    imported += 1;
  }

  return {
    imported,
    updated,
    message: `扫描完成：新增 ${imported} 部，更新/关联 ${updated} 部本地作品`
  };
}

const GAME_SUBFOLDER_NAMES = new Set([
  'www',
  'data',
  'audio',
  'img',
  'js',
  'movies',
  'plugins',
  'dlc',
  'patch',
  'patches',
  'save',
  'savedata',
  'fonts',
  'icon',
  'locales',
  'resources',
  'streamingassets'
]);

function resolveMergeSourceDir(stagingDir: string): string {
  let current = stagingDir;
  for (let depth = 0; depth < 2; depth++) {
    let entries: fs.Dirent[];
    try {
      entries = fs
        .readdirSync(current, { withFileTypes: true })
        .filter((e) => !e.name.startsWith('.') && e.name !== '__MACOSX');
    } catch {
      break;
    }
    if (entries.length === 1 && entries[0].isDirectory()) {
      const lower = entries[0].name.toLowerCase();
      if (GAME_SUBFOLDER_NAMES.has(lower) || lower.endsWith('_data')) {
        break;
      }
      current = path.join(current, entries[0].name);
    } else {
      break;
    }
  }
  return current;
}

function copyDirMergeSync(srcDir: string, destDir: string): number {
  let copiedFiles = 0;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === '__MACOSX') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copiedFiles += copyDirMergeSync(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      copiedFiles += 1;
    }
  }
  return copiedFiles;
}

/**
 * Merges a local patch/DLC archive or folder into an installed base game directory.
 */
export async function applyPatchToWork(
  baseWorkId: string,
  sourcePath: string,
  win: BrowserWindow | null
): Promise<{ ok: boolean; message: string }> {
  const baseId = baseWorkId.toUpperCase();
  const baseWork = getWork(baseId);
  if (!baseWork || !baseWork.installDir || !fs.existsSync(baseWork.installDir)) {
    return { ok: false, message: '本体游戏尚未安装，请先安装本体后再应用 DLC 或补丁。' };
  }
  const src = (sourcePath || '').trim();
  if (!src || !fs.existsSync(src)) {
    return { ok: false, message: '所选 DLC / 补丁路径不存在。' };
  }

  backupSavesToVault(baseId);
  const settings = getSettings();
  const stat = fs.statSync(src);

  if (stat.isDirectory()) {
    const mergeRoot = resolveMergeSourceDir(src);
    const count = copyDirMergeSync(mergeRoot, baseWork.installDir);
    return { ok: true, message: `已将 ${count} 个文件合并到《${baseWork.title}》目录` };
  }

  const isArchive = /\.(zip|7z|rar|part0*1\.exe)$/i.test(src);
  if (!isArchive) {
    fs.copyFileSync(src, path.join(baseWork.installDir, path.basename(src)));
    return { ok: true, message: `已将 ${path.basename(src)} 复制到《${baseWork.title}》目录` };
  }

  const stagingDir = path.join(settings.gamesDir, '_dlc_staging', `${baseId}_${Date.now().toString(36)}`);
  try {
    emitProgress(win, {
      workId: baseId,
      stage: 'extracting',
      percent: 0,
      message: '正在解压 DLC / 补丁...'
    });
    await extractArchive(src, stagingDir, (percent) => {
      emitProgress(win, {
        workId: baseId,
        stage: 'extracting',
        percent,
        message: `正在解压 DLC / 补丁 (${percent}%)`
      });
    });
    const mergeRoot = resolveMergeSourceDir(stagingDir);
    const count = copyDirMergeSync(mergeRoot, baseWork.installDir);
    emitProgress(win, {
      workId: baseId,
      stage: 'done',
      percent: 100,
      message: `已合并 ${count} 个 DLC / 补丁文件`
    });
    return { ok: true, message: `已将 ${count} 个 DLC / 补丁文件合并到《${baseWork.title}》` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitProgress(win, { workId: baseId, stage: 'error', percent: 0, message: msg });
    return { ok: false, message: msg };
  } finally {
    if (fs.existsSync(stagingDir)) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Downloads (or uses a local archive/folder for) a DLC work and merges its files
 * directly into the parent base game's installDir without deleting existing base files.
 */
export async function installDlcIntoBaseWork(
  dlcWorkId: string,
  baseWorkId: string,
  win: BrowserWindow | null,
  customSourcePath?: string
): Promise<{ ok: boolean; message: string }> {
  const dlcId = dlcWorkId.toUpperCase();
  const baseId = baseWorkId.toUpperCase();
  const dlcWork = getWork(dlcId);
  const baseWork = getWork(baseId);

  if (!dlcWork) return { ok: false, message: '未找到 DLC 作品记录' };
  if (!baseWork || !baseWork.installDir || !fs.existsSync(baseWork.installDir)) {
    return { ok: false, message: `请先安装本体《${baseWork?.title || baseId}》，再安装 DLC。` };
  }

  backupSavesToVault(baseId);
  const settings = getSettings();
  const downloadsDir = path.join(settings.gamesDir, '_downloads', dlcId);
  const stagingDir = path.join(settings.gamesDir, '_dlc_staging', `${dlcId}_${Date.now().toString(36)}`);

  try {
    let sourcePath = (customSourcePath || '').trim();
    let downloadedBytes = 0;

    if (!sourcePath) {
      const downloadingWork = upsertWork({ workId: dlcId, status: 'downloading', parentWorkId: baseId });
      emitWorkUpdated(win, downloadingWork);
      emitProgress(win, {
        workId: dlcId,
        stage: 'downloading',
        percent: 0,
        message: '正在获取 DLC 下载地址...'
      });

      let lastReceivedBytes = 0;
      let lastTotalBytes = 0;
      let lastPartLabel: string | undefined;
      let fetchPaused = false;
      let fetchCancelled = false;
      const abortController = new AbortController();
      let resumeResolvers: Array<() => void> = [];
      const pauseGate: PauseGate = {
        isPaused: () => fetchPaused,
        waitIfPaused: () =>
          fetchPaused
            ? new Promise<void>((resolve) => {
                resumeResolvers.push(resolve);
              })
            : Promise.resolve(),
        isCancelled: () => fetchCancelled,
        signal: abortController.signal
      };
      const reportProgress = (receivedBytes: number, totalBytes: number, partLabel?: string) => {
        lastReceivedBytes = receivedBytes;
        lastTotalBytes = totalBytes;
        lastPartLabel = partLabel;
        const percent = totalBytes > 0 ? Math.round((receivedBytes / totalBytes) * 100) : 0;
        const prefix = partLabel ? `正在下载 DLC ${partLabel}` : '正在下载 DLC';
        emitProgress(win, {
          workId: dlcId,
          stage: 'downloading',
          percent,
          receivedBytes,
          totalBytes,
          paused: false,
          message:
            totalBytes > 0
              ? `${prefix} (${percent}%)`
              : `${prefix} (${(receivedBytes / 1024 / 1024).toFixed(1)} MB)`
        });
      };
      const emitPauseState = (paused: boolean, rec: number, tot: number, partLabel?: string) => {
        const percent = tot > 0 ? Math.round((rec / tot) * 100) : 0;
        const prefix = partLabel
          ? `${paused ? '已暂停' : '正在下载'} DLC ${partLabel}`
          : paused
            ? '已暂停 DLC'
            : '正在下载 DLC';
        emitProgress(win, {
          workId: dlcId,
          stage: 'downloading',
          percent,
          receivedBytes: rec,
          totalBytes: tot,
          paused,
          message:
            tot > 0
              ? `${prefix} (${percent}%)`
              : `${prefix} (${(rec / 1024 / 1024).toFixed(1)} MB)`
        });
      };
      const fetchCtrl: DownloadController = {
        isPaused: () => fetchPaused,
        pause: () => {
          if (fetchPaused) return;
          fetchPaused = true;
          emitPauseState(true, lastReceivedBytes, lastTotalBytes, lastPartLabel);
        },
        resume: () => {
          if (!fetchPaused) return;
          fetchPaused = false;
          const resolvers = resumeResolvers;
          resumeResolvers = [];
          for (const r of resolvers) r();
          emitPauseState(false, lastReceivedBytes, lastTotalBytes, lastPartLabel);
        },
        cancel: () => {
          if (fetchCancelled) return;
          fetchCancelled = true;
          fetchPaused = false;
          const resolvers = resumeResolvers;
          resumeResolvers = [];
          for (const r of resolvers) r();
          abortController.abort();
        }
      };
      registerDownloadController(dlcId, fetchCtrl);

      let dlResult:
        | { ok: true; archivePath: string; totalBytes: number }
        | { ok: false; isHtmlOrAuth: boolean; statusCode: number; reason?: string }
        | null = null;

      if (/^[RVB]J\d{6,8}$/i.test(dlcId)) {
        const playRes = await downloadWorkViaDlsitePlay(
          dlcId,
          downloadsDir,
          reportProgress,
          pauseGate,
          (paused, rec, tot) => {
            lastReceivedBytes = rec;
            lastTotalBytes = tot;
            emitPauseState(paused, rec, tot);
          }
        );
        if (playRes.ok) dlResult = playRes;
        else if (playRes.reason === 'DOWNLOAD_CANCELLED') {
          dlResult = { ok: false, isHtmlOrAuth: false, statusCode: 0, reason: 'DOWNLOAD_CANCELLED' };
        }
      }

      if (!dlResult && !fetchCancelled) {
        const downloadUrl =
          dlcWork.downloadUrl || `https://www.dlsite.com/maniax/download/=/product_id/${dlcId}.html`;
        dlResult = await downloadFileViaElectronSession(
          downloadUrl,
          downloadsDir,
          dlcId,
          dlcWork.productUrl,
          reportProgress,
          pauseGate
        );
      }
      unregisterDownloadController(dlcId, fetchCtrl);

      if (!dlResult || !dlResult.ok) {
        const reverted = upsertWork({
          workId: dlcId,
          status: dlcWork.status === 'installed' ? 'installed' : 'not_installed'
        });
        emitWorkUpdated(win, reverted);
        if (fetchCancelled || dlResult?.reason === 'DOWNLOAD_CANCELLED') {
          emitProgress(win, { workId: dlcId, stage: 'cancelled', percent: 0, message: '已取消下载' });
          return { ok: false, message: '已取消下载' };
        }
        const errMsg = dlResult?.reason || `DLC 下载失败 (HTTP ${dlResult?.statusCode || 0})`;
        addDownloadHistory({
          workId: dlcId,
          title: dlcWork.title,
          coverUrl: dlcWork.coverUrl,
          source: 'dlsite',
          status: 'error',
          message: errMsg
        });
        emitProgress(win, { workId: dlcId, stage: 'error', percent: 0, message: errMsg });
        return { ok: false, message: errMsg };
      }

      sourcePath = dlResult.archivePath;
      downloadedBytes = dlResult.totalBytes;
    }

    const extractingWork = upsertWork({ workId: dlcId, status: 'extracting', parentWorkId: baseId });
    emitWorkUpdated(win, extractingWork);
    emitProgress(win, {
      workId: dlcId,
      stage: 'extracting',
      percent: 0,
      message: '正在解压并合并 DLC 到本体目录...'
    });

    let copiedFiles = 0;
    const srcStat = fs.statSync(sourcePath);
    if (srcStat.isDirectory()) {
      const mergeRoot = resolveMergeSourceDir(sourcePath);
      copiedFiles = copyDirMergeSync(mergeRoot, baseWork.installDir);
    } else if (/\.(zip|7z|rar|part0*1\.exe)$/i.test(sourcePath)) {
      await extractArchive(sourcePath, stagingDir, (percent) => {
        emitProgress(win, {
          workId: dlcId,
          stage: 'extracting',
          percent,
          message: `正在解压 DLC (${percent}%)`
        });
      });
      const mergeRoot = resolveMergeSourceDir(stagingDir);
      copiedFiles = copyDirMergeSync(mergeRoot, baseWork.installDir);
    } else {
      fs.copyFileSync(sourcePath, path.join(baseWork.installDir, path.basename(sourcePath)));
      copiedFiles = 1;
    }

    const installedDlc = upsertWork({
      workId: dlcId,
      parentWorkId: baseId,
      status: 'installed',
      installDir: baseWork.installDir,
      installedAt: new Date().toISOString(),
      hasUpdate: false
    });
    emitWorkUpdated(win, installedDlc);
    addDownloadHistory({
      workId: dlcId,
      title: installedDlc.title,
      coverUrl: installedDlc.coverUrl,
      source: 'dlsite',
      status: 'completed',
      message: `已合并到《${baseWork.title}》（${copiedFiles} 个文件）`,
      totalBytes: downloadedBytes || undefined,
      archivePath: sourcePath
    });
    emitProgress(win, {
      workId: dlcId,
      stage: 'done',
      percent: 100,
      message: `DLC 已合并到本体（${copiedFiles} 个文件）`
    });

    return { ok: true, message: `DLC《${installedDlc.title}》已合并安装到《${baseWork.title}》` };
  } catch (err) {
    unregisterDownloadController(dlcId);
    const reverted = upsertWork({
      workId: dlcId,
      status: dlcWork.status === 'installed' ? 'installed' : 'not_installed'
    });
    emitWorkUpdated(win, reverted);
    const msg = err instanceof Error ? err.message : String(err);
    addDownloadHistory({
      workId: dlcId,
      title: dlcWork.title,
      coverUrl: dlcWork.coverUrl,
      source: 'dlsite',
      status: 'error',
      message: msg
    });
    emitProgress(win, { workId: dlcId, stage: 'error', percent: 0, message: msg });
    return { ok: false, message: msg };
  } finally {
    if (fs.existsSync(stagingDir)) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}
