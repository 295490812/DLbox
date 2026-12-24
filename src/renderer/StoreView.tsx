import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Film,
  Flame,
  Gamepad2,
  Globe,
  Headphones,
  Heart,
  History,
  Image as ImageIcon,
  Languages,
  Library,
  Loader2,
  Megaphone,
  MessageSquareText,
  Music,
  Plus,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sword,
  Tag,
  ThumbsUp,
  UserCheck,
  Wrench,
  X
} from 'lucide-react';
import type {
  AppLocale,
  StoreAiFilter,
  StoreCircleProfile,
  StoreFeedMode,
  StoreFloor,
  StoreHomeData,
  StoreSearchFilters,
  StoreSearchScope,
  StoreSite,
  StoreSortOrder,
  StoreWorkDetail,
  StoreWorkItem,
  WorkType
} from '../shared/types';

export type StoreRoute =
  | { kind: 'top'; floor?: StoreFloor }
  | {
      kind: 'category';
      floor?: StoreFloor;
      mode: Exclude<StoreFeedMode, 'search'>;
      label: string;
      filters?: StoreSearchFilters;
    }
  | { kind: 'search'; floor?: StoreFloor; query: string; filters?: StoreSearchFilters }
  | { kind: 'circle'; floor?: StoreFloor; makerId: string; circleName: string }
  | { kind: 'work'; floor?: StoreFloor; work: StoreWorkItem };

function getFloorUrlSlug(site: StoreSite, floor: StoreFloor = 'doujin'): string {
  if (floor === 'pro') return site === 'maniax' ? 'pro' : 'soft';
  if (floor === 'appx') return site === 'maniax' ? 'appx' : 'app';
  if (floor === 'ai') return site === 'maniax' ? 'ai' : 'home';
  return site;
}

export function getStoreRouteUrl(site: StoreSite, route: StoreRoute): string {
  const slug = getFloorUrlSlug(site, route.floor || 'doujin');
  const base = `https://www.dlsite.com/${slug}`;
  if (route.kind === 'top') return `${base}/`;
  if (route.kind === 'work') {
    return route.work.productUrl || `${base}/work/=/product_id/${route.work.workId}.html`;
  }
  if (route.kind === 'circle') {
    return `${base}/circle/profile/=/maker_id/${route.makerId}.html`;
  }
  if (route.kind === 'search') {
    const q = route.query ? `/keyword/${encodeURIComponent(route.query)}` : '';
    return `${base}/fsr/=${q}/order/${route.filters?.order || 'trend'}`;
  }
  switch (route.mode) {
    case 'ranking':
      return `${base}/ranking/day`;
    case 'new':
    case 'calendar':
      return `${base}/new`;
    case 'announce':
      return `${base}/announce/list`;
    case 'sale':
      return `${base}/fsr/=/is_sale/1/order/trend`;
    case 'game':
      return `${base}/fsr/=/work_type_category[0]/game/order/trend`;
    case 'video':
      return `${base}/fsr/=/work_type_category[0]/movie/order/trend`;
    case 'voice':
      return `${base}/fsr/=/work_type_category[0]/audio/order/trend`;
    case 'comic':
      return `${base}/fsr/=/work_type_category[0]/manga/order/trend`;
    case 'cg':
      return `${base}/fsr/=/work_type_category[0]/illust/order/trend`;
    case 'cn':
      return `${base}/fsr/=/options[0]/CHI_HANS/order/trend`;
    default:
      return `${base}/`;
  }
}

interface StoreViewProps {
  site: StoreSite;
  locale?: AppLocale;
  r18Enabled?: boolean;
  route: StoreRoute;
  reloadToken: number;
  ownedWorkIds: Set<string>;
  onNavigate: (next: StoreRoute) => void;
  onOpenInLibrary: (workId: string) => void;
  onAddWorkToLibrary: (workId: string) => Promise<void>;
  onOpenCienUrl?: (url: string) => void;
  onChangeLocale?: (next: AppLocale) => void;
  onToggleR18?: (next: boolean) => void;
  onNotify?: (msg: string) => void;
}

const FLOOR_TABS: { key: StoreFloor; label: string }[] = [
  { key: 'doujin', label: '同人' },
  { key: 'pro', label: 'PC软件' },
  { key: 'appx', label: '手机游戏' },
  { key: 'voice', label: '语音·音声' },
  { key: 'tool', label: '制作软件·素材' },
  { key: 'ai', label: 'AI生成' }
];

type SubTabItem = {
  key: 'top' | Exclude<StoreFeedMode, 'search'>;
  label: string;
  icon?: React.ReactNode;
};

