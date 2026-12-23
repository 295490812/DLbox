import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BrowserWindow, net } from 'electron';
import sevenBin from '7zip-bin';
import type { DownloadProgressEvent, WorkRecord } from '../shared/types';
import { deleteWorkRow, getSettings, getWork, upsertWork } from './db';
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

  try {
    if (!archivePath) {
      const downloadingWork = upsertWork({ workId: id, status: 'downloading' });
      emitWorkUpdated(win, downloadingWork);
      emitProgress(win, {
        workId: id,
        stage: 'downloading',
        percent: 0,
        message: '正在请求 DLsite 下载地址...'
      });

      const downloadUrl = `https://www.dlsite.com/maniax/download/=/product_id/${id}.html`;
      const res = await net.fetch(downloadUrl, {
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
        }
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || contentType.includes('text/html')) {
        const reverted = upsertWork({
          workId: id,
          status: work.installDir && fs.existsSync(work.installDir) ? 'installed' : 'not_installed'
        });
        emitWorkUpdated(win, reverted);
        emitProgress(win, {
          workId: id,
          stage: 'error',
          percent: 0,
          message: '未能直接拉取下载流（可能未登录、未购买，或为分卷下载包）'
        });
        return {
          ok: false,
          message:
            'DLsite 返回了网页而非压缩包流。请确认已在「商店」登录并拥有该作品；如果是分卷包，也可以直接点「导入本地压缩包」一键解压安装。'
        };
      }

      fs.mkdirSync(downloadsDir, { recursive: true });
      const disposition = res.headers.get('content-disposition') || '';
      const nameMatch = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
      const fileName = nameMatch ? decodeURIComponent(nameMatch[1]) : `${id}.zip`;
      archivePath = path.join(downloadsDir, fileName);

      const totalBytes = Number(res.headers.get('content-length') || 0);
      let receivedBytes = 0;

      const body = res.body;
      if (!body) throw new Error('下载响应体为空');

      const writer = fs.createWriteStream(archivePath);
      const reader = body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          writer.write(Buffer.from(value));
          receivedBytes += value.byteLength;
          const percent = totalBytes > 0 ? Math.round((receivedBytes / totalBytes) * 100) : 0;
          emitProgress(win, {
            workId: id,
            stage: 'downloading',
            percent,
            receivedBytes,
            totalBytes,
            message: totalBytes > 0 ? `正在下载 (${percent}%)` : `正在下载 (${(receivedBytes / 1024 / 1024).toFixed(1)} MB)`
          });
        }
      }

      await new Promise<void>((resolve, reject) => {
        writer.end();
        writer.on('finish', () => resolve());
        writer.on('error', reject);
      });
    }

    // Extract phase
    const extractingWork = upsertWork({ workId: id, status: 'extracting' });
    emitWorkUpdated(win, extractingWork);
    emitProgress(win, {
      workId: id,
      stage: 'extracting',
      percent: 0,
      message: '正在解压作品文件...'
    });

    // Replace existing installDir cleanly (independent saves in Saves/<workId> stay untouched!)
    if (fs.existsSync(installDir)) {
      fs.rmSync(installDir, { recursive: true, force: true });
    }
    fs.mkdirSync(installDir, { recursive: true });

    await extractArchive(archivePath, installDir, (percent) => {
      emitProgress(win, {
        workId: id,
        stage: 'extracting',
        percent,
        message: `正在解压 (${percent}%)`
      });
    });

    const exePath = detectBestExecutable(installDir);
    const detectedSave = detectGameSaveLocation(installDir, exePath);
    const meta = await fetchWorkMetadata(id).catch(() => ({ workId: id, remoteUpdatedAt: work.remoteUpdatedAt }));

    const installedWork = upsertWork({
      ...meta,
      workId: id,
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

/**
 * Scans a local directory for folders named with RJ/VJ/BJ IDs and imports them into the library.
 */
export async function scanLocalLibrary(
  targetFolder?: string
): Promise<{ imported: number; updated: number; message: string }> {
  const settings = getSettings();
  const scanRoot = targetFolder || settings.gamesDir;
  if (!fs.existsSync(scanRoot)) {
    return { imported: 0, updated: 0, message: `目录不存在：${scanRoot}` };
  }

  let imported = 0;
  let updated = 0;

  for (const entry of fs.readdirSync(scanRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
    const workId = extractWorkId(entry.name);
    if (!workId) continue;

    const fullDir = path.join(scanRoot, entry.name);
    const existing = getWork(workId);
    const meta: Partial<WorkRecord> & { workId: string } = await fetchWorkMetadata(workId).catch(() => ({
      workId,
      title: entry.name
    }));
    const exePath = existing?.exePath && fs.existsSync(existing.exePath)
      ? existing.exePath
      : detectBestExecutable(fullDir);
    const detectedSave = detectGameSaveLocation(fullDir, exePath);

    upsertWork({
      ...meta,
      workId,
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
  }

  return {
    imported,
    updated,
    message: `扫描完成：新增 ${imported} 部，更新 ${updated} 部本地作品`
  };
}
