import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, shell } from 'electron';
import sevenBin from '7zip-bin';
import type {
  UnityArch,
  UnityBackend,
  UnityDemosaicStatus,
  UnityStaticScanResult,
  UnityStaticShaderItem
} from '../shared/types';
import { getWork } from './db';

const DYNAMIC_MANIFEST_FILE = '.dlbox-demosaic-dynamic.json';

interface DynamicDemosaicManifest {
  installedAt: string;
  backend: UnityBackend;
  arch: UnityArch;
  pluginFileName: string;
  installedBepInEx: boolean;
  addedFiles: string[];
}

interface StaticBackupManifest {
  patchedAt?: string;
  backedUpFiles?: string[];
  patchedShaders?: { shaderName?: string; relPath?: string; pathId?: number }[];
  crcCleared?: boolean;
}

interface UnityDetectionResult {
  isUnity: boolean;
  unityRootDir?: string;
  backend?: UnityBackend;
  arch?: UnityArch;
}

function resolveBundledDemosaicDir(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'unity-demosaic'),
    path.join(app.getAppPath(), 'resources', 'unity-demosaic'),
    path.join(process.cwd(), 'resources', 'unity-demosaic')
  ];
  for (const p of candidates) {
    if (p && !p.includes('.asar') && fs.existsSync(p)) {
      return p;
    }
  }
  return '';
}

function resolveSevenZipBin(): string {
  const unpacked = sevenBin.path7za.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpacked)) return unpacked;
  return sevenBin.path7za;
}

function getStaticBackupDir(workId: string): string {
  const safeId = workId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return path.join(app.getPath('userData'), 'DLsiteClientData', 'DemosaicBackups', safeId);
}

function detectPeArch(binaryPath: string): UnityArch | 'unknown' {
  let fd: number | null = null;
  try {
    fd = fs.openSync(binaryPath, 'r');
    const dos = Buffer.alloc(64);
    if (fs.readSync(fd, dos, 0, 64, 0) < 64 || dos[0] !== 0x4d || dos[1] !== 0x5a) {
      return 'unknown';
    }
    const peOffset = dos.readUInt32LE(0x3c);
    const pe = Buffer.alloc(6);
    if (
      fs.readSync(fd, pe, 0, 6, peOffset) < 6 ||
      pe[0] !== 0x50 ||
      pe[1] !== 0x45 ||
      pe[2] !== 0x00 ||
      pe[3] !== 0x00
    ) {
      return 'unknown';
    }
    const machine = pe.readUInt16LE(4);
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
        // Ignore
      }
    }
  }
}

function isAuxiliaryExe(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    lower.includes('unitycrashhandler') ||
    lower.includes('crashreport') ||
    lower.includes('unins') ||
    lower.includes('setup') ||
    lower.includes('opensavefolder') ||
    lower.includes('resetconfig') ||
    lower.includes('config')
  );
}

function checkUnityRootDir(dir: string): UnityDetectionResult | null {
  if (!dir || !fs.existsSync(dir)) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const namesLower = new Set(entries.map((e) => e.name.toLowerCase()));
  const dataDirs = entries
    .filter((e) => e.isDirectory() && e.name.toLowerCase().endsWith('_data'))
    .map((e) => path.join(dir, e.name));

  let hasUnityData = false;
  let hasIl2cppData = false;
  let hasManagedData = false;
  for (const d of dataDirs) {
    if (
      fs.existsSync(path.join(d, 'globalgamemanagers')) ||
      fs.existsSync(path.join(d, 'globalgamemanagers.assets')) ||
      fs.existsSync(path.join(d, 'data.unity3d')) ||
      fs.existsSync(path.join(d, 'resources.assets')) ||
      fs.existsSync(path.join(d, 'Managed')) ||
      fs.existsSync(path.join(d, 'il2cpp_data'))
    ) {
      hasUnityData = true;
    }
    if (fs.existsSync(path.join(d, 'il2cpp_data'))) hasIl2cppData = true;
    if (fs.existsSync(path.join(d, 'Managed'))) hasManagedData = true;
  }

  const hasUnityPlayer = namesLower.has('unityplayer.dll');
  const hasGameAssembly = namesLower.has('gameassembly.dll');
  const hasMonoDir = namesLower.has('monobleedingedge') || namesLower.has('mono');

  if (!hasUnityPlayer && !hasGameAssembly && !hasUnityData) {
    return null;
  }

  const backend: UnityBackend =
    hasGameAssembly || (hasIl2cppData && !hasManagedData) ? 'il2cpp' : 'mono';

  // Detect architecture via game exe first, then UnityPlayer.dll / GameAssembly.dll
  let arch: UnityArch | 'unknown' = 'unknown';
  const exeCandidates = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe') && !isAuxiliaryExe(e.name))
    .map((e) => path.join(dir, e.name));
  for (const exe of exeCandidates) {
    const a = detectPeArch(exe);
    if (a !== 'unknown') {
      arch = a;
      break;
    }
  }
  if (arch === 'unknown' && hasUnityPlayer) {
    arch = detectPeArch(path.join(dir, 'UnityPlayer.dll'));
  }
  if (arch === 'unknown' && hasGameAssembly) {
    arch = detectPeArch(path.join(dir, 'GameAssembly.dll'));
  }
  if (arch === 'unknown') {
    arch = hasMonoDir && !namesLower.has('unitycrashhandler64.exe') && namesLower.has('unitycrashhandler32.exe')
      ? 'x86'
      : 'x64';
  }

  return {
    isUnity: true,
    unityRootDir: dir,
    backend,
    arch
  };
}

