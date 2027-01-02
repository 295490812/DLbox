import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { app, BrowserWindow, clipboard, shell } from 'electron';
import { getSettings, getWork, mergeWorkDetailMeta, upsertWork } from './db';
import { detectBestExecutable, hasPlayDrmSignature, isIgnoredAuxiliaryExe } from './downloader';
import { backupSavesToVault, restoreSavesBeforeLaunch } from './saveVault';
import { startPlayDrmAutoActivate } from './playdrmAutofill';
import {
  detectWorkDrmKind,
  fetchWorkActivationKey,
  getSoftDenchiStatus
} from './softdenchi';
import { resolveAsciiLaunchTargetIfNeeded } from './unityDemosaic';

interface RunningGameSession {
  workId: string;
  startedAt: number;
  pid?: number;
  exeName: string;
  matchDirs: string[];
  win?: BrowserWindow | null;
  pollTimer?: NodeJS.Timeout;
  settled: boolean;
  seenProcess: boolean;
}

const runningGames = new Map<string, RunningGameSession>();

function emitRunningGamesChanged(preferredWin?: BrowserWindow | null): void {
  const ids = Array.from(runningGames.keys());
  const targets = new Set<BrowserWindow>();
  if (preferredWin && !preferredWin.isDestroyed()) {
    targets.add(preferredWin);
  }
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) targets.add(w);
  }
  for (const w of targets) {
    try {
      w.webContents.send('work:runningChanged', ids);
    } catch {
      // ignore closed webContents
    }
  }
}

export function getRunningWorkIds(): string[] {
  return Array.from(runningGames.keys());
}

function normalizeMatchDir(dirPath?: string): string {
  if (!dirPath) return '';
  try {
    return path.resolve(dirPath).toLowerCase().replace(/[\\/]+$/, '');
  } catch {
    return '';
  }
}

function findGameProcessPids(session: RunningGameSession): Promise<number[]> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    const dirsJson = JSON.stringify(session.matchDirs.filter(Boolean));
    const exeNameJson = JSON.stringify(session.exeName.toLowerCase());
    const knownPid = session.pid && session.pid > 0 ? session.pid : 0;
    const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$dirs = ConvertFrom-Json '${dirsJson.replace(/'/g, "''")}'
