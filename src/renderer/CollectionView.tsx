import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Folder,
  Heart,
  Loader2,
  RefreshCw,
  Search,
  ShoppingCart,
  Star,
  Tag,
  Ticket,
  Trash2,
  UserMinus
} from 'lucide-react';
import type {
  AppLocale,
  CartItem,
  FollowListFolder,
  FollowListItem,
  OwnedCoupon,
  StoreWorkItem
} from '../shared/types';

interface CollectionViewProps {
  kind: 'wishlist' | 'cart';
  isActive?: boolean;
  subTab?: 'works' | 'follow';
  onChangeSubTab?: (tab: 'works' | 'follow') => void;
  locale?: AppLocale;
  r18Enabled?: boolean;
  syncToken?: number;
  onOpenLibraryWork: (workId: string) => void;
  onOpenStoreWork?: (work: StoreWorkItem) => void;
  onOpenStoreCircle?: (makerId: string, circleName: string) => void;
  onOpenStoreSearch?: (query: string) => void;
  onNotify?: (msg: string) => void;
  onCheckoutComplete?: () => void;
  onWishlistSaleCountChange?: (count: number) => void;
  onWishlistMutated?: () => void;
  onCartMutated?: () => void;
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
  isActive = true,
  subTab,
  onChangeSubTab,
  locale = 'zh-cn',
  r18Enabled = true,
  syncToken = 0,
  onOpenLibraryWork,
  onOpenStoreWork,
  onOpenStoreCircle,
  onOpenStoreSearch,
  onNotify,
  onCheckoutComplete,
  onWishlistSaleCountChange,
  onWishlistMutated,
  onCartMutated
}: CollectionViewProps) {
  const [items, setItems] = useState<StoreWorkItem[]>([]);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const [togglingAll, setTogglingAll] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [coupons, setCoupons] = useState<OwnedCoupon[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoadedWishlist, setHasLoadedWishlist] = useState(false);

  // Wishlist sub-tab: 'works' (收藏作品) | 'follow' (关注列表)
  const [internalWishlistSubTab, setInternalWishlistSubTab] = useState<'works' | 'follow'>(
    subTab || 'works'
  );
  const wishlistSubTab = subTab ?? internalWishlistSubTab;
  const setWishlistSubTab = (next: 'works' | 'follow') => {
    setInternalWishlistSubTab(next);
    onChangeSubTab?.(next);
  };
  const [followItems, setFollowItems] = useState<FollowListItem[]>([]);
  const [brokenFollowCovers, setBrokenFollowCovers] = useState<Set<string>>(() => new Set());
  const [followFolders, setFollowFolders] = useState<FollowListFolder[]>([]);
  const [followTotalCount, setFollowTotalCount] = useState(0);
  const [followLoading, setFollowLoading] = useState(false);
  const [followLoaded, setFollowLoaded] = useState(false);
  const [followFolder, setFollowFolder] = useState('all');
  const [followKeywordInput, setFollowKeywordInput] = useState('');
  const [followAppliedKeyword, setFollowAppliedKeyword] = useState('');
  const [followSaleOnly, setFollowSaleOnly] = useState(false);
  const [followSort, setFollowSort] = useState<'default' | 'sale_first' | 'name_a'>('default');
  const [unfollowingKey, setUnfollowingKey] = useState('');

  const loadFollowList = async (forceRefresh = false) => {
    setFollowLoading(true);
    try {
      const res = await window.dlsiteApi.fetchFollowList(forceRefresh);
      setFollowItems(res.items || []);
      setFollowFolders(res.folders || []);
      setFollowTotalCount(res.totalCount || res.items?.length || 0);
      setFollowLoaded(true);
    } catch (err) {
      onNotify?.(`加载关注列表失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setFollowLoading(false);
    }
  };

  useEffect(() => {
    if (kind === 'wishlist' && wishlistSubTab === 'follow' && !followLoaded && !followLoading) {
      void loadFollowList(false);
    }
  }, [kind, wishlistSubTab, followLoaded, followLoading]);

  const handleUnfollowCreator = async (item: FollowListItem) => {
    if (!item.followKey || unfollowingKey) return;
    setUnfollowingKey(item.followKey);
    try {
      const res = await window.dlsiteApi.unfollowCreator(item.followKey, item.siteId);
      if (res.ok) {
        setFollowItems((prev) => prev.filter((x) => x.followKey !== item.followKey));
        setFollowTotalCount((prev) => Math.max(0, prev - 1));
        setFollowFolders((prev) =>
          prev.map((f) =>
            f.name === item.folderName ? { ...f, count: Math.max(0, f.count - 1) } : f
          )
        );
        onNotify?.(`已取消关注「${item.creatorName}」`);
      } else {
        onNotify?.(res.message || '取消关注失败');
      }
    } catch (err) {
      onNotify?.(`取消关注失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUnfollowingKey('');
    }
  };

  const filteredFollowItems = useMemo(() => {
    const kw = followAppliedKeyword.trim().toLowerCase();
    const list = followItems.filter((item) => {
      if (followFolder !== 'all' && item.folderName !== followFolder) return false;
      if (followSaleOnly && !item.hasSale) return false;
      if (kw) {
        const hay = `${item.creatorName} ${item.roleLabel} ${item.folderName} ${item.latestWorkTitle || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
    if (followSort === 'sale_first') {
      return [...list].sort((a, b) => Number(b.hasSale) - Number(a.hasSale));
    }
    if (followSort === 'name_a') {
      return [...list].sort((a, b) => a.creatorName.localeCompare(b.creatorName, 'ja'));
    }
    return list;
  }, [followItems, followFolder, followSaleOnly, followAppliedKeyword, followSort]);

  useEffect(() => {
    if (kind !== 'wishlist' || !hasLoadedWishlist || !onWishlistSaleCountChange) return;
    const saleCount = items.filter((it) => it.discountRate > 0).length;
    onWishlistSaleCountChange(saleCount);
  }, [kind, hasLoadedWishlist, items, onWishlistSaleCountChange]);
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

  // In-app checkout flow state (Step 1: Cart -> Step 2: Confirm Purchase -> Step 3: Complete)
  const [checkoutMode, setCheckoutMode] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<2 | 3>(2);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutSessionKey, setCheckoutSessionKey] = useState(0);
  const checkoutWebviewRef = useRef<any>(null);
  const autoSubmittedRef = useRef(false);
  const completedNotifiedRef = useRef(false);

  const load = async (silent = false, forceRefresh = false) => {
    if (!silent) setLoading(true);
    try {
      if (kind === 'wishlist') {
        const [data, cartData] = await Promise.all([
          window.dlsiteApi.fetchWishlistData(0, forceRefresh),
          window.dlsiteApi.fetchCartData(false).catch(() => ({ items: [], coupons: [] }))
        ]);
        // Always hide already-purchased works
        setItems(data.items.filter((it) => !it.isOwned));
        setTotalCount(data.totalCount);
        if (data.coupons && data.coupons.length > 0) {
          setCoupons(data.coupons);
        }
        setCartedIds(new Set((cartData.items || []).map((it) => it.workId.toUpperCase())));
        setHasLoadedWishlist(true);
      } else {
        const data = await window.dlsiteApi.fetchCartData(forceRefresh);
        setCartItems(data.items);
        setItems(data.items);
        if (data.coupons && data.coupons.length > 0) {
          setCoupons(data.coupons);
        }
        setTotalCount(data.items.length);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    setKeywordInput('');
    setAppliedKeyword('');
    setSelectedBulkbuy('');
    setSelectedCouponId('');
    setSaleOnly(false);
    setPage(1);
    setCheckoutMode(false);
    setCheckoutLoading(false);
    void load(false, false);
  }, [kind]);

  useEffect(() => {
    if (syncToken > 0) {
      void load(true, true);
    }
  }, [syncToken]);

  useEffect(() => {
    const offCoupons = window.dlsiteApi.onCouponsUpdated((nextCoupons) => {
      if (nextCoupons && nextCoupons.length > 0) {
        setCoupons(nextCoupons);
      }
    });
    if (kind === 'wishlist') {
      const offWishlist = window.dlsiteApi.onWishlistUpdated((data) => {
        setItems(data.items.filter((it) => !it.isOwned));
        setTotalCount(data.totalCount);
        if (data.coupons && data.coupons.length > 0) {
          setCoupons(data.coupons);
        }
        setHasLoadedWishlist(true);
      });
      const offCart = window.dlsiteApi.onCartUpdated((data) => {
        setCartedIds(new Set((data.items || []).map((it) => it.workId.toUpperCase())));
      });
      const offFollow = window.dlsiteApi.onFollowListUpdated((res) => {
        setFollowItems(res.items || []);
        setFollowFolders(res.folders || []);
        setFollowTotalCount(res.totalCount || res.items?.length || 0);
        setFollowLoaded(true);
      });
      return () => {
        offCoupons();
        offWishlist();
        offCart();
        offFollow();
      };
    }
    const offCart = window.dlsiteApi.onCartUpdated((data) => {
      setCartItems(data.items);
      setItems(data.items);
      if (data.coupons && data.coupons.length > 0) {
        setCoupons(data.coupons);
      }
      setTotalCount(data.items.length);
    });
    return () => {
      offCoupons();
      offCart();
    };
  }, [kind]);

  const startInAppCheckout = () => {
    if (selectedCartItems.length === 0) {
      onNotify?.('请先在左侧勾选要购买的作品');
      return;
    }
    autoSubmittedRef.current = false;
    completedNotifiedRef.current = false;
    setCheckoutStep(2);
    setCheckoutLoading(true);
    setCheckoutSessionKey((k) => k + 1);
    setCheckoutMode(true);
  };

  const exitInAppCheckout = () => {
    setCheckoutMode(false);
    setCheckoutLoading(false);
    void load(false, true);
  };

  // Exit checkout webview when switching away from the cart tab so Chromium
  // does not detach/reload the hidden <webview> back to the official cart page.
  useEffect(() => {
    if (kind === 'cart' && !isActive && checkoutMode) {
      setCheckoutMode(false);
      setCheckoutLoading(false);
      autoSubmittedRef.current = false;
    }
  }, [kind, isActive, checkoutMode]);

  useEffect(() => {
    if (!checkoutMode || kind !== 'cart') return;
    const wv = checkoutWebviewRef.current;
    if (!wv) return;

    let fallbackTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      setCheckoutLoading(false);
    }, 5500);

    const handleUrlCheck = (url: string) => {
      if (!url) return;
      if (/\/(complete|finish)(\/|\?|$)/i.test(url)) {
        autoSubmittedRef.current = true;
        setCheckoutStep(3);
        setCheckoutLoading(false);
        if (!completedNotifiedRef.current) {
          completedNotifiedRef.current = true;
          onCheckoutComplete?.();
          onNotify?.('购买完成！正在后台同步已购库与点数');
        }
        return;
      }
      if (!/\/cart\/?(\?.*)?$/i.test(url)) {
        autoSubmittedRef.current = true;
        setCheckoutLoading(false);
      }
    };

    const onDomReady = () => {
      try {
        const url = typeof wv.getURL === 'function' ? String(wv.getURL() || '') : '';
        handleUrlCheck(url);

        if (/\/cart\/?(\?.*)?$/i.test(url) && !autoSubmittedRef.current) {
          // Only auto-click Step 1 (form#show_cart); NEVER click Step 2 (确认购买内容)
          wv.executeJavaScript(`
            (function() {
              var form = document.querySelector('form#show_cart');
              if (!form) return 'not_step1';
              var tries = 0;
              return new Promise(function(resolve) {
                var timer = setInterval(function() {
                  tries++;
                  var f = document.querySelector('form#show_cart');
                  if (!f) {
                    clearInterval(timer);
                    resolve('not_step1');
                    return;
                  }
                  var btn = f.querySelector('#submit_x:not(:disabled)')
                    || f.querySelector('button.payment_confirm:not(:disabled)')
                    || f.querySelector('button[type="submit"]:not(:disabled)');
                  if (btn) {
                    clearInterval(timer);
                    btn.click();
                    resolve('clicked');
                    return;
                  }
                  if (tries >= 25) {
                    clearInterval(timer);
                    resolve('timeout');
                  }
                }, 120);
              });
            })();
          `)
            .then((status: string) => {
              autoSubmittedRef.current = true;
              if (status !== 'clicked') {
                setCheckoutLoading(false);
              }
            })
            .catch(() => {
              autoSubmittedRef.current = true;
              setCheckoutLoading(false);
            });
        } else {
          setCheckoutLoading(false);
        }
      } catch {
        setCheckoutLoading(false);
      }
    };

    const onDidNavigate = (ev: any) => {
      handleUrlCheck(String(ev?.url || ''));
    };

    const onDidFailLoad = () => {
      setCheckoutLoading(false);
    };

    wv.addEventListener('dom-ready', onDomReady);
    wv.addEventListener('did-navigate', onDidNavigate);
    wv.addEventListener('did-navigate-in-page', onDidNavigate);
    wv.addEventListener('did-fail-load', onDidFailLoad);

    return () => {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      wv.removeEventListener('dom-ready', onDomReady);
      wv.removeEventListener('did-navigate', onDidNavigate);
      wv.removeEventListener('did-navigate-in-page', onDidNavigate);
      wv.removeEventListener('did-fail-load', onDidFailLoad);
    };
  }, [checkoutMode, checkoutSessionKey, kind]);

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

  const handleRemove = async (e: React.MouseEvent, workId: string, deleteUrl?: string) => {
    e.stopPropagation();
    if (removingId === workId) return;
    setRemovingId(workId);
    try {
      const res =
        kind === 'wishlist'
          ? await window.dlsiteApi.removeFromWishlist(workId, 'maniax')
          : await window.dlsiteApi.removeFromCart(workId, 'maniax', deleteUrl);
      if (res.ok) {
        setItems((prev) => prev.filter((it) => it.workId !== workId));
        setCartItems((prev) => prev.filter((it) => it.workId !== workId));
        if (kind === 'wishlist') onWishlistMutated?.();
        else onCartMutated?.();
      }
      onNotify?.(res.message);
    } finally {
      setRemovingId('');
    }
  };

  const handleToggleCartSelect = async (item: CartItem) => {
    const id = item.workId.toUpperCase();
    if (togglingIds.has(id) || togglingAll) return;
    const nextSelected = !item.selectedForCheckout;
    setTogglingIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    // Optimistic update
    setCartItems((prev) =>
      prev.map((it) =>
        it.workId.toUpperCase() === id ? { ...it, selectedForCheckout: nextSelected } : it
      )
    );
    try {
      const site = item.siteId === 'home' ? 'home' : 'maniax';
      const actionUrl = nextSelected ? item.moveCartUrl : item.moveLaterUrl;
      const res = await window.dlsiteApi.setCartItemSelected(id, nextSelected, site, actionUrl);
      if (!res.ok) {
        // Revert on failure
        setCartItems((prev) =>
          prev.map((it) =>
            it.workId.toUpperCase() === id ? { ...it, selectedForCheckout: !nextSelected } : it
          )
        );
        onNotify?.(res.message);
      }
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleToggleSelectAllCart = async () => {
    if (togglingAll || cartItems.length === 0) return;
    const allSelected = cartItems.every((it) => it.selectedForCheckout);
    const targetSelected = !allSelected;
    const toChange = cartItems.filter((it) => it.selectedForCheckout !== targetSelected);
    if (toChange.length === 0) return;
    setTogglingAll(true);
    try {
      for (const item of toChange) {
        const id = item.workId.toUpperCase();
        const site = item.siteId === 'home' ? 'home' : 'maniax';
        const actionUrl = targetSelected ? item.moveCartUrl : item.moveLaterUrl;
        const res = await window.dlsiteApi.setCartItemSelected(id, targetSelected, site, actionUrl);
        if (res.ok) {
          setCartItems((prev) =>
            prev.map((it) =>
              it.workId.toUpperCase() === id ? { ...it, selectedForCheckout: targetSelected } : it
            )
          );
        }
      }
    } finally {
      setTogglingAll(false);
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
        onCartMutated?.();
      }
      onNotify?.(res.message);
    } finally {
      setCartAddingId('');
    }
  };

  const selectedCartItems = useMemo(
    () => cartItems.filter((it) => it.selectedForCheckout),
    [cartItems]
  );

  const cartSummary = useMemo(() => {
    const useRmb =
      (!locale || locale === 'zh-cn') &&
      selectedCartItems.some((it) => it.priceCny && it.priceCny > 0);
    let currentTotal = 0;
    let officialTotal = 0;
    for (const it of selectedCartItems) {
      if (useRmb) {
        const cur = it.priceCny || 0;
        const orig = it.officialPriceCny && it.officialPriceCny > cur ? it.officialPriceCny : cur;
        currentTotal += cur;
        officialTotal += orig;
      } else {
        const cur = it.price || 0;
        const orig = it.officialPrice && it.officialPrice > cur ? it.officialPrice : cur;
        currentTotal += cur;
        officialTotal += orig;
      }
    }

    // Estimate best applicable coupon among user's coupons for selected items
    let bestCoupon: { title: string; afterTotal: number; discountLabel: string } | null = null;
    if (selectedCartItems.length > 0 && coupons.length > 0) {
      for (const c of coupons) {
        const matching = selectedCartItems.filter((w) => doesCouponApplyToWork(c, w));
        if (matching.length === 0) continue;
        const pctMatch = `${c.title} ${c.discountText || ''}`.match(/(\d{1,2})\s*%\s*OFF/i);
        if (pctMatch) {
          const pct = Number(pctMatch[1]);
          if (pct > 0 && pct < 100) {
            const matchedSum = matching.reduce(
              (acc, w) => acc + (useRmb ? w.priceCny || 0 : w.price || 0),
              0
            );
            const after = currentTotal - matchedSum * (pct / 100);
            if (!bestCoupon || after < bestCoupon.afterTotal) {
              bestCoupon = {
                title: c.title,
                afterTotal: Math.max(0, after),
                discountLabel: `${pct}%OFF`
              };
            }
          }
        }
      }
    }

    const fmt = (val: number) =>
      useRmb ? `${val.toFixed(2)} RMB` : `¥${Math.round(val).toLocaleString('ja-JP')}`;
    return {
      count: selectedCartItems.length,
      currentText: fmt(currentTotal),
      originalText: officialTotal > currentTotal + 0.01 ? fmt(officialTotal) : '',
      bestCoupon: bestCoupon
        ? {
            title: bestCoupon.title,
            afterText: fmt(bestCoupon.afterTotal)
          }
        : null
    };
  }, [selectedCartItems, coupons, locale]);

  const externalUrl =
    kind === 'wishlist'
      ? wishlistSubTab === 'follow'
        ? 'https://www.dlsite.com/maniax/mypage/followlist'
        : 'https://www.dlsite.com/maniax/mypage/wishlist'
      : r18Enabled
        ? 'https://www.dlsite.com/maniax/cart'
        : 'https://www.dlsite.com/home/cart';

  if (kind === 'cart' && checkoutMode) {
    return (
      <div className="cart-checkout-shell">
        <div className="cart-checkout-bar">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={exitInAppCheckout}
          >
            <ArrowLeft size={14} /> 返回购物车
          </button>

          <div className="cart-checkout-steps">
            <div className="cart-step done">
              <span className="cart-step-dot" />
              <span>确认购物车</span>
            </div>
            <div className="cart-step-line" />
            <div className={`cart-step ${checkoutStep === 2 ? 'active' : 'done'}`}>
              <span className="cart-step-dot" />
              <span>确认购买内容</span>
            </div>
            <div className="cart-step-line" />
            <div className={`cart-step ${checkoutStep === 3 ? 'active' : ''}`}>
              <span className="cart-step-dot" />
              <span>完成</span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => checkoutWebviewRef.current?.reload?.()}
          >
            <RefreshCw size={13} /> 刷新
          </button>
        </div>

        <div className="cart-checkout-body">
          <webview
            ref={checkoutWebviewRef}
            key={`cart-checkout-${checkoutSessionKey}`}
            className="cart-checkout-webview"
            src={externalUrl}
            {...({ allowpopups: 'true' } as any)}
          />
          {checkoutLoading && (
            <div className="cart-checkout-overlay">
              <Loader2 size={28} className="spin" style={{ color: '#0073cc' }} />
              <div>正在进入 DLsite 购买确认页...</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="native-feed-page">
      <div className="native-subbar">
        <div className="native-subbar-left">
          {kind === 'wishlist' ? (
            <div className="wl-subtabs">
              <button
                type="button"
                className={`wl-subtab-btn ${wishlistSubTab === 'works' ? 'active' : ''}`}
                onClick={() => setWishlistSubTab('works')}
              >
                <Star size={14} color={wishlistSubTab === 'works' ? '#e5a93c' : 'currentColor'} />
                <span>收藏作品</span>
                <span className="wl-subtab-count">{totalCount || items.length}</span>
              </button>
              <button
                type="button"
                className={`wl-subtab-btn ${wishlistSubTab === 'follow' ? 'active' : ''}`}
                onClick={() => setWishlistSubTab('follow')}
              >
                <Heart size={14} color={wishlistSubTab === 'follow' ? '#f97316' : 'currentColor'} />
                <span>关注列表</span>
                {followLoaded && (
                  <span className="wl-subtab-count">{followTotalCount || followItems.length}</span>
                )}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
              <ShoppingCart size={16} color="#66c0f4" />
              <span>购物车</span>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                ({items.length})
              </span>
            </div>
          )}
          {kind === 'cart' && cartItems.length > 0 && (
            <span style={{ fontSize: 13, color: '#d92d20', fontWeight: 700 }}>
              已选 {cartSummary.count} 作 · 合计：{cartSummary.currentText}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-secondary btn-sm"
            disabled={kind === 'wishlist' && wishlistSubTab === 'follow' ? followLoading : loading}
            onClick={() => {
              if (kind === 'wishlist' && wishlistSubTab === 'follow') {
                void loadFollowList(true);
              } else {
                void load(false, true);
              }
            }}
          >
            <RefreshCw
              size={13}
              className={
                (kind === 'wishlist' && wishlistSubTab === 'follow' ? followLoading : loading)
                  ? 'spin'
                  : ''
              }
            />{' '}
            刷新
          </button>
          {kind === 'wishlist' && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => window.dlsiteApi.openExternal(externalUrl)}
            >
              <ExternalLink size={13} />{' '}
              {wishlistSubTab === 'follow' ? '打开官方关注列表' : '打开官方收藏夹'}
            </button>
          )}
        </div>
      </div>

      <div className="native-feed-content">
        {kind === 'wishlist' && wishlistSubTab === 'follow' ? (
          <div className="follow-list-wrap">
            {/* Folder Pills */}
            {followFolders.length > 0 && (
              <div className="follow-folder-bar">
                <button
                  type="button"
                  className={`follow-folder-pill ${followFolder === 'all' ? 'active' : ''}`}
                  onClick={() => setFollowFolder('all')}
                >
                  <Folder size={13} />
                  <span>全部 ({followTotalCount || followItems.length})</span>
                </button>
                {followFolders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    className={`follow-folder-pill ${followFolder === folder.name ? 'active' : ''}`}
                    onClick={() => setFollowFolder(folder.name)}
                  >
                    <Folder size={13} />
                    <span>
                      {folder.name} ({folder.count})
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Filter Bar */}
            <div className="wl-filter-box">
              <form
                className="wl-filter-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  setFollowAppliedKeyword(followKeywordInput);
                }}
              >
                <span className="wl-filter-label">筛选：</span>
                <div className="wl-keyword-wrap">
                  <input
                    type="text"
                    className="wl-keyword-input"
                    placeholder="搜索社团 / 作者 / 品牌名..."
                    value={followKeywordInput}
                    onChange={(e) => {
                      setFollowKeywordInput(e.target.value);
                      if (!e.target.value.trim()) setFollowAppliedKeyword('');
                    }}
                  />
                  <button type="submit" className="wl-keyword-btn">
                    <Search size={13} /> 筛选
                  </button>
                </div>
              </form>
              <div className="wl-filter-row">
                <span className="wl-filter-label">选项：</span>
                <label className="wl-check-item">
                  <input
                    type="checkbox"
                    checked={followSaleOnly}
                    onChange={(e) => setFollowSaleOnly(e.target.checked)}
                  />
                  <span>有正在打折的作品</span>
                </label>
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <select
                    className="wl-sort-select"
                    value={followSort}
                    onChange={(e) =>
                      setFollowSort(e.target.value as 'default' | 'sale_first' | 'name_a')
                    }
                  >
                    <option value="default">新作发售日期最新</option>
                    <option value="sale_first">打折优先</option>
                    <option value="name_a">名称排序</option>
                  </select>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    共 {filteredFollowItems.length} 位关注
                  </span>
                </div>
              </div>
            </div>

            {followLoading && followItems.length === 0 ? (
              <div className="native-empty-state">
                <Loader2 size={28} className="spin" />
                <p>正在从 DLsite 同步关注列表...</p>
              </div>
            ) : filteredFollowItems.length === 0 ? (
              <div className="native-empty-state">
                <Heart size={36} strokeWidth={1.5} />
                <p>
                  {followItems.length === 0
                    ? '暂无关注的社团或创作者'
                    : '没有符合当前筛选条件的关注对象'}
                </p>
              </div>
            ) : (
              <div className="follow-list-grid">
                {filteredFollowItems.map((item) => (
                  <div key={item.followKey} className="follow-card">
                    <div
                      className="follow-card-cover"
                      onClick={() => {
                        if (item.makerId && onOpenStoreCircle) {
                          onOpenStoreCircle(item.makerId, item.creatorName);
                        } else if (onOpenStoreSearch) {
                          onOpenStoreSearch(item.creatorName);
                        } else if (item.profileUrl) {
                          window.dlsiteApi.openExternal(item.profileUrl);
                        }
                      }}
                    >
                      {item.coverUrl && !brokenFollowCovers.has(item.followKey) ? (
                        <img
                          src={item.coverUrl}
                          alt={item.creatorName}
                          loading="lazy"
                          onError={() =>
                            setBrokenFollowCovers((prev) => {
                              const next = new Set(prev);
                              next.add(item.followKey);
                              return next;
                            })
                          }
                        />
                      ) : (
                        <div className="follow-card-cover-placeholder">
                          <Heart size={20} />
                        </div>
                      )}
                    </div>
                    <div className="follow-card-body">
                      <div className="follow-card-badges">
                        <span className="follow-folder-tag">
                          <Folder size={11} /> {item.folderName}
                        </span>
                        <span className="follow-role-badge">{item.roleLabel}</span>
                        {item.hasSale && (
                          <span className="follow-sale-badge">有正在打折的作品</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="follow-card-name"
                        onClick={() => {
                          if (item.makerId && onOpenStoreCircle) {
                            onOpenStoreCircle(item.makerId, item.creatorName);
                          } else if (onOpenStoreSearch) {
                            onOpenStoreSearch(item.creatorName);
                          } else if (item.profileUrl) {
                            window.dlsiteApi.openExternal(item.profileUrl);
                          }
                        }}
                      >
                        {item.creatorName}
                      </button>
                      {item.latestWorkTitle && (
                        <div className="follow-card-latest" title={item.latestWorkTitle}>
                          最新作：{item.latestWorkTitle}
                        </div>
                      )}
                    </div>
                    <div className="follow-card-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (item.makerId && onOpenStoreCircle) {
                            onOpenStoreCircle(item.makerId, item.creatorName);
                          } else if (onOpenStoreSearch) {
                            onOpenStoreSearch(item.creatorName);
                          } else if (item.profileUrl) {
                            window.dlsiteApi.openExternal(item.profileUrl);
                          }
                        }}
                      >
                        查看作品
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={unfollowingKey === item.followKey}
                        onClick={() => void handleUnfollowCreator(item)}
                        title="取消关注"
                      >
                        {unfollowingKey === item.followKey ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <UserMinus size={13} />
                        )}
                        <span>取消关注</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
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

        {loading && (kind === 'cart' ? cartItems.length === 0 : items.length === 0) ? (
          <div className="empty-state">
            <Loader2 size={32} className="spin" />
            <div>正在读取{kind === 'wishlist' ? '收藏夹与优惠券' : '购物车'}...</div>
          </div>
        ) : kind === 'cart' ? (
          cartItems.length === 0 ? (
            <div className="empty-state">
              <ShoppingCart size={34} />
              <div>购物车目前是空的</div>
            </div>
          ) : (
            <div className="cart-layout">
              {/* Left: Unified Checkbox Cart List (active + buy-later merged, no buy-later UI) */}
              <div className="cart-list-col">
                <div className="cart-list-toolbar">
                  <label className="cart-select-all-label">
                    <input
                      type="checkbox"
                      checked={cartItems.length > 0 && cartItems.every((it) => it.selectedForCheckout)}
                      ref={(el) => {
                        if (el) {
                          const some = cartItems.some((it) => it.selectedForCheckout);
                          const all = cartItems.every((it) => it.selectedForCheckout);
                          el.indeterminate = some && !all;
                        }
                      }}
                      disabled={togglingAll}
                      onChange={() => void handleToggleSelectAllCart()}
                    />
                    <span>
                      全选（已选 {selectedCartItems.length} / 共 {cartItems.length} 作）
                    </span>
                  </label>
                  {togglingAll && (
                    <span className="cart-sync-hint">
                      <Loader2 size={13} className="spin" /> 正在同步勾选状态...
                    </span>
                  )}
                </div>

                <div className="cart-rows">
                  {cartItems.map((item) => {
                    const { current, original } = formatPrice(item, locale);
                    const upperId = item.workId.toUpperCase();
                    const isBusy = togglingIds.has(upperId);
                    const workTypeLabel =
                      item.workType === 'game'
                        ? '游戏'
                        : item.workType === 'voice'
                          ? '语音/ASMR'
                          : item.workType === 'video'
                            ? '动画'
                            : item.workType === 'comic'
                              ? '漫画/CG'
                              : '其他';
                    return (
                      <div
                        key={item.workId}
                        className={`cart-row ${item.selectedForCheckout ? 'selected' : ''}`}
                        onClick={() => void handleToggleCartSelect(item)}
                      >
                        <div
                          className="cart-row-check-wrap"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleCartSelect(item);
                          }}
                        >
                          {isBusy ? (
                            <Loader2 size={16} className="spin" style={{ color: '#0073cc' }} />
                          ) : (
                            <input
                              type="checkbox"
                              className="cart-row-checkbox"
                              checked={item.selectedForCheckout}
                              onChange={() => void handleToggleCartSelect(item)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`选择 ${item.title} 加入结算`}
                            />
                          )}
                        </div>

                        <div className="cart-row-thumb-col">
                          {item.coverUrl ? (
                            <img className="cart-row-thumb" src={item.coverUrl} alt={item.title} />
                          ) : (
                            <div className="cart-row-thumb cart-row-thumb-empty">{item.workId}</div>
                          )}
                          <span className="cart-row-type-tag">{workTypeLabel}</span>
                        </div>

                        <div className="cart-row-info">
                          <div className="cart-row-badges">
                            {item.discountRate > 0 && (
                              <span className="cart-row-discount">{item.discountRate}%OFF</span>
                            )}
                            <span
                              className={`cart-row-age ${item.siteId === 'home' ? 'safe' : 'r18'}`}
                            >
                              {item.siteId === 'home' ? '全年龄' : 'R18'}
                            </span>
                            {item.isTranslated && <span className="cart-row-lang">中文</span>}
                          </div>
                          <div
                            className="cart-row-title"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenStoreWork) onOpenStoreWork(item);
                              else window.dlsiteApi.openExternal(item.productUrl);
                            }}
                          >
                            {item.title}
                          </div>
                          <div className="cart-row-circle">{item.circleName || item.workId}</div>
                        </div>

                        <div className="cart-row-price-col">
                          <div className="cart-row-price-now">{current}</div>
                          {original && <div className="cart-row-price-old">{original}</div>}
                        </div>

                        <div className="cart-row-actions">
                          <button
                            type="button"
                            className="cart-row-del-btn"
                            disabled={removingId === item.workId}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRemove(e, item.workId, item.deleteUrl);
                            }}
                            title="移出购物车"
                          >
                            {removingId === item.workId ? (
                              <Loader2 size={15} className="spin" />
                            ) : (
                              <Trash2 size={15} />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right: DLsite-style Sticky Checkout Summary Card */}
              <aside className="cart-summary-col">
                <div className="cart-steps">
                  <div className="cart-step active">
                    <span className="cart-step-dot" />
                    <span>确认购物车</span>
                  </div>
                  <div className="cart-step-line" />
                  <div className="cart-step">
                    <span className="cart-step-dot" />
                    <span>确认购买内容</span>
                  </div>
                  <div className="cart-step-line" />
                  <div className="cart-step">
                    <span className="cart-step-dot" />
                    <span>完成</span>
                  </div>
                </div>

                <div className="cart-summary-card">
                  <div className="cart-summary-subtotal-row">
                    <span className="cart-summary-count">小计（{cartSummary.count}作）</span>
                    <div className="cart-summary-prices">
                      <span className="cart-summary-total">{cartSummary.currentText}</span>
                      {cartSummary.originalText && (
                        <span className="cart-summary-original">{cartSummary.originalText}</span>
                      )}
                    </div>
                  </div>

                  {cartSummary.bestCoupon && (
                    <div className="cart-summary-coupon-box">
                      <div className="cart-summary-coupon-head">有可以使用的优惠券</div>
                      <div className="cart-summary-coupon-name">{cartSummary.bestCoupon.title}</div>
                      <div className="cart-summary-coupon-sub">使用优惠券时预计</div>
                      <div className="cart-summary-coupon-price">
                        {cartSummary.bestCoupon.afterText}
                      </div>
                    </div>
                  )}

                  {cartSummary.count === 0 && (
                    <div className="cart-summary-empty-tip">
                      请在左侧勾选要购买的作品，选中的作品将同步进入 DLsite 购买结算。
                    </div>
                  )}

                  <button
                    type="button"
                    className="cart-checkout-btn"
                    disabled={cartSummary.count === 0 || togglingAll || togglingIds.size > 0}
                    onClick={startInAppCheckout}
                  >
                    前往购买手续
                  </button>
                </div>
              </aside>
            </div>
          )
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
                      disabled={removingId === item.workId}
                      onClick={(e) => void handleRemove(e, item.workId)}
                      title="取消收藏"
                    >
                      {removingId === item.workId ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <Trash2 size={13} />
                      )}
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
          </>
        )}
      </div>
    </div>
  );
}
