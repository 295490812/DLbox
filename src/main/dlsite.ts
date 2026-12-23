import { net, session } from 'electron';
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

  // Authoritative check: request mypage with manual redirect; guests get 302 to login.dlsite.com
  try {
    const res = await net.fetch('https://www.dlsite.com/maniax/mypage', {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
      }
    });
    const location = res.headers.get('location') || '';
    const isRedirectToLogin =
      (res.status >= 300 && res.status < 400 && location.includes('login.dlsite.com')) ||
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
  const cookies = await session.defaultSession.cookies.get({ domain: 'dlsite.com' });
  for (const c of cookies) {
    const domain = c.domain?.startsWith('.') ? c.domain.slice(1) : c.domain || 'www.dlsite.com';
    const url = `https://${domain}${c.path || '/'}`;
    await session.defaultSession.cookies.remove(url, c.name).catch(() => {});
  }
  return { ok: true };
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

export async function loginWithPassword(loginId: string, password: string): Promise<LoginResult> {
  const id = loginId.trim();
  if (!id || !password) {
    return { ok: false, message: '请输入登录 ID 和密码' };
  }

  try {
    // 1. GET login page to initialize Laravel session cookies and extract CSRF _token
    const getRes = await net.fetch('https://login.dlsite.com/login', {
      method: 'GET',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
      }
    });
    const loginHtml = await getRes.text();
    const tokenMatch =
      loginHtml.match(/name="_token"\s+value="([^"]+)"/i) ||
      loginHtml.match(/name="csrf-token"\s+content="([^"]+)"/i);

    if (!tokenMatch?.[1]) {
      return {
        ok: false,
        message: '无法获取登录令牌（请确认本地代理已开启且能正常访问 DLsite）'
      };
    }

    const token = tokenMatch[1];
    const formBody = new URLSearchParams({
      _token: token,
      login_id: id,
      password
    });

    // 2. POST credentials directly via Electron's defaultSession (cookies persist automatically)
    const postRes = await net.fetch('https://login.dlsite.com/login', {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8',
        Origin: 'https://login.dlsite.com',
        Referer: 'https://login.dlsite.com/login'
      },
      body: formBody.toString()
    });

    const finalUrl = postRes.url || '';
    const postHtml = await postRes.text();

    // 3. Verify authoritative login session
    const status = await getLoginStatus();
    if (status.loggedIn) {
      return { ok: true, message: '登录成功' };
    }

    // Check if DLsite redirected to 2FA / device verification / CAPTCHA
    if (
      finalUrl.includes('verify') ||
      finalUrl.includes('challenge') ||
      finalUrl.includes('two-factor') ||
      /recaptcha|turnstile|認証コード|確認コード|二段階/i.test(postHtml)
    ) {
      return {
        ok: false,
        needsVerification: true,
        verificationUrl: finalUrl || 'https://login.dlsite.com/login',
        message: 'DLsite 需要完成安全验证，正在打开验证窗口...'
      };
    }

    // Try extracting inline error text from DLsite's error block
    const errMatch = postHtml.match(/class="[^"]*(?:error|alert)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p|li|span)>/i);
    const cleanedErr = errMatch
      ? errMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
      : '';

    return {
      ok: false,
      message: cleanedErr || '登录失败：请检查登录 ID 或密码是否正确'
    };
  } catch (err) {
    return {
      ok: false,
      message: `网络请求失败（请检查代理 127.0.0.1:7890 是否已开启）：${err instanceof Error ? err.message : String(err)}`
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
