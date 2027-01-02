import { BrowserWindow, net, session } from 'electron';
import type {
  LibraryCollection,
  LibrarySyncProgressEvent,
  LoginResult,
  LoginStatus,
  PlaySyncedPlaylist,
  PlaySyncedPlaylistTrack,
  StoreWorkTag,
  SyncPlayListsResult,
  UpdateCheckResult,
  WorkDetailMeta,
  WorkRecord,
  WorkType
} from '../shared/types';
import {
  deleteWorkRow,
  getLibraryCollections,
  getPlayPlaylists,
  getWork,
  listWorks,
  mergeWorkDetailMeta,
  persistDb,
  saveLibraryCollections,
  savePlayPlaylists,
  upsertWork
} from './db';
import { fetchBatchInfoAjax, fetchLightProductDetailMeta } from './store';

const WORK_ID_REGEX = /\b([RVB]J\d{6,8})\b/i;

export function extractWorkId(input: string): string | null {
  const m = input.toUpperCase().match(WORK_ID_REGEX);
  return m ? m[1] : null;
}

export function mapDlsiteTypeToWorkType(code: string): WorkType {
  const upper = (code || '').toUpperCase();
  if (['ACN', 'ADV', 'DNV', 'PZL', 'QIZ', 'RPG', 'SLN', 'STG', 'TBL', 'TYP', 'ETC'].includes(upper)) {
    return 'game';
  }
  if (['SOU', 'MUS'].includes(upper)) {
    return 'voice';
  }
  if (['MOV'].includes(upper)) {
    return 'video';
  }
  if (['MNG', 'SCM', 'NRE', 'ICG', 'WBT', 'KSV'].includes(upper)) {
    return 'comic';
  }
  return 'other';
}

export async function getLoginStatus(): Promise<LoginStatus> {
  const cookies = await session.defaultSession.cookies.get({ domain: 'dlsite.com' });
  if (cookies.length === 0) {
    return {
      loggedIn: false,
      cookieCount: 0,
      message: '未登录，请先登录你的 DLsite 账号'
    };
  }

  // Primary authoritative check: DLsite member status JSON (check both maniax & home floors)
  const statusEndpoints = [
    { url: 'https://www.dlsite.com/maniax/load/member/status', referer: 'https://www.dlsite.com/maniax/' },
    { url: 'https://www.dlsite.com/home/load/member/status', referer: 'https://www.dlsite.com/home/' }
  ];
  for (const ep of statusEndpoints) {
    try {
      const msRes = await session.defaultSession.fetch(ep.url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: ep.referer
        }
      });
      if (msRes.ok) {
        const data = (await msRes.json()) as { login_id?: string | null; customer_id?: string | null };
        if (data && (data.login_id || data.customer_id)) {
          return {
            loggedIn: true,
            cookieCount: cookies.length,
            message: '已登录 DLsite 账号'
          };
        }
      }
    } catch {
      // Try next floor or fall through to mypage check
    }
  }

  // Secondary authoritative check: request mypage via defaultSession (so real session cookies are sent)
  // Guests get redirected to login.dlsite.com or /regist/user
  try {
    const res = await session.defaultSession.fetch('https://www.dlsite.com/home/mypage', {
      method: 'GET',
      credentials: 'include',
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
      }
    });
    const finalUrl = res.url || '';
    const isLoginRedirect =
      /login\.dlsite\.com|\/regist\/user/i.test(finalUrl) ||
      res.status === 401 ||
      res.status === 403;

    if (res.ok && !isLoginRedirect && /dlsite\.com/i.test(finalUrl)) {
      return {
        loggedIn: true,
        cookieCount: cookies.length,
        message: '已登录 DLsite 账号'
      };
    }

    return {
      loggedIn: false,
      cookieCount: cookies.length,
      message: '未登录，请先登录你的 DLsite 账号'
    };
  } catch {
    // Fallback to strict auth cookie check when offline
    const hasStrictAuthCookie = cookies.some((c) =>
      ['__DLsite_SID', 'DLsite_SID', 'login_checked', 'remember_me'].includes(c.name)
    );
    return {
      loggedIn: hasStrictAuthCookie,
      cookieCount: cookies.length,
      message: hasStrictAuthCookie ? '检测到本地登录会话（离线状态）' : '网络未连通，请检查代理或登录'
    };
  }
}

