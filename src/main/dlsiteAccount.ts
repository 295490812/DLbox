import { BrowserWindow, session } from 'electron';
import type { StoreSite, StoreWorkItem, UpgradeNotification, UserProfile } from '../shared/types';
import { getWork } from './db';
import { getLoginStatus } from './dlsite';
import { ensureAdultCookie, extractProductIdsFromHtml, hydrateWorkIds } from './store';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function fetchAuthedHtml(url: string): Promise<string> {
  const res = await session.defaultSession.fetch(url, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
    }
  });
  if (!res.ok) return '';
  return res.text();
}

function parsePointsFromText(text: string): number | undefined {
  if (!text) return undefined;
  const patterns = [
    /"(?:available_point|current_point|user_point|total_point|point)"\s*:\s*(\d+)/i,
    /(?:点数|ポイント|Points?)\s*[:：]?\s*(?:<[^>]+>\s*)*([0-9,]+)\s*(?:<[^>]+>\s*)*pt\b/i,
    /class="[^"]*point[^"]*"[^>]*>\s*([0-9,]+)\s*(?:<[^>]+>\s*)*(?:pt)?/i,
    /\b([0-9,]{1,9})\s*pt\b/i
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const n = Number(m[1].replace(/,/g, ''));
      if (!Number.isNaN(n)) return n;
    }
  }
  return undefined;
}

async function fetchProfileViaHiddenWindow(): Promise<{
  displayName?: string;
  avatarUrl?: string;
  points?: number;
}> {
  return new Promise((resolve) => {
    let settled = false;
    const win = new BrowserWindow({
      show: false,
      width: 1100,
      height: 800,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    const finish = (res: { displayName?: string; avatarUrl?: string; points?: number }) => {
      if (settled) return;
      settled = true;
      if (!win.isDestroyed()) win.destroy();
      resolve(res);
    };

    const timer = setTimeout(() => finish({}), 9000);

    win.webContents.on('did-finish-load', async () => {
      try {
        for (let attempt = 0; attempt < 8; attempt++) {
          if (settled || win.isDestroyed()) return;
          const result = (await win.webContents.executeJavaScript(`
            (() => {
              const text = (document.body && document.body.innerText) || '';
              let points = null;
              const m1 = text.match(/(?:点数|ポイント|Points?)\\s*[:：]?\\s*([0-9,]+)\\s*pt/i);
              const m2 = text.match(/([0-9,]+)\\s*pt\\b/i);
              const raw = (m1 && m1[1]) || (m2 && m2[1]);
              if (raw) points = Number(raw.replace(/,/g, ''));

              const nameEl = document.querySelector('[class*="account_name"], [class*="user_name"], [class*="nickname"], .user_name, .mypage_name');
              const displayName = nameEl ? (nameEl.textContent || '').trim() : '';
              const avatarEl = document.querySelector('img[class*="avatar"], img[class*="user_icon"], img[class*="account_icon"]');
              const avatarUrl = avatarEl ? (avatarEl.getAttribute('src') || '') : '';
              return { points, displayName, avatarUrl };
            })()
          `)) as { points: number | null; displayName: string; avatarUrl: string };

          if (result && (result.points !== null || result.displayName)) {
            clearTimeout(timer);
            finish({
              points: result.points !== null ? result.points : undefined,
              displayName: result.displayName || undefined,
              avatarUrl: result.avatarUrl
                ? result.avatarUrl.startsWith('//')
                  ? `https:${result.avatarUrl}`
                  : result.avatarUrl
                : undefined
            });
            return;
          }
          await new Promise((r) => setTimeout(r, 450));
        }
        clearTimeout(timer);
        finish({});
      } catch {
        clearTimeout(timer);
        finish({});
      }
    });

    win.webContents.on('did-fail-load', () => {
      clearTimeout(timer);
      finish({});
    });

    void win.loadURL('https://www.dlsite.com/home/mypage');
  });
}

export async function getUserProfile(): Promise<UserProfile> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { loggedIn: false, displayName: '未登录', avatarUrl: '', points: undefined };
  }

  let displayName = 'DLsite 用户';
  let avatarUrl = '';
  let points: number | undefined;

  try {
    const [mypageHtml, pointHtml] = await Promise.all([
      fetchAuthedHtml('https://www.dlsite.com/home/mypage'),
      fetchAuthedHtml('https://www.dlsite.com/home/mypage/point')
    ]);

    if (pointHtml) {
      points = parsePointsFromText(pointHtml);
    }

    if (mypageHtml) {
      const nameMatch =
        mypageHtml.match(
          /class="[^"]*(?:account_name|user_name|mypage_name|nickname)[^"]*"[^>]*>([^<]{1,40})</i
        ) ||
        mypageHtml.match(/"customer_id"\s*:\s*"([^"]{1,40})"/i) ||
        mypageHtml.match(/欢迎[，,\s]*([^<\n]{1,30})/) ||
        mypageHtml.match(/([^\s<>]{1,30})さん/);

      if (nameMatch?.[1]) {
        const cleaned = nameMatch[1].replace(/\s+/g, ' ').trim();
        if (cleaned) displayName = cleaned;
      }

      const avatarMatch = mypageHtml.match(
        /class="[^"]*(?:avatar|user_icon|account_icon)[^"]*"[^>]*src="([^"]+)"/i
      );
      if (avatarMatch?.[1]) {
        avatarUrl = avatarMatch[1].startsWith('//') ? `https:${avatarMatch[1]}` : avatarMatch[1];
      }

      if (points === undefined) {
        points = parsePointsFromText(mypageHtml);
      }
    }

    // Fallback to hidden BrowserWindow if points are rendered client-side via Vue/JS
    if (points === undefined) {
      const domProfile = await fetchProfileViaHiddenWindow();
      if (domProfile.points !== undefined) points = domProfile.points;
      if (displayName === 'DLsite 用户' && domProfile.displayName) {
        displayName = domProfile.displayName;
      }
      if (!avatarUrl && domProfile.avatarUrl) {
        avatarUrl = domProfile.avatarUrl;
      }
    }
  } catch {
    // Keep fallback profile
  }

  return { loggedIn: true, displayName, avatarUrl, points };
}

