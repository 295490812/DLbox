import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ListOrdered,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X
} from 'lucide-react';
import type { PlayTreeNode } from '../shared/types';
import {
  SCRIPT_REGEX_PRESETS,
  cleanSectionTitle,
  clearCustomScriptSections,
  decodeTextBuffer,
  extractTrackNumber,
  findMarkersByAutoDetect,
  findMarkersByRegex,
  inferRegexFromSample,
  loadCustomScriptSections,
  normalizeTrackMatchKey,
  saveCustomScriptSections,
  stripExt,
  type CustomScriptMarker
} from './scriptSections';

interface ScriptSectionEditorModalProps {
  workId: string;
  file: PlayTreeNode;
  playlist: PlayTreeNode[];
  initialRawText?: string;
  onClose: () => void;
  onSaved: (scriptPath: string) => void;
}

interface SelectionDraft {
  lineIndex: number;
  text: string;
}

function findLineIndexFromNode(node: Node | null): number | null {
  let cur: Node | null = node;
  while (cur) {
    if (cur instanceof HTMLElement && cur.dataset.lineIdx !== undefined) {
      const n = Number(cur.dataset.lineIdx);
      return Number.isFinite(n) ? n : null;
    }
    cur = cur.parentNode;
  }
  return null;
}

export const ScriptSectionEditorModal: React.FC<ScriptSectionEditorModalProps> = ({
  workId,
  file,
  playlist,
  initialRawText,
  onClose,
  onSaved
}) => {
  const [rawText, setRawText] = useState<string>(initialRawText || '');
  const [loading, setLoading] = useState<boolean>(!initialRawText);
  const [loadError, setLoadError] = useState<string>('');

  const [hasSavedCustom, setHasSavedCustom] = useState<boolean>(false);
  const [markers, setMarkers] = useState<CustomScriptMarker[]>([]);
  const [regexPattern, setRegexPattern] = useState<string>('');
  const [regexIgnoreCase, setRegexIgnoreCase] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchCursor, setSearchCursor] = useState<number>(0);
  const [flashLineIdx, setFlashLineIdx] = useState<number | null>(null);

  const linesScrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Load raw text if not pre-supplied
  useEffect(() => {
    if (initialRawText !== undefined && initialRawText !== '') {
      setRawText(initialRawText);
      setLoading(false);
      return;
    }
    if (!file.mediaUrl) {
      setLoadError('无法获取台本文件地址');
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    fetch(file.mediaUrl)
      .then((res) => res.arrayBuffer())
      .then((buf) => {
        if (!cancelled) setRawText(decodeTextBuffer(buf));
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '载入台本失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file.mediaUrl, initialRawText]);

  // Normalized lines of the script
  const lines = useMemo(() => {
    if (!rawText) return [] as string[];
    return rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  }, [rawText]);

  // Initialize markers from saved config or auto-detect once rawText is ready
  useEffect(() => {
    if (loading || !rawText) return;
    const saved = loadCustomScriptSections(workId, file.path);
    if (saved && saved.enabled && saved.markers.length > 0) {
      setHasSavedCustom(true);
      setMarkers(
        [...saved.markers].sort((a, b) => a.lineIndex - b.lineIndex)
      );
      setRegexPattern(saved.customRegex || '');
      setStatusMsg({
        kind: 'info',
        text: `已载入上次保存的 ${saved.markers.length} 个章节分段`
      });
    } else {
      setHasSavedCustom(false);
      const autoMarkers = findMarkersByAutoDetect(rawText, playlist);
      setMarkers(autoMarkers);
      if (autoMarkers.length > 0) {
        setStatusMsg({
          kind: 'info',
          text: `已自动预识别 ${autoMarkers.length} 个章节，可直接调整或保存`
        });
      } else {
        setStatusMsg({
          kind: 'info',
          text: '未自动识别到章节，可在左侧框选标题或用上方正则匹配'
        });
      }
    }
  }, [loading, rawText, workId, file.path]);

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const sortedMarkers = useMemo(
    () => [...markers].sort((a, b) => a.lineIndex - b.lineIndex),
    [markers]
  );

  const markerByLine = useMemo(() => {
    const map = new Map<number, { marker: CustomScriptMarker; order: number }>();
    sortedMarkers.forEach((m, idx) => {
      map.set(m.lineIndex, { marker: m, order: idx + 1 });
    });
    return map;
  }, [sortedMarkers]);

  // Search matches inside full text
  const searchMatchLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as number[];
    const matched: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        matched.push(i);
      }
    }
    return matched;
  }, [lines, searchQuery]);

  const scrollToLine = (lineIdx: number) => {
    const el = lineRefs.current[lineIdx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashLineIdx(lineIdx);
      window.setTimeout(() => {
        setFlashLineIdx((cur) => (cur === lineIdx ? null : cur));
      }, 1400);
    }
  };

  const jumpSearch = (delta: number) => {
    if (searchMatchLines.length === 0) return;
    const next = (searchCursor + delta + searchMatchLines.length) % searchMatchLines.length;
    setSearchCursor(next);
    scrollToLine(searchMatchLines[next]);
  };

  const addOrUpdateMarker = (lineIndex: number, title: string) => {
    const clean = cleanSectionTitle(title) || `第 ${lineIndex + 1} 行`;
    setMarkers((prev) => {
      const exists = prev.find((m) => m.lineIndex === lineIndex);
      if (exists) {
        return prev.map((m) =>
          m.lineIndex === lineIndex
            ? { ...m, title: clean, trackNum: extractTrackNumber(clean) }
            : m
        );
      }
      const next: CustomScriptMarker = {
        id: `m-${lineIndex}-${Date.now().toString(36)}`,
        lineIndex,
        title: clean,
        trackNum: extractTrackNumber(clean),
        boundTrackKey: null
      };
      return [...prev, next].sort((a, b) => a.lineIndex - b.lineIndex);
    });
  };

  const removeMarkerByLine = (lineIndex: number) => {
    setMarkers((prev) => prev.filter((m) => m.lineIndex !== lineIndex));
  };

  const toggleLineMarker = (lineIndex: number) => {
    if (markerByLine.has(lineIndex)) {
      removeMarkerByLine(lineIndex);
    } else {
      const lineText = lines[lineIndex]?.trim() || `第 ${lineIndex + 1} 行`;
      addOrUpdateMarker(lineIndex, lineText);
    }
  };

  const handleTextMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      setSelectionDraft(null);
      return;
    }
    const container = linesScrollRef.current;
    if (!container) return;
    if (
      !container.contains(sel.anchorNode) &&
      !container.contains(sel.focusNode)
    ) {
      return;
    }

    const rawSelected = sel.toString().trim();
    if (!rawSelected) {
      setSelectionDraft(null);
      return;
    }

    const aIdx = findLineIndexFromNode(sel.anchorNode);
    const fIdx = findLineIndexFromNode(sel.focusNode);
    let lineIndex: number | null = null;
    if (aIdx !== null && fIdx !== null) {
      lineIndex = Math.min(aIdx, fIdx);
    } else {
      lineIndex = aIdx ?? fIdx;
    }
    if (lineIndex === null) return;

    const firstNonEmpty =
      rawSelected
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean) || rawSelected;

    setSelectionDraft({
      lineIndex,
      text: firstNonEmpty.slice(0, 80)
    });
  };

  const handleRunRegex = (pattern: string, mode: 'replace' | 'append') => {
    const res = findMarkersByRegex(rawText, pattern, regexIgnoreCase);
    if (res.error) {
      setStatusMsg({ kind: 'error', text: res.error });
      return;
    }
    if (res.markers.length === 0) {
      setStatusMsg({ kind: 'error', text: '当前正则未匹配到任何行，请检查表达式' });
      return;
    }

    if (mode === 'replace') {
      setMarkers(res.markers);
      setStatusMsg({ kind: 'info', text: `正则已匹配 ${res.markers.length} 个章节起点` });
    } else {
      setMarkers((prev) => {
        const existingLines = new Set(prev.map((m) => m.lineIndex));
        const added = res.markers.filter((m) => !existingLines.has(m.lineIndex));
        setStatusMsg({
          kind: 'info',
          text: `追加匹配了 ${added.length} 个新章节（共 ${prev.length + added.length} 个）`
        });
        return [...prev, ...added].sort((a, b) => a.lineIndex - b.lineIndex);
      });
    }
  };

  const handleAutoDetect = () => {
    const autoMarkers = findMarkersByAutoDetect(rawText, playlist);
    if (autoMarkers.length === 0) {
      setStatusMsg({
        kind: 'error',
        text: '智能识别未找到明显章节标题，试试在左侧框选一个标题再用同格式匹配'
      });
      return;
    }
    setMarkers(autoMarkers);
    setStatusMsg({ kind: 'info', text: `智能识别到 ${autoMarkers.length} 个章节` });
  };

  const handleMatchSimilarFromSelection = () => {
    if (!selectionDraft) return;
    const inferred = inferRegexFromSample(selectionDraft.text);
    setRegexPattern(inferred);
    const res = findMarkersByRegex(rawText, inferred, regexIgnoreCase);
    if (res.error || res.markers.length === 0) {
      addOrUpdateMarker(selectionDraft.lineIndex, selectionDraft.text);
      setStatusMsg({
        kind: 'info',
        text: '未能泛化出同类标题，已单独将当前选中行设为章节起点'
      });
    } else {
      setMarkers(res.markers);
      setStatusMsg({
        kind: 'info',
        text: `已根据选中格式生成正则，匹配到 ${res.markers.length} 个章节`
      });
    }
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleBindSequentially = () => {
    if (playlist.length === 0 || sortedMarkers.length === 0) return;
    setMarkers(
      sortedMarkers.map((m, idx) => ({
        ...m,
        boundTrackKey: idx < playlist.length ? normalizeTrackMatchKey(playlist[idx].name) : null
      }))
    );
    setStatusMsg({
      kind: 'info',
      text: `已按顺序将前 ${Math.min(sortedMarkers.length, playlist.length)} 个章节依次绑定到音轨`
    });
  };

  const handleClearBindings = () => {
    setMarkers((prev) => prev.map((m) => ({ ...m, boundTrackKey: null })));
    setStatusMsg({ kind: 'info', text: '已重置为自动匹配音轨' });
  };

  const handleSave = () => {
    if (sortedMarkers.length === 0) {
      setStatusMsg({ kind: 'error', text: '请至少添加 1 个章节起点再保存（或点左下角恢复自动分段）' });
      return;
    }
    saveCustomScriptSections(workId, file.path, {
      enabled: true,
      customRegex: regexPattern.trim(),
      markers: sortedMarkers,
      updatedAt: Date.now()
    });
    onSaved(file.path);
    onClose();
  };

  const handleResetAuto = () => {
    clearCustomScriptSections(workId, file.path);
    onSaved(file.path);
    onClose();
  };

  const trackOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: Array<{ key: string; label: string }> = [];
    playlist.forEach((t, idx) => {
      const key = normalizeTrackMatchKey(t.name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      opts.push({
        key,
        label: `${String(idx + 1).padStart(2, '0')}. ${stripExt(t.name)}`
      });
    });
    return opts;
  }, [playlist]);

  return (
    <div
      className="sse-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sse-modal" role="dialog" aria-modal="true" aria-label="合集台本章节分段编辑">
        {/* Header */}
        <div className="sse-header">
          <div className="sse-header-left">
            <Scissors size={16} className="sse-header-icon" />
            <div className="sse-header-titles">
              <div className="sse-title">合集台本章节分段编辑</div>
              <div className="sse-subtitle" title={file.path}>
                {file.name} · 共 {lines.length} 行
              </div>
            </div>
          </div>
          <button type="button" className="sse-close-btn" onClick={onClose} title="关闭 (Esc)">
            <X size={16} />
          </button>
        </div>

        {/* Top Regex & Preset Toolbar */}
        <div className="sse-toolbar">
          <div className="sse-presets-row">
            <span className="sse-toolbar-label">快速识别：</span>
            <button
              type="button"
              className="sse-preset-chip sse-preset-smart"
              onClick={handleAutoDetect}
              disabled={loading}
              title="使用内置多规则（Track/第N话/括号编号/音轨名匹配）自动查找章节"
            >
              <Sparkles size={12} /> 智能默认
            </button>
            {SCRIPT_REGEX_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="sse-preset-chip"
                disabled={loading}
                title={preset.description}
                onClick={() => {
                  setRegexPattern(preset.pattern);
                  handleRunRegex(preset.pattern, 'replace');
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="sse-regex-row">
            <input
              type="text"
              className="sse-regex-input"
              value={regexPattern}
              onChange={(e) => setRegexPattern(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleRunRegex(regexPattern, 'replace');
                }
              }}
              placeholder="输入自定义正则（按行匹配），例如：^(?:Track|第)\s*\d+ 或 ^【.+】"
              disabled={loading}
            />
            <label className="sse-regex-flag" title="忽略字母大小写 (i)">
              <input
                type="checkbox"
                checked={regexIgnoreCase}
                onChange={(e) => setRegexIgnoreCase(e.target.checked)}
              />
              忽略大小写
            </label>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={loading || !regexPattern.trim()}
              onClick={() => handleRunRegex(regexPattern, 'replace')}
            >
              <Wand2 size={13} /> 正则匹配
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || !regexPattern.trim()}
              onClick={() => handleRunRegex(regexPattern, 'append')}
              title="保留现有章节，仅追加新匹配到的行"
            >
              <Plus size={13} /> 追加
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={loading || markers.length === 0}
              onClick={() => {
                setMarkers([]);
                setStatusMsg({ kind: 'info', text: '已清空所有章节标记' });
              }}
            >
              清空
            </button>
          </div>

          {statusMsg && (
            <div className={`sse-status-strip ${statusMsg.kind === 'error' ? 'error' : 'info'}`}>
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Main Two-Pane Body */}
        <div className="sse-body">
          {/* Left Pane: Full Text Preview & Mouse Selection */}
          <div className="sse-text-pane">
            <div className="sse-pane-header">
              <span className="sse-pane-hint">
                框选标题文字，或点击行号旁「+」设为章节起点
              </span>
              <div className="sse-search-box">
                <Search size={12} className="sse-search-icon" />
                <input
                  type="text"
                  className="sse-search-input"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchCursor(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      jumpSearch(e.shiftKey ? -1 : 1);
                    }
                  }}
                  placeholder="搜索台本..."
                />
                {searchQuery.trim() && (
                  <>
                    <span className="sse-search-count">
                      {searchMatchLines.length > 0
                        ? `${Math.min(searchCursor + 1, searchMatchLines.length)}/${searchMatchLines.length}`
                        : '0'}
                    </span>
                    <button
                      type="button"
                      className="sse-search-nav"
                      onClick={() => jumpSearch(-1)}
                      disabled={searchMatchLines.length === 0}
                      title="上一处"
                    >
                      <ChevronUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="sse-search-nav"
                      onClick={() => jumpSearch(1)}
                      disabled={searchMatchLines.length === 0}
                      title="下一处"
                    >
                      <ChevronDown size={12} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Floating Selection Action Bar */}
            {selectionDraft && (
              <div className="sse-selection-bar">
                <div className="sse-selection-preview" title={selectionDraft.text}>
                  已框选第 {selectionDraft.lineIndex + 1} 行：<strong>「{selectionDraft.text}」</strong>
                </div>
                <div className="sse-selection-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      addOrUpdateMarker(selectionDraft.lineIndex, selectionDraft.text);
                      setStatusMsg({
                        kind: 'info',
                        text: `已将第 ${selectionDraft.lineIndex + 1} 行设为章节起点「${selectionDraft.text}」`
                      });
                      setSelectionDraft(null);
                      window.getSelection()?.removeAllRanges();
                    }}
                  >
                    <Plus size={12} /> 设为章节起点
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleMatchSimilarFromSelection}
                    title="根据框选文字的格式自动生成正则并匹配全文同格式标题"
                  >
                    <Wand2 size={12} /> 同格式正则批量匹配
                  </button>
                  <button
                    type="button"
                    className="sse-selection-dismiss"
                    onClick={() => setSelectionDraft(null)}
                    title="取消"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            )}

            <div
              ref={linesScrollRef}
              className="sse-lines-scroll"
              onMouseUp={handleTextMouseUp}
            >
              {loading ? (
                <div className="sse-empty-state">正在读取台本内容...</div>
              ) : loadError ? (
                <div className="sse-empty-state sse-error-text">{loadError}</div>
              ) : lines.length === 0 ? (
                <div className="sse-empty-state">台本内容为空</div>
              ) : (
                lines.map((line, idx) => {
                  const markInfo = markerByLine.get(idx);
                  const isSearchHit =
                    searchQuery.trim().length > 0 &&
                    line.toLowerCase().includes(searchQuery.trim().toLowerCase());
                  const isFlashing = flashLineIdx === idx;
                  return (
                    <div
                      key={idx}
                      ref={(el) => {
                        lineRefs.current[idx] = el;
                      }}
                      data-line-idx={idx}
                      className={`sse-line ${markInfo ? 'is-marker' : ''} ${isSearchHit ? 'is-search-hit' : ''} ${isFlashing ? 'is-flash' : ''}`}
                    >
                      <span className="sse-line-no">{idx + 1}</span>
                      <button
                        type="button"
                        className={`sse-gutter-btn ${markInfo ? 'marked' : ''}`}
                        onClick={() => toggleLineMarker(idx)}
                        title={
                          markInfo
                            ? `取消第 ${markInfo.order} 节标记`
                            : '将此行设为章节起点'
                        }
                      >
                        {markInfo ? `§${markInfo.order}` : '+'}
                      </button>
                      <span className="sse-line-text">{line || '\u00A0'}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Chapter List & Track Binding */}
          <div className="sse-chapters-pane">
            <div className="sse-pane-header">
              <span className="sse-chapters-count">已标记章节 ({sortedMarkers.length})</span>
              {playlist.length > 0 && sortedMarkers.length > 0 && (
                <div className="sse-chapters-tools">
                  <button
                    type="button"
                    className="sse-mini-action"
                    onClick={handleBindSequentially}
                    title="按列表顺序依次绑定到当前音轨列表"
                  >
                    <ListOrdered size={12} /> 按序绑定音轨
                  </button>
                  <button
                    type="button"
                    className="sse-mini-action"
                    onClick={handleClearBindings}
                    title="全部恢复为自动匹配音轨"
                  >
                    自动
                  </button>
                </div>
              )}
            </div>

            <div className="sse-chapters-scroll">
              {sortedMarkers.length === 0 ? (
                <div className="sse-empty-state">
                  <div>还没有章节标记</div>
                  <div className="sse-empty-sub">
                    可以点上方「智能默认」/ 预设正则，或在左侧拖动鼠标框选任意一集的标题文字。
                  </div>
                </div>
              ) : (
                sortedMarkers.map((m, idx) => {
                  const nextLine =
                    idx + 1 < sortedMarkers.length ? sortedMarkers[idx + 1].lineIndex : lines.length;
                  const bodyLineCount = Math.max(0, nextLine - m.lineIndex - 1);
                  return (
                    <div key={m.id} className="sse-chapter-card">
                      <div className="sse-chapter-card-top">
                        <button
                          type="button"
                          className="sse-chapter-badge"
                          onClick={() => scrollToLine(m.lineIndex)}
                          title="点击跳转到台本对应行"
                        >
                          #{idx + 1} · 第 {m.lineIndex + 1} 行
                        </button>
                        <span className="sse-chapter-span">约 {bodyLineCount} 行</span>
                        <button
                          type="button"
                          className="sse-chapter-del"
                          onClick={() => removeMarkerByLine(m.lineIndex)}
                          title="删除此章节起点"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>

                      <input
                        type="text"
                        className="sse-chapter-title-input"
                        value={m.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMarkers((prev) =>
                            prev.map((item) =>
                              item.id === m.id
                                ? { ...item, title: val, trackNum: extractTrackNumber(val) }
                                : item
                            )
                          );
                        }}
                        placeholder="章节标题"
                      />

                      {trackOptions.length > 0 && (
                        <div className="sse-chapter-bind-row">
                          <span className="sse-chapter-bind-label">对应音轨：</span>
                          <select
                            className="sse-chapter-bind-select"
                            value={m.boundTrackKey || ''}
                            onChange={(e) => {
                              const val = e.target.value || null;
                              setMarkers((prev) =>
                                prev.map((item) =>
                                  item.id === m.id ? { ...item, boundTrackKey: val } : item
                                )
                              );
                            }}
                          >
                            <option value="">自动匹配音轨</option>
                            {trackOptions.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="sse-footer">
          <div className="sse-footer-left">
            {hasSavedCustom && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleResetAuto}
                title="清除自定义分段，恢复内置自动识别"
              >
                <RotateCcw size={13} /> 恢复自动分段
              </button>
            )}
          </div>
          <div className="sse-footer-right">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleSave}
              disabled={loading}
            >
              <Check size={13} /> 保存并应用分段 ({sortedMarkers.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
