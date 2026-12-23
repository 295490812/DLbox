import fs from 'node:fs';
import path from 'node:path';
import type { SaveEngine, SaveVaultInfo, WorkRecord } from '../shared/types';
import { getSettings, getWork, upsertWork } from './db';

export function getVaultDir(workId: string): string {
  const { savesDir } = getSettings();
  const dir = path.join(savesDir, workId.toUpperCase());
  return dir;
}

function getDirStats(dirPath: string): { fileCount: number; totalBytes: number } {
  if (!fs.existsSync(dirPath)) return { fileCount: 0, totalBytes: 0 };
  let fileCount = 0;
  let totalBytes = 0;

  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        fileCount += 1;
        totalBytes += fs.statSync(full).size;
      }
    }
  };

  walk(dirPath);
  return { fileCount, totalBytes };
}

/**
 * Detects the likely save directory for common DLsite game engines.
 */
export function detectGameSaveLocation(installDir: string, exePath?: string): { engine: SaveEngine; savePath: string } {
  const roots: string[] = [];
  if (exePath && fs.existsSync(exePath)) {
    roots.push(path.dirname(exePath));
  }
  if (installDir && fs.existsSync(installDir) && !roots.includes(installDir)) {
    roots.push(installDir);
  }

  for (const root of roots) {
    // RPG Maker MV: www/data + www/save
    if (fs.existsSync(path.join(root, 'www', 'data')) || fs.existsSync(path.join(root, 'www', 'index.html'))) {
      return { engine: 'rpgmaker_mv', savePath: path.join(root, 'www', 'save') };
    }

    // RPG Maker MZ: data/System.json + js/rmmz_core.js
    if (fs.existsSync(path.join(root, 'js', 'rmmz_core.js')) || fs.existsSync(path.join(root, 'data', 'System.json'))) {
      return { engine: 'rpgmaker_mz', savePath: path.join(root, 'save') };
    }

    // Wolf RPG: Data/BasicData or Game.exe + Data.wolf
    if (fs.existsSync(path.join(root, 'Data.wolf')) || fs.existsSync(path.join(root, 'Data', 'BasicData'))) {
      return { engine: 'wolf_rpg', savePath: path.join(root, 'Save') };
    }

    // TyranoScript / Electron-based VN
    if (fs.existsSync(path.join(root, 'tyrano'))) {
      return { engine: 'tyrano', savePath: path.join(root, 'savedata') };
    }

    // Kirikiri / KAG
    if (fs.existsSync(path.join(root, 'data.xp3')) || fs.existsSync(path.join(root, 'savedata'))) {
      return { engine: 'kirikiri', savePath: path.join(root, 'savedata') };
    }

    // RPG Maker VX / VX Ace / XP (Game.rgss3a / Game.rgss2a / Game.rgssad)
    if (
      fs.existsSync(path.join(root, 'Game.rgss3a')) ||
      fs.existsSync(path.join(root, 'Game.rgss2a')) ||
      fs.existsSync(path.join(root, 'Game.rgssad')) ||
      fs.existsSync(path.join(root, 'Game.ini'))
    ) {
      return { engine: 'rpgmaker_vx', savePath: root };
    }

    // Generic fallback if a save folder already exists
    for (const candidate of ['save', 'Save', 'savedata', 'SaveData']) {
      const p = path.join(root, candidate);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        return { engine: 'custom', savePath: p };
      }
    }
  }

  return { engine: 'unknown', savePath: '' };
}

function isVxSaveFile(filename: string): boolean {
  return /^(save\d+|global)\.(rvdata2|rvdata|rxdata)$/i.test(filename);
}

function copyDirContents(srcDir: string, dstDir: string, vxFilter = false): number {
  if (!fs.existsSync(srcDir)) return 0;
  fs.mkdirSync(dstDir, { recursive: true });
  let copied = 0;

  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (vxFilter && !entry.isFile()) continue;
    if (vxFilter && !isVxSaveFile(entry.name)) continue;

    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copied += copyDirContents(src, dst, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst);
      copied += 1;
    }
  }

  return copied;
}

