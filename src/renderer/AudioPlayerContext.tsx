import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  PlaySyncedPlaylist,
  PlaySyncedPlaylistTrack,
  PlayTreeNode,
  SubtitleOverlayState,
  WorkRecord
} from '../shared/types';

export interface ActiveSyncedPlaylistSession {
  playlistId: string;
  playlistTitle: string;
  tracks: PlaySyncedPlaylistTrack[];
  currentIndex: number;
}

export interface GlobalLyricLine {
  time: number;
  text: string;
}

const WORK_QUEUE_STORAGE_KEY = 'dlsite_audio_work_queue_v1';
const AUDIO_VOLUME_STORAGE_KEY = 'dlsite_audio_volume_v1';
const MAX_AUDIO_VOLUME = 3.0;

function loadSavedAudioVolume(): number {
  try {
    const raw = localStorage.getItem(AUDIO_VOLUME_STORAGE_KEY);
    if (raw) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0 && n <= MAX_AUDIO_VOLUME) {
        return n;
      }
    }
  } catch {
    // ignore
  }
  return 1.0;
}

function stripExt(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

function collectAudioFilesFromTree(nodes: PlayTreeNode[]): PlayTreeNode[] {
  const out: PlayTreeNode[] = [];
  const walk = (list: PlayTreeNode[]) => {
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }));
    for (const n of sorted) {
      if (n.type === 'file' && n.mediaKind === 'audio' && n.mediaUrl) {
        out.push(n);
      } else if (n.type === 'folder' && n.children) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

function isSeOffTrack(file: PlayTreeNode): boolean {
  const target = `${file.path} ${file.name}`;
  return /(?:se\s*(?:なし|無し|無|无|off|cut|カット|ぬき|抜き)|(?:无|無|なし|無し)\s*se|no[\s_-]*se|without[\s_-]*se|(?:効果音|效果音|音效|bgm|環境音|环境音|背景音)\s*(?:なし|無し|無|无|off|cut|カット|ぬき|抜き)|(?:无|無|没有|不含|去)\s*(?:効果音|效果音|音效|bgm|環境音|环境音|背景音)|声のみ|音声のみ|ボイスのみ|纯人声|純人聲|纯语音|純語音|仅人声|僅人聲|voice[\s_-]*only)/i.test(
    target
  );
}

function loadSavedWorkQueue(): WorkRecord[] {
  try {
    const raw = localStorage.getItem(WORK_QUEUE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((w) => w && typeof w.workId === 'string');
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function normalizeMediaPath(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
}

function matchAudioNodeForSrc(allAudios: PlayTreeNode[], src: string): PlayTreeNode | null {
  if (allAudios.length === 0) return null;
  const targetNorm = normalizeMediaPath(src);
  if (!targetNorm) return null;
  const targetBase = targetNorm.split('/').pop() || targetNorm;
  const targetStem = stripExt(targetBase).toLowerCase();

  // 1. Exact normalized path match
  const exact = allAudios.find((n) => normalizeMediaPath(n.path) === targetNorm);
  if (exact) return exact;

  // 2. Suffix path match (handles optional top-level wrapper folder)
  const suffix = allAudios.find((n) => {
    const p = normalizeMediaPath(n.path);
    return p.endsWith(`/${targetNorm}`) || targetNorm.endsWith(`/${p}`);
  });
  if (suffix) return suffix;

  // 3. Exact filename match
  const byName = allAudios.find((n) => n.name.trim().toLowerCase() === targetBase);
  if (byName) return byName;

  // 4. Stem match without extension (e.g. wav vs optimized mp3)
  if (targetStem) {
    const byStem = allAudios.find((n) => stripExt(n.name).toLowerCase() === targetStem);
    if (byStem) return byStem;
  }
  return null;
}

function buildFallbackWorkRecord(workId: string, fallbackTitle: string): WorkRecord {
  const id = workId.toUpperCase();
  return {
    workId: id,
    title: fallbackTitle || id,
    circleName: '',
    workType: 'voice',
    dlsiteTypeCode: 'SOU',
    coverUrl: '',
    productUrl: `https://www.dlsite.com/maniax/work/=/product_id/${id}.html`,
    tags: [],
    remoteVersion: '',
    remoteUpdatedAt: '',
    installedVersion: '',
    installedAt: '',
    installDir: '',
    exePath: '',
    useLocaleEmulator: false,
    saveEngine: 'unknown',
    saveSourcePath: '',
    saveLastSyncedAt: '',
    playTimeSec: 0,
    lastPlayedAt: '',
    status: 'not_installed',
    hasUpdate: false,
    isOwned: true,
    createdAt: ''
  };
}

export interface AudioPlayerContextValue {
  playingWork: WorkRecord | null;
  activeTrack: PlayTreeNode | null;
  playlist: PlayTreeNode[];
  isPlaying: boolean;
  audioTime: number;
  audioDuration: number;
  audioSpeed: number;
  audioVolume: number;
  isSubtitleOpen: boolean;
  workQueue: WorkRecord[];
  activeSyncedPlaylist: ActiveSyncedPlaylistSession | null;
  syncedPlaylistLoading: boolean;
  playWorkTrack: (
    work: WorkRecord,
    track: PlayTreeNode,
    playlist: PlayTreeNode[],
    startSec?: number,
    autoPlay?: boolean
  ) => void;
  playSyncedPlaylistTrack: (
    pl: PlaySyncedPlaylist,
    index: number,
    worksMap?: Map<string, WorkRecord>
  ) => Promise<void>;
  updatePlaylistForPlayingWork: (workId: string, nextPlaylist: PlayTreeNode[]) => void;
  updateLyricsForPlayingWork: (workId: string, lines: GlobalLyricLine[]) => void;
  togglePlayPause: () => void;
  pauseAudio: () => void;
  stopAudio: () => void;
  seekTo: (sec: number) => void;
  seekBy: (deltaSec: number) => void;
  setSpeed: (rate: number) => void;
  setVolume: (vol: number) => void;
  playAdjacentTrack: (delta: number) => void;
  openDesktopSubtitle: () => void;
  toggleDesktopSubtitle: () => void;
  enqueueWork: (work: WorkRecord) => 'added' | 'exists';
  removeQueuedWork: (workId: string) => void;
  clearWorkQueue: () => void;
  playQueuedWork: (work: WorkRecord) => Promise<void>;
}

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

export function AudioPlayerProvider({ children }: { children: React.ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekRef = useRef<{ time: number; autoPlay: boolean } | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const syncedWorksMapRef = useRef<Map<string, WorkRecord>>(new Map());
  const syncedTreeCacheRef = useRef<Map<string, PlayTreeNode[]>>(new Map());
  const syncedPlaySeqRef = useRef<number>(0);

  const [playingWork, setPlayingWork] = useState<WorkRecord | null>(null);
  const [activeTrack, setActiveTrack] = useState<PlayTreeNode | null>(null);
  const [playlist, setPlaylist] = useState<PlayTreeNode[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioSpeed, setAudioSpeed] = useState(1);
  const [audioVolume, setAudioVolumeState] = useState<number>(loadSavedAudioVolume);
  const [isSubtitleOpen, setIsSubtitleOpen] = useState(false);
  const [lyricLines, setLyricLines] = useState<GlobalLyricLine[]>([]);
  const [workQueue, setWorkQueue] = useState<WorkRecord[]>(loadSavedWorkQueue);
  const [activeSyncedPlaylist, setActiveSyncedPlaylist] = useState<ActiveSyncedPlaylistSession | null>(null);
  const [syncedPlaylistLoading, setSyncedPlaylistLoading] = useState(false);

  const setAudioVolume = useCallback((vol: number) => {
    const clamped = Number.isFinite(vol) ? Math.max(0, Math.min(MAX_AUDIO_VOLUME, vol)) : 1.0;
    setAudioVolumeState(clamped);
    try {
      localStorage.setItem(AUDIO_VOLUME_STORAGE_KEY, String(Number(clamped.toFixed(2))));
    } catch {
      // ignore
    }
  }, []);

  const ensureGainGraph = useCallback((el: HTMLAudioElement): GainNode | null => {
    if (gainNodeRef.current && audioCtxRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return gainNodeRef.current;
    }
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(el);
      const gain = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.15;

      source.connect(gain);
      gain.connect(limiter);
      limiter.connect(ctx.destination);

      audioCtxRef.current = ctx;
      sourceNodeRef.current = source;
      gainNodeRef.current = gain;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return gain;
    } catch {
      return null;
    }
  }, []);

  const applyAudioVolume = useCallback(
    (el: HTMLAudioElement, vol: number) => {
      const clamped = Math.max(0, Math.min(MAX_AUDIO_VOLUME, vol));
      if (clamped > 1 || gainNodeRef.current) {
        const gain = ensureGainGraph(el);
        if (gain && audioCtxRef.current) {
          el.volume = 1;
          gain.gain.setTargetAtTime(clamped, audioCtxRef.current.currentTime, 0.015);
          return;
        }
      }
      el.volume = Math.min(1, clamped);
    },
    [ensureGainGraph]
  );

  // Persist work queue
  useEffect(() => {
    try {
      localStorage.setItem(WORK_QUEUE_STORAGE_KEY, JSON.stringify(workQueue));
    } catch {
      // ignore
    }
  }, [workQueue]);

  // Keep audio element playbackRate & volume synced
  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.playbackRate = audioSpeed;
      applyAudioVolume(el, audioVolume);
    }
  }, [audioSpeed, audioVolume, activeTrack, applyAudioVolume]);

  const startResolvedTrack = useCallback(
    (
      work: WorkRecord,
      track: PlayTreeNode,
      nextPlaylist: PlayTreeNode[],
      startSec = 0,
      autoPlay = true
    ) => {
      const switchingWork = playingWork?.workId !== work.workId;
      if (switchingWork) {
        setLyricLines([]);
      }
      setPlayingWork(work);
      if (work?.workId) {
        void window.dlsiteApi.touchWorkLastPlayed(work.workId).catch(() => {});
      }
      setPlaylist(nextPlaylist);
      pendingSeekRef.current = { time: startSec, autoPlay };
      setActiveTrack(track);
      setAudioTime(startSec);
      setAudioDuration(track.durationSec || 0);

      window.setTimeout(() => {
        const el = audioRef.current;
        if (!el) return;
        el.playbackRate = audioSpeed;
        applyAudioVolume(el, audioVolume);
        if (startSec > 0 && Number.isFinite(el.duration) && el.duration > startSec) {
          el.currentTime = startSec;
        }
        if (autoPlay) {
          void el.play().catch(() => {});
        }
      }, 30);
    },
    [playingWork?.workId, audioSpeed, audioVolume, applyAudioVolume]
  );

  const playWorkTrack = useCallback(
    (
      work: WorkRecord,
      track: PlayTreeNode,
      nextPlaylist: PlayTreeNode[],
      startSec = 0,
      autoPlay = true
    ) => {
      syncedPlaySeqRef.current += 1;
      setActiveSyncedPlaylist(null);
      setSyncedPlaylistLoading(false);
      startResolvedTrack(work, track, nextPlaylist, startSec, autoPlay);
    },
    [startResolvedTrack]
  );

  const playSyncedPlaylistIndexInternal = useCallback(
    async (
      session: ActiveSyncedPlaylistSession,
      targetIndex: number,
      stepDir = 1,
      skipAttempts = 0
    ): Promise<void> => {
      if (targetIndex < 0 || targetIndex >= session.tracks.length) return;
      const seq = ++syncedPlaySeqRef.current;
      const item = session.tracks[targetIndex];
      const wid = item.workId.toUpperCase();
      setActiveSyncedPlaylist({ ...session, currentIndex: targetIndex });
      setSyncedPlaylistLoading(true);

      try {
        let allAudios = syncedTreeCacheRef.current.get(wid);
        if (!allAudios) {
          const res = await window.dlsiteApi.fetchPlayWorkContent(wid);
          if (syncedPlaySeqRef.current !== seq) return;
          if (res.ok) {
            allAudios = collectAudioFilesFromTree(res.tree);
            if (allAudios.length > 0) {
              syncedTreeCacheRef.current.set(wid, allAudios);
            }
          }
        }
        if (syncedPlaySeqRef.current !== seq) return;

        const matched = allAudios ? matchAudioNodeForSrc(allAudios, item.src) : null;
        if (!matched) {
          if (skipAttempts < 3) {
            const nextIdx = targetIndex + (stepDir >= 0 ? 1 : -1);
            if (nextIdx >= 0 && nextIdx < session.tracks.length) {
              await playSyncedPlaylistIndexInternal(session, nextIdx, stepDir, skipAttempts + 1);
              return;
            }
          }
          setSyncedPlaylistLoading(false);
          return;
        }

        const workRecord =
          syncedWorksMapRef.current.get(wid) || buildFallbackWorkRecord(wid, item.title);
        setSyncedPlaylistLoading(false);
        startResolvedTrack(workRecord, matched, allAudios || [matched], 0, true);
      } catch {
        if (syncedPlaySeqRef.current === seq) {
          setSyncedPlaylistLoading(false);
        }
      }
    },
    [startResolvedTrack]
  );

  const playSyncedPlaylistTrack = useCallback(
    async (
      pl: PlaySyncedPlaylist,
      index: number,
      worksMap?: Map<string, WorkRecord>
    ): Promise<void> => {
      if (worksMap) {
        syncedWorksMapRef.current = worksMap;
      }
      if (!pl.tracks || pl.tracks.length === 0) return;
      const clampedIdx = Math.max(0, Math.min(pl.tracks.length - 1, index));
      const session: ActiveSyncedPlaylistSession = {
        playlistId: pl.id,
        playlistTitle: pl.title,
        tracks: pl.tracks,
        currentIndex: clampedIdx
      };
      await playSyncedPlaylistIndexInternal(session, clampedIdx, 1, 0);
    },
    [playSyncedPlaylistIndexInternal]
  );

  const updatePlaylistForPlayingWork = useCallback(
    (workId: string, nextPlaylist: PlayTreeNode[]) => {
      if (playingWork?.workId === workId) {
        setPlaylist((prev) => (prev === nextPlaylist ? prev : nextPlaylist));
      }
    },
    [playingWork?.workId]
  );

  const updateLyricsForPlayingWork = useCallback(
    (workId: string, lines: GlobalLyricLine[]) => {
      if (playingWork?.workId === workId) {
        setLyricLines((prev) => (prev === lines ? prev : lines));
      }
    },
    [playingWork?.workId]
  );

  const togglePlayPause = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, []);

  const pauseAudio = useCallback(() => {
    const el = audioRef.current;
    if (el && !el.paused) el.pause();
  }, []);

  const stopAudio = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // ignore
      }
    }
    pendingSeekRef.current = null;
    syncedPlaySeqRef.current += 1;
    setActiveSyncedPlaylist(null);
    setSyncedPlaylistLoading(false);
    setIsPlaying(false);
    setPlayingWork(null);
    setActiveTrack(null);
    setPlaylist([]);
    setLyricLines([]);
    setAudioTime(0);
    setAudioDuration(0);
    window.dlsiteApi.updateSubtitleState({
      workId: '',
      text: '',
      trackTitle: '',
      isPlaying: false,
      updatedAtMs: Date.now()
    });
  }, []);

  const seekTo = useCallback(
    (targetSec: number) => {
      const el = audioRef.current;
      const maxDur = el?.duration || audioDuration || activeTrack?.durationSec || 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, targetSec) : targetSec);
      if (el) {
        el.currentTime = clamped;
      }
      setAudioTime(clamped);
    },
    [audioDuration, activeTrack?.durationSec]
  );

  const seekBy = useCallback(
    (deltaSec: number) => {
      const el = audioRef.current;
      if (!el) return;
      seekTo(el.currentTime + deltaSec);
    },
    [seekTo]
  );

  const playQueuedWork = useCallback(
    async (work: WorkRecord) => {
      try {
        const res = await window.dlsiteApi.fetchPlayWorkContent(work.workId);
        if (!res.ok) return;
        const allAudios = collectAudioFilesFromTree(res.tree);
        if (allAudios.length === 0) return;

        // Prefer primary quality (MP3 / WAV / FLAC) and SE-on tracks
        const seOn = allAudios.filter((t) => !isSeOffTrack(t));
        const baseList = seOn.length > 0 ? seOn : allAudios;
        const firstExt = baseList[0].name.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toUpperCase() || '';
        const sameExt = firstExt
          ? baseList.filter((t) => t.name.toUpperCase().endsWith(`.${firstExt}`))
          : baseList;
        const chosenList = sameExt.length > 0 ? sameExt : baseList;

        playWorkTrack(work, chosenList[0], chosenList, 0, true);
      } catch {
        // ignore
      }
    },
    [playWorkTrack]
  );

  const playAdjacentTrack = useCallback(
    (delta: number) => {
      if (activeSyncedPlaylist && activeSyncedPlaylist.tracks.length > 0) {
        const nextIdx = activeSyncedPlaylist.currentIndex + delta;
        if (nextIdx >= 0 && nextIdx < activeSyncedPlaylist.tracks.length) {
          void playSyncedPlaylistIndexInternal(activeSyncedPlaylist, nextIdx, delta >= 0 ? 1 : -1, 0);
        }
        return;
      }
      if (!playingWork || !activeTrack || playlist.length === 0) return;
      const idx = playlist.findIndex((f) => f.path === activeTrack.path);
      if (idx < 0) return;
      const nextIdx = idx + delta;
      if (nextIdx >= 0 && nextIdx < playlist.length) {
        playWorkTrack(playingWork, playlist[nextIdx], playlist, 0, true);
      } else if (delta > 0 && workQueue.length > 0) {
        const qIdx = workQueue.findIndex((w) => w.workId === playingWork.workId);
        const nextWork =
          qIdx >= 0 ? workQueue[qIdx + 1] : workQueue[0];
        if (nextWork) {
          void playQueuedWork(nextWork);
        }
      }
    },
    [
      activeSyncedPlaylist,
      playSyncedPlaylistIndexInternal,
      playingWork,
      activeTrack,
      playlist,
      playWorkTrack,
      workQueue,
      playQueuedWork
    ]
  );

  const enqueueWork = useCallback((work: WorkRecord): 'added' | 'exists' => {
    let result: 'added' | 'exists' = 'added';
    setWorkQueue((prev) => {
      if (prev.some((w) => w.workId === work.workId)) {
        result = 'exists';
        return prev;
      }
      return [...prev, work];
    });
    return result;
  }, []);

  const removeQueuedWork = useCallback((workId: string) => {
    setWorkQueue((prev) => prev.filter((w) => w.workId !== workId));
  }, []);

  const clearWorkQueue = useCallback(() => {
    setWorkQueue([]);
  }, []);

  const activeLyricIdx = useMemo(() => {
    if (lyricLines.length === 0) return -1;
    let idx = 0;
    for (let i = 0; i < lyricLines.length; i++) {
      if (lyricLines[i].time <= audioTime + 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyricLines, audioTime]);

  const buildSubtitlePayload = useCallback((): SubtitleOverlayState => {
    const curLine = activeLyricIdx >= 0 ? lyricLines[activeLyricIdx] : null;
    const nextLine =
      activeLyricIdx >= 0 && activeLyricIdx + 1 < lyricLines.length
        ? lyricLines[activeLyricIdx + 1]
        : null;
    const totalDur = audioDuration || activeTrack?.durationSec || 0;
    const lineStartSec = curLine ? curLine.time : 0;
    const lineEndSec = curLine
      ? nextLine
        ? Math.max(curLine.time + 0.35, nextLine.time)
        : Math.max(curLine.time + 3, totalDur > curLine.time ? totalDur : curLine.time + 6)
      : Math.max(1, totalDur);
    const curSec = audioRef.current ? audioRef.current.currentTime : audioTime;
    return {
      workId: playingWork?.workId || '',
      text: curLine?.text || (activeTrack ? stripExt(activeTrack.name) : playingWork?.title || ''),
      trackTitle: activeTrack ? stripExt(activeTrack.name) : playingWork?.title || '',
      isPlaying,
      lineStartSec,
      lineEndSec,
      audioTimeSec: curSec,
      trackDurationSec: totalDur,
      playbackRate: audioSpeed,
      volume: audioVolume,
      updatedAtMs: Date.now()
    };
  }, [activeLyricIdx, lyricLines, audioDuration, activeTrack, audioTime, playingWork, isPlaying, audioSpeed, audioVolume]);

  // Continuously push live subtitle state to external KTV floating window (only when open)
  useEffect(() => {
    if (!activeTrack || !isSubtitleOpen) return;
    window.dlsiteApi.updateSubtitleState(buildSubtitlePayload());
  }, [activeTrack, isSubtitleOpen, buildSubtitlePayload]);

  // Global listener for click-to-pause/resume and transport actions from external KTV subtitle window
  useEffect(() => {
    const offToggle = window.dlsiteApi.onToggleAudioFromSubtitle(() => {
      togglePlayPause();
    });
    const offAction = window.dlsiteApi.onSubtitleAudioAction((action) => {
      if (action === 'togglePlay') {
        togglePlayPause();
      } else if (action === 'prev') {
        playAdjacentTrack(-1);
      } else if (action === 'next') {
        playAdjacentTrack(1);
      } else if (action === 'seekBack15') {
        seekBy(-15);
      } else if (action === 'seekForward15') {
        seekBy(15);
      }
    });
    const offSeek = window.dlsiteApi.onSeekAudioFromSubtitle((targetSec) => {
      seekTo(targetSec);
    });
    const offVolume = window.dlsiteApi.onSetAudioVolumeFromSubtitle((vol) => {
      setAudioVolume(vol);
    });
    return () => {
      offToggle();
      offAction();
      offSeek();
      offVolume();
    };
  }, [togglePlayPause, playAdjacentTrack, seekBy, seekTo, setAudioVolume]);

  // Sync external KTV subtitle window open/closed state
  useEffect(() => {
    window.dlsiteApi
      .isSubtitleWindowOpen()
      .then((open) => setIsSubtitleOpen(Boolean(open)))
      .catch(() => {});
    const off = window.dlsiteApi.onSubtitleVisibilityChange((open) => {
      setIsSubtitleOpen(Boolean(open));
    });
    return off;
  }, []);

  const openDesktopSubtitle = useCallback(() => {
    setIsSubtitleOpen(true);
    void window.dlsiteApi.openSubtitleWindow(buildSubtitlePayload());
  }, [buildSubtitlePayload]);

  const toggleDesktopSubtitle = useCallback(() => {
    if (isSubtitleOpen) {
      setIsSubtitleOpen(false);
      void window.dlsiteApi.closeSubtitleWindow();
    } else {
      setIsSubtitleOpen(true);
      void window.dlsiteApi.openSubtitleWindow(buildSubtitlePayload());
    }
  }, [isSubtitleOpen, buildSubtitlePayload]);

  const value = useMemo<AudioPlayerContextValue>(
    () => ({
      playingWork,
      activeTrack,
      playlist,
      isPlaying,
      audioTime,
      audioDuration,
      audioSpeed,
      audioVolume,
      isSubtitleOpen,
      workQueue,
      activeSyncedPlaylist,
      syncedPlaylistLoading,
      playWorkTrack,
      playSyncedPlaylistTrack,
      updatePlaylistForPlayingWork,
      updateLyricsForPlayingWork,
      togglePlayPause,
      pauseAudio,
      stopAudio,
      seekTo,
      seekBy,
      setSpeed: setAudioSpeed,
      setVolume: setAudioVolume,
      playAdjacentTrack,
      openDesktopSubtitle,
      toggleDesktopSubtitle,
      enqueueWork,
      removeQueuedWork,
      clearWorkQueue,
      playQueuedWork
    }),
    [
      playingWork,
      activeTrack,
      playlist,
      isPlaying,
      audioTime,
      audioDuration,
      audioSpeed,
      audioVolume,
      isSubtitleOpen,
      workQueue,
      activeSyncedPlaylist,
      syncedPlaylistLoading,
      playWorkTrack,
      playSyncedPlaylistTrack,
      updatePlaylistForPlayingWork,
      updateLyricsForPlayingWork,
      togglePlayPause,
      pauseAudio,
      stopAudio,
      seekTo,
      seekBy,
      playAdjacentTrack,
      openDesktopSubtitle,
      toggleDesktopSubtitle,
      enqueueWork,
      removeQueuedWork,
      clearWorkQueue,
      playQueuedWork
    ]
  );

  return (
    <AudioPlayerContext.Provider value={value}>
      <audio
        ref={audioRef}
        src={activeTrack?.mediaUrl || ''}
        crossOrigin="anonymous"
        style={{ display: 'none' }}
        onPlay={() => {
          setIsPlaying(true);
          if (audioCtxRef.current?.state === 'suspended') {
            void audioCtxRef.current.resume().catch(() => {});
          }
          if (audioRef.current) {
            applyAudioVolume(audioRef.current, audioVolume);
          }
        }}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          setAudioDuration(el.duration || activeTrack?.durationSec || 0);
          el.playbackRate = audioSpeed;
          applyAudioVolume(el, audioVolume);
          const pending = pendingSeekRef.current;
          if (pending) {
            pendingSeekRef.current = null;
            if (pending.time > 0 && Number.isFinite(el.duration) && pending.time < el.duration) {
              el.currentTime = pending.time;
            }
            if (pending.autoPlay) {
              void el.play().catch(() => {});
            }
          }
        }}
        onEnded={() => playAdjacentTrack(1)}
      />
      {children}
    </AudioPlayerContext.Provider>
  );
}

export function useGlobalAudio(): AudioPlayerContextValue {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) {
    throw new Error('useGlobalAudio must be used within AudioPlayerProvider');
  }
  return ctx;
}
