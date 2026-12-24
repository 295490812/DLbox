import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app, BrowserWindow, shell } from 'electron';
import { getSettings, getWork, upsertWork } from './db';
import { backupSavesToVault, restoreSavesBeforeLaunch } from './saveVault';

const runningGames = new Set<string>();

function resolveLocaleEmulatorPath(configuredPath?: string): string {
  if (configuredPath && fs.existsSync(configuredPath)) {
    return configuredPath;
  }
  const candidates = [
    path.join(app.getAppPath(), 'resources', 'locale-emulator', 'LEProc.exe'),
    path.join(process.resourcesPath || '', 'locale-emulator', 'LEProc.exe'),
    path.join(process.cwd(), 'resources', 'locale-emulator', 'LEProc.exe')
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

export async function launchWork(
  workId: string,
  win: BrowserWindow | null
): Promise<{ ok: boolean; message: string }> {
  const id = workId.toUpperCase();
  const work = getWork(id);
  if (!work) return { ok: false, message: '未找到该作品' };
  if (work.status !== 'installed') return { ok: false, message: '该作品尚未安装' };

  // Non-game works open their folder for now (standalone readers/players planned later)
  if (work.workType !== 'game' && !work.exePath) {
    if (work.installDir && fs.existsSync(work.installDir)) {
      await shell.openPath(work.installDir);
      return { ok: true, message: '已打开作品目录' };
    }
    return { ok: false, message: '作品目录不存在' };
  }

  if (!work.exePath || !fs.existsSync(work.exePath)) {
    return { ok: false, message: '未找到启动程序 (.exe)，请先点击「指定启动程序」手动选择' };
  }

  if (runningGames.has(id)) {
    return { ok: false, message: '该游戏已在运行中' };
  }

  // 1. Restore independent vault saves BEFORE launching
  restoreSavesBeforeLaunch(id);

  // 2. Build launch command (direct or via Locale Emulator)
  const settings = getSettings();
  let command = work.exePath;
  let args: string[] = [];
  const cwd = path.dirname(work.exePath);

  if (work.useLocaleEmulator) {
    const lePath = resolveLocaleEmulatorPath(settings.localeEmulatorPath);
    if (!lePath) {
      return {
        ok: false,
        message: '未找到内置或自定义的 Locale Emulator (LEProc.exe)，请在「设置」中检查路径'
      };
    }
    command = lePath;
    args = ['-run', work.exePath];
  }

  const startedAt = Date.now();
  runningGames.add(id);

  const updatedStart = upsertWork({
    workId: id,
    lastPlayedAt: new Date().toISOString()
  });
  if (win && !win.isDestroyed()) {
    win.webContents.send('work:updated', updatedStart);
  }

  const child = spawn(command, args, {
    cwd,
    detached: false,
    windowsHide: false
  });

  child.on('error', () => {
    runningGames.delete(id);
  });

  child.on('exit', () => {
    runningGames.delete(id);
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const latest = getWork(id);
    if (latest) {
      // 3. Automatically back up saves into independent vault AFTER exit
      backupSavesToVault(id);
      const after = upsertWork({
        workId: id,
        playTimeSec: (latest.playTimeSec || 0) + elapsedSec,
        lastPlayedAt: new Date().toISOString()
      });
      if (win && !win.isDestroyed()) {
        win.webContents.send('work:updated', after);
      }
    }
  });

  return {
    ok: true,
    message: work.useLocaleEmulator ? '已通过 Locale Emulator 日区转区启动' : '已启动游戏'
  };
}
