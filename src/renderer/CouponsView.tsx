import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  ShoppingCart,
  ThumbsUp,
  Ticket
} from 'lucide-react';
import type { CouponFloorCategory, OwnedCoupon } from '../shared/types';

interface CouponsViewProps {
  coupons: OwnedCoupon[];
  loading: boolean;
  onRefresh: () => void;
  onBackToMyPage: () => void;
  onOpenCart: () => void;
  onOpenTargetUrl: (url: string) => void;
  onOpenOfficialPage: () => void;
}

type CouponSortMode = 'discount_desc' | 'expire_asc' | 'newest' | 'expire_desc';

const FLOOR_FILTER_OPTIONS: { key: CouponFloorCategory; label: string }[] = [
  { key: 'doujin', label: '同人' },
  { key: 'comic', label: '漫画' },
  { key: 'game', label: '游戏' },
  { key: 'app', label: '手机游戏' },
  { key: 'ai', label: 'AI生成作品' },
  { key: 'female', label: '女性向' }
];

const ALL_FLOOR_KEYS: CouponFloorCategory[] = FLOOR_FILTER_OPTIONS.map((o) => o.key);

function getCouponCategories(coupon: OwnedCoupon): CouponFloorCategory[] {
  if (coupon.categories && coupon.categories.length > 0) {
    return coupon.categories;
  }
  return ALL_FLOOR_KEYS;
}

function getDiscountSortScore(coupon: OwnedCoupon): number {
  const kind = coupon.discountKind;
  const val = coupon.discountValue || 0;
  if (kind === 'percent' && val > 0) {
    return 1_000_000 + val * 100;
  }
  if (kind === 'amount' && val > 0) {
    return 100_000 + val;
  }
  const mPercent = (coupon.discountText || coupon.title).match(/(\d{1,2})\s*%/);
  if (mPercent?.[1]) {
    return 1_000_000 + Number(mPercent[1]) * 100;
  }
  const mAmount = (coupon.discountText || coupon.title).match(/([0-9,]+)\s*(?:円|日元|pt)/i);
  if (mAmount?.[1]) {
    return 100_000 + Number(mAmount[1].replace(/,/g, ''));
  }
  return 0;
}

function getVisualBadgeParts(coupon: OwnedCoupon): {
  tone: 'sky' | 'blue' | 'amber' | 'violet';
  main: string;
  unit: string;
  sub: string;
} {
  const kind = coupon.discountKind;
  const val = coupon.discountValue || 0;
  if (kind === 'percent' && val > 0) {
    return {
      tone: val >= 25 ? 'sky' : 'blue',
      main: String(val),
      unit: '%',
      sub: 'OFF'
    };
  }
  if (kind === 'amount' && val > 0) {
    const isPt = /pt/i.test(coupon.discountText || '');
    return {
      tone: 'amber',
      main: isPt ? `${val}` : `¥${val.toLocaleString('en-US')}`,
      unit: isPt ? 'pt' : '',
      sub: 'OFF'
    };
  }
  const pct = (coupon.discountText || '').match(/(\d{1,2})\s*%/);
  if (pct?.[1]) {
    const num = Number(pct[1]);
    return {
      tone: num >= 25 ? 'sky' : 'blue',
      main: String(num),
      unit: '%',
      sub: 'OFF'
    };
  }
  return {
    tone: 'violet',
    main: 'COUPON',
    unit: '',
    sub: ''
  };
}

function isExpiringSoon(coupon: OwnedCoupon): boolean {
  if (coupon.isExpiringSoon) return true;
  if (!coupon.expiresAtMs) return false;
  const diff = coupon.expiresAtMs - Date.now();
  return diff > 0 && diff <= 72 * 60 * 60 * 1000;
}

