import { session } from 'electron';
import type {
  AppLocale,
  StoreFeedMode,
  StoreFloor,
  StoreHomeData,
  StoreSearchFilters,
  StoreSite,
  StoreWorkItem
} from '../shared/types';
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
  locale_price?: Record<string, number>;
  locale_official_price?: Record<string, number>;
  intro_s?: string;
  update_date?: string;
  regist_date?: string;
}

interface InfoAjaxEntry {
  dl_count?: number;
  rate_average_2dp?: number;
  rate_count?: number;
  review_count?: number;
  price?: number;
  official_price?: number;
  discount_rate?: number;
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

export function resolveFloorSlug(site: StoreSite, floor: StoreFloor = 'doujin'): string {
  if (floor === 'pro') return site === 'maniax' ? 'pro' : 'soft';
  if (floor === 'appx') return site === 'maniax' ? 'appx' : 'app';
  if (floor === 'ai') return site === 'maniax' ? 'ai' : 'home';
  return site;
}

function mapScopeToCategory(scope?: StoreSearchFilters['scope']): string {
  switch (scope) {
    case 'game':
      return 'game';
    case 'video':
      return 'movie';
    case 'voice':
      return 'audio';
    case 'comic':
      return 'manga';
    case 'cg':
      return 'illust';
    case 'tool':
      return 'etc';
    default:
      return '';
  }
}

function buildFeedUrl(
  site: StoreSite,
  mode: StoreFeedMode,
  query?: string,
  filters?: StoreSearchFilters
): string {
  const floor = filters?.floor || 'doujin';
  const slug = resolveFloorSlug(site, floor);
  const base = `https://www.dlsite.com/${slug}`;
  const page = filters?.page && filters.page > 1 ? filters.page : 1;
  const order = filters?.order || 'trend';

  const hasCustomFilter = Boolean(
    filters?.isSale ||
      filters?.cnOnly ||
      (filters?.aiFilter && filters.aiFilter !== 'all') ||
      (filters?.scope && filters.scope !== 'all') ||
      (filters?.priceMin && filters.priceMin > 0) ||
      (filters?.priceMax && filters.priceMax > 0) ||
      (filters?.order && filters.order !== 'trend') ||
      page > 1
  );

  // Fast direct routes for page 1 with no extra filters
  if (!hasCustomFilter && floor !== 'voice' && floor !== 'tool' && floor !== 'netgame') {
    if (mode === 'ranking') return `${base}/ranking/day`;
    if (mode === 'new' || mode === 'calendar') return `${base}/new`;
    if (mode === 'announce') return `${base}/announce/list`;
  }

  // Build DLsite FSR query segments
  const segs: string[] = [];

  if (query?.trim()) {
    segs.push(`keyword/${encodeURIComponent(query.trim())}`);
  }

  // Category filter from mode, scope, or floor
  let cat = mapScopeToCategory(filters?.scope);
  if (!cat) {
    if (mode === 'game' || floor === 'netgame') cat = 'game';
    else if (mode === 'video') cat = 'movie';
    else if (mode === 'voice' || floor === 'voice') cat = 'audio';
    else if (mode === 'comic') cat = 'manga';
    else if (mode === 'cg') cat = 'illust';
    else if (floor === 'tool') cat = 'etc';
  }
  if (cat) {
    segs.push(`work_type_category%5B0%5D/${cat}`);
  }

  if (mode === 'sale' || filters?.isSale) {
    segs.push('is_sale/1');
  }

  if (mode === 'announce') {
    segs.push('is_reserve/1');
  }

  let optIdx = 0;
  if (mode === 'cn' || filters?.cnOnly) {
    segs.push(`options%5B${optIdx++}%5D/CHI_HANS`);
  }
  if ((floor === 'ai' && slug === 'home') || filters?.aiFilter === 'only_ai') {
    segs.push(`options%5B${optIdx++}%5D/AIP`);
  }
  if (filters?.aiFilter === 'exclude_ai') {
    segs.push('without_ai/1');
  }

  if (filters?.priceMin && filters.priceMin > 0) {
    segs.push(`price_low/${Math.floor(filters.priceMin)}`);
  }
  if (filters?.priceMax && filters.priceMax > 0) {
    segs.push(`price_high/${Math.floor(filters.priceMax)}`);
  }

  const effectiveOrder =
    mode === 'new' || mode === 'calendar' || mode === 'announce'
      ? filters?.order || 'release_d'
      : mode === 'ranking'
        ? filters?.order || 'dl_d'
        : order;
  segs.push(`order/${effectiveOrder}`);

  if (page > 1) {
    segs.push(`page/${page}`);
  }

  return `${base}/fsr/=/${segs.join('/')}`;
}

export async function fetchSingleProduct(
  site: StoreSite,
  workId: string,
  floorSlug?: string
): Promise<StoreWorkItem | null> {
  const id = workId.toUpperCase();
  const cacheKey = `${floorSlug || site}:${id}`;
  const cached = workCache.get(cacheKey);
  const existing = getWork(id);
  const isOwned = Boolean(existing?.isOwned || existing?.status === 'installed');

  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { ...cached.item, isOwned };
  }

