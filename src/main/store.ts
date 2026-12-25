import { session } from 'electron';
import type {
  AppLocale,
  DlcDiscoveryResult,
  StoreCampaignBanner,
  StoreCampaignPageData,
  StoreCircleProfile,
  StoreFeedMode,
  StoreFloor,
  StoreGenreGroup,
  StoreGenreItem,
  StoreHomeData,
  StoreSearchFilters,
  StoreSite,
  StoreSortOrder,
  StoreWorkContentSection,
  StoreWorkDetail,
  StoreWorkItem,
  StoreWorkReview,
  StoreWorkSpecRow,
  StoreWorkUpdateEntry,
  UnownedDlcRecord
} from '../shared/types';
import { getDiscoveredDlcs, getSettings, getWork, listWorks, saveDiscoveredDlcs, upsertWork } from './db';
import { mapDlsiteTypeToWorkType } from './dlsite';
import { extractDlcBasePrefix, isDlcOrPatchTitle } from './localMedia';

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
  maker_id?: string;
  maker_name?: string;
  site_id?: string;
  bulkbuy_key?: string | null;
  bulkbuy_title?: string | null;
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
  translation_info?: {
    is_child?: boolean;
    original_workno?: string | null;
    lang?: string | null;
  };
}

export interface InfoAjaxEntry {
  work_name?: string;
  work_image?: string;
  maker_id?: string;
  title_id?: string;
  site_id?: string;
  work_type?: string;
  dl_count?: number;
  rate_average_2dp?: number;
  rate_count?: number;
  review_count?: number;
  price?: number;
  official_price?: number;
  discount_rate?: number;
  locale_price?: Record<string, number>;
  locale_official_price?: Record<string, number>;
  translation_info?: {
    is_child?: boolean;
    original_workno?: string | null;
    lang?: string | null;
  };
}

const workCache = new Map<string, { item: StoreWorkItem; fetchedAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;
let rateLimitedUntil = 0;

export function clearStoreCache(): void {
  workCache.clear();
  campaignBannerCache.clear();
  rateLimitedUntil = 0;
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
      (filters?.discountRate && filters.discountRate !== 'none') ||
      filters?.discountEndSoon ||
      filters?.priceBand ||
      (filters?.workTypes && filters.workTypes.length > 0) ||
      (filters?.genres && filters.genres.length > 0) ||
      (filters?.workCategories && filters.workCategories.length > 0) ||
      (filters?.ageCategories && filters.ageCategories.length > 0) ||
      (filters?.options && filters.options.length > 0) ||
      (filters?.languages && filters.languages.length > 0) ||
      (filters?.perPage && filters.perPage !== 30) ||
      filters?.excludeAi ||
      filters?.excludePartialAi ||
      filters?.releaseTerm ||
      filters?.salesStatus ||
      filters?.cnOnly ||
      (filters?.aiFilter && filters.aiFilter !== 'all') ||
      (filters?.scope && filters.scope !== 'all') ||
      (filters?.priceMin && filters.priceMin > 0) ||
      (filters?.priceMax && filters.priceMax > 0) ||
      (filters?.order && filters.order !== 'trend') ||
      page > 1
  );

  // Fast direct routes for page 1 with no extra filters
  if (
    !hasCustomFilter &&
    floor !== 'voice' &&
    floor !== 'tool' &&
    floor !== 'netgame' &&
    !(floor === 'ai' && slug === 'home')
  ) {
    if (mode === 'ranking') return `${base}/ranking/day`;
    if (mode === 'new' || mode === 'calendar') return `${base}/new`;
    if (mode === 'announce') return `${base}/announce/list`;
  }

  // Build DLsite FSR query segments
  const segs: string[] = [];

  const keywordParts: string[] = [];
  if (query?.trim()) {
    keywordParts.push(query.trim());
  }

  // Genres: numeric 3-digit DLsite genre IDs use genre[i]/NNN; free text appends to keyword
  if (filters?.genres && filters.genres.length > 0) {
    let gIdx = 0;
    for (const g of filters.genres) {
      const trimmed = g.trim();
      if (!trimmed) continue;
      if (/^\d{3,4}$/.test(trimmed)) {
        segs.push(`genre%5B${gIdx++}%5D/${trimmed}`);
      } else {
        keywordParts.push(trimmed);
      }
    }
  }

  if (keywordParts.length > 0) {
    segs.push(`keyword/${encodeURIComponent(keywordParts.join(' '))}`);
  }

  // Category or specific work_type filter from explicit workTypes, mode, scope, or floor
  const WORK_TYPE_MODES: Partial<Record<StoreFeedMode, string>> = {
    adv: 'ADV',
    rpg: 'RPG',
    sln: 'SLN',
    act: 'ACN',
    other_game: 'ETC',
    music: 'MUS',
    material: 'IMT',
    sound_material: 'AMT',
    software: 'TOL'
  };

  if (filters?.workTypes && filters.workTypes.length > 0) {
    filters.workTypes.forEach((wt, i) => {
      segs.push(`work_type%5B${i}%5D/${encodeURIComponent(wt)}`);
    });
  } else {
    const specificWorkType = WORK_TYPE_MODES[mode];
    if (specificWorkType) {
      segs.push(`work_type%5B0%5D/${specificWorkType}`);
    } else if (mode === 'indie') {
      segs.push('work_type_category%5B0%5D/game');
    } else if (filters?.scope === 'tool' || (floor === 'tool' && (!filters?.scope || filters.scope === 'all'))) {
      segs.push('work_type%5B0%5D/TOL');
      segs.push('work_type%5B1%5D/IMT');
      segs.push('work_type%5B2%5D/AMT');
    } else {
      let cat = mapScopeToCategory(filters?.scope);
      if (!cat) {
        if (mode === 'game' || floor === 'netgame') cat = 'game';
        else if (mode === 'video') cat = 'movie';
        else if (mode === 'voice' || floor === 'voice') cat = 'audio';
        else if (mode === 'comic') cat = 'manga';
        else if (mode === 'cg') cat = 'illust';
      }
      if (cat) {
        segs.push(`work_type_category%5B0%5D/${cat}`);
      }
    }
  }

  // Work categories (对象作品: 同人作品 / PC软件 / 手机游戏 / AI生成)
  let hasAiCategory = false;
  if (filters?.workCategories && filters.workCategories.length > 0) {
    let wcIdx = 0;
    for (const wc of filters.workCategories) {
      if (wc === 'ai') {
        hasAiCategory = true;
      } else {
        segs.push(`work_category%5B${wcIdx++}%5D/${wc}`);
      }
    }
  }

  // Discount conditions (折扣条件)
  const discountRate = filters?.discountRate || (filters?.isSale ? 'all_sale' : 'none');
  if (mode === 'sale' || discountRate !== 'none' || filters?.discountEndSoon) {
    segs.push('is_sale/1');
    if (discountRate === '1_29') {
      segs.push('discount_rate_low/1');
      segs.push('discount_rate_high/29');
    } else if (discountRate === '30_plus') {
      segs.push('discount_rate_low/30');
    } else if (discountRate === '50_plus') {
      segs.push('discount_rate_low/50');
    } else if (discountRate === '80_plus') {
      segs.push('discount_rate_low/80');
    }
    if (filters?.discountEndSoon) {
      segs.push('campaign_end_date/1');
    }
  }

  // Sales status (销售状态)
  if (mode === 'announce' || filters?.salesStatus === 'reserve') {
    segs.push('is_reserve/1');
  } else if (filters?.salesStatus === 'all') {
    segs.push('ana_flg/all');
  } else if (filters?.salesStatus === 'on_sale') {
    segs.push('ana_flg/on_sale');
  }

  // Age categories (年龄指定: 全年龄 / R-15 / R-18)
  if (filters?.ageCategories && filters.ageCategories.length > 0) {
    filters.ageCategories.forEach((age, i) => {
      segs.push(`age_category%5B${i}%5D/${age}`);
    });
  }

  let optIdx = 0;
  const optionSet = new Set<string>();
  const pushOption = (code: string) => {
    if (!code || optionSet.has(code)) return;
    optionSet.add(code);
    segs.push(`options%5B${optIdx++}%5D/${encodeURIComponent(code)}`);
  };

  if (mode === 'cn' || filters?.cnOnly) {
    pushOption('CHI_HANS');
  }
  if (filters?.languages && filters.languages.length > 0) {
    for (const lang of filters.languages) {
      pushOption(lang);
    }
  }
  if (filters?.options && filters.options.length > 0) {
    for (const opt of filters.options) {
      pushOption(opt);
    }
  }
  if ((floor === 'ai' && slug === 'home') || filters?.aiFilter === 'only_ai' || hasAiCategory) {
    pushOption('AIG');
  }

  let optNotIdx = 0;
  const optNotSet = new Set<string>();
  const pushOptionNot = (code: string) => {
    if (!code || optNotSet.has(code)) return;
    optNotSet.add(code);
    segs.push(`options_not%5B${optNotIdx++}%5D/${encodeURIComponent(code)}`);
  };

  if (filters?.excludeAi || filters?.aiFilter === 'exclude_ai') {
    pushOptionNot('AIG');
  }
  if (filters?.excludePartialAi) {
    pushOptionNot('AIP');
  }

  // Price band (价格带) or explicit min/max
  if (filters?.priceBand === 'free') {
    segs.push('is_free/1');
  } else if (filters?.priceBand === 'under_500') {
    segs.push('price_high/500');
  } else if (filters?.priceBand === '500_1000') {
    segs.push('price_low/500');
    segs.push('price_high/1000');
  } else if (filters?.priceBand === '1000_2000') {
    segs.push('price_low/1000');
    segs.push('price_high/2000');
  } else if (filters?.priceBand === '2000_3000') {
    segs.push('price_low/2000');
    segs.push('price_high/3000');
  } else if (filters?.priceBand === '3000_5000') {
    segs.push('price_low/3000');
    segs.push('price_high/5000');
  } else if (filters?.priceBand === '5000_plus') {
    segs.push('price_low/5000');
  } else {
    if (filters?.priceMin && filters.priceMin > 0) {
      segs.push(`price_low/${Math.floor(filters.priceMin)}`);
    }
    if (filters?.priceMax && filters.priceMax > 0) {
      segs.push(`price_high/${Math.floor(filters.priceMax)}`);
    }
  }

  // Release term (发售日期)
  if (filters?.releaseTerm) {
    segs.push(`release_term/${filters.releaseTerm}`);
  }

  const effectiveOrder =
    mode === 'new' || mode === 'calendar' || mode === 'announce'
      ? filters?.order || 'release_d'
      : mode === 'ranking'
        ? filters?.order || 'dl_d'
        : order;
  segs.push(`order/${effectiveOrder}`);

  if (filters?.perPage && filters.perPage !== 30) {
    segs.push(`per_page/${filters.perPage}`);
  }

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

  if (Date.now() < rateLimitedUntil) {
    return null;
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
    if (Date.now() < rateLimitedUntil) return null;
    const apiUrl = `https://www.dlsite.com/${s}/api/=/product.json?workno=${id}`;
    try {
      const apiRes = await session.defaultSession.fetch(apiUrl, {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      });
      if (apiRes.status === 429) {
        rateLimitedUntil = Date.now() + 15_000;
        return null;
      }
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

      const isTranslated = Boolean(
        p.translation_info?.is_child ||
          p.translation_info?.original_workno ||
          (p.translation_info?.lang && p.translation_info.lang.toUpperCase() !== 'JPN')
      );

      const item: StoreWorkItem = {
        workId: id,
        title: p.work_name,
        circleName: p.maker_name || '',
        makerId: p.maker_id || undefined,
        siteId: p.site_id || s,
        bulkbuyKey: typeof p.bulkbuy_key === 'string' && p.bulkbuy_key ? p.bulkbuy_key : undefined,
        bulkbuyTitle:
          typeof p.bulkbuy_title === 'string' && p.bulkbuy_title ? p.bulkbuy_title : undefined,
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
        isOwned,
        isTranslated
      };

      workCache.set(cacheKey, { item, fetchedAt: Date.now() });
      return item;
    } catch {
      // Try next floor candidate
    }
  }

  return null;
}

