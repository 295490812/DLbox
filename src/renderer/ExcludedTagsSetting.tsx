import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Loader2, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import type { AppLocale, ExcludedTagEntry, StoreGenreGroup, StoreSite } from '../shared/types';
import { normalizeExcludedTags, normalizeGenreId } from '../shared/tagFilter';

// Extra search keywords & friendly hints for DLsite genre IDs whose list label
// differs from the product detail label (e.g. ID 302 is "寝取" in genre/list but "NTR(黄毛视角)" on works)
const GENRE_SEARCH_ALIASES: Record<string, { keywords: string; hint?: string }> = {
  '302': { keywords: 'ntr 寝取り 黄毛 绿帽', hint: 'NTR(黄毛视角)' },
  '48': { keywords: 'ntr 寝取られ 苦主 绿帽' },
  '529': { keywords: 'ntr 寝取 绿帽' },
  '530': { keywords: 'ntr 逆寝取 逆ntr' },
  '440': { keywords: '出轨 浮気 ntr' }
};

interface ExcludedTagsSettingProps {
  excludedTags: ExcludedTagEntry[];
  r18Enabled: boolean;
  locale: AppLocale;
  onChange: (next: ExcludedTagEntry[]) => void;
  onNotify?: (msg: string) => void;
}

export default function ExcludedTagsSetting({
  excludedTags,
  r18Enabled,
  locale,
  onChange,
  onNotify
}: ExcludedTagsSettingProps) {
  const [inputVal, setInputVal] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [genreGroups, setGenreGroups] = useState<StoreGenreGroup[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);
  const [genreError, setGenreError] = useState('');
  const [loadedKey, setLoadedKey] = useState('');
  const [genreSearch, setGenreSearch] = useState('');
  const [draftOfficialIds, setDraftOfficialIds] = useState<string[]>([]);

  const site: StoreSite = r18Enabled ? 'maniax' : 'home';
  const currentKey = `${site}:${locale}`;

  const genreById = useMemo(() => {
    const map = new Map<string, string>();
    for (const grp of genreGroups) {
      for (const item of grp.items) {
        map.set(item.id, item.name);
      }
    }
    return map;
  }, [genreGroups]);

  const genreIdByNormName = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const grp of genreGroups) {
      for (const item of grp.items) {
        const key = item.name.normalize('NFKC').replace(/[\s\u3000]+/g, '').toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, { id: item.id, name: item.name });
        }
      }
    }
    return map;
  }, [genreGroups]);

  const loadGenres = async (force = false) => {
    if (!force && loadedKey === currentKey && genreGroups.length > 0) return;
    setGenreLoading(true);
    setGenreError('');
    try {
      const groups = await window.dlsiteApi.fetchGenreList(site);
      setGenreGroups(groups);
      setLoadedKey(currentKey);
    } catch (err) {
      setGenreError(err instanceof Error ? err.message : '加载分类列表失败');
    } finally {
      setGenreLoading(false);
    }
  };

  const openPicker = () => {
    const selectedIds = excludedTags
      .map((t) => t.id)
      .filter((id): id is string => Boolean(id));
    setDraftOfficialIds(selectedIds);
    setGenreSearch('');
    setPickerOpen(true);
    void loadGenres(false);
  };

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  const filteredGenreGroups = useMemo(() => {
    const q = genreSearch.trim().toLowerCase();
    if (!q) return genreGroups;
    return genreGroups
      .map((grp) => {
        if (grp.title.toLowerCase().includes(q)) return grp;
        const matched = grp.items.filter((item) => {
          const alias = GENRE_SEARCH_ALIASES[normalizeGenreId(item.id)];
          return (
            item.name.toLowerCase().includes(q) ||
            item.id.includes(q) ||
            Boolean(alias?.keywords.toLowerCase().includes(q))
          );
        });
        return { ...grp, items: matched };
      })
      .filter((grp) => grp.items.length > 0);
  }, [genreGroups, genreSearch]);

  const handleAddCustom = () => {
    const parts = inputVal
      .split(/[,，、;；\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    const additions: ExcludedTagEntry[] = parts.map((raw) => {
      const normKey = raw.normalize('NFKC').replace(/[\s\u3000]+/g, '').toLowerCase();
      const official = genreIdByNormName.get(normKey);
      return official ? { id: official.id, name: official.name } : { name: raw };
    });

    const next = normalizeExcludedTags([...excludedTags, ...additions]);
    setInputVal('');
    if (next.length === excludedTags.length) {
      onNotify?.('该排除标签已在列表中');
      return;
    }
    onChange(next);
    onNotify?.(`已添加 ${next.length - excludedTags.length} 个排除标签`);
  };

  const handleRemove = (target: ExcludedTagEntry) => {
    const next = excludedTags.filter((item) => {
      if (target.id && item.id) return item.id !== target.id;
      return item.name !== target.name || item.id !== target.id;
    });
    onChange(next);
  };

  const handleClearAll = () => {
    if (excludedTags.length === 0) return;
    onChange([]);
    onNotify?.('已清空所有排除标签');
  };

  const toggleDraftId = (id: string) => {
    setDraftOfficialIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleApplyPicker = () => {
    const customOnly = excludedTags.filter((t) => !t.id);
    const prevNameById = new Map<string, string>();
    for (const t of excludedTags) {
      if (t.id) prevNameById.set(t.id, t.name);
    }
    const pickedOfficial: ExcludedTagEntry[] = draftOfficialIds.map((id) => ({
      id,
      name: genreById.get(id) || prevNameById.get(id) || id
    }));
    const next = normalizeExcludedTags([...pickedOfficial, ...customOnly]);
    onChange(next);
    setPickerOpen(false);
    onNotify?.(
      next.length > 0 ? `已保存排除标签（共 ${next.length} 个）` : '已清空官方排除标签'
    );
  };

  return (
    <div className="card">
      <div className="excl-tag-card-head">
        <h3 className="card-title" style={{ marginBottom: 0 }}>
          <Ban size={16} /> 排除标签
          {excludedTags.length > 0 && (
            <span className="excl-tag-count-badge">已排除 {excludedTags.length}</span>
          )}
        </h3>
        {excludedTags.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm excl-tag-clear-btn"
            onClick={handleClearAll}
          >
            <Trash2 size={13} /> 清空全部
          </button>
        )}
      </div>

      <p className="excl-tag-desc">
        包含以下任意标签的作品将在商店首页、榜单、搜索、促销活动、社团/系列、发售预告及发售日历中自动隐藏；从 DLsite 分类列表选择后，切换界面语言也会持续生效。
      </p>

      <div className="form-group">
        <div className="input-row excl-tag-input-row">
          <input
            className="text-input"
            placeholder="输入要排除的标签名（多个可用逗号分隔，如 NTR, 触手）"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustom();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!inputVal.trim()}
            onClick={handleAddCustom}
          >
            <Plus size={14} /> 添加
          </button>
          <button type="button" className="btn btn-primary" onClick={openPicker}>
            <Tag size={14} /> 从 DLsite 分类选择
          </button>
        </div>
      </div>

      {excludedTags.length > 0 ? (
        <div className="excl-tag-chip-list">
          {excludedTags.map((tag) => {
            const displayName = (tag.id && genreById.get(tag.id)) || tag.name;
            return (
              <span
                key={tag.id ? `id:${tag.id}` : `name:${tag.name}`}
                className={`excl-tag-chip ${tag.id ? 'official' : 'custom'}`}
                title={tag.id ? `DLsite 分类 ID: ${tag.id}（跨语言生效）` : '自定义关键词排除标签'}
              >
                <span className="excl-tag-chip-text">{displayName}</span>
                <button
                  type="button"
                  className="excl-tag-chip-remove"
                  onClick={() => handleRemove(tag)}
                  aria-label={`移除排除标签 ${displayName}`}
                  title="点击移除"
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <div className="excl-tag-empty-hint">
          暂未设置排除标签，可直接输入标签名或从 DLsite 官方分类中勾选。
        </div>
      )}

      {pickerOpen && (
        <div
          className="excl-picker-overlay"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="excl-picker-modal"
            role="dialog"
            aria-modal="true"
            aria-label="选择排除标签"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="excl-picker-head">
              <div className="excl-picker-title-row">
                <div className="excl-picker-title">
                  <Ban size={16} color="#dc2626" />
                  <span>从 DLsite 分类选择排除标签</span>
                  {draftOfficialIds.length > 0 && (
                    <span className="excl-tag-count-badge">
                      已选 {draftOfficialIds.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="excl-picker-close"
                  onClick={() => setPickerOpen(false)}
                  title="关闭 (Esc)"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="excl-picker-search-wrap">
                <Search size={14} className="excl-picker-search-icon" />
                <input
                  type="text"
                  className="excl-picker-search-input"
                  placeholder="搜索标签名称或分类分组..."
                  value={genreSearch}
                  onChange={(e) => setGenreSearch(e.target.value)}
                  autoFocus
                />
                {genreSearch && (
                  <button
                    type="button"
                    className="excl-picker-search-clear"
                    onClick={() => setGenreSearch('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="excl-picker-body">
              {genreLoading ? (
                <div className="excl-picker-state">
                  <Loader2 size={20} className="spin" />
                  <span>正在从 DLsite 加载分类标签列表...</span>
                </div>
              ) : genreError ? (
                <div className="excl-picker-state">
                  <span>{genreError}</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void loadGenres(true)}
                  >
                    重试
                  </button>
                </div>
              ) : filteredGenreGroups.length === 0 ? (
                <div className="excl-picker-state">
                  <span>
                    {genreSearch.trim()
                      ? `未找到匹配「${genreSearch.trim()}」的分类标签`
                      : '暂无分类标签数据'}
                  </span>
                </div>
              ) : (
                <div className="excl-picker-groups">
                  {filteredGenreGroups.map((grp) => (
                    <section key={grp.title} className="excl-picker-group">
                      <h4 className="excl-picker-group-title">{grp.title}</h4>
                      <div className="excl-picker-grid">
                        {grp.items.map((item) => {
                          const checked = draftOfficialIds.includes(item.id);
                          const aliasHint = GENRE_SEARCH_ALIASES[normalizeGenreId(item.id)]?.hint;
                          const displayLabel =
                            aliasHint && !item.name.toLowerCase().includes('ntr')
                              ? `${item.name} / ${aliasHint}`
                              : item.name;
                          return (
                            <label
                              key={item.id}
                              className={`excl-picker-item ${checked ? 'checked' : ''}`}
                              title={displayLabel}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDraftId(item.id)}
                              />
                              <span className="excl-picker-item-name">{displayLabel}</span>
                            </label>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>

            <div className="excl-picker-footer">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={draftOfficialIds.length === 0}
                onClick={() => setDraftOfficialIds([])}
              >
                清空已选
              </button>
              <div className="excl-picker-footer-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleApplyPicker}
                >
                  保存排除标签
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPickerOpen(false)}
                >
                  取消
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
