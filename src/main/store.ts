import { session } from 'electron';
import type { AppLocale, StoreFeedMode, StoreHomeData, StoreSite, StoreWorkItem } from '../shared/types';
import { getSettings, getWork } from './db';
import { mapDlsiteTypeToWorkType } from './dlsite';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

export function getAcceptLanguageHeader(locale?: AppLocale): string {
  const loc = locale || getSettings().locale || 'zh-cn';
  if (loc === 'zh-tw') return 'zh-TW,zh;q=0.9,ja;q=0.8';
  if (loc === 'ja-jp') return 'ja-JP,ja;q=0.9,en;q=0.8';
  if (loc === 'en-us') return 'en-US,en;q=0.9,ja;q=0.8';
  return 'zh-CN,zh;q=0.9,ja;q=0.8';
}

interface ProductJsonItem {
  workno?: string;
  work_name?: string;
  maker_name?: string;
  work_type?: string;
  image_main?: { url?: string };
  image_samples?: { url?: string }[];
  genres?: { name?: string }[];
  price?: number;
  official_price?: number;
  intro_s?: string;
  update_date?: string;
  regist_date?: string;
}

const workCache = new Map<string, { item: StoreWorkItem; fetchedAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export function clearStoreCache(): void {
  workCache.clear();
}

export async function ensureAdultCookie(): Promise<void> {
  await session.defaultSession.cookies
    .set({
      url: 'https://www.dlsite.com',
      name: 'adultchecked',
      value: '1',
      domain: '.dlsite.com',
      path: '/'
    })
    .catch(() => {});
}

function buildFeedUrl(site: StoreSite, mode: StoreFeedMode, query?: string): string {
  const base = `https://www.dlsite.com/${site}`;
  if (mode === 'search' && query?.trim()) {
    return `${base}/fsr/=/keyword/${encodeURIComponent(query.trim())}/order/trend`;
  }
  if (mode === 'new') return `${base}/new`;
  if (mode === 'sale') return `${base}/fsr/=/is_sale/1/order/trend`;
  if (mode === 'game') return `${base}/fsr/=/work_type_category%5B0%5D/game/order/trend`;
  if (mode === 'voice') return `${base}/fsr/=/work_type_category%5B0%5D/audio/order/trend`;
  if (mode === 'comic') return `${base}/fsr/=/work_type_category%5B0%5D/manga/order/trend`;
  if (mode === 'cg') return `${base}/fsr/=/work_type_category%5B0%5D/illust/order/trend`;
  if (mode === 'cn') return `${base}/fsr/=/options%5B0%5D/CHI_HANS/order/trend`;
  return `${base}/ranking/day`;
}

export async function fetchSingleProduct(
  site: StoreSite,
  workId: string
): Promise<StoreWorkItem | null> {
  const id = workId.toUpperCase();
  const cacheKey = `${site}:${id}`;
  const cached = workCache.get(cacheKey);
  const existing = getWork(id);
  const isOwned = Boolean(existing?.isOwned || existing?.status === 'installed');

  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { ...cached.item, isOwned };
  }

  const sitesToTry: StoreSite[] = site === 'maniax' ? ['maniax', 'home'] : ['home', 'maniax'];

  for (const s of sitesToTry) {
    const apiUrl = `https://www.dlsite.com/${s}/api/=/product.json?workno=${id}`;
    try {
      const apiRes = await session.defaultSession.fetch(apiUrl, {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      });
      if (!apiRes.ok) continue;
      const json = (await apiRes.json()) as ProductJsonItem[];
      if (!Array.isArray(json) || json.length === 0) continue;
      const p = json[0];
      if (!p?.work_name) continue;

      let coverUrl = p.image_main?.url || '';
      if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;

      const sampleImages = Array.isArray(p.image_samples)
        ? p.image_samples
            .map((img) => img?.url || '')
            .filter(Boolean)
            .map((u) => (u.startsWith('//') ? `https:${u}` : u))
            .slice(0, 8)
        : [];

      const price = Number(p.price || 0);
      const officialPrice = Number(p.official_price || price);
      const discountRate =
        officialPrice > price && officialPrice > 0
          ? Math.round(((officialPrice - price) / officialPrice) * 100)
          : 0;

      const item: StoreWorkItem = {
        workId: id,
        title: p.work_name,
        circleName: p.maker_name || '',
        workType: mapDlsiteTypeToWorkType(p.work_type || ''),
        dlsiteTypeCode: p.work_type || '',
        coverUrl,
        sampleImages,
        productUrl: `https://www.dlsite.com/${s}/work/=/product_id/${id}.html`,
        price,
        officialPrice,
        discountRate,
        tags: Array.isArray(p.genres)
          ? p.genres.map((g) => g.name).filter((n): n is string => Boolean(n))
          : [],
        summary: (p.intro_s || '').replace(/<[^>]+>/g, '').trim(),
        remoteUpdatedAt: p.update_date || p.regist_date || '',
        isOwned
      };

      workCache.set(cacheKey, { item, fetchedAt: Date.now() });
      return item;
    } catch {
      // Try fallback site
    }
  }

  return null;
}