export function resolveEffectiveSaveConfig(work: WorkRecord): { engine: SaveEngine; gameSavePath: string } {
  if (work.saveSourcePath) {
    return {
      engine: work.saveEngine === 'unknown' ? 'custom' : work.saveEngine,
      gameSavePath: work.saveSourcePath
    };
  }
  if (work.installDir) {
    const detected = detectGameSaveLocation(work.installDir, work.exePath);
    if (detected.savePath) {
      upsertWork({
        workId: work.workId,
        saveEngine: detected.engine,
        saveSourcePath: detected.savePath
      });
      return { engine: detected.engine, gameSavePath: detected.savePath };
    }
  }
  return { engine: 'unknown', gameSavePath: '' };
}

export function getSaveVaultInfo(workId: string): SaveVaultInfo {
  const work = getWork(workId);
  const vaultPath = getVaultDir(workId);
  const stats = getDirStats(vaultPath);
  const resolved = work ? resolveEffectiveSaveConfig(work) : { engine: 'unknown' as SaveEngine, gameSavePath: '' };

  return {
    workId: workId.toUpperCase(),
    vaultPath,
    hasVaultFiles: stats.fileCount > 0,
    fileCount: stats.fileCount,
    totalBytes: stats.totalBytes,
    detectedEngine: resolved.engine,
    gameSavePath: resolved.gameSavePath,
    lastSyncedAt: work?.saveLastSyncedAt || ''
  };
}

/**
 * Restores independent vault saves into the game's actual save folder BEFORE launch.
 */
export function restoreSavesBeforeLaunch(workId: string): { ok: boolean; copied: number; message: string } {
  const work = getWork(workId);
  if (!work) return { ok: false, copied: 0, message: '未找到作品记录' };

  const vaultPath = getVaultDir(workId);
  if (!fs.existsSync(vaultPath)) {
    return { ok: true, copied: 0, message: '独立存档仓库暂无历史存档' };
  }

  const { engine, gameSavePath } = resolveEffectiveSaveConfig(work);
  if (!gameSavePath) {
    return { ok: true, copied: 0, message: '未识别到游戏存档目录，跳过自动恢复（可在详情页手动指定）' };
  }

  const vxFilter = engine === 'rpgmaker_vx';
  const copied = copyDirContents(vaultPath, gameSavePath, vxFilter);
  return { ok: true, copied, message: `已从独立仓库恢复 ${copied} 个存档文件` };
}

/**
 * Backs up game saves into the independent vault AFTER game exit (or manual sync).
 */
export function backupSavesToVault(workId: string): { ok: boolean; copied: number; message: string } {
  const work = getWork(workId);
  if (!work) return { ok: false, copied: 0, message: '未找到作品记录' };

  const { engine, gameSavePath } = resolveEffectiveSaveConfig(work);
  if (!gameSavePath) {
    return { ok: false, copied: 0, message: '未识别到游戏存档目录，请先手动指定存档路径' };
  }
  if (!fs.existsSync(gameSavePath)) {
    return { ok: true, copied: 0, message: '游戏存档目录尚未生成文件' };
  }

  const vaultPath = getVaultDir(workId);
  const vxFilter = engine === 'rpgmaker_vx';
  const copied = copyDirContents(gameSavePath, vaultPath, vxFilter);
  if (copied > 0) {
    upsertWork({
      workId: work.workId,
      saveLastSyncedAt: new Date().toISOString()
    });
  }
  return { ok: true, copied, message: `已备份 ${copied} 个存档文件到独立仓库` };
}

export function deleteVault(workId: string): void {
  const vaultPath = getVaultDir(workId);
  if (fs.existsSync(vaultPath)) {
    fs.rmSync(vaultPath, { recursive: true, force: true });
  }
}
