import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ExternalLink,
  FileAudio,
  Folder,
  ListMusic,
  MoreHorizontal,
  Music2,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import type { PlaySyncedPlaylist, PlayTreeNode, WorkRecord } from '../shared/types';
import { useGlobalAudio } from './AudioPlayerContext';

interface PlaylistPopoverProps {
  open: boolean;
  onClose: () => void;
  playlists: PlaySyncedPlaylist[];
  onPlaylistsChange: (next: PlaySyncedPlaylist[]) => void;
  works: WorkRecord[];
  worksById: Map<string, WorkRecord>;
  syncing: boolean;
  onSync: () => Promise<void>;
  onJumpToWork: (workId: string) => void;
  showToast: (msg: string) => void;
  externalPickRequest?: { playlistId: string; work: WorkRecord } | null;
  onClearExternalPick?: () => void;
}

type PopoverView =
  | { kind: 'list' }
  | { kind: 'detail'; playlistId: string };

type PickerModalState =
  | { kind: 'works'; playlistId: string }
  | { kind: 'tree'; playlistId: string; work: WorkRecord; directEntry?: boolean }
  | null;

type AddWorkFilter = 'all' | 'voice' | 'video' | 'comic' | 'game';

function countAudiosInNode(node: PlayTreeNode): number {
  if (node.type === 'file') {
    return node.mediaKind === 'audio' ? 1 : 0;
  }
  let sum = 0;
  for (const child of node.children || []) {
    sum += countAudiosInNode(child);
  }
  return sum;
}

