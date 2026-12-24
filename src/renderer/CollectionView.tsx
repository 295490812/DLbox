import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShoppingCart,
  Star,
  Tag,
  Ticket,
  Trash2
} from 'lucide-react';
import type { AppLocale, OwnedCoupon, StoreWorkItem } from '../shared/types';

interface CollectionViewProps {
  kind: 'wishlist' | 'cart';
  locale?: AppLocale;
  onOpenLibraryWork: (workId: string) => void;
  onOpenStoreWork?: (work: StoreWorkItem) => void;
  onNotify?: (msg: string) => void;
}

type WishlistSort = 'recent' | 'release_d' | 'price_a' | 'price_d' | 'discount_d' | 'rate_d';

function formatPrice(item: StoreWorkItem, locale?: AppLocale): { current: string; original: string } {
  if ((!item.price || item.price <= 0) && item.releaseNote) {
    return { current: item.releaseNote, original: '' };
  }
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

function doesCouponApplyToWork(coupon: OwnedCoupon, work: StoreWorkItem): boolean {
  if (coupon.strictNoMatch) return false;
  if (work.isOwned || !work.price || work.price <= 0) return false;
  if (coupon.workIds && coupon.workIds.length > 0) {
    if (!coupon.workIds.includes(work.workId.toUpperCase())) return false;
  }
  if (coupon.makerIds && coupon.makerIds.length > 0) {
    if (!work.makerId || !coupon.makerIds.includes(work.makerId.toUpperCase())) return false;
  }
  if (coupon.titleKeywords && coupon.titleKeywords.length > 0) {
    const hay = `${work.title} ${work.circleName}`.replace(/[\s\u3000]+/g, ' ').toLowerCase();
    const matchedTitle = coupon.titleKeywords.some((kw) =>
      hay.includes(kw.replace(/[\s\u3000]+/g, ' ').toLowerCase())
    );
    if (!matchedTitle) return false;
  }
  if (coupon.minPriceJpy && work.price < coupon.minPriceJpy) {
    return false;
  }
  if (coupon.maxPriceJpy && work.price > coupon.maxPriceJpy) {
    return false;
  }
  if (coupon.translatedOnly && !work.isTranslated) {
    return false;
  }
  if (coupon.excludeSale && work.discountRate > 0) {
    return false;
  }
  if (coupon.siteScopes && coupon.siteScopes.length > 0 && work.siteId) {
    if (!coupon.siteScopes.includes(work.siteId.toLowerCase())) return false;
  }
  if (coupon.workTypes && coupon.workTypes.length > 0) {
    if (!coupon.workTypes.includes(work.workType)) return false;
  }
  if (coupon.r18Only && work.siteId === 'home') return false;
  if (coupon.allAgesOnly && work.siteId === 'maniax') return false;
  return true;
}

export default function CollectionView({
  kind,
  locale = 'zh-cn',
  onOpenLibraryWork,
  onOpenStoreWork,
  onNotify
}: CollectionViewProps) {
  const [items, setItems] = useState<StoreWorkItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [coupons, setCoupons] = useState<OwnedCoupon[]>([]);
  const [loading, setLoading] = useState(false);
  const [removingId, setRemovingId] = useState('');
  const [cartAddingId, setCartAddingId] = useState('');
  const [cartedIds, setCartedIds] = useState<Set<string>>(() => new Set());

  // Wishlist filters
  const [keywordInput, setKeywordInput] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [selectedBulkbuy, setSelectedBulkbuy] = useState<string>('');
  const [selectedCouponId, setSelectedCouponId] = useState<string>('');
  const [saleOnly, setSaleOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<WishlistSort>('recent');
  const [pageSize, setPageSize] = useState<30 | 50 | 100>(30);
  const [page, setPage] = useState<number>(1);

  const load = async () => {
    setLoading(true);
    try {
      if (kind === 'wishlist') {
        const [data, flags] = await Promise.all([
          window.dlsiteApi.fetchWishlistData(0),
          window.dlsiteApi.getCartAndWishlistIds().catch(() => ({ cartIds: [], wishlistIds: [] }))
        ]);
        // Always hide already-purchased works
        setItems(data.items.filter((it) => !it.isOwned));
        setTotalCount(data.totalCount);
        setCoupons(data.coupons || []);
        setCartedIds(new Set(flags.cartIds.map((id) => id.toUpperCase())));
      } else {
        const data = await window.dlsiteApi.fetchCart();
        setItems(data);
        setTotalCount(data.length);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setKeywordInput('');
    setAppliedKeyword('');
    setSelectedBulkbuy('');
    setSelectedCouponId('');
    setSaleOnly(false);
    setPage(1);
    void load();
  }, [kind]);

  useEffect(() => {
    setPage(1);
  }, [appliedKeyword, saleOnly, selectedBulkbuy, selectedCouponId, sortOrder, pageSize]);

  // Compute active "自选组合特价对象" — ONLY include campaigns with >= 1 matching work in wishlist
  const bulkbuyOptions = useMemo(() => {
    if (kind !== 'wishlist') return [];
    const map = new Map<string, { key: string; title: string; count: number }>();
    for (const item of items) {
      if (!item.bulkbuyKey) continue;
      const existing = map.get(item.bulkbuyKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.bulkbuyKey, {
          key: item.bulkbuyKey,
          title: item.bulkbuyTitle || `自选组合特价 (${item.bulkbuyKey})`,
          count: 1
        });
      }
    }
    return [...map.values()].filter((opt) => opt.count > 0).sort((a, b) => b.count - a.count);
  }, [items, kind]);

  // Compute owned coupons with applicable work counts — hide 0-match coupons automatically
  const applicableCoupons = useMemo(() => {
    if (kind !== 'wishlist') return [];
    return coupons
      .map((c) => {
        const matchCount = items.reduce((acc, w) => acc + (doesCouponApplyToWork(c, w) ? 1 : 0), 0);
        return { coupon: c, matchCount };
      })
      .filter((entry) => entry.matchCount > 0);
  }, [coupons, items, kind]);

  // Apply all wishlist filters & sort
  const displayedItems = useMemo(() => {
    if (kind !== 'wishlist') return items;

    const kw = appliedKeyword.trim().toLowerCase();
    const activeCoupon = selectedCouponId
      ? coupons.find((c) => c.id === selectedCouponId) || null
      : null;

    let list = items.filter((item) => {
      if (item.isOwned) return false;
      if (saleOnly && !(item.discountRate > 0)) return false;
      if (selectedBulkbuy && item.bulkbuyKey !== selectedBulkbuy) return false;
      if (activeCoupon && !doesCouponApplyToWork(activeCoupon, item)) return false;
      if (kw) {
        const hay = `${item.title} ${item.circleName} ${item.workId} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    if (sortOrder !== 'recent') {
      list = [...list].sort((a, b) => {
        switch (sortOrder) {
          case 'price_a':
            return (a.price || 0) - (b.price || 0);
          case 'price_d':
            return (b.price || 0) - (a.price || 0);
          case 'discount_d':
            return (b.discountRate || 0) - (a.discountRate || 0);
          case 'rate_d':
            return (b.rateAverage || 0) - (a.rateAverage || 0);
          case 'release_d':
            return (b.remoteUpdatedAt || '').localeCompare(a.remoteUpdatedAt || '');
          default:
            return 0;
        }
      });
    }

    return list;
  }, [
    items,
    kind,
    appliedKeyword,
    saleOnly,
    selectedBulkbuy,
    selectedCouponId,
    coupons,
    sortOrder
  ]);

  const totalPages = Math.max(1, Math.ceil(displayedItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const pagedItems =
    kind === 'wishlist' ? displayedItems.slice(pageStart, pageStart + pageSize) : displayedItems;

  const handleRemove = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    if (removingId === workId) return;
    setRemovingId(workId);
    try {
      const res =
        kind === 'wishlist'
          ? await window.dlsiteApi.removeFromWishlist(workId, 'maniax')
          : await window.dlsiteApi.removeFromCart(workId, 'maniax');
      if (res.ok) {
        setItems((prev) => prev.filter((it) => it.workId !== workId));
      }
      onNotify?.(res.message);
    } finally {
      setRemovingId('');
    }
  };

  const handleToggleCart = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const upper = workId.toUpperCase();
    if (cartAddingId === upper) return;
    setCartAddingId(upper);
    const inCart = cartedIds.has(upper);
    try {
      const res = inCart
        ? await window.dlsiteApi.removeFromCart(upper, 'maniax')
        : await window.dlsiteApi.addToCart(upper, 'maniax');
      if (res.ok) {
        setCartedIds((prev) => {
          const next = new Set(prev);
          if (inCart) next.delete(upper);
          else next.add(upper);
          return next;
        });
      }
      onNotify?.(res.message);
    } finally {
      setCartAddingId('');
    }
  };

  const totalPrice = items.reduce((acc, it) => acc + (it.price || 0), 0);
  const externalUrl =
    kind === 'wishlist'
      ? 'https://www.dlsite.com/maniax/mypage/wishlist'
      : 'https://www.dlsite.com/maniax/cart';

  return (
    <div className="native-feed-page">
      <div className="native-subbar">
        <div className="native-subbar-left">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
            {kind === 'wishlist' ? (
              <Star size={16} color="#e5a93c" />
            ) : (
              <ShoppingCart size={16} color="#66c0f4" />
            )}
            <span>{kind === 'wishlist' ? '收藏夹' : '购物车'}</span>
            <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
              ({kind === 'wishlist' ? totalCount || items.length : items.length})
            </span>
          </div>
          {kind === 'cart' && items.length > 0 && (
            <span style={{ fontSize: 13, color: '#beee11', fontWeight: 700 }}>
              合计：¥{totalPrice.toLocaleString('ja-JP')}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> 刷新
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => window.dlsiteApi.openExternal(externalUrl)}
          >
            <ExternalLink size={13} /> {kind === 'wishlist' ? '打开官方收藏夹' : '前往 DLsite 结算'}
          </button>
        </div>
      </div>

      <div className="native-feed-content">
        {/* Clean DLsite-Style Wishlist Filter Panel */}
        {kind === 'wishlist' && (
          <div className="wl-filter-box">
            {/* Row 1: Keyword Filter ONLY (no category checkboxes) */}
            <form
              className="wl-filter-row"
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedKeyword(keywordInput);
              }}
            >
              <span className="wl-filter-label">筛选：</span>
              <div className="wl-keyword-wrap">
                <input
                  className="wl-keyword-input"
                  placeholder="关键词（作品名 / 社团名 / RJ号 / 标签）"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                />
                <button type="submit" className="wl-keyword-btn">
                  <Search size={13} /> 筛选
                </button>
                {appliedKeyword && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setKeywordInput('');
                      setAppliedKeyword('');
                    }}
                  >
                    清除
                  </button>
                )}
              </div>
            </form>

            {/* Row 2: 自选组合特价对象 (auto-hidden when 0 works match) */}
            {bulkbuyOptions.length > 0 && (
              <div className="wl-filter-row wl-filter-row-top">
                <span className="wl-filter-label">自选组合特价对象：</span>
                <div className="wl-radio-list">
                  <label className="wl-radio-item">
                    <input
                      type="radio"
                      name="wl-bulkbuy"
                      checked={selectedBulkbuy === ''}
                      onChange={() => setSelectedBulkbuy('')}
                    />
                    <span>不选择</span>
                  </label>
                  {bulkbuyOptions.map((opt) => (
                    <label key={opt.key} className="wl-radio-item">
                      <input
                        type="radio"
                        name="wl-bulkbuy"
                        checked={selectedBulkbuy === opt.key}
                        onChange={() => setSelectedBulkbuy(opt.key)}
                      />
                      <span>{opt.title}</span>
                      <span className="wl-match-count">({opt.count}件)</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Row 3: 拥有的优惠券 (filters to works eligible for selected coupon) */}
            <div className="wl-filter-row wl-filter-row-top">
              <span className="wl-filter-label">
                <Ticket size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                拥有的优惠券：
              </span>
              {applicableCoupons.length > 0 ? (
                <div className="wl-radio-list">
                  <label className="wl-radio-item">
                    <input
                      type="radio"
                      name="wl-coupon"
                      checked={selectedCouponId === ''}
                      onChange={() => setSelectedCouponId('')}
                    />
                    <span>不选择</span>
                  </label>
                  {applicableCoupons.map(({ coupon, matchCount }) => (
                    <label key={coupon.id} className="wl-radio-item">
                      <input
                        type="radio"
                        name="wl-coupon"
                        checked={selectedCouponId === coupon.id}
                        onChange={() => setSelectedCouponId(coupon.id)}
                      />
                      <span className="wl-coupon-badge">{coupon.discountText}</span>
                      <span>{coupon.title}</span>
                      {coupon.expiresAt && (
                        <span className="wl-coupon-exp">至 {coupon.expiresAt}</span>
                      )}
                      <span className="wl-match-count">({matchCount}件适用)</span>
                    </label>
                  ))}
                </div>
              ) : (
                <span className="wl-empty-hint">
                  {coupons.length > 0
                    ? `当前账号有 ${coupons.length} 张优惠券，但暂无匹配当前收藏夹作品的优惠券`
                    : '暂无可用的优惠券（请确认已登录 DLsite 账号）'}
                </span>
              )}
            </div>

            {/* Row 4: Options — ONLY 打折中 (已购买默认始终隐藏) */}
            <div className="wl-filter-row">
              <span className="wl-filter-label">选项：</span>
              <button
                type="button"
                className={`wl-option-chip ${saleOnly ? 'active' : ''}`}
                onClick={() => setSaleOnly((v) => !v)}
              >
                <Tag size={12} />
                <span>打折中</span>
              </button>
              <span className="wl-auto-hide-note">已自动隐藏已购买作品</span>
            </div>

            {/* Row 5: Sort + Count + Page Size (30 / 50 / 100) */}
            <div className="wl-sort-bar">
              <div className="wl-sort-left">
                <span>排序：</span>
                <select
                  className="dl-filter-select"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as WishlistSort)}
                >
                  <option value="recent">收藏/关注日期最新</option>
                  <option value="release_d">发售日期最新</option>
                  <option value="discount_d">折扣力度最高</option>
                  <option value="rate_d">评分最高</option>
                  <option value="price_a">价格从低到高</option>
                  <option value="price_d">价格从高到低</option>
                </select>
                <span className="wl-count-text">
                  共 <strong>{displayedItems.length}</strong> 件
                  {displayedItems.length > 0 && (
                    <>
                      ，第 <strong>{pageStart + 1} ~ {Math.min(pageStart + pageSize, displayedItems.length)}</strong> 件
                    </>
                  )}
                </span>
              </div>

              <div className="wl-sort-right">
                <span>显示件数：</span>
                {([30, 50, 100] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className={`wl-size-btn ${pageSize === sz ? 'active' : ''}`}
                    onClick={() => setPageSize(sz)}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="empty-state">
            <Loader2 size={32} className="spin" />
            <div>正在读取{kind === 'wishlist' ? '收藏夹与优惠券' : '购物车'}...</div>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="empty-state">
            {kind === 'wishlist' ? <Star size={34} /> : <ShoppingCart size={34} />}
            <div>
              {kind === 'wishlist'
                ? items.length > 0
                  ? '当前筛选条件下没有符合的作品'
                  : '收藏夹里暂时没有未购作品'
                : '购物车目前是空的'}
            </div>
          </div>
        ) : (
          <>
          <div className="dl-grid">
            {pagedItems.map((item) => {
              const { current, original } = formatPrice(item, locale);
              const upperId = item.workId.toUpperCase();
              const inCart = cartedIds.has(upperId);
              return (
                <div
                  key={item.workId}
                  className="dl-card"
                  onClick={() => {
                    if (item.isOwned) onOpenLibraryWork(item.workId);
                    else if (onOpenStoreWork) onOpenStoreWork(item);
                    else window.dlsiteApi.openExternal(item.productUrl);
                  }}
                >
                  <div className="dl-card-cover-wrap">
                    {item.coverUrl ? (
                      <img
                        className="dl-card-cover"
                        src={item.coverUrl}
                        alt={item.title}
                        loading="lazy"
                      />
                    ) : (
                      <div className="dl-card-cover dl-card-cover-empty">{item.workId}</div>
                    )}
                  </div>

                  <div className="dl-card-body">
                    <div className="dl-card-title" title={item.title}>
                      {item.title}
                    </div>
                    <div className="dl-card-circle">{item.circleName || item.workId}</div>
                    <div className="dl-card-price-row">
                      <span className="dl-card-price-red">{current}</span>
                      {original && <span className="dl-card-old-price">{original}</span>}
                    </div>
                    {typeof item.dlCount === 'number' && item.dlCount > 0 && (
                      <div className="dl-card-sales">
                        售出数: {item.dlCount.toLocaleString('en-US')}
                      </div>
                    )}
                    {item.discountRate > 0 && (
                      <div className="dl-card-discount-bar">{item.discountRate}%OFF</div>
                    )}
                  </div>

                  <div className="dl-card-hover-actions" onClick={(e) => e.stopPropagation()}>
                    {kind === 'wishlist' && (
                      <button
                        type="button"
                        className={`dl-hover-cart-btn ${inCart ? 'done' : ''}`}
                        disabled={cartAddingId === upperId}
                        onClick={(e) => void handleToggleCart(e, upperId)}
                      >
                        {cartAddingId === upperId ? (
                          <Loader2 size={13} className="spin" />
                        ) : inCart ? (
                          <Check size={13} />
                        ) : (
                          <ShoppingCart size={13} />
                        )}
                        <span>{inCart ? '已加入购物车' : '加入购物车'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="dl-hover-wish-btn"
                      style={kind === 'cart' ? { flex: 1, width: 'auto', gap: 5 } : undefined}
                      disabled={removingId === item.workId}
                      onClick={(e) => void handleRemove(e, item.workId)}
                      title={kind === 'wishlist' ? '取消收藏' : '移出购物车'}
                    >
                      {removingId === item.workId ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
                      {kind === 'cart' && <span style={{ fontSize: 12 }}>移出购物车</span>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {kind === 'wishlist' && totalPages > 1 && (
            <div
              className="dl-pagination"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                marginTop: 18,
                paddingBottom: 12
              }}
            >
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </button>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                第 {safePage} / {totalPages} 页（共 {displayedItems.length} 件）
              </span>
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                下一页
              </button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
}
