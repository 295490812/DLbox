import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { app, net, session, shell } from 'electron';
import type { SoftDenchiStatus, WorkActivationInfo, WorkRecord } from '../shared/types';
import { getWork, mergeWorkDetailMeta } from './db';
import { hasPlayDrmSignature } from './downloader';

const OFFICIAL_SOFTDENCHI_X64_MSI_URL = 'https://acf.paltio.co.jp/sdrt/sdrt5080_x64.msi';
const OFFICIAL_SOFTDENCHI_X86_MSI_URL = 'https://acf.paltio.co.jp/sdrt/sdrt5080_win32.msi';
const BUNDLED_MSI_NAME = 'sdrt5080_x64.msi';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function resolveBundledSoftDenchiMsi(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'softdenchi', BUNDLED_MSI_NAME),
    path.join(app.getAppPath(), 'resources', 'softdenchi', BUNDLED_MSI_NAME),
    path.join(process.cwd(), 'resources', 'softdenchi', BUNDLED_MSI_NAME)
  ];
  for (const p of candidates) {
    if (p && !p.includes('.asar') && fs.existsSync(p)) {
      return p;
    }
  }
  return '';
}

function findSoftDenchiMeterExe(): string {
  const dirs = [
    'C:\\Program Files (x86)\\Paltiosoft',
    'C:\\Program Files\\Paltiosoft',
    'C:\\Program Files (x86)\\SoftDenchi',
    'C:\\Program Files\\SoftDenchi'
  ];
  const exeNames = ['sdmeter.exe', 'SoftDenchiMeter.exe', 'sdm.exe', 'SDMeter.exe'];
  for (const base of dirs) {
    if (!fs.existsSync(base)) continue;
    // Check direct & 1-level subdirectories
    const scanDirs = [base];
    try {
      for (const e of fs.readdirSync(base, { withFileTypes: true })) {
        if (e.isDirectory()) scanDirs.push(path.join(base, e.name));
      }
    } catch {
      // ignore
    }
    for (const d of scanDirs) {
      for (const name of exeNames) {
        const candidate = path.join(d, name);
        if (fs.existsSync(candidate)) return candidate;
      }
      try {
        const anyMeter = fs
          .readdirSync(d)
          .find((f) => /\.exe$/i.test(f) && /(?:meter|denchi|sdm)/i.test(f));
        if (anyMeter) return path.join(d, anyMeter);
      } catch {
        // ignore
      }
    }
  }

  // Also check Start Menu shortcut
  const startMenuPaths = [
    path.join(
      process.env.ProgramData || 'C:\\ProgramData',
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs'
    ),
    path.join(
      process.env.APPDATA || '',
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs'
    )
  ];
  for (const sm of startMenuPaths) {
    if (!sm || !fs.existsSync(sm)) continue;
    try {
      for (const entry of fs.readdirSync(sm, { withFileTypes: true })) {
        if (entry.isDirectory() && /ソフト電池|softdenchi|paltio/i.test(entry.name)) {
          const sub = path.join(sm, entry.name);
          const lnk = fs
            .readdirSync(sub)
            .find((f) => /\.lnk$/i.test(f) && /メーター|meter|ソフト電池/i.test(f));
          if (lnk) return path.join(sub, lnk);
        }
      }
    } catch {
      // ignore
    }
  }
  return '';
}