function getTreeChildrenAtPath(tree: PlayTreeNode[], trail: string[]): PlayTreeNode[] {
  let current = tree;
  for (const folderName of trail) {
    const found = current.find((n) => n.type === 'folder' && n.name === folderName);
    if (!found || !found.children) return [];
    current = found.children;
  }
  // Keep folders that contain audio files + audio files directly in this folder
  const folders = current
    .filter((n) => n.type === 'folder' && countAudiosInNode(n) > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
  const audios = current
    .filter((n) => n.type === 'file' && n.mediaKind === 'audio')
    .sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
  return [...folders, ...audios];
}

function normSrcKey(s: string): string {
  return String(s || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .toLowerCase();
}

function stripExt(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

function getAudioFormatLabel(name: string): string {
  const ext = name.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toUpperCase();
  return ext ? `${ext}音频` : '音频';
}

function formatTrackDuration(sec?: number): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function computeNextAutoPlaylistName(playlists: PlaySyncedPlaylist[]): string {
  const usedNames = new Set(playlists.map((p) => p.title.trim()));
  for (let n = 1; n <= 9999; n++) {
    const candidate = `播放列表 ${n}`;
    if (!usedNames.has(candidate)) {
      return candidate;
    }
  }
  return `播放列表 ${playlists.length + 1}`;
}

export function PlaylistPopover({
  open,
  onClose,
  playlists,
  onPlaylistsChange,
  works,
  worksById,
  syncing,
  onSync,
  onJumpToWork,
  showToast,
  externalPickRequest,
  onClearExternalPick
}: PlaylistPopoverProps) {
  const globalAudio = useGlobalAudio();
  const [view, setView] = useState<PopoverView>({ kind: 'list' });
  const [pickerModal, setPickerModal] = useState<PickerModalState>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [rowCtxMenu, setRowCtxMenu] = useState<{
    x: number;
    y: number;
    playlist: PlaySyncedPlaylist;
  } | null>(null);
  const [sheet, setSheet] = useState<
    | { kind: 'rename'; remoteId: string; value: string }
    | { kind: 'delete'; remoteId: string; title: string }
    | null
  >(null);
  const [submitting, setSubmitting] = useState(false);

  // Picker modal states
  const [addFilter, setAddFilter] = useState<AddWorkFilter>('all');
  const [addSearch, setAddSearch] = useState('');
  const [workTreeLoading, setWorkTreeLoading] = useState(false);
  const [workTreeError, setWorkTreeError] = useState('');
  const [workTree, setWorkTree] = useState<PlayTreeNode[]>([]);
  const [folderTrail, setFolderTrail] = useState<string[]>([]);
  const [initialTrailDepth, setInitialTrailDepth] = useState(0);
  const [addingTrackKey, setAddingTrackKey] = useState<string | null>(null);
  const [batchAdding, setBatchAdding] = useState(false);

  const activePlaylist = useMemo(() => {
    const targetId = pickerModal?.playlistId || (view.kind === 'detail' ? view.playlistId : '');
    if (!targetId) return null;
    return playlists.find((p) => p.id === targetId) || null;
  }, [view, pickerModal, playlists]);

  const filteredAddWorks = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return works.filter((w) => {
      if (!w.isOwned && w.libraryCategory === 'local') return false;
      if (addFilter !== 'all' && w.workType !== addFilter) return false;
      if (q) {
        return (
          w.title.toLowerCase().includes(q) ||
          w.workId.toLowerCase().includes(q) ||
          w.circleName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [works, addFilter, addSearch]);

  const currentTreeNodes = useMemo(
    () => getTreeChildrenAtPath(workTree, folderTrail),
    [workTree, folderTrail]
  );

  const openWorkTreePicker = async (playlistId: string, work: WorkRecord, directEntry = false) => {
    setPickerModal({ kind: 'tree', playlistId, work, directEntry });
    setWorkTree([]);
    setFolderTrail([]);
    setInitialTrailDepth(0);
    setWorkTreeError('');
    setWorkTreeLoading(true);
    try {
      const res = await window.dlsiteApi.fetchPlayWorkContent(work.workId);
      if (!res.ok) {
        setWorkTreeError(res.message || '无法加载该作品的音频目录');
      } else {
        // Auto-descend if root only has a single wrapper folder
        const rootNodes = res.tree;
        const autoTrail: string[] = [];
        while (true) {
          const visible = getTreeChildrenAtPath(res.tree, autoTrail);
          if (visible.length === 1 && visible[0].type === 'folder') {
            autoTrail.push(visible[0].name);
          } else {
            break;
          }
        }
        const totalAudios = res.tree.reduce((acc, n) => acc + countAudiosInNode(n), 0);
        setWorkTree(rootNodes);
        setFolderTrail(autoTrail);
        setInitialTrailDepth(autoTrail.length);
        if (totalAudios === 0) {
          setWorkTreeError('该作品中没有可添加的音频文件');
        }
      }
    } catch (err) {
      setWorkTreeError(err instanceof Error ? err.message : '加载音频失败');
    } finally {
      setWorkTreeLoading(false);
    }
  };

  useEffect(() => {
    if (!externalPickRequest) return;
    void openWorkTreePicker(externalPickRequest.playlistId, externalPickRequest.work, true);
    onClearExternalPick?.();
  }, [externalPickRequest]);

  useEffect(() => {
    if (!pickerModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickerModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerModal]);

  if (!open && !pickerModal) return null;

  const getPlaylistCover = (pl: PlaySyncedPlaylist): string => {
    for (const tr of pl.tracks) {
      const w = worksById.get(tr.workId.toUpperCase());
      if (w?.coverUrl) return w.coverUrl;
    }
    return '';
  };

  const handleQuickCreatePlaylist = async () => {
    if (submitting) return;
    const autoTitle = computeNextAutoPlaylistName(playlists);
    setSubmitting(true);
    try {
      const res = await window.dlsiteApi.createPlayPlaylist(autoTitle);
      if (res.ok) {
        onPlaylistsChange(res.playlists);
        if (res.playlistId) {
          setView({ kind: 'detail', playlistId: res.playlistId });
        }
        showToast(`已创建「${autoTitle}」`);
      } else {
        showToast(res.message || '创建失败');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddAllCurrentAudios = async (pl: PlaySyncedPlaylist, work: WorkRecord) => {
    if (batchAdding || addingTrackKey) return;
    const audioNodes = currentTreeNodes.filter((n) => n.type === 'file' && n.mediaKind === 'audio');
    if (audioNodes.length === 0) return;
    setBatchAdding(true);
    let latest = playlists;
    let added = 0;
    try {
      const existingSet = new Set(
        pl.tracks
          .filter((t) => t.workId.toUpperCase() === work.workId.toUpperCase())
          .map((t) => normSrcKey(t.src))
      );
      for (const node of audioNodes) {
        const key = normSrcKey(node.path);
        if (existingSet.has(key)) continue;
        const src = node.path.startsWith('/') ? node.path : `/${node.path}`;
        const res = await window.dlsiteApi.addTrackToPlayPlaylist(pl.remoteId, work.workId, src);
        if (res.ok) {
          latest = res.playlists;
          onPlaylistsChange(latest);
          existingSet.add(key);
          added += 1;
        }
      }
      if (added > 0) {
        showToast(`已添加 ${added} 首曲目到「${pl.title}」`);
      } else {
        showToast('当前目录曲目均已在播放列表中');
      }
    } finally {
      setBatchAdding(false);
    }
  };

  const handleRenameSubmit = async () => {
    if (!sheet || sheet.kind !== 'rename' || submitting) return;
    const title = sheet.value.trim();
    if (!title) {
      showToast('名称不能为空');
      return;
    }
    setSubmitting(true);
    try {
      const res = await window.dlsiteApi.renamePlayPlaylist(sheet.remoteId, title);
      if (res.ok) {
        onPlaylistsChange(res.playlists);
        setSheet(null);
        showToast(`已重命名为「${title}」`);
      } else {
        showToast(res.message || '重命名失败');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePlaylistDirect = async (pl: PlaySyncedPlaylist) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await window.dlsiteApi.deletePlayPlaylist(pl.remoteId);
      if (res.ok) {
        onPlaylistsChange(res.playlists);
        if (view.kind === 'detail' && view.playlistId === pl.id) {
          setView({ kind: 'list' });
        }
        showToast(`已删除「${pl.title}」`);
      } else {
        showToast(res.message || '删除失败');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!sheet || sheet.kind !== 'delete' || submitting) return;
    setSubmitting(true);
    try {
      const res = await window.dlsiteApi.deletePlayPlaylist(sheet.remoteId);
      if (res.ok) {
        onPlaylistsChange(res.playlists);
        setSheet(null);
        setView({ kind: 'list' });
        showToast(`已删除「${sheet.title}」`);
      } else {
        showToast(res.message || '删除失败');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddAudioNode = async (pl: PlaySyncedPlaylist, work: WorkRecord, node: PlayTreeNode) => {
    if (addingTrackKey) return;
    const src = node.path.startsWith('/') ? node.path : `/${node.path}`;
    const key = `${work.workId}:${src}`;
    setAddingTrackKey(key);
    try {
      const res = await window.dlsiteApi.addTrackToPlayPlaylist(pl.remoteId, work.workId, src);
      if (res.ok) {
        onPlaylistsChange(res.playlists);
      } else {
        showToast(res.message || '添加曲目失败');
      }
    } finally {
      setAddingTrackKey(null);
    }
  };

  const handleRemoveTrack = async (pl: PlaySyncedPlaylist, idx: number) => {
    const res = await window.dlsiteApi.removeTrackFromPlayPlaylist(pl.remoteId, idx);
    if (res.ok) {
      onPlaylistsChange(res.playlists);
    } else {
      showToast(res.message || '移除曲目失败');
    }
  };

  return (
    <>
      {open && (
        <>
          <div
            className="pl-pop-backdrop"
            onClick={() => {
              if (rowCtxMenu) {
                setRowCtxMenu(null);
                return;
              }
              if (!pickerModal) onClose();
            }}
          />
          <div
            className="pl-pop-card"
            onClick={(e) => {
              e.stopPropagation();
              if (moreMenuOpen) setMoreMenuOpen(false);
              if (rowCtxMenu) setRowCtxMenu(null);
            }}
          >
        {/* View 1: Playlist Index */}
        {view.kind === 'list' && (
          <>
            <div className="pl-pop-header">
              <div className="pl-pop-header-left">
                <ListMusic size={16} />
                <span className="pl-pop-header-title">播放列表</span>
              </div>
              <div className="pl-pop-header-right">
                <button
                  type="button"
                  className="pl-pop-icon-btn"
                  title="同步播放列表"
                  disabled={syncing}
                  onClick={() => void onSync()}
                >
                  <RefreshCw size={14} className={syncing ? 'spin' : ''} />
                </button>
                <button type="button" className="pl-pop-icon-btn" title="关闭" onClick={onClose}>
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="pl-pop-body">
              {playlists.length === 0 ? (
                <div className="pl-pop-empty">
                  <Music2 size={32} />
                  <span>暂无播放列表</span>
                </div>
              ) : (
                <div className="pl-pop-list">
                  {playlists.map((pl) => {
                    const cover = getPlaylistCover(pl);
                    const isPlayingPl = globalAudio.activeSyncedPlaylist?.playlistId === pl.id;
                    return (
                      <div
                        key={pl.id}
                        className={`pl-pop-row ${isPlayingPl ? 'is-playing' : ''}`}
                        onClick={() => setView({ kind: 'detail', playlistId: pl.id })}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const menuW = 152;
                          const menuH = pl.tracks.length > 0 ? 114 : 80;
                          const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuW - 8));
                          const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuH - 8));
                          setRowCtxMenu({ x, y, playlist: pl });
                        }}
                      >
                        {cover ? (
                          <img className="pl-pop-row-cover" src={cover} alt="" loading="lazy" />
                        ) : (
                          <div className="pl-pop-row-cover is-empty">
                            <Music2 size={20} />
                          </div>
                        )}
                        <div className="pl-pop-row-meta">
                          <div className="pl-pop-row-title" title={pl.title}>
                            {pl.title}
                          </div>
                          <div className="pl-pop-row-sub">{pl.tracks.length} 曲</div>
                        </div>
                        {pl.tracks.length > 0 && (
                          <button
                            type="button"
                            className="pl-pop-row-play"
                            title="全部播放"
                            onClick={(e) => {
                              e.stopPropagation();
                              void globalAudio.playSyncedPlaylistTrack(pl, 0, worksById);
                            }}
                          >
                            {isPlayingPl && globalAudio.isPlaying ? (
                              <Volume2 size={14} />
                            ) : (
                              <Play size={14} style={{ marginLeft: 1 }} />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                className="pl-pop-fab"
                title="新建播放列表"
                disabled={submitting}
                onClick={() => void handleQuickCreatePlaylist()}
              >
                {submitting ? <RefreshCw size={18} className="spin" /> : <Plus size={20} />}
              </button>
            </div>
          </>
        )}

        {/* View 2: Playlist Detail */}
        {view.kind === 'detail' && activePlaylist && (
          <>
            <div className="pl-pop-header">
              <button
                type="button"
                className="pl-pop-back-btn"
                onClick={() => setView({ kind: 'list' })}
              >
                <ChevronLeft size={16} />
                <span>返回</span>
              </button>
              <div className="pl-pop-header-right">
                {activePlaylist.tracks.length > 0 && (
                  <button
                    type="button"
                    className="pl-pop-icon-btn"
                    title="全部播放"
                    onClick={() =>
                      void globalAudio.playSyncedPlaylistTrack(activePlaylist, 0, worksById)
                    }
                  >
                    <Play size={14} />
                  </button>
                )}
                <button type="button" className="pl-pop-icon-btn" title="关闭" onClick={onClose}>
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="pl-pop-body pl-pop-detail-body">
              <div className="pl-pop-hero">
                {getPlaylistCover(activePlaylist) ? (
                  <img
                    className="pl-pop-hero-cover"
                    src={getPlaylistCover(activePlaylist)}
                    alt=""
                  />
                ) : (
                  <div className="pl-pop-hero-cover is-empty">
                    <Music2 size={28} />
                  </div>
                )}
                <div className="pl-pop-hero-meta">
                  <div className="pl-pop-hero-title" title={activePlaylist.title}>
                    {activePlaylist.title}
                  </div>
                  <div className="pl-pop-hero-sub">{activePlaylist.tracks.length} 曲</div>
                </div>
              </div>

              <div className="pl-pop-action-row">
                <button
                  type="button"
                  className="pl-pop-add-btn"
                  onClick={() => {
                    setAddSearch('');
                    setAddFilter('all');
                    setPickerModal({ kind: 'works', playlistId: activePlaylist.id });
                  }}
                >
                  <Plus size={15} />
                  <span>添加曲目</span>
                </button>
                <div className="pl-pop-more-wrap">
                  <button
                    type="button"
                    className="pl-pop-more-btn"
                    title="更多操作"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMoreMenuOpen((v) => !v);
                    }}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                  {moreMenuOpen && (
                    <div className="pl-pop-more-menu" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="pl-pop-more-item"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setSheet({
                            kind: 'rename',
                            remoteId: activePlaylist.remoteId,
                            value: activePlaylist.title
                          });
                        }}
                      >
                        <Pencil size={13} />
                        <span>重命名</span>
                      </button>
                      <button
                        type="button"
                        className="pl-pop-more-item danger"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setSheet({
                            kind: 'delete',
                            remoteId: activePlaylist.remoteId,
                            title: activePlaylist.title
                          });
                        }}
                      >
                        <Trash2 size={13} />
                        <span>删除播放列表</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="pl-pop-tracks">
                {activePlaylist.tracks.length === 0 ? (
                  <div className="pl-pop-empty">
                    <ListMusic size={34} />
                  </div>
                ) : (
                  activePlaylist.tracks.map((tr, idx) => {
                    const trackWork = worksById.get(tr.workId.toUpperCase());
                    const isCur =
                      globalAudio.activeSyncedPlaylist?.playlistId === activePlaylist.id &&
                      globalAudio.activeSyncedPlaylist.currentIndex === idx;
                    return (
                      <div
                        key={`${activePlaylist.id}-${idx}-${tr.workId}-${tr.src}`}
                        className={`pl-pop-track ${isCur ? 'active' : ''}`}
                        onClick={() =>
                          void globalAudio.playSyncedPlaylistTrack(activePlaylist, idx, worksById)
                        }
                      >
                        <span className="pl-pop-track-num">
                          {isCur && globalAudio.isPlaying ? (
                            <Volume2 size={13} />
                          ) : (
                            String(idx + 1).padStart(2, '0')
                          )}
                        </span>
                        {trackWork?.coverUrl ? (
                          <img
                            className="pl-pop-track-cover"
                            src={trackWork.coverUrl}
                            alt=""
                            loading="lazy"
                          />
                        ) : (
                          <div className="pl-pop-track-cover is-empty">
                            <Music2 size={13} />
                          </div>
                        )}
                        <div className="pl-pop-track-meta">
                          <div className="pl-pop-track-title" title={tr.title}>
                            {tr.title}
                          </div>
                          <div className="pl-pop-track-sub" title={trackWork?.title || tr.workId}>
                            {trackWork?.title || tr.workId}
                          </div>
                        </div>
                        <div className="pl-pop-track-acts">
                          {trackWork && (
                            <button
                              type="button"
                              className="pl-pop-track-btn"
                              title="打开作品"
                              onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                                onJumpToWork(trackWork.workId);
                              }}
                            >
                              <ExternalLink size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="pl-pop-track-btn danger"
                            title="移除曲目"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRemoveTrack(activePlaylist, idx);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}

        {/* Bottom Sheet inside Card: Rename / Delete */}
        {sheet && (
          <div className="pl-pop-sheet-mask" onClick={() => !submitting && setSheet(null)}>
            <div className="pl-pop-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="pl-pop-sheet-bar" />
              {sheet.kind === 'delete' ? (
                <>
                  <div className="pl-pop-sheet-title">删除播放列表</div>
                  <div className="pl-pop-sheet-desc">确定要删除「{sheet.title}」吗？</div>
                  <div className="pl-pop-sheet-actions">
                    <button
                      type="button"
                      className="pl-pop-sheet-cancel"
                      disabled={submitting}
                      onClick={() => setSheet(null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="pl-pop-sheet-submit danger"
                      disabled={submitting}
                      onClick={() => void handleDeleteConfirm()}
                    >
                      删除
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="pl-pop-sheet-title">重命名</div>
                  <input
                    className="pl-pop-sheet-input"
                    value={sheet.value}
                    autoFocus
                    onChange={(e) => setSheet({ ...sheet, value: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        void handleRenameSubmit();
                      } else if (e.key === 'Escape') {
                        setSheet(null);
                      }
                    }}
                  />
                  <div className="pl-pop-sheet-actions">
                    <button
                      type="button"
                      className="pl-pop-sheet-cancel"
                      disabled={submitting}
                      onClick={() => setSheet(null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="pl-pop-sheet-submit"
                      disabled={submitting}
                      onClick={() => void handleRenameSubmit()}
                    >
                      保存
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        </div>
        </>
      )}

      {/* Right-click context menu on playlist rows */}
      {rowCtxMenu && (
        <div
          className="pl-pop-ctx-menu"
          style={{ left: rowCtxMenu.x, top: rowCtxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {rowCtxMenu.playlist.tracks.length > 0 && (
            <button
              type="button"
              className="pl-pop-more-item"
              onClick={() => {
                const pl = rowCtxMenu.playlist;
                setRowCtxMenu(null);
                void globalAudio.playSyncedPlaylistTrack(pl, 0, worksById);
              }}
            >
              <Play size={13} />
              <span>全部播放</span>
            </button>
          )}
          <button
            type="button"
            className="pl-pop-more-item"
            onClick={() => {
              const pl = rowCtxMenu.playlist;
              setRowCtxMenu(null);
              setSheet({ kind: 'rename', remoteId: pl.remoteId, value: pl.title });
            }}
          >
            <Pencil size={13} />
            <span>重命名</span>
          </button>
          <button
            type="button"
            className="pl-pop-more-item danger"
            onClick={() => {
              const pl = rowCtxMenu.playlist;
              setRowCtxMenu(null);
              if (pl.tracks.length === 0) {
                void handleDeletePlaylistDirect(pl);
              } else {
                setSheet({ kind: 'delete', remoteId: pl.remoteId, title: pl.title });
              }
            }}
          >
            <Trash2 size={13} />
            <span>删除播放列表</span>
          </button>
        </div>
      )}

      {/* Large Centered Modal for Picking Works & Folder-Tree Audio Tracks */}
      {pickerModal && activePlaylist && (
        <div
          className="pl-picker-backdrop"
          onClick={() => setPickerModal(null)}
        >
          <div className="pl-picker-modal" onClick={(e) => e.stopPropagation()}>
            {pickerModal.kind === 'works' ? (
              <>
                <div className="pl-picker-header">
                  <div className="pl-picker-header-left">
                    <span className="pl-picker-title">追加到播放列表</span>
                    <span className="pl-picker-target-pill">{activePlaylist.title}</span>
                  </div>
                  <div className="pl-picker-search">
                    <Search size={14} />
                    <input
                      value={addSearch}
                      onChange={(e) => setAddSearch(e.target.value)}
                      placeholder="作品名、社团、RJ号..."
                    />
                    {addSearch && (
                      <button
                        type="button"
                        className="pl-picker-search-clear"
                        onClick={() => setAddSearch('')}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <div className="pl-picker-tree-right">
                    <button
                      type="button"
                      className="pl-picker-done"
                      onClick={() => setPickerModal(null)}
                    >
                      完成
                    </button>
                    <button
                      type="button"
                      className="pl-pop-icon-btn"
                      title="关闭"
                      onClick={() => setPickerModal(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div className="pl-picker-tabs-bar">
                  <div className="pl-picker-tabs">
                    {(
                      [
                        { id: 'all', label: '所有作品' },
                        { id: 'voice', label: '音频' },
                        { id: 'video', label: '视频' },
                        { id: 'comic', label: '漫画 · CG' },
                        { id: 'game', label: '游戏' }
                      ] as Array<{ id: AddWorkFilter; label: string }>
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`pl-picker-tab ${addFilter === t.id ? 'active' : ''}`}
                        onClick={() => setAddFilter(t.id)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <span className="pl-picker-count">{filteredAddWorks.length} 部作品</span>
                </div>

                <div className="pl-picker-works-scroll">
                  {filteredAddWorks.length === 0 ? (
                    <div className="pl-pop-empty">
                      <span>没有匹配的作品</span>
                    </div>
                  ) : (
                    <div className="pl-picker-works-grid">
                      {filteredAddWorks.map((w) => (
                        <div
                          key={`pick-w-${w.workId}`}
                          className="pl-picker-work-card"
                          title={w.title}
                          onClick={() => void openWorkTreePicker(activePlaylist.id, w)}
                        >
                          <div className="pl-picker-work-cover-wrap">
                            {w.coverUrl ? (
                              <img src={w.coverUrl} alt={w.title} loading="lazy" />
                            ) : (
                              <div className="pl-picker-work-empty">{w.workId}</div>
                            )}
                          </div>
                          <div className="pl-picker-work-name">{w.title}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="pl-picker-header is-tree">
                  <button
                    type="button"
                    className="pl-picker-tree-back"
                    onClick={() => {
                      if (folderTrail.length > initialTrailDepth) {
                        setFolderTrail((prev) => prev.slice(0, -1));
                      } else if (pickerModal.directEntry) {
                        setPickerModal(null);
                      } else {
                        setPickerModal({ kind: 'works', playlistId: activePlaylist.id });
                      }
                    }}
                  >
                    <ChevronLeft size={16} />
                    <span>{folderTrail.length > initialTrailDepth ? '返回上级' : pickerModal.directEntry ? '取消' : '返回'}</span>
                  </button>
                  <div className="pl-picker-tree-center">
                    <span className="pl-picker-tree-title">
                      追加曲目 · {activePlaylist.title}
                    </span>
                    <span className="pl-picker-tree-sub" title={pickerModal.work.title}>
                      {folderTrail.length > 0
                        ? folderTrail.join(' / ')
                        : pickerModal.work.title}
                    </span>
                  </div>
                  <div className="pl-picker-tree-right">
                    {currentTreeNodes.some((n) => n.type === 'file' && n.mediaKind === 'audio') && (
                      <button
                        type="button"
                        className="pl-picker-add-all"
                        disabled={batchAdding}
                        onClick={() => void handleAddAllCurrentAudios(activePlaylist, pickerModal.work)}
                      >
                        {batchAdding ? '添加中...' : '全部添加'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="pl-picker-done"
                      onClick={() => setPickerModal(null)}
                    >
                      完成
                    </button>
                    <button
                      type="button"
                      className="pl-pop-icon-btn"
                      title="关闭"
                      onClick={() => setPickerModal(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div className="pl-picker-tree-scroll">
                  {workTreeLoading ? (
                    <div className="pl-pop-empty">
                      <RefreshCw size={22} className="spin" />
                      <span>正在读取音频目录...</span>
                    </div>
                  ) : workTreeError ? (
                    <div className="pl-pop-empty">
                      <span>{workTreeError}</span>
                    </div>
                  ) : currentTreeNodes.length === 0 ? (
                    <div className="pl-pop-empty">
                      <span>当前目录没有音频文件</span>
                    </div>
                  ) : (
                    <div className="pl-picker-tree-list">
                      {currentTreeNodes.map((node, i) => {
                        if (node.type === 'folder') {
                          const audioCount = countAudiosInNode(node);
                          return (
                            <div
                              key={`dir-${node.path}-${i}`}
                              className="pl-picker-tree-row is-folder"
                              onClick={() => setFolderTrail((prev) => [...prev, node.name])}
                            >
                              <span className="pl-picker-row-icon folder">
                                <Folder size={22} fill="#facc15" color="#eab308" />
                              </span>
                              <div className="pl-picker-row-info">
                                <div className="pl-picker-row-name">{node.name}</div>
                                <div className="pl-picker-row-sub">{audioCount} 项目</div>
                              </div>
                            </div>
                          );
                        }

                        const normNode = normSrcKey(node.path);
                        const addedCount = activePlaylist.tracks.filter(
                          (t) =>
                            t.workId.toUpperCase() === pickerModal.work.workId.toUpperCase() &&
                            normSrcKey(t.src) === normNode
                        ).length;
                        const src = node.path.startsWith('/') ? node.path : `/${node.path}`;
                        const busyThis = addingTrackKey === `${pickerModal.work.workId}:${src}`;
                        const durStr = formatTrackDuration(node.durationSec);
                        const subLine = durStr
                          ? `${getAudioFormatLabel(node.name)} - ${durStr}`
                          : getAudioFormatLabel(node.name);

                        return (
                          <div
                            key={`aud-${node.path}-${i}`}
                            className={`pl-picker-tree-row is-audio ${addedCount > 0 ? 'is-added' : ''}`}
                            onClick={() =>
                              void handleAddAudioNode(activePlaylist, pickerModal.work, node)
                            }
                          >
                            <span className="pl-picker-row-icon audio">
                              <FileAudio size={21} color="#f59e0b" />
                            </span>
                            <div className="pl-picker-row-info">
                              <div className="pl-picker-row-name" title={node.name}>
                                {stripExt(node.name)}
                              </div>
                              <div className="pl-picker-row-sub">{subLine}</div>
                            </div>
                            <span className="pl-picker-row-add">
                              {busyThis ? (
                                <RefreshCw size={18} className="spin" />
                              ) : addedCount > 0 ? (
                                <span className="pl-picker-added-badge">
                                  <Check size={14} />
                                  {addedCount > 1 ? <span>{addedCount}</span> : null}
                                </span>
                              ) : (
                                <PlusCircle size={20} />
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