$exeName = ConvertFrom-Json '${exeNameJson.replace(/'/g, "''")}'
$knownPid = ${knownPid}
$procs = Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -gt 4 }
$pids = New-Object System.Collections.Generic.HashSet[int]
foreach ($p in $procs) {
  $pidVal = [int]$p.ProcessId
  if ($knownPid -gt 0 -and $pidVal -eq $knownPid) {
    [void]$pids.Add($pidVal)
    continue
  }
  $ep = if ($p.ExecutablePath) { $p.ExecutablePath.ToLowerInvariant() } else { '' }
  $matchedDir = $false
  if ($ep) {
    foreach ($d in $dirs) {
      if ($d -and ($ep.StartsWith($d + '\\') -or $ep -eq $d)) {
        $matchedDir = $true
        break
      }
    }
  }
  if ($matchedDir) {
    [void]$pids.Add($pidVal)
    continue
  }
  if (-not $ep -and $exeName -and $p.Name -and $p.Name.ToLowerInvariant() -eq $exeName) {
    [void]$pids.Add($pidVal)
  }
}
@($pids) -join ','
`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
      { windowsHide: true, timeout: 4500 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([]);
          return;
        }
        const parsed = stdout
          .trim()
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n > 4);
        resolve(parsed);
      }
    );
  });
}

function killPidTree(pid: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, (err) => {
        resolve(!err);
      });
    } else {
      try {
        process.kill(pid, 'SIGTERM');
        resolve(true);
      } catch {
        resolve(false);
      }
    }
  });
}

function finalizeRunningSession(session: RunningGameSession, skipRecordIfNeverRan = false): void {
  if (session.settled) return;
  session.settled = true;
  if (session.pollTimer) {
    clearInterval(session.pollTimer);
    session.pollTimer = undefined;
  }
  if (runningGames.get(session.workId) === session) {
    runningGames.delete(session.workId);
  }
  emitRunningGamesChanged(session.win);

  if (skipRecordIfNeverRan) return;

  const elapsedSec = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
  const latest = getWork(session.workId);
  if (latest) {
    backupSavesToVault(session.workId);
    const after = upsertWork({
      workId: session.workId,
      playTimeSec: (latest.playTimeSec || 0) + elapsedSec,
      lastPlayedAt: new Date().toISOString()
    });
    if (session.win && !session.win.isDestroyed()) {
      session.win.webContents.send('work:updated', after);
    }
  }
}

function startProcessMonitor(session: RunningGameSession): void {
  if (session.settled || session.pollTimer) return;
  let probing = false;
  const check = async () => {
    if (session.settled || probing) return;
    probing = true;
    try {
      const pids = await findGameProcessPids(session);
      if (session.settled) return;
      if (pids.length > 0) {
        session.seenProcess = true;
        if (!session.pid || !pids.includes(session.pid)) {
          session.pid = pids[0];
        }
      } else if (session.seenProcess) {
        finalizeRunningSession(session, false);
      } else if (Date.now() - session.startedAt > 15_000) {
        // Grace period elapsed without locating a running game process
        finalizeRunningSession(session, true);
      }
    } finally {
      probing = false;
    }
  };
  session.pollTimer = setInterval(() => {
    void check();
  }, 2500);
  // First probe shortly after launcher spawns child
  setTimeout(() => {
    void check();
  }, 1200);
}

export async function stopWork(workId: string): Promise<{ ok: boolean; message: string }> {
  const id = workId.toUpperCase();
  const session = runningGames.get(id);
  if (!session) {
    emitRunningGamesChanged();
    return { ok: true, message: '该游戏当前未在运行' };
  }

  const pidSet = new Set<number>();
  if (session.pid && session.pid > 4) {
    pidSet.add(session.pid);
  }
  const detectedPids = await findGameProcessPids(session).catch(() => [] as number[]);
  for (const p of detectedPids) {
    pidSet.add(p);
  }

  await Promise.all([...pidSet].map((pid) => killPidTree(pid)));
  finalizeRunningSession(session, false);
  return { ok: true, message: '已停止游戏并同步存档' };
}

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
  options?: { forceLocaleEmulator?: boolean; skipSoftDenchiCheck?: boolean }
): Promise<{
  ok: boolean;
  message: string;
  copiedSerialKey?: boolean;
  needsSoftDenchi?: boolean;
}> {
  const id = workId.toUpperCase();
  const initialWork = getWork(id);
  if (!initialWork) return { ok: false, message: '未找到该作品' };
  if (initialWork.status !== 'installed') return { ok: false, message: '该作品尚未安装' };

  let work = initialWork;
  const pushUpdated = (updated: typeof work) => {
    work = updated;
    if (win && !win.isDestroyed()) {
      win.webContents.send('work:updated', updated);
    }
  };
  const sendToast = (text: string) => {
    if (text && win && !win.isDestroyed()) {
      win.webContents.send('app:toast', text);
    }
  };

  // Non-game works open their folder for now (standalone readers/players planned later)
  if (work.workType !== 'game' && !work.exePath) {
    if (work.installDir && fs.existsSync(work.installDir)) {
      await shell.openPath(work.installDir);
      return { ok: true, message: '已打开作品目录' };
    }
    return { ok: false, message: '作品目录不存在' };
  }

  // Auto-correct missing, auxiliary (OpenSaveFolder.exe), or PlayDRM direct-exe (must launch startup.exe)
  if (work.workType === 'game' && work.installDir && fs.existsSync(work.installDir)) {
    const exeExists = Boolean(work.exePath && fs.existsSync(work.exePath));
    const currentBase = work.exePath ? path.basename(work.exePath) : '';
    const isPlayDrmDirectBypass =
      exeExists &&
      !/^startup\.exe$/i.test(currentBase) &&
      hasPlayDrmSignature(work.exePath) &&
      hasPlayDrmSignature(path.join(path.dirname(work.exePath), 'startup.exe'));

    const needsRedetect =
      !exeExists || isIgnoredAuxiliaryExe(currentBase) || isPlayDrmDirectBypass;
    if (needsRedetect) {
      const fixedExe = isPlayDrmDirectBypass
        ? path.join(path.dirname(work.exePath), 'startup.exe')
        : detectBestExecutable(work.installDir);
      if (
        fixedExe &&
        fs.existsSync(fixedExe) &&
        fixedExe.toLowerCase() !== (work.exePath || '').toLowerCase()
      ) {
        const patchedVersions = Array.isArray(work.versions)
          ? work.versions.map((slot) =>
              slot.installDir.toLowerCase() === work.installDir.toLowerCase() &&
              (!slot.exePath ||
                isIgnoredAuxiliaryExe(path.basename(slot.exePath)) ||
                isPlayDrmDirectBypass)
                ? { ...slot, exePath: fixedExe }
                : slot
            )
          : undefined;
        pushUpdated(
          upsertWork({
            workId: id,
            exePath: fixedExe,
            ...(patchedVersions ? { versions: patchedVersions } : {})
          })
        );
      }
    }
  }

  if (!work.exePath || !fs.existsSync(work.exePath)) {
    return { ok: false, message: '未找到启动程序 (.exe)，请先点击「指定启动程序」手动选择' };
  }

  if (runningGames.has(id)) {
    return { ok: false, message: '该游戏已在运行中' };
  }

  // Accurately detect DRM type (PlayDRM vs SoftDenchi vs none) and cache it
  const hadDrmKindBefore = Boolean(initialWork.detailMeta?.drmKind);
  const drmKind = work.workType === 'game' ? detectWorkDrmKind(work) : 'none';
  if (
    work.workType === 'game' &&
    (work.detailMeta?.drmKind !== drmKind ||
      (drmKind === 'playdrm' && work.detailMeta?.requiresSoftDenchi) ||
      (drmKind === 'softdenchi' && !work.detailMeta?.requiresSoftDenchi))
  ) {
    const marked = mergeWorkDetailMeta(id, {
      drmKind,
      requiresSoftDenchi: drmKind === 'softdenchi'
    });
    if (marked) pushUpdated(marked);
  }

  // Only prompt SoftDenchi runtime install when the work truly uses SoftDenchi (never for PlayDRM!)
  if (drmKind === 'softdenchi' && !options?.skipSoftDenchiCheck) {
    const sd = await getSoftDenchiStatus();
    if (!sd.installed) {
      return {
        ok: false,
        needsSoftDenchi: true,
        message: '该游戏需要 ソフト電池 运行库才能激活运行'
      };
    }
  }

  // Helper: auto-fetch & copy user's own official activation / PlayDRM / SoftDenchi key before first launch
  let copiedSerialKey = false;
  let resolvedSerialKey = (work.detailMeta?.serialKey || '').trim();
  let spawnedPid: number | undefined;
  let launchReady = false;
  let autoFillStarted = false;

  const triggerPlayDrmAutoFill = (key: string) => {
    if (
      autoFillStarted ||
      !key ||
      drmKind !== 'playdrm' ||
      work.detailMeta?.activationDone ||
      !work.exePath
    ) {
      return;
    }
    autoFillStarted = true;
    startPlayDrmAutoActivate({
      workId: id,
      startupExePath: work.exePath,
      startupPid: spawnedPid,
      serialKey: key,
      onStatus: (status, detail) => {
        if (status === 'filled') {
          sendToast('PlayDRM 已自动填入 16 位密匙并点击认证');
        } else if (status === 'activated') {
          const done = mergeWorkDetailMeta(id, { activationDone: true });
          if (done) pushUpdated(done);
          sendToast('PlayDRM 已自动完成激活');
        } else if (status === 'failed') {
          sendToast(
            detail
              ? `PlayDRM 认证提示：${detail.slice(0, 60)}（密匙已复制到剪贴板）`
              : 'PlayDRM 自动认证未通过，请在弹窗查看提示（密匙已复制到剪贴板）'
          );
        }
      }
    });
  };

  if (work.workType === 'game' && !work.detailMeta?.activationDone) {
    const shouldTryAutoFetch =
      !resolvedSerialKey &&
      work.isOwned &&
      (drmKind === 'playdrm' ||
        ((drmKind === 'softdenchi' || /^VJ\d{6,9}$/i.test(id)) &&
          (!work.detailMeta?.serialKeyCheckedAt || (!hadDrmKindBefore && drmKind !== 'none'))));
    if (shouldTryAutoFetch) {
      try {
        const fetchPromise = fetchWorkActivationKey(id, true, pushUpdated).then((fetched) => {
          if (fetched?.ok && fetched.serialKey) {
            const k = fetched.serialKey.trim();
            resolvedSerialKey = k;
            if (!copiedSerialKey) {
              try {
                clipboard.writeText(k);
                copiedSerialKey = true;
              } catch {
                // ignore clipboard write errors
              }
            }
            if (launchReady) {
              triggerPlayDrmAutoFill(k);
            }
          }
          return fetched;
        });
        const fetched = await Promise.race([
          fetchPromise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500))
        ]);
        if (fetched?.ok && fetched.serialKey) {
          resolvedSerialKey = fetched.serialKey.trim();
        }
      } catch {
        // Never block game launch on activation key fetch errors
      }
    }
    if (resolvedSerialKey && !copiedSerialKey) {
      try {
        clipboard.writeText(resolvedSerialKey);
        copiedSerialKey = true;
      } catch {
        // ignore clipboard write errors
      }
    }
  }

  // 1. Restore independent vault saves BEFORE launching
  restoreSavesBeforeLaunch(id);

  // 2. Build launch command (direct or via Locale Emulator)
  const settings = getSettings();
  const launchTarget = resolveAsciiLaunchTargetIfNeeded(id, work.exePath);
  const effectiveExePath = launchTarget.exePath;
  let command = effectiveExePath;
  let args: string[] = [];
  const cwd = launchTarget.cwd;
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
      args = profileGuid ? ['-runas', profileGuid, effectiveExePath] : ['-run', effectiveExePath];
      launchedWithLE = true;
    }
  }

  const startedAt = Date.now();
  const matchDirs = Array.from(
    new Set(
      [
        normalizeMatchDir(work.installDir),
        normalizeMatchDir(path.dirname(work.exePath)),
        normalizeMatchDir(cwd)
      ].filter(Boolean)
    )
  );
  const gameSession: RunningGameSession = {
    workId: id,
    startedAt,
    exeName: path.basename(work.exePath),
    matchDirs,
    win,
    settled: false,
    seenProcess: !launchedWithLE
  };
  runningGames.set(id, gameSession);
  emitRunningGamesChanged(win);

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

  let exitedCleanlyDuringStartup = false;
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
      finalizeRunningSession(gameSession, true);
      finish({ ok: false, errorMessage: err?.message || '进程启动失败' });
    });

    child.once('exit', (code) => {
      if (typeof code === 'number' && code !== 0) {
        finalizeRunningSession(gameSession, true);
        const detail = stderrChunks.trim().split(/\r?\n/).find(Boolean);
        finish({
          ok: false,
          errorMessage: detail
            ? `转区启动失败（退出码 ${code}）：${detail.slice(0, 140)}`
            : `启动进程异常退出（退出码 ${code}）`
        });
      } else {
        // LEProc.exe or wrapper launcher spawns the real game and exits cleanly with code 0
        exitedCleanlyDuringStartup = true;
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
  } else if (child.pid && child.exitCode === null) {
    gameSession.pid = child.pid;
  }

  spawnedPid = child.pid;
  launchReady = true;
  if (resolvedSerialKey) {
    triggerPlayDrmAutoFill(resolvedSerialKey);
  }

  const updatedStart = upsertWork({
    workId: id,
    lastPlayedAt: new Date().toISOString()
  });
  if (win && !win.isDestroyed()) {
    win.webContents.send('work:updated', updatedStart);
  }

  if (child.exitCode === null && !launchedWithLE) {
    child.on('error', () => {
      finalizeRunningSession(gameSession, false);
    });

    child.on('exit', () => {
      // Some games use a short-lived bootstrapper exe that spawns the real game exe in the same folder
      if (Date.now() - startedAt < 5000) {
        gameSession.pid = undefined;
        gameSession.seenProcess = false;
        startProcessMonitor(gameSession);
      } else {
        finalizeRunningSession(gameSession, false);
      }
    });
  } else if (launchedWithLE || exitedCleanlyDuringStartup) {
    gameSession.pid = undefined;
    gameSession.seenProcess = false;
    startProcessMonitor(gameSession);
  } else {
    finalizeRunningSession(gameSession, true);
  }

  const baseMessage = fallbackNote
    ? fallbackNote
    : launchedWithLE
      ? '已通过 Locale Emulator 日区转区启动'
      : '已启动游戏';

  return {
    ok: true,
    copiedSerialKey,
    message: copiedSerialKey
      ? drmKind === 'playdrm' && autoFillStarted
        ? `${baseMessage}，已复制密匙并将自动填入激活`
        : drmKind === 'playdrm'
          ? `${baseMessage}，已复制密匙到剪贴板（按 Ctrl+V 粘贴）`
          : `${baseMessage}，已复制激活码到剪贴板（按 Ctrl+V 粘贴）`
      : baseMessage
  };
}