export async function fetchBatchInfoAjax(
  workIds: string[],
  slug: string
): Promise<Record<string, InfoAjaxEntry>> {
  if (workIds.length === 0) return {};
  const merged: Record<string, InfoAjaxEntry> = {};
  const chunkSize = 50;
  const chunks: string[][] = [];
  for (let i = 0; i < workIds.length; i += chunkSize) {
    chunks.push(workIds.slice(i, i + chunkSize));
  }
  const maxConcurrentChunks = 2;
  let aborted = false;
  for (let i = 0; i < chunks.length && !aborted; i += maxConcurrentChunks) {
    const batch = chunks.slice(i, i + maxConcurrentChunks);
    await Promise.all(
      batch.map(async (chunk) => {
        if (aborted) return;
        try {
          const url = `https://www.dlsite.com/${slug}/product/info/ajax?product_id=${chunk.join(',')}`;
          const res = await session.defaultSession.fetch(url, {
            credentials: 'include',
            headers: {
              'User-Agent': BROWSER_UA,
              'Accept-Language': getAcceptLanguageHeader()
            }
          });
          if (res.status === 429) {
            rateLimitedUntil = Date.now() + 15_000;
            aborted = true;
            return;
          }
          if (!res.ok) return;
          const json = (await res.json()) as Record<string, InfoAjaxEntry>;
          if (json && typeof json === 'object') {
            Object.assign(merged, json);
          }
        } catch {
          // Ignore single chunk error
        }
      })
    );
  }
  return merged;
}

