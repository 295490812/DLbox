import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, ShoppingCart, Star } from 'lucide-react';
import type { StoreWorkItem } from '../shared/types';

interface CollectionViewProps {
  kind: 'wishlist' | 'cart';
  onOpenLibraryWork: (workId: string) => void;
}

export default function CollectionView({ kind, onOpenLibraryWork }: CollectionViewProps) {
  const [items, setItems] = useState<StoreWorkItem[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data =
        kind === 'wishlist'
          ? await window.dlsiteApi.fetchWishlist()
          : await window.dlsiteApi.fetchCart();
      setItems(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [kind]);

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
            {kind === 'wishlist' ? <Star size={16} color="#e5a93c" /> : <ShoppingCart size={16} color="#66c0f4" />}
            <span>{kind === 'wishlist' ? '我的收藏' : '购物车'}</span>
            <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>({items.length})</span>
          </div>
          {kind === 'cart' && items.length > 0 && (
            <span style={{ fontSize: 13, color: '#beee11', fontWeight: 700 }}>
              合计：¥{totalPrice}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-secondary btn-sm" disabled={loading} onClick={load}>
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
        {loading && items.length === 0 ? (
          <div className="empty-state">
            <Loader2 size={32} className="spin" />
            <div>正在读取{kind === 'wishlist' ? '收藏列表' : '购物车'}...</div>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            {kind === 'wishlist' ? <Star size={34} /> : <ShoppingCart size={34} />}
            <div>{kind === 'wishlist' ? '收藏夹里暂时没有作品' : '购物车目前是空的'}</div>
          </div>
        ) : (
          <div className="store-grid">
            {items.map((item) => (
              <div
                key={item.workId}
                className="store-card"
                onClick={() => {
                  if (item.isOwned) onOpenLibraryWork(item.workId);
                  else window.dlsiteApi.openExternal(item.productUrl);
                }}
              >
                <div className="store-card-cover-wrap">
                  {item.coverUrl ? (
                    <img className="store-card-cover" src={item.coverUrl} alt={item.title} />
                  ) : (
                    <div className="store-card-cover" />
                  )}
                  {item.discountRate > 0 && (
                    <span className="store-discount-badge">-{item.discountRate}%</span>
                  )}
                  {item.isOwned && <span className="store-owned-badge">已在库中</span>}
                </div>
                <div className="store-card-body">
                  <div className="store-card-title" title={item.title}>
                    {item.title}
                  </div>
                  <div className="store-card-circle">{item.circleName || item.workId}</div>
                  <div className="store-card-footer">
                    <span className="store-card-id">{item.workId}</span>
                    <span className="store-card-price">
                      {item.price > 0 ? `¥${item.price}` : '免费'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