export async function logoutDlsite(): Promise<{ ok: boolean }> {
  playSessionCached = null;
  playSessionInFlight = null;
  for (const domainFilter of ['dlsite.com', 'vivion.jp']) {
    const cookies = await session.defaultSession.cookies.get({ domain: domainFilter });
    for (const c of cookies) {
      const domain = c.domain?.startsWith('.') ? c.domain.slice(1) : c.domain || 'www.dlsite.com';
      const url = `https://${domain}${c.path || '/'}`;
      await session.defaultSession.cookies.remove(url, c.name).catch(() => {});
    }
  }
  return { ok: true };
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

function extractCsrfToken(html: string): string {
  const m =
    html.match(/name=["']_token["'][^>]*value=["']([^"']+)["']/i) ||
    html.match(/value=["']([^"']+)["'][^>]*name=["']_token["']/i) ||
    html.match(/name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/content=["']([^"']+)["'][^>]*name=["']csrf-token["']/i);
  return m?.[1] || '';
}

function extractLoginError(html: string): string {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<template[\s\S]*?<\/template>/gi, '');
  const m =
    stripped.match(
      /<[^>]*class="[^"]*(?:alert-danger|error_box|invalid-feedback|error-message|login-error)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|li|span)>/i
    ) ||
    stripped.match(/<[^>]*role="alert"[^>]*>([\s\S]*?)<\/(?:div|p|li|span)>/i) ||
    stripped.match(/class="[^"]*(?:error|alert)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|li|span)>/i);
  if (!m?.[1]) return '';
  const cleaned = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.length < 180 ? cleaned : '';
}

async function clearLoginDomainCookies(keepCfClearance = true): Promise<void> {
  try {
    for (const domainFilter of ['login.dlsite.com', 'vivion.jp']) {
      const cookies = await session.defaultSession.cookies.get({ domain: domainFilter });
      for (const c of cookies) {
        if (keepCfClearance && c.name === 'cf_clearance') continue;
        const domain = c.domain?.startsWith('.') ? c.domain.slice(1) : c.domain || domainFilter;
        await session.defaultSession.cookies.remove(`https://${domain}${c.path || '/'}`, c.name).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

async function fetchLoginTokenViaHiddenWindow(timeoutMs = 12000): Promise<string> {
  return new Promise<string>((resolve) => {
    let settled = false;
    let pollTimer: NodeJS.Timeout | null = null;
    let hardTimer: NodeJS.Timeout | null = null;

    const win = new BrowserWindow({
      width: 480,
      height: 640,
      show: false,
      skipTaskbar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });

    const finish = (token: string) => {
      if (settled) return;
      settled = true;
      if (pollTimer) clearInterval(pollTimer);
      if (hardTimer) clearTimeout(hardTimer);
      if (!win.isDestroyed()) win.destroy();
      resolve(token);
    };

    const inspectDom = async () => {
      if (settled || win.isDestroyed()) return;
      try {
        const token = (await win.webContents.executeJavaScript(`
          (() => {
            const input = document.querySelector('input[name="_token"]');
            if (input && input.value) return String(input.value);
            const meta = document.querySelector('meta[name="csrf-token"]');
            if (meta && meta.content) return String(meta.content);
            return '';
          })()
        `)) as string;
        if (token) finish(token);
      } catch {
        // page still navigating
      }
    };

    win.webContents.on('did-finish-load', () => {
      void inspectDom();
    });
    win.on('closed', () => finish(''));

    pollTimer = setInterval(() => {
      void inspectDom();
    }, 500);

    hardTimer = setTimeout(() => finish(''), timeoutMs);

    void win.loadURL('https://login.dlsite.com/login', { userAgent: BROWSER_UA }).catch(() => finish(''));
  });
}

export async function loginWithPassword(loginId: string, password: string): Promise<LoginResult> {
  const id = loginId.trim();
  if (!id || !password) {
    return { ok: false, message: '请输入登录 ID 和密码' };
  }

  try {
    // Clear stale login.dlsite.com / vivion.jp session cookies so GET /login never redirects to an already-logged-in 200 page without _token
    await clearLoginDomainCookies(true);

    for (let attempt = 0; attempt < 2; attempt++) {
      // 1. GET login page (with automatic retry for cold session / intermittent Cloudflare 403)
      let token = '';
      let lastStatus = 0;
      let lastUrl = '';
      let lastTitle = '';
      for (let t = 0; t < 3; t++) {
        const getRes = await session.defaultSession.fetch('https://login.dlsite.com/login', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          redirect: 'follow',
          headers: {
            'User-Agent': BROWSER_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
            'Cache-Control': 'no-cache',
            Pragma: 'no-cache'
          }
        });
        lastStatus = getRes.status;
        lastUrl = getRes.url || '';
        const loginHtml = await getRes.text();
        lastTitle = (loginHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
        token = extractCsrfToken(loginHtml);
        if (token) break;
        await clearLoginDomainCookies(false);
        await new Promise((r) => setTimeout(r, 400 + t * 200));
      }

      // 1b. If fetch was blocked by Cloudflare (e.g. 403), pass JS challenge silently in a hidden window
      if (!token) {
        token = await fetchLoginTokenViaHiddenWindow(12000);
      }

      if (!token) {
        const diag = [
          lastStatus ? `HTTP ${lastStatus}` : '',
          lastUrl && lastUrl !== 'https://login.dlsite.com/login' ? lastUrl : '',
          lastTitle ? lastTitle.slice(0, 40) : ''
        ]
          .filter(Boolean)
          .join(' | ');
        const statusHint = diag ? `（${diag}）` : '';
        return {
          ok: false,
          message: `无法获取登录令牌${statusHint}，请稍后重试或切换代理节点`
        };
      }

      const formBody = new URLSearchParams({
        _token: token,
        login_id: id,
        password
      });

      // 2. POST credentials directly via Electron defaultSession
      const postRes = await session.defaultSession.fetch('https://login.dlsite.com/login', {
        method: 'POST',
        credentials: 'include',
        redirect: 'follow',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          Origin: 'https://login.dlsite.com',
          Referer: 'https://login.dlsite.com/login'
        },
        body: formBody.toString()
      });

      const finalUrl = postRes.url || '';
      const postHtml = await postRes.text();

      if (postRes.status === 419 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      // 3. Complete SSO cookie sync on www.dlsite.com by following redirects
      try {
        await session.defaultSession.fetch('https://www.dlsite.com/maniax/mypage', {
          method: 'GET',
          credentials: 'include',
          redirect: 'follow',
          headers: {
            'User-Agent': BROWSER_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
          }
        });
      } catch {
        // Proceed to authoritative status check
      }

      const status = await getLoginStatus();
      if (status.loggedIn) {
        return { ok: true, message: '登录成功' };
      }

      // 4. Only trigger verification window if DLsite actually navigated to 2FA/verify URL
      if (
        finalUrl.includes('verify') ||
        finalUrl.includes('challenge') ||
        finalUrl.includes('two-factor') ||
        /認証コード|確認コード|二段階/i.test(postHtml)
      ) {
        return {
          ok: false,
          needsVerification: true,
          verificationUrl: finalUrl || 'https://login.dlsite.com/login',
          message: 'DLsite 需要完成安全验证，正在打开验证窗口...'
        };
      }

      const cleanedErr = extractLoginError(postHtml);
      if (attempt === 0 && (!cleanedErr || postRes.status >= 400)) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }

      return {
        ok: false,
        message: cleanedErr || '登录失败：请检查登录 ID 或密码是否正确'
      };
    }

    return {
      ok: false,
      message: '登录失败：请检查登录 ID 或密码是否正确'
    };
  } catch (err) {
    return {
      ok: false,
      message: `网络请求失败（请检查网络连接或系统代理状态）：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

interface DlsiteProductApiItem {
  workno?: string;
  work_name?: string;
  maker_name?: string;
  work_type?: string;
  image_main?: { url?: string };
  genres?: { name?: string }[];
  update_date?: string;
  regist_date?: string;
  site_id?: string;
  contents_file_size?: number | string;
}

function formatWorkFileSize(raw: number | string | undefined): string {
  const bytes = typeof raw === 'number' ? raw : Number(raw || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export async function fetchWorkMetadata(rawId: string): Promise<Partial<WorkRecord> & { workId: string }> {
  const workId = extractWorkId(rawId);
  if (!workId) {
    throw new Error(`无效的作品编号：${rawId}（示例：RJ01234567）`);
  }

  const endpoints = [
    `https://www.dlsite.com/maniax/api/=/product.json?workno=${workId}`,
    `https://www.dlsite.com/home/api/=/product.json?workno=${workId}`,
    `https://www.dlsite.com/pro/api/=/product.json?workno=${workId}`,
    `https://www.dlsite.com/books/api/=/product.json?workno=${workId}`
  ];

  let item: DlsiteProductApiItem | null = null;
  let matchedBase = 'maniax';

  for (const url of endpoints) {
    try {
      const res = await net.fetch(url, {
        headers: {
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
        }
      });
      if (!res.ok) continue;
      const json = (await res.json()) as DlsiteProductApiItem[];
      if (Array.isArray(json) && json.length > 0 && json[0]?.work_name) {
        item = json[0];
        if (url.includes('/home/')) matchedBase = 'home';
        else if (url.includes('/pro/')) matchedBase = 'pro';
        else if (url.includes('/books/')) matchedBase = 'books';
        break;
      }
    } catch {
      // Try next endpoint
    }
  }

  if (!item) {
    return {
      workId,
      title: workId,
      productUrl: `https://www.dlsite.com/maniax/work/=/product_id/${workId}.html`
    };
  }

  let coverUrl = item.image_main?.url || '';
  if (coverUrl.startsWith('//')) {
    coverUrl = `https:${coverUrl}`;
  }

  const tags = Array.isArray(item.genres)
    ? item.genres.map((g) => g.name).filter((n): n is string => Boolean(n))
    : [];

  const remoteUpdatedAt = item.update_date || item.regist_date || '';
  const typeCode = item.work_type || '';
  const fileSize = formatWorkFileSize(item.contents_file_size);

  return {
    workId,
    title: item.work_name || workId,
    circleName: item.maker_name || '',
    dlsiteTypeCode: typeCode,
    workType: mapDlsiteTypeToWorkType(typeCode),
    coverUrl,
    productUrl: `https://www.dlsite.com/${matchedBase}/work/=/product_id/${workId}.html`,
    tags,
    remoteVersion: remoteUpdatedAt,
    remoteUpdatedAt,
    ...(fileSize ? { fileSize } : {})
  };
}

export interface PlayWorkMeta {
  title?: string;
  circleName?: string;
  makerId?: string;
  coverUrl?: string;
  workTypeCode?: string;
  siteId?: string;
  remoteUpdatedAt?: string;
  releaseDate?: string;
  ageRating?: 'r18' | 'r15' | 'all';
  seriesId?: string;
  seriesName?: string;
  creators?: { role: string; names: string[] }[];
  detailedTags?: StoreWorkTag[];
}

function pickLocalizedPlayText(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (val && typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    for (const k of ['zh_CN', 'zh_TW', 'ja_JP', 'en_US', 'ja', 'en']) {
      const candidate = rec[k];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      if (candidate && typeof candidate === 'object') {
        const nested = pickLocalizedPlayText(candidate);
        if (nested) return nested;
      }
    }
    for (const v of Object.values(rec)) {
      if (typeof v === 'string' && v.trim()) return v.trim();
      if (v && typeof v === 'object') {
        const nested = pickLocalizedPlayText(v);
        if (nested) return nested;
      }
    }
  }
  return '';
}

function isBareOfficialIdTitle(title: string | undefined, workId: string): boolean {
  const t = (title || '').trim();
  if (!t) return true;
  if (t.toUpperCase() === workId.trim().toUpperCase()) return true;
  return /^[RVB]J\d{6,9}$/i.test(t);
}

const PLAY_AUTH_CHECK_TIMEOUT_MS = 10_000;
const PLAY_SESSION_CACHE_TTL_MS = 10 * 60 * 1000;
let playSessionCached: {
  ok: boolean;
  salesIds: string[];
  salesDates: Record<string, string>;
  ts: number;
} | null = null;
let playSessionInFlight: Promise<{
  ok: boolean;
  salesIds: string[];
  salesDates: Record<string, string>;
}> | null = null;

function normalizePlaySaleDate(raw: unknown): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^\d{10,13}$/.test(trimmed)) {
      const num = Number(trimmed);
      const ms = trimmed.length === 10 ? num * 1000 : num;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    }
    // Handle "YYYY-MM-DD HH:mm:ss" (JST on DLsite) or ISO strings
    const isoCandidate = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
      ? `${trimmed.replace(/\s+/, 'T')}+09:00`
      : trimmed;
    const d = new Date(isoCandidate);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  }
  return '';
}

async function checkDlsitePlayApiAuthed(): Promise<{
  ok: boolean;
  salesIds: string[];
  salesDates: Record<string, string>;
  status: number;
  contentType: string;
}> {
  try {
    const res = await session.defaultSession.fetch('https://play.dlsite.com/api/v3/content/sales?last=0', {
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        Referer: 'https://play.dlsite.com/'
      },
      signal: AbortSignal.timeout(PLAY_AUTH_CHECK_TIMEOUT_MS)
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) {
      return { ok: false, salesIds: [], salesDates: {}, status: res.status, contentType };
    }
    const json = (await res.json()) as unknown;
    const arr = Array.isArray(json)
      ? json
      : json && typeof json === 'object' && Array.isArray((json as Record<string, unknown>).sales)
        ? ((json as Record<string, unknown>).sales as unknown[])
        : null;
    if (!arr) {
      return { ok: false, salesIds: [], salesDates: {}, status: res.status, contentType };
    }
    const salesIds: string[] = [];
    const salesDates: Record<string, string> = {};
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rawId = String(rec.workno || rec.work_id || '').trim();
      if (!/^[RVB]J\d{6,8}$/i.test(rawId)) continue;
      const id = rawId.toUpperCase();
      salesIds.push(id);
      const dt = normalizePlaySaleDate(
        rec.sales_date ?? rec.purchase_date ?? rec.purchased_at ?? rec.created_at ?? rec.regist_date
      );
      if (dt && (!salesDates[id] || dt > salesDates[id])) {
        salesDates[id] = dt;
      }
    }
    return { ok: true, salesIds, salesDates, status: res.status, contentType };
  } catch {
    return { ok: false, salesIds: [], salesDates: {}, status: 0, contentType: '' };
  }
}

/**
 * Ensures the Electron defaultSession is authenticated with play.dlsite.com via SSO.
 * Deduplicates concurrent callers and caches successful auth for 10 minutes unless forceRefresh=true.
 */
export async function ensureDlsitePlaySession(
  timeoutMs = 15000,
  forceRefresh = false
): Promise<{ ok: boolean; salesIds: string[]; salesDates: Record<string, string> }> {
  if (
    !forceRefresh &&
    playSessionCached &&
    playSessionCached.ok &&
    Date.now() - playSessionCached.ts < PLAY_SESSION_CACHE_TTL_MS
  ) {
    return {
      ok: true,
      salesIds: playSessionCached.salesIds,
      salesDates: playSessionCached.salesDates
    };
  }

  if (playSessionInFlight) {
    return playSessionInFlight;
  }

  const run = (async (): Promise<{
    ok: boolean;
    salesIds: string[];
    salesDates: Record<string, string>;
  }> => {
    const direct = await checkDlsitePlayApiAuthed();
    if (direct.ok) {
      playSessionCached = {
        ok: true,
        salesIds: direct.salesIds,
        salesDates: direct.salesDates,
        ts: Date.now()
      };
      return { ok: true, salesIds: direct.salesIds, salesDates: direct.salesDates };
    }

    const hidden = new BrowserWindow({
      width: 1000,
      height: 700,
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    try {
      await hidden.loadURL('https://play.dlsite.com/login').catch(() => {});
      let lastClickAt = 0;
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline && !hidden.isDestroyed()) {
        const probe = await checkDlsitePlayApiAuthed();
        if (probe.ok) {
          console.log('[dlsitePlay] SSO authenticated, sales count:', probe.salesIds.length);
          playSessionCached = {
            ok: true,
            salesIds: probe.salesIds,
            salesDates: probe.salesDates,
            ts: Date.now()
          };
          return { ok: true, salesIds: probe.salesIds, salesDates: probe.salesDates };
        }

        const curUrl = hidden.webContents.getURL();
        if (/^https:\/\/play\.dlsite\.com/i.test(curUrl) && Date.now() - lastClickAt > 2500) {
          const clicked = await hidden.webContents
            .executeJavaScript(`
              (function() {
                const directLink = document.querySelector('a[href*="login.dlsite.com"], a[href*="/authorize"], a[href*="oauth"]');
                if (directLink) { directLink.click(); return 'link:' + directLink.getAttribute('href'); }
                const btns = Array.from(document.querySelectorAll('button, a'));
                const b = btns.find((el) => /ログイン|Log in|登录|Sign in/i.test((el.textContent || '').trim()));
                if (b) { b.click(); return 'btn:' + (b.textContent || '').trim().slice(0, 30); }
                return '';
              })()
            `)
            .catch(() => '');
          if (clicked) {
            lastClickAt = Date.now();
            console.log('[dlsitePlay] clicked login trigger:', clicked);
          }
        }
        await new Promise((r) => setTimeout(r, 500));
      }

      const finalProbe = await checkDlsitePlayApiAuthed();
      console.log('[dlsitePlay] auth ended:', {
        ok: finalProbe.ok,
        url: hidden.isDestroyed() ? '' : hidden.webContents.getURL(),
        status: finalProbe.status,
        contentType: finalProbe.contentType
      });
      if (finalProbe.ok) {
        playSessionCached = {
          ok: true,
          salesIds: finalProbe.salesIds,
          salesDates: finalProbe.salesDates,
          ts: Date.now()
        };
      }
      return {
        ok: finalProbe.ok,
        salesIds: finalProbe.salesIds,
        salesDates: finalProbe.salesDates
      };
    } catch {
      return { ok: false, salesIds: [], salesDates: {} };
    } finally {
      if (!hidden.isDestroyed()) {
        hidden.destroy();
      }
    }
  })();

  playSessionInFlight = run;
  try {
    return await run;
  } finally {
    if (playSessionInFlight === run) {
      playSessionInFlight = null;
    }
  }
}

function parsePlayCreators(raw: unknown): { role: string; names: string[] }[] {
  const result: { role: string; names: string[] }[] = [];
  const pushRole = (role: string, rawNames: string[]) => {
    const cleaned = [...new Set(rawNames.map((n) => n.trim()).filter(Boolean))];
    if (cleaned.length === 0) return;
    const existing = result.find((r) => r.role === role);
    if (existing) {
      existing.names = [...new Set([...existing.names, ...cleaned])];
    } else {
      result.push({ role, names: cleaned });
    }
  };

  const roleMap: Record<string, string> = {
    created_by: '作家',
    author_by: '作家',
    writer_by: '作家',
    author: '作家',
    scenario_by: '剧本',
    scenario: '剧本',
    illust_by: '插画',
    illust: '插画',
    voice_by: '声优',
    voice: '声优',
    music_by: '音乐',
    music: '音乐',
    others_by: '其他'
  };
  const roleOrder = [
    'created_by',
    'author_by',
    'writer_by',
    'author',
    'scenario_by',
    'scenario',
    'illust_by',
    'illust',
    'voice_by',
    'voice',
    'music_by',
    'music',
    'others_by'
  ];

  const extractName = (item: unknown): string => {
    if (typeof item === 'string') return item.trim();
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      return pickLocalizedPlayText(rec.name ?? rec.label ?? rec.value);
    }
    return '';
  };

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const typeKey = String(rec.class || rec.type || rec.role || rec.classification || 'created_by').toLowerCase();
      const role =
        roleMap[typeKey] ||
        (/声|voice/i.test(typeKey)
          ? '声优'
          : /画|illust/i.test(typeKey)
            ? '插画'
            : /剧|scenario/i.test(typeKey)
              ? '剧本'
              : /音|music/i.test(typeKey)
                ? '音乐'
                : '作家');
      const name = extractName(rec);
      if (name) pushRole(role, [name]);
    }
    return result;
  }

  if (raw && typeof raw === 'object') {
    const cObj = raw as Record<string, unknown>;
    const orderedKeys = [
      ...roleOrder.filter((k) => k in cObj),
      ...Object.keys(cObj).filter((k) => !roleOrder.includes(k))
    ];
    for (const key of orderedKeys) {
      const list = cObj[key];
      if (!Array.isArray(list) || list.length === 0) continue;
      const names = list.map(extractName).filter(Boolean);
      const role = roleMap[key.toLowerCase()] || key;
      pushRole(role, names);
    }
  }
  return result;
}

function parsePlayTags(raw: unknown): StoreWorkTag[] {
  const tags: StoreWorkTag[] = [];
  const seen = new Set<string>();
  const addTag = (name: string, id?: string) => {
    const clean = name.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    tags.push({ id: id?.trim() || undefined, name: clean });
  };

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        addTag(entry);
      } else if (entry && typeof entry === 'object') {
        const rec = entry as Record<string, unknown>;
        const name = pickLocalizedPlayText(rec.name ?? rec.label);
        const id = String(rec.search_val ?? rec.id ?? '').trim();
        if (name) addTag(name, id || undefined);
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof val === 'string') {
        addTag(val, /^\d+$/.test(key) ? key : undefined);
      } else if (val && typeof val === 'object') {
        const rec = val as Record<string, unknown>;
        const name = pickLocalizedPlayText(rec.name ?? rec.label ?? val);
        const id = String(rec.search_val ?? rec.id ?? (/^\d+$/.test(key) ? key : '')).trim();
        if (name) addTag(name, id || undefined);
      }
    }
  }
  return tags;
}