export async function hydrateWorkIds(
  workIds: string[],
  site: StoreSite = 'maniax',
  concurrency = 4,
  floorSlug?: string
): Promise<StoreWorkItem[]> {
  if (workIds.length === 0) return [];
  const itemMap = new Map<string, StoreWorkItem>();
  const safeConcurrency = Math.max(1, Math.min(concurrency, 4, workIds.length));
  let cursor = 0;

  const worker = async () => {
    while (cursor < workIds.length) {
      if (Date.now() < rateLimitedUntil) break;
      const idx = cursor++;
      const id = workIds[idx];
      const item = await fetchSingleProduct(site, id, floorSlug);
      if (item) {
        itemMap.set(id, item);
      }
    }
  };

  const [, statsMap] = await Promise.all([
    Promise.all(Array.from({ length: safeConcurrency }, () => worker())),
    fetchBatchInfoAjax(workIds, floorSlug || site)
  ]);

  return workIds
    .map((id) => {
      const base = itemMap.get(id);
      const stat = statsMap[id];
      if (!base) {
        if (!stat || !stat.work_name) return null;
        const existing = getWork(id);
        const isOwned = Boolean(existing?.isOwned || existing?.status === 'installed');
        let coverUrl = stat.work_image || '';
        if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
        const price = Number(stat.price || 0);
        const officialPrice = Number(stat.official_price || price);
        const priceCny = Number(stat.locale_price?.zh_CN || 0) || undefined;
        const officialPriceCny = Number(stat.locale_official_price?.zh_CN || 0) || undefined;
        const discountRate =
          typeof stat.discount_rate === 'number' && stat.discount_rate > 0
            ? stat.discount_rate
            : officialPrice > price && officialPrice > 0
              ? Math.round(((officialPrice - price) / officialPrice) * 100)
              : 0;
        const isTranslated = Boolean(
          stat.translation_info?.is_child ||
            stat.translation_info?.original_workno ||
            (stat.translation_info?.lang && stat.translation_info.lang.toUpperCase() !== 'JPN')
        );
        return {
          workId: id,
          title: stat.work_name,
          circleName: '',
          makerId: stat.maker_id || undefined,
          siteId: stat.site_id || site,
          workType: mapDlsiteTypeToWorkType(stat.work_type || ''),
          dlsiteTypeCode: stat.work_type || '',
          coverUrl,
          sampleImages: [],
          productUrl: `https://www.dlsite.com/${stat.site_id || site}/work/=/product_id/${id}.html`,
          price,
          officialPrice,
          priceCny,
          officialPriceCny,
          discountRate,
          dlCount: typeof stat.dl_count === 'number' ? stat.dl_count : undefined,
          rateAverage: typeof stat.rate_average_2dp === 'number' ? stat.rate_average_2dp : undefined,
          rateCount: typeof stat.rate_count === 'number' ? stat.rate_count : undefined,
          reviewCount: typeof stat.review_count === 'number' ? stat.review_count : undefined,
          tags: [],
          summary: '',
          remoteUpdatedAt: '',
          isOwned,
          isTranslated
        } as StoreWorkItem;
      }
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
  const [ranking, newest, sale, campaign] = await Promise.all([
    fetchStoreFeed(site, 'ranking', undefined, baseFilters, 12).catch(() => []),
    fetchStoreFeed(site, 'new', undefined, baseFilters, 12).catch(() => []),
    fetchStoreFeed(site, 'sale', undefined, baseFilters, 12).catch(() => []),
    floor === 'doujin' ? fetchActiveCampaignBanner(site).catch(() => null) : Promise.resolve(null)
  ]);
  return { ranking, newest, sale, campaign };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function htmlToPlainText(fragment: string): string {
  const withBreaks = fragment
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks)
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeUrl(raw?: string): string {
  if (!raw) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  return raw;
}

function mapAppLocaleToCookie(locale?: AppLocale): string {
  switch (locale) {
    case 'zh-tw':
      return 'zh_TW';
    case 'ja-jp':
      return 'ja_JP';
    case 'en-us':
      return 'en_US';
    default:
      return 'zh_CN';
  }
}

function parseDetailSectionsFromHtml(html: string): StoreWorkContentSection[] {
  const sections: StoreWorkContentSection[] = [];
  const sectionRegex = /<section[^>]*class="[^"]*c-productContent[^"]*"[^>]*>([\s\S]*?)<\/section>/gi;
  let m: RegExpExecArray | null;

  while ((m = sectionRegex.exec(html)) !== null) {
    const block = m[1];
    const headingMatch = block.match(/<h3[^>]*class="[^"]*headline__title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
    const heading = headingMatch ? htmlToPlainText(headingMatch[1]) : undefined;

    const images: string[] = [];
    const seenImgs = new Set<string>();
    const imgRegex = /<img[^>]+src="([^"]+)"[^>]*>/gi;
    let im: RegExpExecArray | null;
    while ((im = imgRegex.exec(block)) !== null) {
      const src = normalizeUrl(im[1]);
      if (src && !seenImgs.has(src)) {
        seenImgs.add(src);
        images.push(src);
      }
    }

    const textParts: string[] = [];
    const textRegex = /<div[^>]*class="[^"]*c-productContent__text[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = textRegex.exec(block)) !== null) {
      const cleaned = htmlToPlainText(tm[1]);
      if (cleaned) textParts.push(cleaned);
    }

    const text = textParts.join('\n\n');
    if (heading || images.length > 0 || text) {
      sections.push({ heading, images, text });
    }
  }

  return sections;
}

