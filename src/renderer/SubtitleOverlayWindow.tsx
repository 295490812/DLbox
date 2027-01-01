import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, Pause, Play, SkipBack, SkipForward, Unlock, X } from 'lucide-react';
import type { SubtitleOverlayState, SubtitlePrefs } from '../shared/types';

function Seek15Icon({ direction }: { direction: 'back' | 'forward' }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {direction === 'back' ? (
        <>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </>
      ) : (
        <>
          <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
          <path d="M21 3v5h-5" />
        </>
      )}
      <text
        x="12"
        y="15.4"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontSize="8.6"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
      >
        15
      </text>
    </svg>
  );
}

const PREF_KEY = 'dlsite_ktv_subtitle_prefs_v2';

const DEFAULT_PREFS: SubtitlePrefs = {
  opacity: 0.96,
  activeColor: '#38bdf8',
  baseColor: '#f1f5f9',
  bgColor: 'rgba(10, 14, 24, 0.28)',
  fontSize: 26,
  locked: false,
  disableSweep: false
};

function loadPrefs(): SubtitlePrefs {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SubtitlePrefs>;
      return {
        opacity: typeof p.opacity === 'number' ? Math.max(0.2, Math.min(1, p.opacity)) : DEFAULT_PREFS.opacity,
        activeColor: typeof p.activeColor === 'string' && p.activeColor ? p.activeColor : DEFAULT_PREFS.activeColor,
        baseColor: typeof p.baseColor === 'string' && p.baseColor ? p.baseColor : DEFAULT_PREFS.baseColor,
        bgColor: typeof p.bgColor === 'string' && p.bgColor ? p.bgColor : DEFAULT_PREFS.bgColor,
        fontSize: typeof p.fontSize === 'number' ? Math.max(16, Math.min(48, p.fontSize)) : DEFAULT_PREFS.fontSize,
        locked: Boolean(p.locked),
        disableSweep: Boolean(p.disableSweep)
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_PREFS };
}

function computeCurrentAudioSec(state: SubtitleOverlayState, nowMs: number, syncedAtMs: number): number {
  const baseAudio = state.audioTimeSec;
  if (typeof baseAudio !== 'number' || !Number.isFinite(baseAudio)) return 0;
  const rate = state.playbackRate && Number.isFinite(state.playbackRate) ? state.playbackRate : 1;
  const elapsedSec = state.isPlaying ? Math.max(0, (nowMs - syncedAtMs) / 1000) * rate : 0;
  return Math.max(0, baseAudio + elapsedSec);
}