  const candidates = new Set<string>();
  if (floorSlug) candidates.add(floorSlug);
  if (id.startsWith('VJ')) {
    candidates.add(site === 'maniax' ? 'pro' : 'soft');
    candidates.add('pro');
    candidates.add('soft');
  }
  candidates.add(site);
  candidates.add(site === 'maniax' ? 'home' : 'maniax');
  candidates.add('ai');

  for (const s of candidates) {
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
      const priceCny = Number(p.locale_price?.zh_CN || 0) || undefined;
      const officialPriceCny = Number(p.locale_official_price?.zh_CN || 0) || undefined;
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
        priceCny,
        officialPriceCny,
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
      // Try next floor candidate
    }
  }

  return null;
}

async function fetchBatchInfoAjax(
  workIds: string[],
  slug: string
): Promise<Record<string, InfoAjaxEntry>> {
  if (workIds.length === 0) return {};
  try {
    const url = `https://www.dlsite.com/${slug}/product/info/ajax?product_id=${workIds.join(',')}`;
    const res = await session.defaultSession.fetch(url, {
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': getAcceptLanguageHeader()
      }
    });
    if (!res.ok) return {};
    const json = (await res.json()) as Record<string, InfoAjaxEntry>;
    return json && typeof json === 'object' ? json : {};
  } catch {
    return {};
  }
}

export async function hydrateWorkIds(
  workIds: string[],
  site: StoreSite = 'maniax',
  concurrency = 8,
  floorSlug?: string
): Promise<StoreWorkItem[]> {
  if (workIds.length === 0) return [];
  const itemMap = new Map<string, StoreWorkItem>();
  let cursor = 0;

  const worker = async () => {
    while (cursor < workIds.length) {
      const idx = cursor++;
      const id = workIds[idx];
      const item = await fetchSingleProduct(site, id, floorSlug);
      if (item) {
        itemMap.set(id, item);
      }
    }
  };

  const [, statsMap] = await Promise.all([
    Promise.all(Array.from({ length: Math.min(concurrency, workIds.length) }, () => worker())),
    fetchBatchInfoAjax(workIds, floorSlug || site)
  ]);

  return workIds
    .map((id) => {
      const base = itemMap.get(id);
      if (!base) return null;
      const stat = statsMap[id];
      if (!stat) return base;
      const nextDiscount =
        typeof stat.discount_rate === 'number' && stat.discount_rate > 0
          ? stat.discount_rate
          : base.discountRate;
      return {
        ...base,
        discountRate: nextDiscount,
        dlCount: typeof stat.dl_count === 'number' ? stat.dl_count : base.dlCount,
        rateAverage:
          typeof stat.rate_average_2dp === 'number' ? stat.rate_average_2dp : base.rateAverage,
        rateCount: typeof stat.rate_count === 'number' ? stat.rate_count : base.rateCount,
        reviewCount: typeof stat.review_count === 'number' ? stat.review_count : base.reviewCount
      };
    })
    .filter((x): x is StoreWorkItem => Boolean(x));
}

export function extractProductIdsFromHtml(html: string, limit = 30): string[] {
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
  filters?: StoreSearchFilters,
  limit = 30
): Promise<StoreWorkItem[]> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }

  const floorSlug = resolveFloorSlug(site, filters?.floor || 'doujin');
  const url = buildFeedUrl(site, mode, query, filters);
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
    return [];
  }

  const items = await hydrateWorkIds(workIds, site, 8, floorSlug);
  return items;
}

export async function fetchStoreHome(
  site: StoreSite,
  floor: StoreFloor = 'doujin'
): Promise<StoreHomeData> {
  const baseFilters: StoreSearchFilters = { floor };
  const [ranking, newest, sale] = await Promise.all([
    fetchStoreFeed(site, 'ranking', undefined, baseFilters, 12).catch(() => []),
    fetchStoreFeed(site, 'new', undefined, baseFilters, 12).catch(() => []),
    fetchStoreFeed(site, 'sale', undefined, baseFilters, 12).catch(() => [])
  ]);
  return { ranking, newest, sale };
}