function querySoftDenchiFromRegistry(): Promise<{ installed: boolean; version?: string; installDir?: string }> {
  if (process.platform !== 'win32') return Promise.resolve({ installed: false });
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ];

  const queryOne = (regPath: string) =>
    new Promise<string>((resolve) => {
      execFile(
        'reg.exe',
        ['query', regPath, '/s', '/f', 'SoftDenchi'],
        { windowsHide: true, timeout: 2500 },
        (_err, stdout) => resolve(stdout || '')
      );
    });
  const queryJp = (regPath: string) =>
    new Promise<string>((resolve) => {
      execFile(
        'reg.exe',
        ['query', regPath, '/s', '/f', 'ソフト電池'],
        { windowsHide: true, timeout: 2500 },
        (_err, stdout) => resolve(stdout || '')
      );
    });

  return Promise.all([...keys.map(queryOne), ...keys.map(queryJp)])
    .then(async (outputs) => {
      const hitKey = outputs
        .join('\n')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => /^HKEY_/i.test(l));
      if (!hitKey) return { installed: false };
      const detail = await new Promise<string>((resolve) => {
        execFile(
          'reg.exe',
          ['query', hitKey],
          { windowsHide: true, timeout: 2000 },
          (_err, stdout) => resolve(stdout || '')
        );
      });
      const verM = detail.match(/DisplayVersion\s+REG_SZ\s+(.+)/i);
      const dirM = detail.match(/InstallLocation\s+REG_SZ\s+(.+)/i);
      return {
        installed: true,
        version: verM?.[1]?.trim() || undefined,
        installDir: dirM?.[1]?.trim() || undefined
      };
    })
    .catch(() => ({ installed: false }));
}

export async function getSoftDenchiStatus(): Promise<SoftDenchiStatus> {
  const bundledAvailable = Boolean(resolveBundledSoftDenchiMsi());
  const meterPath = findSoftDenchiMeterExe();

  const knownPaths = [
    'C:\\Program Files (x86)\\Paltiosoft',
    'C:\\Program Files\\Paltiosoft',
    'C:\\ProgramData\\Paltiosoft',
    'C:\\Program Files (x86)\\SoftDenchi',
    'C:\\Windows\\SysWOW64\\sdrun.dll',
    'C:\\Windows\\System32\\sdrun.dll'
  ];
  const existingPath = knownPaths.find((p) => fs.existsSync(p));
  const reg = await querySoftDenchiFromRegistry();

  const installed = Boolean(reg.installed || existingPath || meterPath);
  return {
    installed,
    bundledAvailable,
    version: reg.version,
    meterPath: meterPath || undefined,
    installDir: reg.installDir || existingPath || undefined
  };
}

function isValidMsiFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size < 65536) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(4);
      fs.readSync(fd, head, 0, 4, 0);
      // OLE2 Compound Document magic (MSI): D0 CF 11 E0
      return head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export async function installSoftDenchiRuntime(): Promise<{
  ok: boolean;
  message: string;
  status: SoftDenchiStatus;
}> {
  if (process.platform !== 'win32') {
    const status = await getSoftDenchiStatus();
    return { ok: false, message: 'ソフト電池运行库仅支持 Windows 系统', status };
  }

  let msiPath = resolveBundledSoftDenchiMsi();
  if (!msiPath || !isValidMsiFile(msiPath)) {
    // Fallback: download official MSI from Paltiosoft
    const cacheDir = path.join(app.getPath('userData'), 'DLsiteClientData', 'softdenchi');
    fs.mkdirSync(cacheDir, { recursive: true });
    const isX64 = process.arch === 'x64' || Boolean(process.env.PROCESSOR_ARCHITEW6432);
    const url = isX64 ? OFFICIAL_SOFTDENCHI_X64_MSI_URL : OFFICIAL_SOFTDENCHI_X86_MSI_URL;
    const targetPath = path.join(cacheDir, path.basename(url));
    if (!isValidMsiFile(targetPath)) {
      try {
        const res = await net.fetch(url, { headers: { 'User-Agent': BROWSER_UA } });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(targetPath, buf);
        if (!isValidMsiFile(targetPath)) {
          fs.unlinkSync(targetPath);
          throw new Error('下载的文件不是有效的 MSI 安装包');
        }
      } catch (err) {
        const status = await getSoftDenchiStatus();
        return {
          ok: false,
          message: `下载ソフト電池运行库失败：${err instanceof Error ? err.message : String(err)}`,
          status
        };
      }
    }
    msiPath = targetPath;
  }

  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const child = spawn('msiexec.exe', ['/i', msiPath, '/qb', '/norestart'], {
        windowsHide: false,
        stdio: 'ignore'
      });
      child.once('error', reject);
      child.once('close', (code) => resolve(code));
    });

    const status = await getSoftDenchiStatus();
    if (exitCode === 0 || exitCode === 3010 || status.installed) {
      return {
        ok: true,
        message: status.version
          ? `ソフト電池运行库 (${status.version}) 安装完成`
          : 'ソフト電池运行库安装完成',
        status
      };
    }
    if (exitCode === 1602) {
      return { ok: false, message: '已取消ソフト電池运行库安装', status };
    }
    return {
      ok: false,
      message: `ソフト電池运行库安装未完成（退出码 ${exitCode ?? '未知'}）`,
      status
    };
  } catch (err) {
    const status = await getSoftDenchiStatus();
    return {
      ok: false,
      message: `拉起ソフト電池安装程序失败：${err instanceof Error ? err.message : String(err)}`,
      status
    };
  }
}

