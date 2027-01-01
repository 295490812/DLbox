import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, net, shell } from 'electron';
import type {
  AppInstallMode,
  AppUpdateCheckResult,
  AppUpdateDownloadRequest,
  AppUpdateProgressEvent
} from '../shared/types';
import { extractArchive } from './downloader';

const GITHUB_REPO_URL = 'https://github.com/295490812/DLbox';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/295490812/DLbox/releases/latest';
const GITHUB_RELEASES_LIST_API = 'https://api.github.com/repos/295490812/DLbox/releases?per_page=1';
const GITHUB_RELEASE_BY_TAG_API = 'https://api.github.com/repos/295490812/DLbox/releases/tags/';

const MIN_VALID_PACKAGE_BYTES = 5 * 1024 * 1024; // 5 MB minimum sanity check
const DOWNLOAD_STALL_TIMEOUT_MS = 35_000;

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GithubReleaseJson {
  tag_name?: string;
  html_url?: string;
  name?: string;
  body?: string;
  published_at?: string;
  assets?: GithubReleaseAsset[];
}

let activeAbortController: AbortController | null = null;
let isUpdateInFlight = false;

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export function detectAppInstallMode(): AppInstallMode {
  if (!app.isPackaged) return 'dev';
  try {
    const exeDir = path.dirname(app.getPath('exe'));
    if (fs.existsSync(path.join(exeDir, 'installer-prefs.ini'))) {
      return 'nsis';
    }
    const entries = fs.readdirSync(exeDir);
    if (entries.some((name) => /^uninstall.*\.exe$/i.test(name))) {
      return 'nsis';
    }
    return 'portable';
  } catch {
    return 'nsis';
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function htmlToPlainReleaseNotes(rawHtml: string): string {
  const decoded = decodeHtmlEntities(rawHtml);
  return decoded
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 2000);
}

function cleanMarkdownNotes(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 2000);
}

function pickReleaseAsset(
  assets: GithubReleaseAsset[] | undefined,
  installMode: AppInstallMode,
  rawTag: string,
  latestVersion: string
): { downloadUrl: string; assetName: string; assetSize?: number } {
  const list = Array.isArray(assets) ? assets : [];
  if (installMode === 'portable') {
    const portableZip =
      list.find((a) => a.name && /portable.*\.zip$/i.test(a.name) && a.browser_download_url) ||
      list.find((a) => a.name && /\.zip$/i.test(a.name) && a.browser_download_url);
    if (portableZip?.browser_download_url && portableZip.name) {
      return {
        downloadUrl: portableZip.browser_download_url,
        assetName: portableZip.name,
        assetSize: typeof portableZip.size === 'number' ? portableZip.size : undefined
      };
    }
    const fallbackName = `DLbox-Portable-${latestVersion}.zip`;
    return {
      downloadUrl: `${GITHUB_REPO_URL}/releases/download/${encodeURIComponent(rawTag)}/${fallbackName}`,
      assetName: fallbackName
    };
  }

  const setupExe =
    list.find((a) => a.name && /setup.*\.exe$/i.test(a.name) && a.browser_download_url) ||
    list.find((a) => a.name && /\.exe$/i.test(a.name) && a.browser_download_url);
  if (setupExe?.browser_download_url && setupExe.name) {
    return {
      downloadUrl: setupExe.browser_download_url,
      assetName: setupExe.name,
      assetSize: typeof setupExe.size === 'number' ? setupExe.size : undefined
    };
  }
  const fallbackName = `DLbox-Setup-${latestVersion}.exe`;
  return {
    downloadUrl: `${GITHUB_REPO_URL}/releases/download/${encodeURIComponent(rawTag)}/${fallbackName}`,
    assetName: fallbackName
  };
}

