import { BrowserWindow, net, session } from 'electron';
import type { LoginResult, LoginStatus, UpdateCheckResult, WorkRecord, WorkType } from '../shared/types';
import { getWork, listWorks, upsertWork } from './db';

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
  if (['SOU', 'MUS', 'MOV'].includes(upper)) {
    return 'voice';
  }
  if (['MNG', 'SCM', 'NRE'].includes(upper)) {
    return 'comic';
  }
  if (['ICG'].includes(upper)) {
    return 'cg';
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

  // Primary authoritative check: DLsite member status JSON
  try {
    const msRes = await session.defaultSession.fetch('https://www.dlsite.com/maniax/load/member/status', {
      method: 'GET',
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://www.dlsite.com/maniax/'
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
      if (data && data.login_id === null && data.customer_id === null) {
        return {
          loggedIn: false,
          cookieCount: cookies.length,
          message: '未登录，请先登录你的 DLsite 账号'
        };
      }
    }
  } catch {
    // Fall through to mypage redirect check
  }

  // Secondary authoritative check: request mypage with manual redirect
  // Guests get 302 to login.dlsite.com or /regist/user
  try {
    const res = await net.fetch('https://www.dlsite.com/maniax/mypage', {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': BROWSER_UA
      }
    });
    const location = res.headers.get('location') || '';
    const isRedirectToLogin =
      (res.status >= 300 &&
        res.status < 400 &&
        (location.includes('login.dlsite.com') || location.includes('/regist/user'))) ||
      res.status === 401 ||
      res.status === 403;

    if (res.status === 200 && !isRedirectToLogin) {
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
    remoteUpdatedAt
  };
}

/**
 * Syncs owned works from DLsite using the logged-in Electron session cookies.
 */
export async function syncOwnedLibrary(): Promise<{ added: number; updated: number; total: number; message: string }> {
  const login = await getLoginStatus();
  if (!login.loggedIn) {
    return {
      added: 0,
      updated: 0,
      total: 0,
      message: '尚未登录 DLsite，请先在「商店」页面登录账号后再同步已购库'
    };
  }

  const candidateUrls = [
    'https://www.dlsite.com/maniax/load/bought/product',
    'https://www.dlsite.com/home/load/bought/product',
    'https://www.dlsite.com/maniax/mypage/userbuy'
  ];

  const foundIds = new Set<string>();

  for (const url of candidateUrls) {
    try {
      const res = await net.fetch(url, {
        headers: {
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      if (!res.ok) continue;
      const text = await res.text();
      const matches = text.matchAll(/\b([RVB]J\d{6,8})\b/gi);
      for (const m of matches) {
        foundIds.add(m[1].toUpperCase());
      }
    } catch {
      // Ignore individual endpoint failures
    }
  }

  if (foundIds.size === 0) {
    return {
      added: 0,
      updated: 0,
      total: 0,
      message: '未从当前登录态获取到已购作品（可先在商店页点开「我的已购」页面确认登录状态）'
    };
  }

  let added = 0;
  let updated = 0;

  for (const id of foundIds) {
    const existing = getWork(id);
    const meta = await fetchWorkMetadata(id);
    const hasUpdate =
      Boolean(existing?.status === 'installed') &&
      Boolean(meta.remoteUpdatedAt) &&
      Boolean(existing?.installedVersion) &&
      meta.remoteUpdatedAt !== existing?.installedVersion;

    upsertWork({
      ...meta,
      workId: id,
      isOwned: true,
      hasUpdate
    });

    if (existing) updated += 1;
    else added += 1;
  }

  return {
    added,
    updated,
    total: foundIds.size,
    message: `同步完成：共发现 ${foundIds.size} 部已购作品（新增 ${added}，更新 ${updated}）`
  };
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
