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
import { extractWorkId, fetchWorkMetadata } from './dlsite';
import { backupSavesToVault, deleteVault, detectGameSaveLocation } from './saveVault';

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

async function downloadFileViaNodeHttp(
  startUrl: string,
  downloadsDir: string,
  fallbackId: string,
  referer: string | undefined,
  onProgress: (receivedBytes: number, totalBytes: number) => void
): Promise<
  | { ok: true; archivePath: string; totalBytes: number }
  | { ok: false; isHtmlOrAuth: boolean; statusCode: number }
> {
  const settings = getSettings();
  const proxyUrlStr = settings.proxyEnabled && settings.proxyUrl ? settings.proxyUrl.trim() : undefined;
  let currentUrl = startUrl;

  for (let hop = 0; hop < 8; hop++) {
    const parsedUrl = new URL(currentUrl);
    let cookieHeader = '';
    try {
      const cookies = await session.defaultSession.cookies.get({ url: currentUrl });
      if (cookies.length > 0) {
        cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
      }
    } catch {
      // ignore cookie lookup failure
    }

    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      Accept: '*/*'
    };
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (referer && /dlsite\.com|ci-en\.(?:dlsite\.com|net)/i.test(currentUrl)) {
      headers.Referer = referer;
    }

    const res = await openProxiedRequest(parsedUrl, proxyUrlStr, headers);
    const statusCode = res.statusCode || 0;

    if (statusCode >= 300 && statusCode < 400 && res.headers.location) {
      res.resume();
      currentUrl = new URL(res.headers.location, currentUrl).toString();
      continue;
    }

    const rawCt = res.headers['content-type'];
    const contentType = Array.isArray(rawCt) ? rawCt.join(';') : String(rawCt || '');
    if (statusCode < 200 || statusCode >= 300 || contentType.toLowerCase().includes('text/html')) {
      res.resume();
      return { ok: false, isHtmlOrAuth: true, statusCode };
    }

    fs.mkdirSync(downloadsDir, { recursive: true });
    const rawDisp = res.headers['content-disposition'];
    const disposition = Array.isArray(rawDisp) ? rawDisp.join(';') : String(rawDisp || '');
    const nameMatch = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
    const fileName = nameMatch
      ? decodeURIComponent(nameMatch[1]).replace(/[<>:"/\\|?*]/g, '_')
      : extractFileNameFromUrl(currentUrl, `${fallbackId}.zip`);
    const archivePath = path.join(downloadsDir, fileName);

    const rawLen = res.headers['content-length'];
    const totalBytes = Number(Array.isArray(rawLen) ? rawLen[0] : rawLen || 0);
    let receivedBytes = 0;
    let lastEmitAt = 0;

    await new Promise<void>((resolve, reject) => {
      const writer = fs.createWriteStream(archivePath);
      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        try {
          writer.destroy();
        } catch {
          // ignore
        }
        reject(err);
      };
      writer.on('error', fail);
      res.on('data', (chunk: Buffer) => {
        if (settled) return;
        writer.write(chunk);
        receivedBytes += chunk.byteLength;
        const now = Date.now();
        if (now - lastEmitAt >= 120 || (totalBytes > 0 && receivedBytes >= totalBytes)) {
          lastEmitAt = now;
          onProgress(receivedBytes, totalBytes);
        }
      });
      res.on('end', () => {
        if (settled) return;
        writer.end(() => {
          if (settled) return;
          settled = true;
          onProgress(receivedBytes, totalBytes || receivedBytes);
          resolve();
        });
      });
      res.on('error', fail);
    });

    return { ok: true, archivePath, totalBytes: totalBytes || receivedBytes };
  }

  return { ok: false, isHtmlOrAuth: true, statusCode: 310 };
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

      const downloadUrl =
        work.downloadUrl || `https://www.dlsite.com/maniax/download/=/product_id/${id}.html`;
      const dlResult = await downloadFileViaNodeHttp(
        downloadUrl,
        downloadsDir,
        id,
        work.productUrl,
        (receivedBytes, totalBytes) => {
          const percent = totalBytes > 0 ? Math.round((receivedBytes / totalBytes) * 100) : 0;
          emitProgress(win, {
            workId: id,
            stage: 'downloading',
            percent,
            receivedBytes,
            totalBytes,
            message:
              totalBytes > 0
                ? `正在下载 (${percent}%)`
                : `正在下载 (${(receivedBytes / 1024 / 1024).toFixed(1)} MB)`
          });
        }
      );

      if (!dlResult.ok) {
        const reverted = upsertWork({
          workId: id,
          status: work.installDir && fs.existsSync(work.installDir) ? 'installed' : 'not_installed'
        });
        emitWorkUpdated(win, reverted);
        const isTrialCien = work.libraryCategory === 'trial_cien';
        const errMsg = isTrialCien
          ? `下载链接已失效或需要重新鉴权 (HTTP ${dlResult.statusCode || 403})，请前往 Ci-en 或体验版页面重新点击下载以刷新链接。`
          : 'DLsite 返回了网页而非压缩包流。请确认已在「商店」登录并拥有该作品；如果是分卷包，也可以直接点「导入本地压缩包」一键解压安装。';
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

    // Extract phase (or direct copy if non-archive)
    const isArchive = /\.(zip|7z|rar)$/i.test(archivePath);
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
    const matched = existingByDir || findMatchingLibraryWorkByTitle(entry.name, allWorks);

    if (matched) {
      const exePath =
        matched.exePath && fs.existsSync(matched.exePath)
          ? matched.exePath
          : detectBestExecutable(fullDir);
      const detectedSave = detectGameSaveLocation(fullDir, exePath);
      upsertWork({
        workId: matched.workId,
        status: 'installed',
        installDir: fullDir,
        exePath,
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
    const workType = detectFolderWorkType(fullDir, exePath);
    const slug = entry.name
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 12)
      .toUpperCase();
    const localId = `LOCAL_${Date.now().toString(36).toUpperCase()}_${slug || Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const created = upsertWork({
      workId: localId,
      title: entry.name,
      circleName: '本地导入',
      workType,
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