async function fetchReleaseDetailByTag(
  rawTag: string,
  currentVersion: string
): Promise<GithubReleaseJson | null> {
  try {
    const res = await net.fetch(`${GITHUB_RELEASE_BY_TAG_API}${encodeURIComponent(rawTag)}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `DLbox/${currentVersion}`
      },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    return (await res.json()) as GithubReleaseJson;
  } catch {
    return null;
  }
}

export async function checkForAppUpdate(): Promise<AppUpdateCheckResult> {
  const currentVersion = app.getVersion();
  const installMode = detectAppInstallMode();
  const fallbackUrl = `${GITHUB_REPO_URL}/releases`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `DLbox/${currentVersion}`
  };

  try {
    // Prefer public Atom feed first — immune to GitHub REST API 60/hr IP rate limits (HTTP 403)
    const atomRes = await net
      .fetch(`${GITHUB_REPO_URL}/releases.atom`, {
        headers: {
          Accept: 'application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
          'User-Agent': `DLbox/${currentVersion}`
        },
        signal: AbortSignal.timeout(12000)
      })
      .catch(() => null);

    if (atomRes && atomRes.ok) {
      const xml = await atomRes.text();
      const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/i);
      if (entryMatch) {
        const entry = entryMatch[1];
        const linkMatch = entry.match(/<link[^>]+href="([^"]+)"/i);
        const tagFromLink = linkMatch?.[1]?.match(/\/releases\/tag\/([^/?#]+)/i)?.[1];
        const idTag = entry.match(/<id>[^<]*\/([^/<]+)<\/id>/i)?.[1];
        const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const updatedMatch = entry.match(/<updated>([^<]+)<\/updated>/i);
        const contentMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/i);
        const rawTag = decodeURIComponent(tagFromLink || idTag || '').trim();
        if (rawTag) {
          const latestVersion = rawTag.replace(/^v/i, '');
          const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
          let releaseNotes = contentMatch?.[1] ? htmlToPlainReleaseNotes(contentMatch[1]) : undefined;
          let assets: GithubReleaseAsset[] | undefined;
          let releaseName = (titleMatch?.[1] || rawTag).trim();
          let publishedAt = updatedMatch?.[1]?.trim();

          // Only call REST API when a newer version is actually found (saves rate limit)
          if (hasUpdate) {
            const detail = await fetchReleaseDetailByTag(rawTag, currentVersion);
            if (detail) {
              if (detail.body) releaseNotes = cleanMarkdownNotes(detail.body);
              if (detail.name) releaseName = detail.name;
              if (detail.published_at) publishedAt = detail.published_at;
              if (Array.isArray(detail.assets)) assets = detail.assets;
            }
          }

          const picked = hasUpdate
            ? pickReleaseAsset(assets, installMode, rawTag, latestVersion)
            : undefined;

          return {
            ok: true,
            currentVersion,
            latestVersion,
            tagName: rawTag,
            hasUpdate,
            releaseUrl: linkMatch?.[1] || fallbackUrl,
            releaseName,
            releaseNotes,
            publishedAt,
            installMode,
            downloadUrl: picked?.downloadUrl,
            assetName: picked?.assetName,
            assetSize: picked?.assetSize
          };
        }
      } else if (/<feed[\s>]/i.test(xml)) {
        return {
          ok: true,
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
          releaseUrl: fallbackUrl,
          installMode
        };
      }
    }

    // Fallback to GitHub REST API
    let res = await net.fetch(GITHUB_RELEASES_API, {
      headers,
      signal: AbortSignal.timeout(12000)
    });
    let release: GithubReleaseJson | null = null;

    if (res.ok) {
      release = (await res.json()) as GithubReleaseJson;
    } else if (res.status === 404) {
      res = await net.fetch(GITHUB_RELEASES_LIST_API, {
        headers,
        signal: AbortSignal.timeout(12000)
      });
      if (res.ok) {
        const list = (await res.json()) as GithubReleaseJson[];
        release = list?.[0] ?? null;
      }
    }

    if (!res.ok) {
      return {
        ok: false,
        currentVersion,
        hasUpdate: false,
        releaseUrl: fallbackUrl,
        installMode,
        error: `HTTP ${res.status}`
      };
    }

    if (!release?.tag_name) {
      return {
        ok: true,
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: fallbackUrl,
        installMode
      };
    }

    const rawTag = release.tag_name.trim();
    const latestVersion = rawTag.replace(/^v/i, '');
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
    const picked = hasUpdate
      ? pickReleaseAsset(release.assets, installMode, rawTag, latestVersion)
      : undefined;

    return {
      ok: true,
      currentVersion,
      latestVersion,
      tagName: rawTag,
      hasUpdate,
      releaseUrl: release.html_url || fallbackUrl,
      releaseName: release.name || rawTag,
      releaseNotes: release.body ? cleanMarkdownNotes(release.body) : undefined,
      publishedAt: release.published_at,
      installMode,
      downloadUrl: picked?.downloadUrl,
      assetName: picked?.assetName,
      assetSize: picked?.assetSize
    };
  } catch (err) {
    return {
      ok: false,
      currentVersion,
      hasUpdate: false,
      releaseUrl: fallbackUrl,
      installMode,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

function isAllowedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function verifyPackageHeader(filePath: string, isZip: boolean): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size < MIN_VALID_PACKAGE_BYTES) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(2);
      const bytesRead = fs.readSync(fd, buf, 0, 2, 0);
      if (bytesRead < 2) return false;
      if (isZip) {
        return buf[0] === 0x50 && buf[1] === 0x4b; // 'PK'
      }
      return buf[0] === 0x4d && buf[1] === 0x5a; // 'MZ'
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function cleanupOldUpdateFiles(updateDir: string, keepFileName: string): void {
  try {
    const entries = fs.readdirSync(updateDir);
    for (const name of entries) {
      if (name === keepFileName) continue;
      const fullPath = path.join(updateDir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          fs.rmSync(fullPath, { recursive: true, force: true });
        } else {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // Ignore locked temp files
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

function findExeRootDir(rootDir: string, exeName: string, depth = 0): string | null {
  if (depth > 3) return null;
  if (fs.existsSync(path.join(rootDir, exeName))) {
    return rootDir;
  }
  try {
    const entries = fs.readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const found = findExeRootDir(path.join(rootDir, entry.name), exeName, depth + 1);
        if (found) return found;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

function psSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function launchDetachedExecutable(
  exePath: string,
  args: string[]
): Promise<void> {
  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const child = spawn(exePath, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      child.once('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
      setTimeout(() => {
        if (!settled) {
          settled = true;
          child.unref();
          resolve();
        }
      }, 300);
    });
  } catch {
    // Fallback via PowerShell Start-Process (uses ShellExecuteEx, handles UAC elevation cleanly)
    const argListExpr =
      args.length > 0 ? `-ArgumentList @(${args.map(psSingleQuote).join(',')})` : '';
    const cmd = `Start-Process -FilePath ${psSingleQuote(exePath)} ${argListExpr}`;
    const ps = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', cmd],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );
    ps.unref();
  }
}

export function cancelAppUpdateDownload(): { ok: boolean } {
  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // Ignore
    }
  }
  return { ok: true };
}

export async function downloadAndInstallAppUpdate(
  req: AppUpdateDownloadRequest,
  onProgress: (ev: AppUpdateProgressEvent) => void,
  onBeforeQuitAndInstall: () => void
): Promise<{ ok: boolean; message?: string; error?: string }> {
  if (isUpdateInFlight) {
    return { ok: false, error: '已有更新任务正在进行中' };
  }
  if (!req.downloadUrl || !isAllowedDownloadUrl(req.downloadUrl)) {
    return { ok: false, error: '无效的更新包下载地址' };
  }

  const installMode = req.installMode || detectAppInstallMode();
  const safeVersion = (req.latestVersion || 'latest').replace(/[^a-zA-Z0-9._-]/g, '');
  const isZip =
    /\.zip($|\?)/i.test(req.assetName || '') || /\.zip($|\?)/i.test(req.downloadUrl);
  const fileName =
    (req.assetName && req.assetName.replace(/[\\/:*?"<>|]/g, '_')) ||
    (isZip ? `DLbox-Portable-${safeVersion}.zip` : `DLbox-Setup-${safeVersion}.exe`);

  const updateDir = path.join(os.tmpdir(), 'DLbox-Update');
  fs.mkdirSync(updateDir, { recursive: true });
  cleanupOldUpdateFiles(updateDir, '');

  const finalPath = path.join(updateDir, fileName);
  const partPath = `${finalPath}.part`;

  isUpdateInFlight = true;
  const controller = new AbortController();
  activeAbortController = controller;

  let stallTimer: NodeJS.Timeout | null = null;
  let stalled = false;
  let writeStream: fs.WriteStream | null = null;

  const clearStallTimer = () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };

  const resetStallTimer = () => {
    clearStallTimer();
    stallTimer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, DOWNLOAD_STALL_TIMEOUT_MS);
  };

  const dlWeight = isZip && installMode === 'portable' ? 85 : 98;

  try {
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
    } catch {
      // Ignore
    }

    onProgress({
      stage: 'downloading',
      percent: 0,
      receivedBytes: 0,
      totalBytes: req.assetSize || 0,
      speedBps: 0,
      message: '正在更新'
    });

    resetStallTimer();
    const res = await net.fetch(req.downloadUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': `DLbox/${app.getVersion()}`,
        Accept: 'application/octet-stream, */*'
      }
    });

    if (!res.ok || !res.body) {
      throw new Error(`下载失败 (HTTP ${res.status})`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error('下载链接返回异常网页，请稍后重试');
    }

    const headerLen = Number(res.headers.get('content-length') || '0');
    const totalBytes = headerLen > 0 ? headerLen : req.assetSize || 0;

    writeStream = fs.createWriteStream(partPath);
    const reader = res.body.getReader();

    let receivedBytes = 0;
    let lastReportTime = Date.now();
    let lastReportBytes = 0;

    while (true) {
      resetStallTimer();
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      receivedBytes += value.byteLength;
      const canContinue = writeStream.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      if (!canContinue) {
        await new Promise<void>((resolve, reject) => {
          const onDrain = () => {
            cleanup();
            resolve();
          };
          const onError = (err: Error) => {
            cleanup();
            reject(err);
          };
          const cleanup = () => {
            writeStream?.off('drain', onDrain);
            writeStream?.off('error', onError);
          };
          writeStream!.once('drain', onDrain);
          writeStream!.once('error', onError);
        });
      }

      const now = Date.now();
      if (now - lastReportTime >= 150) {
        const dtSec = Math.max(0.05, (now - lastReportTime) / 1000);
        const speedBps = Math.round((receivedBytes - lastReportBytes) / dtSec);
        const percent =
          totalBytes > 0 ? Math.min(dlWeight, Math.round((receivedBytes / totalBytes) * dlWeight)) : 0;
        onProgress({
          stage: 'downloading',
          percent,
          receivedBytes,
          totalBytes,
          speedBps,
          message: '正在更新'
        });
        lastReportTime = now;
        lastReportBytes = receivedBytes;
      }
    }

    clearStallTimer();

    await new Promise<void>((resolve, reject) => {
      writeStream!.once('error', reject);
      writeStream!.end(() => resolve());
    });
    writeStream = null;

    onProgress({
      stage: 'verifying',
      percent: dlWeight,
      receivedBytes,
      totalBytes: totalBytes || receivedBytes,
      message: '正在更新'
    });

    if (totalBytes > 0 && receivedBytes !== totalBytes) {
      throw new Error(`下载不完整（${receivedBytes} / ${totalBytes} 字节）`);
    }
    if (!verifyPackageHeader(partPath, isZip)) {
      throw new Error('更新包校验失败');
    }

    if (fs.existsSync(finalPath)) {
      fs.unlinkSync(finalPath);
    }
    fs.renameSync(partPath, finalPath);

    // Install according to package type
    if (isZip && installMode === 'portable') {
      const extractDir = path.join(updateDir, `extract-${safeVersion}`);
      fs.rmSync(extractDir, { recursive: true, force: true });
      fs.mkdirSync(extractDir, { recursive: true });

      onProgress({
        stage: 'extracting',
        percent: 85,
        message: '正在更新'
      });

      await extractArchive(finalPath, extractDir, (pct) => {
        const mapped = Math.min(98, 85 + Math.round((Math.max(0, Math.min(100, pct)) / 100) * 13));
        onProgress({
          stage: 'extracting',
          percent: mapped,
          message: '正在更新'
        });
      });

      const currentExePath = app.getPath('exe');
      const exeName = path.basename(currentExePath);
      const targetDir = path.dirname(currentExePath);
      const sourceDir = findExeRootDir(extractDir, exeName) || findExeRootDir(extractDir, 'DLbox.exe');
      if (!sourceDir) {
        throw new Error('解压包中未找到 DLbox.exe');
      }

      const scriptPath = path.join(updateDir, 'apply-portable-update.ps1');
      const psScript = [
        '$ErrorActionPreference = "SilentlyContinue"',
        `$oldPid = ${process.pid}`,
        `$src = ${psSingleQuote(sourceDir)}`,
        `$dst = ${psSingleQuote(targetDir)}`,
        `$exe = ${psSingleQuote(currentExePath)}`,
        `$tmpExtract = ${psSingleQuote(extractDir)}`,
        `$tmpZip = ${psSingleQuote(finalPath)}`,
        'for ($i = 0; $i -lt 40; $i++) {',
        '  if (-not (Get-Process -Id $oldPid -ErrorAction SilentlyContinue)) { break }',
        '  Start-Sleep -Milliseconds 500',
        '}',
        'Start-Sleep -Milliseconds 600',
        '& robocopy $src $dst /E /IS /IT /R:8 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null',
        'if (Test-Path $exe) {',
        '  Start-Process -FilePath $exe -ArgumentList "--updated" -WorkingDirectory $dst',
        '}',
        'Start-Sleep -Seconds 2',
        'Remove-Item -LiteralPath $tmpExtract -Recurse -Force -ErrorAction SilentlyContinue',
        'Remove-Item -LiteralPath $tmpZip -Force -ErrorAction SilentlyContinue'
      ].join('\r\n');

      fs.writeFileSync(scriptPath, `\uFEFF${psScript}`, 'utf8');

      onProgress({
        stage: 'installing',
        percent: 100,
        message: '正在更新'
      });

      const updaterProc = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
        {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        }
      );
      updaterProc.unref();

      setTimeout(() => {
        onBeforeQuitAndInstall();
      }, 300);

      return { ok: true, message: '正在更新并重启' };
    }

    if (isZip) {
      shell.showItemInFolder(finalPath);
      onProgress({
        stage: 'installing',
        percent: 100,
        message: '正在更新'
      });
      return { ok: true, message: '更新包已下载完成' };
    }

    // NSIS Setup installer (.exe): always run silent upgrade + auto-relaunch with zero prompts
    onProgress({
      stage: 'installing',
      percent: 100,
      message: '正在更新'
    });

    await launchDetachedExecutable(finalPath, ['/S', '--updated', '--force-run']);

    setTimeout(() => {
      onBeforeQuitAndInstall();
    }, 300);

    return { ok: true, message: '正在安装更新并重启' };
  } catch (err) {
    clearStallTimer();
    if (writeStream) {
      try {
        writeStream.destroy();
      } catch {
        // Ignore
      }
      writeStream = null;
    }
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {
      // Ignore
    }

    if (controller.signal.aborted && !stalled) {
      onProgress({
        stage: 'cancelled',
        percent: 0,
        message: '已取消更新下载'
      });
      return { ok: false, error: '已取消更新下载' };
    }

    const errMsg = stalled
      ? '下载超时（网络长时间无响应），请检查网络或代理后重试'
      : err instanceof Error
        ? err.message
        : String(err);

    onProgress({
      stage: 'error',
      percent: 0,
      message: `更新失败：${errMsg}`,
      error: errMsg
    });
    return { ok: false, error: errMsg };
  } finally {
    clearStallTimer();
    activeAbortController = null;
    isUpdateInFlight = false;
  }
}
