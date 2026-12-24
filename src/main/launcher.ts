import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { app, BrowserWindow, shell } from 'electron';
import { getSettings, getWork, upsertWork } from './db';
import { backupSavesToVault, restoreSavesBeforeLaunch } from './saveVault';

const runningGames = new Set<string>();

function resolveLocaleEmulatorPath(configuredPath?: string): string {
  if (configuredPath && !configuredPath.includes('.asar') && fs.existsSync(configuredPath)) {
    return configuredPath;
  }
  const candidates = [
    path.join(process.resourcesPath || '', 'locale-emulator', 'LEProc.exe'),
    path.join(app.getAppPath(), 'resources', 'locale-emulator', 'LEProc.exe'),
    path.join(process.cwd(), 'resources', 'locale-emulator', 'LEProc.exe')
  ];
  for (const p of candidates) {
    if (p && !p.includes('.asar') && fs.existsSync(p)) return p;
  }
  return '';
}

function resolveLocaleEmulatorProfileGuid(leProcPath: string): string {
  try {
    const configPath = path.join(path.dirname(leProcPath), 'LEConfig.xml');
    if (!fs.existsSync(configPath)) return '';
    const xml = fs.readFileSync(configPath, 'utf8');
    // Prefer a profile whose Location is ja-JP
    const profileBlocks = [...xml.matchAll(/<Profile\b([^>]*)>([\s\S]*?)<\/Profile>/gi)];
    let firstGuid = '';
    for (const block of profileBlocks) {
      const attrs = block[1] || '';
      const body = block[2] || '';
      const guidMatch = attrs.match(/\bGuid\s*=\s*"([^"]+)"/i);
      if (!guidMatch) continue;
      const guid = guidMatch[1].trim();
      if (!firstGuid) firstGuid = guid;
      if (/<Location>\s*ja-JP\s*<\/Location>/i.test(body)) {
        return guid;
      }
    }
    return firstGuid;
  } catch {
    return '';
  }
}

function detectPeArchitecture(exePath: string): 'x86' | 'x64' | 'unknown' {
  let fd: number | null = null;
  try {
    fd = fs.openSync(exePath, 'r');
    const dosHeader = Buffer.alloc(64);
    const readDos = fs.readSync(fd, dosHeader, 0, 64, 0);
    if (readDos < 64 || dosHeader[0] !== 0x4d || dosHeader[1] !== 0x5a) {
      return 'unknown';
    }
    const peOffset = dosHeader.readUInt32LE(0x3c);
    const peHeader = Buffer.alloc(6);
    const readPe = fs.readSync(fd, peHeader, 0, 6, peOffset);
    if (
      readPe < 6 ||
      peHeader[0] !== 0x50 ||
      peHeader[1] !== 0x45 ||
      peHeader[2] !== 0x00 ||
      peHeader[3] !== 0x00
    ) {
      return 'unknown';
    }
    const machine = peHeader.readUInt16LE(4);
    if (machine === 0x014c) return 'x86';
    if (machine === 0x8664 || machine === 0xaa64) return 'x64';
    return 'unknown';
  } catch {
    return 'unknown';
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

export async function launchWork(
  workId: string,
  win: BrowserWindow | null,
  options?: { forceLocaleEmulator?: boolean }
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
  let launchedWithLE = false;
  let fallbackNote = '';

  const shouldUseLE =
    typeof options?.forceLocaleEmulator === 'boolean'
      ? options.forceLocaleEmulator
      : work.useLocaleEmulator;

  if (shouldUseLE) {
    const arch = detectPeArchitecture(work.exePath);
    if (arch === 'x64') {
      // Locale Emulator 2.5.0.1 only supports 32-bit (x86) processes; launch x64 games directly
      fallbackNote = '检测到 64 位游戏（Locale Emulator 仅支持 32 位程序），已自动直接启动';
    } else {
      const lePath = resolveLocaleEmulatorPath(settings.localeEmulatorPath);
      if (!lePath) {
        return {
          ok: false,
          message: '未找到内置或自定义的 Locale Emulator (LEProc.exe)，请在「设置」中检查路径'
        };
      }
      const leDir = path.dirname(lePath);
      const commonLibPath = path.join(leDir, 'LECommonLibrary.dll');
      if (!fs.existsSync(commonLibPath)) {
        return {
          ok: false,
          message: `Locale Emulator 缺少依赖文件 LECommonLibrary.dll（目录：${leDir}）`
        };
      }
      const profileGuid = resolveLocaleEmulatorProfileGuid(lePath);
      command = lePath;
      args = profileGuid ? ['-runas', profileGuid, work.exePath] : ['-run', work.exePath];
      launchedWithLE = true;
    }
  }

  const startedAt = Date.now();
  runningGames.add(id);

  const child = spawn(command, args, {
    cwd,
    detached: launchedWithLE,
    windowsHide: false,
    stdio: ['ignore', 'ignore', 'pipe']
  });

  let stderrChunks = '';
  if (child.stderr) {
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrChunks.length < 1024) {
        stderrChunks += chunk.toString('utf8');
      }
    });
  }

  const startupCheck = await new Promise<{ ok: boolean; errorMessage?: string }>((resolve) => {
    let settled = false;
    const finish = (res: { ok: boolean; errorMessage?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const timer = setTimeout(() => finish({ ok: true }), 600);

    child.once('error', (err) => {
      runningGames.delete(id);
      finish({ ok: false, errorMessage: err?.message || '进程启动失败' });
    });

    child.once('exit', (code) => {
      runningGames.delete(id);
      if (typeof code === 'number' && code !== 0) {
        const detail = stderrChunks.trim().split(/\r?\n/).find(Boolean);
        finish({
          ok: false,
          errorMessage: detail
            ? `转区启动失败（退出码 ${code}）：${detail.slice(0, 140)}`
            : `启动进程异常退出（退出码 ${code}）`
        });
      } else {
        // LEProc.exe spawns the target game and exits cleanly with code 0
        finish({ ok: true });
      }
    });
  });

  if (!startupCheck.ok) {
    return {
      ok: false,
      message: startupCheck.errorMessage || '启动游戏失败'
    };
  }

  if (launchedWithLE) {
    try {
      child.unref();
    } catch {
      // ignore
    }
  }

  const updatedStart = upsertWork({
    workId: id,
    lastPlayedAt: new Date().toISOString()
  });
  if (win && !win.isDestroyed()) {
    win.webContents.send('work:updated', updatedStart);
  }

  if (child.exitCode === null) {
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
  }

  return {
    ok: true,
    message: fallbackNote
      ? fallbackNote
      : launchedWithLE
        ? '已通过 Locale Emulator 日区转区启动'
        : '已启动游戏'
  };
}