function detectUnityGameForWork(workId: string): UnityDetectionResult {
  const work = getWork(workId.toUpperCase()) || getWork(workId);
  if (!work || work.status !== 'installed') {
    return { isUnity: false };
  }

  const candidateDirs: string[] = [];
  if (work.exePath && fs.existsSync(work.exePath)) {
    candidateDirs.push(path.dirname(work.exePath));
  }
  if (work.installDir && fs.existsSync(work.installDir)) {
    candidateDirs.push(work.installDir);
  }

  const visited = new Set<string>();
  const queue: { dir: string; depth: number }[] = candidateDirs.map((d) => ({ dir: d, depth: 0 }));

  while (queue.length > 0) {
    const { dir, depth } = queue.shift()!;
    const norm = path.resolve(dir).toLowerCase();
    if (visited.has(norm)) continue;
    visited.add(norm);

    const hit = checkUnityRootDir(dir);
    if (hit) return hit;

    if (depth < 2) {
      try {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (!ent.isDirectory()) continue;
          const low = ent.name.toLowerCase();
          if (
            low.endsWith('_data') ||
            low === 'bepinex' ||
            low === 'monobleedingedge' ||
            low === 'dotnet' ||
            low === 'saves'
          ) {
            continue;
          }
          queue.push({ dir: path.join(dir, ent.name), depth: depth + 1 });
        }
      } catch {
        // Ignore unreadable subdir
      }
    }
  }

  return { isUnity: false };
}

function readDynamicManifest(unityRootDir: string): DynamicDemosaicManifest | null {
  const p = path.join(unityRootDir, DYNAMIC_MANIFEST_FILE);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as DynamicDemosaicManifest;
  } catch {
    return null;
  }
}

function readStaticBackupManifest(workId: string): StaticBackupManifest | null {
  const p = path.join(getStaticBackupDir(workId), 'manifest.json');
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8')) as StaticBackupManifest;
  } catch {
    return null;
  }
}

function readDoorstopEnabled(unityRootDir: string): boolean | null {
  const iniPath = path.join(unityRootDir, 'doorstop_config.ini');
  if (!fs.existsSync(iniPath)) return null;
  try {
    const raw = fs.readFileSync(iniPath, 'utf8');
    const m = raw.match(/^\s*enabled\s*=\s*(true|false)\s*$/im);
    if (!m?.[1]) return null;
    return m[1].toLowerCase() === 'true';
  } catch {
    return null;
  }
}

function writeDoorstopEnabled(unityRootDir: string, enabled: boolean): boolean {
  const iniPath = path.join(unityRootDir, 'doorstop_config.ini');
  if (!fs.existsSync(iniPath)) return false;
  try {
    const raw = fs.readFileSync(iniPath, 'utf8');
    const next = /^\s*enabled\s*=/im.test(raw)
      ? raw.replace(/^(\s*enabled\s*=\s*)(?:true|false)/im, `$1${enabled ? 'true' : 'false'}`)
      : `[General]\nenabled = ${enabled ? 'true' : 'false'}\n${raw}`;
    fs.writeFileSync(iniPath, next, 'utf8');
    return true;
  } catch {
    return false;
  }
}

