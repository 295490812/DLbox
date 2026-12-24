import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  ExternalLink,
  Flame,
  Gamepad2,
  Headphones,
  Image as ImageIcon,
  Languages,
  Library,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tag,
  BookOpen
} from 'lucide-react';
import type {
  StoreFeedMode,
  StoreHomeData,
  StoreSite,
  StoreWorkItem,
  WorkType
} from '../shared/types';

export type StoreRoute =
  | { kind: 'top' }
  | { kind: 'category'; mode: Exclude<StoreFeedMode, 'search'>; label: string }
  | { kind: 'search'; query: string }
  | { kind: 'work'; work: StoreWorkItem };

export function getStoreRouteUrl(site: StoreSite, route: StoreRoute): string {
  const base = `https://www.dlsite.com/${site}`;
  if (route.kind === 'top') return `${base}/`;
  if (route.kind === 'work') return route.work.productUrl || `${base}/work/=/product_id/${route.work.workId}.html`;
  if (route.kind === 'search') {
    return `${base}/fsr/=/keyword/${encodeURIComponent(route.query)}`;
  }
  switch (route.mode) {
    case 'ranking':
      return `${base}/ranking/day`;
    case 'new':
      return `${base}/new`;
    case 'sale':
      return `${base}/fsr/=/is_sale/1/order/trend`;
    case 'game':
      return `${base}/fsr/=/work_type_category[0]/game/order/trend`;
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
  route: StoreRoute;
  reloadToken: number;
  ownedWorkIds: Set<string>;
  onNavigate: (next: StoreRoute) => void;
  onOpenInLibrary: (workId: string) => void;
  onAddWorkToLibrary: (workId: string) => Promise<void>;
}

const CATEGORY_TABS: {
  key: 'top' | Exclude<StoreFeedMode, 'search'>;
  label: string;
  icon?: React.ReactNode;
}[] = [
  { key: 'top', label: 'TOP' },
  { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
  { key: 'voice', label: '语音·ASMR', icon: <Headphones size={13} /> },
  { key: 'comic', label: '漫画', icon: <BookOpen size={13} /> },
  { key: 'cg', label: 'CG·插画', icon: <ImageIcon size={13} /> },
  { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
  { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> },
  { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
  { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
];

const POPULAR_TAGS = [
  'RPG',
  'ADV',
  'SLG',
  'ACT',
  'ASMR',
  '中文',
  '像素',
  '纯爱',
  'Live2D',
  '全动态',
  '治愈',
  '奇幻'
];

const TYPE_BADGE: Record<WorkType, string> = {
  game: '游戏',
  voice: '语音',
  comic: '漫画',
  cg: 'CG',
  other: '作品'
};

function formatYen(price: number): string {
  if (!price || price <= 0) return '免费 / 见详情';
  return `¥${price.toLocaleString('ja-JP')}`;
}

export default function StoreView({
  site,
  route,
  reloadToken,
  ownedWorkIds,
  onNavigate,
  onOpenInLibrary,
  onAddWorkToLibrary
}: StoreViewProps) {
  const [searchInput, setSearchInput] = useState('');
  const [homeData, setHomeData] = useState<StoreHomeData | null>(null);
  const [listItems, setListItems] = useState<StoreWorkItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState('');
  const [activeImage, setActiveImage] = useState('');

  useEffect(() => {
    if (route.kind === 'search') {
      setSearchInput(route.query);
    }
    if (route.kind === 'work') {
      setActiveImage(route.work.coverUrl);
    }
  }, [route]);

  useEffect(() => {
    let cancelled = false;
    if (route.kind === 'work') {
      setLoading(false);
      setError('');
      return;
    }

    (async () => {
      setLoading(true);
      setError('');
      try {
        if (route.kind === 'top') {
          const data = await window.dlsiteApi.fetchStoreHome(site);
          if (!cancelled) setHomeData(data);
        } else if (route.kind === 'category') {
          const items = await window.dlsiteApi.fetchStoreFeed(site, route.mode);
          if (!cancelled) setListItems(items);
        } else if (route.kind === 'search') {
          const items = await window.dlsiteApi.fetchStoreFeed(site, 'search', route.query);
          if (!cancelled) setListItems(items);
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

  const activeCategoryKey = useMemo(() => {
    if (route.kind === 'top') return 'top';
    if (route.kind === 'category') return route.mode;
    return '';
  }, [route]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      onNavigate({ kind: 'top' });
      return;
    }
    onNavigate({ kind: 'search', query: q });
  };

  const handleAdd = async (workId: string) => {
    setAddingId(workId);
    try {
      await onAddWorkToLibrary(workId);
    } finally {
      setAddingId('');
    }
  };

  const renderCard = (item: StoreWorkItem, rankIndex?: number) => {
    const owned = item.isOwned || ownedWorkIds.has(item.workId);
    return (
      <div
        key={item.workId}
        className="dl-card"
        onClick={() => onNavigate({ kind: 'work', work: item })}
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
          {item.discountRate > 0 && (
            <span className="dl-discount-badge">{item.discountRate}% OFF</span>
          )}
          {owned && <span className="dl-owned-badge">已入库</span>}
          <span className="dl-type-badge">{TYPE_BADGE[item.workType]}</span>
        </div>
        <div className="dl-card-body">
          <div className="dl-card-title" title={item.title}>
            {item.title}
          </div>
          <div className="dl-card-circle" title={item.circleName}>
            {item.circleName || item.workId}
          </div>
          <div className="dl-card-price-row">
            <span className="dl-card-price">{formatYen(item.price)}</span>
            {item.discountRate > 0 && item.officialPrice > item.price && (
              <span className="dl-card-old-price">{formatYen(item.officialPrice)}</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="dl-store-shell">
      {/* DLsite-style top search + category navigation strip */}
      <div className="dl-store-topbar">
        <div className="dl-store-brand-row">
          <span className="dl-store-floor-pill">
            {site === 'maniax' ? '同人 · R18' : '同人 · 全年龄'}
          </span>
          <form className="dl-store-search-form" onSubmit={handleSearchSubmit}>
            <Search size={14} className="dl-store-search-icon" />
            <input
              className="dl-store-search-input"
              placeholder="搜索作品名、社团、RJ号、标签..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <button type="submit" className="dl-store-search-btn">
              搜索
            </button>
          </form>
        </div>

        <nav className="dl-store-catbar">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.key}
              className={`dl-store-cat-btn ${activeCategoryKey === tab.key ? 'active' : ''}`}
              onClick={() => {
                if (tab.key === 'top') {
                  onNavigate({ kind: 'top' });
                } else {
                  onNavigate({ kind: 'category', mode: tab.key, label: tab.label });
                }
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* Main 2-column body (left category/tags sidebar + right content) */}
      <div className="dl-store-layout">
        <aside className="dl-store-sidebar">
          <div className="dl-side-box">
            <div className="dl-side-title">分类浏览</div>
            <div className="dl-side-links">
              {CATEGORY_TABS.filter((t) => t.key !== 'top').map((tab) => (
                <button
                  key={tab.key}
                  className={`dl-side-link ${activeCategoryKey === tab.key ? 'active' : ''}`}
                  onClick={() =>
                    onNavigate({
                      kind: 'category',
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
            </div>
          </div>

          <div className="dl-side-box">
            <div className="dl-side-title">热门标签</div>
            <div className="dl-side-tags">
              {POPULAR_TAGS.map((tag) => (
                <button
                  key={tag}
                  className="dl-side-tag"
                  onClick={() => onNavigate({ kind: 'search', query: tag })}
                >
                  {tag}
                </button>
              ))}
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
              <button
                className="btn btn-primary"
                onClick={() => onNavigate({ ...route })}
              >
                重试
              </button>
            </div>
          ) : route.kind === 'work' ? (
            /* Native Work Detail Page */
            <div className="dl-detail">
              <div className="dl-detail-breadcrumb">
                <button className="dl-crumb-btn" onClick={() => onNavigate({ kind: 'top' })}>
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
                      onClick={() => onNavigate({ kind: 'search', query: route.work.circleName })}
                      title="搜索该社团的全部作品"
                    >
                      社团：{route.work.circleName}
                    </button>
                  )}

                  <div className="dl-detail-price-box">
                    <div className="dl-detail-price-main">{formatYen(route.work.price)}</div>
                    {route.work.discountRate > 0 && route.work.officialPrice > route.work.price && (
                      <div className="dl-detail-price-old">
                        原价 {formatYen(route.work.officialPrice)}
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
                    )}

                    <button
                      className="btn btn-secondary"
                      onClick={() => window.dlsiteApi.openExternal(route.work.productUrl)}
                    >
                      <ExternalLink size={14} /> 在浏览器中购买
                    </button>
                  </div>

                  {route.work.tags.length > 0 && (
                    <div className="dl-detail-tags">
                      {route.work.tags.map((tag) => (
                        <button
                          key={tag}
                          className="dl-side-tag"
                          onClick={() => onNavigate({ kind: 'search', query: tag })}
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
                      onClick={() => onNavigate({ kind: 'work', work: homeData.ranking[0] })}
                    >
                      <img
                        src={homeData.ranking[0].coverUrl}
                        alt={homeData.ranking[0].title}
                      />
                      <div className="dl-spotlight-overlay">
                        <span className="dl-spotlight-pill">今日热销 TOP 1</span>
                        <h2>{homeData.ranking[0].title}</h2>
                        <div className="dl-spotlight-meta">
                          <span>{homeData.ranking[0].circleName}</span>
                          <span>{formatYen(homeData.ranking[0].price)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="dl-spotlight-side">
                      {homeData.ranking.slice(1, 3).map((item, idx) => (
                        <div
                          key={item.workId}
                          className="dl-spotlight-mini"
                          onClick={() => onNavigate({ kind: 'work', work: item })}
                        >
                          <img src={item.coverUrl} alt={item.title} />
                          <div className="dl-spotlight-mini-info">
                            <span className="dl-rank-inline">#{idx + 2}</span>
                            <div className="dl-spotlight-mini-title">{item.title}</div>
                            <div className="dl-spotlight-mini-price">{formatYen(item.price)}</div>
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
                          onNavigate({ kind: 'category', mode: 'ranking', label: '排行榜' })
                        }
                      >
                        查看全部 <ChevronRight size={13} />
                      </button>
                    </div>
                    <div className="dl-grid">
                      {homeData.ranking.slice(0, 8).map((item, i) => renderCard(item, i))}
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
                        onNavigate({ kind: 'category', mode: 'new', label: '最新发售' })
                      }
                    >
                      查看全部 <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="dl-grid">
                    {homeData.newest.slice(0, 8).map((item) => renderCard(item))}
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
                        onNavigate({ kind: 'category', mode: 'sale', label: '特惠折扣' })
                      }
                    >
                      查看全部 <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="dl-grid">
                    {homeData.sale.slice(0, 8).map((item) => renderCard(item))}
                  </div>
                </section>
              )}

              {homeData &&
                homeData.ranking.length === 0 &&
                homeData.newest.length === 0 &&
                homeData.sale.length === 0 && (
                  <div className="dl-store-empty">
                    <p>暂未拉取到商店数据，请检查设置中的代理连接。</p>
                  </div>
                )}
            </div>
          ) : (
            /* Category or Search Grid */
            <div className="dl-home-sections">
              <div className="dl-section-head">
                <h3>
                  {route.kind === 'search'
                    ? `搜索结果：「${route.query}」`
                    : route.label}
                  <span className="dl-section-count">（{listItems.length} 部）</span>
                </h3>
              </div>
              {listItems.length === 0 ? (
                <div className="dl-store-empty">
                  <p>没有找到匹配的作品</p>
                </div>
              ) : (
                <div className="dl-grid">
                  {listItems.map((item, i) =>
                    renderCard(item, route.kind === 'category' && route.mode === 'ranking' ? i : undefined)
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
