import React, { useEffect, useState } from 'react';
import { ExternalLink, Heart, Loader2, RefreshCw, Search, Users } from 'lucide-react';
import type { CienFeedMode, CienItem } from '../shared/types';

interface CienViewProps {
  r18Enabled: boolean;
}

export default function CienView({ r18Enabled }: CienViewProps) {
  const [mode, setMode] = useState<CienFeedMode>('following');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<CienItem[]>([]);
  const [connected, setConnected] = useState(true);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const loadCien = async (targetMode: CienFeedMode, query?: string) => {
    setLoading(true);
    try {
      const res = await window.dlsiteApi.fetchCienFeed(targetMode, query);
      setConnected(res.connected);
      setItems(res.items);
      setMessage(res.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCien(mode, mode === 'search' ? activeQuery : undefined);
  }, [r18Enabled, mode, activeQuery]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      setMode('following');
      setActiveQuery('');
      return;
    }
    setMode('search');
    setActiveQuery(q);
  };

  return (
    <div className="native-feed-page">
      <div className="native-subbar">
        <div className="native-subbar-left">
          <div className="seg-group">
            <button
              className={`seg-btn ${mode === 'following' ? 'active' : ''}`}
              onClick={() => setMode('following')}
            >
              <Heart size={13} /> 我的关注
            </button>
            <button
              className={`seg-btn ${mode === 'ranking' ? 'active' : ''}`}
              onClick={() => setMode('ranking')}
            >
              <Users size={13} /> 热门创作者
            </button>
          </div>
          {message && <span className="cien-status-hint">{message}</span>}
        </div>

        <form className="native-search-form" onSubmit={handleSearch}>
          <Search size={14} className="native-search-icon" />
          <input
            className="native-search-input"
            placeholder="搜索 Ci-en 创作者..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={() => loadCien(mode, mode === 'search' ? activeQuery : undefined)}
            title="刷新"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              window.dlsiteApi.openExternal(r18Enabled ? 'https://ci-en.dlsite.com/' : 'https://ci-en.net/')
            }
            title="在浏览器打开 Ci-en"
          >
            <ExternalLink size={13} />
          </button>
        </form>
      </div>

      <div className="native-feed-content">
        {loading && items.length === 0 ? (
          <div className="empty-state">
            <Loader2 size={32} className="spin" />
            <div>正在通过 DLsite 账号连接 Ci-en...</div>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <Heart size={34} />
            <div>{connected ? '当前列表暂无 Ci-en 动态或关注创作者' : '未连接到 Ci-en 登录态'}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => loadCien(mode, mode === 'search' ? activeQuery : undefined)}
              >
                重新连接刷新
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setMode('ranking')}
              >
                查看热门创作者
              </button>
            </div>
          </div>
        ) : (
          <div className="store-grid">
            {items.map((item) => (
              <div
                key={item.id + item.url}
                className="store-card"
                onClick={() => window.dlsiteApi.openExternal(item.url)}
              >
                <div className="store-card-cover-wrap">
                  {item.coverUrl ? (
                    <img className="store-card-cover" src={item.coverUrl} alt={item.title} />
                  ) : (
                    <div className="store-card-cover cien-placeholder">Ci-en</div>
                  )}
                  <span className="store-owned-badge" style={{ background: 'rgba(26, 159, 255, 0.85)' }}>
                    {item.kind === 'article' ? '动态文章' : '创作者'}
                  </span>
                </div>
                <div className="store-card-body">
                  <div className="store-card-title" title={item.title}>
                    {item.title}
                  </div>
                  {item.excerpt && <div className="store-card-circle">{item.excerpt}</div>}
                  <div className="store-card-footer">
                    <span className="store-card-id">{item.publishedAt || 'Ci-en'}</span>
                    <span style={{ color: '#66c0f4', fontSize: 12 }}>查看 →</span>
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