export async function fetchUpgradeNotifications(): Promise<UpgradeNotification[]> {
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/home/mypage/upgrade',
    'https://www.dlsite.com/maniax/mypage/upgrade'
  ];

  const seen = new Set<string>();
  const orderedIds: string[] = [];

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      for (const id of extractProductIdsFromHtml(html, 30)) {
        if (!seen.has(id)) {
          seen.add(id);
          orderedIds.push(id);
        }
      }
    } catch {
      // Ignore
    }
  }

  if (orderedIds.length === 0) return [];
  const hydrated = await hydrateWorkIds(orderedIds.slice(0, 20), 'maniax', 6);

  return hydrated.map((item) => {
    const local = getWork(item.workId);
    return {
      workId: item.workId,
      title: item.title,
      circleName: item.circleName,
      coverUrl: item.coverUrl,
      productUrl: item.productUrl,
      updatedAt: item.remoteUpdatedAt,
      isInstalled: Boolean(local?.status === 'installed')
    };
  });
}

export async function fetchWishlist(): Promise<StoreWorkItem[]> {
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/maniax/mypage/wishlist',
    'https://www.dlsite.com/home/mypage/wishlist'
  ];

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      for (const id of extractProductIdsFromHtml(html, 40)) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    } catch {
      // Ignore
    }
  }

  return hydrateWorkIds(ids.slice(0, 30), 'maniax', 6);
}

export async function fetchCart(): Promise<StoreWorkItem[]> {
  await ensureAdultCookie();
  const urls = [
    'https://www.dlsite.com/maniax/cart',
    'https://www.dlsite.com/home/cart'
  ];

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const url of urls) {
    try {
      const html = await fetchAuthedHtml(url);
      if (!html) continue;
      for (const id of extractProductIdsFromHtml(html, 30)) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    } catch {
      // Ignore
    }
  }

  return hydrateWorkIds(ids.slice(0, 30), 'maniax', 6);
}

export async function addToCart(
  workId: string,
  site: StoreSite = 'maniax'
): Promise<{ ok: boolean; message: string }> {
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  const url = `https://www.dlsite.com/${site}/cart/=/mode/cart_in/product_id/${id}`;
  try {
    const res = await session.defaultSession.fetch(url, {
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
      }
    });
    if (res.ok) {
      return { ok: true, message: `已将 ${id} 加入购物车` };
    }
    return { ok: false, message: `加入购物车失败 (HTTP ${res.status})` };
  } catch (err) {
    return {
      ok: false,
      message: `加入购物车失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

export async function addToWishlist(
  workId: string,
  site: StoreSite = 'maniax'
): Promise<{ ok: boolean; message: string }> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { ok: false, message: '请先登录 DLsite 账号后再收藏作品' };
  }
  await ensureAdultCookie();
  const id = workId.toUpperCase();
  const url = `https://www.dlsite.com/${site}/mypage/wishlist/=/product_id/${id}.html`;
  try {
    const res = await session.defaultSession.fetch(url, {
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
      }
    });
    if (res.ok && !res.url.includes('/regist/user') && !res.url.includes('login.dlsite.com')) {
      return { ok: true, message: `已收藏 ${id}` };
    }
    return { ok: false, message: '收藏失败，请确认登录状态有效' };
  } catch (err) {
    return {
      ok: false,
      message: `收藏失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}