export async function hydrateWorkIds(
  workIds: string[],
  site: StoreSite = 'maniax',
  concurrency = 6
): Promise<StoreWorkItem[]> {
  if (workIds.length === 0) return [];
  const itemMap = new Map<string, StoreWorkItem>();
  let cursor = 0;

  const worker = async () => {
    while (cursor < workIds.length) {
      const idx = cursor++;
      const id = workIds[idx];
      const item = await fetchSingleProduct(site, id);
      if (item) {
        itemMap.set(id, item);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, workIds.length) }, () => worker()));
  return workIds.map((id) => itemMap.get(id)).filter((x): x is StoreWorkItem => Boolean(x));
}

export function extractProductIdsFromHtml(html: string, limit = 24): string[] {
  const workIds: string[] = [];
  const seen = new Set<string>();

  const patterns = [
    /product_id\/([RVB]J\d{6,8})\.html/gi,
    /data-product_id=["']([RVB]J\d{6,8})["']/gi,
    /data-workno=["']([RVB]J\d{6,8})["']/gi
  ];

  for (const re of patterns) {
    for (const m of html.matchAll(re)) {
      const id = m[1].toUpperCase();
      if (!seen.has(id)) {
        seen.add(id);
        workIds.push(id);
      }
      if (workIds.length >= limit) return workIds;
    }
  }

  return workIds;
}

export async function fetchStoreFeed(
  site: StoreSite,
  mode: StoreFeedMode,
  query?: string,
  limit = 24
): Promise<StoreWorkItem[]> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }

  const url = buildFeedUrl(site, mode, query);
  const res = await session.defaultSession.fetch(url, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    throw new Error(`商店加载失败 (HTTP ${res.status})`);
  }

  const html = await res.text();
  const workIds = extractProductIdsFromHtml(html, limit);

  if (workIds.length === 0) {
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].trim() : '无标题';
    throw new Error(`页面未解析到作品编号 (标题: ${pageTitle})`);
  }

  const items = await hydrateWorkIds(workIds, site, 6);
  if (items.length === 0) {
    throw new Error(`已发现 ${workIds.length} 部作品，但拉取详情接口失败，请检查本地代理连接`);
  }

  return items;
}

export async function fetchStoreHome(site: StoreSite): Promise<StoreHomeData> {
  const [ranking, newest, sale] = await Promise.all([
    fetchStoreFeed(site, 'ranking', undefined, 10).catch(() => []),
    fetchStoreFeed(site, 'new', undefined, 8).catch(() => []),
    fetchStoreFeed(site, 'sale', undefined, 8).catch(() => [])
  ]);
  return { ranking, newest, sale };
}