function parsePlayWorkItem(w: Record<string, any>): { wid: string; meta: PlayWorkMeta } | null {
  const wid = String(w.workno || w.work_id || w.id || '').toUpperCase();
  if (!wid) return null;
  const title = pickLocalizedPlayText(
    w.name || w.work_name || w.title || w.work_name_masked
  );
  const circleName = pickLocalizedPlayText(w.maker?.name || w.maker_name);
  const makerIdRaw = String(w.maker_id || w.maker?.id || '').trim().toUpperCase();
  const makerId = makerIdRaw || undefined;
  let coverUrl = String(
    w.work_files?.main ||
      w.work_files?.sam ||
      w.work_image ||
      w.image_main?.url ||
      ''
  );
  if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
  const workTypeCode =
    typeof w.work_type === 'string'
      ? w.work_type
      : typeof w.work_type?.value === 'string'
        ? w.work_type.value
        : typeof w.work_type?.id === 'string'
          ? w.work_type.id
          : undefined;
  const siteId = typeof w.site_id === 'string' ? w.site_id : undefined;
  const remoteUpdatedAt =
    typeof w.upgrade_date === 'string' && w.upgrade_date
      ? w.upgrade_date
      : typeof w.regist_date === 'string' && w.regist_date
        ? w.regist_date
        : undefined;
  const releaseDate =
    typeof w.regist_date === 'string' && w.regist_date
      ? w.regist_date.slice(0, 10)
      : undefined;

  let ageRating: 'r18' | 'r15' | 'all' | undefined;
  const ageVal = String(w.age_category ?? '').trim().toLowerCase();
  if (ageVal === 'adult' || ageVal === '3' || ageVal.includes('18')) {
    ageRating = 'r18';
  } else if (ageVal === 'r15' || ageVal === 'r-15' || ageVal === '2' || ageVal.includes('15')) {
    ageRating = 'r15';
  } else if (ageVal === 'general' || ageVal === '1' || ageVal === 'all') {
    ageRating = 'all';
  } else if (siteId) {
    ageRating = /^(home|soft|comic)$/i.test(siteId) ? 'all' : 'r18';
  }

  const seriesIdRaw = String(w.title_id || w.series_id || w.series?.id || '').trim().toUpperCase();
  const seriesId = /^SRI\d+/i.test(seriesIdRaw) ? seriesIdRaw : undefined;
  const seriesName = pickLocalizedPlayText(w.title_name || w.series_name || w.series?.name) || undefined;

  const rawTagsArr = Array.isArray(w.tags) ? (w.tags as Array<Record<string, unknown>>) : [];
  const creatorTagItems = rawTagsArr.filter((t) => {
    const cls = String(t?.class || t?.type || '').toLowerCase();
    return Boolean(cls && cls !== 'genre');
  });
  const genreTagItems = rawTagsArr.filter((t) => {
    const cls = String(t?.class || t?.type || '').toLowerCase();
    return cls === 'genre';
  });

  const creators = parsePlayCreators(w.creaters ?? w.creators ?? (creatorTagItems.length > 0 ? creatorTagItems : undefined));
  const detailedTags = parsePlayTags(w.genres ?? (genreTagItems.length > 0 ? genreTagItems : undefined));

  if (!title && !circleName && !coverUrl) return null;
  return {
    wid,
    meta: {
      title,
      circleName,
      makerId,
      coverUrl,
      workTypeCode,
      siteId,
      remoteUpdatedAt,
      releaseDate,
      ageRating,
      seriesId,
      seriesName,
      creators: creators.length > 0 ? creators : undefined,
      detailedTags: detailedTags.length > 0 ? detailedTags : undefined
    }
  };
}

