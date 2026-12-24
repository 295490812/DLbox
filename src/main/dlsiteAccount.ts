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
    return { loggedIn: false, displayName: '未登录', avatarUrl: '', points: undefined };
  }

  let displayName = 'DLsite 用户';
  let avatarUrl = '';
  let points: number | undefined;

  try {
    const [mypageHtml, pointRes] = await Promise.all([
      fetchAuthedHtml('https://www.dlsite.com/home/mypage'),
      session.defaultSession
        .fetch('https://www.dlsite.com/home/load/point', {
          credentials: 'include',
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
          }
        })
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => '')
    ]);

    if (pointRes) {
      try {
        const parsed = JSON.parse(pointRes) as Record<string, unknown>;
        const rawPt = parsed.point ?? parsed.user_point ?? parsed.total_point ?? parsed.points;
        if (rawPt !== undefined && !Number.isNaN(Number(rawPt))) {
          points = Number(rawPt);
        }
      } catch {
        const ptMatch = pointRes.match(/([0-9,]+)\s*pt/i);
        if (ptMatch?.[1]) {
          points = Number(ptMatch[1].replace(/,/g, ''));
        }
      }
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
        const htmlPtMatch =
          mypageHtml.match(/点数[\s\S]{0,60}?([0-9,]+)\s*(?:<[^>]+>\s*)*pt/i) ||
          mypageHtml.match(/class="[^"]*point[^"]*"[^>]*>\s*([0-9,]+)\s*(?:pt)?/i) ||
          mypageHtml.match(/"point"\s*:\s*(\d+)/i);
        if (htmlPtMatch?.[1]) {
          points = Number(htmlPtMatch[1].replace(/,/g, ''));
        }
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