const FLOOR_SUB_TABS: Record<StoreFloor, SubTabItem[]> = {
  doujin: [
    { key: 'top', label: 'TOP' },
    { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
    { key: 'video', label: '视频', icon: <Film size={13} /> },
    { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
    { key: 'comic', label: '漫画', icon: <BookOpen size={13} /> },
    { key: 'cg', label: 'CG·插画', icon: <ImageIcon size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'announce', label: '发售预告作品', icon: <Megaphone size={13} /> },
    { key: 'calendar', label: '发售日历', icon: <Calendar size={13} /> },
    { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
  ],
  pro: [
    { key: 'top', label: 'TOP' },
    { key: 'adv', label: '冒险', icon: <Heart size={13} /> },
    { key: 'sln', label: '模拟', icon: <Gamepad2 size={13} /> },
    { key: 'rpg', label: '角色扮演', icon: <Sword size={13} /> },
    { key: 'act', label: '动作', icon: <Flame size={13} /> },
    { key: 'other_game', label: '其他游戏', icon: <Tag size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'announce', label: '发售预告作品', icon: <Megaphone size={13} /> },
    { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
  ],
  appx: [
    { key: 'top', label: 'TOP' },
    { key: 'indie', label: '独立游戏', icon: <Gamepad2 size={13} /> },
    { key: 'adv', label: '冒险', icon: <Heart size={13} /> },
    { key: 'rpg', label: '角色扮演', icon: <Sword size={13} /> },
    { key: 'sln', label: '模拟', icon: <SlidersHorizontal size={13} /> },
    { key: 'act', label: '动作', icon: <Flame size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
  ],
  voice: [
    { key: 'top', label: 'TOP' },
    { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
    { key: 'music', label: '音乐', icon: <Music size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'announce', label: '发售预告作品', icon: <Megaphone size={13} /> },
    { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
    { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
  ],
  tool: [
    { key: 'top', label: 'TOP' },
    { key: 'software', label: '工具·软件', icon: <Wrench size={13} /> },
    { key: 'material', label: '素材', icon: <ImageIcon size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
    { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
  ],
  ai: [
    { key: 'top', label: 'TOP' },
    { key: 'cg', label: 'CG·插画', icon: <ImageIcon size={13} /> },
    { key: 'comic', label: '漫画', icon: <BookOpen size={13} /> },
    { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
    { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> },
    { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
  ],
  netgame: [
    { key: 'top', label: 'TOP' },
    { key: 'rpg', label: '角色扮演', icon: <Sword size={13} /> },
    { key: 'sln', label: '模拟', icon: <Gamepad2 size={13} /> },
    { key: 'adv', label: '冒险', icon: <Heart size={13} /> },
    { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
    { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
  ]
};

const SCOPE_OPTIONS: { value: StoreSearchScope; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'game', label: '游戏' },
  { value: 'video', label: '视频' },
  { value: 'voice', label: '音声·ASMR' },
  { value: 'comic', label: '漫画' },
  { value: 'cg', label: 'CG·插画' },
  { value: 'tool', label: '工具·素材' }
];

const ORDER_OPTIONS: { value: StoreSortOrder; label: string }[] = [
  { value: 'trend', label: '人气趋势' },
  { value: 'dl_d', label: '销量最高' },
  { value: 'release_d', label: '最新发售' },
  { value: 'rate_d', label: '评分最高' },
  { value: 'price_a', label: '价格从低到高' },
  { value: 'price_d', label: '价格从高到低' }
];

const TYPE_BADGE: Record<WorkType, string> = {
  game: '游戏',
  voice: '语音',
  comic: '漫画',
  cg: 'CG',
  other: '作品'
};

function formatPrice(item: StoreWorkItem, locale?: AppLocale): { current: string; original: string } {
  const useRmb = (!locale || locale === 'zh-cn') && item.priceCny && item.priceCny > 0;
  if (useRmb) {
    const current = `${item.priceCny!.toFixed(2)} RMB`;
    const original =
      item.discountRate > 0 && item.officialPriceCny && item.officialPriceCny > item.priceCny!
        ? `${item.officialPriceCny.toFixed(2)} RMB`
        : '';
    return { current, original };
  }
  const current = !item.price || item.price <= 0 ? '免费' : `¥${item.price.toLocaleString('ja-JP')}`;
  const original =
    item.discountRate > 0 && item.officialPrice > item.price
      ? `¥${item.officialPrice.toLocaleString('ja-JP')}`
      : '';
  return { current, original };
}

function renderStars(avg = 0) {
  const filled = Math.round(avg);
  return (
    <span className="dl-stars" aria-label={`评分 ${avg.toFixed(2)}`}>
      {[1, 2, 3, 4, 5].map((idx) => (
        <Star
          key={idx}
          size={13}
          className={idx <= filled ? 'dl-star-filled' : 'dl-star-empty'}
          fill={idx <= filled ? '#fbc600' : 'none'}
        />
      ))}
    </span>
  );
}

const LOCALE_LABELS: Record<AppLocale, string> = {
  'zh-cn': '简体中文 (RMB)',
  'zh-tw': '繁體中文',
  'ja-jp': '日本語',
  'en-us': 'English'
};

interface TranslatedDetailState {
  locale: AppLocale;
  title: string;
  sections: { heading?: string; text: string }[];
  specs: { label: string; value: string }[];
  reviews: { title: string; text: string }[];
}

const RECENT_WORKS_KEY = 'dlsite_recent_works_v1';

function loadRecentWorks(): StoreWorkItem[] {
  try {
    const raw = localStorage.getItem(RECENT_WORKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 16) : [];
  } catch {
    return [];
  }
}

function saveRecentWork(work: StoreWorkItem): StoreWorkItem[] {
  const prev = loadRecentWorks();
  const next = [work, ...prev.filter((w) => w.workId !== work.workId)].slice(0, 16);
  try {
    localStorage.setItem(RECENT_WORKS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota
  }
  return next;
}

export default function StoreView({
  site,
  locale = 'zh-cn',
  r18Enabled = true,
  route,
  reloadToken,
  ownedWorkIds,
  onNavigate,
  onOpenInLibrary,
  onAddWorkToLibrary,
  onOpenCienUrl,
  onChangeLocale,
  onToggleR18,
  onNotify
}: StoreViewProps) {
  const activeFloor: StoreFloor = route.floor || 'doujin';
  const currentSubTabs = FLOOR_SUB_TABS[activeFloor] || FLOOR_SUB_TABS.doujin;

  // Search & Advanced filter state
  const [searchInput, setSearchInput] = useState('');
  const [scope, setScope] = useState<StoreSearchScope>('all');
  const [order, setOrder] = useState<StoreSortOrder>('trend');
  const [isSale, setIsSale] = useState(false);
  const [cnOnly, setCnOnly] = useState(false);
  const [aiFilter, setAiFilter] = useState<StoreAiFilter>('all');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);

  // Feed & pagination state
  const [homeData, setHomeData] = useState<StoreHomeData | null>(null);
  const [listItems, setListItems] = useState<StoreWorkItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState('');
  const [cartedIds, setCartedIds] = useState<Set<string>>(() => new Set());
  const [wishedIds, setWishedIds] = useState<Set<string>>(() => new Set());
  const [busyActionKey, setBusyActionKey] = useState('');
  const [activeImage, setActiveImage] = useState('');

  // Rich Work Detail + Built-in Google Translate state
  const [workDetail, setWorkDetail] = useState<StoreWorkDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [lightboxImg, setLightboxImg] = useState('');
  const [autoTranslate, setAutoTranslate] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dlsite_auto_translate') === '1';
    } catch {
      return false;
    }
  });
  const [showTranslated, setShowTranslated] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatedDetail, setTranslatedDetail] = useState<TranslatedDetailState | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(() => new Set());

  // Recently viewed works
  const [recentWorks, setRecentWorks] = useState<StoreWorkItem[]>(() => loadRecentWorks());

  // Circle Profile Page state
  const [circleProfile, setCircleProfile] = useState<StoreCircleProfile | null>(null);
  const [circleOrder, setCircleOrder] = useState<StoreSortOrder>('release_d');
  const [circleLang, setCircleLang] = useState<string>('all');
  const [circlePage, setCirclePage] = useState(1);
  const [circleLoadingMore, setCircleLoadingMore] = useState(false);
  const [circleHasMore, setCircleHasMore] = useState(false);
  const [followingCircle, setFollowingCircle] = useState(false);
  const [followedCircles, setFollowedCircles] = useState<Set<string>>(() => new Set());

  const toggleAutoTranslate = () => {
    setAutoTranslate((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('dlsite_auto_translate', next ? '1' : '0');
      } catch {
        // Ignore
      }
      onNotify?.(next ? '已开启内置谷歌自动翻译' : '已关闭自动翻译（仍可手动点击翻译）');
      return next;
    });
  };

  // Fetch rich DLsite work detail when viewing a work
  useEffect(() => {
    if (route.kind !== 'work') {
      setWorkDetail(null);
      setTranslatedDetail(null);
      setShowTranslated(false);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setWorkDetail(null);
    setTranslatedDetail(null);
    setShowTranslated(false);

    window.dlsiteApi
      .fetchStoreWorkDetail(site, route.work.workId)
      .then((detail) => {
        if (!cancelled) setWorkDetail(detail);
      })
      .catch(() => {
        // Fallback to route.work summary
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [site, route, locale, reloadToken]);

  const runGoogleTranslateDetail = async (detail: StoreWorkDetail | null, fallbackWork: StoreWorkItem) => {
    if (translating) return;
    setTranslating(true);
    try {
      const baseTitle = detail?.title || fallbackWork.title;
      const baseSections =
        detail && detail.sections.length > 0
          ? detail.sections
          : fallbackWork.summary
            ? [{ images: [], text: fallbackWork.summary }]
            : [];
      const baseSpecs = detail?.specs || [];
      const baseReviews = detail?.reviews || [];

      const textsToTranslate: string[] = [baseTitle];
      for (const sec of baseSections) {
        textsToTranslate.push(sec.heading || '');
        textsToTranslate.push(sec.text || '');
      }
      for (const sp of baseSpecs) {
        textsToTranslate.push(sp.value || '');
      }
      for (const rv of baseReviews) {
        textsToTranslate.push(rv.title || '');
        textsToTranslate.push(rv.text || '');
      }

      const translated = await window.dlsiteApi.translateTexts(textsToTranslate, locale);
      let idx = 0;
      const tTitle = translated[idx++] || baseTitle;
      const tSections = baseSections.map((sec) => {
        const h = translated[idx++];
        const t = translated[idx++];
        return {
          heading: sec.heading ? h || sec.heading : undefined,
          text: sec.text ? t || sec.text : ''
        };
      });
      const tSpecs = baseSpecs.map((sp) => {
        const v = translated[idx++];
        return { label: sp.label, value: v || sp.value };
      });
      const tReviews = baseReviews.map((rv) => {
        const rt = translated[idx++];
        const rx = translated[idx++];
        return { title: rv.title ? rt || rv.title : '', text: rv.text ? rx || rv.text : '' };
      });

      setTranslatedDetail({
        locale,
        title: tTitle,
        sections: tSections,
        specs: tSpecs,
        reviews: tReviews
      });
      setShowTranslated(true);
    } catch (err) {
      onNotify?.(`谷歌翻译失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTranslating(false);
    }
  };

  // Auto-translate work detail when autoTranslate is enabled
  useEffect(() => {
    if (
      route.kind !== 'work' ||
      !autoTranslate ||
      detailLoading ||
      !workDetail ||
      locale === 'ja-jp'
    ) {
      return;
    }
    if (translatedDetail && translatedDetail.locale === locale) {
      setShowTranslated(true);
      return;
    }
    void runGoogleTranslateDetail(workDetail, route.work);
  }, [autoTranslate, detailLoading, workDetail, locale, route]);

  // Hydrate initial cart & wishlist states from real DLsite account
  useEffect(() => {
    let cancelled = false;
    window.dlsiteApi
      .getCartAndWishlistIds()
      .then(({ cartIds, wishlistIds }) => {
        if (cancelled) return;
        setCartedIds(new Set(cartIds.map((id) => id.toUpperCase())));
        setWishedIds(new Set(wishlistIds.map((id) => id.toUpperCase())));
      })
      .catch(() => {
        // Ignore if offline or not logged in
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  useEffect(() => {
    if (route.kind === 'search') {
      setSearchInput(route.query);
      setScope(route.filters?.scope || 'all');
      setOrder(route.filters?.order || 'trend');
      setIsSale(Boolean(route.filters?.isSale));
      setCnOnly(Boolean(route.filters?.cnOnly));
      setAiFilter(route.filters?.aiFilter || 'all');
      setPriceMin(route.filters?.priceMin ? String(route.filters.priceMin) : '');
      setPriceMax(route.filters?.priceMax ? String(route.filters.priceMax) : '');
    } else if (route.kind === 'category' && route.filters) {
      setOrder(route.filters.order || 'trend');
    }
    if (route.kind === 'work') {
      setActiveImage(route.work.coverUrl);
      setRevealedSpoilers(new Set());
      setRecentWorks(saveRecentWork(route.work));
    }
    if (route.kind === 'circle') {
      setCircleOrder('release_d');
      setCircleLang('all');
      setCirclePage(1);
    }
  }, [route]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (scope !== 'all') count++;
    if (order !== 'trend') count++;
    if (isSale) count++;
    if (cnOnly) count++;
    if (aiFilter !== 'all') count++;
    if (priceMin.trim()) count++;
    if (priceMax.trim()) count++;
    return count;
  }, [scope, order, isSale, cnOnly, aiFilter, priceMin, priceMax]);

  useEffect(() => {
    let cancelled = false;
    if (route.kind === 'work') {
      setLoading(false);
      setError('');
      return;
    }

    setPage(1);
    setHasMore(true);

    (async () => {
      setLoading(true);
      setError('');
      try {
        if (route.kind === 'top') {
          const data = await window.dlsiteApi.fetchStoreHome(site, activeFloor);
          if (!cancelled) setHomeData(data);
        } else if (route.kind === 'category') {
          const items = await window.dlsiteApi.fetchStoreFeed(site, route.mode, undefined, {
            ...route.filters,
            floor: activeFloor,
            page: 1
          });
          if (!cancelled) {
            setListItems(items);
            setHasMore(items.length >= 20);
          }
        } else if (route.kind === 'search') {
          const items = await window.dlsiteApi.fetchStoreFeed(site, 'search', route.query, {
            ...route.filters,
            floor: activeFloor,
            page: 1
          });
          if (!cancelled) {
            setListItems(items);
            setHasMore(items.length >= 20);
          }
        } else if (route.kind === 'circle') {
          const profile = await window.dlsiteApi.fetchCircleProfile(
            site,
            route.makerId,
            circleOrder,
            1,
            circleLang
          );
          if (!cancelled) {
            setCircleProfile(profile);
            setCirclePage(1);
            setCircleHasMore(profile.works.length >= 24);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载商店数据失败');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [site, route, reloadToken, circleOrder, circleLang]);

  const activeSubKey = useMemo(() => {
    if (route.kind === 'top') return 'top';
    if (route.kind === 'category') return route.mode;
    return '';
  }, [route]);

  const buildCurrentFilters = (): StoreSearchFilters => ({
    floor: activeFloor,
    scope,
    order,
    isSale,
    cnOnly,
    aiFilter,
    priceMin: priceMin.trim() ? Number(priceMin) : undefined,
    priceMax: priceMax.trim() ? Number(priceMax) : undefined
  });

  const handleSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setFilterPanelOpen(false);
    const q = searchInput.trim();
    const filters = buildCurrentFilters();
    const hasFilter =
      filters.scope !== 'all' ||
      filters.order !== 'trend' ||
      filters.isSale ||
      filters.cnOnly ||
      filters.aiFilter !== 'all' ||
      Boolean(filters.priceMin) ||
      Boolean(filters.priceMax);

    if (!q && !hasFilter) {
      onNavigate({ kind: 'top', floor: activeFloor });
      return;
    }
    onNavigate({ kind: 'search', floor: activeFloor, query: q, filters });
  };

  const handleResetFilters = () => {
    setScope('all');
    setOrder('trend');
    setIsSale(false);
    setCnOnly(false);
    setAiFilter('all');
    setPriceMin('');
    setPriceMax('');
  };

  const handleLoadMore = async () => {
    if (loadingMore || route.kind === 'top' || route.kind === 'work' || route.kind === 'circle') return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const more =
        route.kind === 'category'
          ? await window.dlsiteApi.fetchStoreFeed(site, route.mode, undefined, {
              ...route.filters,
              floor: activeFloor,
              page: nextPage
            })
          : await window.dlsiteApi.fetchStoreFeed(site, 'search', route.query, {
              ...route.filters,
              floor: activeFloor,
              page: nextPage
            });

      setListItems((prev) => {
        const seen = new Set(prev.map((i) => i.workId));
        const deduped = more.filter((m) => !seen.has(m.workId));
        if (deduped.length === 0) setHasMore(false);
        return [...prev, ...deduped];
      });
      setPage(nextPage);
      if (more.length < 15) setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleAdd = async (workId: string) => {
    setAddingId(workId);
    try {
      await onAddWorkToLibrary(workId);
    } finally {
      setAddingId('');
    }
  };

  const handleToggleCart = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const id = workId.toUpperCase();
    const key = `cart:${id}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    const alreadyInCart = cartedIds.has(id);
    try {
      const res = alreadyInCart
        ? await window.dlsiteApi.removeFromCart(id, site)
        : await window.dlsiteApi.addToCart(id, site);
      if (res.ok) {
        setCartedIds((prev) => {
          const next = new Set(prev);
          if (alreadyInCart) next.delete(id);
          else next.add(id);
          return next;
        });
      }
      onNotify?.(res.message);
    } finally {
      setBusyActionKey('');
    }
  };

  const handleToggleWishlist = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const id = workId.toUpperCase();
    const key = `wish:${id}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    const alreadyWished = wishedIds.has(id);
    try {
      const res = alreadyWished
        ? await window.dlsiteApi.removeFromWishlist(id, site)
        : await window.dlsiteApi.addToWishlist(id, site);
      if (res.ok) {
        setWishedIds((prev) => {
          const next = new Set(prev);
          if (alreadyWished) next.delete(id);
          else next.add(id);
          return next;
        });
      }
      onNotify?.(res.message);
    } finally {
      setBusyActionKey('');
    }
  };

  const handleLoadMoreCircle = async () => {
    if (circleLoadingMore || route.kind !== 'circle' || !circleProfile) return;
    const nextPage = circlePage + 1;
    setCircleLoadingMore(true);
    try {
      const more = await window.dlsiteApi.fetchCircleProfile(
        site,
        route.makerId,
        circleOrder,
        nextPage,
        circleLang
      );
      setCircleProfile((prev) => {
        if (!prev) return more;
        const seen = new Set(prev.works.map((w) => w.workId));
        const deduped = more.works.filter((w) => !seen.has(w.workId));
        if (deduped.length === 0) setCircleHasMore(false);
        return { ...prev, works: [...prev.works, ...deduped] };
      });
      setCirclePage(nextPage);
      if (more.works.length < 20) setCircleHasMore(false);
    } finally {
      setCircleLoadingMore(false);
    }
  };

  const handleFollowCircle = async (makerId: string) => {
    if (followingCircle) return;
    setFollowingCircle(true);
    try {
      const res = await window.dlsiteApi.followCircle(site, makerId);
      if (res.ok) {
        setFollowedCircles((prev) => new Set(prev).add(makerId));
      }
      onNotify?.(res.message);
    } finally {
      setFollowingCircle(false);
    }
  };

  const openCirclePage = (makerId: string | undefined, circleName: string) => {
    if (makerId) {
      onNavigate({ kind: 'circle', floor: activeFloor, makerId, circleName });
    } else if (circleName) {
      onNavigate({ kind: 'search', floor: activeFloor, query: circleName });
    }
  };

  const renderCard = (item: StoreWorkItem, rankIndex?: number) => {
    const upperId = item.workId.toUpperCase();
    const owned = item.isOwned || ownedWorkIds.has(item.workId);
    const inCart = cartedIds.has(upperId);
    const inWish = wishedIds.has(upperId);
    const { current, original } = formatPrice(item, locale);
    const hasStats = (item.rateCount ?? 0) > 0 || (item.reviewCount ?? 0) > 0;

    return (
      <div
        key={item.workId}
        className="dl-card"
        onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: item })}
      >
        <div className="dl-card-cover-wrap">
          {item.coverUrl ? (
            <img className="dl-card-cover" src={item.coverUrl} alt={item.title} loading="lazy" />
          ) : (
            <div className="dl-card-cover dl-card-cover-empty">{item.workId}</div>
          )}
          {rankIndex !== undefined && (
            <span className={`dl-rank-badge ${rankIndex < 3 ? `top-${rankIndex + 1}` : ''}`}>
              #{rankIndex + 1}
            </span>
          )}
          {owned && <span className="dl-owned-badge">已入库</span>}
        </div>

        <div className="dl-card-body">
          <div className="dl-card-title" title={item.title}>
            {item.title}
          </div>
          <div
            className="dl-card-circle dl-card-circle-link"
            title={item.circleName ? `查看社团「${item.circleName}」主页` : item.workId}
            onClick={(e) => {
              if (!item.circleName) return;
              e.stopPropagation();
              openCirclePage(item.makerId, item.circleName);
            }}
          >
            {item.circleName || item.workId}
          </div>

          <div className="dl-card-price-row">
            <span className="dl-card-price-red">{current}</span>
            {original && <span className="dl-card-old-price">{original}</span>}
          </div>

          {typeof item.dlCount === 'number' && item.dlCount > 0 && (
            <div className="dl-card-sales">售出数: {item.dlCount.toLocaleString('en-US')}</div>
          )}

          {hasStats && (
            <div className="dl-card-rating-row">
              {renderStars(item.rateAverage || 0)}
              <span className="dl-card-rate-num">({item.rateCount ?? 0})</span>
              {(item.reviewCount ?? 0) > 0 && (
                <span className="dl-card-review-num">
                  <MessageSquareText size={12} /> ({item.reviewCount})
                </span>
              )}
            </div>
          )}

          {item.discountRate > 0 && (
            <div className="dl-card-discount-bar">{item.discountRate}%OFF</div>
          )}
        </div>

        {/* Hover footer: Add to Cart + Wishlist Star */}
        <div className="dl-card-hover-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`dl-hover-cart-btn ${inCart ? 'done' : ''}`}
            disabled={busyActionKey === `cart:${upperId}`}
            onClick={(e) => void handleToggleCart(e, upperId)}
            title={inCart ? '点击移出购物车' : '加入购物车'}
          >
            {busyActionKey === `cart:${upperId}` ? (
              <Loader2 size={13} className="spin" />
            ) : inCart ? (
              <Check size={13} />
            ) : (
              <ShoppingCart size={13} />
            )}
            <span>{inCart ? '已加入购物车' : '加入购物车'}</span>
          </button>
          <button
            type="button"
            className={`dl-hover-wish-btn ${inWish ? 'done' : ''}`}
            disabled={busyActionKey === `wish:${upperId}`}
            onClick={(e) => void handleToggleWishlist(e, upperId)}
            title={inWish ? '点击取消收藏' : '加入收藏夹'}
          >
            <Star size={15} fill={inWish ? '#fbc600' : 'none'} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="dl-store-shell">
      {/* DLsite-style Search Bar + Dual-Tab Top Bar */}
      <div className="dl-store-topbar">
        {/* Search Row with Scope Select + Advanced Filter ("指定条件") */}
        <div className="dl-store-search-row">
          <form className="dl-store-search-box" onSubmit={handleSearchSubmit}>
            <select
              className="dl-scope-select"
              value={scope}
              onChange={(e) => setScope(e.target.value as StoreSearchScope)}
              title="搜索范围"
            >
              {SCOPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              className="dl-store-search-input"
              placeholder="关键词搜索 分类（可输入中文）、作品名、社团名等"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <button type="submit" className="dl-store-search-btn" title="搜索">
              <Search size={15} />
            </button>
          </form>

          <button
            type="button"
            className={`dl-filter-toggle-btn ${filterPanelOpen || activeFilterCount > 0 ? 'active' : ''}`}
            onClick={() => setFilterPanelOpen((v) => !v)}
          >
            <SlidersHorizontal size={13} />
            <span>指定条件</span>
            {activeFilterCount > 0 && <span className="dl-filter-count">{activeFilterCount}</span>}
          </button>

          {/* Right-side Quick Switchers: Google Translate + Locale + R18 */}
          <div className="dl-search-right-controls">
            <button
              type="button"
              className={`dl-quick-pill ${autoTranslate ? 'active-blue' : ''}`}
              onClick={toggleAutoTranslate}
              title="开启后打开作品详情自动调用内置谷歌翻译"
            >
              <Languages size={13} />
              <span>谷歌翻译 {autoTranslate ? '开' : '关'}</span>
            </button>

            <div className="dl-locale-pill" title="切换显示语言与地区">
              <Globe size={13} />
              <select
                className="dl-locale-select"
                value={locale}
                onChange={(e) => onChangeLocale?.(e.target.value as AppLocale)}
              >
                {(Object.keys(LOCALE_LABELS) as AppLocale[]).map((loc) => (
                  <option key={loc} value={loc}>
                    {LOCALE_LABELS[loc]}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className={`dl-quick-pill ${r18Enabled ? 'active-r18' : 'active-safe'}`}
              onClick={() => onToggleR18?.(!r18Enabled)}
              title={r18Enabled ? '当前为 R18 分区，点击切换为全年龄' : '当前为全年龄分区，点击开启 R18'}
            >
              <span>{r18Enabled ? 'R18 已开启' : '全年龄'}</span>
            </button>
          </div>
        </div>

        {/* Expandable "指定条件" Filter Panel */}
        {filterPanelOpen && (
          <div className="dl-filter-panel">
            <div className="dl-filter-group">
              <label>排序方式</label>
              <select
                className="dl-filter-select"
                value={order}
                onChange={(e) => setOrder(e.target.value as StoreSortOrder)}
              >
                {ORDER_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="dl-filter-group">
              <label>AI 作品</label>
              <select
                className="dl-filter-select"
                value={aiFilter}
                onChange={(e) => setAiFilter(e.target.value as StoreAiFilter)}
              >
                <option value="all">全部作品</option>
                <option value="exclude_ai">排除 AI 生成</option>
                <option value="only_ai">仅看 AI 生成</option>
              </select>
            </div>

            <div className="dl-filter-group">
              <label>价格区间 (日元)</label>
              <div className="dl-price-range">
                <input
                  type="number"
                  min={0}
                  placeholder="最低"
                  value={priceMin}
                  onChange={(e) => setPriceMin(e.target.value)}
                />
                <span>~</span>
                <input
                  type="number"
                  min={0}
                  placeholder="最高"
                  value={priceMax}
                  onChange={(e) => setPriceMax(e.target.value)}
                />
              </div>
            </div>

            <div className="dl-filter-checks">
              <label className="dl-check-label">
                <input
                  type="checkbox"
                  checked={isSale}
                  onChange={(e) => setIsSale(e.target.checked)}
                />
                <span>仅看特惠打折</span>
              </label>
              <label className="dl-check-label">
                <input
                  type="checkbox"
                  checked={cnOnly}
                  onChange={(e) => setCnOnly(e.target.checked)}
                />
                <span>仅看中文作品</span>
              </label>
            </div>

            <div className="dl-filter-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetFilters}>
                重置
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleSearchSubmit()}
              >
                应用筛选
              </button>
            </div>
          </div>
        )}

        {/* Dual Tab Row 1: Primary Floor Tabs (同人 / PC软件 / 手机游戏 / 语音·音声 / 制作软件·素材 / AI生成 / 网络游戏) */}
        <nav className="dl-floor-bar">
          {FLOOR_TABS.map((f) => (
            <button
              key={f.key}
              className={`dl-floor-tab ${activeFloor === f.key ? 'active' : ''}`}
              onClick={() => onNavigate({ kind: 'top', floor: f.key })}
            >
              {f.label}
            </button>
          ))}
        </nav>

        {/* Dual Tab Row 2: Per-Floor Dynamic Sub-category Tabs */}
        <nav className="dl-store-catbar">
          {currentSubTabs.map((tab) => (
            <button
              key={`${activeFloor}-${tab.key}`}
              className={`dl-store-cat-btn ${activeSubKey === tab.key ? 'active' : ''}`}
              onClick={() => {
                if (tab.key === 'top') {
                  onNavigate({ kind: 'top', floor: activeFloor });
                } else {
                  onNavigate({
                    kind: 'category',
                    floor: activeFloor,
                    mode: tab.key,
                    label: tab.label
                  });
                }
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* Main 2-column body (clean left sidebar without hardcoded tags + right content) */}
      <div className="dl-store-layout">
        <aside className="dl-store-sidebar">
          <div className="dl-side-box">
            <div className="dl-side-title">分类浏览</div>
            <div className="dl-side-links">
              {currentSubTabs.filter((t) => t.key !== 'top').map((tab) => (
                <button
                  key={tab.key}
                  className={`dl-side-link ${activeSubKey === tab.key ? 'active' : ''}`}
                  onClick={() =>
                    onNavigate({
                      kind: 'category',
                      floor: activeFloor,
                      mode: tab.key as Exclude<StoreFeedMode, 'search'>,
                      label: tab.label
                    })
                  }
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {tab.icon}
                    {tab.label}
                  </span>
                  <ChevronRight size={12} />
                </button>
              ))}
              <button
                className={`dl-side-link ${activeSubKey === 'sale' ? 'active' : ''}`}
                onClick={() =>
                  onNavigate({
                    kind: 'category',
                    floor: activeFloor,
                    mode: 'sale',
                    label: '特惠折扣'
                  })
                }
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Tag size={13} />
                  特惠折扣
                </span>
                <ChevronRight size={12} />
              </button>
            </div>
          </div>
        </aside>

        <div className="dl-store-main">
          {loading ? (
            <div className="dl-store-loading">
              <Loader2 size={22} className="spin" />
              <span>正在从 DLsite 获取最新商店数据...</span>
            </div>
          ) : error ? (
            <div className="dl-store-empty">
              <p>{error}</p>
              <button className="btn btn-primary" onClick={() => onNavigate({ ...route })}>
                重试
              </button>
            </div>
          ) : route.kind === 'work' ? (
            /* Native Work Detail Page */
            <div className="dl-detail">
              <div className="dl-detail-breadcrumb">
                <button
                  className="dl-crumb-btn"
                  onClick={() => onNavigate({ kind: 'top', floor: activeFloor })}
                >
                  TOP
                </button>
                <ChevronRight size={12} />
                <span>{TYPE_BADGE[route.work.workType]}</span>
                <ChevronRight size={12} />
                <span>{route.work.workId}</span>
              </div>

              <div className="dl-detail-header">
                <div className="dl-detail-media">
                  <div className="dl-detail-main-img-wrap">
                    <img
                      className="dl-detail-main-img"
                      src={activeImage || route.work.coverUrl}
                      alt={route.work.title}
                    />
                  </div>
                  {route.work.sampleImages && route.work.sampleImages.length > 0 && (
                    <div className="dl-detail-thumbs">
                      {[route.work.coverUrl, ...route.work.sampleImages]
                        .filter(Boolean)
                        .slice(0, 8)
                        .map((imgUrl, idx) => (
                          <button
                            key={`${imgUrl}-${idx}`}
                            className={`dl-thumb-btn ${(activeImage || route.work.coverUrl) === imgUrl ? 'active' : ''}`}
                            onClick={() => setActiveImage(imgUrl)}
                          >
                            <img src={imgUrl} alt={`预览 ${idx + 1}`} />
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <div className="dl-detail-info">
                  <div className="dl-detail-badges">
                    <span className="dl-detail-id">{route.work.workId}</span>
                    <span className="dl-detail-type">{TYPE_BADGE[route.work.workType]}</span>
                    {route.work.discountRate > 0 && (
                      <span className="dl-detail-off">{route.work.discountRate}% OFF</span>
                    )}
                  </div>

                  <h1 className="dl-detail-title">
                    {showTranslated && translatedDetail?.title
                      ? translatedDetail.title
                      : workDetail?.title || route.work.title}
                  </h1>
                  {showTranslated &&
                    translatedDetail?.title &&
                    translatedDetail.title !== (workDetail?.title || route.work.title) && (
                      <div className="dl-detail-orig-title">
                        原文：{workDetail?.title || route.work.title}
                      </div>
                    )}

                  {(workDetail?.circleName || route.work.circleName) && (
                    <button
                      className="dl-detail-circle"
                      onClick={() =>
                        openCirclePage(
                          workDetail?.makerId || route.work.makerId,
                          workDetail?.circleName || route.work.circleName
                        )
                      }
                      title="进入该社团主页"
                    >
                      社团：{workDetail?.circleName || route.work.circleName} →
                    </button>
                  )}

                  <div className="dl-detail-price-box">
                    <div className="dl-detail-price-main">
                      {formatPrice(route.work, locale).current}
                    </div>
                    {formatPrice(route.work, locale).original && (
                      <div className="dl-detail-price-old">
                        原价 {formatPrice(route.work, locale).original}
                      </div>
                    )}
                  </div>

                  <div className="dl-detail-actions">
                    {route.work.isOwned || ownedWorkIds.has(route.work.workId) ? (
                      <button
                        className="btn btn-green"
                        onClick={() => onOpenInLibrary(route.work.workId)}
                      >
                        <Library size={15} /> 在库中查看 / 安装
                      </button>
                    ) : (
                      <>
                        <button
                          className="btn dl-detail-cart-btn"
                          disabled={busyActionKey === `cart:${route.work.workId.toUpperCase()}`}
                          onClick={(e) => void handleToggleCart(e, route.work.workId)}
                          title={
                            cartedIds.has(route.work.workId.toUpperCase())
                              ? '点击移出购物车'
                              : '加入购物车'
                          }
                        >
                          <ShoppingCart size={15} />
                          {cartedIds.has(route.work.workId.toUpperCase())
                            ? '已加入购物车（点击移出）'
                            : '加入购物车'}
                        </button>
                        <button
                          className="btn btn-secondary"
                          disabled={busyActionKey === `wish:${route.work.workId.toUpperCase()}`}
                          onClick={(e) => void handleToggleWishlist(e, route.work.workId)}
                          title={
                            wishedIds.has(route.work.workId.toUpperCase())
                              ? '点击取消收藏'
                              : '加入收藏夹'
                          }
                        >
                          <Star
                            size={14}
                            fill={
                              wishedIds.has(route.work.workId.toUpperCase()) ? '#fbc600' : 'none'
                            }
                          />
                          {wishedIds.has(route.work.workId.toUpperCase()) ? '已收藏' : '收藏'}
                        </button>
                        <button
                          className="btn btn-primary"
                          disabled={addingId === route.work.workId}
                          onClick={() => void handleAdd(route.work.workId)}
                        >
                          {addingId === route.work.workId ? (
                            <Loader2 size={15} className="spin" />
                          ) : (
                            <Plus size={15} />
                          )}
                          加入我的库
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className={`btn ${showTranslated ? 'btn-primary' : 'btn-secondary'}`}
                      disabled={translating || detailLoading}
                      onClick={() => {
                        if (showTranslated) {
                          setShowTranslated(false);
                        } else if (translatedDetail && translatedDetail.locale === locale) {
                          setShowTranslated(true);
                        } else {
                          void runGoogleTranslateDetail(workDetail, route.work);
                        }
                      }}
                    >
                      {translating ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <Languages size={14} />
                      )}
                      {translating
                        ? '谷歌翻译中...'
                        : showTranslated
                          ? '显示原文'
                          : '谷歌翻译简介'}
                    </button>

                    <button
                      className="btn btn-secondary"
                      onClick={() => window.dlsiteApi.openExternal(route.work.productUrl)}
                    >
                      <ExternalLink size={14} /> 在浏览器中打开
                    </button>
                  </div>

                  {route.work.tags.length > 0 && (
                    <div className="dl-detail-tags">
                      {route.work.tags.map((tag) => (
                        <button
                          key={tag}
                          className="dl-side-tag"
                          onClick={() =>
                            onNavigate({ kind: 'search', floor: activeFloor, query: tag })
                          }
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* DLsite-style 2-Column Rich Detail Body */}
              <div className="dl-detail-body-grid">
                {/* Left Column: Rich Work Introduction (headings, promo images, multi-line text) */}
                <div className="dl-detail-content-col">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">作品简介</h2>
                    <button
                      type="button"
                      className={`dl-inline-translate-btn ${showTranslated ? 'active' : ''}`}
                      disabled={translating || detailLoading}
                      onClick={() => {
                        if (showTranslated) {
                          setShowTranslated(false);
                        } else if (translatedDetail && translatedDetail.locale === locale) {
                          setShowTranslated(true);
                        } else {
                          void runGoogleTranslateDetail(workDetail, route.work);
                        }
                      }}
                    >
                      {translating ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <Languages size={12} />
                      )}
                      <span>
                        {translating
                          ? '翻译中...'
                          : showTranslated
                            ? '已由谷歌翻译 · 切换原文'
                            : '使用谷歌翻译'}
                      </span>
                    </button>
                  </div>

                  {detailLoading ? (
                    <div className="dl-detail-loading-box">
                      <Loader2 size={20} className="spin" />
                      <span>正在加载完整作品简介与信息...</span>
                    </div>
                  ) : (
                    (() => {
                      const rawSections =
                        workDetail && workDetail.sections.length > 0
                          ? workDetail.sections
                          : route.work.summary
                            ? [{ images: [], text: route.work.summary }]
                            : [];
                      if (rawSections.length === 0) {
                        return <div className="dl-detail-empty-desc">暂无作品详细介绍</div>;
                      }
                      return (
                        <div className="dl-detail-sections">
                          {rawSections.map((sec, sIdx) => {
                            const tSec =
                              showTranslated && translatedDetail?.sections[sIdx]
                                ? translatedDetail.sections[sIdx]
                                : null;
                            const displayHeading = tSec?.heading ?? sec.heading;
                            const displayText = tSec?.text ?? sec.text;
                            return (
                              <section key={sIdx} className="dl-rich-section">
                                {displayHeading && (
                                  <h3 className="dl-rich-heading">{displayHeading}</h3>
                                )}
                                {sec.images.length > 0 && (
                                  <div className="dl-rich-images">
                                    {sec.images.map((imgUrl, iIdx) => (
                                      <img
                                        key={`${imgUrl}-${iIdx}`}
                                        className="dl-rich-img"
                                        src={imgUrl}
                                        alt={`${route.work.title} 介绍图 ${iIdx + 1}`}
                                        loading="lazy"
                                        onClick={() => setLightboxImg(imgUrl)}
                                      />
                                    ))}
                                  </div>
                                )}
                                {displayText && (
                                  <div className="dl-rich-text">{displayText}</div>
                                )}
                              </section>
                            );
                          })}
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* Right Column: DLsite Spec Table + Rating Breakdown + Trial Download */}
                <aside className="dl-detail-spec-col">
                  {/* Spec Table */}
                  <div className="dl-spec-card">
                    <div className="dl-spec-card-title">作品信息</div>
                    <dl className="dl-spec-table">
                      {(showTranslated && translatedDetail?.specs.length
                        ? translatedDetail.specs
                        : workDetail?.specs || []
                      ).length > 0 ? (
                        (workDetail?.specs || []).map((origRow, rIdx) => {
                          const displayVal =
                            showTranslated && translatedDetail?.specs[rIdx]
                              ? translatedDetail.specs[rIdx].value
                              : origRow.value;
                          return (
                            <div key={origRow.label} className="dl-spec-row">
                              <dt className="dl-spec-key">{origRow.label}</dt>
                              <dd className="dl-spec-val">
                                {origRow.linkType === 'circle' ? (
                                  <button
                                    type="button"
                                    className="dl-spec-link"
                                    onClick={() =>
                                      openCirclePage(
                                        workDetail?.makerId || route.work.makerId,
                                        workDetail?.circleName || origRow.value
                                      )
                                    }
                                    title="进入社团主页"
                                  >
                                    {displayVal}
                                  </button>
                                ) : origRow.linkType === 'search' &&
                                  origRow.items &&
                                  origRow.items.length > 0 ? (
                                  <div className="dl-spec-chips">
                                    {origRow.items.map((itemName) => (
                                      <button
                                        key={itemName}
                                        type="button"
                                        className="dl-spec-chip"
                                        onClick={() =>
                                          onNavigate({
                                            kind: 'search',
                                            floor: activeFloor,
                                            query: itemName
                                          })
                                        }
                                        title={`搜索「${itemName}」的所有作品`}
                                      >
                                        {itemName}
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  displayVal
                                )}
                              </dd>
                            </div>
                          );
                        })
                      ) : (
                        <>
                          <div className="dl-spec-row">
                            <dt className="dl-spec-key">作品编号</dt>
                            <dd className="dl-spec-val">{route.work.workId}</dd>
                          </div>
                          {route.work.circleName && (
                            <div className="dl-spec-row">
                              <dt className="dl-spec-key">社团名</dt>
                              <dd className="dl-spec-val">{route.work.circleName}</dd>
                            </div>
                          )}
                          {workDetail?.releaseDate && (
                            <div className="dl-spec-row">
                              <dt className="dl-spec-key">发售日</dt>
                              <dd className="dl-spec-val">{workDetail.releaseDate}</dd>
                            </div>
                          )}
                          {workDetail?.fileSize && (
                            <div className="dl-spec-row">
                              <dt className="dl-spec-key">文件容量</dt>
                              <dd className="dl-spec-val">{workDetail.fileSize}</dd>
                            </div>
                          )}
                        </>
                      )}
                    </dl>
                  </div>

                  {/* Sales & 5-Star Rating Breakdown */}
                  {((workDetail?.dlCount ?? route.work.dlCount ?? 0) > 0 ||
                    (workDetail?.rateCount ?? route.work.rateCount ?? 0) > 0) && (
                    <div className="dl-spec-card">
                      <div className="dl-spec-card-title">销量与评价</div>
                      <div className="dl-stats-summary">
                        <div className="dl-stats-score">
                          {(workDetail?.rateAverage ?? route.work.rateAverage ?? 0).toFixed(2)}
                        </div>
                        <div className="dl-stats-meta">
                          {renderStars(workDetail?.rateAverage ?? route.work.rateAverage ?? 0)}
                          <div className="dl-stats-sub">
                            {(workDetail?.rateCount ?? route.work.rateCount ?? 0).toLocaleString()} 人评分
                            {(workDetail?.reviewCount ?? route.work.reviewCount ?? 0) > 0
                              ? ` · ${workDetail?.reviewCount ?? route.work.reviewCount} 条评论`
                              : ''}
                          </div>
                          {(workDetail?.dlCount ?? route.work.dlCount ?? 0) > 0 && (
                            <div className="dl-stats-sub">
                              总售出：{(workDetail?.dlCount ?? route.work.dlCount ?? 0).toLocaleString()} 份
                            </div>
                          )}
                        </div>
                      </div>
                      {workDetail?.ratingBreakdown && (
                        <div className="dl-rating-bars">
                          {['5', '4', '3', '2', '1'].map((star) => {
                            const count = Number(workDetail.ratingBreakdown?.[star] || 0);
                            const total = Object.values(workDetail.ratingBreakdown || {}).reduce(
                              (a, b) => a + Number(b || 0),
                              0
                            );
                            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                            return (
                              <div key={star} className="dl-rating-bar-row">
                                <span className="dl-rating-bar-label">★{star}</span>
                                <div className="dl-rating-bar-track">
                                  <div
                                    className="dl-rating-bar-fill"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="dl-rating-bar-count">{count}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Trial Download Card */}
                  {workDetail?.trialUrl && (
                    <div className="dl-spec-card">
                      <div className="dl-spec-card-title">免费体验版</div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={() => window.dlsiteApi.openExternal(workDetail.trialUrl!)}
                      >
                        <Download size={14} />
                        下载体验版{workDetail.trialSize ? ` (${workDetail.trialSize})` : ''}
                      </button>
                    </div>
                  )}
                </aside>
              </div>

              {/* Extra Native Sections below Intro: Updates, User Reviews, Circle Other Works, Also Bought, Recently Viewed */}
              {workDetail?.updates && workDetail.updates.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      <Clock size={15} /> 更新信息
                    </h2>
                  </div>
                  <div className="dl-update-list">
                    {workDetail.updates.map((upd, uIdx) => (
                      <div key={uIdx} className="dl-update-row">
                        <span className="dl-update-date">{upd.date}</span>
                        <span className="dl-update-note">
                          {upd.note || '文件更新'}
                          {upd.fileName ? ` · ${upd.fileName}` : ''}
                        </span>
                        {upd.fileSize && <span className="dl-update-size">{upd.fileSize}</span>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* User Reviews (用户赏析) */}
              {workDetail?.reviews && workDetail.reviews.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      <MessageSquareText size={15} /> 用户赏析 ({workDetail.reviews.length})
                    </h2>
                  </div>
                  <div className="dl-review-list">
                    {workDetail.reviews.map((rv, rIdx) => {
                      const tRev =
                        showTranslated && translatedDetail?.reviews?.[rIdx]
                          ? translatedDetail.reviews[rIdx]
                          : null;
                      const rvTitle = tRev?.title ?? rv.title;
                      const rvText = tRev?.text ?? rv.text;
                      const isSpoilerHidden = rv.spoiler && !revealedSpoilers.has(rv.id);
                      return (
                        <article key={rv.id} className="dl-review-card">
                          <div className="dl-review-top">
                            <div className="dl-review-author-row">
                              <span className="dl-review-author">{rv.author}</span>
                              {rv.isPurchased && (
                                <span className="dl-review-verified">已购买</span>
                              )}
                              {rv.rating > 0 && renderStars(rv.rating)}
                            </div>
                            <span className="dl-review-date">{rv.date}</span>
                          </div>
                          {rvTitle && <div className="dl-review-title">{rvTitle}</div>}
                          {isSpoilerHidden ? (
                            <button
                              type="button"
                              className="dl-spoiler-btn"
                              onClick={() =>
                                setRevealedSpoilers((prev) => new Set(prev).add(rv.id))
                              }
                            >
                              该赏析包含剧透内容，点击展开查看
                            </button>
                          ) : (
                            <div className="dl-review-text">{rvText}</div>
                          )}
                          <div className="dl-review-footer">
                            <span className="dl-review-good">
                              <ThumbsUp size={12} /> 有帮助 ({rv.goodCount})
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Other Works by Same Circle (社团的其他作品) */}
              {workDetail?.circleWorks && workDetail.circleWorks.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      社团「{workDetail.circleName || route.work.circleName}」的其他作品
                    </h2>
                    <button
                      type="button"
                      className="dl-more-link"
                      onClick={() =>
                        openCirclePage(
                          workDetail.makerId || route.work.makerId,
                          workDetail.circleName || route.work.circleName
                        )
                      }
                    >
                      查看社团主页 <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="dl-grid dl-grid-compact">
                    {workDetail.circleWorks.slice(0, 8).map((cw) => renderCard(cw))}
                  </div>
                </section>
              )}

              {/* Also Bought (购买了该作品的用户也购买了这些作品) */}
              {workDetail?.alsoBoughtWorks && workDetail.alsoBoughtWorks.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">购买了该作品的用户也购买了这些作品</h2>
                  </div>
                  <div className="dl-grid dl-grid-compact">
                    {workDetail.alsoBoughtWorks.slice(0, 8).map((ab) => renderCard(ab))}
                  </div>
                </section>
              )}

              {/* Recently Viewed (最近看过的作品) */}
              {recentWorks.filter((rw) => rw.workId !== route.work.workId).length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      <History size={15} /> 最近看过的作品
                    </h2>
                  </div>
                  <div className="dl-grid dl-grid-compact">
                    {recentWorks
                      .filter((rw) => rw.workId !== route.work.workId)
                      .slice(0, 8)
                      .map((rw) => renderCard(rw))}
                  </div>
                </section>
              )}

              {/* Lightbox for clicking promotional images */}
              {lightboxImg && (
                <div className="dl-lightbox" onClick={() => setLightboxImg('')}>
                  <button
                    type="button"
                    className="dl-lightbox-close"
                    onClick={() => setLightboxImg('')}
                  >
                    <X size={20} />
                  </button>
                  <img
                    src={lightboxImg}
                    alt="大图预览"
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              )}
            </div>
          ) : route.kind === 'circle' ? (
            /* Native Circle Profile Page (社团主页) */
            <div className="dl-circle-page">
              <div className="dl-detail-breadcrumb">
                <button
                  className="dl-crumb-btn"
                  onClick={() => onNavigate({ kind: 'top', floor: activeFloor })}
                >
                  TOP
                </button>
                <ChevronRight size={12} />
                <span>社团主页</span>
                <ChevronRight size={12} />
                <span>{circleProfile?.circleName || route.circleName}</span>
              </div>

              <div className="dl-circle-header-card">
                <div className="dl-circle-header-main">
                  <h1 className="dl-circle-title">
                    「{circleProfile?.circleName || route.circleName}」的档案
                  </h1>
                  <div className="dl-circle-meta-row">
                    <span className="dl-detail-id">{route.makerId}</span>
                    <span>共 {circleProfile?.totalWorks ?? 0} 件在售作品</span>
                  </div>
                </div>
                <div className="dl-circle-header-actions">
                  <button
                    type="button"
                    className={`btn ${followedCircles.has(route.makerId) ? 'btn-green' : 'btn-primary'}`}
                    disabled={followingCircle}
                    onClick={() => void handleFollowCircle(route.makerId)}
                  >
                    {followingCircle ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <UserCheck size={14} />
                    )}
                    {followedCircles.has(route.makerId) ? '已关注社团' : '关注社团'}
                  </button>
                  {circleProfile?.cienUrl && onOpenCienUrl && (
                    <button
                      type="button"
                      className="btn"
                      style={{
                        background: '#e84c7c',
                        color: '#fff',
                        border: 'none'
                      }}
                      onClick={() => onOpenCienUrl(circleProfile.cienUrl!)}
                    >
                      <Heart size={14} /> 支援社团
                    </button>
                  )}
                </div>
              </div>

              {/* Circle Works Toolbar (Language Filters + Sort) */}
              <div className="dl-circle-toolbar">
                <div className="dl-circle-lang-pills">
                  {[
                    { value: 'all', label: '全部语言' },
                    { value: 'JPN', label: '日语' },
                    { value: 'CHI_HANS', label: '简体中文' },
                    { value: 'CHI_HANT', label: '繁体中文' },
                    { value: 'ENG', label: '英语' }
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`dl-circle-lang-btn ${circleLang === opt.value ? 'active' : ''}`}
                      onClick={() => setCircleLang(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="dl-circle-sort">
                  <span>排序：</span>
                  <select
                    className="dl-filter-select"
                    value={circleOrder}
                    onChange={(e) => setCircleOrder(e.target.value as StoreSortOrder)}
                  >
                    {ORDER_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {circleProfile && circleProfile.works.length > 0 ? (
                <>
                  <div className="dl-grid">
                    {circleProfile.works.map((w) => renderCard(w))}
                  </div>
                  {circleHasMore && (
                    <div className="dl-load-more-wrap">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={circleLoadingMore}
                        onClick={() => void handleLoadMoreCircle()}
                      >
                        {circleLoadingMore ? (
                          <>
                            <Loader2 size={14} className="spin" /> 正在加载更多...
                          </>
                        ) : (
                          '加载更多作品'
                        )}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="dl-store-empty">该筛选条件下暂无社团作品</div>
              )}
            </div>
          ) : route.kind === 'top' ? (
            /* Native DLsite TOP Homepage */
            <div className="dl-home-sections">
              {homeData && homeData.ranking.length > 0 && (
                <>
                  {/* Spotlight Hero (Top 3) */}
                  <div className="dl-spotlight">
                    <div
                      className="dl-spotlight-hero"
                      onClick={() =>
                        onNavigate({ kind: 'work', floor: activeFloor, work: homeData.ranking[0] })
                      }
                    >
                      <img src={homeData.ranking[0].coverUrl} alt={homeData.ranking[0].title} />
                      <div className="dl-spotlight-overlay">
                        <span className="dl-spotlight-pill">今日热销 TOP 1</span>
                        <h2>{homeData.ranking[0].title}</h2>
                        <div className="dl-spotlight-meta">
                          <span>{homeData.ranking[0].circleName}</span>
                          <span>{formatPrice(homeData.ranking[0], locale).current}</span>
                        </div>
                      </div>
                    </div>

                    <div className="dl-spotlight-side">
                      {homeData.ranking.slice(1, 3).map((item, idx) => (
                        <div
                          key={item.workId}
                          className="dl-spotlight-mini"
                          onClick={() =>
                            onNavigate({ kind: 'work', floor: activeFloor, work: item })
                          }
                        >
                          <img src={item.coverUrl} alt={item.title} />
                          <div className="dl-spotlight-mini-info">
                            <span className="dl-rank-inline">#{idx + 2}</span>
                            <div className="dl-spotlight-mini-title">{item.title}</div>
                            <div className="dl-spotlight-mini-price">
                              {formatPrice(item, locale).current}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Section 1: Today's Ranking */}
                  <section className="dl-section">
                    <div className="dl-section-head">
                      <h3>
                        <Flame size={16} color="#ff8f40" /> 今日热销榜
                      </h3>
                      <button
                        className="dl-section-more"
                        onClick={() =>
                          onNavigate({
                            kind: 'category',
                            floor: activeFloor,
                            mode: 'ranking',
                            label: '排行榜'
                          })
                        }
                      >
                        查看全部 <ChevronRight size={13} />
                      </button>
                    </div>
                    <div className="dl-grid">
                      {homeData.ranking.slice(0, 12).map((item, i) => renderCard(item, i))}
                    </div>
                  </section>
                </>
              )}

              {/* Section 2: New Releases */}
              {homeData && homeData.newest.length > 0 && (
                <section className="dl-section">
                  <div className="dl-section-head">
                    <h3>
                      <Sparkles size={16} color="#66c0f4" /> 最新发售
                    </h3>
                    <button
                      className="dl-section-more"
                      onClick={() =>
                        onNavigate({
                          kind: 'category',
                          floor: activeFloor,
                          mode: 'calendar',
                          label: '发售日历'
                        })
                      }
                    >
                      查看全部 <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="dl-grid">
                    {homeData.newest.slice(0, 12).map((item) => renderCard(item))}
                  </div>
                </section>
              )}

              {/* Section 3: Discount / Sale */}
              {homeData && homeData.sale.length > 0 && (
                <section className="dl-section">
                  <div className="dl-section-head">
                    <h3>
                      <Tag size={16} color="#a4d007" /> 特惠折扣
                    </h3>
                    <button
                      className="dl-section-more"
                      onClick={() =>
                        onNavigate({
                          kind: 'category',
                          floor: activeFloor,
                          mode: 'sale',
                          label: '特惠折扣'
                        })
                      }
                    >
                      查看全部 <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="dl-grid">
                    {homeData.sale.slice(0, 12).map((item) => renderCard(item))}
                  </div>
                </section>
              )}

              {homeData &&
                homeData.ranking.length === 0 &&
                homeData.newest.length === 0 &&
                homeData.sale.length === 0 && (
                  <div className="dl-store-empty">
                    <p>当前分区暂无数据，请切换其他分区或检查代理连接。</p>
                  </div>
                )}
            </div>
          ) : (
            /* Category or Search Grid with inline Sort + Pagination */
            <div className="dl-home-sections">
              <div className="dl-section-head">
                <h3>
                  {route.kind === 'search'
                    ? route.query
                      ? `搜索结果：「${route.query}」`
                      : '筛选结果'
                    : route.label}
                  <span className="dl-section-count">（已加载 {listItems.length} 部）</span>
                </h3>

                <select
                  className="dl-filter-select"
                  value={route.filters?.order || order}
                  onChange={(e) => {
                    const nextOrder = e.target.value as StoreSortOrder;
                    setOrder(nextOrder);
                    if (route.kind === 'category') {
                      onNavigate({
                        ...route,
                        filters: { ...route.filters, order: nextOrder }
                      });
                    } else if (route.kind === 'search') {
                      onNavigate({
                        ...route,
                        filters: { ...route.filters, order: nextOrder }
                      });
                    }
                  }}
                >
                  {ORDER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              {listItems.length === 0 ? (
                <div className="dl-store-empty">
                  <p>没有找到匹配的作品</p>
                </div>
              ) : (
                <>
                  <div className="dl-grid">
                    {listItems.map((item, i) =>
                      renderCard(
                        item,
                        route.kind === 'category' && route.mode === 'ranking' ? i : undefined
                      )
                    )}
                  </div>

                  {hasMore && (
                    <div className="dl-load-more-wrap">
                      <button
                        className="btn btn-secondary dl-load-more-btn"
                        disabled={loadingMore}
                        onClick={() => void handleLoadMore()}
                      >
                        {loadingMore ? (
                          <>
                            <Loader2 size={14} className="spin" /> 正在加载第 {page + 1} 页...
                          </>
                        ) : (
                          `加载更多作品（第 ${page + 1} 页）`
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