function readDemosaicCfgEnabled(unityRootDir: string): boolean | null {
  const cfgPath = path.join(unityRootDir, 'BepInEx', 'config', 'demosaic.cfg');
  if (!fs.existsSync(cfgPath)) return null;
  try {
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const m = raw.match(/^\s*EnablePlugin\s*=\s*(true|false)\s*$/im);
    if (!m?.[1]) return null;
    return m[1].toLowerCase() === 'true';
  } catch {
    return null;
  }
}

function ensureSilentBepInExConsoleCfg(unityRootDir: string): boolean {
  const cfgDir = path.join(unityRootDir, 'BepInEx', 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  const cfgPath = path.join(cfgDir, 'BepInEx.cfg');
  if (!fs.existsSync(cfgPath)) {
    fs.writeFileSync(
      cfgPath,
      '[Logging.Console]\r\nEnabled = false\r\n',
      'utf8'
    );
    return true;
  }
  return false;
}

function resolvePureAsciiJunctionBase(targetDir: string): string {
  const isAscii = (p: string) => /^[\x20-\x7E]+$/.test(p);
  const candidates = [
    path.join(os.tmpdir(), 'dlbox-unity-run'),
    'C:\\Users\\Public\\DLboxRun',
    path.join(path.parse(path.resolve(targetDir)).root, '.dlbox-unity-run')
  ];
  for (const dir of candidates) {
    if (!dir || !isAscii(dir)) continue;
    try {
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    } catch {
      // Try next candidate
    }
  }
  return '';
}

function removeJunctionSafely(linkDir: string): void {
  try {
    const stat = fs.lstatSync(linkDir);
    if (!stat.isSymbolicLink()) return;
    try {
      fs.unlinkSync(linkDir);
    } catch {
      fs.rmdirSync(linkDir);
    }
  } catch {
    // Not present or cannot inspect
  }
}

export function resolveAsciiLaunchTargetIfNeeded(
  workId: string,
  originalExePath: string
): { exePath: string; cwd: string; usedAsciiJunction: boolean } {
  const originalDir = path.dirname(originalExePath);
  const hasNonAscii = /[^\x20-\x7E]/.test(originalDir);
  if (!hasNonAscii) {
    return { exePath: originalExePath, cwd: originalDir, usedAsciiJunction: false };
  }

  // Only create a pure-ASCII NTFS junction when BepInEx / Doorstop is active in this Unity folder,
  // working around BepInEx 6 Mono's MonoAssemblyHelper / DOORSTOP_MONO_LIB_PATH non-ASCII bug.
  const hasWinhttp = fs.existsSync(path.join(originalDir, 'winhttp.dll'));
  const hasBepCore = fs.existsSync(path.join(originalDir, 'BepInEx', 'core'));
  const doorstopEnabled = readDoorstopEnabled(originalDir);
  if (!hasWinhttp || !hasBepCore || doorstopEnabled === false) {
    return { exePath: originalExePath, cwd: originalDir, usedAsciiJunction: false };
  }

  ensureSilentBepInExConsoleCfg(originalDir);

  const asciiBase = resolvePureAsciiJunctionBase(originalDir);
  if (!asciiBase) {
    return { exePath: originalExePath, cwd: originalDir, usedAsciiJunction: false };
  }

  const safeId = (workId || 'game').replace(/[^a-zA-Z0-9_-]/g, '_') || 'game';
  const linkDir = path.join(asciiBase, safeId);
  try {
    removeJunctionSafely(linkDir);
    if (fs.existsSync(linkDir)) {
      return { exePath: originalExePath, cwd: originalDir, usedAsciiJunction: false };
    }
    fs.symlinkSync(originalDir, linkDir, 'junction');
    const mappedExe = path.join(linkDir, path.basename(originalExePath));
    if (fs.existsSync(mappedExe)) {
      return { exePath: mappedExe, cwd: linkDir, usedAsciiJunction: true };
    }
    removeJunctionSafely(linkDir);
  } catch {
    // Fall back to direct launch if junction creation is unavailable (e.g. FAT32/exFAT)
  }
  return { exePath: originalExePath, cwd: originalDir, usedAsciiJunction: false };
}

function upsertDemosaicCfg(unityRootDir: string, patch: { enablePlugin?: boolean; toggleKey?: string }): void {
  const cfgDir = path.join(unityRootDir, 'BepInEx', 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  const cfgPath = path.join(cfgDir, 'demosaic.cfg');

  if (!fs.existsSync(cfgPath)) {
    const lines = [
      '[General]',
      `EnablePlugin = ${patch.enablePlugin === false ? 'false' : 'true'}`,
      `TogglePluginKey = ${patch.toggleKey || 'F7'}`,
      ''
    ];
    fs.writeFileSync(cfgPath, lines.join('\r\n'), 'utf8');
    return;
  }

  let content = fs.readFileSync(cfgPath, 'utf8');
  if (patch.enablePlugin !== undefined) {
    if (/^\s*EnablePlugin\s*=/im.test(content)) {
      content = content.replace(
        /^(\s*EnablePlugin\s*=\s*)(?:true|false)/im,
        `$1${patch.enablePlugin ? 'true' : 'false'}`
      );
    } else if (/^\[General\]/im.test(content)) {
      content = content.replace(
        /^(\[General\]\s*\r?\n)/im,
        `$1EnablePlugin = ${patch.enablePlugin ? 'true' : 'false'}\r\n`
      );
    } else {
      content = `[General]\r\nEnablePlugin = ${patch.enablePlugin ? 'true' : 'false'}\r\n\r\n${content}`;
    }
  }
  if (patch.toggleKey) {
    if (/^\s*TogglePluginKey\s*=\s*None\s*$/im.test(content)) {
      content = content.replace(
        /^(\s*TogglePluginKey\s*=\s*)None/im,
        `$1${patch.toggleKey}`
      );
    } else if (!/^\s*TogglePluginKey\s*=/im.test(content) && /^\[General\]/im.test(content)) {
      content = content.replace(/^(\[General\]\s*\r?\n)/im, `$1TogglePluginKey = ${patch.toggleKey}\r\n`);
    }
  }
  fs.writeFileSync(cfgPath, content, 'utf8');
}

function hasOtherBepInExPlugins(unityRootDir: string, ourPluginName: string): boolean {
  const pluginsDir = path.join(unityRootDir, 'BepInEx', 'plugins');
  if (!fs.existsSync(pluginsDir)) return false;
  try {
    const items = fs.readdirSync(pluginsDir, { withFileTypes: true });
    for (const it of items) {
      const low = it.name.toLowerCase();
      if (low === ourPluginName.toLowerCase()) continue;
      if (low === 'demosaic') continue; // Reports / Textures folder
      return true;
    }
  } catch {
    // Ignore
  }
  return false;
}

function checkBundledAssetsReady(backend?: UnityBackend, arch?: UnityArch): boolean {
  const base = resolveBundledDemosaicDir();
  if (!base) return false;
  const patcherOk =
    fs.existsSync(path.join(base, 'patcher', 'DLboxUnityPatcher.exe')) &&
    fs.existsSync(path.join(base, 'patcher', 'AssetsTools.NET.dll'));
  if (!backend || !arch) return patcherOk;

  const bepZipName = `BepInEx-Unity.${backend === 'il2cpp' ? 'IL2CPP' : 'Mono'}-win-${arch}.zip`;
  const pluginName = backend === 'il2cpp' ? 'Demosaic.IL2CPP.dll' : 'demosaic-mono.dll';
  return (
    patcherOk &&
    fs.existsSync(path.join(base, 'bepinex', bepZipName)) &&
    fs.existsSync(path.join(base, 'plugins', pluginName))
  );
}

export function inspectUnityDemosaic(workId: string): UnityDemosaicStatus {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir || !det.backend || !det.arch) {
    return {
      isUnity: false,
      dynamicInstalled: false,
      dynamicEnabled: false,
      hasPreExistingBepInEx: false,
      staticPatched: false,
      staticPatchedCount: 0,
      staticPatchedShaders: [],
      bundledReady: checkBundledAssetsReady()
    };
  }

  const pluginName = det.backend === 'il2cpp' ? 'Demosaic.IL2CPP.dll' : 'demosaic-mono.dll';
  const pluginPath = path.join(det.unityRootDir, 'BepInEx', 'plugins', pluginName);
  const winhttpExists = fs.existsSync(path.join(det.unityRootDir, 'winhttp.dll'));
  const bepCoreExists = fs.existsSync(path.join(det.unityRootDir, 'BepInEx', 'core'));
  const manifest = readDynamicManifest(det.unityRootDir);

  const dynamicInstalled = fs.existsSync(pluginPath) && (winhttpExists || bepCoreExists);
  const doorstopEnabled = readDoorstopEnabled(det.unityRootDir);
  const cfgEnabled = readDemosaicCfgEnabled(det.unityRootDir);
  const dynamicEnabled =
    dynamicInstalled && doorstopEnabled !== false && cfgEnabled !== false;

  const hasPreExistingBepInEx =
    manifest ? !manifest.installedBepInEx : bepCoreExists && !dynamicInstalled;

  const staticManifest = readStaticBackupManifest(workId);
  const staticShaders = (staticManifest?.patchedShaders || [])
    .map((s) => s.shaderName || '')
    .filter(Boolean);
  const staticPatched = Boolean(
    staticManifest &&
      ((staticManifest.backedUpFiles && staticManifest.backedUpFiles.length > 0) ||
        staticShaders.length > 0)
  );

  return {
    isUnity: true,
    backend: det.backend,
    arch: det.arch,
    unityRootDir: det.unityRootDir,
    dynamicInstalled,
    dynamicEnabled,
    hasPreExistingBepInEx,
    dynamicPluginName: pluginName,
    staticPatched,
    staticPatchedCount: staticShaders.length,
    staticPatchedShaders: staticShaders,
    staticPatchedAt: staticManifest?.patchedAt,
    staticCrcCleared: staticManifest?.crcCleared,
    bundledReady: checkBundledAssetsReady(det.backend, det.arch)
  };
}

function extractZipWith7za(zipPath: string, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const bin = resolveSevenZipBin();
    const child = spawn(bin, ['x', '-y', `-o${destDir}`, zipPath], {
      windowsHide: true
    });
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `7za exited with code ${code}`));
    });
  });
}