function parseSpecsFromHtml(html: string): StoreWorkSpecRow[] {
  const specs: StoreWorkSpecRow[] = [];
  const seenLabels = new Set<string>();
  const dtDdRegex =
    /<dt[^>]*class="[^"]*c-productInfo__key[^"]*"[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*class="[^"]*c-productInfo__value[^"]*"[^>]*>([\s\S]*?)<\/dd>/gi;
  let m: RegExpExecArray | null;
  while ((m = dtDdRegex.exec(html)) !== null) {
    const label = htmlToPlainText(m[1]).replace(/\s+/g, ' ').trim();
    const rawDd = m[2];
    const value = htmlToPlainText(rawDd).replace(/\s+/g, ' ').trim();
    if (!label || !value || seenLabels.has(label)) continue;
    seenLabels.add(label);

    const isCircleRow = /社团|サークル|Circle|Maker|品牌|ブランド/i.test(label);
    const isSearchableRow =
      /声优|声優|Voice|插画|イラスト|Illust|剧本|シナリオ|Scenario|音乐|音楽|Music|作者|作家|系列|シリーズ|Series|分类|ジャンル|Genre/i.test(
        label
      );

    let items: string[] | undefined;
    if (isSearchableRow) {
      const linkTexts = [...rawDd.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
        .map((am) => htmlToPlainText(am[1]).replace(/\s+/g, ' ').trim())
        .filter((t) => t && t.length <= 40);
      if (linkTexts.length > 0) {
        items = [...new Set(linkTexts)];
      } else {
        items = value
          .split(/[\s/／、,，]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }

    specs.push({
      label,
      value,
      linkType: isCircleRow ? 'circle' : isSearchableRow ? 'search' : undefined,
      items
    });
  }
  return specs;
}

function formatFileSize(bytes?: number | string): string | undefined {
  const n = typeof bytes === 'string' ? Number(bytes) : bytes;
  if (!n || Number.isNaN(n) || n <= 0) return undefined;
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

export async function fetchStoreWorkDetail(
  site: StoreSite,
  workId: string
): Promise<StoreWorkDetail> {
  const id = workId.toUpperCase();
  await ensureAdultCookie();

  const localeCookie = mapAppLocaleToCookie(getSettings().locale);
  try {
    await session.defaultSession.cookies.set({
      url: 'https://www.dlsite.com',
      name: 'locale',
      value: localeCookie,
      domain: '.dlsite.com',
      path: '/'
    });
  } catch {
    // Ignore cookie error
  }

  const workUrl = `https://www.dlsite.com/${site}/work/=/product_id/${id}.html`;
  const announceUrl = `https://www.dlsite.com/${site}/announce/=/product_id/${id}.html`;
  const jsonUrl = `https://www.dlsite.com/${site}/api/=/product.json?workno=${id}`;
  const reviewUrl = `https://www.dlsite.com/${site}/api/=/review.json?product_id=${id}&limit=10&sort=date`;
  const alsoBoughtUrl = `https://www.dlsite.com/${site}/load/recommend/v2/=/type/buy/product_id/${id}.html`;

  const reqHeaders = {
    'User-Agent': BROWSER_UA,
    'Accept-Language': getAcceptLanguageHeader()
  };

  const [workHtmlRes, jsonRes, statsMap, reviewJson, alsoBoughtHtml] = await Promise.all([
    session.defaultSession
      .fetch(workUrl, { credentials: 'include', headers: reqHeaders })
      .then((r) => (r.ok ? r.text() : ''))
      .catch(() => ''),
    session.defaultSession
      .fetch(jsonUrl, { credentials: 'include', headers: reqHeaders })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchBatchInfoAjax([id], site).catch(() => ({} as Awaited<ReturnType<typeof fetchBatchInfoAjax>>)),
    session.defaultSession
      .fetch(reviewUrl, { credentials: 'include', headers: reqHeaders })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    session.defaultSession
      .fetch(alsoBoughtUrl, { credentials: 'include', headers: reqHeaders })
      .then((r) => (r.ok ? r.text() : ''))
      .catch(() => '')
  ]);

  let htmlRes = workHtmlRes;
  if (!htmlRes) {
    htmlRes = await session.defaultSession
      .fetch(announceUrl, { credentials: 'include', headers: reqHeaders })
      .then((r) => (r.ok ? r.text() : ''))
      .catch(() => '');
  }

  const raw = (Array.isArray(jsonRes) ? jsonRes[0] : null) as Record<string, unknown> | null;
  const stat = statsMap[id];
  const htmlMakerMatch = htmlRes ? htmlRes.match(/maker_id\/(RG\d{4,10})/i) : null;
  const makerId =
    (typeof raw?.maker_id === 'string' && raw.maker_id ? raw.maker_id : undefined) ||
    (htmlMakerMatch?.[1] ? htmlMakerMatch[1].toUpperCase() : undefined);

  const sections = htmlRes ? parseDetailSectionsFromHtml(htmlRes) : [];
  const specs = htmlRes ? parseSpecsFromHtml(htmlRes) : [];

  // Fallback section from product.json intro / intro_s
  if (sections.length === 0 && raw) {
    const fallbackIntro = String(raw.intro || raw.intro_s || '').trim();
    if (fallbackIntro) {
      sections.push({ images: [], text: fallbackIntro });
    }
  }

  // Extract structured creators (voice actors, illustrators, scenario writers, musicians)
  const creators: { role: string; names: string[] }[] = [];
  if (raw?.creaters && typeof raw.creaters === 'object' && !Array.isArray(raw.creaters)) {
    const roleMap: Record<string, string> = {
      voice_by: '声优',
      illust_by: '插画',
      scenario_by: '剧本',
      music_by: '音乐',
      created_by: '制作',
      others_by: '其他制作'
    };
    const cObj = raw.creaters as Record<string, { name?: string }[]>;
    for (const [key, list] of Object.entries(cObj)) {
      if (!Array.isArray(list) || list.length === 0) continue;
      const names = list.map((x) => (x?.name || '').trim()).filter(Boolean);
      if (names.length > 0) {
        creators.push({ role: roleMap[key] || key, names: [...new Set(names)] });
      }
    }
  }

  // Extract update / version history from product.json contents & dates
  const updates: StoreWorkUpdateEntry[] = [];
  if (Array.isArray(raw?.contents)) {
    for (const c of raw.contents as {
      file_name?: string;
      file_size_unit?: string;
      file_size?: string;
      update_date?: string;
    }[]) {
      if (c?.update_date) {
        updates.push({
          date: c.update_date.slice(0, 16),
          fileName: c.file_name || undefined,
          fileSize: c.file_size_unit || formatFileSize(c.file_size),
          note: '作品文件更新'
        });
      }
    }
  }
  if (updates.length === 0 && typeof raw?.update_date === 'string' && raw.update_date) {
    updates.push({
      date: raw.update_date.slice(0, 16),
      fileSize: formatFileSize(raw?.contents_file_size as number | string | undefined),
      note: '最新更新'
    });
  }
  if (typeof raw?.regist_date === 'string' && raw.regist_date) {
    const rel = raw.regist_date.slice(0, 10);
    if (!updates.some((u) => u.date.startsWith(rel))) {
      updates.push({
        date: rel,
        note: '作品初次发售'
      });
    }
  }

  // Parse real user reviews from review.json
  const reviews: StoreWorkReview[] = [];
  const rawReviewList = (reviewJson as { review_list?: Record<string, unknown>[] } | null)
    ?.review_list;
  if (Array.isArray(rawReviewList)) {
    for (const rv of rawReviewList.slice(0, 10)) {
      const text = String(rv.review_text || '').trim();
      const title = String(rv.review_title || '').trim();
      if (!text && !title) continue;
      reviews.push({
        id: String(rv.member_review_id || Math.random()),
        author: String(rv.nick_name || '匿名用户'),
        title,
        text,
        rating: Number(rv.rate || rv.rate_num || 0),
        date: String(rv.entry_date || rv.regist_date || '').slice(0, 10),
        goodCount: Number(rv.good_review || 0),
        isPurchased: Boolean(rv.is_purchased),
        spoiler: String(rv.spoiler || '0') === '1'
      });
    }
  }

  // Hydrate "Also Bought" + "Other Works by Circle" in parallel
  const alsoBoughtIds = alsoBoughtHtml
    ? extractProductIdsFromHtml(alsoBoughtHtml, 12)
        .filter((wid) => wid !== id)
        .slice(0, 8)
    : [];

  const circleWorksPromise = makerId
    ? session.defaultSession
        .fetch(`https://www.dlsite.com/${site}/circle/profile/=/maker_id/${makerId}.html`, {
          credentials: 'include',
          headers: reqHeaders
        })
        .then((r) => (r.ok ? r.text() : ''))
        .then((chtml) => {
          const cids = extractProductIdsFromHtml(chtml, 12)
            .filter((wid) => wid !== id)
            .slice(0, 8);
          return cids.length > 0 ? hydrateWorkIds(cids, site, 6) : [];
        })
        .catch(() => [] as StoreWorkItem[])
    : Promise.resolve([] as StoreWorkItem[]);

  const alsoBoughtPromise =
    alsoBoughtIds.length > 0
      ? hydrateWorkIds(alsoBoughtIds, site, 6).catch(() => [] as StoreWorkItem[])
      : Promise.resolve([] as StoreWorkItem[]);

  const [circleWorks, alsoBoughtWorks] = await Promise.all([
    circleWorksPromise,
    alsoBoughtPromise
  ]);

  const coverUrl = normalizeUrl((raw?.image_main as { url?: string } | undefined)?.url);
  const sampleImages = Array.isArray(raw?.image_samples)
    ? (raw.image_samples as { url?: string }[])
        .map((s) => normalizeUrl(s?.url))
        .filter(Boolean)
    : [];

  let trialUrl: string | undefined;
  let trialSize: string | undefined;
  if (Array.isArray(raw?.trials) && raw.trials.length > 0) {
    const t0 = raw.trials[0] as { url?: string; file_size_unit?: string; file_size?: string };
    trialUrl = normalizeUrl(t0?.url);
    trialSize = t0?.file_size_unit || formatFileSize(t0?.file_size);
  }
  if (!trialUrl && htmlRes) {
    const unescaped = htmlRes.replace(/\\u002F/gi, '/');
    const trialMatch =
      unescaped.match(/(?:https?:)?\/\/trial\.dlsite\.com\/[^\s"'<>\\]+/i) ||
      unescaped.match(/(?:https?:)?\/\/www\.dlsite\.com\/[^/]+\/download\/=\/product_id\/[^"'<>\\]*trial[^"'<>\\]*/i);
    if (trialMatch?.[0]) {
      trialUrl = normalizeUrl(trialMatch[0]);
    }
  }

  const ratingBreakdown =
    raw?.rate_count_detail && typeof raw.rate_count_detail === 'object'
      ? (raw.rate_count_detail as Record<string, number>)
      : undefined;

  return {
    workId: id,
    title: String(raw?.work_name || id),
    circleName: String(raw?.maker_name || ''),
    makerId,
    productUrl: workUrl,
    coverUrl,
    sampleImages,
    specs,
    creators,
    sections,
    updates,
    reviews,
    circleWorks,
    alsoBoughtWorks,
    ratingBreakdown,
    trialUrl,
    trialSize,
    fileSize: formatFileSize(raw?.contents_file_size as number | string | undefined),
    releaseDate: typeof raw?.regist_date === 'string' ? raw.regist_date.slice(0, 10) : undefined,
    updateDate: typeof raw?.update_date === 'string' ? raw.update_date.slice(0, 10) : undefined,
    dlCount: typeof stat?.dl_count === 'number' ? stat.dl_count : undefined,
    rateAverage: typeof stat?.rate_average_2dp === 'number' ? stat.rate_average_2dp : undefined,
    rateCount: typeof stat?.rate_count === 'number' ? stat.rate_count : undefined,
    reviewCount: typeof stat?.review_count === 'number' ? stat.review_count : undefined
  };
}

async function lookupCircleCienUrl(makerId: string): Promise<string | undefined> {
  try {
    const res = await session.defaultSession.fetch(
      `https://media.ci-en.jp/dlsite/lookup/${encodeURIComponent(makerId.toUpperCase())}.json`,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      }
    );
    if (!res.ok) return undefined;
    const list = (await res.json()) as { id?: number | string; rating?: string }[];
    const first = Array.isArray(list) ? list[0] : undefined;
    if (!first?.id) return undefined;
    const host = first.rating === 'everyone' ? 'ci-en.net' : 'ci-en.dlsite.com';
    return `https://${host}/creator/${first.id}`;
  } catch {
    return undefined;
  }
}

export async function fetchCircleProfile(
  site: StoreSite,
  makerId: string,
  order: StoreSortOrder = 'release_d',
  page = 1,
  lang?: string
): Promise<StoreCircleProfile> {
  await ensureAdultCookie();
  const localeCookie = mapAppLocaleToCookie(getSettings().locale);
  try {
    await session.defaultSession.cookies.set({
      url: 'https://www.dlsite.com',
      name: 'locale',
      value: localeCookie,
      domain: '.dlsite.com',
      path: '/'
    });
  } catch {
    // Ignore
  }

  const segs: string[] = [];
  if (order) segs.push(`order/${order}`);
  if (lang && lang !== 'all') {
    segs.push(`options%5B0%5D/${lang}`);
  }
  if (page > 1) segs.push(`page/${page}`);
  segs.push(`maker_id/${makerId}.html`);

  const url = `https://www.dlsite.com/${site}/circle/profile/=/${segs.join('/')}`;
  const [res, cienUrl] = await Promise.all([
    session.defaultSession.fetch(url, {
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': getAcceptLanguageHeader()
      }
    }),
    lookupCircleCienUrl(makerId)
  ]);
  const html = res.ok ? await res.text() : '';

  const nameMatch =
    html.match(/<strong[^>]*class="[^"]*prof_maker_name[^"]*"[^>]*>([\s\S]*?)<\/strong>/i) ||
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const circleName = nameMatch
    ? htmlToPlainText(nameMatch[1])
        .replace(/「|」|的档案|のプロフィール/g, '')
        .trim()
    : makerId;

  const totalMatch = html.match(/<strong[^>]*>(\d+)<\/strong>\s*(?:件|作品)/i) || html.match(/(\d+)\s*件中/);
  const ids = extractProductIdsFromHtml(html, 30);
  const works = await hydrateWorkIds(ids, site, 8);
  const totalWorks = totalMatch?.[1] ? Number(totalMatch[1]) : works.length;

  return {
    makerId,
    circleName: circleName || works[0]?.circleName || makerId,
    site,
    cienUrl,
    totalWorks,
    works
  };
}

export async function followCircle(
  site: StoreSite,
  makerId: string
): Promise<{ ok: boolean; message: string }> {
  await ensureAdultCookie();
  try {
    const res = await session.defaultSession.fetch(`https://www.dlsite.com/${site}/follow/regist`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': getAcceptLanguageHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://www.dlsite.com',
        Referer: `https://www.dlsite.com/${site}/circle/profile/=/maker_id/${makerId}.html`
      },
      body: new URLSearchParams({ follow_key: makerId, mail: '0' }).toString()
    });
    if (!res.ok) {
      return { ok: false, message: `关注失败 (HTTP ${res.status})` };
    }
    const json = (await res.json()) as { result?: boolean; msg?: string; error?: string };
    if (json.result) {
      return { ok: true, message: '已关注该社团' };
    }
    if (json.error === 'duplicated') {
      return { ok: true, message: '你已经关注过该社团了' };
    }
    return { ok: false, message: json.msg || '请先登录 DLsite 账号后再关注社团' };
  } catch (err) {
    return {
      ok: false,
      message: `关注失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}

const genreListCache = new Map<string, { fetchedAt: number; groups: StoreGenreGroup[] }>();

export async function fetchGenreList(site: StoreSite): Promise<StoreGenreGroup[]> {
  const locale = getSettings().locale || 'zh-cn';
  const cacheKey = `${site}:${locale}`;
  const cached = genreListCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000 && cached.groups.length > 0) {
    return cached.groups;
  }

  const url = `https://www.dlsite.com/${site}/genre/list`;
  const res = await session.defaultSession.fetch(url, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    throw new Error(`获取分类列表失败 (${res.status})`);
  }
  const html = await res.text();
  const groups: StoreGenreGroup[] = [];

  const sectionRe =
    /<h2[^>]*class="[^"]*versatility_linklist_title[^"]*"[^>]*>([\s\S]*?)<\/h2>\s*<ul[^>]*class="[^"]*versatility_linklist[^"]*"[^>]*>([\s\S]*?)<\/ul>/gi;
  let sMatch: RegExpExecArray | null;
  while ((sMatch = sectionRe.exec(html)) !== null) {
    const title = htmlToPlainText(sMatch[1]).trim();
    if (!title) continue;
    const ulHtml = sMatch[2];
    const items: StoreGenreItem[] = [];
    const seen = new Set<string>();
    const itemRe =
      /<a[^>]*href="[^"]*\/genre\/(\d{3,4})[^"]*"[^>]*>([\s\S]*?)(?:<span[^>]*class="[^"]*number[^"]*"[^>]*>\(([0-9,]+)\)<\/span>)?\s*<\/a>/gi;
    let iMatch: RegExpExecArray | null;
    while ((iMatch = itemRe.exec(ulHtml)) !== null) {
      const id = iMatch[1];
      if (seen.has(id)) continue;
      seen.add(id);
      const name = htmlToPlainText(iMatch[2]).replace(/\([0-9,]+\)\s*$/, '').trim();
      if (!name) continue;
      const count = iMatch[3] ? Number(iMatch[3].replace(/,/g, '')) : undefined;
      items.push({ id, name, count });
    }
    if (items.length > 0) {
      groups.push({ title, items });
    }
  }

  if (groups.length > 0) {
    genreListCache.set(cacheKey, { fetchedAt: Date.now(), groups });
  }
  return groups;
}

const campaignBannerCache = new Map<
  string,
  { fetchedAt: number; banner: StoreCampaignBanner | null }
>();

function parseCampaignHeroFromHtml(
  html: string,
  fallback: Partial<StoreCampaignBanner>
): StoreCampaignBanner {
  const heroMatch = html.match(/<img[^>]*class="[^"]*cp_img[^"]*"[^>]*src="([^"]+)"/i);
  const heroAltMatch = html.match(/<img[^>]*class="[^"]*cp_img[^"]*"[^>]*alt="([^"]+)"/i);
  const subcopyMatch = html.match(/<span[^>]*class="[^"]*subcopy[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const maincopyMatch = html.match(/<span[^>]*class="[^"]*maincopy[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const dateMatch = html.match(/<h3[^>]*class="[^"]*cp_date[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
  const noticeMatch = html.match(
    /<div[^>]*class="[^"]*message_caution_title[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  );

  const heroImageUrl = heroMatch
    ? normalizeUrl(decodeHtmlEntities(heroMatch[1]))
    : fallback.heroImageUrl;
  const subcopy = subcopyMatch ? htmlToPlainText(subcopyMatch[1]).trim() : fallback.subcopy;
  const mainTitle =
    (maincopyMatch ? htmlToPlainText(maincopyMatch[1]).trim() : '') ||
    (heroAltMatch ? decodeHtmlEntities(heroAltMatch[1]).trim() : '') ||
    fallback.title ||
    '限时促销活动';
  const periodText = dateMatch ? htmlToPlainText(dateMatch[1]).trim() : fallback.periodText;
  const noticeText = noticeMatch ? htmlToPlainText(noticeMatch[1]).trim() : fallback.noticeText;

  return {
    url: fallback.url || '',
    bannerImageUrl: fallback.bannerImageUrl || heroImageUrl || '',
    heroImageUrl,
    bgColor: fallback.bgColor,
    limitText: fallback.limitText,
    subcopy,
    title: mainTitle,
    periodText,
    noticeText
  };
}

export async function fetchActiveCampaignBanner(
  site: StoreSite
): Promise<StoreCampaignBanner | null> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  const locale = getSettings().locale || 'zh-cn';
  const cacheKey = `${site}:${locale}`;
  const cached = campaignBannerCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return cached.banner;
  }

  const homeUrl = `https://www.dlsite.com/${site}/`;
  const res = await session.defaultSession.fetch(homeUrl, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    return null;
  }
  const html = await res.text();
  const bannerBlockMatch = html.match(
    /<div[^>]*class="[^"]*p-headerBannerPc[^"]*"[^>]*>([\s\S]*?)<\/ul>\s*<\/div>/i
  );
  if (!bannerBlockMatch) {
    campaignBannerCache.set(cacheKey, { fetchedAt: Date.now(), banner: null });
    return null;
  }

  const itemMatch = bannerBlockMatch[1].match(
    /<li[^>]*class="[^"]*p-headerBannerPc__item[^"]*"([^>]*)>([\s\S]*?)<\/li>/i
  );
  if (!itemMatch) {
    campaignBannerCache.set(cacheKey, { fetchedAt: Date.now(), banner: null });
    return null;
  }

  const liAttrs = itemMatch[1];
  const liBody = itemMatch[2];
  const hrefMatch = liBody.match(/<a[^>]*href="([^"]+)"/i);
  if (!hrefMatch) {
    campaignBannerCache.set(cacheKey, { fetchedAt: Date.now(), banner: null });
    return null;
  }

  const url = normalizeUrl(decodeHtmlEntities(hrefMatch[1]));
  const bgMatch = liAttrs.match(/background-color:\s*([^;"]+)/i);
  const imgMatch = liBody.match(/<img[^>]*class="[^"]*p-headerBannerPc__image[^"]*"[^>]*>/i);
  const srcMatch = imgMatch ? imgMatch[0].match(/src="([^"]+)"/i) : null;
  const altMatch = imgMatch ? imgMatch[0].match(/alt="([^"]+)"/i) : null;
  const limitMatch = liBody.match(
    /<div[^>]*class="[^"]*p-headerBannerPc__limitContent[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  );

  let banner: StoreCampaignBanner = {
    url,
    bannerImageUrl: srcMatch ? normalizeUrl(decodeHtmlEntities(srcMatch[1])) : '',
    bgColor: bgMatch ? bgMatch[1].trim() : undefined,
    limitText: limitMatch ? htmlToPlainText(limitMatch[1]).replace(/\s+/g, ' ').trim() : undefined,
    title: altMatch ? decodeHtmlEntities(altMatch[1]).trim() : '限时促销活动'
  };

  try {
    const campRes = await session.defaultSession.fetch(url, {
      credentials: 'include',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': getAcceptLanguageHeader()
      }
    });
    if (campRes.ok) {
      const campHtml = await campRes.text();
      banner = parseCampaignHeroFromHtml(campHtml, banner);
    }
  } catch {
    // Keep header banner fields if campaign detail fetch fails
  }

  campaignBannerCache.set(cacheKey, { fetchedAt: Date.now(), banner });
  return banner;
}

export async function fetchStoreCampaign(
  site: StoreSite,
  campaignUrl: string,
  page = 1,
  order: StoreSortOrder = 'trend'
): Promise<StoreCampaignPageData> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }

  let targetUrl = campaignUrl;
  try {
    const parsed = new URL(campaignUrl);
    if (parsed.pathname.includes('/=/')) {
      let p = parsed.pathname;
      if (/\/order\/[^/]+/.test(p)) {
        p = p.replace(/\/order\/[^/]+/, `/order/${order}`);
      } else {
        p = `${p.replace(/\/$/, '')}/order/${order}`;
      }
      if (/\/page\/\d+/.test(p)) {
        p = p.replace(/\/page\/\d+/, `/page/${page}`);
      } else if (page > 1) {
        p = `${p.replace(/\/$/, '')}/page/${page}`;
      }
      parsed.pathname = p;
      targetUrl = parsed.toString();
    } else {
      if (order && order !== 'trend') {
        parsed.searchParams.set('order', order);
      }
      if (page > 1) {
        parsed.searchParams.set('page', String(page));
      }
      targetUrl = parsed.toString();
    }
  } catch {
    targetUrl = campaignUrl;
  }

  const res = await session.defaultSession.fetch(targetUrl, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    throw new Error(`促销活动页加载失败 (HTTP ${res.status})`);
  }
  const html = await res.text();
  const campaign = parseCampaignHeroFromHtml(html, { url: campaignUrl });

  const listStart = html.indexOf('id="search_result_list"');
  const listChunk = listStart >= 0 ? html.slice(listStart) : html;
  const workIds = extractProductIdsFromHtml(listChunk, 30);
  const works = workIds.length > 0 ? await hydrateWorkIds(workIds, site, 30) : [];
  const hasMore =
    new RegExp(`page/${page + 1}(?:\\b|/|")|page=${page + 1}(?:\\b|&|")`, 'i').test(html) ||
    workIds.length >= 24;

  return { campaign, works, hasMore };
}

function normalizeDlcMatchKey(raw: string): string {
  return (raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(/[\s\-_~!！?？。、,.·・:：;；'"“”‘’/\\|()（）[\]【】「」『』<>《》+～〜]+/g, '');
}

function extractPrimaryTitleForDlc(title: string): string {
  const stripped = (title || '')
    .replace(/^(?:\s*(?:\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）)\s*)+/g, '')
    .trim();
  const split = stripped.split(/\s*(?:〜|~|～|―|—|\s-\s|：|:|「|『)\s*/)[0]?.trim() || stripped;
  return split.length >= 2 ? split : stripped;
}

function extractDlcCandidateKeys(title: string): string[] {
  const raw = title || '';
  const candidates: string[] = [];
  const beforeInfix = extractDlcBasePrefix(raw);
  if (beforeInfix) {
    candidates.push(beforeInfix, extractPrimaryTitleForDlc(beforeInfix));
  }
  const withoutLeadingDlc = raw
    .replace(
      /^\s*(?:[\s_\-[（(【]*(?:追加\s*|中国語|日本語|英語|簡体字|繁体字|中文)?(?:dlc|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|アペンド|append|拡張パック|拡張データ|expansion|ファンディスク|fandisc|(?:翻訳|日本語化|中国語化|英語化|ローカライズ|追加|修正|差分|更新|無修正|r18|18禁|エロ|アペンド)?パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁|patch)(?:[.\s#＃-]?\d+)?[\s_\-\]）)】:：]*)+/i,
      ''
    )
    .trim();
  if (withoutLeadingDlc && withoutLeadingDlc !== raw.trim()) {
    candidates.push(withoutLeadingDlc, extractPrimaryTitleForDlc(withoutLeadingDlc));
  }
  const strippedAll = raw
    .replace(/\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）/g, ' ')
    .replace(
      /(?:追加\s*|中国語|日本語|英語|簡体字|繁体字|中文)?(?:\b(?:dlc|append|expansion|fandisc|patch)(?:\b|\d)(?:[.\s#＃-]?\d+)?|追加コンテンツ|追加シナリオ|追加エピソード|追加データ|追加パック|追加衣装|追加キャラ|追加ストーリー|アペンド|拡張パック|拡張データ|ファンディスク|(?:翻訳|日本語化|中国語化|英語化|ローカライズ|追加|修正|差分|更新|無修正|r18|18禁|エロ|アペンド)?パッチ|翻译补丁|翻譯補丁|汉化补丁|漢化補丁|中文补丁|中文補丁|语言补丁|語言補丁|补丁|補丁)/gi,
      ' '
    )
    .trim();
  if (strippedAll) {
    candidates.push(strippedAll, extractPrimaryTitleForDlc(strippedAll));
  }
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const c of candidates) {
    const k = normalizeDlcMatchKey(c);
    if (k.length >= 2 && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

function extractWorkTitlesFromCircleHtml(html: string): Array<{ workId: string; title: string }> {
  const found = new Map<string, string>();
  const linkRe =
    /<a\b([^>]*href="[^"]*\/product_id\/([RVB]J\d{6,9})\.html[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const attrs = m[1] || '';
    const workId = m[2].toUpperCase();
    const titleAttr = attrs.match(/\btitle="([^"]+)"/i)?.[1];
    const innerText = htmlToPlainText(m[3] || '');
    const candidateTitle = (titleAttr ? htmlToPlainText(titleAttr) : innerText).trim();
    if (!candidateTitle || candidateTitle.length < 2) continue;
    const prev = found.get(workId);
    if (!prev || candidateTitle.length > prev.length) {
      found.set(workId, candidateTitle);
    }
  }
  return Array.from(found.entries()).map(([workId, title]) => ({ workId, title }));
}

export async function scanUnownedDlcsForLibrary(): Promise<DlcDiscoveryResult> {
  await ensureAdultCookie();
  const localeCookie = mapAppLocaleToCookie(getSettings().locale);
  try {
    await session.defaultSession.cookies.set({
      url: 'https://www.dlsite.com',
      name: 'locale',
      value: localeCookie,
      domain: '.dlsite.com',
      path: '/'
    });
  } catch {
    // Ignore
  }

  const allWorks = listWorks();
  const ownedIds = new Set(
    allWorks
      .filter((w) => w.isOwned || w.status === 'installed')
      .map((w) => w.workId.toUpperCase())
  );
  const ownedDlsiteGames = allWorks.filter(
    (w) =>
      w.isOwned &&
      w.workType === 'game' &&
      /^[RVB]J\d{6,9}$/i.test(w.workId)
  );
  const ownedBaseGames = ownedDlsiteGames.filter((w) => !isDlcOrPatchTitle(w.title || ''));
  const ownedDlcGames = ownedDlsiteGames.filter((w) => isDlcOrPatchTitle(w.title || ''));

  if (ownedBaseGames.length === 0) {
    const cleaned = saveDiscoveredDlcs(getDiscoveredDlcs());
    return {
      ok: true,
      message: '库中暂无可检索的 DLsite 已购游戏本体',
      scannedCircles: 0,
      foundCount: 0,
      itemsByParent: cleaned
    };
  }

  // Step 1: Batch-resolve maker_id, title_id (series), and site_id via info/ajax (50 works/request)
  const allGameIds = ownedDlsiteGames.map((w) => w.workId.toUpperCase());
  const maniaxInfo = await fetchBatchInfoAjax(allGameIds, 'maniax');
  const missingIds = allGameIds.filter((id) => !maniaxInfo[id]?.maker_id);
  const homeInfo = missingIds.length > 0 ? await fetchBatchInfoAjax(missingIds, 'home') : {};

  interface BaseEntry {
    workId: string;
    title: string;
    circleName: string;
    norm: string;
    primary: string;
  }

  interface CircleGroup {
    site: StoreSite;
    makerId: string;
    bases: BaseEntry[];
  }

  interface SeriesGroup {
    site: StoreSite;
    titleId: string;
    bases: BaseEntry[];
  }

  const groups = new Map<string, CircleGroup>();
  const seriesGroups = new Map<string, SeriesGroup>();
  const baseByTitleId = new Map<string, BaseEntry[]>();
  for (const w of ownedBaseGames) {
    const id = w.workId.toUpperCase();
    const stat = maniaxInfo[id] || homeInfo[id];
    const makerId = (stat?.maker_id || '').toUpperCase();
    const titleId = (stat?.title_id || '').toUpperCase();
    const site: StoreSite =
      stat?.site_id === 'home' || w.productUrl?.includes('/home/') ? 'home' : 'maniax';
    const norm = normalizeDlcMatchKey(w.title || '');
    const primary = normalizeDlcMatchKey(extractPrimaryTitleForDlc(w.title || ''));
    const entry: BaseEntry = {
      workId: id,
      title: w.title || id,
      circleName: w.circleName || '',
      norm,
      primary
    };
    if (titleId) {
      const sKey = `${site}:${titleId}`;
      let sGroup = seriesGroups.get(sKey);
      if (!sGroup) {
        sGroup = { site, titleId, bases: [] };
        seriesGroups.set(sKey, sGroup);
      }
      sGroup.bases.push(entry);
      const list = baseByTitleId.get(titleId) || [];
      list.push(entry);
      baseByTitleId.set(titleId, list);
    }
    if (makerId && norm.length >= 2) {
      const key = `${site}:${makerId}`;
      let group = groups.get(key);
      if (!group) {
        group = { site, makerId, bases: [] };
        groups.set(key, group);
      }
      group.bases.push(entry);
    }
  }

  const pickBestBase = (dlcTitle: string, bases: BaseEntry[], fallbackFirst: boolean): BaseEntry | null => {
    if (bases.length === 0) return null;
    if (bases.length === 1 && fallbackFirst) return bases[0];
    const dlcKeys = extractDlcCandidateKeys(dlcTitle);
    let best: { base: BaseEntry; score: number } | null = null;
    for (const base of bases) {
      const baseKeys =
        base.primary && base.primary !== base.norm ? [base.norm, base.primary] : [base.norm];
      let score = 0;
      for (const dk of dlcKeys) {
        for (const ck of baseKeys) {
          if (ck === dk) {
            score = Math.max(score, ck === base.norm ? 100 : 96);
          } else if (ck.length >= 4 && dk.length >= 4) {
            if (dk.startsWith(ck) || ck.startsWith(dk)) {
              const minLen = Math.min(ck.length, dk.length);
              const maxLen = Math.max(ck.length, dk.length);
              score = Math.max(score, 82 + Math.round((minLen / maxLen) * 12));
            } else if (ck.includes(dk) || dk.includes(ck)) {
              const minLen = Math.min(ck.length, dk.length);
              if (minLen >= 6) {
                const maxLen = Math.max(ck.length, dk.length);
                score = Math.max(score, Math.round((minLen / maxLen) * 88));
              }
            }
          }
        }
      }
      if (score > 0 && (!best || score > best.score)) {
        best = { base, score };
      }
    }
    if (best) return best.base;
    return fallbackFirst ? bases[0] : null;
  };

  // Step 1.5: Auto-link owned cross-language DLCs to their owned base game via shared DLsite title_id (series)
  let linkedOwnedCount = 0;
  for (const dlc of ownedDlcGames) {
    if (dlc.parentWorkId) continue; // Respect explicit link or explicit '__NONE__'
    const id = dlc.workId.toUpperCase();
    const stat = maniaxInfo[id] || homeInfo[id];
    const titleId = (stat?.title_id || '').toUpperCase();
    if (!titleId) continue;
    const bases = baseByTitleId.get(titleId);
    if (!bases || bases.length === 0) continue;
    const picked = pickBestBase(dlc.title || '', bases, true);
    if (picked && picked.workId !== id) {
      upsertWork({ workId: dlc.workId, parentWorkId: picked.workId });
      linkedOwnedCount += 1;
    }
  }

  const seriesList = Array.from(seriesGroups.values());
  const circleList = Array.from(groups.values());
  const matchedRaw: Array<{
    workId: string;
    parentWorkId: string;
    title: string;
    circleName: string;
    siteId: StoreSite;
  }> = [];
  const matchedKeys = new Set<string>();
  let scannedCircles = 0;
  let hitRateLimit = false;

  // Step 2A: Scan DLsite series pages (title_id) — handles cross-language base game <-> Japanese DLC/Append!
  let seriesCursor = 0;
  const seriesConcurrency = Math.max(1, Math.min(4, seriesList.length));
  const seriesWorker = async () => {
    while (seriesCursor < seriesList.length) {
      if (Date.now() < rateLimitedUntil) {
        hitRateLimit = true;
        break;
      }
      const sGroup = seriesList[seriesCursor++];
      try {
        const url = `https://www.dlsite.com/${sGroup.site}/fsr/=/title_id/${sGroup.titleId}/per_page/100`;
        const res = await session.defaultSession.fetch(url, {
          credentials: 'include',
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': getAcceptLanguageHeader()
          }
        });
        if (res.status === 429) {
          rateLimitedUntil = Date.now() + 15_000;
          hitRateLimit = true;
          break;
        }
        if (!res.ok) continue;
        const html = await res.text();
        const seriesItems = extractWorkTitlesFromCircleHtml(html);
        for (const item of seriesItems) {
          if (ownedIds.has(item.workId)) continue;
          if (!isDlcOrPatchTitle(item.title)) continue;
          const picked = pickBestBase(item.title, sGroup.bases, true);
          if (picked) {
            const dedupKey = `${picked.workId}:${item.workId}`;
            if (!matchedKeys.has(dedupKey)) {
              matchedKeys.add(dedupKey);
              matchedRaw.push({
                workId: item.workId,
                parentWorkId: picked.workId,
                title: item.title,
                circleName: picked.circleName,
                siteId: sGroup.site
              });
            }
          }
        }
      } catch {
        // Skip single series error
      }
    }
  };
  if (seriesList.length > 0) {
    await Promise.all(Array.from({ length: seriesConcurrency }, () => seriesWorker()));
  }

  // Step 2B: Scan circle profile pages (per_page/100) for works not in a formal DLsite series
  let cursor = 0;
  const concurrency = Math.max(1, Math.min(4, circleList.length));

  const worker = async () => {
    while (cursor < circleList.length) {
      if (Date.now() < rateLimitedUntil) {
        hitRateLimit = true;
        break;
      }
      const group = circleList[cursor++];
      try {
        const circleItemsMap = new Map<string, string>();
        for (let page = 1; page <= 4; page += 1) {
          if (Date.now() < rateLimitedUntil) {
            hitRateLimit = true;
            break;
          }
          const pageSeg = page > 1 ? `/page/${page}` : '';
          const url = `https://www.dlsite.com/${group.site}/circle/profile/=/order/release_d/per_page/100${pageSeg}/maker_id/${group.makerId}.html`;
          const res = await session.defaultSession.fetch(url, {
            credentials: 'include',
            headers: {
              'User-Agent': BROWSER_UA,
              'Accept-Language': getAcceptLanguageHeader()
            }
          });
          if (res.status === 429) {
            rateLimitedUntil = Date.now() + 15_000;
            hitRateLimit = true;
            break;
          }
          if (!res.ok) break;
          const html = await res.text();
          if (page === 1) scannedCircles += 1;

          const pageItems = extractWorkTitlesFromCircleHtml(html);
          let addedOnPage = 0;
          for (const item of pageItems) {
            if (!circleItemsMap.has(item.workId)) {
              circleItemsMap.set(item.workId, item.title);
              addedOnPage += 1;
            }
          }
          const hasNextPage = new RegExp(`page/${page + 1}(?:\\b|/|")`, 'i').test(html);
          if (!hasNextPage || addedOnPage === 0) break;
        }

        const circleItems = Array.from(circleItemsMap.entries()).map(([workId, title]) => ({
          workId,
          title
        }));
        for (const item of circleItems) {
          if (ownedIds.has(item.workId)) continue;
          if (!isDlcOrPatchTitle(item.title)) continue;
          const picked = pickBestBase(item.title, group.bases, false);
          if (picked) {
            const dedupKey = `${picked.workId}:${item.workId}`;
            if (!matchedKeys.has(dedupKey)) {
              matchedKeys.add(dedupKey);
              matchedRaw.push({
                workId: item.workId,
                parentWorkId: picked.workId,
                title: item.title,
                circleName: picked.circleName,
                siteId: group.site
              });
            }
          }
        }
      } catch {
        // Skip single circle error
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  // Step 3: Batch-hydrate ONLY the discovered unowned DLCs for covers & prices
  const maniaxDlcIds = matchedRaw.filter((x) => x.siteId !== 'home').map((x) => x.workId);
  const homeDlcIds = matchedRaw.filter((x) => x.siteId === 'home').map((x) => x.workId);
  const [maniaxDlcStats, homeDlcStats] = await Promise.all([
    maniaxDlcIds.length > 0
      ? fetchBatchInfoAjax(maniaxDlcIds, 'maniax')
      : Promise.resolve({} as Record<string, InfoAjaxEntry>),
    homeDlcIds.length > 0
      ? fetchBatchInfoAjax(homeDlcIds, 'home')
      : Promise.resolve({} as Record<string, InfoAjaxEntry>)
  ]);

  const nowIso = new Date().toISOString();
  const nextMap: Record<string, UnownedDlcRecord[]> = hitRateLimit ? { ...getDiscoveredDlcs() } : {};

  for (const m of matchedRaw) {
    if (ownedIds.has(m.workId)) continue;
    const stat = (m.siteId === 'home' ? homeDlcStats : maniaxDlcStats)[m.workId];
    let coverUrl = stat?.work_image || '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
    const price = typeof stat?.price === 'number' && stat.price >= 0 ? stat.price : 0;
    const officialPrice =
      typeof stat?.official_price === 'number' && stat.official_price > 0
        ? stat.official_price
        : price;
    const priceCny = Number(stat?.locale_price?.zh_CN || 0) || undefined;
    const officialPriceCny = Number(stat?.locale_official_price?.zh_CN || 0) || undefined;
    const discountRate =
      typeof stat?.discount_rate === 'number' && stat.discount_rate > 0
        ? stat.discount_rate
        : officialPrice > price && officialPrice > 0
          ? Math.round(((officialPrice - price) / officialPrice) * 100)
          : 0;

    const rec: UnownedDlcRecord = {
      workId: m.workId,
      parentWorkId: m.parentWorkId,
      title: stat?.work_name || m.title,
      circleName: m.circleName,
      siteId: m.siteId,
      coverUrl,
      productUrl: `https://www.dlsite.com/${m.siteId}/work/=/product_id/${m.workId}.html`,
      price,
      officialPrice,
      priceCny,
      officialPriceCny,
      discountRate,
      detectedAt: nowIso
    };
    const list = nextMap[m.parentWorkId] || [];
    const existIdx = list.findIndex((x) => x.workId === rec.workId);
    if (existIdx >= 0) {
      list[existIdx] = rec;
    } else {
      list.push(rec);
    }
    nextMap[m.parentWorkId] = list;
  }

  const saved = saveDiscoveredDlcs(nextMap);
  const foundCount = Object.values(saved).reduce((acc, arr) => acc + arr.length, 0);
  const linkedText = linkedOwnedCount > 0 ? `、自动关联 ${linkedOwnedCount} 个跨语言已购 DLC` : '';
  const message = hitRateLimit
    ? `已检索 ${seriesList.length} 个系列 / ${scannedCircles} 个社团（触发限流已保留结果）${linkedText}，共记录 ${foundCount} 个未拥有 DLC`
    : `已检索 ${seriesList.length} 个系列 / ${scannedCircles} 个社团${linkedText}，共发现 ${foundCount} 个未拥有 DLC 并已保存`;

  return {
    ok: true,
    message,
    scannedCircles,
    foundCount,
    itemsByParent: saved
  };
}