export default function CouponsView({
  coupons,
  loading,
  onRefresh,
  onBackToMyPage,
  onOpenCart,
  onOpenTargetUrl,
  onOpenOfficialPage
}: CouponsViewProps) {
  const [selectedFloors, setSelectedFloors] = useState<Set<CouponFloorCategory>>(
    () => new Set(ALL_FLOOR_KEYS)
  );
  const [sortMode, setSortMode] = useState<CouponSortMode>('discount_desc');
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [brokenImgIds, setBrokenImgIds] = useState<Set<string>>(() => new Set());

  const floorCounts = useMemo(() => {
    const counts: Record<CouponFloorCategory, number> = {
      doujin: 0,
      comic: 0,
      game: 0,
      app: 0,
      ai: 0,
      female: 0
    };
    for (const c of coupons) {
      const cats = getCouponCategories(c);
      for (const cat of cats) {
        counts[cat] += 1;
      }
    }
    return counts;
  }, [coupons]);

  const toggleFloor = (key: CouponFloorCategory) => {
    setSelectedFloors((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allFloorsSelected = selectedFloors.size === ALL_FLOOR_KEYS.length;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredCoupons = useMemo(() => {
    const kw = query.trim().toLowerCase();
    const list = coupons.filter((c) => {
      if (selectedFloors.size === 0) return false;
      const cats = getCouponCategories(c);
      const matchesFloor = cats.some((cat) => selectedFloors.has(cat));
      if (!matchesFloor) return false;

      if (kw) {
        const secText = (c.detailSections || [])
          .flatMap((s) => [s.label, ...s.blocks.map((b) => b.text || '')])
          .join(' ');
        const hay = `${c.title} ${c.discountText} ${c.usageLimitText || ''} ${c.expiresAt || ''} ${secText} ${(c.detailLines || []).join(' ')} ${c.conditionText || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const indexed = list.map((c, idx) => ({ c, idx }));
    indexed.sort((a, b) => {
      if (sortMode === 'discount_desc') {
        const diff = getDiscountSortScore(b.c) - getDiscountSortScore(a.c);
        if (diff !== 0) return diff;
        const expA = a.c.expiresAtMs ?? Number.MAX_SAFE_INTEGER;
        const expB = b.c.expiresAtMs ?? Number.MAX_SAFE_INTEGER;
        if (expA !== expB) return expA - expB;
        return a.idx - b.idx;
      }
      if (sortMode === 'expire_asc') {
        const expA = a.c.expiresAtMs ?? Number.MAX_SAFE_INTEGER;
        const expB = b.c.expiresAtMs ?? Number.MAX_SAFE_INTEGER;
        if (expA !== expB) return expA - expB;
        return getDiscountSortScore(b.c) - getDiscountSortScore(a.c);
      }
      if (sortMode === 'expire_desc') {
        const expA = a.c.expiresAtMs ?? 0;
        const expB = b.c.expiresAtMs ?? 0;
        if (expA !== expB) return expB - expA;
        return getDiscountSortScore(b.c) - getDiscountSortScore(a.c);
      }
      const newDiff = Number(Boolean(b.c.isNew)) - Number(Boolean(a.c.isNew));
      if (newDiff !== 0) return newDiff;
      return a.idx - b.idx;
    });

    return indexed.map((item) => item.c);
  }, [coupons, selectedFloors, sortMode, query]);

  const resetFilters = () => {
    setSelectedFloors(new Set(ALL_FLOOR_KEYS));
    setQuery('');
  };

  return (
    <div className="mypage-shell">
      <div className="mypage-inner coupon-page-inner">
        <div className="upgrade-page-head">
          <div className="upgrade-breadcrumb">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onBackToMyPage}
            >
              <ArrowLeft size={14} /> 返回主页
            </button>
            <span className="upgrade-crumb-sep">/</span>
            <h2 className="upgrade-page-title">优惠券管理</h2>
            <span className="upgrade-count-pill">
              {filteredCoupons.length === coupons.length
                ? `共 ${coupons.length} 张`
                : `${filteredCoupons.length} / ${coupons.length} 张`}
            </span>
          </div>
          <div className="mypage-header-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenCart}
            >
              <ShoppingCart size={13} /> 去购物车使用
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={13} className={loading ? 'spin' : ''} /> 刷新
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenOfficialPage}
            >
              <ExternalLink size={13} /> 官网页面
            </button>
          </div>
        </div>

        <div className="coupon-controls-card">
          <div className="coupon-hint-bar">
            <span>使用时请从购物车页面里的【使用优惠券】选择使用。</span>
          </div>

          <div className="coupon-filter-row">
            <span className="coupon-control-label">筛选：</span>
            <div className="coupon-checkbox-group">
              {FLOOR_FILTER_OPTIONS.map((opt) => {
                const checked = selectedFloors.has(opt.key);
                return (
                  <label
                    key={opt.key}
                    className={`coupon-floor-check ${checked ? 'checked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFloor(opt.key)}
                    />
                    <span>{opt.label}</span>
                    {coupons.length > 0 && (
                      <span className="coupon-floor-count">{floorCounts[opt.key]}</span>
                    )}
                  </label>
                );
              })}
              {!allFloorsSelected && (
                <button
                  type="button"
                  className="coupon-select-all-btn"
                  onClick={() => setSelectedFloors(new Set(ALL_FLOOR_KEYS))}
                >
                  全选
                </button>
              )}
            </div>
          </div>

          <div className="coupon-sort-row">
            <div className="coupon-sort-left">
              <span className="coupon-control-label">排序：</span>
              <select
                className="coupon-sort-select"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as CouponSortMode)}
              >
                <option value="discount_desc">折扣幅度最大</option>
                <option value="expire_asc">即将到期</option>
                <option value="newest">最新获得</option>
                <option value="expire_desc">有效期最长</option>
              </select>
            </div>

            <div className="upgrade-search-box coupon-search-box">
              <Search size={14} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="筛选优惠券标题 / 条件..."
              />
            </div>
          </div>
        </div>

        {loading && coupons.length === 0 ? (
          <div className="empty-state coupon-empty-state">
            <Loader2 size={28} className="spin" />
            <div>正在读取持有的优惠券...</div>
          </div>
        ) : filteredCoupons.length === 0 ? (
          <div className="empty-state coupon-empty-state">
            <Ticket size={30} />
            <div>
              {coupons.length === 0
                ? '当前账号暂无可用优惠券'
                : '当前筛选条件下没有匹配的优惠券'}
            </div>
            {coupons.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={resetFilters}
              >
                重置筛选
              </button>
            )}
          </div>
        ) : (
          <div className="coupon-card-list">
            {filteredCoupons.map((coupon) => {
              const visual = getVisualBadgeParts(coupon);
              const expanded = expandedIds.has(coupon.id);
              const soon = isExpiringSoon(coupon);
              const useOfficialImg = Boolean(coupon.badgeImageUrl && !brokenImgIds.has(coupon.id));
              const featuredWorks = coupon.featuredWorks || [];
              const detailSections = coupon.detailSections || [];
              const fallbackLines =
                detailSections.length === 0
                  ? coupon.detailLines && coupon.detailLines.length > 0
                    ? coupon.detailLines
                    : coupon.conditionText
                      ? [coupon.conditionText]
                      : []
                  : [];
              const fallbackLinks = detailSections.length === 0 ? coupon.detailLinks || [] : [];

              return (
                <div key={coupon.id} className={`coupon-card ${expanded ? 'expanded' : ''}`}>
                  <div
                    className={`coupon-card-main ${
                      featuredWorks.length > 0 ? 'has-featured' : ''
                    }`}
                  >
                    <div className="coupon-visual-wrap">
                      {useOfficialImg ? (
                        <img
                          className="coupon-visual-img"
                          src={coupon.badgeImageUrl}
                          alt={coupon.discountText}
                          loading="lazy"
                          onError={() =>
                            setBrokenImgIds((prev) => {
                              const next = new Set(prev);
                              next.add(coupon.id);
                              return next;
                            })
                          }
                        />
                      ) : (
                        <div className={`coupon-visual tone-${visual.tone}`}>
                          <div className="coupon-visual-num-row">
                            <span
                              className={`coupon-visual-num ${
                                visual.main.length >= 5 ? 'compact' : ''
                              }`}
                            >
                              {visual.main}
                            </span>
                            {(visual.unit || visual.sub) && (
                              <span className="coupon-visual-unit-col">
                                {visual.unit && (
                                  <span className="coupon-visual-unit">{visual.unit}</span>
                                )}
                                {visual.sub && (
                                  <span className="coupon-visual-off">{visual.sub}</span>
                                )}
                              </span>
                            )}
                          </div>
                          {visual.main !== 'COUPON' && (
                            <span className="coupon-visual-foot">COUPON</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="coupon-body">
                      <div className="coupon-badges">
                        {soon && <span className="coupon-badge soon">有效期即将结束</span>}
                        {coupon.isNew && <span className="coupon-badge new">NEW</span>}
                        {coupon.discountText && coupon.discountText !== '优惠券' && (
                          <span className="coupon-badge discount">{coupon.discountText}</span>
                        )}
                        {coupon.usageLimitText && (
                          <span className="coupon-badge usage">{coupon.usageLimitText}</span>
                        )}
                      </div>

                      <div className="coupon-title">{coupon.title}</div>

                      {coupon.expiresAt && (
                        <div className={`coupon-expire ${soon ? 'soon' : ''}`}>
                          <span>{coupon.expiresAt}</span>
                        </div>
                      )}

                      {coupon.primaryAction && (
                        <div className="coupon-primary-action-row">
                          <button
                            type="button"
                            className="coupon-primary-action-btn"
                            onClick={() => onOpenTargetUrl(coupon.primaryAction!.url)}
                          >
                            <span>{coupon.primaryAction.label}</span>
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      )}

                      <div className="coupon-card-foot-row">
                        <button
                          type="button"
                          className={`coupon-detail-toggle ${expanded ? 'open' : ''}`}
                          onClick={() => toggleExpand(coupon.id)}
                        >
                          <span>详细内容</span>
                          <ChevronDown size={14} />
                        </button>
                      </div>
                    </div>

                    {featuredWorks.length > 0 && (
                      <div className="coupon-featured-panel">
                        <div className="coupon-featured-head">
                          <ThumbsUp size={13} />
                          <span>对象作品精选！</span>
                        </div>
                        <div className="coupon-featured-grid">
                          {featuredWorks.map((fw, fIdx) => (
                            <button
                              key={`${coupon.id}-fw-${fw.workId || fIdx}`}
                              type="button"
                              className="coupon-featured-thumb-btn"
                              onClick={() => onOpenTargetUrl(fw.url)}
                            >
                              <img
                                className="coupon-featured-thumb"
                                src={fw.coverUrl}
                                alt={fw.title || fw.workId || ''}
                                loading="lazy"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {expanded && (
                    <div className="coupon-detail-panel">
                      {detailSections.length > 0 ? (
                        <div className="coupon-detail-grid">
                          {detailSections.map((sec, sIdx) => (
                            <div key={`${coupon.id}-sec-${sIdx}`} className="coupon-detail-row">
                              <div className="coupon-detail-label">{sec.label}</div>
                              <div className="coupon-detail-colon">：</div>
                              <div className="coupon-detail-blocks">
                                {sec.blocks.map((block, bIdx) => {
                                  if (block.kind === 'spacer') {
                                    return (
                                      <div
                                        key={`${coupon.id}-s${sIdx}-b${bIdx}`}
                                        className="coupon-detail-spacer"
                                      />
                                    );
                                  }
                                  if (block.kind === 'link' && block.url) {
                                    return (
                                      <div
                                        key={`${coupon.id}-s${sIdx}-b${bIdx}`}
                                        className="coupon-detail-link-line"
                                      >
                                        <button
                                          type="button"
                                          className="coupon-detail-inline-link"
                                          onClick={() => onOpenTargetUrl(block.url!)}
                                        >
                                          {block.text || block.url}
                                        </button>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div
                                      key={`${coupon.id}-s${sIdx}-b${bIdx}`}
                                      className={`coupon-detail-line ${
                                        block.kind === 'bold' ? 'bold' : ''
                                      }`}
                                    >
                                      {block.text}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <>
                          {fallbackLines.length > 0 && (
                            <div className="coupon-detail-blocks">
                              {fallbackLines.map((line, i) => (
                                <div key={`${coupon.id}-line-${i}`} className="coupon-detail-line">
                                  {line}
                                </div>
                              ))}
                            </div>
                          )}
                          {fallbackLinks.length > 0 && (
                            <div className="coupon-detail-links">
                              {fallbackLinks.map((lnk) => (
                                <button
                                  key={lnk.url}
                                  type="button"
                                  className="coupon-detail-inline-link"
                                  onClick={() => onOpenTargetUrl(lnk.url)}
                                >
                                  {lnk.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
