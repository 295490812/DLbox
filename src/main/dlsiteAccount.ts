import { session } from 'electron';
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

export async function getUserProfile(): Promise<UserProfile> {
  const status = await getLoginStatus();
  if (!status.loggedIn) {
    return { loggedIn: false, displayName: '未登录', avatarUrl: '' };
  }

  let displayName = 'DLsite 用户';
  let avatarUrl = '';

  try {
    const html = await fetchAuthedHtml('https://www.dlsite.com/home/mypage');
    const nameMatch =
      html.match(/class="[^"]*(?:account_name|user_name|mypage_name|nickname)[^"]*"[^>]*>([^<]{1,40})</i) ||
      html.match(/"customer_id"\s*:\s*"([^"]{1,40})"/i) ||
      html.match(/欢迎[，,\s]*([^<\n]{1,30})/) ||
      html.match(/([^\s<>]{1,30})さん/);

    if (nameMatch?.[1]) {
      const cleaned = nameMatch[1].replace(/\s+/g, ' ').trim();
      if (cleaned) displayName = cleaned;
    }

    const avatarMatch = html.match(/class="[^"]*(?:avatar|user_icon|account_icon)[^"]*"[^>]*src="([^"]+)"/i);
    if (avatarMatch?.[1]) {
      avatarUrl = avatarMatch[1].startsWith('//') ? `https:${avatarMatch[1]}` : avatarMatch[1];
    }
  } catch {
    // Keep fallback name
  }

  return { loggedIn: true, displayName, avatarUrl };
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