export async function fetchMetaViaDlsitePlay(
  ids: string[],
  onProgress?: (done: number, total: number) => void
): Promise<Map<string, PlayWorkMeta>> {
  const result = new Map<string, PlayWorkMeta>();
  if (ids.length === 0) return result;

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) {
    console.log('[syncOwnedLibrary] DLsite Play auth unavailable, requested:', ids.length);
    return result;
  }

  let lastStatus = 0;
  onProgress?.(0, ids.length);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    try {
      const res = await session.defaultSession.fetch('https://play.dlsite.com/api/v3/content/works', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Referer: 'https://play.dlsite.com/'
        },
        body: JSON.stringify(chunk)
      });
      lastStatus = res.status;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) continue;
      const json = (await res.json()) as Record<string, unknown> | unknown[];
      const list = Array.isArray(json)
        ? json
        : Array.isArray((json as Record<string, unknown>)?.works)
          ? ((json as Record<string, unknown>).works as unknown[])
          : [];
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const parsed = parsePlayWorkItem(raw as Record<string, any>);
        if (parsed) result.set(parsed.wid, parsed.meta);
      }
    } catch {
      // Ignore chunk error
    }
    onProgress?.(Math.min(ids.length, i + chunk.length), ids.length);
  }

  // Individual /api/work/<id> fallback for any IDs missing from batch (e.g. up to 30 delisted items)
  const missing = ids.filter((id) => !result.has(id)).slice(0, 30);
  for (let idx = 0; idx < missing.length; idx++) {
    const id = missing[idx];
    try {
      const res = await session.defaultSession.fetch(`https://play.dlsite.com/api/work/${id}`, {
        credentials: 'include',
        headers: { Accept: 'application/json', Referer: 'https://play.dlsite.com/' }
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) continue;
      const json = (await res.json()) as Record<string, any>;
      const parsed = parsePlayWorkItem({ workno: id, ...json });
      if (parsed) result.set(parsed.wid, parsed.meta);
    } catch {
      // Ignore
    }
    if (missing.length > 0 && (idx % 3 === 0 || idx === missing.length - 1)) {
      onProgress?.(ids.length, ids.length);
    }
  }

  console.log('[syncOwnedLibrary] DLsite Play meta fetched:', {
    requested: ids.length,
    lastStatus,
    returned: result.size
  });

  return result;
}

/**
 * Syncs owned works from DLsite using the logged-in Electron session cookies.
 */