export async function openSoftDenchiMeter(): Promise<{ ok: boolean; message: string }> {
  const meter = findSoftDenchiMeterExe();
  if (!meter) {
    return { ok: false, message: '未检测到本地ソフト電池メーター，请先安装ソフト電池运行库' };
  }
  const err = await shell.openPath(meter);
  if (err) {
    return { ok: false, message: `打开ソフト電池メーター失败：${err}` };
  }
  return { ok: true, message: '已打开ソフト電池メーター' };
}

/**
 * Detects whether an installed work uses DLsite PlayDRM, SoftDenchi, or no detected DRM.
 * PlayDRM and SoftDenchi are mutually exclusive — a PlayDRM title must NEVER trigger SoftDenchi prompts.
 */
export function detectWorkDrmKind(work: WorkRecord): 'playdrm' | 'softdenchi' | 'none' {
  // 1) Check actual executable signatures first (authoritative for PlayDRM)
  if (work.exePath && hasPlayDrmSignature(work.exePath)) {
    return 'playdrm';
  }
  if (work.installDir && fs.existsSync(work.installDir)) {
    const checkPlayDrmDir = (dir: string, depth: number): boolean => {
      if (depth > 2) return false;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return false;
      }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isFile() && /^startup\.exe$/i.test(e.name) && hasPlayDrmSignature(full)) {
          return true;
        }
      }
      for (const e of entries) {
        if (e.isDirectory() && checkPlayDrmDir(path.join(dir, e.name), depth + 1)) {
          return true;
        }
      }
      return false;
    };
    if (checkPlayDrmDir(work.installDir, 0)) {
      return 'playdrm';
    }
  }

  if (work.detailMeta?.drmKind === 'playdrm') return 'playdrm';

  // 2) Check SoftDenchi markers
  if (work.detailMeta?.drmKind === 'softdenchi') return 'softdenchi';
  if (work.detailMeta?.requiresSoftDenchi) return 'softdenchi';
  if (work.detailMeta?.serialKeyLabel && /ソフト電池|softdenchi|充電/i.test(work.detailMeta.serialKeyLabel)) {
    return 'softdenchi';
  }
  if (!work.installDir || !fs.existsSync(work.installDir)) {
    return 'none';
  }

  let foundSoftDenchi = false;
  const walk = (dir: string, depth: number) => {
    if (foundSoftDenchi || depth > 3) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (foundSoftDenchi) return;
      const lower = e.name.toLowerCase();
      if (
        /\.(?:sde|sd\d|sbd)$/i.test(lower) ||
        /softdenchi|paltio|sdenchi|sdrun|ソフト電池/i.test(e.name)
      ) {
        foundSoftDenchi = true;
        return;
      }
      if (e.isDirectory()) {
        walk(path.join(dir, e.name), depth + 1);
      }
    }
  };
  walk(work.installDir, 0);
  if (foundSoftDenchi) return 'softdenchi';

  // Quick marker scan on main exe (first 512KB + last 256KB)
  if (work.exePath && fs.existsSync(work.exePath)) {
    try {
      const stat = fs.statSync(work.exePath);
      const fd = fs.openSync(work.exePath, 'r');
      try {
        const headLen = Math.min(stat.size, 512 * 1024);
        const headBuf = Buffer.alloc(headLen);
        fs.readSync(fd, headBuf, 0, headLen, 0);
        if (/softdenchi|paltiosoft|sdrun\.dll|sdenchi/i.test(headBuf.toString('latin1'))) {
          return 'softdenchi';
        }
        if (stat.size > headLen) {
          const tailLen = Math.min(stat.size - headLen, 256 * 1024);
          const tailBuf = Buffer.alloc(tailLen);
          fs.readSync(fd, tailBuf, 0, tailLen, stat.size - tailLen);
          if (/softdenchi|paltiosoft|sdrun\.dll|sdenchi/i.test(tailBuf.toString('latin1'))) {
            return 'softdenchi';
          }
        }
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      // ignore
    }
  }
  return 'none';
}

