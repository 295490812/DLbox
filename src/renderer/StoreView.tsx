import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Plus, RefreshCw, Search, Sparkles } from 'lucide-react';
import type { StoreFeedMode, StoreSite, StoreWorkItem } from '../shared/types';

interface StoreViewProps {
  onAddWork: (workId: string) => Promise<void>;
  onOpenLibraryWork: (workId: string) => void;
  onNotify: (msg: string) => void;
}

const MODE_LABELS: { id: StoreFeedMode; label: string }[] = [
  { id: 'ranking', label: '今日热销' },
  { id: 'new', label: '最新发售' },
  { id: 'sale', label: '特惠折扣' }
];

export default function StoreView({ onAddWork, onOpenLibraryWork, onNotify }: StoreViewProps) {
  const [site, setSite] = useState<StoreSite>('maniax');
  const [mode, setMode] = useState<StoreFeedMode>('ranking');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<StoreWorkItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedItem, setSelectedItem] = useState<StoreWorkItem | null>(null);
  const [addingId, setAddingId] = useState('');

  const loadFeed = async (targetSite: StoreSite, targetMode: StoreFeedMode, query?: string) => {
    setLoading(true);
    setError('');
    try {
      const list = await window.dlsiteApi.fetchStoreFeed(targetSite, targetMode, query);
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed(site, mode, mode === 'search' ? activeQuery : undefined);
  }, [site, mode, activeQuery]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      setMode('ranking');
      setActiveQuery('');
      return;
    }
    setMode('search');
    setActiveQuery(q);
  };

  const handleAdd = async (workId: string) => {
    setAddingId(workId);
    try {
      await onAddWork(workId);
      setItems((prev) => prev.map((it) => (it.workId === workId ? { ...it, isOwned: true } : it)));
      if (selectedItem?.workId === workId) {
        setSelectedItem({ ...selectedItem, isOwned: true });
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err));
    } finally {
      setAddingId('');
    }
  };

  return (
    <div className="native-feed-page">
      <div className="native-subbar">
        <div className="native-subbar-left">
          <div className="seg-group">
            <button
              className={`seg-btn ${site === 'maniax' ? 'active' : ''}`}
              onClick={() => setSite('maniax')}
            >
              同人 (R18)
            </button>
            <button
              className={`seg-btn ${site === 'home' ? 'active' : ''}`}
              onClick={() => setSite('home')}
            >
              全年龄
            </button>
          </div>

          <div className="seg-group">
            {MODE_LABELS.map((m) => (
              <button
                key={m.id}
                className={`seg-btn ${mode === m.id ? 'active' : ''}`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <form className="native-search-form" onSubmit={handleSearch}>
          <Search size={14} className="native-search-icon" />
          <input
            className="native-search-input"
            placeholder="搜索 DLsite 作品名 / 社团 / 标签..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={() => loadFeed(site, mode, mode === 'search' ? activeQuery : undefined)}
            title="刷新"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
          </button>
        </form>
      </div>

      <div className="native-feed-content">
        {loading && items.length === 0 ? (
          <div className="empty-state">
            <Loader2 size={32} className="spin" />
            <div>正在加载 DLsite 商店数据...</div>
          </div>
        ) : error ? (
          <div className="empty-state">
            <div style={{ color: '#ff8a8a' }}>{error}</div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => loadFeed(site, mode, mode === 'search' ? activeQuery : undefined)}
            >
              重试
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <Sparkles size={32} />
            <div>没有找到匹配的作品</div>
          </div>
        ) : (
          <div className="store-grid">
            {items.map((item) => (
              <div
                key={item.workId}
                className="store-card"
                onClick={() => setSelectedItem(item)}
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

      {/* Native Store Work Detail Modal */}
      {selectedItem && (
        <div className="modal-backdrop" onClick={() => setSelectedItem(null)}>
          <div className="store-detail-modal" onClick={(e) => e.stopPropagation()}>
            <div className="store-detail-top">
              {selectedItem.coverUrl && (
                <img
                  className="store-detail-cover"
                  src={selectedItem.coverUrl}
                  alt={selectedItem.title}
                />
              )}
              <div className="store-detail-meta">
                <div className="hero-id-row">
                  <span className="type-pill">{selectedItem.dlsiteTypeCode || selectedItem.workType}</span>
                  <span>{selectedItem.workId}</span>
                  {selectedItem.discountRate > 0 && (
                    <span className="update-pill">-{selectedItem.discountRate}% OFF</span>
                  )}
                </div>
                <h2 className="store-detail-title">{selectedItem.title}</h2>
                <div className="hero-circle">社团：{selectedItem.circleName || '未知'}</div>
                <div className="store-detail-price">
                  {selectedItem.price > 0 ? `¥${selectedItem.price}` : '免费'}
                  {selectedItem.discountRate > 0 && (
                    <span className="store-detail-orig-price">¥{selectedItem.officialPrice}</span>
                  )}
                </div>
                <div className="tag-list">
                  {selectedItem.tags.slice(0, 10).map((t) => (
                    <span className="tag" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {selectedItem.summary && <p className="store-detail-summary">{selectedItem.summary}</p>}

            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => window.dlsiteApi.openExternal(selectedItem.productUrl)}
              >
                <ExternalLink size={14} /> 在浏览器中打开购买页
              </button>
              {selectedItem.isOwned ? (
                <button
                  className="btn btn-play"
                  style={{ minWidth: 120, padding: '8px 18px', fontSize: 13 }}
                  onClick={() => {
                    const id = selectedItem.workId;
                    setSelectedItem(null);
                    onOpenLibraryWork(id);
                  }}
                >
                  在库中查看
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  disabled={addingId === selectedItem.workId}
                  onClick={() => handleAdd(selectedItem.workId)}
                >
                  <Plus size={14} /> {addingId === selectedItem.workId ? '正在加入...' : '加入我的库'}
                </button>
              )}
              <button className="btn btn-secondary" onClick={() => setSelectedItem(null)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
