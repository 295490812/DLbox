import { session } from 'electron';
import type {
  AppLocale,
  DlcDiscoveryResult,
  LibrarySyncProgressEvent,
  StoreAnnounceDateOption,
  StoreAnnouncePageData,
  StoreAnnounceRankItem,
  StoreAnnounceWorkItem,
  StoreCalendarCategory,
  StoreCalendarPageData,
  StoreCampaignBanner,
  StoreCampaignPageData,
  StoreCircleProfile,
  StoreFeedMode,
  StoreFloor,
  StoreGenreGroup,
  StoreGenreItem,
  StoreHomeCampaignGroup,
  StoreHomeData,
  StoreHomeReleaseGroup,
  StoreHomeSection,
  StoreHomeSectionTab,
  StoreSearchFilters,
  StoreSeriesProfile,
  StoreSite,
  StoreSortOrder,
  StoreWorkContentSection,
  StoreWorkDetail,
  StoreWorkItem,
  StoreWorkReview,
  StoreWorkSpecRow,
  StoreWorkTag,
  StoreWorkUpdateEntry,
  UnownedDlcRecord
} from '../shared/types';
import { getDiscoveredDlcs, getSettings, getWork, listWorks, saveDiscoveredDlcs, upsertWork } from './db';
import { doesWorkMatchExcludedTags } from '../shared/tagFilter';
import { mapDlsiteTypeToWorkType } from './dlsite';
import { extractDlcBasePrefix, isDlcOrPatchTitle } from './localMedia';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function fetchWith429Retry(
  url: string,
  init: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let res = await session.defaultSession.fetch(url, init);
  for (let attempt = 0; attempt < maxRetries && res.status === 429; attempt++) {
    const retryAfterSec = Number(res.headers.get('retry-after') || '');
    const waitMs =
      Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? Math.min(6000, Math.max(1200, retryAfterSec * 1000))
        : 1600 * (attempt + 1);
    await new Promise((r) => setTimeout(r, waitMs));
    res = await session.defaultSession.fetch(url, init);
  }
  return res;
}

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
  genres?: { id?: number | string; search_val?: string; name?: string; name_base?: string }[];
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
  wishlist_count?: number;
  title_id?: string;
  bulkbuy_key?: string | null;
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
  if (floor === 'books') return site === 'maniax' ? 'books' : 'comic';
  if (floor === 'pro') return site === 'maniax' ? 'pro' : 'soft';
  if (floor === 'appx') return site === 'maniax' ? 'appx' : 'app';
  if (floor === 'ai') return site === 'maniax' ? 'aix' : 'ai';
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

