import { net, session } from 'electron';
import type { StoreFeedMode, StoreSite, StoreWorkItem } from '../shared/types';
import { getWork } from './db';
import { mapDlsiteTypeToWorkType } from './dlsite';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

interface ProductJsonItem {
  workno?: string;
  work_name?: string;
  maker_name?: string;
  work_type?: string;
  image_main?: { url?: string };
  genres?: { name?: string }[];
  price?: number;
  official_price?: number;
  intro_s?: string;
  update_date?: string;
  regist_date?: string;
}

const workCache = new Map<string, { item: StoreWorkItem; fetchedAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function buildFeedUrl(site: StoreSite, mode: StoreFeedMode, query?: string): string {
  const base = `https://www.dlsite.com/${site}`;
  if (mode === 'search' && query?.trim()) {
    return `${base}/fsr/=/keyword/${encodeURIComponent(query.trim())}/order/trend`;
  }
  if (mode === 'new') {
    return `${base}/new`;
  }
  if (mode === 'sale') {
    return `${base}/fsr/=/is_sale/1/order/trend`;
  }
  return `${base}/ranking/day`;
}

async function fetchSingleProduct(site: StoreSite, workId: string): Promise<StoreWorkItem | null> {
  const cacheKey = `${site}:${workId}`;
  const cached = workCache.get(cacheKey);
  const existing = getWork(workId);
  const isOwned = Boolean(existing?.isOwned || existing?.status === 'installed');

  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { ...cached.item, isOwned };
  }

  const apiUrl = `https://www.dlsite.com/${site}/api/=/product.json?workno=${workId}`;
  try {
    const apiRes = await net.fetch(apiUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
      }
    });
    if (!apiRes.ok) return null;
    const json = (await apiRes.json()) as ProductJsonItem[];
    if (!Array.isArray(json) || json.length === 0) return null;
    const p = json[0];
    if (!p?.work_name) return null;

    let coverUrl = p.image_main?.url || '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
    const price = Number(p.price || 0);
    const officialPrice = Number(p.official_price || price);
    const discountRate =
      officialPrice > price && officialPrice > 0
        ? Math.round(((officialPrice - price) / officialPrice) * 100)
        : 0;

    const item: StoreWorkItem = {
      workId,
      title: p.work_name,
      circleName: p.maker_name || '',
      workType: mapDlsiteTypeToWorkType(p.work_type || ''),
      dlsiteTypeCode: p.work_type || '',
      coverUrl,
      productUrl: `https://www.dlsite.com/${site}/work/=/product_id/${workId}.html`,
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
    return null;
  }
}

export async function fetchStoreFeed(
  site: StoreSite,
  mode: StoreFeedMode,
  query?: string
): Promise<StoreWorkItem[]> {
  if (site === 'maniax') {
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

  const url = buildFeedUrl(site, mode, query);
  const res = await net.fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
    }
  });
  if (!res.ok) {
    throw new Error(`商店加载失败 (HTTP ${res.status})`);
  }

  const html = await res.text();
  const idMatches = html.matchAll(/product_id\/([RVB]J\d{6,8})\.html/gi);
  const workIds: string[] = [];
  const seen = new Set<string>();
  for (const m of idMatches) {
    const id = m[1].toUpperCase();
    if (!seen.has(id)) {
      seen.add(id);
      workIds.push(id);
    }
    if (workIds.length >= 24) break;
  }

  if (workIds.length === 0) {
    return [];
  }

  // Fetch single product.json concurrently (concurrency = 6) because DLsite product.json only accepts 1 workno per request
  const itemMap = new Map<string, StoreWorkItem>();
  const concurrency = 6;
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