export async function syncOwnedLibrary(
  onProgress?: (event: LibrarySyncProgressEvent) => void
): Promise<{ added: number; updated: number; total: number; message: string }> {
  const emit = (
    phase: LibrarySyncProgressEvent['phase'],
    percent: number,
    message: string,
    current?: number,
    total?: number
  ) => {
    onProgress?.({
      phase,
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      message,
      current,
      total
    });
  };

  emit('auth', 3, '正在检查 DLsite 登录状态...');
  const login = await getLoginStatus();
  if (!login.loggedIn) {
    emit('error', 100, '尚未登录 DLsite');
    return {
      added: 0,
      updated: 0,
      total: 0,
      message: '尚未登录 DLsite，请先在「商店」页面登录账号后再同步已购库'
    };
  }

  const jsonEndpoints = [
    'https://www.dlsite.com/maniax/load/bought/product',
    'https://www.dlsite.com/home/load/bought/product'
  ];

  const foundIds = new Set<string>();
  const userbuyMeta = new Map<string, { title?: string; circleName?: string; coverUrl?: string }>();

  // 1) Primary source: DLsite Play purchased list (includes active + delisted/sales-ended works)
  emit('list', 8, '正在获取 DLsite Play 已购清单...');
  const playAuth = await ensureDlsitePlaySession(15000, true);
  const playSalesSet = new Set<string>();
  if (playAuth.ok) {
    for (const id of playAuth.salesIds) {
      playSalesSet.add(id);
      foundIds.add(id);
    }
  }

  for (let i = 0; i < jsonEndpoints.length; i++) {
    const url = jsonEndpoints[i];
    emit('list', 14 + i * 4, `正在拉取站点已购记录 (${i + 1}/${jsonEndpoints.length})...`);
    try {
      const res = await session.defaultSession.fetch(url, {
        credentials: 'include',
        headers: {
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      if (!res.ok) continue;
      const text = await res.text();
      const matches = text.matchAll(/["']([RVB]J\d{6,8})["']/gi);
      for (const m of matches) {
        foundIds.add(m[1].toUpperCase());
      }
    } catch {
      // Ignore individual endpoint failures
    }
  }

  // Also fetch mypage/userbuy HTML to extract real product_id links (NEVER image-bucket URLs like /RJ01441000/)
  // and fallback titles/covers for delisted/sales-ended works that product/info/ajax no longer returns.
  emit('list', 22, '正在补全已下架作品信息...');
  try {
    const res = await session.defaultSession.fetch('https://www.dlsite.com/maniax/mypage/userbuy', {
      credentials: 'include',
      headers: {
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
      }
    });
    if (res.ok) {
      const html = await res.text();
      const linkRe = /product_id[=/]([RVB]J\d{6,8})(?:\.html|["'&])/gi;
      const hitIndices: { id: string; index: number }[] = [];
      const seenInHtml = new Set<string>();
      let m: RegExpExecArray | null;
      while ((m = linkRe.exec(html)) !== null) {
        const id = m[1].toUpperCase();
        foundIds.add(id);
        if (!seenInHtml.has(id)) {
          seenInHtml.add(id);
          hitIndices.push({ id, index: m.index });
        }
      }
      for (let i = 0; i < hitIndices.length; i++) {
        const cur = hitIndices[i];
        const nextIdx = i + 1 < hitIndices.length ? hitIndices[i + 1].index : html.length;
        const block = html.slice(Math.max(0, cur.index - 400), Math.min(nextIdx, cur.index + 2400));
        const titleM =
          block.match(/class="[^"]*work_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i) ||
          block.match(/class="[^"]*work_name[^"]*"[^>]*title="([^"]{2,180})"/i);
        const circleM = block.match(/class="[^"]*maker_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
        const imgM = block.match(/(?:data-src|src)="((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/[^"]+)"/i);
        const cleanTitle = titleM?.[1]?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const cleanCircle = circleM?.[1]?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        let coverUrl = imgM?.[1] || '';
        if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
        if (cleanTitle || cleanCircle || coverUrl) {
          userbuyMeta.set(cur.id, { title: cleanTitle, circleName: cleanCircle, coverUrl });
        }
      }
    }
  } catch {
    // Ignore userbuy HTML fallback failure
  }

  if (foundIds.size === 0) {
    emit('error', 100, '未获取到已购作品');
    return {
      added: 0,
      updated: 0,
      total: 0,
      message: '未从当前登录态获取到已购作品（可先在商店页点开「我的已购」页面确认登录状态）'
    };
  }

  // Clean up bogus image-bucket rows (e.g. RJ01441000, RJ01687000) previously polluted by broad HTML regex
  let cleanedBogus = 0;
  for (const w of listWorks()) {
    const upperId = w.workId.toUpperCase();
    const isBucketId = /^[RVB]J\d+000$/.test(upperId);
    if (
      w.isOwned &&
      w.status === 'not_installed' &&
      !foundIds.has(upperId) &&
      ((w.title === w.workId && !w.coverUrl) || isBucketId)
    ) {
      deleteWorkRow(w.workId);
      cleanedBogus += 1;
    }
  }

  // Primary metadata & cover source: DLsite Play API v3 (works for both active and delisted works)
  const allIds = [...foundIds];
  emit('meta_play', 26, `正在获取作品元数据 (0/${allIds.length})...`, 0, allIds.length);
  const playMetaMap = await fetchMetaViaDlsitePlay(allIds, (done, total) => {
    const pct = total > 0 ? 26 + (done / total) * 46 : 72;
    emit('meta_play', pct, `正在获取作品元数据 (${done}/${total})...`, done, total);
  });

  // Fallback to store product/info/ajax only for IDs missing title or cover in DLsite Play
  const missingFromPlay = allIds.filter((id) => {
    const pm = playMetaMap.get(id);
    return !pm?.title || !pm?.coverUrl;
  });
  if (missingFromPlay.length > 0) {
    emit('meta_store', 75, `正在从商店补全剩余 ${missingFromPlay.length} 部作品信息...`);
  }
  const maniaxStats =
    missingFromPlay.length > 0 ? await fetchBatchInfoAjax(missingFromPlay, 'maniax') : {};
  const missingFromManiax = missingFromPlay.filter((id) => !maniaxStats[id]?.work_name);
  if (missingFromManiax.length > 0) {
    emit('meta_store', 81, `正在从全年龄站补全 ${missingFromManiax.length} 部作品信息...`);
  }
  const homeStats =
    missingFromManiax.length > 0 ? await fetchBatchInfoAjax(missingFromManiax, 'home') : {};
  const stillMissing = missingFromManiax.filter((id) => !homeStats[id]?.work_name);
  if (stillMissing.length > 0) {
    emit('meta_store', 84, `正在从美少女游戏/电子书/AI 站补全 ${stillMissing.length} 部作品信息...`);
  }
  const [proStats, booksStats, aiStats] =
    stillMissing.length > 0
      ? await Promise.all([
          fetchBatchInfoAjax(stillMissing, 'pro').catch(() => ({} as typeof maniaxStats)),
          fetchBatchInfoAjax(stillMissing, 'books').catch(() => ({} as typeof maniaxStats)),
          fetchBatchInfoAjax(stillMissing, 'ai').catch(() => ({} as typeof maniaxStats))
        ])
      : [{}, {}, {}];

  let added = 0;
  let updated = 0;
  let skippedUnresolved = 0;
  const unresolvedIds: string[] = [];

  emit('saving', 88, `正在写入本地作品库 (0/${allIds.length})...`, 0, allIds.length);
  const reportStep = Math.max(1, Math.floor(allIds.length / 15));
  for (let idx = 0; idx < allIds.length; idx++) {
    const id = allIds[idx];
    const existing = getWork(id);
    const playMeta = playMetaMap.get(id);
    const stat = maniaxStats[id] || homeStats[id] || proStats[id] || booksStats[id] || aiStats[id];
    const htmlFallback = userbuyMeta.get(id);

    let title = playMeta?.title || stat?.work_name?.trim() || htmlFallback?.title || '';
    if (!title) {
      // Never overwrite an existing real title with a bare RJ ID
      title = existing?.title && existing.title !== id ? existing.title : id;
    }

    // Prioritize DLsite Play cover URL across the entire library
    let coverUrl = playMeta?.coverUrl || stat?.work_image || htmlFallback?.coverUrl || '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
    if (!coverUrl) coverUrl = existing?.coverUrl || '';

    // Skip & clean up unresolvable ghost/deleted RJ IDs that have no title or cover in Play, Store, or userbuy
    const isUnresolvableGhost =
      title === id && !coverUrl && existing?.status !== 'installed' && !playMeta;
    if (isUnresolvableGhost && playAuth.ok) {
      unresolvedIds.push(id);
      skippedUnresolved += 1;
      if (existing && existing.status === 'not_installed') {
        deleteWorkRow(id);
        cleanedBogus += 1;
      }
      continue;
    }

    const circleName = playMeta?.circleName || existing?.circleName || htmlFallback?.circleName || '';
    const dlsiteTypeCode = playMeta?.workTypeCode || stat?.work_type || existing?.dlsiteTypeCode || '';
    const workType = playMeta?.workTypeCode
      ? mapDlsiteTypeToWorkType(playMeta.workTypeCode)
      : stat?.work_type
        ? mapDlsiteTypeToWorkType(stat.work_type)
        : existing?.workType || 'other';
    const siteSlug = playMeta?.siteId || stat?.site_id || (homeStats[id] ? 'home' : aiStats[id] ? 'ai' : 'maniax');
    const productUrl =
      existing?.productUrl || `https://www.dlsite.com/${siteSlug}/work/=/product_id/${id}.html`;
    const downloadUrl =
      existing?.downloadUrl || `https://www.dlsite.com/${siteSlug}/download/=/product_id/${id}.html`;

    const playDetailMeta: WorkDetailMeta | undefined = playMeta
      ? {
          makerId: playMeta.makerId,
          seriesId: playMeta.seriesId,
          seriesName: playMeta.seriesName,
          ageRating: playMeta.ageRating,
          releaseDate: playMeta.releaseDate,
          creators: playMeta.creators,
          detailedTags: playMeta.detailedTags
        }
      : undefined;
    const resolvedTagNames =
      playMeta?.detailedTags && playMeta.detailedTags.length > 0
        ? playMeta.detailedTags.map((t) => t.name)
        : existing?.tags || [];

    upsertWork({
      workId: id,
      title,
      circleName,
      coverUrl,
      workType,
      dlsiteTypeCode,
      productUrl,
      downloadUrl,
      tags: resolvedTagNames,
      remoteUpdatedAt: playMeta?.remoteUpdatedAt || existing?.remoteUpdatedAt || '',
      purchasedAt: playAuth.salesDates[id] || existing?.purchasedAt || '',
      detailMeta: playDetailMeta,
      isOwned: true,
      hasUpdate: existing?.hasUpdate ?? false
    });

    if (existing) updated += 1;
    else added += 1;

    if ((idx + 1) % reportStep === 0 || idx === allIds.length - 1) {
      const pct = 88 + ((idx + 1) / allIds.length) * 10;
      emit(
        'saving',
        pct,
        `正在写入本地作品库 (${idx + 1}/${allIds.length})...`,
        idx + 1,
        allIds.length
      );
    }
  }

  if (unresolvedIds.length > 0) {
    console.log('[syncOwnedLibrary] skipped unresolvable/deleted RJ IDs:', {
      count: unresolvedIds.length,
      inPlaySales: unresolvedIds.filter((id) => playSalesSet.has(id)).length,
      ids: unresolvedIds.slice(0, 30)
    });
  }

  const validTotal = allIds.length - skippedUnresolved;

  // Also silently sync DLsite Play Mylists & Playlists when Play session is available
  if (playAuth.ok) {
    try {
      emit('saving', 98, '正在同步 DLsite Play 我的列表与播放列表...');
      await syncDlsitePlayLists(true);
    } catch {
      // Non-fatal
    }
  }

  emit(
    'done',
    100,
    `同步完成：共 ${validTotal} 部作品（新增 ${added}，更新 ${updated}）`,
    validTotal,
    validTotal
  );
  return {
    added,
    updated,
    total: validTotal,
    message:
      cleanedBogus > 0
        ? `同步完成：共 ${validTotal} 部有效已购作品（新增 ${added}，更新 ${updated}，已清理 ${cleanedBogus} 条已失效/无信息的占位编号）`
        : `同步完成：共发现 ${validTotal} 部有效已购作品（新增 ${added}，更新 ${updated}）`
  };
}

let hydratePlayMetaInFlight: Promise<{ updated: number }> | null = null;
const bareTitleAttemptedIds = new Set<string>();

/**
 * Silently backfills full persistent WorkDetailMeta (creators, series, official localized tags,
 * age rating, release date, file size, updates, Ci-en URL) for all owned library works
 * that haven't been hydrated yet, using DLsite's ultra-fast pure-JSON product.json API (~70ms/work).
 */
export async function hydrateLibraryPlayMeta(
  onWorkUpdated?: (work: WorkRecord) => void
): Promise<{ updated: number }> {
  if (hydratePlayMetaInFlight) return hydratePlayMetaInFlight;

  const run = (async () => {
    const allWorks = listWorks();

    // 1) Backfill real purchasedAt dates from DLsite Play /content/sales for owned works missing purchasedAt
    const missingPurchaseDate = allWorks.filter(
      (w) => w.isOwned && /^[RVB]J\d{6,9}$/i.test(w.workId) && !w.purchasedAt
    );
    let updated = 0;
    if (missingPurchaseDate.length > 0) {
      try {
        const playAuth = await ensureDlsitePlaySession(12000, false);
        if (playAuth.ok && Object.keys(playAuth.salesDates).length > 0) {
          let dirtyPurchase = 0;
          for (const w of missingPurchaseDate) {
            const dt = playAuth.salesDates[w.workId.toUpperCase()];
            if (!dt) continue;
            const saved = upsertWork({ workId: w.workId, purchasedAt: dt }, { skipPersist: true });
            updated += 1;
            dirtyPurchase += 1;
            onWorkUpdated?.(saved);
          }
          if (dirtyPurchase > 0) {
            persistDb();
          }
        }
      } catch {
        // Non-fatal
      }
    }

    // 2) Fast batch-backfill official DLsite ratings (rate_average_2dp) via info/ajax (50 works/request)
    const missingRatings = listWorks().filter(
      (w) =>
        w.isOwned &&
        /^[RVB]J\d{6,9}$/i.test(w.workId) &&
        !(w.detailMeta?.rateAverage && w.detailMeta.rateAverage > 0) &&
        !w.detailMeta?.ratingCheckedAt
    );
    if (missingRatings.length > 0) {
      try {
        const maniaxIds = missingRatings
          .filter((w) => !w.productUrl?.includes('/home/'))
          .map((w) => w.workId.toUpperCase());
        const homeIds = missingRatings
          .filter((w) => w.productUrl?.includes('/home/'))
          .map((w) => w.workId.toUpperCase());

        type InfoAjaxMap = Awaited<ReturnType<typeof fetchBatchInfoAjax>>;
        const [maniaxStats, homeStatsInit] = await Promise.all([
          maniaxIds.length > 0 ? fetchBatchInfoAjax(maniaxIds, 'maniax') : Promise.resolve({} as InfoAjaxMap),
          homeIds.length > 0 ? fetchBatchInfoAjax(homeIds, 'home') : Promise.resolve({} as InfoAjaxMap)
        ]);

        const fallbackHomeIds = maniaxIds.filter((id) => !maniaxStats[id]);
        const fallbackHomeStats: InfoAjaxMap =
          fallbackHomeIds.length > 0 ? await fetchBatchInfoAjax(fallbackHomeIds, 'home') : {};

        const checkedIso = new Date().toISOString();
        let dirtyRating = 0;
        for (const w of missingRatings) {
          const id = w.workId.toUpperCase();
          const stat = maniaxStats[id] || homeStatsInit[id] || fallbackHomeStats[id];
          const rawAvg = stat ? Number(stat.rate_average_2dp) : NaN;
          const avg = Number.isFinite(rawAvg) && rawAvg > 0 ? rawAvg : undefined;
          const saved = mergeWorkDetailMeta(
            id,
            {
              ...(avg !== undefined ? { rateAverage: avg } : {}),
              ratingCheckedAt: checkedIso
            },
            { skipPersist: true }
          );
          if (saved) {
            dirtyRating += 1;
            if (avg !== undefined) updated += 1;
            onWorkUpdated?.(saved);
          }
        }
        if (dirtyRating > 0) {
          persistDb();
        }
      } catch {
        // Non-fatal
      }
    }

    const missing = listWorks().filter(
      (w) =>
        w.isOwned &&
        /^[RVB]J\d{6,9}$/i.test(w.workId) &&
        (!w.detailMeta?.fetchedAt ||
          (isBareOfficialIdTitle(w.title, w.workId) &&
            !bareTitleAttemptedIds.has(w.workId.toUpperCase())))
    );
    for (const w of missing) {
      if (isBareOfficialIdTitle(w.title, w.workId)) {
        bareTitleAttemptedIds.add(w.workId.toUpperCase());
      }
    }
    if (missing.length === 0) return { updated };

    let dirtySinceFlush = 0;
    let cursor = 0;
    let pauseUntil = 0;
    const CONCURRENCY = 5;

    const flushIfNeeded = (force = false) => {
      if ((force && dirtySinceFlush > 0) || dirtySinceFlush >= 20) {
        persistDb();
        dirtySinceFlush = 0;
      }
    };

    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= missing.length) break;
        const w = missing[idx];

        const now = Date.now();
        if (pauseUntil > now) {
          await new Promise((r) => setTimeout(r, pauseUntil - now));
        }

        const siteHint = w.productUrl?.includes('/home/') ? 'home' : 'maniax';
        const res = await fetchLightProductDetailMeta(w.workId, siteHint);
        if (res?.rateLimited) {
          pauseUntil = Date.now() + 2500;
          await new Promise((r) => setTimeout(r, 2500));
          const retry = await fetchLightProductDetailMeta(w.workId, siteHint);
          if (retry && !retry.rateLimited) {
            const saved = mergeWorkDetailMeta(w.workId, retry.detailMeta, {
              title: retry.title,
              coverUrl: retry.coverUrl,
              fileSize: retry.fileSize,
              circleName: retry.circleName,
              skipPersist: true
            });
            if (saved) {
              updated += 1;
              dirtySinceFlush += 1;
              flushIfNeeded();
              onWorkUpdated?.(saved);
            }
          }
          continue;
        }

        if (res) {
          const saved = mergeWorkDetailMeta(w.workId, res.detailMeta, {
            title: res.title,
            coverUrl: res.coverUrl,
            fileSize: res.fileSize,
            circleName: res.circleName,
            skipPersist: true
          });
          if (saved) {
            updated += 1;
            dirtySinceFlush += 1;
            flushIfNeeded();
            onWorkUpdated?.(saved);
          }
        } else {
          // Delisted/unavailable on store API: mark fetchedAt so we don't keep retrying every launch
          const saved = mergeWorkDetailMeta(
            w.workId,
            {
              detailedTags: [],
              fetchedAt: new Date().toISOString()
            },
            { skipPersist: true }
          );
          if (saved) {
            dirtySinceFlush += 1;
            flushIfNeeded();
            onWorkUpdated?.(saved);
          }
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker()));
    flushIfNeeded(true);
    return { updated };
  })();

  hydratePlayMetaInFlight = run;
  try {
    return await run;
  } finally {
    if (hydratePlayMetaInFlight === run) {
      hydratePlayMetaInFlight = null;
    }
  }
}

function stripAudioExtForDisplay(src: string): string {
  const clean = String(src || '').replace(/\\/g, '/').trim();
  const base = clean.split('/').filter(Boolean).pop() || clean;
  return base.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || base;
}

/**
 * Syncs "我的列表" (mylists) and "播放列表" (playlists) from DLsite Play.
 * - Mylists are merged into LibraryCollection with source='dlsite_play' (preserving local collections).
 * - Playlists are persisted to SQLite via savePlayPlaylists.
 */
export async function syncDlsitePlayLists(skipAuthCheck = false): Promise<SyncPlayListsResult> {
  const currentCollections = getLibraryCollections();
  const currentPlaylists = getPlayPlaylists();

  if (!skipAuthCheck) {
    const auth = await ensureDlsitePlaySession();
    if (!auth.ok) {
      return {
        ok: false,
        mylistsCount: 0,
        playlistsCount: 0,
        collections: currentCollections,
        playlists: currentPlaylists,
        message: '未能连接到 DLsite Play，请确认已登录账号'
      };
    }
  }

  const fetchPlayJson = async (endpoint: string): Promise<Record<string, unknown> | unknown[] | null> => {
    try {
      const res = await session.defaultSession.fetch(`https://play.dlsite.com${endpoint}`, {
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          Referer: 'https://play.dlsite.com/'
        }
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) return null;
      return (await res.json()) as Record<string, unknown> | unknown[];
    } catch {
      return null;
    }
  };

  const [mylistsRaw, playlistsRaw] = await Promise.all([
    fetchPlayJson('/api/mylists'),
    fetchPlayJson('/api/playlists')
  ]);

  if (!mylistsRaw && !playlistsRaw) {
    return {
      ok: false,
      mylistsCount: 0,
      playlistsCount: 0,
      collections: currentCollections,
      playlists: currentPlaylists,
      message: '拉取 DLsite Play 列表失败，请稍后重试'
    };
  }

  let nextCollections = currentCollections;
  let mylistsCount = currentCollections.filter((c) => c.source === 'dlsite_play').length;

  if (mylistsRaw) {
    const arr = Array.isArray(mylistsRaw)
      ? mylistsRaw
      : Array.isArray((mylistsRaw as Record<string, unknown>).mylists)
        ? ((mylistsRaw as Record<string, unknown>).mylists as unknown[])
        : null;
    if (arr) {
      const syncedCols: LibraryCollection[] = [];
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const remoteId = rec.id !== undefined && rec.id !== null ? String(rec.id) : '';
        if (!remoteId) continue;
        const title = String(rec.title || rec.name || '').trim() || `列表 #${remoteId}`;
        const rawData = Array.isArray(rec.data) ? rec.data : [];
        const seen = new Set<string>();
        const workIds: string[] = [];
        for (const entry of rawData) {
          const wid =
            typeof entry === 'string'
              ? entry.trim().toUpperCase()
              : entry && typeof entry === 'object'
                ? String((entry as Record<string, unknown>).workno || (entry as Record<string, unknown>).work_id || '')
                    .trim()
                    .toUpperCase()
                : '';
          if (wid && !seen.has(wid)) {
            seen.add(wid);
            workIds.push(wid);
          }
        }
        const createdAt =
          typeof rec.insert_date === 'string' && rec.insert_date
            ? rec.insert_date
            : typeof rec.created_at === 'string' && rec.created_at
              ? rec.created_at
              : new Date().toISOString();
        syncedCols.push({
          id: `play_mylist_${remoteId}`,
          remoteId,
          source: 'dlsite_play',
          name: title,
          workIds,
          createdAt
        });
      }
      const localCols = currentCollections.filter((c) => c.source !== 'dlsite_play');
      nextCollections = saveLibraryCollections([...localCols, ...syncedCols]);
      mylistsCount = syncedCols.length;
    }
  }

  let nextPlaylists = currentPlaylists;
  let playlistsCount = currentPlaylists.length;

  if (playlistsRaw) {
    const arr = Array.isArray(playlistsRaw)
      ? playlistsRaw
      : Array.isArray((playlistsRaw as Record<string, unknown>).playlists)
        ? ((playlistsRaw as Record<string, unknown>).playlists as unknown[])
        : null;
    if (arr) {
      const syncedPlaylists: PlaySyncedPlaylist[] = [];
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const remoteId = rec.id !== undefined && rec.id !== null ? String(rec.id) : '';
        if (!remoteId) continue;
        const title = String(rec.title || rec.name || '').trim() || `播放列表 #${remoteId}`;
        const rawData = Array.isArray(rec.data) ? rec.data : [];
        const tracks: PlaySyncedPlaylistTrack[] = [];
        for (const entry of rawData) {
          if (!entry || typeof entry !== 'object') continue;
          const t = entry as Record<string, unknown>;
          const workId = String(t.workno || t.work_id || '').trim().toUpperCase();
          const src = String(t.src || t.path || '').trim();
          if (!workId || !src) continue;
          tracks.push({
            workId,
            src,
            title: stripAudioExtForDisplay(src)
          });
        }
        const createdAt =
          typeof rec.insert_date === 'string' && rec.insert_date
            ? rec.insert_date
            : typeof rec.created_at === 'string' && rec.created_at
              ? rec.created_at
              : new Date().toISOString();
        syncedPlaylists.push({
          id: `play_playlist_${remoteId}`,
          remoteId,
          title,
          tracks,
          createdAt
        });
      }
      nextPlaylists = savePlayPlaylists(syncedPlaylists);
      playlistsCount = syncedPlaylists.length;
    }
  }

  return {
    ok: true,
    mylistsCount,
    playlistsCount,
    collections: nextCollections,
    playlists: nextPlaylists,
    message: `已同步 ${mylistsCount} 个我的列表、${playlistsCount} 个播放列表`
  };
}