function computeTrackRatio(state: SubtitleOverlayState, nowMs: number, syncedAtMs: number): number {
  const dur = state.trackDurationSec;
  if (typeof dur !== 'number' || !Number.isFinite(dur) || dur <= 0) return 0;
  const cur = computeCurrentAudioSec(state, nowMs, syncedAtMs);
  return Math.max(0, Math.min(1, cur / dur));
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function ratioFromDialPointer(clientX: number, clientY: number, rect: DOMRect): { ratio: number; dist: number } {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = clientX - cx;
  const dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  let rad = Math.atan2(dy, dx) + Math.PI / 2;
  if (rad < 0) rad += Math.PI * 2;
  return { ratio: Math.max(0, Math.min(1, rad / (Math.PI * 2))), dist };
}

function computeProgress(state: SubtitleOverlayState, nowMs: number, syncedAtMs: number): number {
  const start = state.lineStartSec;
  const end = state.lineEndSec;
  const baseAudio = state.audioTimeSec;
  if (
    typeof start !== 'number' ||
    typeof end !== 'number' ||
    typeof baseAudio !== 'number' ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start
  ) {
    return state.isPlaying ? 1 : 0;
  }
  const rate = state.playbackRate && Number.isFinite(state.playbackRate) ? state.playbackRate : 1;
  const elapsedSec = state.isPlaying ? Math.max(0, (nowMs - syncedAtMs) / 1000) * rate : 0;
  const curSec = baseAudio + elapsedSec;
  return Math.max(0, Math.min(1, (curSec - start) / (end - start)));
}

export function SubtitleOverlayWindow() {
  const [state, setState] = useState<SubtitleOverlayState>({
    text: '等待台本字幕...',
    trackTitle: '',
    isPlaying: false
  });
  const [prefs, setPrefs] = useState<SubtitlePrefs>(loadPrefs);
  const [progress, setProgress] = useState(0);
  const [trackRatio, setTrackRatio] = useState(0);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [hoverZone, setHoverZone] = useState<'none' | 'window' | 'actions'>('none');
  const [isDraggingWindow, setIsDraggingWindow] = useState(false);

  const syncedAtRef = useRef<number>(performance.now());
  const clickTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const dialRef = useRef<HTMLDivElement | null>(null);
  const dialScrubRef = useRef<{
    pointerId: number;
    ratio: number;
  } | null>(null);
  const dialRafRef = useRef<number | null>(null);
  const pendingDialRatioRef = useRef<number | null>(null);
  const optimisticTrackRef = useRef<{ ratio: number; untilMs: number } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startScreenX: number;
    startScreenY: number;
    moved: boolean;
  } | null>(null);
  const dragInFlightRef = useRef(false);
  const dragDirtyRef = useRef(false);
  const dragMoveRafRef = useRef<number | null>(null);

  const flushDragStep = useCallback(() => {
    if (dragInFlightRef.current || !dragRef.current?.moved) return;
    dragInFlightRef.current = true;
    dragDirtyRef.current = false;
    void window.dlsiteApi
      .updateSubtitleDrag()
      .catch(() => {})
      .finally(() => {
        dragInFlightRef.current = false;
        if (dragDirtyRef.current && dragRef.current?.moved) {
          if (dragMoveRafRef.current === null) {
            dragMoveRafRef.current = window.requestAnimationFrame(() => {
              dragMoveRafRef.current = null;
              flushDragStep();
            });
          }
        }
      });
  }, []);

  const syncActionsRect = useCallback(() => {
    if (dragRef.current?.moved) return;
    const el = actionsRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const d = dialRef.current?.getBoundingClientRect();
    const left = d ? Math.min(r.left, d.left) : r.left;
    const top = d ? Math.min(r.top, d.top) : r.top;
    const right = d ? Math.max(r.right, d.right) : r.right;
    const bottom = d ? Math.max(r.bottom, d.bottom) : r.bottom;
    const width = right - left;
    const height = bottom - top;
    if (width > 0 && height > 0) {
      window.dlsiteApi.reportSubtitleActionsRect({
        x: left,
        y: top,
        width,
        height
      });
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('ktv-transparent-doc');
    document.body.classList.add('ktv-transparent-doc');
    return () => {
      document.documentElement.classList.remove('ktv-transparent-doc');
      document.body.classList.remove('ktv-transparent-doc');
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
    window.dlsiteApi.syncSubtitlePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (prefs.locked) {
      if (dragMoveRafRef.current !== null) {
        window.cancelAnimationFrame(dragMoveRafRef.current);
        dragMoveRafRef.current = null;
      }
      if (dragRef.current) {
        dragRef.current = null;
        dragDirtyRef.current = false;
        setIsDraggingWindow(false);
        window.dlsiteApi.endSubtitleDrag();
      }
      if (clickTimerRef.current) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
    } else {
      setHoverZone('none');
    }
    window.dlsiteApi.setSubtitleLocked(prefs.locked);
  }, [prefs.locked]);

  useEffect(() => {
    const scheduleReport = () => window.requestAnimationFrame(syncActionsRect);
    scheduleReport();
    window.addEventListener('resize', scheduleReport);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleReport);
      if (rootRef.current) ro.observe(rootRef.current);
      if (actionsRef.current) ro.observe(actionsRef.current);
    }
    return () => {
      window.removeEventListener('resize', scheduleReport);
      ro?.disconnect();
    };
  }, [syncActionsRect, prefs.fontSize, state.text]);

  useEffect(() => {
    const applySnapshot = (next: SubtitleOverlayState) => {
      const now = performance.now();
      syncedAtRef.current = now;
      setState(next);
      setProgress(computeProgress(next, now, now));
      const opt = optimisticTrackRef.current;
      if (!opt || now >= opt.untilMs) {
        optimisticTrackRef.current = null;
        setTrackRatio(computeTrackRatio(next, now, now));
      }
    };

    window.dlsiteApi
      .getSubtitleState()
      .then((initial) => {
        if (initial) applySnapshot(initial);
      })
      .catch(() => {});

    const offState = window.dlsiteApi.onSubtitleState((next) => {
      applySnapshot(next);
    });

    const offPrefs = window.dlsiteApi.onSubtitlePrefsChange((patch) => {
      setPrefs((prev) => ({ ...prev, ...patch }));
    });

    const offHover = window.dlsiteApi.onSubtitleHoverZone((zone) => {
      setHoverZone(zone);
    });

    return () => {
      offState();
      offPrefs();
      offHover();
      if (dialRafRef.current !== null) {
        window.cancelAnimationFrame(dialRafRef.current);
        dialRafRef.current = null;
      }
      if (dragMoveRafRef.current !== null) {
        window.cancelAnimationFrame(dragMoveRafRef.current);
        dragMoveRafRef.current = null;
      }
      window.dlsiteApi.endSubtitleDrag();
      window.dlsiteApi.setSubtitleInteracting(false);
    };
  }, []);

  useEffect(() => {
    const onBlur = () => {
      if (dragMoveRafRef.current !== null) {
        window.cancelAnimationFrame(dragMoveRafRef.current);
        dragMoveRafRef.current = null;
      }
      if (dragRef.current) {
        dragRef.current = null;
        dragDirtyRef.current = false;
        setIsDraggingWindow(false);
        window.dlsiteApi.endSubtitleDrag();
      }
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, []);

  // 60fps smooth KTV karaoke & circular dial progress interpolation while audio is playing
  useEffect(() => {
    const now = performance.now();
    setProgress(computeProgress(state, now, syncedAtRef.current));
    const opt = optimisticTrackRef.current;
    if (!opt || now >= opt.untilMs) {
      setTrackRatio(computeTrackRatio(state, now, syncedAtRef.current));
    }
    if (!state.isPlaying) {
      return;
    }
    if (prefs.disableSweep) {
      const timer = window.setInterval(() => {
        const t = performance.now();
        const curOpt = optimisticTrackRef.current;
        if (!curOpt || t >= curOpt.untilMs) {
          setTrackRatio(computeTrackRatio(state, t, syncedAtRef.current));
        }
      }, 200);
      return () => window.clearInterval(timer);
    }
    let rafId = 0;
    const tick = () => {
      if (!dragRef.current?.moved) {
        const t = performance.now();
        const p = computeProgress(state, t, syncedAtRef.current);
        setProgress(p);
        const curOpt = optimisticTrackRef.current;
        if (!curOpt || t >= curOpt.untilMs) {
          setTrackRatio(computeTrackRatio(state, t, syncedAtRef.current));
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [state, prefs.disableSweep]);

  const displayText = state.text?.trim() || state.trackTitle || '等待台本字幕...';
  const fillPercent = Math.max(0, Math.min(100, progress * 100));
  const trackDuration =
    typeof state.trackDurationSec === 'number' && Number.isFinite(state.trackDurationSec) && state.trackDurationSec > 0
      ? state.trackDurationSec
      : 0;
  const displayTrackRatio = scrubRatio !== null ? scrubRatio : trackRatio;
  const dialCenter = 23;
  const dialRadius = 19.2;
  const dialCircumference = 2 * Math.PI * dialRadius;
  const dialDashOffset = dialCircumference * (1 - displayTrackRatio);
  const dialAngle = displayTrackRatio * Math.PI * 2 - Math.PI / 2;
  const dialThumbX = dialCenter + dialRadius * Math.cos(dialAngle);
  const dialThumbY = dialCenter + dialRadius * Math.sin(dialAngle);
  const isScrubbing = scrubRatio !== null;
  const isRingHover = hoverRatio !== null;
  const isRingActive = isScrubbing || isRingHover;
  const tipRatio = scrubRatio !== null ? scrubRatio : hoverRatio;
  const previewSec = trackDuration > 0 && tipRatio !== null ? tipRatio * trackDuration : 0;
  const hoverDashOffset = hoverRatio !== null ? dialCircumference * (1 - hoverRatio) : dialCircumference;
  const hoverAngle = hoverRatio !== null ? hoverRatio * Math.PI * 2 - Math.PI / 2 : -Math.PI / 2;
  const hoverDotX = dialCenter + dialRadius * Math.cos(hoverAngle);
  const hoverDotY = dialCenter + dialRadius * Math.sin(hoverAngle);

  return (
    <div
      ref={rootRef}
      className={`ktv-root ${prefs.locked ? 'locked' : 'unlocked'}${isDraggingWindow ? ' is-dragging' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        if (prefs.locked) return;
        window.dlsiteApi.showSubtitleContextMenu(prefs);
      }}
    >
      <div
        ref={actionsRef}
        className={`ktv-top-actions${hoverZone !== 'none' ? ' is-revealed' : ''}${hoverZone === 'actions' || isScrubbing ? ' is-active-zone' : ''}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <button
          type="button"
          className="ktv-top-btn"
          title="上一集"
          onClick={() => window.dlsiteApi.sendSubtitleAudioAction('prev')}
        >
          <SkipBack size={13} />
        </button>
        <button
          type="button"
          className="ktv-top-btn"
          title="后退 15 秒"
          onClick={() => window.dlsiteApi.sendSubtitleAudioAction('seekBack15')}
        >
          <Seek15Icon direction="back" />
        </button>
        <div
          ref={dialRef}
          className={`ktv-dial${isScrubbing ? ' is-scrubbing' : ''}${isRingActive ? ' is-ring-active' : ''}${trackDuration > 0 ? ' is-seekable' : ''}`}
          onPointerLeave={() => {
            if (!dialScrubRef.current) setHoverRatio(null);
          }}
          onWheel={(e) => {
            if (trackDuration <= 0) return;
            e.preventDefault();
            e.stopPropagation();
            const deltaSec = e.deltaY < 0 ? 5 : -5;
            const curSec = displayTrackRatio * trackDuration;
            const targetSec = Math.max(0, Math.min(trackDuration, curSec + deltaSec));
            const nextRatio = targetSec / trackDuration;
            optimisticTrackRef.current = { ratio: nextRatio, untilMs: performance.now() + 400 };
            setTrackRatio(nextRatio);
            window.dlsiteApi.seekAudioFromSubtitle(targetSec);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 || trackDuration <= 0) return;
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const { ratio } = ratioFromDialPointer(e.clientX, e.clientY, rect);
            dialScrubRef.current = { pointerId: e.pointerId, ratio };
            setHoverRatio(null);
            setScrubRatio(ratio);
            window.dlsiteApi.setSubtitleInteracting(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const { ratio: raw, dist } = ratioFromDialPointer(e.clientX, e.clientY, rect);
            const s = dialScrubRef.current;
            if (s) {
              e.stopPropagation();
              if (dist < 4) return;
              let next = raw;
              if (s.ratio > 0.78 && raw < 0.22) {
                next = 1;
              } else if (s.ratio < 0.22 && raw > 0.78) {
                next = 0;
              }
              s.ratio = next;
              pendingDialRatioRef.current = next;
              if (dialRafRef.current === null) {
                dialRafRef.current = window.requestAnimationFrame(() => {
                  dialRafRef.current = null;
                  if (dialScrubRef.current && pendingDialRatioRef.current !== null) {
                    setScrubRatio(pendingDialRatioRef.current);
                  }
                });
              }
              return;
            }
            if (trackDuration <= 0) {
              if (hoverRatio !== null) setHoverRatio(null);
              return;
            }
            if (dist >= 12.5) {
              setHoverRatio(raw);
            } else if (hoverRatio !== null) {
              setHoverRatio(null);
            }
          }}
          onPointerUp={(e) => {
            const s = dialScrubRef.current;
            if (!s) return;
            e.stopPropagation();
            dialScrubRef.current = null;
            window.dlsiteApi.setSubtitleInteracting(false);
            try {
              e.currentTarget.releasePointerCapture(s.pointerId);
            } catch {
              // ignore
            }
            const finalRatio = s.ratio;
            setScrubRatio(null);
            if (trackDuration > 0) {
              optimisticTrackRef.current = { ratio: finalRatio, untilMs: performance.now() + 450 };
              setTrackRatio(finalRatio);
              window.dlsiteApi.seekAudioFromSubtitle(finalRatio * trackDuration);
            }
          }}
          onPointerCancel={(e) => {
            const s = dialScrubRef.current;
            if (!s) return;
            dialScrubRef.current = null;
            setScrubRatio(null);
            setHoverRatio(null);
            window.dlsiteApi.setSubtitleInteracting(false);
            try {
              e.currentTarget.releasePointerCapture(s.pointerId);
            } catch {
              // ignore
            }
          }}
        >
          {trackDuration > 0 && tipRatio !== null && (
            <div className="ktv-dial-tip" aria-hidden="true">
              {formatClock(previewSec)} / {formatClock(trackDuration)}
            </div>
          )}
          <svg
            className="ktv-dial-ring"
            width="46"
            height="46"
            viewBox="0 0 46 46"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ktvDialGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#7dd3fc" />
              </linearGradient>
              <linearGradient id="ktvDialGradActive" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7dd3fc" />
                <stop offset="50%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#a5f3fc" />
              </linearGradient>
            </defs>
            <circle
              className="ktv-dial-track"
              cx={dialCenter}
              cy={dialCenter}
              r={dialRadius}
              fill="none"
            />
            {trackDuration > 0 && hoverRatio !== null && !isScrubbing && (
              <circle
                className="ktv-dial-preview"
                cx={dialCenter}
                cy={dialCenter}
                r={dialRadius}
                fill="none"
                strokeDasharray={dialCircumference}
                strokeDashoffset={hoverDashOffset}
                transform={`rotate(-90 ${dialCenter} ${dialCenter})`}
              />
            )}
            {trackDuration > 0 && (
              <>
                <circle
                  className="ktv-dial-progress"
                  cx={dialCenter}
                  cy={dialCenter}
                  r={dialRadius}
                  fill="none"
                  stroke={isRingActive ? 'url(#ktvDialGradActive)' : 'url(#ktvDialGrad)'}
                  strokeDasharray={dialCircumference}
                  strokeDashoffset={dialDashOffset}
                  transform={`rotate(-90 ${dialCenter} ${dialCenter})`}
                />
                {hoverRatio !== null && !isScrubbing && (
                  <circle
                    className="ktv-dial-hover-dot"
                    cx={hoverDotX}
                    cy={hoverDotY}
                    r={2.8}
                  />
                )}
                <circle
                  className="ktv-dial-thumb"
                  cx={dialThumbX}
                  cy={dialThumbY}
                  r={isScrubbing ? 4.4 : isRingHover ? 3.7 : 2.5}
                />
              </>
            )}
          </svg>
          <button
            type="button"
            className="ktv-dial-center"
            title={state.isPlaying ? '暂停' : '播放'}
            onPointerEnter={() => setHoverRatio(null)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              window.dlsiteApi.sendSubtitleAudioAction('togglePlay');
            }}
          >
            {state.isPlaying ? <Pause size={12} /> : <Play size={12} style={{ marginLeft: 1.5 }} />}
          </button>
        </div>
        <button
          type="button"
          className="ktv-top-btn"
          title="快进 15 秒"
          onClick={() => window.dlsiteApi.sendSubtitleAudioAction('seekForward15')}
        >
          <Seek15Icon direction="forward" />
        </button>
        <button
          type="button"
          className="ktv-top-btn"
          title="下一集"
          onClick={() => window.dlsiteApi.sendSubtitleAudioAction('next')}
        >
          <SkipForward size={13} />
        </button>
        <span className="ktv-top-sep" aria-hidden="true" />
        <button
          type="button"
          className={`ktv-top-btn ${prefs.locked ? 'is-active' : ''}`}
          title={prefs.locked ? '解锁字幕' : '锁定字幕'}
          onClick={() => setPrefs((prev) => ({ ...prev, locked: !prev.locked }))}
        >
          {prefs.locked ? <Lock size={13} /> : <Unlock size={13} />}
        </button>
        <button
          type="button"
          className="ktv-top-btn ktv-top-close"
          title="关闭桌面字幕"
          onClick={() => void window.dlsiteApi.closeSubtitleWindow()}
        >
          <X size={13} />
        </button>
      </div>

      <div
        className={`ktv-single-box ${prefs.locked ? 'is-locked' : ''}`}
        style={{
          opacity: prefs.opacity,
          backgroundColor: prefs.bgColor
        }}
        onPointerDown={(e) => {
          if (prefs.locked || e.button !== 0) return;
          dragRef.current = {
            pointerId: e.pointerId,
            startScreenX: e.screenX,
            startScreenY: e.screenY,
            moved: false
          };
          dragDirtyRef.current = false;
          window.dlsiteApi.startSubtitleDrag();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || prefs.locked) return;
          if (!d.moved) {
            const totalDist = Math.hypot(e.screenX - d.startScreenX, e.screenY - d.startScreenY);
            if (totalDist > 4) {
              d.moved = true;
              setIsDraggingWindow(true);
            }
          }
          if (d.moved) {
            dragDirtyRef.current = true;
            if (!dragInFlightRef.current && dragMoveRafRef.current === null) {
              dragMoveRafRef.current = window.requestAnimationFrame(() => {
                dragMoveRafRef.current = null;
                flushDragStep();
              });
            }
          }
        }}
        onPointerUp={(e) => {
          if (dragMoveRafRef.current !== null) {
            window.cancelAnimationFrame(dragMoveRafRef.current);
            dragMoveRafRef.current = null;
          }
          dragDirtyRef.current = false;
          const d = dragRef.current;
          dragRef.current = null;
          setIsDraggingWindow(false);
          window.dlsiteApi.endSubtitleDrag();
          if (prefs.locked || !d) return;
          try {
            e.currentTarget.releasePointerCapture(d.pointerId);
          } catch {
            // ignore
          }
          if (!d.moved) {
            if (clickTimerRef.current) {
              window.clearTimeout(clickTimerRef.current);
              clickTimerRef.current = null;
              window.dlsiteApi.focusSubtitleWork();
            } else {
              clickTimerRef.current = window.setTimeout(() => {
                clickTimerRef.current = null;
                window.dlsiteApi.toggleAudioFromSubtitle();
              }, 230);
            }
          }
        }}
        onPointerCancel={() => {
          if (dragMoveRafRef.current !== null) {
            window.cancelAnimationFrame(dragMoveRafRef.current);
            dragMoveRafRef.current = null;
          }
          dragDirtyRef.current = false;
          dragRef.current = null;
          setIsDraggingWindow(false);
          window.dlsiteApi.endSubtitleDrag();
        }}
      >
        <div
          className="ktv-karaoke-wrap"
          data-no-i18n="true"
          style={{ fontSize: `${prefs.fontSize}px` }}
        >
          <span
            className="ktv-karaoke-base"
            style={{ color: prefs.baseColor }}
          >
            {displayText}
          </span>
          {!prefs.disableSweep && (
            <span
              className="ktv-karaoke-fill"
              aria-hidden="true"
              style={{
                color: prefs.activeColor,
                clipPath: `inset(0 ${(100 - fillPercent).toFixed(2)}% 0 0)`
              }}
            >
              {displayText}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
