import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronRight,
  ExternalLink,
  Film,
  Flame,
  Gamepad2,
  Headphones,
  Image as ImageIcon,
  Languages,
  Library,
  Loader2,
  Megaphone,
  MessageSquareText,
  Plus,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag
} from 'lucide-react';
import type {
  AppLocale,
  StoreAiFilter,
  StoreFeedMode,
  StoreFloor,
  StoreHomeData,
  StoreSearchFilters,
  StoreSearchScope,
  StoreSite,
  StoreSortOrder,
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
  route: StoreRoute;
  reloadToken: number;
  ownedWorkIds: Set<string>;
  onNavigate: (next: StoreRoute) => void;
  onOpenInLibrary: (workId: string) => void;
  onAddWorkToLibrary: (workId: string) => Promise<void>;
  onNotify?: (msg: string) => void;
}

const FLOOR_TABS: { key: StoreFloor; label: string }[] = [
  { key: 'doujin', label: '同人' },
  { key: 'pro', label: 'PC软件' },
  { key: 'appx', label: '手机游戏' },
  { key: 'voice', label: '语音·音声' },
  { key: 'tool', label: '制作软件·素材' },
  { key: 'ai', label: 'AI生成' },
  { key: 'netgame', label: '网络游戏' }
];

const SUB_TABS: {
  key: 'top' | Exclude<StoreFeedMode, 'search'>;
  label: string;
  icon?: React.ReactNode;
}[] = [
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
];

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

export default function StoreView({
  site,
  locale = 'zh-cn',
  route,
  reloadToken,
  ownedWorkIds,
  onNavigate,
  onOpenInLibrary,
  onAddWorkToLibrary,
  onNotify
}: StoreViewProps) {
  const activeFloor: StoreFloor = route.floor || 'doujin';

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
  }, [site, route, reloadToken]);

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
    if (loadingMore || route.kind === 'top' || route.kind === 'work') return;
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

  const handleAddToCart = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const key = `cart:${workId}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    try {
      const res = await window.dlsiteApi.addToCart(workId, site);
      if (res.ok) {
        setCartedIds((prev) => new Set(prev).add(workId));
      }
      onNotify?.(res.message);
    } finally {
      setBusyActionKey('');
    }
  };

  const handleAddToWishlist = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const key = `wish:${workId}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    try {
      const res = await window.dlsiteApi.addToWishlist(workId, site);
      if (res.ok) {
        setWishedIds((prev) => new Set(prev).add(workId));
      }
      onNotify?.(res.message);
    } finally {
      setBusyActionKey('');
    }
  };

  const renderCard = (item: StoreWorkItem, rankIndex?: number) => {
    const owned = item.isOwned || ownedWorkIds.has(item.workId);
    const inCart = cartedIds.has(item.workId);
    const inWish = wishedIds.has(item.workId);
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
          <div className="dl-card-circle" title={item.circleName}>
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
            disabled={busyActionKey === `cart:${item.workId}`}
            onClick={(e) => void handleAddToCart(e, item.workId)}
          >
            {busyActionKey === `cart:${item.workId}` ? (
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
            disabled={busyActionKey === `wish:${item.workId}`}
            onClick={(e) => void handleAddToWishlist(e, item.workId)}
            title={inWish ? '已收藏' : '加入收藏夹'}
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

        {/* Dual Tab Row 2: Sub-category Tabs (TOP / 游戏 / 视频 / 音声·ASMR / 漫画 / CG·插画 / 排行榜 / 发售预告作品 / 发售日历 / 中文作品) */}
        <nav className="dl-store-catbar">
          {SUB_TABS.map((tab) => (
            <button
              key={tab.key}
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
              {SUB_TABS.filter((t) => t.key !== 'top').map((tab) => (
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

                  <h1 className="dl-detail-title">{route.work.title}</h1>

                  {route.work.circleName && (
                    <button
                      className="dl-detail-circle"
                      onClick={() =>
                        onNavigate({
                          kind: 'search',
                          floor: activeFloor,
                          query: route.work.circleName
                        })
                      }
                      title="搜索该社团的全部作品"
                    >
                      社团：{route.work.circleName}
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
                          disabled={busyActionKey === `cart:${route.work.workId}`}
                          onClick={(e) => void handleAddToCart(e, route.work.workId)}
                        >
                          <ShoppingCart size={15} />
                          {cartedIds.has(route.work.workId) ? '已加入购物车' : '加入购物车'}
                        </button>
                        <button
                          className="btn btn-secondary"
                          disabled={busyActionKey === `wish:${route.work.workId}`}
                          onClick={(e) => void handleAddToWishlist(e, route.work.workId)}
                        >
                          <Star
                            size={14}
                            fill={wishedIds.has(route.work.workId) ? '#fbc600' : 'none'}
                          />
                          {wishedIds.has(route.work.workId) ? '已收藏' : '收藏'}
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

                  {route.work.summary && (
                    <div className="dl-detail-summary">
                      <div className="dl-detail-summary-title">作品简介</div>
                      <p>{route.work.summary}</p>
                    </div>
                  )}
                </div>
              </div>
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