export async function updatePlayMylistWork(
  remoteId: string,
  workId: string,
  action: 'add' | 'remove'
): Promise<{ ok: boolean; message?: string }> {
  const rid = String(remoteId || '').trim();
  const wid = String(workId || '').trim().toUpperCase();
  if (!rid || !wid) return { ok: false, message: '参数无效' };

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) {
    return { ok: false, message: '未能连接到 DLsite Play，请确认已登录' };
  }

  try {
    const url =
      action === 'add'
        ? `https://play.dlsite.com/api/mylists/${encodeURIComponent(rid)}/works`
        : `https://play.dlsite.com/api/mylists/${encodeURIComponent(rid)}/works/${encodeURIComponent(wid)}`;
    const res = await session.defaultSession.fetch(url, {
      method: action === 'add' ? 'POST' : 'DELETE',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        Referer: 'https://play.dlsite.com/',
        ...(action === 'add' ? { 'Content-Type': 'application/json' } : {})
      },
      ...(action === 'add' ? { body: JSON.stringify({ workno: wid }) } : {})
    });
    if (!res.ok) {
      return { ok: false, message: `DLsite Play 返回状态 ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '同步到 DLsite Play 失败' };
  }
}

export async function renamePlayMylist(
  remoteId: string,
  title: string
): Promise<{ ok: boolean; message?: string }> {
  const rid = String(remoteId || '').trim();
  const cleanTitle = String(title || '').trim();
  if (!rid || !cleanTitle) return { ok: false, message: '名称不能为空' };

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) {
    return { ok: false, message: '未能连接到 DLsite Play，请确认已登录' };
  }

  try {
    const res = await session.defaultSession.fetch(
      `https://play.dlsite.com/api/mylists/${encodeURIComponent(rid)}`,
      {
        method: 'PUT',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Referer: 'https://play.dlsite.com/'
        },
        body: JSON.stringify({ title: cleanTitle })
      }
    );
    if (!res.ok) {
      return { ok: false, message: `DLsite Play 重命名失败 (${res.status})` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : '重命名失败' };
  }
}

