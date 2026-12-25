import React, { useEffect, useRef, useState } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import type { SubtitleOverlayState, SubtitlePrefs } from '../shared/types';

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

  const syncedAtRef = useRef<number>(performance.now());
  const clickTimerRef = useRef<number | null>(null);
  const isHoveringActionsRef = useRef<boolean>(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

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
  }, [prefs]);

  useEffect(() => {
    if (prefs.locked) {
      dragRef.current = null;
      if (clickTimerRef.current) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      window.dlsiteApi.setSubtitleIgnoreMouse(!isHoveringActionsRef.current);
    } else {
      window.dlsiteApi.setSubtitleIgnoreMouse(false);
    }
  }, [prefs.locked]);

  useEffect(() => {
    const onBlur = () => {
      if (prefs.locked) {
        isHoveringActionsRef.current = false;
        window.dlsiteApi.setSubtitleIgnoreMouse(true);
      }
    };
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
    };
  }, [prefs.locked]);

  useEffect(() => {
    window.dlsiteApi
      .getSubtitleState()
      .then((initial) => {
        if (initial) {
          syncedAtRef.current = performance.now();
          setState(initial);
          setProgress(computeProgress(initial, performance.now(), syncedAtRef.current));
        }
      })
      .catch(() => {});

    const offState = window.dlsiteApi.onSubtitleState((next) => {
      syncedAtRef.current = performance.now();
      setState(next);
      setProgress(computeProgress(next, performance.now(), syncedAtRef.current));
    });

    const offPrefs = window.dlsiteApi.onSubtitlePrefsChange((patch) => {
      setPrefs((prev) => ({ ...prev, ...patch }));
    });

    return () => {
      offState();
      offPrefs();
    };
  }, []);

  // 60fps smooth KTV karaoke progress interpolation while audio is playing
  useEffect(() => {
    if (!state.isPlaying || prefs.disableSweep) {
      setProgress(computeProgress(state, performance.now(), syncedAtRef.current));
      return;
    }
    let rafId = 0;
    const tick = () => {
      const p = computeProgress(state, performance.now(), syncedAtRef.current);
      setProgress(p);
      if (p < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [state, prefs.disableSweep]);

  const displayText = state.text?.trim() || state.trackTitle || '等待台本字幕...';
  const fillPercent = Math.max(0, Math.min(100, progress * 100));

  return (
    <div
      className={`ktv-root ${prefs.locked ? 'locked' : 'unlocked'}`}
      onContextMenu={(e) => {
        e.preventDefault();
        if (prefs.locked) return;
        window.dlsiteApi.showSubtitleContextMenu(prefs);
      }}
    >
      <div
        className="ktv-top-actions"
        onMouseEnter={() => {
          isHoveringActionsRef.current = true;
          if (prefs.locked) {
            window.dlsiteApi.setSubtitleIgnoreMouse(false);
          }
        }}
        onMouseLeave={() => {
          isHoveringActionsRef.current = false;
          if (prefs.locked) {
            window.dlsiteApi.setSubtitleIgnoreMouse(true);
          }
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <button
          type="button"
          className={`ktv-top-btn ${prefs.locked ? 'is-active' : ''}`}
          title={prefs.locked ? '解锁字幕' : '锁定字幕'}
          onClick={() => setPrefs((prev) => ({ ...prev, locked: !prev.locked }))}
        >
          {prefs.locked ? <Lock size={15} /> : <Unlock size={15} />}
        </button>
        <button
          type="button"
          className="ktv-top-btn ktv-top-close"
          title="关闭桌面字幕"
          onClick={() => void window.dlsiteApi.closeSubtitleWindow()}
        >
          <X size={15} />
        </button>
      </div>

      <div
        className={`ktv-single-box ${prefs.locked ? 'is-locked' : ''}`}
        style={{
          opacity: prefs.opacity,
          backgroundColor: prefs.bgColor
        }}
        title={
          prefs.locked
            ? undefined
            : '拖动移动位置 · 单击暂停/继续 · 双击跳转到播放页 · 右键设置'
        }
        onPointerDown={(e) => {
          if (prefs.locked || e.button !== 0) return;
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.screenX,
            startY: e.screenY,
            lastX: e.screenX,
            lastY: e.screenY,
            moved: false
          };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || prefs.locked) return;
          const totalDist = Math.hypot(e.screenX - d.startX, e.screenY - d.startY);
          if (!d.moved && totalDist > 4) {
            d.moved = true;
          }
          if (d.moved) {
            const dx = e.screenX - d.lastX;
            const dy = e.screenY - d.lastY;
            if (dx !== 0 || dy !== 0) {
              d.lastX = e.screenX;
              d.lastY = e.screenY;
              window.dlsiteApi.moveSubtitleWindow(dx, dy);
            }
          }
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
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
          dragRef.current = null;
        }}
      >
        <div
          className="ktv-karaoke-wrap"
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