function resolveCategoryRankingUrl(
  site: StoreSite,
  category: 'game' | 'video' | 'voice' | 'comic' | 'cg'
): string {
  const base = `https://www.dlsite.com/${site}/ranking/week`;
  switch (category) {
    case 'game':
      return `${base}?category=game`;
    case 'video':
      return `${base}?category=game&sub=MOV`;
    case 'voice':
      return `${base}?category=voice&sub=SOU`;
    case 'comic':
      return `${base}?category=comic&sub=MNG`;
    case 'cg':
      return `${base}?category=comic&sub=ICG`;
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

  if (mode === 'ranking' && filters?.rankingCategory && floor === 'doujin') {
    return resolveCategoryRankingUrl(site, filters.rankingCategory);
  }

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
    if (floor === 'books') {
      if (mode === 'comic_book') return `${base}/works/comic`;
      if (mode === 'magazine') return `${base}/works/magazine`;
      if (mode === 'oneshot') return `${base}/works/oneshot`;
      if (mode === 'webtoon') return `${base}/promo/works/=/key/adult-webtoon`;
    }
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
    software: 'TOL',
    webtoon: 'WBT'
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

  // Work categories (对象作品: 同人作品 / 成人漫画 / PC软件 / 手机游戏 / AI生成)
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
  } else if (floor === 'books') {
    // DLsite /books/fsr requires work_category[0]/books to return adult manga results
    segs.push('work_category%5B0%5D/books');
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
  if (floorSlug && floorSlug !== 'aix') candidates.add(floorSlug);
  if (id.startsWith('VJ')) {
    candidates.add(site === 'maniax' ? 'pro' : 'soft');
    candidates.add('pro');
    candidates.add('soft');
  } else if (id.startsWith('BJ')) {
    candidates.add(site === 'maniax' ? 'books' : 'comic');
    candidates.add('books');
    candidates.add('comic');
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
      const rawOpts = String((p as Record<string, unknown>).options || '');
      const tagsList = Array.isArray(p.genres)
        ? p.genres.map((g) => g.name).filter((n): n is string => Boolean(n))
        : [];
      const tagIdsList = Array.isArray(p.genres)
        ? Array.from(
            new Set(
              p.genres
                .map((g) => String(g?.search_val || g?.id || '').trim())
                .filter((gid) => /^\d{1,6}$/.test(gid))
            )
          )
        : [];
      const tagAliasesList = Array.isArray(p.genres)
        ? Array.from(
            new Set(
              p.genres
                .map((g) => String(g?.name_base || '').trim())
                .filter((n) => Boolean(n) && !tagsList.includes(n))
            )
          )
        : [];
      const isFullAi =
        /\bAIG\b/i.test(rawOpts) ||
        p.site_id === 'ai' ||
        tagsList.some((t) => /^(?:AI生成|AI Generated)$/i.test(t));
      const isPartialAi =
        /\bAIP\b/i.test(rawOpts) ||
        tagsList.some((t) => /^(?:部分使用AI|AI一部使用|Partially AI)$/i.test(t));
      const aiType: 'none' | 'partial' | 'full' = isFullAi
        ? 'full'
        : isPartialAi
          ? 'partial'
          : 'none';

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
        tags: tagsList,
        tagIds: tagIdsList.length > 0 ? tagIdsList : undefined,
        tagAliases: tagAliasesList.length > 0 ? tagAliasesList : undefined,
        summary: (p.intro_s || '').replace(/<[^>]+>/g, '').trim(),
        remoteUpdatedAt: p.update_date || p.regist_date || '',
        isOwned,
        isTranslated,
        aiType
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

const KNOWN_WORK_TYPE_CODES = new Set([
  'ACN',
  'ADV',
  'DNV',
  'PZL',
  'QIZ',
  'RPG',
  'SLN',
  'STG',
  'TBL',
  'TYP',
  'ETC',
  'SOU',
  'MUS',
  'MOV',
  'MNG',
  'SCM',
  'NRE',
  'ICG',
  'WBT',
  'KSV',
  'TOL',
  'IMT',
  'AMT',
  'WPD'
]);

const WORK_TYPE_LABEL_MAP: Record<string, string> = {
  ACN: '动作',
  ADV: '冒险',
  DNV: '电子小说',
  PZL: '解谜',
  QIZ: '益智',
  RPG: '角色扮演',
  SLN: '模拟',
  STG: '射击',
  TBL: '桌游',
  TYP: '打字',
  ETC: '其他游戏',
  SOU: '音声·ASMR',
  MUS: '音乐',
  MOV: '视频',
  MNG: '漫画',
  SCM: '剧画',
  NRE: '小说',
  ICG: 'CG·插画',
  WBT: 'Webtoon',
  WPD: 'Webtoon',
  KSV: '声音剧',
  TOL: '工具·软件',
  IMT: '图像素材',
  AMT: '音频素材'
};

function parseSingleHtmlCardChunk(
  chunk: string,
  site: StoreSite,
  floorSlug: string
): StoreWorkItem | null {
  const idMatch =
    chunk.match(/data-list_item_product_id=["']([RVB]J\d{6,8})["']/i) ||
    chunk.match(/data-workno=["']([RVB]J\d{6,8})["']/i) ||
    chunk.match(/data-product_id=["']([RVB]J\d{6,8})["']/i) ||
    chunk.match(/data-prod=["']([RVB]J\d{6,8})["']/i) ||
    chunk.match(/product_id\/([RVB]J\d{6,8})\.html/i);
  if (!idMatch) return null;
  const workId = idMatch[1].toUpperCase();

  // Extract optional GA4 hidden metadata (present on homepage sliders, dc_work_group & recommend parts)
  const ga4WorkName = chunk.match(/data-work_name="([^"]{1,300})"/i)?.[1];
  const ga4MakerId = chunk.match(/data-maker_id="([RVB]G\d{4,10})"/i)?.[1];
  const ga4WorkType = chunk.match(/data-work_type="([A-Z0-9]{2,4})"/i)?.[1];
  const ga4Options = chunk.match(/data-options="([^"]*)"/i)?.[1] || '';
  const ga4PriceRaw = chunk.match(/data-price="(\d+)"/i)?.[1];
  const ga4OfficialPriceRaw = chunk.match(/data-official_price="(\d+)"/i)?.[1];

  // Extract DLsite's rich hidden __product_attributes token list (makerId, workType, AIG/AIP, CHI, genre IDs)
  const attrMatch = chunk.match(/class="[^"]*__product_attributes[^"]*"[^>]*value="([^"]+)"/i);
  let makerId = ga4MakerId ? ga4MakerId.toUpperCase() : '';
  let dlsiteTypeCode = ga4WorkType ? ga4WorkType.toUpperCase() : '';
  let aiType: 'none' | 'partial' | 'full' = floorSlug === 'aix' || floorSlug === 'ai' ? 'full' : 'none';
  let ageRating: 'all' | 'r15' | 'r18' =
    floorSlug === 'home' || floorSlug === 'soft' || floorSlug === 'app' || floorSlug === 'ai' || floorSlug === 'comic'
      ? 'all'
      : 'r18';
  let isTranslated = false;
  let isExclusive = /(?:^|#)OLY(?:#|$)/i.test(ga4Options) || /type_exclusive|専売|专卖|独家/i.test(chunk);
  if (/(?:^|#)(?:CHI|CHI_HANS|CHI_HANT)(?:#|$)/i.test(ga4Options)) isTranslated = true;
  if (/(?:^|#)AIG(?:#|$)/i.test(ga4Options)) aiType = 'full';
  else if (/(?:^|#)AIP(?:#|$)/i.test(ga4Options) && aiType === 'none') aiType = 'partial';

  const tagIds: string[] = [];
  const seenTagId = new Set<string>();
  const addTagId = (rawId: string) => {
    const clean = rawId.trim();
    if (!/^\d{1,5}$/.test(clean)) return;
    const norm = clean.replace(/^0+/, '') || '0';
    if (seenTagId.has(norm)) return;
    seenTagId.add(norm);
    tagIds.push(clean);
  };

  if (attrMatch?.[1]) {
    for (const tok of attrMatch[1].split(',')) {
      const t = tok.trim();
      if (!t) continue;
      const upper = t.toUpperCase();
      if (!makerId && /^[RVB]G\d{4,10}$/.test(upper)) {
        makerId = upper;
      } else if (!dlsiteTypeCode && KNOWN_WORK_TYPE_CODES.has(upper)) {
        dlsiteTypeCode = upper;
      } else if (upper === 'ADL') {
        ageRating = 'r18';
      } else if (upper === 'R15') {
        ageRating = 'r15';
      } else if (upper === 'GEN') {
        ageRating = 'all';
      } else if (upper === 'AIG') {
        aiType = 'full';
      } else if (upper === 'AIP' && aiType === 'none') {
        aiType = 'partial';
      } else if (upper === 'OLY') {
        isExclusive = true;
      } else if (upper === 'CHI' || upper === 'CHI_HANS' || upper === 'CHI_HANT') {
        isTranslated = true;
      } else if (/^\d{1,4}$/.test(t)) {
        addTagId(t);
      }
    }
  }

  // Cover URL (prefer 240x240/main jpg/webp from thumb-candidates, :candidates, data-src, background-image or img src)
  let coverUrl = '';
  const candMatch =
    chunk.match(/:thumb-candidates="\[([^\]]+)\]"/i) ||
    chunk.match(/:candidates="\[([^\]]+)\]"/i);
  if (candMatch?.[1]) {
    const urls = [...candMatch[1].matchAll(/['"]((?:https?:)?\/\/img\.dlsite\.jp\/[^'"]+)['"]/gi)].map(
      (m) => m[1]
    );
    const preferred = urls.find((u) => /\.jpg$/i.test(u)) || urls[0];
    if (preferred) coverUrl = normalizeUrl(preferred);
  }
  if (!coverUrl) {
    const dataSrcMatch = chunk.match(
      /data-src="((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/[^'"\s)]+\.(?:jpg|webp|png))"/i
    );
    if (dataSrcMatch?.[1]) coverUrl = normalizeUrl(dataSrcMatch[1]);
  }
  if (!coverUrl) {
    const bgMatch = chunk.match(
      /background-image:\s*url\(['"]?((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/[^'"\s)]+\.(?:jpg|webp|png))['"]?\)/i
    );
    if (bgMatch?.[1]) coverUrl = normalizeUrl(bgMatch[1]);
  }
  if (!coverUrl) {
    const imgMatch = chunk.match(
      /((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/[^'"\s)]+\.(?:jpg|webp|png))/i
    );
    if (imgMatch?.[1] && !/spacer|blank|1x1/i.test(imgMatch[1])) {
      coverUrl = normalizeUrl(imgMatch[1]);
    }
  }

  // Title
  let title = '';
  const nameBlockMatch =
    chunk.match(
      /<(?:dd|dt|div)[^>]*class="[^"]*(?:work_name|genre_work_name|dc_work_name)[^"]*"[^>]*>([\s\S]*?)<\/(?:dd|dt|div)>/i
    );
  if (nameBlockMatch?.[1]) {
    const anchorTitleAttr = nameBlockMatch[1].match(/<a[^>]*title="([^"]{1,240})"/i)?.[1];
    const anchorInner = nameBlockMatch[1].match(/<a[^>]*>([\s\S]*?)<\/a>/i)?.[1];
    title = decodeHtmlEntities((anchorTitleAttr || (anchorInner ? htmlToPlainText(anchorInner) : '')).trim());
  }
  if (!title) {
    const directAnchorMatch = chunk.match(/<a[^>]*class="[^"]*\bwork_name\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    if (directAnchorMatch?.[1]) {
      title = htmlToPlainText(directAnchorMatch[1]).replace(/\s+/g, ' ').trim();
    }
  }
  if (!title && ga4WorkName) {
    title = decodeHtmlEntities(ga4WorkName).trim();
  }
  if (!title) {
    const altMatch = chunk.match(/\balt="([^"]{2,240})"/i);
    if (altMatch?.[1]) {
      title = decodeHtmlEntities(altMatch[1].replace(/\s*\[[^\]]+\]\s*$/, '').trim());
    }
  }
  if (!title) return null;

  // Circle / Maker + optional author note
  let circleName = '';
  let authorNote = '';
  const makerBlockMatch = chunk.match(
    /<(?:dd|div|p)[^>]*class="[^"]*(?:maker_name|genre_maker_name|dc_maker_name)[^"]*"[^>]*>([\s\S]*?)<\/(?:dd|div|p)>/i
  );
  if (makerBlockMatch?.[1]) {
    const mId = makerBlockMatch[1].match(/maker_id\/([RVB]G\d{4,10})/i)?.[1];
    if (mId && !makerId) makerId = mId.toUpperCase();
    const mAnchor = makerBlockMatch[1].match(/<a[^>]*>([\s\S]*?)<\/a>/i)?.[1];
    circleName = (mAnchor ? htmlToPlainText(mAnchor) : htmlToPlainText(makerBlockMatch[1])).trim();
    const authorSpan = makerBlockMatch[1].match(/<span[^>]*class="[^"]*\bauthor\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    if (authorSpan) {
      authorNote = htmlToPlainText(authorSpan).replace(/\s+/g, ' ').trim();
    }
  }
  if (!circleName) {
    const altMakerMatch = chunk.match(/\balt="[^"]+\[([^\]]{1,80})\]\s*"/i);
    if (altMakerMatch?.[1]) {
      circleName = decodeHtmlEntities(altMakerMatch[1]).trim();
    }
  }

  // Work type code & category label
  if (!dlsiteTypeCode) {
    const wtMatch =
      chunk.match(/work_category[^"]*type_([A-Z0-9]{2,4})/i) ||
      chunk.match(/data-worktype=["']([A-Z0-9]{2,4})["']/i) ||
      chunk.match(/data-work_type=["']([A-Z0-9]{2,4})["']/i);
    if (wtMatch?.[1]) dlsiteTypeCode = wtMatch[1].toUpperCase();
  }
  if (!dlsiteTypeCode && workId.startsWith('BJ')) {
    dlsiteTypeCode = 'MNG';
  }
  const catTextMatch = chunk.match(/<(?:div|span|dd)[^>]*class="[^"]*\bwork_category\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|dd)>/i);
  const rawCategoryLabel = catTextMatch?.[1] ? htmlToPlainText(catTextMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const categoryLabel =
    (rawCategoryLabel && rawCategoryLabel.length <= 24 ? rawCategoryLabel : '') ||
    WORK_TYPE_LABEL_MAP[dlsiteTypeCode] ||
    undefined;

  // Prices (JPY + CNY from embedded currency-price JSON, GA4 attributes, or price text)
  let price = 0;
  let officialPrice = 0;
  let priceCny: number | undefined;
  let officialPriceCny: number | undefined;
  let discountRate = 0;

  const currencyMatches = [...chunk.matchAll(/data-currency_price='(\{[^']+\})'/gi)];
  if (currencyMatches.length > 0) {
    try {
      const curObj = JSON.parse(currencyMatches[0][1]) as { JPY?: number; CNY?: number };
      if (typeof curObj.JPY === 'number') price = Math.round(curObj.JPY);
      if (typeof curObj.CNY === 'number' && curObj.CNY > 0) {
        priceCny = Math.round(curObj.CNY * 100) / 100;
      }
      if (currencyMatches.length > 1) {
        const origObj = JSON.parse(currencyMatches[1][1]) as { JPY?: number; CNY?: number };
        if (typeof origObj.JPY === 'number' && origObj.JPY >= price) {
          officialPrice = Math.round(origObj.JPY);
        }
        if (typeof origObj.CNY === 'number' && origObj.CNY > 0) {
          officialPriceCny = Math.round(origObj.CNY * 100) / 100;
        }
      }
    } catch {
      // Fall through to GA4 / text price parser
    }
  }
  if (price === 0 && ga4PriceRaw) {
    price = Number(ga4PriceRaw) || 0;
    if (ga4OfficialPriceRaw) {
      officialPrice = Number(ga4OfficialPriceRaw) || price;
    }
  }
  if (price === 0) {
    const priceWrap = chunk.match(/class="[^"]*work_price_wrap[^"]*"[^>]*>([\s\S]*?)<\/(?:dd|div)>/i)?.[1] || chunk;
    const jpyCur = priceWrap.match(/class="[^"]*work_price[^"]*"[^>]*>[\s\S]{0,120}?([0-9,]+)\s*(?:<[^>]+>)*\s*(?:&nbsp;|\s)*(?:JPY|円|日元)/i);
    if (jpyCur?.[1]) price = Number(jpyCur[1].replace(/,/g, '')) || 0;
    const jpyOrig = priceWrap.match(/class="[^"]*strike[^"]*"[^>]*>[\s\S]{0,120}?([0-9,]+)\s*(?:<[^>]+>)*\s*(?:&nbsp;|\s)*(?:JPY|円|日元)/i);
    if (jpyOrig?.[1]) officialPrice = Number(jpyOrig[1].replace(/,/g, '')) || 0;
    const rmbCur = priceWrap.match(/class="[^"]*work_price[^"]*"[^>]*>[\s\S]{0,120}?([0-9]+(?:\.[0-9]+)?)\s*(?:<[^>]+>)*\s*(?:&nbsp;|\s)*RMB/i);
    if (rmbCur?.[1]) priceCny = Number(rmbCur[1]) || undefined;
    const rmbOrig = priceWrap.match(/class="[^"]*strike[^"]*"[^>]*>[\s\S]{0,120}?([0-9]+(?:\.[0-9]+)?)\s*(?:<[^>]+>)*\s*(?:&nbsp;|\s)*RMB/i);
    if (rmbOrig?.[1]) officialPriceCny = Number(rmbOrig[1]) || undefined;
  }
  if (!officialPrice || officialPrice < price) officialPrice = price;

  const discMatch = chunk.match(/(\d{1,2})\s*%\s*OFF/i);
  if (discMatch?.[1]) {
    discountRate = Number(discMatch[1]) || 0;
  } else if (officialPrice > price && officialPrice > 0) {
    discountRate = Math.round(((officialPrice - price) / officialPrice) * 100);
  }

  // Tags & genre IDs from search_tag block
  const tags: string[] = [];
  const tagBlock = chunk.match(/<(?:dd|div)[^>]*class="[^"]*search_tag[^"]*"[^>]*>([\s\S]*?)<\/(?:dd|div)>/i);
  if (tagBlock?.[1]) {
    const tagRe = /<a([^>]*)>([\s\S]*?)<\/a>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tagRe.exec(tagBlock[1])) !== null) {
      const gid = (tm[1] || '').match(/\/genre\/(\d{1,5})/i)?.[1];
      if (gid) addTagId(gid);
      const tName = htmlToPlainText(tm[2]).trim();
      if (tName && !tags.includes(tName)) tags.push(tName);
    }
  }

  // Sales / rating / review / sale end date / summary
  const dlMatch =
    chunk.match(new RegExp(`_dl_count_${workId}[^>]*>\\s*([0-9,]+)`, 'i')) ||
    chunk.match(/(?:售出数|販売数|DL数)[^0-9]{0,30}([0-9,]+)/i);
  const dlCount = dlMatch?.[1] ? Number(dlMatch[1].replace(/,/g, '')) : undefined;
  const starMatch = chunk.match(/class="[^"]*\bstar_rating\b[^"]*\bstar_(\d{2})\b[^"]*"[^>]*>\s*\((\d+)\)/i);
  const rateAverage = starMatch?.[1] ? Number(starMatch[1]) / 10 : undefined;
  const rateCount = starMatch?.[2] ? Number(starMatch[2]) : undefined;
  const revMatch = chunk.match(/work_to_review[\s\S]{0,160}?\((\d+)\)/i);
  const reviewCount = revMatch?.[1] ? Number(revMatch[1]) : undefined;
  const periodMatch = chunk.match(/<span[^>]*class="[^"]*\bperiod_date\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const rawPeriod = periodMatch?.[1] ? htmlToPlainText(periodMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const saleEndDate = rawPeriod ? formatSaleEndLocalLabel(rawPeriod) : undefined;
  const summaryMatch = chunk.match(/<dd[^>]*class="[^"]*work_text[^"]*"[^>]*>([\s\S]*?)<\/dd>/i);
  const summary = summaryMatch?.[1] ? htmlToPlainText(summaryMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const productLinkMatch = chunk.match(
    new RegExp(`href="(https://www\\.dlsite\\.com/[a-z]+/work/=/product_id/${workId}\\.html)"`, 'i')
  );
  const productUrl =
    productLinkMatch?.[1] || `https://www.dlsite.com/${floorSlug || site}/work/=/product_id/${workId}.html`;

  const existing = getWork(workId);
  const isOwned = Boolean(existing?.isOwned || existing?.status === 'installed');

  return {
    workId,
    title,
    circleName,
    authorNote: authorNote || undefined,
    makerId: makerId || undefined,
    siteId: floorSlug || site,
    workType: mapDlsiteTypeToWorkType(dlsiteTypeCode),
    dlsiteTypeCode,
    categoryLabel,
    saleEndDate,
    isExclusive: isExclusive || undefined,
    ageRating,
    coverUrl,
    sampleImages: coverUrl ? [coverUrl] : [],
    productUrl,
    price,
    officialPrice,
    priceCny,
    officialPriceCny,
    discountRate,
    dlCount: typeof dlCount === 'number' && Number.isFinite(dlCount) ? dlCount : undefined,
    rateAverage: typeof rateAverage === 'number' && Number.isFinite(rateAverage) ? rateAverage : undefined,
    rateCount: typeof rateCount === 'number' && Number.isFinite(rateCount) ? rateCount : undefined,
    reviewCount: typeof reviewCount === 'number' && Number.isFinite(reviewCount) ? reviewCount : undefined,
    tags,
    tagIds: tagIds.length > 0 ? tagIds : undefined,
    summary,
    remoteUpdatedAt: '',
    isOwned,
    isTranslated,
    aiType
  };
}

function formatSaleEndLocalLabel(rawPeriod: string): string {
  // Convert DLsite JST deadline like "2027年01月29日 23:59 (JST)折扣结束" to local time "2027/1/29 22:59 打折结束"
  const m = rawPeriod.match(/(\d{4})\s*[年/-]\s*(\d{1,2})\s*[月/-]\s*(\d{1,2})\s*日?\s+(\d{1,2}):(\d{2})/);
  if (!m) return rawPeriod;
  const [, ys, ms, ds, hs, mins] = m;
  const isJst = /JST/i.test(rawPeriod);
  const dateObj = isJst
    ? new Date(`${ys}-${ms.padStart(2, '0')}-${ds.padStart(2, '0')}T${hs.padStart(2, '0')}:${mins}:00+09:00`)
    : new Date(Number(ys), Number(ms) - 1, Number(ds), Number(hs), Number(mins));
  if (Number.isNaN(dateObj.getTime())) return rawPeriod;
  const y = dateObj.getFullYear();
  const mo = dateObj.getMonth() + 1;
  const d = dateObj.getDate();
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${y}/${mo}/${d} ${hh}:${mm} 打折结束`;
}

function parseStoreCardsFromHtml(
  html: string,
  site: StoreSite,
  floorSlug: string,
  limit = 60
): StoreWorkItem[] {
  const items: StoreWorkItem[] = [];
  const seen = new Set<string>();

  const pushChunk = (chunk: string) => {
    if (items.length >= limit) return;
    const item = parseSingleHtmlCardChunk(chunk, site, floorSlug);
    if (!item || seen.has(item.workId)) return;
    seen.add(item.workId);
    items.push(item);
  };

  // Strategy 1: Standard FSR / search result list items
  const fsrParts = html.split(/<li[^>]*data-component="search-result-item"[^>]*>/i);
  if (fsrParts.length > 1) {
    for (let i = 1; i < fsrParts.length && items.length < limit; i++) {
      pushChunk(fsrParts[i].slice(0, 12000));
    }
    if (items.length > 0) return items;
  }

  // Strategy 2: Ranking table rows (ranking/day, ranking/week)
  const rankParts = html.split(/<td[^>]*class="[^"]*\bwork_1col_thumb\b[^"]*"[^>]*>/i);
  if (rankParts.length > 1) {
    for (let i = 1; i < rankParts.length && items.length < limit; i++) {
      // Include previous ranking_count cell (last 500 chars of previous part) for dl_count
      const prefix = rankParts[i - 1].slice(-500);
      pushChunk(prefix + rankParts[i].slice(0, 12000));
    }
    if (items.length > 0) return items;
  }

  // Strategy 3: Genre/books push cards (e.g. /books/works/comic, magazine, oneshot)
  const genreParts = html.split(/<li[^>]*class="[^"]*\bgenre_work_item\b[^"]*"[^>]*>/i);
  if (genreParts.length > 1) {
    for (let i = 1; i < genreParts.length && items.length < limit; i++) {
      pushChunk(genreParts[i].slice(0, 9000));
    }
    if (items.length > 0) return items;
  }

  // Strategy 4: Legacy search_result_img_box_inner cards
  const legacyParts = html.split(/<li[^>]*class="[^"]*\bsearch_result_img_box_inner\b[^"]*"[^>]*>/i);
  if (legacyParts.length > 1) {
    for (let i = 1; i < legacyParts.length && items.length < limit; i++) {
      pushChunk(legacyParts[i].slice(0, 12000));
    }
    if (items.length > 0) return items;
  }

  return items;
}

async function enrichStoreCardsWithBatchStats(
  items: StoreWorkItem[],
  site: StoreSite,
  floorSlug: string
): Promise<StoreWorkItem[]> {
  if (items.length === 0) return items;
  const ajaxSlug = floorSlug === 'aix' ? 'maniax' : floorSlug || site;
  const statsMap = await fetchBatchInfoAjax(
    items.map((it) => it.workId),
    ajaxSlug
  ).catch(() => ({} as Record<string, InfoAjaxEntry>));

  return items.map((item) => {
    const stat = statsMap[item.workId];
    if (!stat) return item;
    let coverUrl = item.coverUrl;
    if (!coverUrl && stat.work_image) {
      coverUrl = normalizeUrl(stat.work_image);
    }
    const price =
      typeof stat.price === 'number' && stat.price >= 0 ? stat.price : item.price;
    const officialPrice =
      typeof stat.official_price === 'number' && stat.official_price > 0
        ? stat.official_price
        : item.officialPrice || price;
    const priceCny = Number(stat.locale_price?.zh_CN || 0) || item.priceCny;
    const officialPriceCny =
      Number(stat.locale_official_price?.zh_CN || 0) || item.officialPriceCny;
    const discountRate =
      typeof stat.discount_rate === 'number' && stat.discount_rate > 0
        ? stat.discount_rate
        : item.discountRate ||
          (officialPrice > price && officialPrice > 0
            ? Math.round(((officialPrice - price) / officialPrice) * 100)
            : 0);
    const isTranslated =
      item.isTranslated ||
      Boolean(
        stat.translation_info?.is_child ||
          stat.translation_info?.original_workno ||
          (stat.translation_info?.lang && stat.translation_info.lang.toUpperCase() !== 'JPN')
      );
    return {
      ...item,
      title: item.title || stat.work_name || item.workId,
      coverUrl,
      makerId: item.makerId || stat.maker_id || undefined,
      price,
      officialPrice,
      priceCny,
      officialPriceCny,
      discountRate,
      dlCount: typeof stat.dl_count === 'number' ? stat.dl_count : item.dlCount,
      rateAverage:
        typeof stat.rate_average_2dp === 'number' ? stat.rate_average_2dp : item.rateAverage,
      rateCount: typeof stat.rate_count === 'number' ? stat.rate_count : item.rateCount,
      reviewCount: typeof stat.review_count === 'number' ? stat.review_count : item.reviewCount,
      isTranslated
    };
  });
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
  const res = await fetchWith429Retry(url, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    if (res.status === 429) {
      throw new Error('DLsite 访问频率受限 (HTTP 429)，请稍等几秒再点重试（使用共享代理节点时可尝试切换节点）');
    }
    throw new Error(`商店加载失败 (HTTP ${res.status})`);
  }

  const html = await res.text();
  const excludedTags = getSettings().excludedTags || [];
  const candidateLimit = excludedTags.length > 0 ? Math.min(Math.max(limit * 2, limit + 24), 80) : limit;

  // Primary zero-rate-limit path: parse full cards directly from the already-fetched HTML
  // (includes cover, title, circle, JPY+CNY price, discount, tags, genre IDs & AI flags)
  const parsedCards = parseStoreCardsFromHtml(html, site, floorSlug, candidateLimit);
  if (parsedCards.length > 0) {
    const filtered =
      excludedTags.length > 0
        ? parsedCards.filter((it) => !doesWorkMatchExcludedTags(it, excludedTags)).slice(0, limit)
        : parsedCards.slice(0, limit);
    return enrichStoreCardsWithBatchStats(filtered, site, floorSlug);
  }

  // Fallback for pages with non-standard card markup
  const workIds = extractProductIdsFromHtml(html, candidateLimit);
  if (workIds.length === 0) {
    return [];
  }

  const items = await hydrateWorkIds(workIds, site, 8, floorSlug);
  if (excludedTags.length > 0) {
    return items.filter((it) => !doesWorkMatchExcludedTags(it, excludedTags)).slice(0, limit);
  }
  return items;
}

export async function fetchStoreCategoryRanking(
  site: StoreSite,
  category: 'game' | 'video' | 'voice' | 'comic' | 'cg',
  limit = 20
): Promise<StoreWorkItem[]> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie(getSettings().locale);
  const url = resolveCategoryRankingUrl(site, category);
  const res = await fetchWith429Retry(url, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) return [];
  const html = await res.text();
  const tableIdx = html.indexOf('ranking_table');
  const rankChunk = tableIdx >= 0 ? html.slice(tableIdx) : html;
  const excludedTags = getSettings().excludedTags || [];
  const candidateLimit = excludedTags.length > 0 ? Math.min(Math.max(limit * 2, limit + 20), 60) : limit;

  const parsedCards = parseStoreCardsFromHtml(rankChunk, site, site, candidateLimit);
  if (parsedCards.length > 0) {
    const filtered =
      excludedTags.length > 0
        ? parsedCards.filter((it) => !doesWorkMatchExcludedTags(it, excludedTags)).slice(0, limit)
        : parsedCards.slice(0, limit);
    return enrichStoreCardsWithBatchStats(filtered, site, site);
  }

  const workIds = extractProductIdsFromHtml(rankChunk, candidateLimit);
  if (workIds.length === 0) return [];
  const hydrated = await hydrateWorkIds(workIds, site, 8, site);
  if (excludedTags.length > 0) {
    return hydrated.filter((it) => !doesWorkMatchExcludedTags(it, excludedTags)).slice(0, limit);
  }
  return hydrated;
}

function parseHomeHtmlCardList(
  fragment: string,
  site: StoreSite,
  floorSlug: string,
  limit = 24
): StoreWorkItem[] {
  const items: StoreWorkItem[] = [];
  const seen = new Set<string>();
  const pushChunk = (chunk: string) => {
    if (items.length >= limit) return;
    const item = parseSingleHtmlCardChunk(chunk, site, floorSlug);
    if (!item || seen.has(item.workId)) return;
    seen.add(item.workId);
    items.push(item);
  };

  // Strategy A: split by swiper-slide / dc_work_list_item / n_worklist_item
  const splitPatterns = [
    /<li[^>]*class="[^"]*\b(?:swiper-slide|dc_work_list_item)\b[^"]*"[^>]*>/i,
    /<div[^>]*class="[^"]*\bn_worklist_item\b[^"]*"[^>]*>/i,
    /<div[^>]*class="[^"]*ga4_event_item_[RVB]J\d{6,8}[^"]*"/i
  ];
  for (const re of splitPatterns) {
    const parts = fragment.split(re);
    if (parts.length > 1) {
      for (let i = 1; i < parts.length && items.length < limit; i++) {
        // For ga4_event_item split, include the attributes inside the matched div by inspecting raw match
        pushChunk(parts[i].slice(0, 7500));
      }
      if (items.length > 0) return items;
    }
  }

  return parseStoreCardsFromHtml(fragment, site, floorSlug, limit);
}

function parseNuxtDataFromHtml(html: string): Record<string, any> | null {
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m?.[1]) return null;
  try {
    const arr = JSON.parse(m[1]) as unknown[];
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const cache = new Map<number, any>();
    const revive = (idx: unknown, depth = 0): any => {
      if (typeof idx !== 'number') return idx;
      if (depth > 12) return null;
      if (cache.has(idx)) return cache.get(idx);
      const val = arr[idx];
      if (val === null || typeof val !== 'object') return val;
      if (Array.isArray(val)) {
        if (
          typeof val[0] === 'string' &&
          (val[0] === 'ShallowReactive' ||
            val[0] === 'Reactive' ||
            val[0] === 'Ref' ||
            val[0] === 'EmptyRef' ||
            val[0] === 'Set' ||
            val[0] === 'Map')
        ) {
          const unwrapped = revive(val[1], depth + 1);
          cache.set(idx, unwrapped);
          return unwrapped;
        }
        const out: any[] = [];
        cache.set(idx, out);
        for (const el of val) out.push(revive(el, depth + 1));
        return out;
      }
      const out: Record<string, any> = {};
      cache.set(idx, out);
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        out[k] = revive(v, depth + 1);
      }
      return out;
    };
    const root = revive(0, 0);
    return root && typeof root === 'object' ? (root as Record<string, any>) : null;
  } catch {
    return null;
  }
}

function mapNuxtProductToStoreItem(
  rawProd: Record<string, any> | null | undefined,
  site: StoreSite,
  floorSlug: string
): StoreWorkItem | null {
  if (!rawProd || typeof rawProd !== 'object') return null;
  const prod = rawProd.product && typeof rawProd.product === 'object' ? rawProd.product : rawProd;
  const rawId = typeof prod.product_id === 'string' ? prod.product_id.trim().toUpperCase() : '';
  if (!/^[RVB]J\d{6,9}$/.test(rawId)) return null;
  const title = typeof prod.work_name === 'string' ? prod.work_name.trim() : '';
  if (!title) return null;

  const makerObj = prod.maker && typeof prod.maker === 'object' ? prod.maker : {};
  const makerId =
    typeof makerObj.maker_id === 'string' && makerObj.maker_id.trim()
      ? makerObj.maker_id.trim().toUpperCase()
      : undefined;
  const circleName = typeof makerObj.maker_name === 'string' ? makerObj.maker_name.trim() : '';

  const wtObj = prod.work_type && typeof prod.work_type === 'object' ? prod.work_type : {};
  const dlsiteTypeCode =
    typeof wtObj.work_type_value === 'string' ? wtObj.work_type_value.trim().toUpperCase() : '';
  const categoryLabel =
    (typeof wtObj.work_type_name === 'string' && wtObj.work_type_name.trim()
      ? wtObj.work_type_name.trim()
      : undefined) ||
    WORK_TYPE_LABEL_MAP[dlsiteTypeCode] ||
    undefined;

  const imgMain = prod.image_main && typeof prod.image_main === 'object' ? prod.image_main : {};
  const coverUrl = normalizeUrl(
    (typeof imgMain.resized_url === 'string' && imgMain.resized_url) ||
      (typeof imgMain.original_url === 'string' && imgMain.original_url) ||
      ''
  );

  const curPrice = prod.currency_price && typeof prod.currency_price === 'object' ? prod.currency_price : {};
  const curOfficial =
    prod.currency_official_price && typeof prod.currency_official_price === 'object'
      ? prod.currency_official_price
      : {};
  const price = Math.round(Number(curPrice.JPY ?? prod.price ?? 0)) || 0;
  const officialPrice = Math.round(Number(curOfficial.JPY ?? prod.official_price ?? price)) || price;
  const rawCny = Number(curPrice.CNY || 0);
  const rawOfficialCny = Number(curOfficial.CNY || 0);
  const priceCny = rawCny > 0 ? Math.round(rawCny * 100) / 100 : undefined;
  const officialPriceCny = rawOfficialCny > 0 ? Math.round(rawOfficialCny * 100) / 100 : undefined;

  const discObj = prod.discount && typeof prod.discount === 'object' ? prod.discount : {};
  let discountRate = Number(discObj.discount_rate || 0) || 0;
  if (!discountRate && officialPrice > price && officialPrice > 0) {
    discountRate = Math.round(((officialPrice - price) / officialPrice) * 100);
  }

  const options: string[] = Array.isArray(prod.options)
    ? prod.options.filter((o: unknown): o is string => typeof o === 'string')
    : [];
  const isExclusive = options.includes('OLY');
  const transInfo =
    prod.translation_info && typeof prod.translation_info === 'object' ? prod.translation_info : {};
  const isTranslated = Boolean(
    transInfo.is_child ||
      transInfo.original_workno ||
      (typeof transInfo.lang === 'string' && transInfo.lang && transInfo.lang.toUpperCase() !== 'JPN') ||
      options.some((o) => o === 'CHI' || o === 'CHI_HANS' || o === 'CHI_HANT')
  );
  const isFullAi = floorSlug === 'aix' || floorSlug === 'ai' || options.includes('AIG');
  const isPartialAi = !isFullAi && options.includes('AIP');
  const aiType: 'none' | 'partial' | 'full' = isFullAi ? 'full' : isPartialAi ? 'partial' : 'none';

  const tags: string[] = [];
  const tagIds: string[] = [];
  if (Array.isArray(prod.genres)) {
    for (const g of prod.genres) {
      if (!g || typeof g !== 'object') continue;
      if (typeof g.genre_name === 'string' && g.genre_name.trim() && !tags.includes(g.genre_name.trim())) {
        tags.push(g.genre_name.trim());
      }
      const gKey = String(g.genre_key ?? g.id ?? '').trim();
      if (/^\d{1,5}$/.test(gKey) && !tagIds.includes(gKey)) {
        tagIds.push(gKey);
      }
    }
  }

  const ratingObj = prod.rating && typeof prod.rating === 'object' ? prod.rating : {};
  const reviewObj = prod.review && typeof prod.review === 'object' ? prod.review : {};
  const rateAverage =
    typeof ratingObj.average === 'number' && ratingObj.average > 0 ? ratingObj.average : undefined;
  const rateCount =
    typeof ratingObj.count === 'number' && ratingObj.count > 0 ? ratingObj.count : undefined;
  const reviewCount =
    typeof reviewObj.count === 'number' && reviewObj.count > 0 ? reviewObj.count : undefined;
  const dlCount = typeof prod.dl_count === 'number' && prod.dl_count > 0 ? prod.dl_count : undefined;

  const existing = getWork(rawId);
  const isOwned = Boolean(existing?.isOwned || existing?.status === 'installed');
  const productUrl =
    (typeof prod.url === 'string' && prod.url.startsWith('http') ? prod.url : '') ||
    `https://www.dlsite.com/${floorSlug || site}/work/=/product_id/${rawId}.html`;

  return {
    workId: rawId,
    title,
    circleName,
    makerId,
    siteId: typeof prod.site_id === 'string' && prod.site_id ? prod.site_id : floorSlug || site,
    workType: mapDlsiteTypeToWorkType(dlsiteTypeCode),
    dlsiteTypeCode,
    categoryLabel,
    isExclusive: isExclusive || undefined,
    coverUrl,
    sampleImages: coverUrl ? [coverUrl] : [],
    productUrl,
    price,
    officialPrice,
    priceCny,
    officialPriceCny,
    discountRate,
    dlCount,
    rateAverage,
    rateCount,
    reviewCount,
    tags,
    tagIds: tagIds.length > 0 ? tagIds : undefined,
    summary: typeof prod.short_introduction === 'string' ? prod.short_introduction.trim() : '',
    remoteUpdatedAt: typeof prod.release_date === 'string' ? prod.release_date : '',
    isOwned,
    isTranslated,
    aiType
  };
}

function extractNuxtTopHomeData(
  html: string,
  site: StoreSite,
  floorSlug: string,
  floor: StoreFloor
): {
  translationItems: StoreWorkItem[];
  rankingTabs: StoreHomeSectionTab[];
  rankingTitle: string;
} {
  const root = parseNuxtDataFromHtml(html);
  const dataObj = root?.data && typeof root.data === 'object' ? (root.data as Record<string, any>) : {};

  let translationItems: StoreWorkItem[] = [];
  const rankingTabs: StoreHomeSectionTab[] = [];
  let rankingTitle =
    floor === 'ai'
      ? site === 'maniax'
        ? 'AI生成作品人气排行榜（24小时）'
        : 'AI生成作品人气排行榜（30日）'
      : '同人作品人气排行榜（7日）';

  const catLabelMap: Record<string, string> =
    floor === 'ai'
      ? {
          all: '综合排行榜',
          game: '游戏・视频排行榜',
          comic: '漫画排行榜',
          cg: 'CG排行榜',
          tool: '工具/软件排行榜'
        }
      : {
          all: '综合排行榜',
          game: '游戏・视频排行榜',
          comic: '漫画・CG排行榜',
          voice: '音声・ASMR・音乐排行榜'
        };

  const catOrder = ['all', 'game', 'comic', 'cg', 'voice', 'tool'];

  for (const [k, v] of Object.entries(dataObj)) {
    if (!v || typeof v !== 'object') continue;
    const inner = v.data && typeof v.data === 'object' ? v.data : null;
    if (!inner) continue;

    if (k.startsWith('floorTopRanking') && Array.isArray(inner.categories)) {
      if (k.includes(':day:')) {
        rankingTitle = floor === 'ai' ? 'AI生成作品人气排行榜（24小时）' : '同人作品人气排行榜（24小时）';
      } else if (k.includes(':month:')) {
        rankingTitle = floor === 'ai' ? 'AI生成作品人气排行榜（30日）' : '同人作品人气排行榜（30日）';
      } else if (k.includes(':week:')) {
        rankingTitle = floor === 'ai' ? 'AI生成作品人气排行榜（7日）' : '同人作品人气排行榜（7日）';
      }

      const rawCats: Array<{ key: string; products: any[] }> = [];
      for (const cat of inner.categories) {
        if (!cat || typeof cat !== 'object' || !Array.isArray(cat.products)) continue;
        const key = String(cat.key || 'all').toLowerCase();
        rawCats.push({ key, products: cat.products });
      }
      rawCats.sort((a, b) => {
        const ia = catOrder.indexOf(a.key);
        const ib = catOrder.indexOf(b.key);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

      for (const rc of rawCats) {
        const items: StoreWorkItem[] = [];
        const seen = new Set<string>();
        for (const entry of rc.products) {
          const mapped = mapNuxtProductToStoreItem(entry, site, floorSlug);
          if (!mapped || seen.has(mapped.workId)) continue;
          seen.add(mapped.workId);
          items.push(mapped);
          if (items.length >= 20) break;
        }
        if (items.length > 0) {
          const rankCat: 'game' | 'comic' | 'voice' | 'cg' | undefined =
            rc.key === 'game' || rc.key === 'comic' || rc.key === 'voice' || rc.key === 'cg'
              ? rc.key
              : undefined;
          rankingTabs.push({
            key: rc.key,
            label: catLabelMap[rc.key] || rc.key,
            items,
            showRankBadge: true,
            moreAction:
              floor === 'doujin' && rankCat
                ? {
                    kind: 'category',
                    floor,
                    mode: 'ranking',
                    label: catLabelMap[rc.key] || '排行榜',
                    filters: { rankingCategory: rankCat }
                  }
                : {
                    kind: 'category',
                    floor,
                    mode: 'ranking',
                    label: '排行榜'
                  }
          });
        }
      }
    } else if (
      Array.isArray(inner.products) &&
      inner.products.length > 0 &&
      !('recommend_data' in inner) &&
      translationItems.length === 0
    ) {
      const items: StoreWorkItem[] = [];
      const seen = new Set<string>();
      for (const p of inner.products) {
        const mapped = mapNuxtProductToStoreItem(p, site, floorSlug);
        if (!mapped || seen.has(mapped.workId)) continue;
        seen.add(mapped.workId);
        items.push(mapped);
        if (items.length >= 20) break;
      }
      translationItems = items;
    }
  }

  return { translationItems, rankingTabs, rankingTitle };
}

async function fetchRecommendPartsUrl(
  url: string,
  site: StoreSite,
  floorSlug: string,
  limit = 20
): Promise<{ title?: string; moreUrl?: string; items: StoreWorkItem[] }> {
  try {
    const res = await fetchWith429Retry(
      url,
      {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      },
      1
    );
    if (!res.ok) return { items: [] };
    const json = (await res.json()) as Array<{
      pickup_title?: string;
      text?: string;
      more_button_url?: string;
      html?: string;
    }>;
    if (!Array.isArray(json) || json.length === 0) return { items: [] };
    const allItems: StoreWorkItem[] = [];
    const seen = new Set<string>();
    let title: string | undefined;
    let moreUrl: string | undefined;
    for (const part of json) {
      if (!title && part.pickup_title) {
        title = htmlToPlainText(part.pickup_title).replace(/\s+/g, ' ').trim();
      }
      if (!moreUrl && part.more_button_url) {
        moreUrl = part.more_button_url;
      }
      if (part.html) {
        const parsed = parseHomeHtmlCardList(part.html, site, floorSlug, limit);
        for (const it of parsed) {
          if (seen.has(it.workId)) continue;
          seen.add(it.workId);
          allItems.push(it);
          if (allItems.length >= limit) break;
        }
      }
      if (allItems.length >= limit) break;
    }
    return { title, moreUrl, items: allItems };
  } catch {
    return { items: [] };
  }
}

function parseDcWorkGroups(
  html: string,
  site: StoreSite,
  floorSlug: string,
  maxGroups = 12
): StoreHomeCampaignGroup[] {
  const groups: StoreHomeCampaignGroup[] = [];
  const seenUrls = new Set<string>();
  const parts = html.split(/<div[^>]*class="[^"]*\bdc_work_group\b[^"]*"[^>]*>/i);
  for (let i = 1; i < parts.length && groups.length < maxGroups; i++) {
    const seg = parts[i].slice(0, 22000);
    const headerMatch = seg.match(
      /<div[^>]*class="[^"]*\bdc_work_group_header\b[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class="[^"]*\bdc_work_group_body\b/i
    );
    if (!headerMatch?.[1]) continue;
    const hHtml = headerMatch[1];
    const hrefRaw = hHtml.match(/<a[^>]+href="([^"]+)"/i)?.[1] || '';
    const url = decodeHtmlEntities(hrefRaw).trim();
    const absUrl = url.startsWith('//')
      ? `https:${url}`
      : url.startsWith('/')
        ? `https://www.dlsite.com${url}`
        : url;
    if (!absUrl || !/^https?:\/\/(?:www\.)?dlsite\.com\//i.test(absUrl)) continue;
    if (/\/modpub\/lp\/|custom_genres|coupon/i.test(absUrl)) continue;

    const titleRaw = hHtml.match(/<h2[^>]*class="[^"]*\bdc_title\b[^"]*"[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || '';
    const title = htmlToPlainText(titleRaw).replace(/\s+/g, ' ').trim();
    const labelRaw = hHtml.match(/<div[^>]*class="[^"]*\bdc_label\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
    const label = htmlToPlainText(labelRaw).replace(/\s+/g, ' ').trim();
    const periodRaw = hHtml.match(/<div[^>]*class="[^"]*\bdc_period\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
    const periodText = htmlToPlainText(periodRaw).replace(/\s+/g, ' ').trim();

    if (!title) continue;
    if (/优惠券|優惠券|クーポン|coupon/i.test(`${title} ${label}`)) continue;
    if (seenUrls.has(absUrl)) continue;
    seenUrls.add(absUrl);

    const bodyStart = seg.indexOf('dc_work_group_body');
    const bodySeg = bodyStart >= 0 ? seg.slice(bodyStart) : seg;
    const items = parseHomeHtmlCardList(bodySeg, site, floorSlug, 3);
    if (items.length === 0) continue;

    groups.push({
      id: `dc-${floorSlug}-${groups.length}`,
      title,
      label: label && label !== 'ピックアップ' ? label : undefined,
      periodText: periodText || undefined,
      url: absUrl,
      items
    });
  }
  return groups;
}

interface ClassicHeadingSegment {
  kind: 'title_01' | 'work_subheading' | 'new_worklist_heading';
  title: string;
  link: string;
  html: string;
}

function parseClassicHeadingSegments(html: string): ClassicHeadingSegment[] {
  const markerRe =
    /<(h[23]|div)[^>]*class="([^"]*(?:\btitle_01\b|\bwork_subheading\b|\bnew_worklist_heading\b)[^"]*)"[^>]*>([\s\S]*?)<\/\1>/gi;
  const rawMarkers: Array<{
    idx: number;
    end: number;
    kind: ClassicHeadingSegment['kind'];
    title: string;
    link: string;
  }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(html)) !== null) {
    const cls = m[2];
    const kind: ClassicHeadingSegment['kind'] = /\bnew_worklist_heading\b/.test(cls)
      ? 'new_worklist_heading'
      : /\bwork_subheading\b/.test(cls)
        ? 'work_subheading'
        : 'title_01';
    const rawInner = m[3];
    const linkMatch = rawInner.match(/<a[^>]+href="([^"]+)"/i);
    const link = linkMatch?.[1] ? decodeHtmlEntities(linkMatch[1]).trim() : '';
    // Strip trailing "more" anchor text from title_01 headings
    const cleanedInner = rawInner.replace(/<a[^>]*class="[^"]*(?:more|view_all|link_more)[^"]*"[^>]*>[\s\S]*?<\/a>/gi, '');
    const title = htmlToPlainText(cleanedInner)
      .replace(/查看所有排行榜|查看所有正在打折的作品|查看所有预约受理中的作品|综合排行榜查看全部|查看全部/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    rawMarkers.push({ idx: m.index, end: m.index + m[0].length, kind, title, link });
  }

  const results: ClassicHeadingSegment[] = [];
  for (let i = 0; i < rawMarkers.length; i++) {
    const cur = rawMarkers[i];
    if (!cur.title) continue;
    const nextIdx = i + 1 < rawMarkers.length ? rawMarkers[i + 1].idx : cur.end + 40000;
    const seg = html.slice(cur.end, Math.min(nextIdx, cur.end + 85000));
    results.push({
      kind: cur.kind,
      title: cur.title,
      link: cur.link,
      html: seg
    });
  }
  return results;
}

async function finalizeStoreHomeSections(
  sections: StoreHomeSection[],
  site: StoreSite,
  floorSlug: string
): Promise<StoreHomeSection[]> {
  const excludedTags = getSettings().excludedTags || [];

  // Collect all unique workIds missing priceCny or rateCount for one fast batch ajax enrichment
  const idsNeedingStats = new Set<string>();
  const visitItems = (items?: StoreWorkItem[]) => {
    if (!items) return;
    for (const it of items) {
      if (idsNeedingStats.size >= 140) break;
      if (it.priceCny === undefined || it.rateCount === undefined) {
        idsNeedingStats.add(it.workId);
      }
    }
  };
  for (const sec of sections) {
    visitItems(sec.items);
    if (sec.tabs) {
      for (const tab of sec.tabs) visitItems(tab.items);
    }
    if (sec.campaignGroups) {
      for (const cg of sec.campaignGroups) visitItems(cg.items);
    }
    if (sec.releaseGroups) {
      for (const rg of sec.releaseGroups) visitItems(rg.items);
    }
  }

  let statsMap: Record<string, InfoAjaxEntry> = {};
  if (idsNeedingStats.size > 0) {
    const ajaxSlug = floorSlug === 'aix' ? 'maniax' : floorSlug || site;
    statsMap = await fetchBatchInfoAjax(Array.from(idsNeedingStats), ajaxSlug).catch(
      () => ({} as Record<string, InfoAjaxEntry>)
    );
  }

  const patchAndFilter = (items?: StoreWorkItem[]): StoreWorkItem[] => {
    if (!items || items.length === 0) return [];
    const enriched = items.map((item) => {
      const stat = statsMap[item.workId];
      if (!stat) return item;
      const coverUrl = item.coverUrl || (stat.work_image ? normalizeUrl(stat.work_image) : '');
      const price = typeof stat.price === 'number' && stat.price >= 0 ? stat.price : item.price;
      const officialPrice =
        typeof stat.official_price === 'number' && stat.official_price > 0
          ? stat.official_price
          : item.officialPrice || price;
      const priceCny = Number(stat.locale_price?.zh_CN || 0) || item.priceCny;
      const officialPriceCny = Number(stat.locale_official_price?.zh_CN || 0) || item.officialPriceCny;
      const discountRate =
        typeof stat.discount_rate === 'number' && stat.discount_rate > 0
          ? stat.discount_rate
          : item.discountRate ||
            (officialPrice > price && officialPrice > 0
              ? Math.round(((officialPrice - price) / officialPrice) * 100)
              : 0);
      const isTranslated =
        item.isTranslated ||
        Boolean(
          stat.translation_info?.is_child ||
            stat.translation_info?.original_workno ||
            (stat.translation_info?.lang && stat.translation_info.lang.toUpperCase() !== 'JPN')
        );
      return {
        ...item,
        title: item.title || stat.work_name || item.workId,
        coverUrl,
        makerId: item.makerId || stat.maker_id || undefined,
        price,
        officialPrice,
        priceCny,
        officialPriceCny,
        discountRate,
        dlCount: typeof stat.dl_count === 'number' ? stat.dl_count : item.dlCount,
        rateAverage: typeof stat.rate_average_2dp === 'number' ? stat.rate_average_2dp : item.rateAverage,
        rateCount: typeof stat.rate_count === 'number' ? stat.rate_count : item.rateCount,
        reviewCount: typeof stat.review_count === 'number' ? stat.review_count : item.reviewCount,
        isTranslated
      };
    });
    if (excludedTags.length > 0) {
      return enriched.filter((it) => !doesWorkMatchExcludedTags(it, excludedTags));
    }
    return enriched;
  };

  const finalSections: StoreHomeSection[] = [];
  for (const sec of sections) {
    if (sec.kind === 'tabs' || sec.kind === 'detailed_tabs') {
      const nextTabs = (sec.tabs || [])
        .map((t) => ({ ...t, items: patchAndFilter(t.items) }))
        .filter((t) => t.items.length > 0);
      if (nextTabs.length > 0) {
        finalSections.push({ ...sec, tabs: nextTabs });
      }
    } else if (sec.kind === 'campaign_groups') {
      const nextGroups = (sec.campaignGroups || [])
        .map((cg) => ({ ...cg, items: patchAndFilter(cg.items) }))
        .filter((cg) => cg.items.length > 0);
      if (nextGroups.length > 0) {
        finalSections.push({ ...sec, campaignGroups: nextGroups });
      }
    } else if (sec.kind === 'latest_feed') {
      const nextReleaseGroups = (sec.releaseGroups || [])
        .map((rg) => {
          const filteredItems = patchAndFilter(rg.items);
          return {
            ...rg,
            items: filteredItems,
            totalCount:
              excludedTags.length > 0
                ? filteredItems.length
                : rg.totalCount && rg.totalCount > filteredItems.length
                  ? rg.totalCount
                  : filteredItems.length
          };
        })
        .filter((rg) => rg.items.length > 0);
      if (nextReleaseGroups.length > 0) {
        finalSections.push({ ...sec, releaseGroups: nextReleaseGroups });
      }
    } else {
      const nextItems = patchAndFilter(sec.items);
      if (nextItems.length > 0) {
        finalSections.push({ ...sec, items: nextItems });
      }
    }
  }
  return finalSections;
}

function getJstDateStringOffset(daysOffset: number): string {
  const jst = new Date(Date.now() + 9 * 3600 * 1000 + daysOffset * 86400 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftIsoDateDays(isoDate: string, daysDelta: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + daysDelta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function formatReleaseGroupBatchLabels(jstDateStr: string): {
  title: string;
  batchShortLabel: string;
} {
  // JST midnight (00:00 +09:00) corresponds to local time (e.g., 23:00 previous day in UTC+8)
  const dt = new Date(`${jstDateStr}T00:00:00+09:00`);
  if (Number.isNaN(dt.getTime())) {
    return { title: `${jstDateStr} 更新 发售作品`, batchShortLabel: jstDateStr };
  }
  const y = dt.getFullYear();
  const m = dt.getMonth() + 1;
  const d = dt.getDate();
  const h = dt.getHours();
  return {
    title: `${y}年${m}月${d}日 ${h}点 更新 发售作品`,
    batchShortLabel: `${d}日${h}点`
  };
}

async function fetchSingleDayNewItems(
  slug: string,
  site: StoreSite,
  jstDateStr: string,
  isToday: boolean,
  limit = 120
): Promise<{ totalCount: number; items: StoreWorkItem[] }> {
  const cdate = jstDateStr.slice(0, 7);
  const url = isToday
    ? `https://www.dlsite.com/${slug}/new`
    : `https://www.dlsite.com/${slug}/new/=/date/${jstDateStr}/cdate/${cdate}`;
  try {
    const res = await fetchWith429Retry(
      url,
      {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      },
      1
    );
    if (!res.ok) return { totalCount: 0, items: [] };
    const html = await res.text();
    const headM = html.match(/<h3[^>]+class="[^"]*work_update[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
    const countM = headM?.[1] ? htmlToPlainText(headM[1]).match(/[（(]\s*(\d+)/) : null;
    const items = parseHomeHtmlCardList(html, site, slug, limit);
    const totalCount = countM?.[1] ? Math.max(Number(countM[1]), items.length) : items.length;
    return { totalCount, items };
  } catch {
    return { totalCount: 0, items: [] };
  }
}

async function fetchFloorLatestReleaseGroupsForDates(
  site: StoreSite,
  floorSlug: string,
  jstDates: string[],
  includeAllAgesOnR18 = false
): Promise<StoreHomeReleaseGroup[]> {
  const todayStr = getJstDateStringOffset(0);
  const results = await Promise.all(
    jstDates.map(async (jstDate) => {
      const isToday = jstDate === todayStr;
      const [primary, secondary] = await Promise.all([
        fetchSingleDayNewItems(floorSlug, site, jstDate, isToday, 120),
        includeAllAgesOnR18
          ? fetchSingleDayNewItems('home', 'home', jstDate, isToday, 40)
          : Promise.resolve({ totalCount: 0, items: [] as StoreWorkItem[] })
      ]);
      const merged: StoreWorkItem[] = [];
      const seen = new Set<string>();
      for (const it of [...primary.items, ...secondary.items]) {
        if (seen.has(it.workId)) continue;
        seen.add(it.workId);
        merged.push(it);
      }
      if (merged.length === 0) return null;
      const { title, batchShortLabel } = formatReleaseGroupBatchLabels(jstDate);
      return {
        id: `rel-${floorSlug}-${jstDate}`,
        title,
        jstDate,
        batchShortLabel,
        totalCount: Math.max(primary.totalCount + secondary.totalCount, merged.length),
        items: merged
      } as StoreHomeReleaseGroup;
    })
  );
  return results.filter((g): g is StoreHomeReleaseGroup => Boolean(g));
}

async function fetchFloorLatestReleaseGroups(
  site: StoreSite,
  floorSlug: string,
  includeAllAgesOnR18 = false
): Promise<StoreHomeReleaseGroup[]> {
  const todayStr = getJstDateStringOffset(0);
  const prevStr = getJstDateStringOffset(-1);
  return fetchFloorLatestReleaseGroupsForDates(
    site,
    floorSlug,
    [todayStr, prevStr],
    includeAllAgesOnR18
  );
}

export async function fetchStoreLatestReleaseGroups(
  site: StoreSite,
  floor: StoreFloor,
  beforeJstDate: string,
  daysCount = 2
): Promise<StoreHomeReleaseGroup[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(beforeJstDate)) return [];
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie(getSettings().locale);

  const slug = resolveFloorSlug(site, floor);
  const includeAllAgesOnR18 = floor === 'doujin' && site === 'maniax';
  const safeDays = Math.max(1, Math.min(4, Math.floor(daysCount) || 2));

  const targetDates: string[] = [];
  for (let i = 1; i <= safeDays; i++) {
    targetDates.push(shiftIsoDateDays(beforeJstDate, -i));
  }
  let groups = await fetchFloorLatestReleaseGroupsForDates(
    site,
    slug,
    targetDates,
    includeAllAgesOnR18
  );
  // If those days had zero releases (e.g. quieter All-Ages / AI days), look back 2 more days automatically
  if (groups.length === 0) {
    const extraDates: string[] = [];
    for (let i = safeDays + 1; i <= safeDays + 2; i++) {
      extraDates.push(shiftIsoDateDays(beforeJstDate, -i));
    }
    groups = await fetchFloorLatestReleaseGroupsForDates(
      site,
      slug,
      extraDates,
      includeAllAgesOnR18
    );
  }
  if (groups.length === 0) return [];

  const finalized = await finalizeStoreHomeSections(
    [
      {
        id: 'more-latest-batch',
        title: '',
        kind: 'latest_feed',
        releaseGroups: groups
      }
    ],
    site,
    slug
  );
  return finalized[0]?.releaseGroups || [];
}

async function fetchFloorTopHtml(slug: string): Promise<string> {
  try {
    const res = await fetchWith429Retry(
      `https://www.dlsite.com/${slug}/`,
      {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      },
      1
    );
    return res.ok ? await res.text() : '';
  } catch {
    return '';
  }
}

export async function fetchStoreHome(
  site: StoreSite,
  floor: StoreFloor = 'doujin'
): Promise<StoreHomeData> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie(getSettings().locale);

  const locale = getSettings().locale || 'zh-cn';
  const slug = resolveFloorSlug(site, floor);
  const baseFilters: StoreSearchFilters = { floor };

  const sections: StoreHomeSection[] = [];
  let campaigns: StoreCampaignBanner[] = [];
  let compatRanking: StoreWorkItem[] = [];
  let compatNewest: StoreWorkItem[] = [];
  let compatSale: StoreWorkItem[] = [];

  if (floor === 'doujin') {
    // Official R18 (/maniax/) & All-Ages (/home/) Doujin homepage layout
    const isZh = locale === 'zh-cn' || locale === 'zh-tw';
    const [topHtml, bestsellers, topDiscountRec, topRec, latestGroups, activeCampaigns] =
      await Promise.all([
        fetchFloorTopHtml(slug),
        fetchStoreFeed(
          site,
          'search',
          undefined,
          { floor: 'doujin', order: 'dl_d', cnOnly: isZh },
          20
        ).catch(() => []),
        site === 'maniax'
          ? fetchRecommendPartsUrl(
              `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top_discount/id/1/keyid/pp65_all_1`,
              site,
              slug,
              20
            )
          : fetchStoreFeed(site, 'sale', undefined, baseFilters, 20)
              .then((items) => ({ items }))
              .catch(() => ({ items: [] as StoreWorkItem[] })),
        fetchRecommendPartsUrl(
          `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top/id/1/keyid/pp65_all_1`,
          site,
          slug,
          20
        ),
        fetchFloorLatestReleaseGroups(site, slug, site === 'maniax').catch(() => []),
        fetchActiveCampaignBanners(site, 'doujin').catch(() => [])
      ]);

    campaigns = activeCampaigns;
    const nuxtData = topHtml ? extractNuxtTopHomeData(topHtml, site, slug, floor) : null;

    if (bestsellers.length > 0) {
      sections.push({
        id: 'doujin-bestseller',
        title: '最畅销',
        headerStyle: 'pink',
        icon: 'star',
        kind: 'slider',
        items: bestsellers,
        moreLabel: isZh ? '查看更多中文畅销作品' : '查看更多畅销作品',
        moreAction: {
          kind: 'category',
          floor: 'doujin',
          mode: isZh ? 'cn' : 'ranking',
          label: isZh ? '中文作品' : '排行榜',
          filters: { order: 'dl_d' }
        }
      });
    }

    if (nuxtData && nuxtData.translationItems.length > 0) {
      sections.push({
        id: 'doujin-translation-new',
        title: '最新 大家一起来翻译作品',
        icon: 'translate',
        kind: 'slider',
        items: nuxtData.translationItems,
        moreLabel: '查看更多中文作品',
        moreAction: {
          kind: 'category',
          floor: 'doujin',
          mode: 'cn',
          label: '中文作品',
          filters: { order: 'release_d' }
        }
      });
    }

    if (nuxtData && nuxtData.rankingTabs.length > 0) {
      sections.push({
        id: 'doujin-ranking-7d',
        title: nuxtData.rankingTitle,
        icon: 'crown',
        kind: 'tabs',
        showRankBadge: true,
        tabs: nuxtData.rankingTabs,
        moreLabel: '查看所有排行榜',
        moreAction: {
          kind: 'category',
          floor: 'doujin',
          mode: 'ranking',
          label: '排行榜'
        }
      });
      compatRanking = nuxtData.rankingTabs[0]?.items || [];
    } else {
      const fallbackRank = await fetchStoreFeed(site, 'ranking', undefined, baseFilters, 18).catch(
        () => []
      );
      if (fallbackRank.length > 0) {
        sections.push({
          id: 'doujin-ranking-fallback',
          title: '同人作品人气排行榜',
          icon: 'crown',
          kind: 'slider',
          showRankBadge: true,
          items: fallbackRank,
          moreLabel: '查看所有排行榜',
          moreAction: {
            kind: 'category',
            floor: 'doujin',
            mode: 'ranking',
            label: '排行榜'
          }
        });
        compatRanking = fallbackRank;
      }
    }

    if (topDiscountRec.items.length > 0) {
      sections.push({
        id: 'doujin-discount',
        title: site === 'maniax' ? '开始打折的作品' : '正在打折的同人作品',
        icon: 'tag',
        kind: 'slider',
        items: topDiscountRec.items,
        moreLabel: '查看全部特惠',
        moreAction: {
          kind: 'category',
          floor: 'doujin',
          mode: 'sale',
          label: '特惠折扣'
        }
      });
      compatSale = topDiscountRec.items;
    }

    if (topRec.items.length > 0) {
      sections.push({
        id: 'doujin-recommend',
        title: '为你推荐的同人作品',
        icon: 'sparkles',
        kind: 'slider',
        items: topRec.items
      });
    }

    if (latestGroups.length > 0) {
      sections.push({
        id: 'doujin-latest-feed',
        title: '最新同人作品',
        icon: 'clock',
        kind: 'latest_feed',
        showAgeFilter: site === 'maniax',
        releaseGroups: latestGroups,
        moreLabel: '查看发售日历',
        moreAction: {
          kind: 'category',
          floor: 'doujin',
          mode: 'calendar',
          label: '发售日历'
        }
      });
      compatNewest = latestGroups[0]?.items || [];
    }
  } else if (floor === 'books') {
    // Official R18 Adult Comics (/books/) homepage layout
    const [topHtml, topRec] = await Promise.all([
      fetchFloorTopHtml(slug),
      fetchRecommendPartsUrl(
        `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top/id/1/keyid/pp65_comic_1`,
        site,
        slug,
        20
      )
    ]);

    const segs = topHtml ? parseClassicHeadingSegments(topHtml) : [];
    const dcGroups = topHtml ? parseDcWorkGroups(topHtml, site, slug, 12) : [];

    const findSegItems = (pattern: RegExp, limit = 20) => {
      const seg = segs.find((s) => pattern.test(s.title));
      return seg ? parseHomeHtmlCardList(seg.html, site, slug, limit) : [];
    };

    const transItems = findSegItems(/大家一起来翻译|みんなで翻訳/i);
    if (transItems.length > 0) {
      sections.push({
        id: 'books-trans',
        title: '最新 大家一起来翻译作品',
        icon: 'translate',
        kind: 'slider',
        items: transItems
      });
    }

    const rank24 = findSegItems(/人气排行榜（24小时）|24時間/i);
    if (rank24.length > 0) {
      sections.push({
        id: 'books-rank-24h',
        title: '成人漫画作品人气排行榜（24小时）',
        icon: 'crown',
        kind: 'slider',
        showRankBadge: true,
        items: rank24,
        moreLabel: '查看所有排行榜',
        moreAction: { kind: 'category', floor: 'books', mode: 'ranking', label: '排行榜' }
      });
      compatRanking = rank24;
    }

    const rank7d = findSegItems(/长期热销排行榜|7日|ロングセラー/i);
    if (rank7d.length > 0) {
      sections.push({
        id: 'books-rank-7d',
        title: '成人漫画作品长期热销排行榜（7日）',
        icon: 'flame',
        kind: 'slider',
        showRankBadge: true,
        items: rank7d,
        moreLabel: '查看所有排行榜',
        moreAction: { kind: 'category', floor: 'books', mode: 'ranking', label: '排行榜' }
      });
    }

    const hotNew = findSegItems(/新刊\/热门作品|新刊・話題作/i);
    if (hotNew.length > 0) {
      sections.push({
        id: 'books-hot-new',
        title: '新刊 / 热门作品',
        icon: 'book',
        kind: 'slider',
        items: hotNew,
        moreLabel: '查看更多新作',
        moreAction: { kind: 'category', floor: 'books', mode: 'new', label: '最新发售' }
      });
      compatNewest = hotNew;
    }

    const popSale = findSegItems(/人气促销作品/i);
    const endSoonSale = findSegItems(/促销即将结束/i);
    const saleTabs: StoreHomeSectionTab[] = [];
    if (popSale.length > 0) {
      saleTabs.push({
        key: 'popular-sale',
        label: '人气促销作品',
        items: popSale,
        moreAction: { kind: 'category', floor: 'books', mode: 'sale', label: '特惠折扣' }
      });
    }
    if (endSoonSale.length > 0) {
      saleTabs.push({
        key: 'ending-soon',
        label: '促销即将结束',
        items: endSoonSale,
        moreAction: {
          kind: 'category',
          floor: 'books',
          mode: 'sale',
          label: '即将结束特惠',
          filters: { discountEndSoon: true }
        }
      });
    }
    if (saleTabs.length > 0) {
      sections.push({
        id: 'books-sale-tabs',
        title: '促销作品',
        icon: 'tag',
        kind: 'tabs',
        tabs: saleTabs,
        moreLabel: '查看所有正在打折的作品',
        moreAction: { kind: 'category', floor: 'books', mode: 'sale', label: '特惠折扣' }
      });
      compatSale = popSale.length > 0 ? popSale : endSoonSale;
    }

    if (dcGroups.length > 0) {
      sections.push({
        id: 'books-campaigns',
        title: '举办中的活动',
        icon: 'flame',
        kind: 'campaign_groups',
        campaignGroups: dcGroups,
        moreLabel: '查看所有正在打折的作品',
        moreAction: { kind: 'category', floor: 'books', mode: 'sale', label: '特惠折扣' }
      });
    }

    if (topRec.items.length > 0) {
      sections.push({
        id: 'books-recommend',
        title: '为你推荐的成人漫画',
        icon: 'sparkles',
        kind: 'slider',
        items: topRec.items
      });
    }

    const newSubSegs = segs.filter((s) => s.kind === 'new_worklist_heading');
    const newTabs: StoreHomeSectionTab[] = [];
    for (const ns of newSubSegs) {
      const items = parseHomeHtmlCardList(ns.html, site, slug, 18);
      if (items.length === 0) continue;
      const modeMap: Exclude<StoreFeedMode, 'search'> = /杂志|選集|选集/.test(ns.title)
        ? 'magazine'
        : /单集|短篇|短片/.test(ns.title)
          ? 'oneshot'
          : 'comic_book';
      newTabs.push({
        key: ns.title,
        label: ns.title,
        items,
        moreAction: { kind: 'category', floor: 'books', mode: modeMap, label: ns.title }
      });
    }
    if (newTabs.length > 0) {
      sections.push({
        id: 'books-newest-tabs',
        title: '最新成人漫画',
        icon: 'clock',
        kind: 'detailed_tabs',
        tabs: newTabs,
        moreLabel: '查看全部新作',
        moreAction: { kind: 'category', floor: 'books', mode: 'new', label: '最新发售' }
      });
    }
  } else if (floor === 'pro') {
    // Official R18 Bishoujo Games (/pro/) & All-Ages PC Software (/soft/) homepage layout
    const isR18 = site === 'maniax';
    const [topHtml, zhCnRec, topRec] = await Promise.all([
      fetchFloorTopHtml(slug),
      isR18
        ? fetchRecommendPartsUrl(
            `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top_zh_cn/id/1/keyid/pp65_all_1`,
            site,
            slug,
            20
          )
        : Promise.resolve({ items: [] as StoreWorkItem[] }),
      fetchRecommendPartsUrl(
        `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top/id/1/keyid/${isR18 ? 'pp65_all_1' : 'pp65_game_1'}`,
        site,
        slug,
        20
      )
    ]);

    const segs = topHtml ? parseClassicHeadingSegments(topHtml) : [];
    const dcGroups = topHtml ? parseDcWorkGroups(topHtml, site, slug, 12) : [];
    const findSegItems = (pattern: RegExp, limit = 20) => {
      const seg = segs.find((s) => pattern.test(s.title));
      return seg ? parseHomeHtmlCardList(seg.html, site, slug, limit) : [];
    };

    if (isR18 && zhCnRec.items.length > 0) {
      sections.push({
        id: 'pro-zh-cn-pickup',
        title: '已汉化作品推荐',
        headerStyle: 'pink',
        icon: 'star',
        kind: 'slider',
        items: zhCnRec.items,
        moreLabel: '查看更多中文作品',
        moreAction: {
          kind: 'category',
          floor: 'pro',
          mode: 'cn',
          label: '中文作品'
        }
      });
    }

    const rankSeg = segs.find((s) => /人气排行榜|ランキング/i.test(s.title));
    const rankItems = rankSeg ? parseHomeHtmlCardList(rankSeg.html, site, slug, 20) : [];

    if (!isR18 && dcGroups.length > 0) {
      // On All-Ages /soft/, official site puts 举办中的活动 & 精选专题 right at the top
      sections.push({
        id: 'soft-campaigns',
        title: '举办中的活动 & 精选专题',
        icon: 'flame',
        kind: 'campaign_groups',
        campaignGroups: dcGroups,
        moreLabel: '查看所有正在打折的作品',
        moreAction: { kind: 'category', floor: 'pro', mode: 'sale', label: '特惠折扣' }
      });
    }

    if (rankItems.length > 0) {
      sections.push({
        id: `${slug}-ranking`,
        title: rankSeg?.title || (isR18 ? '美少女游戏作品人气排行榜（7日）' : 'PC软件作品人气排行榜（30日）'),
        icon: 'crown',
        kind: 'slider',
        showRankBadge: true,
        items: rankItems,
        moreLabel: '查看所有排行榜',
        moreAction: { kind: 'category', floor: 'pro', mode: 'ranking', label: '排行榜' }
      });
      compatRanking = rankItems;
    }

    if (isR18 && dcGroups.length > 0) {
      sections.push({
        id: 'pro-campaigns',
        title: '举办中的活动',
        icon: 'flame',
        kind: 'campaign_groups',
        campaignGroups: dcGroups,
        moreLabel: '查看所有正在打折的作品',
        moreAction: { kind: 'category', floor: 'pro', mode: 'sale', label: '特惠折扣' }
      });
    }

    const pickupNewItems = findSegItems(/最新作＆予約受付中作品|最新作/i);
    if (pickupNewItems.length > 0) {
      sections.push({
        id: `${slug}-pickup-new`,
        title: '最新作 & 预约受付中作品',
        icon: 'sparkles',
        kind: 'slider',
        items: pickupNewItems
      });
    }

    if (topRec.items.length > 0) {
      sections.push({
        id: `${slug}-recommend`,
        title: isR18 ? '为你推荐的美少女游戏' : '为你推荐的PC软件',
        icon: 'sparkles',
        kind: 'slider',
        items: topRec.items
      });
    }

    const reserveItems = findSegItems(/预约受理中|予約受付中/i);
    if (reserveItems.length > 0) {
      sections.push({
        id: `${slug}-reserve`,
        title: '预约受理中',
        icon: 'clock',
        kind: 'slider',
        items: reserveItems,
        moreLabel: '查看更多新作',
        moreAction: { kind: 'category', floor: 'pro', mode: 'new', label: '最新发售' }
      });
    }

    const newSubSegs = segs.filter((s) => s.kind === 'new_worklist_heading');
    const newTabs: StoreHomeSectionTab[] = [];
    for (const ns of newSubSegs) {
      const items = parseHomeHtmlCardList(ns.html, site, slug, 18);
      if (items.length === 0) continue;
      const modeMap: Exclude<StoreFeedMode, 'search'> = /视频/.test(ns.title)
        ? 'video'
        : /音声|音乐/.test(ns.title)
          ? 'voice'
          : /工具|软件/.test(ns.title)
            ? 'software'
            : 'game';
      newTabs.push({
        key: ns.title,
        label: ns.title,
        items,
        moreAction: { kind: 'category', floor: 'pro', mode: modeMap, label: ns.title }
      });
    }
    if (newTabs.length > 0) {
      sections.push({
        id: `${slug}-newest-tabs`,
        title: isR18 ? '最新美少女游戏' : '最新PC软件',
        icon: 'gamepad',
        kind: 'detailed_tabs',
        tabs: newTabs,
        moreLabel: '查看全部新作',
        moreAction: { kind: 'category', floor: 'pro', mode: 'new', label: '最新发售' }
      });
      compatNewest = newTabs[0]?.items || [];
    }
  } else if (floor === 'appx') {
    // Official R18 (/appx/) & All-Ages (/app/) Smartphone Games homepage layout
    const [topHtml, topRec, rankFallback, saleItems] = await Promise.all([
      fetchFloorTopHtml(slug),
      fetchRecommendPartsUrl(
        `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top/id/1/keyid/pp65_all_1`,
        site,
        slug,
        20
      ),
      site === 'home'
        ? fetchStoreFeed(site, 'ranking', undefined, baseFilters, 20).catch(() => [])
        : Promise.resolve([] as StoreWorkItem[]),
      fetchStoreFeed(site, 'sale', undefined, baseFilters, 18).catch(() => [])
    ]);

    const segs = topHtml ? parseClassicHeadingSegments(topHtml) : [];
    const rankSeg = segs.find((s) => /人气排行榜|ランキング/i.test(s.title));
    const rankItems =
      (rankSeg ? parseHomeHtmlCardList(rankSeg.html, site, slug, 20) : []).length > 0
        ? parseHomeHtmlCardList(rankSeg!.html, site, slug, 20)
        : rankFallback;
    const latestSeg = segs.find((s) => /最新手机游戏/i.test(s.title));
    const latestItems = latestSeg ? parseHomeHtmlCardList(latestSeg.html, site, slug, 18) : [];

    if (rankItems.length > 0) {
      sections.push({
        id: `${slug}-ranking`,
        title: rankSeg?.title || '手机游戏作品人气排行榜（24小时）',
        icon: 'crown',
        kind: 'slider',
        showRankBadge: true,
        items: rankItems,
        moreLabel: '查看全部排行',
        moreAction: { kind: 'category', floor: 'appx', mode: 'ranking', label: '排行榜' }
      });
      compatRanking = rankItems;
    }

    if (topRec.items.length > 0) {
      sections.push({
        id: `${slug}-recommend`,
        title: '为你推荐的手机游戏',
        icon: 'sparkles',
        kind: 'slider',
        items: topRec.items
      });
    }

    if (latestItems.length > 0) {
      sections.push({
        id: `${slug}-newest`,
        title: '最新手机游戏作品',
        icon: 'gamepad',
        kind: 'detailed_tabs',
        tabs: [
          {
            key: 'all',
            label: '全部新作',
            items: latestItems
          }
        ],
        moreLabel: '查看更多独立游戏',
        moreAction: { kind: 'category', floor: 'appx', mode: 'indie', label: '独立游戏' }
      });
      compatNewest = latestItems;
    }

    if (saleItems.length > 0) {
      sections.push({
        id: `${slug}-sale`,
        title: '正在打折的手机游戏',
        icon: 'tag',
        kind: 'slider',
        items: saleItems,
        moreLabel: '查看全部特惠',
        moreAction: { kind: 'category', floor: 'appx', mode: 'sale', label: '特惠折扣' }
      });
      compatSale = saleItems;
    }
  } else if (floor === 'ai') {
    // Official R18 (/aix/) & All-Ages (/ai/) AI Generated Works homepage layout (Nuxt3 SSR)
    const [topHtml, topRec, latestGroups, saleItems] = await Promise.all([
      fetchFloorTopHtml(slug),
      fetchRecommendPartsUrl(
        `https://www.dlsite.com/${slug}/load/recommend/parts/=/type/top/id/1/keyid/pp65_all_1`,
        site,
        slug,
        20
      ),
      fetchFloorLatestReleaseGroups(site, slug, false).catch(() => []),
      fetchStoreFeed(site, 'sale', undefined, baseFilters, 18).catch(() => [])
    ]);

    const nuxtData = topHtml ? extractNuxtTopHomeData(topHtml, site, slug, floor) : null;

    if (topRec.items.length > 0) {
      sections.push({
        id: `${slug}-recommend`,
        title: '为你推荐的AI生成作品',
        icon: 'sparkles',
        kind: 'slider',
        items: topRec.items
      });
    }

    if (nuxtData && nuxtData.rankingTabs.length > 0) {
      sections.push({
        id: `${slug}-ranking`,
        title: nuxtData.rankingTitle,
        icon: 'crown',
        kind: 'tabs',
        showRankBadge: true,
        tabs: nuxtData.rankingTabs,
        moreLabel: '查看所有排行榜',
        moreAction: { kind: 'category', floor: 'ai', mode: 'ranking', label: '排行榜' }
      });
      compatRanking = nuxtData.rankingTabs[0]?.items || [];
    }

    if (saleItems.length > 0) {
      sections.push({
        id: `${slug}-sale`,
        title: '特惠折扣',
        icon: 'tag',
        kind: 'slider',
        items: saleItems,
        moreLabel: '查看全部特惠',
        moreAction: { kind: 'category', floor: 'ai', mode: 'sale', label: '特惠折扣' }
      });
      compatSale = saleItems;
    }

    if (latestGroups.length > 0) {
      sections.push({
        id: `${slug}-latest-feed`,
        title: '最新AI生成作品',
        icon: 'clock',
        kind: 'latest_feed',
        showAgeFilter: false,
        releaseGroups: latestGroups,
        moreLabel: '查看全部新作',
        moreAction: { kind: 'category', floor: 'ai', mode: 'new', label: '最新发售' }
      });
      compatNewest = latestGroups[0]?.items || [];
    }
  } else if (floor === 'voice') {
    // Official All-Ages Voice / ASMR floor structured sections
    const [voiceRank, cnVoice, newestVoice, musicItems, saleVoice] = await Promise.all([
      fetchStoreCategoryRanking(site, 'voice', 20).catch(() => []),
      fetchStoreFeed(site, 'voice', undefined, { floor: 'voice', cnOnly: true, order: 'dl_d' }, 18).catch(() => []),
      fetchStoreFeed(site, 'voice', undefined, { floor: 'voice', order: 'release_d' }, 18).catch(() => []),
      fetchStoreFeed(site, 'music', undefined, { floor: 'voice', order: 'trend' }, 18).catch(() => []),
      fetchStoreFeed(site, 'sale', undefined, { floor: 'voice' }, 18).catch(() => [])
    ]);

    if (voiceRank.length > 0) {
      sections.push({
        id: 'voice-rank-7d',
        title: '音声·ASMR 人气排行榜（7日）',
        icon: 'crown',
        kind: 'slider',
        showRankBadge: true,
        items: voiceRank,
        moreLabel: '查看全部排行',
        moreAction: { kind: 'category', floor: 'voice', mode: 'ranking', label: '排行榜' }
      });
      compatRanking = voiceRank;
    }
    if (cnVoice.length > 0) {
      sections.push({
        id: 'voice-cn-hot',
        title: '人气中文音声作品',
        headerStyle: 'pink',
        icon: 'star',
        kind: 'slider',
        items: cnVoice,
        moreLabel: '查看更多中文作品',
        moreAction: { kind: 'category', floor: 'voice', mode: 'cn', label: '中文作品' }
      });
    }
    if (newestVoice.length > 0) {
      sections.push({
        id: 'voice-newest',
        title: '最新发售音声·ASMR',
        icon: 'headphones',
        kind: 'slider',
        items: newestVoice,
        moreLabel: '查看全部音声',
        moreAction: { kind: 'category', floor: 'voice', mode: 'voice', label: '音声·ASMR' }
      });
      compatNewest = newestVoice;
    }
    if (musicItems.length > 0) {
      sections.push({
        id: 'voice-music',
        title: '人气音乐作品',
        icon: 'sparkles',
        kind: 'slider',
        items: musicItems,
        moreLabel: '查看全部音乐',
        moreAction: { kind: 'category', floor: 'voice', mode: 'music', label: '音乐' }
      });
    }
    if (saleVoice.length > 0) {
      sections.push({
        id: 'voice-sale',
        title: '特惠折扣',
        icon: 'tag',
        kind: 'slider',
        items: saleVoice,
        moreLabel: '查看全部特惠',
        moreAction: { kind: 'category', floor: 'voice', mode: 'sale', label: '特惠折扣' }
      });
      compatSale = saleVoice;
    }
  } else if (floor === 'tool') {
    // Official R18 & All-Ages Creation Tools & Materials floor structured sections
    const [toolRank, softwareItems, imgMaterialItems, soundMaterialItems, saleTool] =
      await Promise.all([
        fetchStoreFeed(site, 'ranking', undefined, { floor: 'tool' }, 18).catch(() => []),
        fetchStoreFeed(site, 'software', undefined, { floor: 'tool' }, 18).catch(() => []),
        fetchStoreFeed(site, 'material', undefined, { floor: 'tool' }, 18).catch(() => []),
        fetchStoreFeed(site, 'sound_material', undefined, { floor: 'tool' }, 18).catch(() => []),
        fetchStoreFeed(site, 'sale', undefined, { floor: 'tool' }, 18).catch(() => [])
      ]);

    if (toolRank.length > 0) {
      sections.push({
        id: 'tool-rank',
        title: '制作软件·素材 人气排行榜',
        icon: 'crown',
        kind: 'slider',
        showRankBadge: true,
        items: toolRank,
        moreLabel: '查看全部排行',
        moreAction: { kind: 'category', floor: 'tool', mode: 'ranking', label: '排行榜' }
      });
      compatRanking = toolRank;
    }
    if (softwareItems.length > 0) {
      sections.push({
        id: 'tool-software',
        title: '工具 / 软件',
        icon: 'wrench',
        kind: 'slider',
        items: softwareItems,
        moreLabel: '查看全部工具软件',
        moreAction: { kind: 'category', floor: 'tool', mode: 'software', label: '工具/软件' }
      });
      compatNewest = softwareItems;
    }
    if (imgMaterialItems.length > 0) {
      sections.push({
        id: 'tool-image-material',
        title: '图片素材',
        icon: 'sparkles',
        kind: 'slider',
        items: imgMaterialItems,
        moreLabel: '查看全部图片素材',
        moreAction: { kind: 'category', floor: 'tool', mode: 'material', label: '图片素材' }
      });
    }
    if (soundMaterialItems.length > 0) {
      sections.push({
        id: 'tool-sound-material',
        title: '声音素材',
        icon: 'headphones',
        kind: 'slider',
        items: soundMaterialItems,
        moreLabel: '查看全部声音素材',
        moreAction: { kind: 'category', floor: 'tool', mode: 'sound_material', label: '声音素材' }
      });
    }
    if (saleTool.length > 0) {
      sections.push({
        id: 'tool-sale',
        title: '特惠折扣',
        icon: 'tag',
        kind: 'slider',
        items: saleTool,
        moreLabel: '查看全部特惠',
        moreAction: { kind: 'category', floor: 'tool', mode: 'sale', label: '特惠折扣' }
      });
      compatSale = saleTool;
    }
  } else {
    // Fallback generic layout
    const [ranking, newest, sale] = await Promise.all([
      fetchStoreFeed(site, 'ranking', undefined, baseFilters, 16).catch(() => []),
      fetchStoreFeed(site, 'new', undefined, baseFilters, 16).catch(() => []),
      fetchStoreFeed(site, 'sale', undefined, baseFilters, 16).catch(() => [])
    ]);
    compatRanking = ranking;
    compatNewest = newest;
    compatSale = sale;
    if (ranking.length > 0) {
      sections.push({
        id: `${floor}-ranking`,
        title: '人气排行榜',
        icon: 'crown',
        kind: 'slider',
        showRankBadge: true,
        items: ranking,
        moreLabel: '查看全部排行',
        moreAction: { kind: 'category', floor, mode: 'ranking', label: '排行榜' }
      });
    }
    if (newest.length > 0) {
      sections.push({
        id: `${floor}-newest`,
        title: '最新发售',
        icon: 'clock',
        kind: 'slider',
        items: newest,
        moreLabel: '查看全部新作',
        moreAction: { kind: 'category', floor, mode: 'new', label: '最新发售' }
      });
    }
    if (sale.length > 0) {
      sections.push({
        id: `${floor}-sale`,
        title: '特惠折扣',
        icon: 'tag',
        kind: 'slider',
        items: sale,
        moreLabel: '查看全部特惠',
        moreAction: { kind: 'category', floor, mode: 'sale', label: '特惠折扣' }
      });
    }
  }

  const finalSections = await finalizeStoreHomeSections(sections, site, slug);
  return {
    ranking: compatRanking,
    newest: compatNewest,
    sale: compatSale,
    campaign: campaigns[0] || null,
    campaigns,
    sections: finalSections
  };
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

export async function syncDlsiteLocaleCookie(locale?: AppLocale): Promise<void> {
  const localeCookie = mapAppLocaleToCookie(locale || getSettings().locale);
  await session.defaultSession.cookies
    .set({
      url: 'https://www.dlsite.com',
      name: 'locale',
      value: localeCookie,
      domain: '.dlsite.com',
      path: '/'
    })
    .catch(() => {});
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
    const isSeriesRow = /系列|シリーズ|Series/i.test(label);
    const isSearchableRow =
      !isSeriesRow &&
      /声优|声優|Voice|插画|イラスト|Illust|剧本|シナリオ|Scenario|音乐|音楽|Music|作者|作家|分类|ジャンル|Genre/i.test(
        label
      );

    let items: string[] | undefined;
    if (isSearchableRow || isSeriesRow) {
      const linkTexts = [...rawDd.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)]
        .map((am) => htmlToPlainText(am[1]).replace(/\s+/g, ' ').trim())
        .filter((t) => t && t.length <= 60);
      if (linkTexts.length > 0) {
        items = [...new Set(linkTexts)];
      } else {
        items = isSeriesRow
          ? [value]
          : value
              .split(/[\s/／、,，]+/)
              .map((s) => s.trim())
              .filter(Boolean);
      }
    }

    specs.push({
      label,
      value,
      linkType: isCircleRow ? 'circle' : isSeriesRow ? 'series' : isSearchableRow ? 'search' : undefined,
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

function parseAgeRating(
  rawAgeCategory: unknown,
  site: StoreSite | string,
  specs?: Array<{ label: string; value: string }>
): 'all' | 'r15' | 'r18' {
  const raw = String(rawAgeCategory ?? '').trim().toLowerCase();
  if (raw === '1' || raw === 'general' || raw === 'all') return 'all';
  if (raw === '2' || raw === 'r15' || raw === 'r-15' || raw.includes('15')) return 'r15';
  if (raw === '3' || raw === 'adult' || raw === 'r18' || raw === 'r-18' || raw.includes('18')) {
    return 'r18';
  }
  if (specs && specs.length > 0) {
    const ageSpec = specs.find((s) => /年龄|年齢|age/i.test(s.label));
    if (ageSpec) {
      const v = ageSpec.value.toLowerCase();
      if (/r[\s-]*15|15岁|15歳/i.test(v)) return 'r15';
      if (/全年龄|全年齢|all\s*ages|general/i.test(v)) return 'all';
      if (/r[\s-]*18|18禁|成人|adult/i.test(v)) return 'r18';
    }
  }
  return /^(home|soft|comic)$/i.test(String(site || '')) ? 'all' : 'r18';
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

  let isAnnounce = false;
  let htmlRes = workHtmlRes;
  if (!htmlRes) {
    htmlRes = await session.defaultSession
      .fetch(announceUrl, { credentials: 'include', headers: reqHeaders })
      .then((r) => (r.ok ? r.text() : ''))
      .catch(() => '');
    if (htmlRes) isAnnounce = true;
  }
  if (!isAnnounce && htmlRes && /c-purchaseSideAnnounce/i.test(htmlRes)) {
    isAnnounce = true;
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

  // Extract structured creators (author, scenario, illust, voice actors, music)
  const creators: { role: string; names: string[] }[] = [];
  const seenCreatorRoles = new Set<string>();
  const pushCreators = (role: string, rawNames: string[]) => {
    const cleaned = [...new Set(rawNames.map((n) => n.trim()).filter(Boolean))];
    if (cleaned.length === 0) return;
    if (seenCreatorRoles.has(role)) {
      const existing = creators.find((c) => c.role === role);
      if (existing) {
        existing.names = [...new Set([...existing.names, ...cleaned])];
      }
      return;
    }
    seenCreatorRoles.add(role);
    creators.push({ role, names: cleaned });
  };

  if (raw?.creaters && typeof raw.creaters === 'object' && !Array.isArray(raw.creaters)) {
    const roleMap: Record<string, string> = {
      created_by: '作家',
      author_by: '作家',
      writer_by: '作家',
      scenario_by: '剧本',
      illust_by: '插画',
      voice_by: '声优',
      music_by: '音乐',
      others_by: '其他'
    };
    const roleOrder = [
      'created_by',
      'author_by',
      'writer_by',
      'scenario_by',
      'illust_by',
      'voice_by',
      'music_by',
      'others_by'
    ];
    const cObj = raw.creaters as Record<string, { name?: string }[]>;
    const orderedKeys = [
      ...roleOrder.filter((k) => k in cObj),
      ...Object.keys(cObj).filter((k) => !roleOrder.includes(k))
    ];
    for (const key of orderedKeys) {
      const list = cObj[key];
      if (!Array.isArray(list) || list.length === 0) continue;
      const names = list.map((x) => (x?.name || '').trim()).filter(Boolean);
      pushCreators(roleMap[key] || key, names);
    }
  }
  // HTML specs fallback for creators when product.json omits them
  for (const row of specs) {
    if (!row.items || row.items.length === 0) continue;
    if (/作家|作者|Author/i.test(row.label)) pushCreators('作家', row.items);
    else if (/剧本|シナリオ|Scenario/i.test(row.label)) pushCreators('剧本', row.items);
    else if (/插画|イラスト|Illust/i.test(row.label)) pushCreators('插画', row.items);
    else if (/声优|声優|Voice/i.test(row.label)) pushCreators('声优', row.items);
    else if (/音乐|音楽|Music/i.test(row.label)) pushCreators('音乐', row.items);
  }

  // Extract structured tags (genres with optional DLsite search_val ID)
  const tags: StoreWorkTag[] = [];
  const seenTagNames = new Set<string>();
  if (Array.isArray(raw?.genres)) {
    for (const g of raw.genres as Array<{ id?: number | string; search_val?: string; name?: string }>) {
      const name = String(g?.name || '').trim();
      if (!name || seenTagNames.has(name)) continue;
      seenTagNames.add(name);
      const gid = String(g?.search_val || g?.id || '').trim();
      tags.push({ id: gid || undefined, name });
    }
  }
  if (tags.length === 0) {
    const genreRow = specs.find((r) => /分类|ジャンル|Genre/i.test(r.label));
    if (genreRow?.items) {
      for (const name of genreRow.items) {
        if (!name || seenTagNames.has(name)) continue;
        seenTagNames.add(name);
        tags.push({ name });
      }
    }
  }

  // Extract seriesId (SRI...) & seriesName
  const htmlSeriesMatch = htmlRes
    ? htmlRes.match(/(?:title_id|series_id)\/(SRI\d{4,12})/i)
    : null;
  const seriesId =
    (typeof raw?.title_id === 'string' && raw.title_id.trim() ? raw.title_id.trim().toUpperCase() : undefined) ||
    (typeof raw?.series_id === 'string' && raw.series_id.trim() ? raw.series_id.trim().toUpperCase() : undefined) ||
    (typeof stat?.title_id === 'string' && stat.title_id.trim() ? stat.title_id.trim().toUpperCase() : undefined) ||
    (htmlSeriesMatch?.[1] ? htmlSeriesMatch[1].toUpperCase() : undefined);
  const seriesSpecRow = specs.find((r) => r.linkType === 'series');
  const seriesName =
    (typeof raw?.title_name === 'string' && raw.title_name.trim() ? raw.title_name.trim() : undefined) ||
    (typeof raw?.series_name === 'string' && raw.series_name.trim() ? raw.series_name.trim() : undefined) ||
    (seriesSpecRow?.items?.[0] || seriesSpecRow?.value || undefined);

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

  const htmlTitleMatch = htmlRes.match(/<h1[^>]*id="work_name"[^>]*>([\s\S]*?)<\/h1>/i);
  const htmlTitle = htmlTitleMatch
    ? htmlToPlainText(htmlTitleMatch[1]).replace(/\s+/g, ' ').trim()
    : '';

  const htmlCircleFromLink = htmlRes.match(
    /<a[^>]*href="[^"]*maker_id\/RG\d{4,10}[^"]*"[^>]*>([\s\S]*?)<\/a>/i
  );
  const htmlCircleName =
    (htmlCircleFromLink ? htmlToPlainText(htmlCircleFromLink[1]).replace(/\s+/g, ' ').trim() : '') ||
    specs.find((s) => s.linkType === 'circle')?.value ||
    '';

  const ogImgMatch = htmlRes.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i);
  const htmlCoverUrl = ogImgMatch?.[1] ? normalizeUrl(ogImgMatch[1]) : '';
  const coverUrl =
    normalizeUrl((raw?.image_main as { url?: string } | undefined)?.url) || htmlCoverUrl;

  let sampleImages = Array.isArray(raw?.image_samples)
    ? (raw.image_samples as { url?: string }[])
        .map((s) => normalizeUrl(s?.url))
        .filter(Boolean)
    : [];
  if (sampleImages.length === 0 && htmlRes) {
    const seenSample = new Set<string>();
    const smpRe = new RegExp(
      `(?:https?:)?//img\\.dlsite\\.jp/modpub/images2/(?:work|ana)/[^"'\\s<>]+${id}[^"'\\s<>]+_img_smp\\d+\\.(?:jpg|jpeg|png|webp)`,
      'gi'
    );
    for (const sm of htmlRes.matchAll(smpRe)) {
      const u = normalizeUrl(sm[0]);
      if (u && !seenSample.has(u)) {
        seenSample.add(u);
        sampleImages.push(u);
      }
    }
  }

  const expectedDateMatch = htmlRes.match(
    /<div[^>]*class="[^"]*c-purchaseBox__key[^"]*"[^>]*>[^<]*(?:预定发售日期|預定發售日期|発売予定日|Scheduled Release|Release Date)[^<]*<\/div>\s*<div[^>]*class="[^"]*c-purchaseBox__value[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  );
  const expectedReleaseDate = expectedDateMatch
    ? htmlToPlainText(expectedDateMatch[1]).replace(/\s+/g, ' ').trim()
    : undefined;

  const expectedPriceMatch = htmlRes.match(
    /<div[^>]*class="[^"]*c-purchaseBox__key[^"]*"[^>]*>[^<]*(?:预定价格|預定價格|予定価格|Scheduled Price|Price)[^<]*<\/div>\s*<div[^>]*class="[^"]*c-purchaseBox__value[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  );
  const expectedPriceText = expectedPriceMatch
    ? htmlToPlainText(expectedPriceMatch[1]).replace(/\s+/g, ' ').trim()
    : undefined;

  const wishlistStatMatch = htmlRes.match(
    /<dl[^>]*class="[^"]*c-purchaseSideAnnounce__stat[^"]*"[^>]*>[\s\S]*?<dd[^>]*>([\d,]+)<\/dd>/i
  );
  const wishlistCount = wishlistStatMatch?.[1]
    ? Number(wishlistStatMatch[1].replace(/,/g, ''))
    : typeof stat?.wishlist_count === 'number'
      ? stat.wishlist_count
      : undefined;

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
  if (!trialSize && htmlRes) {
    const trialSizeMatch = htmlRes.match(
      /class="[^"]*c-productTrialDownloadPc__size[^"]*"[^>]*>\s*\(?([^<()]+)\)?\s*<\/span>/i
    );
    if (trialSizeMatch?.[1]) {
      trialSize = trialSizeMatch[1].trim();
    }
  }

  const ratingBreakdown =
    raw?.rate_count_detail && typeof raw.rate_count_detail === 'object'
      ? (raw.rate_count_detail as Record<string, number>)
      : undefined;

  const htmlCienMatch = htmlRes
    ? htmlRes.match(/https?:\/\/ci-en\.(?:dlsite\.com|net)\/creator\/\d+/i)
    : null;
  let cienUrl = htmlCienMatch?.[0];
  if (!cienUrl && makerId) {
    cienUrl = await lookupCircleCienUrl(makerId);
  }
  const ageRating = parseAgeRating(raw?.age_category, site, specs);

  const resolvedPrice =
    typeof stat?.price === 'number' && stat.price >= 0
      ? stat.price
      : typeof raw?.price === 'number' && raw.price >= 0
        ? raw.price
        : undefined;
  const resolvedOfficialPrice =
    typeof stat?.official_price === 'number' && stat.official_price > 0
      ? stat.official_price
      : typeof raw?.official_price === 'number' && raw.official_price > 0
        ? raw.official_price
        : resolvedPrice;
  const resolvedPriceCny = Number(stat?.locale_price?.zh_CN || 0) || undefined;
  const resolvedOfficialPriceCny = Number(stat?.locale_official_price?.zh_CN || 0) || undefined;
  const resolvedDiscountRate =
    typeof stat?.discount_rate === 'number' && stat.discount_rate > 0
      ? stat.discount_rate
      : resolvedPrice !== undefined &&
          resolvedOfficialPrice !== undefined &&
          resolvedOfficialPrice > resolvedPrice &&
          resolvedOfficialPrice > 0
        ? Math.round(((resolvedOfficialPrice - resolvedPrice) / resolvedOfficialPrice) * 100)
        : 0;

  return {
    workId: id,
    title: String(raw?.work_name || htmlTitle || id),
    circleName: String(raw?.maker_name || htmlCircleName || ''),
    makerId,
    productUrl: isAnnounce ? announceUrl : workUrl,
    coverUrl,
    sampleImages,
    specs,
    creators,
    tags,
    seriesId,
    seriesName,
    cienUrl,
    ageRating,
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
    isAnnounce,
    expectedReleaseDate,
    expectedPriceText,
    wishlistCount,
    dlCount: typeof stat?.dl_count === 'number' ? stat.dl_count : undefined,
    rateAverage: typeof stat?.rate_average_2dp === 'number' ? stat.rate_average_2dp : undefined,
    rateCount: typeof stat?.rate_count === 'number' ? stat.rate_count : undefined,
    reviewCount: typeof stat?.review_count === 'number' ? stat.review_count : undefined,
    price: resolvedPrice,
    officialPrice: resolvedOfficialPrice,
    priceCny: resolvedPriceCny,
    officialPriceCny: resolvedOfficialPriceCny,
    discountRate: resolvedDiscountRate
  };
}

const circleCienUrlCache = new Map<string, string | null>();

export async function lookupCircleCienUrl(makerId: string): Promise<string | undefined> {
  const key = makerId.trim().toUpperCase();
  if (!key) return undefined;
  if (circleCienUrlCache.has(key)) {
    return circleCienUrlCache.get(key) || undefined;
  }
  try {
    const res = await session.defaultSession.fetch(
      `https://media.ci-en.jp/dlsite/lookup/${encodeURIComponent(key)}.json`,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        },
        signal: AbortSignal.timeout(4000)
      }
    );
    if (!res.ok) {
      circleCienUrlCache.set(key, null);
      return undefined;
    }
    const list = (await res.json()) as { id?: number | string; rating?: string }[];
    const first = Array.isArray(list) ? list[0] : undefined;
    if (!first?.id) {
      circleCienUrlCache.set(key, null);
      return undefined;
    }
    const host = first.rating === 'everyone' ? 'ci-en.net' : 'ci-en.dlsite.com';
    const url = `https://${host}/creator/${first.id}`;
    circleCienUrlCache.set(key, url);
    return url;
  } catch {
    return undefined;
  }
}

export interface LightProductMetaResult {
  detailMeta: {
    makerId?: string;
    seriesId?: string;
    seriesName?: string;
    cienUrl?: string;
    ageRating?: 'r18' | 'r15' | 'all';
    ageSchemaVer?: number;
    releaseDate?: string;
    rateAverage?: number;
    creators: { role: string; names: string[] }[];
    detailedTags: StoreWorkTag[];
    updates: StoreWorkUpdateEntry[];
    fetchedAt: string;
  };
  title?: string;
  coverUrl?: string;
  fileSize?: string;
  circleName?: string;
  rateLimited?: boolean;
}

/**
 * Ultra-fast pure JSON metadata lookup via DLsite product.json (~70ms/work, no HTML scraping).
 * Returns complete creators, series, official localized tags (with genre IDs), release date, file size, updates, and cached Ci-en URL.
 */
export async function fetchLightProductDetailMeta(
  workId: string,
  siteHint?: StoreSite
): Promise<LightProductMetaResult | null> {
  const id = workId.trim().toUpperCase();
  if (!/^[RVB]J\d{6,9}$/.test(id)) return null;

  const localeCookie = mapAppLocaleToCookie(getSettings().locale);
  const candidateSites: string[] = [];
  if (id.startsWith('VJ')) {
    candidateSites.push('pro', 'soft', 'maniax', 'home');
  } else if (id.startsWith('BJ')) {
    candidateSites.push('books', 'comic', 'maniax', 'home');
  } else if (siteHint === 'home') {
    candidateSites.push('home', 'maniax', 'ai', 'girls', 'bl');
  } else {
    candidateSites.push('maniax', 'home', 'ai', 'girls', 'bl', 'pro');
  }
  const sitesToTry = [...new Set(candidateSites)];

  let raw: Record<string, any> | null = null;
  let matchedSite: string = sitesToTry[0];

  for (const s of sitesToTry) {
    try {
      const url = `https://www.dlsite.com/${s}/api/=/product.json?workno=${encodeURIComponent(id)}&locale=${encodeURIComponent(localeCookie)}`;
      const res = await session.defaultSession.fetch(url, {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
          'Accept-Language': getAcceptLanguageHeader()
        },
        signal: AbortSignal.timeout(8000)
      });
      if (res.status === 429) {
        return {
          detailMeta: {
            creators: [],
            detailedTags: [],
            updates: [],
            fetchedAt: ''
          },
          rateLimited: true
        };
      }
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      const entry = Array.isArray(json) ? json[0] : json;
      if (entry && typeof entry === 'object' && (entry as Record<string, unknown>).workno) {
        raw = entry as Record<string, any>;
        matchedSite = s;
        break;
      }
    } catch {
      // Try fallback site
    }
  }

  if (!raw) return null;

  const creators: { role: string; names: string[] }[] = [];
  const pushCreators = (role: string, rawNames: string[]) => {
    const cleaned = [...new Set(rawNames.map((n) => n.trim()).filter(Boolean))];
    if (cleaned.length === 0) return;
    const existing = creators.find((c) => c.role === role);
    if (existing) {
      existing.names = [...new Set([...existing.names, ...cleaned])];
    } else {
      creators.push({ role, names: cleaned });
    }
  };

  if (raw.creaters && typeof raw.creaters === 'object' && !Array.isArray(raw.creaters)) {
    const roleMap: Record<string, string> = {
      created_by: '作家',
      author_by: '作家',
      writer_by: '作家',
      scenario_by: '剧本',
      illust_by: '插画',
      voice_by: '声优',
      music_by: '音乐',
      others_by: '其他'
    };
    const roleOrder = [
      'created_by',
      'author_by',
      'writer_by',
      'scenario_by',
      'illust_by',
      'voice_by',
      'music_by',
      'others_by'
    ];
    const cObj = raw.creaters as Record<string, { name?: string }[]>;
    const orderedKeys = [
      ...roleOrder.filter((k) => k in cObj),
      ...Object.keys(cObj).filter((k) => !roleOrder.includes(k))
    ];
    for (const key of orderedKeys) {
      const list = cObj[key];
      if (!Array.isArray(list) || list.length === 0) continue;
      const names = list.map((x) => (x?.name || '').trim()).filter(Boolean);
      pushCreators(roleMap[key] || key, names);
    }
  }

  const detailedTags: StoreWorkTag[] = [];
  const seenTag = new Set<string>();
  if (Array.isArray(raw.genres)) {
    for (const g of raw.genres as Array<{ id?: number | string; search_val?: string; name?: string }>) {
      const name = String(g?.name || '').trim();
      if (!name || seenTag.has(name)) continue;
      seenTag.add(name);
      const gid = String(g?.search_val || g?.id || '').trim();
      detailedTags.push({ id: gid || undefined, name });
    }
  }

  const updates: StoreWorkUpdateEntry[] = [];
  if (Array.isArray(raw.contents)) {
    for (const c of raw.contents as Array<{
      file_name?: string;
      file_size_unit?: string;
      file_size?: string;
      update_date?: string;
    }>) {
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

  const makerId =
    typeof raw.maker_id === 'string' && raw.maker_id.trim()
      ? raw.maker_id.trim().toUpperCase()
      : undefined;
  const seriesId =
    (typeof raw.title_id === 'string' && raw.title_id.trim()
      ? raw.title_id.trim().toUpperCase()
      : undefined) ||
    (typeof raw.series_id === 'string' && raw.series_id.trim()
      ? raw.series_id.trim().toUpperCase()
      : undefined);
  const seriesName =
    (typeof raw.title_name === 'string' && raw.title_name.trim() ? raw.title_name.trim() : undefined) ||
    (typeof raw.series_name === 'string' && raw.series_name.trim()
      ? raw.series_name.trim()
      : undefined);
  const ageRating = parseAgeRating(raw.age_category, matchedSite);
  const releaseDate =
    typeof raw.regist_date === 'string' && raw.regist_date ? raw.regist_date.slice(0, 10) : undefined;
  const rateRaw = Number(raw.rate_average_2dp ?? raw.rate_average ?? 0);
  const rateAverage = Number.isFinite(rateRaw) && rateRaw > 0 ? rateRaw : undefined;
  const cienUrl = makerId ? await lookupCircleCienUrl(makerId) : undefined;
  const resolvedTitle =
    typeof raw.work_name === 'string' && raw.work_name.trim() ? raw.work_name.trim() : undefined;
  let resolvedCover = typeof raw.image_main?.url === 'string' ? raw.image_main.url.trim() : '';
  if (resolvedCover.startsWith('//')) resolvedCover = `https:${resolvedCover}`;

  return {
    detailMeta: {
      makerId,
      seriesId,
      seriesName,
      cienUrl,
      ageRating,
      ageSchemaVer: 2,
      releaseDate,
      rateAverage,
      creators,
      detailedTags,
      updates: updates.slice(0, 3),
      fetchedAt: new Date().toISOString()
    },
    title: resolvedTitle,
    coverUrl: resolvedCover || undefined,
    fileSize: formatFileSize(raw.contents_file_size as number | string | undefined),
    circleName: typeof raw.maker_name === 'string' ? raw.maker_name.trim() || undefined : undefined
  };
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

export async function fetchSeriesProfile(
  site: StoreSite,
  seriesId: string,
  seriesNameHint?: string,
  page = 1
): Promise<StoreSeriesProfile> {
  const sid = seriesId.trim().toUpperCase();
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

  const fetchSiteHtml = async (targetSite: StoreSite): Promise<string> => {
    const pageSeg = page > 1 ? `/page/${page}` : '';
    const url = `https://www.dlsite.com/${targetSite}/fsr/=/title_id/${encodeURIComponent(sid)}/per_page/100${pageSeg}`;
    try {
      const res = await session.defaultSession.fetch(url, {
        credentials: 'include',
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': getAcceptLanguageHeader()
        }
      });
      return res.ok ? await res.text() : '';
    } catch {
      return '';
    }
  };

  let effectiveSite: StoreSite = site;
  let html = await fetchSiteHtml(site);
  let ids = extractProductIdsFromHtml(html, 100);
  if (ids.length === 0) {
    const altSite: StoreSite = site === 'maniax' ? 'home' : 'maniax';
    const altHtml = await fetchSiteHtml(altSite);
    const altIds = extractProductIdsFromHtml(altHtml, 100);
    if (altIds.length > 0) {
      effectiveSite = altSite;
      html = altHtml;
      ids = altIds;
    }
  }

  const totalMatch =
    html.match(/<strong[^>]*>(\d+)<\/strong>\s*(?:件|作品)/i) || html.match(/(\d+)\s*件中/);
  const works = await hydrateWorkIds(ids, effectiveSite, 6);
  const totalWorks = totalMatch?.[1] ? Math.max(Number(totalMatch[1]), works.length) : works.length;

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const parsedHeading = h1Match
    ? htmlToPlainText(h1Match[1])
        .replace(/の?作品一覧|系列作品|シリーズ|「|」/g, '')
        .trim()
    : '';
  const seriesName = seriesNameHint?.trim() || parsedHeading || sid;
  const firstWithMeta = works.find((w) => w.circleName || w.coverUrl) || works[0];

  return {
    seriesId: sid,
    seriesName,
    site: effectiveSite,
    circleName: firstWithMeta?.circleName,
    makerId: firstWithMeta?.makerId,
    coverUrl: firstWithMeta?.coverUrl,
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
  { fetchedAt: number; banners: StoreCampaignBanner[] }
>();

function parseCampaignHeroFromHtml(
  html: string,
  fallback: Partial<StoreCampaignBanner>
): StoreCampaignBanner {
  const heroMatch = html.match(/<img[^>]*class="[^"]*cp_img[^"]*"[^>]*src="([^"]+)"/i);
  const heroAltMatch = html.match(/<img[^>]*class="[^"]*cp_img[^"]*"[^>]*alt="([^"]+)"/i);
  const ogImgRaw = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1] || '';
  const ogImgUsable =
    ogImgRaw && !/summary_large_image|ogp_default|dlsite_logo/i.test(ogImgRaw)
      ? normalizeUrl(decodeHtmlEntities(ogImgRaw))
      : undefined;
  const subcopyMatch = html.match(/<span[^>]*class="[^"]*subcopy[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const maincopyMatch = html.match(/<span[^>]*class="[^"]*maincopy[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const dateMatch = html.match(/<h3[^>]*class="[^"]*cp_date[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
  const noticeMatch = html.match(
    /<div[^>]*class="[^"]*message_caution_title[^"]*"[^>]*>([\s\S]*?)<\/div>/i
  );
  const h1Raw = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '';
  const cleanH1 = htmlToPlainText(h1Raw).replace(/\s+/g, ' ').trim();
  const usableH1 =
    cleanH1 &&
    cleanH1.length <= 60 &&
    !/^(?:搜索结果|検索結果|Search Results|DLsite)$/i.test(cleanH1)
      ? cleanH1
      : '';
  const pageTitleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const cleanPageTitle = pageTitleMatch?.[1]
    ? htmlToPlainText(pageTitleMatch[1])
        .replace(/[:：｜|].*$/, '')
        .trim()
    : '';
  const usablePageTitle =
    cleanPageTitle && !/搜索结果|検索結果|Search Results/i.test(cleanPageTitle)
      ? cleanPageTitle
      : '';

  // Fallback to first featured work cover when a promo page has neither cp_img nor banner image
  let firstWorkImg: string | undefined;
  if (!heroMatch && !fallback.heroImageUrl && !fallback.bannerImageUrl && !ogImgUsable) {
    const workImgM = html.match(
      /((?:https?:)?\/\/img\.dlsite\.jp\/(?:modpub|resize)\/images2\/work\/[^'"\s)]+\.(?:jpg|webp|png))/i
    );
    if (workImgM?.[1]) {
      firstWorkImg = normalizeUrl(workImgM[1]);
    }
  }

  // Never let a generic site-wide og:image overwrite a specific homepage campaign banner!
  const heroImageUrl = heroMatch
    ? normalizeUrl(decodeHtmlEntities(heroMatch[1]))
    : fallback.heroImageUrl || fallback.bannerImageUrl || ogImgUsable || firstWorkImg;
  const subcopy = subcopyMatch ? htmlToPlainText(subcopyMatch[1]).trim() : fallback.subcopy;
  const mainTitle =
    (maincopyMatch ? htmlToPlainText(maincopyMatch[1]).trim() : '') ||
    (heroAltMatch ? decodeHtmlEntities(heroAltMatch[1]).trim() : '') ||
    usableH1 ||
    fallback.title ||
    usablePageTitle ||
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
  site: StoreSite,
  floor: StoreFloor = 'doujin'
): Promise<StoreCampaignBanner | null> {
  const list = await fetchActiveCampaignBanners(site, floor);
  return list[0] || null;
}

async function fetchFloorCampaignBannersRaw(
  site: StoreSite,
  floor: StoreFloor
): Promise<StoreCampaignBanner[]> {
  const slug = resolveFloorSlug(site, floor);
  const homeUrl = `https://www.dlsite.com/${slug}/`;
  const res = await session.defaultSession.fetch(homeUrl, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    return [];
  }
  const html = await res.text();
  const rawBanners: StoreCampaignBanner[] = [];
  const seenKeys = new Set<string>();
  const toAbsUrl = (rawHref: string): string => {
    const clean = decodeHtmlEntities(rawHref).trim();
    if (!clean) return '';
    if (clean.startsWith('//')) return `https:${clean}`;
    if (clean.startsWith('/')) return `https://www.dlsite.com${clean}`;
    return clean;
  };
  const getCampaignDedupKey = (rawUrl: string): string => {
    try {
      const u = new URL(rawUrl);
      const qKey = u.searchParams.get('key') || u.searchParams.get('genrekey');
      if (qKey) return `${u.pathname.split('/=/')[0].replace(/\/+$/, '')}|key=${qKey}`;
      const pathKey = u.pathname.match(/\/(?:key|custom_genres)\/([^/]+)/i)?.[1];
      if (pathKey) return `${u.pathname.split('/=/')[0]}|key=${pathKey}`;
      return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    } catch {
      return rawUrl;
    }
  };
  const isSupportedCampaignUrl = (url: string): boolean => {
    if (/custom_genres|coupon/i.test(url)) return false;
    return /^https?:\/\/(?:www\.)?dlsite\.com\/[^/]+\/campaign\//i.test(url);
  };

  // 1. Vue header campaign banner (p-headerBannerPc, used on maniax/home/aix)
  const bannerBlockMatch = html.match(
    /<div[^>]*class="[^"]*p-headerBannerPc[^"]*"[^>]*>([\s\S]*?)<\/ul>\s*<\/div>/i
  );
  if (bannerBlockMatch) {
    const headerItemRe = /<li[^>]*class="[^"]*p-headerBannerPc__item[^"]*"([^>]*)>([\s\S]*?)<\/li>/gi;
    let hm: RegExpExecArray | null;
    while ((hm = headerItemRe.exec(bannerBlockMatch[1])) !== null) {
      const liAttrs = hm[1];
      const liBody = hm[2];
      const hrefMatch = liBody.match(/<a[^>]*href="([^"]+)"/i);
      if (!hrefMatch) continue;
      const url = toAbsUrl(hrefMatch[1]);
      const dedupKey = url ? getCampaignDedupKey(url) : '';
      if (!url || !isSupportedCampaignUrl(url) || seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      const bgMatch = liAttrs.match(/background-color:\s*([^;"]+)/i);
      const imgMatch = liBody.match(/<img[^>]*class="[^"]*p-headerBannerPc__image[^"]*"[^>]*>/i);
      const srcMatch = imgMatch ? imgMatch[0].match(/src="([^"]+)"/i) : null;
      const altMatch = imgMatch ? imgMatch[0].match(/alt="([^"]+)"/i) : null;
      const limitMatch = liBody.match(
        /<div[^>]*class="[^"]*p-headerBannerPc__limitContent[^"]*"[^>]*>([\s\S]*?)<\/div>/i
      );
      rawBanners.push({
        url,
        bannerImageUrl: srcMatch ? toAbsUrl(srcMatch[1]) : '',
        bgColor: bgMatch ? bgMatch[1].trim() : undefined,
        limitText: limitMatch ? htmlToPlainText(limitMatch[1]).replace(/\s+/g, ' ').trim() : undefined,
        title: altMatch ? decodeHtmlEntities(altMatch[1]).trim() : '限时促销活动'
      });
    }
  }

  // 2. Classic floor header/top banner links (<a href=".../campaign/..."><img ...></a>, used on pro/soft/appx)
  const directBannerRe =
    /<a[^>]+href="([^"]*(?:\/campaign\/|\/promo\/works|\/genres\/works|\/fsr\/=\/custom_genres\/)[^"]*)"[^>]*>([\s\S]{0,600}?)<\/a>/gi;
  let dm: RegExpExecArray | null;
  while ((dm = directBannerRe.exec(html)) !== null) {
    if (rawBanners.length >= 8) break;
    const url = toAbsUrl(dm[1]);
    if (!url || !isSupportedCampaignUrl(url)) continue;
    const inner = dm[2];
    const imgSrc = inner.match(/<img[^>]+(?:data-src|src)="([^"]+)"/i)?.[1] || '';
    if (!imgSrc || /spacer|blank|1x1|icon_|btn_/i.test(imgSrc)) continue;
    const dedupKey = getCampaignDedupKey(url);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    const alt = inner.match(/alt="([^"]+)"/i)?.[1] || '';
    rawBanners.push({
      url,
      bannerImageUrl: toAbsUrl(imgSrc),
      bgColor: '#1e293b',
      title: alt ? decodeHtmlEntities(alt).replace(/【[^】]+】\s*$/, '').trim() : ''
    });
  }

  // 3. Center carousel DLsite campaign slides (p-centerBannerPc__slide, e.g. bulkbuy / special sale / coupon events)
  const slideRe = /<li[^>]*class="[^"]*p-centerBannerPc__slide[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = slideRe.exec(html)) !== null) {
    if (rawBanners.length >= 8) break;
    const body = sm[1];
    const hrefMatch = body.match(/<a[^>]*href="([^"]+)"/i);
    if (!hrefMatch) continue;
    const url = toAbsUrl(hrefMatch[1]);
    if (!isSupportedCampaignUrl(url)) continue;
    const dedupKey = getCampaignDedupKey(url);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    const imgTag = body.match(/<img[^>]*>/i)?.[0] || '';
    const srcMatch = imgTag.match(/(?:data-src|src)="([^"]+)"/i);
    const altMatch = imgTag.match(/(?:alt|title)="([^"]+)"/i);
    rawBanners.push({
      url,
      bannerImageUrl: srcMatch ? toAbsUrl(srcMatch[1]) : '',
      bgColor: '#1e293b',
      title: altMatch ? decodeHtmlEntities(altMatch[1]).trim() : ''
    });
  }

  // 4. Floor promotional slider cards (dc_work_group_header, e.g. pro "3本70%OFF 套装优惠", books winter sale)
  const groupHeaderRe =
    /<div[^>]*class="[^"]*\bdc_work_group_header\b[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div[^>]*class="[^"]*\bdc_work_group_body\b/gi;
  let gm: RegExpExecArray | null;
  while ((gm = groupHeaderRe.exec(html)) !== null) {
    if (rawBanners.length >= 8) break;
    const headerHtml = gm[1];
    const hrefMatch = headerHtml.match(/<a[^>]+href="([^"]+)"/i);
    if (!hrefMatch) continue;
    const url = toAbsUrl(hrefMatch[1]);
    if (!isSupportedCampaignUrl(url)) continue;
    const dedupKey = getCampaignDedupKey(url);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    const labelMatch = headerHtml.match(/<div[^>]*class="[^"]*\bdc_label\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const periodMatch = headerHtml.match(/<div[^>]*class="[^"]*\bdc_period\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const titleMatch = headerHtml.match(/<h2[^>]*class="[^"]*\bdc_title\b[^"]*"[^>]*>([\s\S]*?)<\/h2>/i);
    rawBanners.push({
      url,
      bannerImageUrl: '',
      bgColor: floor === 'pro' ? '#5c1438' : floor === 'books' ? '#14532d' : '#1e293b',
      subcopy: labelMatch ? htmlToPlainText(labelMatch[1]).trim() : undefined,
      periodText: periodMatch ? htmlToPlainText(periodMatch[1]).replace(/\s+/g, ' ').trim() : undefined,
      title: titleMatch ? htmlToPlainText(titleMatch[1]).trim() : ''
    });
  }

  // Prioritize official /campaign/ major sales (half/bulkbuy/sale) ahead of secondary promo lists
  const priorityScore = (u: string): number => {
    if (/\/campaign\/(?:sale|half)\b/i.test(u)) return 0;
    if (/\/campaign\/bulkbuy\b/i.test(u)) return 1;
    if (/\/campaign\//i.test(u)) return 2;
    return 3;
  };
  rawBanners.sort((a, b) => priorityScore(a.url) - priorityScore(b.url));

  const hydrated = await Promise.all(
    rawBanners.map(async (b) => {
      try {
        const campRes = await session.defaultSession.fetch(b.url, {
          credentials: 'include',
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': getAcceptLanguageHeader()
          }
        });
        if (campRes.ok) {
          const campHtml = await campRes.text();
          return parseCampaignHeroFromHtml(campHtml, b);
        }
      } catch {
        // Keep homepage banner fields if campaign detail fetch fails
      }
      return b;
    })
  );

  const seenFinal = new Set<string>();
  return hydrated.filter((b) => {
    if (/优惠券|優惠券|クーポン|coupon/i.test(`${b.title} ${b.subcopy || ''}`)) return false;
    const keyPart = getCampaignDedupKey(b.url);
    const titlePart = b.title.trim().toLowerCase();
    const imgPart = (b.heroImageUrl || b.bannerImageUrl || '').trim();
    if (seenFinal.has(`url:${keyPart}`)) return false;
    if (titlePart && imgPart && seenFinal.has(`ti:${titlePart}|${imgPart}`)) return false;
    seenFinal.add(`url:${keyPart}`);
    if (titlePart && imgPart) seenFinal.add(`ti:${titlePart}|${imgPart}`);
    return true;
  });
}

export async function fetchActiveCampaignBanners(
  site: StoreSite,
  floor: StoreFloor = 'doujin'
): Promise<StoreCampaignBanner[]> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie();
  const locale = getSettings().locale || 'zh-cn';
  const slug = resolveFloorSlug(site, floor);
  const cacheKey = `${site}:${slug}:${locale}`;
  const cached = campaignBannerCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return cached.banners;
  }

  let banners = await fetchFloorCampaignBannersRaw(site, floor);

  // On the default Doujin homepage, also surface major seasonal PC/Bishoujo game campaigns
  // (e.g. "美少女游戏 冬季促销" & "买3部70%OFF 套装优惠") so users see cross-floor major sales right on Home.
  if (floor === 'doujin') {
    const proBanners = await fetchFloorCampaignBannersRaw(site, 'pro').catch(() => [] as StoreCampaignBanner[]);
    const majorPro = proBanners.filter((b) => /\/campaign\/(?:half|bulkbuy|sale)\b/i.test(b.url));
    if (majorPro.length > 0) {
      const seenUrls = new Set(banners.map((b) => b.url));
      const merged = [...banners];
      for (const pb of majorPro) {
        if (seenUrls.has(pb.url)) continue;
        seenUrls.add(pb.url);
        merged.push(pb);
      }
      banners = merged;
    }
  }

  campaignBannerCache.set(cacheKey, { fetchedAt: Date.now(), banners });
  return banners;
}

export async function fetchStoreCampaign(
  site: StoreSite,
  campaignUrl: string,
  page = 1,
  order: StoreSortOrder = 'trend',
  filters?: {
    workType?: 'all' | 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other';
    workTypes?: ('game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[];
    genres?: string[];
    keyword?: string;
    minDiscount?: number;
    cnOnly?: boolean;
  }
): Promise<StoreCampaignPageData> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie();

  let targetUrl = campaignUrl;
  try {
    const parsed = new URL(campaignUrl);
    const isBulkbuy = /\/campaign\/bulkbuy\//i.test(parsed.pathname);
    const isSaleCampaign = /\/campaign\/sale\b/i.test(parsed.pathname);
    if (parsed.pathname.includes('/=/') && !isBulkbuy) {
      let p = parsed.pathname;
      const selectedWts =
        filters?.workTypes && filters.workTypes.length > 0
          ? filters.workTypes
          : filters?.workType && filters.workType !== 'all'
            ? [filters.workType]
            : [];
      if (selectedWts.length > 0) {
        const fsrMap: Record<string, string> = {
          game: 'game',
          voice: 'audio',
          comic: 'comic',
          cg: 'illust',
          video: 'movie'
        };
        const saleMap: Record<string, string> = {
          game: 'game',
          voice: 'music',
          comic: 'comic',
          cg: 'illust',
          video: 'movie',
          other: 'etc'
        };
        if (isSaleCampaign) {
          p = p.replace(/\/group1(?:%5B|\[)\d+(?:%5D|\])\/[^/]+/gi, '');
          selectedWts.forEach((wt, idx) => {
            if (saleMap[wt]) p = `${p.replace(/\/$/, '')}/group1[${idx}]/${saleMap[wt]}`;
          });
        } else {
          p = p.replace(/\/work_type_category(?:%5B|\[)\d+(?:%5D|\])\/[^/]+/gi, '');
          selectedWts.forEach((wt, idx) => {
            if (fsrMap[wt]) p = `${p.replace(/\/$/, '')}/work_type_category[${idx}]/${fsrMap[wt]}`;
          });
        }
      }
      if (filters?.genres && filters.genres.length > 0) {
        p = p.replace(/\/genre(?:%5B|\[)\d+(?:%5D|\])\/[^/]+/gi, '');
        filters.genres.forEach((gid, idx) => {
          if (gid) p = `${p.replace(/\/$/, '')}/genre[${idx}]/${encodeURIComponent(gid)}`;
        });
      }
      if (filters?.keyword?.trim()) {
        p = p.replace(/\/keyword\/[^/]+/gi, '');
        p = `${p.replace(/\/$/, '')}/keyword/${encodeURIComponent(filters.keyword.trim())}`;
      }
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
      if ((isSaleCampaign || isBulkbuy) && filters) {
        const selectedWts =
          filters.workTypes && filters.workTypes.length > 0
            ? filters.workTypes
            : filters.workType && filters.workType !== 'all'
              ? [filters.workType]
              : [];
        if (selectedWts.length > 0) {
          const saleMap: Record<string, string> = {
            game: 'game',
            voice: 'music',
            comic: 'comic',
            cg: 'illust',
            video: isBulkbuy ? 'game' : 'movie',
            other: 'etc'
          };
          const mapped = [...new Set(selectedWts.map((wt) => saleMap[wt]).filter(Boolean))];
          mapped.forEach((val, idx) => {
            parsed.searchParams.set(`group1[${idx}]`, val);
          });
        }
        if (filters.genres && filters.genres.length > 0) {
          filters.genres.forEach((gid, idx) => {
            if (gid) parsed.searchParams.set(`genre[${idx}]`, gid);
          });
        }
        if (filters.minDiscount && filters.minDiscount >= 80) {
          parsed.searchParams.set('discount_rate[0]', 'c13');
        } else if (filters.minDiscount && filters.minDiscount >= 50) {
          parsed.searchParams.set('discount_rate[0]', 'c12');
        }
        if (filters.cnOnly) {
          for (const k of [...parsed.searchParams.keys()]) {
            if (/^group2\[\d+\]$/i.test(k)) {
              parsed.searchParams.delete(k);
            }
          }
          parsed.searchParams.set('group2[0]', 'CHI_HANS');
        }
        if (filters.keyword?.trim()) {
          parsed.searchParams.set('keyword', filters.keyword.trim());
        }
      }
      if (order && order !== 'trend' && !isBulkbuy) {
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

  const res = await fetchWith429Retry(targetUrl, {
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
  const campSlugMatch = targetUrl.match(/dlsite\.com\/([a-z]+)\//i);
  const campSlug = campSlugMatch?.[1]?.toLowerCase() || site;
  const parsedCards = parseStoreCardsFromHtml(listChunk, site, campSlug, 40);
  let works: StoreWorkItem[] = [];
  let rawCount = parsedCards.length;
  if (parsedCards.length > 0) {
    works = await enrichStoreCardsWithBatchStats(parsedCards.slice(0, 30), site, campSlug);
  } else {
    const workIds = extractProductIdsFromHtml(listChunk, 30);
    rawCount = workIds.length;
    works = workIds.length > 0 ? await hydrateWorkIds(workIds, site, 8, campSlug) : [];
  }
  const hasMore =
    new RegExp(`page/${page + 1}(?:\\b|/|")|page=${page + 1}(?:\\b|&|")`, 'i').test(html) ||
    rawCount >= 24;

  // Parse full campaign total work count directly from page metadata/HTML without loading all pages
  let totalCount: number | undefined;
  const totalPatterns: RegExp[] = [
    /"page_info"\s*:\s*\{[^}]{0,160}?"count"\s*:\s*([0-9,]+)/i,
    /class="[^"]*\bpage_total\b[^"]*"[^>]*>[\s\S]{0,160}?<strong[^>]*>\s*([0-9,]+)\s*<\/strong>/i,
    /<strong[^>]*>\s*([0-9,]+)\s*<\/strong>\s*(?:件(?:中|の|\/)?|items?|部|件作品)/i,
    /全\s*<strong[^>]*>\s*([0-9,]+)\s*<\/strong>\s*件/i,
    /(?:total_count|totalCount|work_count)["']?\s*[:=]\s*["']?([0-9,]+)/i,
    /data-total(?:_count)?="([0-9,]+)"/i,
    /([0-9,]+)\s*件中\s*[0-9,]+\s*[〜~\-–]/i
  ];
  for (const re of totalPatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const n = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n >= works.length && n < 1_000_000) {
        totalCount = n;
        break;
      }
    }
  }
  if (totalCount === undefined && !hasMore) {
    totalCount = works.length;
  }

  return { campaign, works, hasMore, totalCount };
}

const campaignTypeCountsCache = new Map<string, { ts: number; counts: Record<string, number> }>();

export async function fetchStoreCampaignTypeCounts(
  site: StoreSite,
  campaignUrl: string,
  filters?: {
    workType?: 'all' | 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other';
    workTypes?: ('game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[];
    genres?: string[];
    keyword?: string;
    minDiscount?: number;
    cnOnly?: boolean;
  }
): Promise<Record<string, number>> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie();

  const genreKey = (filters?.genres || []).join(',');
  const cacheKey = `${site}|${campaignUrl}|${filters?.keyword?.trim() || ''}|${filters?.minDiscount || 0}|${filters?.cnOnly ? 1 : 0}|${genreKey}`;
  const cached = campaignTypeCountsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    return cached.counts;
  }

  const isBulkbuy = /\/campaign\/bulkbuy\//i.test(campaignUrl);
  const isSaleCampaign = /\/campaign\/sale\b/i.test(campaignUrl);
  if (!isSaleCampaign && !isBulkbuy && !campaignUrl.includes('/fsr/=/')) {
    return {};
  }

  const keys: ('all' | 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[] = isBulkbuy
    ? ['all', 'game', 'voice', 'comic', 'cg', 'other']
    : ['all', 'game', 'voice', 'comic', 'cg', 'video', 'other'];

  const buildUrl = (wt: string): string => {
    try {
      const parsed = new URL(campaignUrl);
      if (parsed.pathname.includes('/=/') && !isBulkbuy) {
        let p = parsed.pathname;
        if (wt !== 'all') {
          const m: Record<string, string> = isSaleCampaign
            ? { game: 'game', voice: 'music', comic: 'comic', cg: 'illust', video: 'movie', other: 'etc' }
            : { game: 'game', voice: 'audio', comic: 'comic', cg: 'illust', video: 'movie' };
          if (m[wt]) {
            p = p.replace(/\/(?:group1|work_type_category)(?:%5B|\[)\d+(?:%5D|\])\/[^/]+/gi, '');
            p = `${p.replace(/\/$/, '')}/${isSaleCampaign ? 'group1[0]' : 'work_type_category[0]'}/${m[wt]}`;
          }
        }
        if (filters?.keyword?.trim()) {
          p = p.replace(/\/keyword\/[^/]+/gi, '');
          p = `${p.replace(/\/$/, '')}/keyword/${encodeURIComponent(filters.keyword.trim())}`;
        }
        if (filters?.genres && filters.genres.length > 0) {
          p = p.replace(/\/genre(?:%5B|\[)\d+(?:%5D|\])\/[^/]+/gi, '');
          filters.genres.forEach((gid, idx) => {
            if (gid) p = `${p.replace(/\/$/, '')}/genre[${idx}]/${encodeURIComponent(gid)}`;
          });
        }
        parsed.pathname = p;
        return parsed.toString();
      }
      if (wt !== 'all') {
        const m: Record<string, string> = {
          game: 'game',
          voice: 'music',
          comic: 'comic',
          cg: 'illust',
          video: isBulkbuy ? 'game' : 'movie',
          other: 'etc'
        };
        if (m[wt]) parsed.searchParams.set('group1[0]', m[wt]);
      }
      if (filters?.minDiscount && filters.minDiscount >= 80) {
        parsed.searchParams.set('discount_rate[0]', 'c13');
      } else if (filters?.minDiscount && filters.minDiscount >= 50) {
        parsed.searchParams.set('discount_rate[0]', 'c12');
      }
      if (filters?.cnOnly) {
        for (const k of [...parsed.searchParams.keys()]) {
          if (/^group2\[\d+\]$/i.test(k)) parsed.searchParams.delete(k);
        }
        parsed.searchParams.set('group2[0]', 'CHI_HANS');
      }
      if (filters?.keyword?.trim()) {
        parsed.searchParams.set('keyword', filters.keyword.trim());
      }
      if (filters?.genres && filters.genres.length > 0) {
        filters.genres.forEach((gid, idx) => {
          if (gid) parsed.searchParams.set(`genre[${idx}]`, gid);
        });
      }
      return parsed.toString();
    } catch {
      return campaignUrl;
    }
  };

  const counts: Record<string, number> = {};
  let cursor = 0;
  const worker = async () => {
    while (cursor < keys.length) {
      const key = keys[cursor++];
      try {
        const res = await fetchWith429Retry(buildUrl(key), {
          credentials: 'include',
          headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': getAcceptLanguageHeader() }
        });
        if (!res.ok) continue;
        const html = await res.text();
        const m =
          html.match(/"page_info"\s*:\s*\{[^}]{0,160}?"count"\s*:\s*([0-9,]+)/i) ||
          html.match(/class="[^"]*\bpage_total\b[^"]*"[^>]*>[\s\S]{0,160}?<strong[^>]*>\s*([0-9,]+)\s*<\/strong>/i) ||
          html.match(/<strong[^>]*>\s*([0-9,]+)\s*<\/strong>\s*(?:件|items?|部)/i);
        if (m?.[1]) {
          const n = Number(m[1].replace(/,/g, ''));
          if (Number.isFinite(n) && n >= 0 && n < 1_000_000) {
            counts[key] = n;
            continue;
          }
        }
        const listStart = html.indexOf('id="search_result_list"');
        counts[key] = extractProductIdsFromHtml(listStart >= 0 ? html.slice(listStart) : html, 60).length;
      } catch {
        // ignore single facet error
      }
    }
  };

  await Promise.all([worker(), worker()]);
  if (Object.keys(counts).length > 0) {
    campaignTypeCountsCache.set(cacheKey, { ts: Date.now(), counts });
  }
  return counts;
}

export async function fetchStoreAnnounce(
  site: StoreSite,
  mode: 'day' | 'release' = 'day',
  pageUrl?: string
): Promise<StoreAnnouncePageData> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie();

  const defaultUrl =
    mode === 'release'
      ? `https://www.dlsite.com/${site}/announce/list`
      : `https://www.dlsite.com/${site}/announce/list/day`;
  const targetUrl = pageUrl && /^https?:\/\/[^/]*dlsite\.com\//i.test(pageUrl) ? pageUrl : defaultUrl;

  const res = await session.defaultSession.fetch(targetUrl, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    throw new Error(`发售预告页加载失败 (HTTP ${res.status})`);
  }
  const html = await res.text();

  // 1. Parse date / month / season selector options between option_tab and ana_work_wrapper
  const tabIdx = html.indexOf('option_tab');
  const wrapIdx = html.indexOf('id="ana_work_wrapper"');
  const selectorBlock =
    tabIdx >= 0 && wrapIdx > tabIdx
      ? html.slice(tabIdx, wrapIdx)
      : html.slice(0, Math.min(html.length, 60000));

  const dateOptions: StoreAnnounceDateOption[] = [];
  const subDateOptions: StoreAnnounceDateOption[] = [];

  if (mode === 'day') {
    const statusMatch = selectorBlock.match(/<div[^>]+class="[^"]*\bstatus_select\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (statusMatch) {
      const listChunk = statusMatch[1];
      const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
      let liM: RegExpExecArray | null;
      while ((liM = liRe.exec(listChunk)) !== null) {
        if (/option_tab_item/i.test(liM[0])) continue;
        const inner = liM[1];
        const aM = inner.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (aM) {
          const label = htmlToPlainText(aM[2]).replace(/\s+/g, ' ').trim();
          if (label) {
            dateOptions.push({ label, url: aM[1], active: false });
          }
        } else {
          const pM = inner.match(/<p[^>]+class="[^"]*select[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
          if (pM) {
            const label = htmlToPlainText(pM[1]).replace(/\s+/g, ' ').trim();
            if (label) {
              dateOptions.push({ label, url: targetUrl, active: true });
            }
          }
        }
      }
    }
  } else {
    // Release-date mode: parse month links (/year/YYYY/mon/M) and season links (/season/XX)
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let liM: RegExpExecArray | null;
    while ((liM = liRe.exec(selectorBlock)) !== null) {
      const inner = liM[1];
      if (/option_tab_item/i.test(liM[0])) continue;
      const aM = inner.match(/<a[^>]+href="([^"]*announce\/list[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      if (aM) {
        const href = aM[1];
        const label = htmlToPlainText(aM[2]).replace(/\s+/g, ' ').trim();
        if (!label) continue;
        const isSelected = /class="[^"]*(?:select|selected|on)[^"]*"/i.test(liM[0]) || href === targetUrl;
        if (/\/season\//i.test(href)) {
          subDateOptions.push({ label, url: href, active: isSelected });
        } else if (/\/mon\/\d+/i.test(href)) {
          dateOptions.push({ label, url: href, active: isSelected });
        }
      } else {
        const selM = inner.match(/<(?:p|span|strong)[^>]*class="[^"]*(?:select|on|current)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|span|strong)>/i);
        if (selM) {
          const label = htmlToPlainText(selM[1]).replace(/\s+/g, ' ').trim();
          if (!label) continue;
          if (/(?:上旬|中旬|下旬|Early|Mid|Late|\(\d+)/i.test(label)) {
            subDateOptions.push({ label, url: targetUrl, active: true });
          } else if (/(?:\d+月|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i.test(label)) {
            dateOptions.push({ label, url: targetUrl, active: true });
          }
        }
      }
    }
  }

  // 2. Section title
  const h3Match = html.match(/<h3[^>]+class="[^"]*work_update[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
  const sectionTitle = h3Match
    ? htmlToPlainText(h3Match[1]).replace(/\s+/g, ' ').trim()
    : '';

  // 3. Parse 2-column announce work cards
  const works: StoreAnnounceWorkItem[] = [];
  const seenWorkIds = new Set<string>();
  const rightRankIdx = html.indexOf('right_module right_rank');
  const mainChunk =
    wrapIdx >= 0
      ? html.slice(wrapIdx, rightRankIdx > wrapIdx ? rightRankIdx : undefined)
      : html;

  const itemParts = mainChunk.split(/<div[^>]+class="[^"]*\bn_worklist_item\b[^"]*"[^>]*>/i).slice(1);
  for (const part of itemParts) {
    if (works.length >= 80) break;
    const idMatch = part.match(/product_id\/((?:RJ|VJ|BJ)\d+)/i) || part.match(/data-product_id="((?:RJ|VJ|BJ)\d+)"/i);
    if (!idMatch) continue;
    const workId = idMatch[1].toUpperCase();
    if (seenWorkIds.has(workId)) continue;
    seenWorkIds.add(workId);

    const imgMatch =
      part.match(/<img[^>]+class="[^"]*lazy[^"]*"[^>]+(?:data-src|src)="([^"]+)"/i) ||
      part.match(/<img[^>]+src="([^"]*img\.dlsite\.jp[^"]+)"/i);
    const coverUrl = normalizeUrl(imgMatch?.[1] || '');

    const catMatch = part.match(/<div[^>]+class="[^"]*work_category\s+type_([A-Z0-9]+)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const typeCode = catMatch?.[1] || '';
    const categoryLabel = catMatch ? htmlToPlainText(catMatch[2]).trim() : '';

    const expMatch = part.match(/<span[^>]+class="[^"]*expected_date[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const expectedDate = expMatch ? htmlToPlainText(expMatch[1]).replace(/\s+/g, ' ').trim() : '';

    const badges: string[] = [];
    const badgeRe = /<span[^>]+class="[^"]*icon_lead[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
    let bm: RegExpExecArray | null;
    while ((bm = badgeRe.exec(part)) !== null) {
      const b = htmlToPlainText(bm[1]).trim();
      if (b && !badges.includes(b)) badges.push(b);
    }

    const titleMatch = part.match(/<dt[^>]+class="[^"]*work_name[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const productUrl = titleMatch?.[1] || `https://www.dlsite.com/${site}/announce/=/product_id/${workId}.html`;
    const title = titleMatch ? htmlToPlainText(titleMatch[2]).trim() : workId;

    const makerMatch = part.match(/<dd[^>]+class="[^"]*maker_name[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"]*maker_id\/(RG\d+)\.html[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
    const makerId = makerMatch?.[2]?.toUpperCase();
    const circleName = makerMatch ? htmlToPlainText(makerMatch[3]).trim() : '';

    const priceWrapMatch = part.match(/<dd[^>]+class="[^"]*work_price_wrap[^"]*"[^>]*>([\s\S]*?)<\/dd>/i);
    const priceText = priceWrapMatch
      ? htmlToPlainText(priceWrapMatch[1]).replace(/\s+/g, ' ').trim()
      : '';

    const textMatch = part.match(/<dd[^>]+class="[^"]*work_text[^"]*"[^>]*>([\s\S]*?)<\/dd>/i);
    const description = textMatch ? htmlToPlainText(textMatch[1]).replace(/\s+/g, ' ').trim() : '';

    const tags: string[] = [];
    const tagIds: string[] = [];
    const genreBlockMatch = part.match(/<dd[^>]+class="[^"]*work_genre[^"]*"[^>]*>([\s\S]*?)<\/dd>/i);
    if (genreBlockMatch) {
      const tagRe = /<(?:span|a)([^>]*)>([\s\S]*?)<\/(?:span|a)>/gi;
      let tm: RegExpExecArray | null;
      while ((tm = tagRe.exec(genreBlockMatch[1])) !== null) {
        const attrs = tm[1] || '';
        const gidM = attrs.match(/\/genre\/(\d{2,6})/i);
        if (gidM?.[1] && !tagIds.includes(gidM[1])) tagIds.push(gidM[1]);
        const t = htmlToPlainText(tm[2]).trim();
        if (t && !tags.includes(t)) tags.push(t);
      }
    }

    const hasTrial = /icon_TRI|体验版|体験版|Trial/i.test(part) && !/btn_free_sample\s+disabled/i.test(part);

    works.push({
      workId,
      title,
      circleName,
      makerId,
      siteId: site,
      coverUrl,
      productUrl,
      categoryLabel,
      workType: mapDlsiteTypeToWorkType(typeCode),
      expectedDate,
      badges,
      priceText,
      description,
      tags,
      tagIds: tagIds.length > 0 ? tagIds : undefined,
      hasTrial
    });
  }

  // Hydrate wishlist counts via batch info ajax
  if (works.length > 0) {
    try {
      const stats = await fetchBatchInfoAjax(
        works.map((w) => w.workId),
        site
      );
      for (const w of works) {
        const st = stats[w.workId];
        if (st && typeof st.wishlist_count === 'number') {
          w.wishlistCount = st.wishlist_count;
        }
      }
    } catch {
      // ignore batch info errors
    }
  }

  // 4. Parse right sidebar "7日预告排行榜" (up to 30 items)
  const ranking: StoreAnnounceRankItem[] = [];
  if (rightRankIdx >= 0) {
    const rankChunk = html.slice(rightRankIdx, rightRankIdx + 120000);
    const tableEnd = rankChunk.indexOf('</table>');
    const rowsChunk = tableEnd > 0 ? rankChunk.slice(0, tableEnd) : rankChunk;
    const trRe = /<tr[^>]+class="[^"]*\brank(\d+)\b[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
    let trM: RegExpExecArray | null;
    while ((trM = trRe.exec(rowsChunk)) !== null) {
      const rank = Number(trM[1]) || ranking.length + 1;
      const rowHtml = trM[2];
      const idM =
        rowHtml.match(/data-product_id="((?:RJ|VJ|BJ)\d+)"/i) ||
        rowHtml.match(/product_id\/((?:RJ|VJ|BJ)\d+)/i);
      if (!idM) continue;
      const workId = idM[1].toUpperCase();
      const imgM = rowHtml.match(/<img[^>]+src="([^"]*img\.dlsite\.jp[^"]+)"/i);
      const coverUrl = normalizeUrl(imgM?.[1] || '');
      const nameM = rowHtml.match(/<dd[^>]+class="[^"]*work_name[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const productUrl = nameM?.[1] || `https://www.dlsite.com/${site}/announce/=/product_id/${workId}.html`;
      const title = nameM ? htmlToPlainText(nameM[2]).trim() : workId;
      const circleM = rowHtml.match(/<dd[^>]+class="[^"]*circle_name[^"]*"[^>]*>[\s\S]*?<a[^>]+href="([^"]*maker_id\/(RG\d+)\.html[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      const makerId = circleM?.[2]?.toUpperCase();
      const circleName = circleM ? htmlToPlainText(circleM[3]).trim() : '';

      ranking.push({
        rank,
        workId,
        title,
        circleName,
        makerId,
        coverUrl,
        productUrl,
        siteId: site
      });
    }
  }

  return {
    mode,
    sectionTitle,
    dateOptions,
    subDateOptions: subDateOptions.length > 0 ? subDateOptions : undefined,
    works,
    ranking
  };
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

export async function scanUnownedDlcsForLibrary(
  onProgress?: (event: LibrarySyncProgressEvent) => void,
  targetWorkId?: string
): Promise<DlcDiscoveryResult> {
  const targetUpper = targetWorkId ? targetWorkId.trim().toUpperCase() : '';
  const emitProgress = (percent: number, message: string, current?: number, total?: number) => {
    onProgress?.({
      phase: 'dlc_scan',
      percent: Math.max(0, Math.min(100, Math.round(percent))),
      message,
      current,
      total
    });
  };

  emitProgress(5, '正在准备检测未拥有 DLC...');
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
  const allBaseGames = ownedDlsiteGames.filter((w) => !isDlcOrPatchTitle(w.title || ''));
  const ownedBaseGames = targetUpper
    ? allBaseGames.filter((w) => w.workId.toUpperCase() === targetUpper)
    : allBaseGames;
  const targetCircleNorm =
    targetUpper && ownedBaseGames[0]?.circleName
      ? ownedBaseGames[0].circleName.trim().toLowerCase()
      : '';
  const ownedDlcGames = ownedDlsiteGames.filter((w) => {
    if (!isDlcOrPatchTitle(w.title || '')) return false;
    if (!targetUpper) return true;
    return Boolean(targetCircleNorm && (w.circleName || '').trim().toLowerCase() === targetCircleNorm);
  });

  if (ownedBaseGames.length === 0) {
    const cleaned = getDiscoveredDlcs();
    emitProgress(100, '库中暂无可检索的已购游戏本体');
    return {
      ok: true,
      message: '库中暂无可检索的 DLsite 已购游戏本体',
      scannedCircles: 0,
      foundCount: 0,
      itemsByParent: cleaned
    };
  }

  // Step 1: Batch-resolve maker_id, title_id (series), and site_id via info/ajax (50 works/request)
  emitProgress(15, `正在解析 ${ownedBaseGames.length} 部游戏所属社团与系列...`);
  const allGameIds = [
    ...new Set([
      ...ownedBaseGames.map((w) => w.workId.toUpperCase()),
      ...ownedDlcGames.map((w) => w.workId.toUpperCase())
    ])
  ];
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
  const totalScanUnits = Math.max(1, seriesList.length + circleList.length);
  let completedScanUnits = 0;
  let seriesCursor = 0;
  const seriesConcurrency = Math.max(1, Math.min(3, seriesList.length));
  const seriesWorker = async () => {
    while (seriesCursor < seriesList.length) {
      if (Date.now() < rateLimitedUntil) {
        hitRateLimit = true;
        break;
      }
      const sGroup = seriesList[seriesCursor++];
      completedScanUnits += 1;
      emitProgress(
        22 + (completedScanUnits / totalScanUnits) * 62,
        `正在检索系列/社团未拥有 DLC (${completedScanUnits}/${totalScanUnits})...`,
        completedScanUnits,
        totalScanUnits
      );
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
  const concurrency = Math.max(1, Math.min(3, circleList.length));

  const worker = async () => {
    while (cursor < circleList.length) {
      if (Date.now() < rateLimitedUntil) {
        hitRateLimit = true;
        break;
      }
      const group = circleList[cursor++];
      completedScanUnits += 1;
      emitProgress(
        22 + (completedScanUnits / totalScanUnits) * 62,
        `正在检索系列/社团未拥有 DLC (${completedScanUnits}/${totalScanUnits})...`,
        completedScanUnits,
        totalScanUnits
      );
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
  const nextMap: Record<string, UnownedDlcRecord[]> =
    targetUpper || hitRateLimit ? { ...getDiscoveredDlcs() } : {};
  if (targetUpper && !hitRateLimit) {
    delete nextMap[targetUpper];
  }

  for (const m of matchedRaw) {
    if (ownedIds.has(m.workId)) continue;
    if (targetUpper && m.parentWorkId.toUpperCase() !== targetUpper) continue;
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
  const foundCount = targetUpper
    ? (saved[targetUpper] || []).length
    : Object.values(saved).reduce((acc, arr) => acc + arr.length, 0);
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

function getTodayJstDateString(): string {
  const jst = new Date(Date.now() + 9 * 3600 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchStoreReleaseCalendar(
  site: StoreSite,
  date?: string,
  category: StoreCalendarCategory = 'all'
): Promise<StoreCalendarPageData> {
  if (site === 'maniax') {
    await ensureAdultCookie();
  }
  await syncDlsiteLocaleCookie();

  const targetDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : getTodayJstDateString();
  const cdate = targetDate.slice(0, 7);
  const catSeg =
    category && category !== 'all' ? `/work_type_category/${encodeURIComponent(category)}` : '';
  const targetUrl = `https://www.dlsite.com/${site}/new/=/date/${targetDate}/cdate/${cdate}${catSeg}/show_layout/2`;

  const res = await session.defaultSession.fetch(targetUrl, {
    credentials: 'include',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': getAcceptLanguageHeader()
    }
  });
  if (!res.ok) {
    throw new Error(`发售日历加载失败 (HTTP ${res.status})`);
  }
  const html = await res.text();

  const headerMatch = html.match(/<h3[^>]+class="[^"]*work_update[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
  const rawHeader = headerMatch ? htmlToPlainText(headerMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const countMatch = rawHeader.match(/[（(]\s*(\d+)/);

  const works: StoreWorkItem[] = [];
  const seenIds = new Set<string>();
  const parts = html.split(/<div\s+class="n_worklist_item"/i);

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i].slice(0, 12000);
    const idMatch = part.match(/data-product_id="([RVB]J\d{6,8})"/i) || part.match(/product_id\/([RVB]J\d{6,8})\.html/i);
    if (!idMatch) continue;
    const workId = idMatch[1].toUpperCase();
    if (seenIds.has(workId)) continue;
    seenIds.add(workId);

    const rawName = part.match(/data-work_name="([^"]+)"/i)?.[1];
    const linkTitle = part.match(/<dt[^>]+class="[^"]*work_name[^"]*"[^>]*>[\s\S]*?<a[^>]+title="([^"]+)"/i)?.[1];
    const title = decodeHtmlEntities((rawName || linkTitle || workId).trim());

    const makerId = part.match(/data-maker_id="(RG\d+)"/i)?.[1]?.toUpperCase() || '';
    const makerLinkMatch = part.match(/<dd[^>]+class="[^"]*maker_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    const circleName = makerLinkMatch ? htmlToPlainText(makerLinkMatch[1]).trim() : '';

    const typeCode = (part.match(/data-work_type="([A-Z0-9]+)"/i)?.[1] || '').toUpperCase();
    const catMatch = part.match(/<div[^>]+class="[^"]*work_category[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const categoryLabel = catMatch ? htmlToPlainText(catMatch[1]).trim() : '';

    const thumbMatch =
      part.match(/((?:https?:)?\/\/img\.dlsite\.jp\/(?:resize|modpub)\/images2\/[^'"\s)]+\.(?:jpg|webp|png))/i);
    let coverUrl = thumbMatch ? thumbMatch[1] : '';
    if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;

    const price = Number(part.match(/data-price="(\d+)"/i)?.[1] || 0);
    const officialPrice = Number(part.match(/data-official_price="(\d+)"/i)?.[1] || price);
    const discountRate =
      officialPrice > 0 && price < officialPrice
        ? Math.round(((officialPrice - price) / officialPrice) * 100)
        : 0;

    const periodMatch = part.match(/<span[^>]+class="[^"]*period_date[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const saleEndDate = periodMatch ? htmlToPlainText(periodMatch[1]).trim() : '';
    const isExclusive = /type_exclusive/i.test(part);

    const textMatch = part.match(/<dd[^>]+class="[^"]*work_text[^"]*"[^>]*>([\s\S]*?)<\/dd>/i);
    const summary = textMatch ? htmlToPlainText(textMatch[1]).replace(/\s+/g, ' ').trim() : '';

    const tags: string[] = [];
    const tagIds: string[] = [];
    const tagBlock = part.match(/<div[^>]+class="[^"]*search_tag[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (tagBlock) {
      const tagRe = /<a([^>]*)>([\s\S]*?)<\/a>/gi;
      let tm: RegExpExecArray | null;
      while ((tm = tagRe.exec(tagBlock[1])) !== null) {
        const attrs = tm[1] || '';
        const gidM = attrs.match(/\/genre\/(\d{2,6})/i);
        if (gidM?.[1] && !tagIds.includes(gidM[1])) tagIds.push(gidM[1]);
        const tg = htmlToPlainText(tm[2]).trim();
        if (tg && !tags.includes(tg)) tags.push(tg);
      }
    }

    const optionsStr = (part.match(/data-options="([^"]*)"/i)?.[1] || '').toUpperCase();
    const optTokens = optionsStr.split('#').filter(Boolean);
    const aiType: 'none' | 'partial' | 'full' = optTokens.includes('AIG')
      ? 'full'
      : optTokens.includes('AIP')
        ? 'partial'
        : 'none';

    const dlMatch = part.match(/class="[^"]*work_dl[^"]*"[^>]*>[\s\S]*?(\d[\d,]*)/i);
    const dlCount = dlMatch ? Number(dlMatch[1].replace(/,/g, '')) : undefined;

    const localWork = getWork(workId);
    works.push({
      workId,
      title,
      circleName,
      makerId,
      siteId: site,
      workType: mapDlsiteTypeToWorkType(typeCode),
      dlsiteTypeCode: typeCode,
      coverUrl,
      sampleImages: coverUrl ? [coverUrl] : [],
      productUrl: `https://www.dlsite.com/${site}/work/=/product_id/${workId}.html`,
      price,
      officialPrice,
      discountRate,
      dlCount,
      tags,
      tagIds: tagIds.length > 0 ? tagIds : undefined,
      summary,
      remoteUpdatedAt: targetDate,
      isOwned: Boolean(localWork?.isOwned),
      aiType,
      categoryLabel,
      saleEndDate,
      isExclusive
    });
  }

  // Batch hydrate CNY prices, accurate ratings, and sales counts via info/ajax
  if (works.length > 0) {
    const chunkSize = 80;
    for (let offset = 0; offset < works.length; offset += chunkSize) {
      const slice = works.slice(offset, offset + chunkSize);
      try {
        const stats = await fetchBatchInfoAjax(
          slice.map((w) => w.workId),
          site
        );
        for (const w of slice) {
          const st = stats[w.workId];
          if (!st) continue;
          if (typeof st.price === 'number') w.price = st.price;
          if (typeof st.official_price === 'number') w.officialPrice = st.official_price;
          if (typeof st.discount_rate === 'number' && st.discount_rate > 0) w.discountRate = st.discount_rate;
          if (st.locale_price?.zh_CN !== undefined) w.priceCny = Number(st.locale_price.zh_CN) || undefined;
          if (st.locale_official_price?.zh_CN !== undefined) {
            w.officialPriceCny = Number(st.locale_official_price.zh_CN) || undefined;
          }
          if (typeof st.dl_count === 'number') w.dlCount = st.dl_count;
          if (typeof st.rate_average_2dp === 'number') w.rateAverage = st.rate_average_2dp;
          if (typeof st.rate_count === 'number') w.rateCount = st.rate_count;
        }
      } catch {
        // ignore chunk error
      }
    }
  }

  const [yStr, mStr, dStr] = targetDate.split('-');
  const totalCount = countMatch ? Number(countMatch[1]) : works.length;
  const sectionTitle = rawHeader || `${yStr}年 ${Number(mStr)}月${Number(dStr)}日 (${totalCount}部)`;

  return {
    date: targetDate,
    totalCount,
    sectionTitle,
    works
  };
}