export async function createPlayPlaylist(
  title: string
): Promise<{ ok: boolean; playlistId?: string; playlists: PlaySyncedPlaylist[]; message?: string }> {
  const cleanTitle = String(title || '').trim();
  const current = getPlayPlaylists();
  if (!cleanTitle) return { ok: false, playlists: current, message: '请输入播放列表名称' };

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) return { ok: false, playlists: current, message: '请先登录 DLsite 账号' };

  try {
    const res = await session.defaultSession.fetch('https://play.dlsite.com/api/playlists', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Referer: 'https://play.dlsite.com/'
      },
      body: JSON.stringify({ title: cleanTitle })
    });
    if (!res.ok) {
      return { ok: false, playlists: current, message: `创建播放列表失败 (${res.status})` };
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const remoteId =
      json.playlist_id !== undefined && json.playlist_id !== null ? String(json.playlist_id) : '';
    const synced = await syncDlsitePlayLists(true);
    return {
      ok: true,
      playlistId: remoteId ? `play_playlist_${remoteId}` : undefined,
      playlists: synced.playlists
    };
  } catch (err) {
    return {
      ok: false,
      playlists: current,
      message: err instanceof Error ? err.message : '创建播放列表失败'
    };
  }
}

export async function renamePlayPlaylist(
  remoteId: string,
  title: string
): Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }> {
  const rid = String(remoteId || '').trim();
  const cleanTitle = String(title || '').trim();
  const current = getPlayPlaylists();
  if (!rid || !cleanTitle) return { ok: false, playlists: current, message: '名称不能为空' };

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) return { ok: false, playlists: current, message: '请先登录 DLsite 账号' };

  try {
    const res = await session.defaultSession.fetch(
      `https://play.dlsite.com/api/playlists/${encodeURIComponent(rid)}`,
      {
        method: 'PUT',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Referer: 'https://play.dlsite.com/'
        },
        body: JSON.stringify({ title: cleanTitle })
      }
    );
    if (!res.ok) {
      return { ok: false, playlists: current, message: `重命名播放列表失败 (${res.status})` };
    }
    const next = savePlayPlaylists(
      current.map((p) => (p.remoteId === rid ? { ...p, title: cleanTitle } : p))
    );
    return { ok: true, playlists: next };
  } catch (err) {
    return {
      ok: false,
      playlists: current,
      message: err instanceof Error ? err.message : '重命名播放列表失败'
    };
  }
}