/**
 * Checks whether an installed work likely requires SoftDenchi (ソフト電池) DRM runtime.
 */
export function detectWorkRequiresSoftDenchi(work: WorkRecord): boolean {
  return detectWorkDrmKind(work) === 'softdenchi';
}

function isPlausibleActivationKey(candidate: string, workId: string): boolean {
  const clean = candidate.trim();
  if (clean.length < 10 || clean.length > 48) return false;
  if (clean.toUpperCase() === workId.toUpperCase()) return false;
  if (/^[RVB]J\d{6,9}$/i.test(clean)) return false;
  if (
    /^(?:https?|www|text|utf-8|application|javascript|charset|content|display|margin|padding|border|product|download|license|serial|playdrm)/i.test(
      clean
    )
  ) {
    return false;
  }
  if (/^\d{4}[-/]\d{2}[-/]\d{2}/.test(clean)) return false;
  // Reject pure 32/40/64 hex hashes (MD5/SHA) or pure digits shorter than 16 unless hyphenated
  if (/^[a-f0-9]{32,}$/i.test(clean)) return false;
  if (!/\d/.test(clean)) return false;
  const alnumLen = clean.replace(/[^A-Za-z0-9]/g, '').length;
  if (alnumLen < 12) return false;
  // Reject plain English words with trailing numbers (e.g. "container123456")
  if (!clean.includes('-') && /^[a-z]{5,}\d+$/i.test(clean)) return false;
  return true;
}