function walkRelativeFiles(rootDir: string, curDir = rootDir, out: string[] = []): string[] {
  for (const ent of fs.readdirSync(curDir, { withFileTypes: true })) {
    const full = path.join(curDir, ent.name);
    if (ent.isDirectory()) {
      walkRelativeFiles(rootDir, full, out);
    } else if (ent.isFile()) {
      out.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

function pruneEmptyDirsUpward(startDir: string, stopAtDir: string): void {
  const normStop = path.resolve(stopAtDir).toLowerCase();
  let cur = path.resolve(startDir);
  while (cur.toLowerCase() !== normStop && cur.toLowerCase().startsWith(normStop)) {
    try {
      const items = fs.readdirSync(cur);
      if (items.length > 0) break;
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch {
      break;
    }
  }
}

export async function installDynamicDemosaic(
  workId: string
): Promise<{ ok: boolean; message: string; status: UnityDemosaicStatus }> {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir || !det.backend || !det.arch) {
    return {
      ok: false,
      message: '未检测到有效的已安装 Unity 游戏目录',
      status: inspectUnityDemosaic(workId)
    };
  }

  const baseDir = resolveBundledDemosaicDir();
  if (!baseDir) {
    return {
      ok: false,
      message: '未找到内置 Unity 去码资源目录',
      status: inspectUnityDemosaic(workId)
    };
  }

  const bepZipName = `BepInEx-Unity.${det.backend === 'il2cpp' ? 'IL2CPP' : 'Mono'}-win-${det.arch}.zip`;
  const bepZipPath = path.join(baseDir, 'bepinex', bepZipName);
  const pluginName = det.backend === 'il2cpp' ? 'Demosaic.IL2CPP.dll' : 'demosaic-mono.dll';
  const pluginSrcPath = path.join(baseDir, 'plugins', pluginName);

  if (!fs.existsSync(bepZipPath) || !fs.existsSync(pluginSrcPath)) {
    return {
      ok: false,
      message: `内置离线包缺失：${bepZipName} 或 ${pluginName}`,
      status: inspectUnityDemosaic(workId)
    };
  }

  const unityRootDir = det.unityRootDir;
  const prevManifest = readDynamicManifest(unityRootDir);
  const hadPreExistingBepInEx =
    fs.existsSync(path.join(unityRootDir, 'BepInEx', 'core')) && !prevManifest?.installedBepInEx;

  const addedFiles = new Set<string>(prevManifest?.addedFiles || []);
  let installedBepInEx = prevManifest?.installedBepInEx || false;

  if (!hadPreExistingBepInEx && !fs.existsSync(path.join(unityRootDir, 'BepInEx', 'core'))) {
    const tmpStage = fs.mkdtempSync(path.join(os.tmpdir(), 'dlbox-bepinex-'));
    try {
      await extractZipWith7za(bepZipPath, tmpStage);
      const stagedFiles = walkRelativeFiles(tmpStage);
      for (const rel of stagedFiles) {
        const src = path.join(tmpStage, rel);
        const dest = path.join(unityRootDir, rel);
        const existed = fs.existsSync(dest);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
        if (!existed) {
          addedFiles.add(rel);
        }
      }
      installedBepInEx = true;
    } catch (err) {
      return {
        ok: false,
        message: `部署 BepInEx 失败：${err instanceof Error ? err.message : String(err)}`,
        status: inspectUnityDemosaic(workId)
      };
    } finally {
      try {
        fs.rmSync(tmpStage, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  // Copy UnityDemosaic plugin DLL
  const pluginsDir = path.join(unityRootDir, 'BepInEx', 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  const pluginDest = path.join(pluginsDir, pluginName);
  const pluginRel = `BepInEx/plugins/${pluginName}`;
  fs.copyFileSync(pluginSrcPath, pluginDest);
  addedFiles.add(pluginRel);

  // Configure demosaic.cfg with F7 comparison hotkey & enabled
  const cfgRel = 'BepInEx/config/demosaic.cfg';
  const cfgExisted = fs.existsSync(path.join(unityRootDir, cfgRel));
  upsertDemosaicCfg(unityRootDir, { enablePlugin: true, toggleKey: 'F7' });
  if (!cfgExisted) addedFiles.add(cfgRel);

  // Keep BepInEx console window hidden by default (avoid distracting black console popup)
  if (ensureSilentBepInExConsoleCfg(unityRootDir)) {
    addedFiles.add('BepInEx/config/BepInEx.cfg');
  }

  if (installedBepInEx) {
    writeDoorstopEnabled(unityRootDir, true);
  }

  const nextManifest: DynamicDemosaicManifest = {
    installedAt: new Date().toISOString(),
    backend: det.backend,
    arch: det.arch,
    pluginFileName: pluginName,
    installedBepInEx,
    addedFiles: [...addedFiles]
  };
  fs.writeFileSync(
    path.join(unityRootDir, DYNAMIC_MANIFEST_FILE),
    JSON.stringify(nextManifest, null, 2),
    'utf8'
  );

  const label = `${det.backend === 'il2cpp' ? 'IL2CPP' : 'Mono'} (${det.arch})`;
  return {
    ok: true,
    message: `已部署动态去码（${label}），游戏内按 F7 可随时切换对比`,
    status: inspectUnityDemosaic(workId)
  };
}

export async function toggleDynamicDemosaic(
  workId: string,
  enabled: boolean
): Promise<{ ok: boolean; message: string; status: UnityDemosaicStatus }> {
  const status = inspectUnityDemosaic(workId);
  if (!status.isUnity || !status.unityRootDir || !status.dynamicInstalled || !status.dynamicPluginName) {
    return { ok: false, message: '尚未安装动态去码', status };
  }

  const root = status.unityRootDir;
  const manifest = readDynamicManifest(root);
  const canToggleDoorstop =
    Boolean(manifest?.installedBepInEx) && !hasOtherBepInExPlugins(root, status.dynamicPluginName);

  upsertDemosaicCfg(root, { enablePlugin: enabled });
  if (canToggleDoorstop) {
    writeDoorstopEnabled(root, enabled);
  }

  return {
    ok: true,
    message: enabled ? '已启用动态去码' : '已停用动态去码（下次启动生效）',
    status: inspectUnityDemosaic(workId)
  };
}

export async function uninstallDynamicDemosaic(
  workId: string
): Promise<{ ok: boolean; message: string; status: UnityDemosaicStatus }> {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir || !det.backend) {
    return {
      ok: false,
      message: '未找到对应的 Unity 游戏目录',
      status: inspectUnityDemosaic(workId)
    };
  }

  const root = det.unityRootDir;
  const manifest = readDynamicManifest(root);
  const pluginName = manifest?.pluginFileName || (det.backend === 'il2cpp' ? 'Demosaic.IL2CPP.dll' : 'demosaic-mono.dll');
  const otherPluginsExist = hasOtherBepInExPlugins(root, pluginName);

  // Always remove our plugin DLL first
  const pluginFull = path.join(root, 'BepInEx', 'plugins', pluginName);
  try {
    if (fs.existsSync(pluginFull)) fs.unlinkSync(pluginFull);
  } catch {
    // Ignore
  }

  // Remove DLbox-added files (skip BepInEx core files if user has other plugins or pre-existing BepInEx)
  if (manifest) {
    const canRemoveBepInEx = manifest.installedBepInEx && !otherPluginsExist;
    const dirsToPrune = new Set<string>();

    for (const rel of manifest.addedFiles) {
      const low = rel.toLowerCase();
      if (!canRemoveBepInEx && low !== `bepinex/plugins/${pluginName.toLowerCase()}` && low !== 'bepinex/config/demosaic.cfg') {
        continue;
      }
      const full = path.join(root, rel);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          fs.unlinkSync(full);
          dirsToPrune.add(path.dirname(full));
        }
      } catch {
        // Ignore locked file
      }
    }

    // Also remove BepInEx runtime-generated logs/cache if we are cleanly uninstalling BepInEx
    if (canRemoveBepInEx) {
      for (const genFile of ['BepInEx/LogOutput.log', 'BepInEx/config/BepInEx.cfg']) {
        const gf = path.join(root, genFile);
        try {
          if (fs.existsSync(gf)) fs.unlinkSync(gf);
        } catch {
          // Ignore
        }
      }
      try {
        for (const ent of fs.readdirSync(root)) {
          if (/^preloader_.*\.log$/i.test(ent)) {
            fs.unlinkSync(path.join(root, ent));
          }
        }
      } catch {
        // Ignore
      }
      for (const genDir of ['BepInEx/cache', 'BepInEx/interop', 'BepInEx/unity-libs', 'BepInEx/DumpedAssemblies']) {
        const gd = path.join(root, genDir);
        try {
          if (fs.existsSync(gd)) fs.rmSync(gd, { recursive: true, force: true });
        } catch {
          // Ignore
        }
      }
      dirsToPrune.add(path.join(root, 'BepInEx', 'plugins'));
      dirsToPrune.add(path.join(root, 'BepInEx', 'config'));
      dirsToPrune.add(path.join(root, 'BepInEx'));
      dirsToPrune.add(path.join(root, 'dotnet'));
    }

    for (const d of dirsToPrune) {
      pruneEmptyDirsUpward(d, root);
    }

    try {
      fs.unlinkSync(path.join(root, DYNAMIC_MANIFEST_FILE));
    } catch {
      // Ignore
    }
  }

  return {
    ok: true,
    message: otherPluginsExist
      ? '已卸载去码插件（已保留游戏原有的其他 BepInEx Mod）'
      : '已卸载动态去码并还原目录',
    status: inspectUnityDemosaic(workId)
  };
}

export async function openDemosaicTexturesDir(
  workId: string
): Promise<{ ok: boolean; message: string }> {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir) {
    return { ok: false, message: '未找到对应的 Unity 游戏目录' };
  }
  const texDir = path.join(det.unityRootDir, 'BepInEx', 'plugins', 'Demosaic', 'Textures');
  fs.mkdirSync(texDir, { recursive: true });
  const err = await shell.openPath(texDir);
  if (err) return { ok: false, message: `打开目录失败：${err}` };
  return { ok: true, message: '已打开外部替换贴图目录' };
}

function runPatcherExe<T>(args: string[], timeoutMs = 180_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const baseDir = resolveBundledDemosaicDir();
    const exePath = baseDir ? path.join(baseDir, 'patcher', 'DLboxUnityPatcher.exe') : '';
    if (!exePath || !fs.existsSync(exePath)) {
      reject(new Error('未找到内置静态去码工具 DLboxUnityPatcher.exe'));
      return;
    }

    execFile(
      exePath,
      args,
      {
        cwd: path.dirname(exePath),
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
        timeout: timeoutMs
      },
      (err, stdout, stderr) => {
        const text = (stdout || '').trim();
        if (text) {
          const lastLine = text.split(/\r?\n/).filter(Boolean).pop() || text;
          try {
            const parsed = JSON.parse(lastLine) as T;
            resolve(parsed);
            return;
          } catch {
            // Fall through to error handling
          }
        }
        reject(new Error((stderr || err?.message || '静态去码工具执行失败').trim()));
      }
    );
  });
}

export async function scanStaticDemosaic(workId: string): Promise<UnityStaticScanResult> {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir) {
    return {
      ok: false,
      message: '未检测到有效的已安装 Unity 游戏目录',
      scannedFiles: 0,
      totalShaders: 0,
      suggestedCount: 0,
      hasAddressablesCatalog: false,
      shaders: []
    };
  }

  try {
    const res = await runPatcherExe<UnityStaticScanResult>(['scan', det.unityRootDir]);
    return {
      ok: Boolean(res.ok),
      message: res.message,
      unityVersion: res.unityVersion,
      scannedFiles: res.scannedFiles || 0,
      totalShaders: res.totalShaders || 0,
      suggestedCount: res.suggestedCount || 0,
      hasAddressablesCatalog: Boolean(res.hasAddressablesCatalog),
      shaders: Array.isArray(res.shaders) ? res.shaders : []
    };
  } catch (err) {
    return {
      ok: false,
      message: `扫描失败：${err instanceof Error ? err.message : String(err)}`,
      scannedFiles: 0,
      totalShaders: 0,
      suggestedCount: 0,
      hasAddressablesCatalog: false,
      shaders: []
    };
  }
}

export async function applyStaticDemosaic(
  workId: string,
  targets: Pick<
    UnityStaticShaderItem,
    'relPath' | 'isBundle' | 'bundleEntryName' | 'pathId' | 'shaderName'
  >[]
): Promise<{
  ok: boolean;
  message: string;
  patchedShaders?: number;
  patchedFiles?: number;
  crcCleared?: boolean;
  status: UnityDemosaicStatus;
}> {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir) {
    return {
      ok: false,
      message: '未检测到有效的已安装 Unity 游戏目录',
      status: inspectUnityDemosaic(workId)
    };
  }
  if (!Array.isArray(targets) || targets.length === 0) {
    return {
      ok: false,
      message: '请至少选择 1 个 Shader',
      status: inspectUnityDemosaic(workId)
    };
  }

  const backupDir = getStaticBackupDir(workId);
  const tmpTargetsFile = path.join(os.tmpdir(), `dlbox-static-targets-${Date.now()}.json`);
  try {
    fs.writeFileSync(tmpTargetsFile, JSON.stringify(targets), 'utf8');
    const res = await runPatcherExe<{
      ok: boolean;
      message?: string;
      patchedShaders?: number;
      patchedFiles?: number;
      crcCleared?: boolean;
    }>(['patch', det.unityRootDir, backupDir, tmpTargetsFile], 300_000);

    return {
      ok: Boolean(res.ok),
      message: res.message || (res.ok ? '静态去码修补完成' : '静态去码修补失败'),
      patchedShaders: res.patchedShaders,
      patchedFiles: res.patchedFiles,
      crcCleared: res.crcCleared,
      status: inspectUnityDemosaic(workId)
    };
  } catch (err) {
    return {
      ok: false,
      message: `修补失败：${err instanceof Error ? err.message : String(err)}`,
      status: inspectUnityDemosaic(workId)
    };
  } finally {
    try {
      if (fs.existsSync(tmpTargetsFile)) fs.unlinkSync(tmpTargetsFile);
    } catch {
      // Ignore
    }
  }
}

export async function restoreStaticDemosaic(workId: string): Promise<{
  ok: boolean;
  message: string;
  restoredFiles?: number;
  status: UnityDemosaicStatus;
}> {
  const det = detectUnityGameForWork(workId);
  if (!det.isUnity || !det.unityRootDir) {
    return {
      ok: false,
      message: '未找到对应的 Unity 游戏目录',
      status: inspectUnityDemosaic(workId)
    };
  }

  const backupDir = getStaticBackupDir(workId);
  try {
    const res = await runPatcherExe<{
      ok: boolean;
      message?: string;
      restoredFiles?: number;
    }>(['restore', det.unityRootDir, backupDir], 180_000);
    return {
      ok: Boolean(res.ok),
      message: res.message || (res.ok ? '已还原原始文件' : '还原失败'),
      restoredFiles: res.restoredFiles,
      status: inspectUnityDemosaic(workId)
    };
  } catch (err) {
    return {
      ok: false,
      message: `还原失败：${err instanceof Error ? err.message : String(err)}`,
      status: inspectUnityDemosaic(workId)
    };
  }
}