export async function deletePlayPlaylist(
  remoteId: string
): Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }> {
  const rid = String(remoteId || '').trim();
  const current = getPlayPlaylists();
  if (!rid) return { ok: false, playlists: current, message: '参数无效' };

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) return { ok: false, playlists: current, message: '请先登录 DLsite 账号' };

  try {
    const res = await session.defaultSession.fetch(
      `https://play.dlsite.com/api/playlists/${encodeURIComponent(rid)}`,
      {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          Referer: 'https://play.dlsite.com/'
        }
      }
    );
    if (!res.ok) {
      return { ok: false, playlists: current, message: `删除播放列表失败 (${res.status})` };
    }
    const next = savePlayPlaylists(current.filter((p) => p.remoteId !== rid));
    return { ok: true, playlists: next };
  } catch (err) {
    return {
      ok: false,
      playlists: current,
      message: err instanceof Error ? err.message : '删除播放列表失败'
    };
  }
}

export async function addTrackToPlayPlaylist(
  remoteId: string,
  workId: string,
  src: string
): Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }> {
  const rid = String(remoteId || '').trim();
  const wid = String(workId || '').trim().toUpperCase();
  const rawSrc = String(src || '').trim().replace(/\\/g, '/');
  const normSrc = rawSrc.startsWith('/') ? rawSrc : `/${rawSrc}`;
  const current = getPlayPlaylists();
  if (!rid || !wid || !rawSrc) return { ok: false, playlists: current, message: '参数无效' };

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) return { ok: false, playlists: current, message: '请先登录 DLsite 账号' };

  try {
    const res = await session.defaultSession.fetch(
      `https://play.dlsite.com/api/playlists/${encodeURIComponent(rid)}/audios`,
      {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Referer: 'https://play.dlsite.com/'
        },
        body: JSON.stringify({ workno: wid, src: normSrc })
      }
    );
    if (!res.ok) {
      return { ok: false, playlists: current, message: `添加曲目失败 (${res.status})` };
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const savedSrc = typeof json.src === 'string' && json.src ? json.src : normSrc;
    const savedWid = typeof json.workno === 'string' && json.workno ? json.workno.toUpperCase() : wid;
    const newTrack: PlaySyncedPlaylistTrack = {
      workId: savedWid,
      src: savedSrc,
      title: stripAudioExtForDisplay(savedSrc)
    };
    const next = savePlayPlaylists(
      current.map((p) => (p.remoteId === rid ? { ...p, tracks: [...p.tracks, newTrack] } : p))
    );
    return { ok: true, playlists: next };
  } catch (err) {
    return {
      ok: false,
      playlists: current,
      message: err instanceof Error ? err.message : '添加曲目失败'
    };
  }
}

export async function removeTrackFromPlayPlaylist(
  remoteId: string,
  trackIndex: number
): Promise<{ ok: boolean; playlists: PlaySyncedPlaylist[]; message?: string }> {
  const rid = String(remoteId || '').trim();
  const current = getPlayPlaylists();
  if (!rid || !Number.isInteger(trackIndex) || trackIndex < 0) {
    return { ok: false, playlists: current, message: '参数无效' };
  }

  const auth = await ensureDlsitePlaySession();
  if (!auth.ok) return { ok: false, playlists: current, message: '请先登录 DLsite 账号' };

  try {
    const res = await session.defaultSession.fetch(
      `https://play.dlsite.com/api/playlists/${encodeURIComponent(rid)}/audios/${trackIndex}`,
      {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          Referer: 'https://play.dlsite.com/'
        }
      }
    );
    if (!res.ok) {
      return { ok: false, playlists: current, message: `移除曲目失败 (${res.status})` };
    }
    const next = savePlayPlaylists(
      current.map((p) =>
        p.remoteId === rid
          ? { ...p, tracks: p.tracks.filter((_t, idx) => idx !== trackIndex) }
          : p
      )
    );
    return { ok: true, playlists: next };
  } catch (err) {
    return {
      ok: false,
      playlists: current,
      message: err instanceof Error ? err.message : '移除曲目失败'
    };
  }
}

export async function checkWorkUpdate(workId: string): Promise<UpdateCheckResult> {
  const work = getWork(workId);
  if (!work) {
    return {
      workId,
      hasUpdate: false,
      remoteUpdatedAt: '',
      installedVersion: '',
      error: '作品不存在'
    };
  }

  try {
    const meta = await fetchWorkMetadata(workId);
    const remoteUpdatedAt = meta.remoteUpdatedAt || '';
    const hasUpdate =
      work.status === 'installed' &&
      Boolean(remoteUpdatedAt) &&
      Boolean(work.installedVersion) &&
      remoteUpdatedAt !== work.installedVersion;

    upsertWork({
      ...meta,
      workId: work.workId,
      hasUpdate
    });

    return {
      workId: work.workId,
      hasUpdate,
      remoteUpdatedAt,
      installedVersion: work.installedVersion
    };
  } catch (err) {
    return {
      workId: work.workId,
      hasUpdate: false,
      remoteUpdatedAt: work.remoteUpdatedAt,
      installedVersion: work.installedVersion,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function checkAllInstalledUpdates(): Promise<UpdateCheckResult[]> {
  const installed = listWorks().filter((w) => w.status === 'installed');
  const results: UpdateCheckResult[] = [];
  for (const w of installed) {
    results.push(await checkWorkUpdate(w.workId));
  }
  return results;
}