function extractKeyFromHtmlSnippet(
  snippet: string,
  workId: string
): { serialKey: string; label: string; isSoftDenchi: boolean; isPlayDrm: boolean } | null {
  const normalized = snippet
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');

  const isPlayDrm = /PlayDRM|ライセンス\s*(?:キー|番号|コード)|密[匙钥]|许可(?:证)?密[匙钥]|License\s*Key/i.test(
    normalized
  );
  const isSoftDenchi =
    !isPlayDrm && /ソフト電池|softdenchi|充電\s*(?:No|番号|キー|コード)/i.test(normalized);

  // 1) Look for explicit label -> input value or nearby text token
  const labelPatterns: Array<{ re: RegExp; label: string; sd?: boolean; pd?: boolean }> = [
    {
      re: /(?:ソフト電池\s*)?充電\s*(?:No\.?|番号|キー|コード)[\s:：]*?(?:<[^>]*>\s*){0,8}(?:value=["']([A-Za-z0-9\-]{12,44})["']|([A-Za-z0-9]{4,6}(?:-[A-Za-z0-9]{4,6}){2,5}|[A-Za-z0-9]{16,32}))/i,
      label: 'ソフト電池充電No.',
      sd: true
    },
    {
      re: /(?:PlayDRM\s*)?(?:ライセンス\s*(?:キー|番号|コード|No\.?)|许可(?:证)?密[匙钥]|授權密[匙鑰]|密[匙钥]|License\s*(?:Key|Code|No\.?))[\s:：]*?(?:<[^>]*>\s*){0,8}(?:value=["']([A-Za-z0-9\-]{12,44})["']|([A-Za-z0-9]{4,6}(?:-[A-Za-z0-9]{4,6}){2,5}|[A-Za-z0-9]{16,28}))/i,
      label: 'PlayDRM 密匙',
      pd: true
    },
    {
      re: /(?:シリアル\s*(?:キー|番号|コード|No\.?)|認証\s*(?:キー|番号|コード)|アクティベーション\s*(?:キー|コード)|プロダクト\s*(?:キー|ID)|激活码|授权码|授權碼|序列号|序號|Serial\s*(?:Key|No\.?|Code)|Activation\s*Key)[\s:：]*?(?:<[^>]*>\s*){0,8}(?:value=["']([A-Za-z0-9\-]{12,44})["']|([A-Za-z0-9]{4,6}(?:-[A-Za-z0-9]{4,6}){2,5}|[A-Za-z0-9]{16,36}))/i,
      label: isPlayDrm ? 'PlayDRM 密匙' : '激活码'
    }
  ];

  for (const pat of labelPatterns) {
    const m = normalized.match(pat.re);
    const rawKey = (m?.[1] || m?.[2] || '').trim();
    if (rawKey && isPlausibleActivationKey(rawKey, workId)) {
      const pd = Boolean(pat.pd || isPlayDrm);
      const sd = !pd && Boolean(pat.sd || isSoftDenchi);
      return {
        serialKey: rawKey,
        label: pat.label,
        isSoftDenchi: sd,
        isPlayDrm: pd
      };
    }
  }

  // 2) Input boxes explicitly named/classed for serial or license keys
  const inputRe =
    /<input\b[^>]*(?:(?:name|id|class)=["'][^"']*(?:serial|license|playdrm|denchi|charge|key)[^"']*["'][^>]*value=["']([A-Za-z0-9\-]{12,44})["']|value=["']([A-Za-z0-9\-]{12,44})["'][^>]*(?:name|id|class)=["'][^"']*(?:serial|license|playdrm|denchi|charge|key)[^"']*["'])/gi;
  let im: RegExpExecArray | null;
  while ((im = inputRe.exec(normalized)) !== null) {
    const rawKey = (im[1] || im[2] || '').trim();
    if (rawKey && isPlausibleActivationKey(rawKey, workId)) {
      return {
        serialKey: rawKey,
        label: isSoftDenchi ? 'ソフト電池充電No.' : isPlayDrm ? 'PlayDRM 密匙' : '激活码',
        isSoftDenchi,
        isPlayDrm
      };
    }
  }

  // 3) Text-only fallback after stripping HTML tags when explicit serial/license/charge keyword is present
  const plain = normalized
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ');
  const kwMatch = plain.match(
    /(?:PlayDRM|ライセンス\s*(?:キー|番号|コード)|密[匙钥]|许可(?:证)?密[匙钥]|ソフト電池|充電\s*(?:No\.?|番号)|シリアル(?:キー|番号|コード)?|認証キー|激活码|授权码|序列号|License\s*Key|Serial\s*Key)[^A-Za-z0-9]{0,28}([A-Za-z0-9]{4,6}(?:-[A-Za-z0-9]{4,6}){2,5}|[A-Za-z0-9]{16,28})/i
  );
  if (kwMatch?.[1] && isPlausibleActivationKey(kwMatch[1], workId)) {
    return {
      serialKey: kwMatch[1].trim(),
      label: isSoftDenchi ? 'ソフト電池充電No.' : isPlayDrm ? 'PlayDRM 密匙' : '激活码',
      isSoftDenchi,
      isPlayDrm
    };
  }

  return null;
}

async function fetchTextSafe(url: string, timeoutMs = 6000): Promise<{ text: string; finalUrl: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await session.defaultSession.fetch(url, {
      credentials: 'include',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'ja,zh-CN;q=0.9,en;q=0.8'
      }
    });
    if (!res.ok) {
      controller.abort();
      return { text: '', finalUrl: res.url || url };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const disp = (res.headers.get('content-disposition') || '').toLowerCase();
    if (
      disp.includes('attachment') ||
      (!ct.includes('text/html') && !ct.includes('json') && !ct.includes('text/plain'))
    ) {
      // Immediately abort binary archive downloads so we never pull gigabytes
      controller.abort();
      return { text: '', finalUrl: res.url || url };
    }
    return { text: await res.text(), finalUrl: res.url || url };
  } catch {
    return { text: '', finalUrl: url };
  } finally {
    clearTimeout(timer);
  }
}

function collectCandidateSubLinks(html: string, baseUrl: string, workId: string, out: Set<string>): void {
  const subRe =
    /href=["']([^"']*(?:serial|denchi|charge|license|playdrm|download\/(?:split|key|drm|confirm)|mypage\/userbuy\/[^"']*(?:key|serial|drm))[^"']*)["']/gi;
  let sm: RegExpExecArray | null;
  while ((sm = subRe.exec(html)) !== null) {
    try {
      const raw = sm[1].replace(/&amp;/g, '&');
      const abs = new URL(raw, baseUrl).toString();
      if (!/dlsite\.com/i.test(abs)) continue;
      if (/\.(?:zip|rar|7z|exe|mp3|wav|jpg|png|css|js)(?:\?|$)/i.test(abs)) continue;
      // Prefer links referencing this workId or explicit key/serial/drm pages
      if (abs.toUpperCase().includes(workId) || /(?:serial|license|playdrm|denchi|download\/key|download\/drm)/i.test(abs)) {
        out.add(abs);
      }
    } catch {
      // ignore
    }
  }
}

export async function fetchWorkActivationKey(
  workId: string,
  forceRefresh = false,
  onWorkUpdated?: (work: WorkRecord) => void
): Promise<WorkActivationInfo> {
  const id = workId.toUpperCase();
  const work = getWork(id);
  const sdStatus = await getSoftDenchiStatus();
  if (!work) {
    return {
      ok: false,
      serialKey: '',
      activationDone: false,
      requiresSoftDenchi: false,
      softDenchiInstalled: sdStatus.installed,
      source: 'none',
      message: '未找到该作品'
    };
  }

  const localDrmKind = detectWorkDrmKind(work);
  const localRequiresSd = localDrmKind === 'softdenchi';
  if (!forceRefresh && work.detailMeta?.serialKey) {
    return {
      ok: true,
      serialKey: work.detailMeta.serialKey,
      serialKeyLabel: work.detailMeta.serialKeyLabel || (localDrmKind === 'playdrm' ? 'PlayDRM 密匙' : '激活码'),
      activationDone: Boolean(work.detailMeta.activationDone),
      requiresSoftDenchi: localRequiresSd,
      softDenchiInstalled: sdStatus.installed,
      source: 'cache'
    };
  }

  if (!/^[RVB]J\d{6,9}$/i.test(id)) {
    return {
      ok: false,
      serialKey: '',
      activationDone: Boolean(work.detailMeta?.activationDone),
      requiresSoftDenchi: localRequiresSd,
      softDenchiInstalled: sdStatus.installed,
      source: 'none',
      message: '仅支持从 DLsite 官方作品拉取激活码'
    };
  }

  const sites = id.startsWith('VJ')
    ? ['pro', 'soft', 'maniax']
    : id.startsWith('BJ')
      ? ['books', 'maniax']
      : ['maniax', 'home', 'pro'];

  let found: { serialKey: string; label: string; isSoftDenchi: boolean; isPlayDrm: boolean } | null = null;
  let detectedPlayDrmFromWeb = localDrmKind === 'playdrm';
  let detectedSdFromWeb = localRequiresSd;
  const visited = new Set<string>();
  const followUpLinks = new Set<string>();

  const inspectHtml = (
    html: string,
    pageUrl: string,
    focusOnWorkId = false
  ): { serialKey: string; label: string; isSoftDenchi: boolean; isPlayDrm: boolean } | null => {
    if (!html) return null;
    let region = html;
    if (focusOnWorkId) {
      const idx = html.toUpperCase().indexOf(id);
      if (idx < 0) return null;
      region = html.slice(Math.max(0, idx - 800), Math.min(html.length, idx + 5200));
    }
    if (/PlayDRM|ライセンスキー|许可(?:证)?密[匙钥]|密[匙钥]/i.test(region)) {
      detectedPlayDrmFromWeb = true;
    } else if (/ソフト電池|softdenchi/i.test(region)) {
      detectedSdFromWeb = true;
    }
    const hit = extractKeyFromHtmlSnippet(region, id);
    if (!hit) {
      collectCandidateSubLinks(region, pageUrl, id, followUpLinks);
    }
    return hit;
  };

  // 1) Fire high-probability sources in parallel so activation key resolves in ~1s instead of serial 5-10s
  const purchasedYm =
    work.purchasedAt && /^\d{4}-\d{2}/.test(work.purchasedAt) ? work.purchasedAt.slice(0, 7) : '';
  const primarySite = sites[0];
  const secondarySite = sites[1] || sites[0];

  const wave1Tasks: Array<{ url: string; focusOnWorkId: boolean; collectOnly?: boolean }> = [];
  if (work.downloadUrl && /dlsite\.com/i.test(work.downloadUrl)) {
    wave1Tasks.push({ url: work.downloadUrl, focusOnWorkId: false });
  }
  wave1Tasks.push({
    url: `https://www.dlsite.com/${primarySite}/download/split/=/product_id/${id}.html`,
    focusOnWorkId: false
  });
  if (purchasedYm) {
    wave1Tasks.push({
      url: `https://www.dlsite.com/${primarySite}/mypage/userbuy/=/type/all/start/${purchasedYm}/sort/1/order/1/page/1`,
      focusOnWorkId: true
    });
  }
  wave1Tasks.push({
    url: `https://www.dlsite.com/${primarySite}/mypage/userbuy/=/type/all/start/all/keyword/${id}`,
    focusOnWorkId: true
  });
  wave1Tasks.push({
    url: `https://www.dlsite.com/${primarySite}/work/=/product_id/${id}.html`,
    focusOnWorkId: false,
    collectOnly: true
  });

  const runBatch = async (
    tasks: Array<{ url: string; focusOnWorkId: boolean; collectOnly?: boolean }>,
    timeoutMs: number
  ): Promise<{ serialKey: string; label: string; isSoftDenchi: boolean; isPlayDrm: boolean } | null> => {
    const dedup = tasks.filter((t) => {
      if (visited.has(t.url)) return false;
      visited.add(t.url);
      return true;
    });
    if (dedup.length === 0) return null;
    const results = await Promise.all(
      dedup.map(async (t) => ({ task: t, res: await fetchTextSafe(t.url, timeoutMs) }))
    );
    let batchHit: { serialKey: string; label: string; isSoftDenchi: boolean; isPlayDrm: boolean } | null =
      null;
    for (const { task, res } of results) {
      if (!res.text) continue;
      if (task.collectOnly) {
        collectCandidateSubLinks(res.text, res.finalUrl, id, followUpLinks);
      } else if (!batchHit) {
        batchHit = inspectHtml(res.text, res.finalUrl, task.focusOnWorkId);
      }
    }
    return batchHit;
  };

  found = await runBatch(wave1Tasks, 5000);

  // 2) Follow any discovered serial/license/PlayDRM sub-page links in parallel
  if (!found && followUpLinks.size > 0) {
    found = await runBatch(
      Array.from(followUpLinks)
        .slice(0, 5)
        .map((url) => ({ url, focusOnWorkId: false })),
      5000
    );
  }

  // 3) Secondary fallback across alternate floor / full list if still not found
  if (!found) {
    const wave3Tasks: Array<{ url: string; focusOnWorkId: boolean }> = [
      {
        url: `https://www.dlsite.com/${primarySite}/mypage/userbuy/=/type/all/start/all/sort/1/order/1/page/1`,
        focusOnWorkId: true
      }
    ];
    if (secondarySite !== primarySite) {
      wave3Tasks.push({
        url: `https://www.dlsite.com/${secondarySite}/download/split/=/product_id/${id}.html`,
        focusOnWorkId: false
      });
      wave3Tasks.push({
        url: `https://www.dlsite.com/${secondarySite}/mypage/userbuy/=/type/all/start/all/keyword/${id}`,
        focusOnWorkId: true
      });
      if (purchasedYm) {
        wave3Tasks.push({
          url: `https://www.dlsite.com/${secondarySite}/mypage/userbuy/=/type/all/start/${purchasedYm}/sort/1/order/1/page/1`,
          focusOnWorkId: true
        });
      }
    }
    found = await runBatch(wave3Tasks, 5000);
  }

  // 4) Follow any newly discovered sub-links from fallback wave
  if (!found && followUpLinks.size > 0) {
    found = await runBatch(
      Array.from(followUpLinks)
        .slice(0, 5)
        .map((url) => ({ url, focusOnWorkId: false })),
      4500
    );
  }

  const finalDrmKind: 'playdrm' | 'softdenchi' | 'none' =
    localDrmKind === 'playdrm' || detectedPlayDrmFromWeb || found?.isPlayDrm
      ? 'playdrm'
      : localRequiresSd || detectedSdFromWeb || found?.isSoftDenchi
        ? 'softdenchi'
        : 'none';
  const finalRequiresSd = finalDrmKind === 'softdenchi';

  const checkedAt = new Date().toISOString();
  if (found) {
    const saved = mergeWorkDetailMeta(id, {
      serialKey: found.serialKey,
      serialKeyLabel: found.label,
      serialKeyCheckedAt: checkedAt,
      drmKind: finalDrmKind,
      requiresSoftDenchi: finalRequiresSd
    });
    if (saved) onWorkUpdated?.(saved);
    return {
      ok: true,
      serialKey: found.serialKey,
      serialKeyLabel: found.label,
      activationDone: Boolean(saved?.detailMeta?.activationDone),
      requiresSoftDenchi: finalRequiresSd,
      softDenchiInstalled: sdStatus.installed,
      source: 'dlsite',
      message: `已获取${found.label}`
    };
  }

  const saved = mergeWorkDetailMeta(id, {
    serialKeyCheckedAt: checkedAt,
    drmKind: finalDrmKind,
    requiresSoftDenchi: finalRequiresSd
  });
  if (saved) onWorkUpdated?.(saved);
  return {
    ok: false,
    serialKey: work.detailMeta?.serialKey || '',
    serialKeyLabel: work.detailMeta?.serialKeyLabel,
    activationDone: Boolean(work.detailMeta?.activationDone),
    requiresSoftDenchi: finalRequiresSd,
    softDenchiInstalled: sdStatus.installed,
    source: work.detailMeta?.serialKey ? 'cache' : 'none',
    message:
      finalDrmKind === 'playdrm'
        ? '未自动识别到 PlayDRM 16位密匙，可点击「打开官网已购页」查看后手动填入'
        : '未在 DLsite 页面自动识别到激活码，可点击「打开官网已购页」查看后手动填入'
  };
}

export async function saveWorkActivationKey(
  workId: string,
  input: { serialKey?: string; activationDone?: boolean },
  onWorkUpdated?: (work: WorkRecord) => void
): Promise<WorkActivationInfo> {
  const id = workId.toUpperCase();
  const sdStatus = await getSoftDenchiStatus();
  const existing = getWork(id);
  if (!existing) {
    return {
      ok: false,
      serialKey: '',
      activationDone: false,
      requiresSoftDenchi: false,
      softDenchiInstalled: sdStatus.installed,
      source: 'none',
      message: '未找到该作品'
    };
  }

  const cleanedKey =
    input.serialKey !== undefined ? input.serialKey.trim() : existing.detailMeta?.serialKey || '';
  const patch: Parameters<typeof mergeWorkDetailMeta>[1] = {};
  if (input.serialKey !== undefined) {
    patch.serialKey = cleanedKey;
    patch.serialKeyLabel =
      cleanedKey && /^[A-Za-z0-9]{4,5}(?:-[A-Za-z0-9]{4,5}){3,4}$/.test(cleanedKey)
        ? existing.detailMeta?.serialKeyLabel || '激活码'
        : existing.detailMeta?.serialKeyLabel || '激活码';
  }
  if (typeof input.activationDone === 'boolean') {
    patch.activationDone = input.activationDone;
  }

  const saved = mergeWorkDetailMeta(id, patch);
  if (saved) onWorkUpdated?.(saved);

  return {
    ok: true,
    serialKey: saved?.detailMeta?.serialKey || '',
    serialKeyLabel: saved?.detailMeta?.serialKeyLabel || '激活码',
    activationDone: Boolean(saved?.detailMeta?.activationDone),
    requiresSoftDenchi: detectWorkRequiresSoftDenchi(saved || existing),
    softDenchiInstalled: sdStatus.installed,
    source: cleanedKey ? 'manual' : 'none',
    message: input.serialKey !== undefined ? (cleanedKey ? '已保存激活码' : '已清除激活码') : '已更新激活状态'
  };
}
