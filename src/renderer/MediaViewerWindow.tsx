import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  List,
  Maximize2,
  Minimize2,
  ScrollText,
  Square,
  X
} from 'lucide-react';
import type { MediaViewerPayload, PlayTreeNode } from '../shared/types';

const PUZZLE_BLOCK_SIZE = 128;

class MersenneTwister {
  private mt: number[] = new Array(624);
  private index = 624;

  constructor(seed: number) {
    this.mt[0] = seed >>> 0;
    for (let i = 1; i < 624; i++) {
      this.mt[i] = (Math.imul(1812433253, this.mt[i - 1] ^ (this.mt[i - 1] >>> 30)) + i) >>> 0;
    }
  }

  private twist(): void {
    for (let i = 0; i < 624; i++) {
      const y = (this.mt[i] & 0x80000000) + (this.mt[(i + 1) % 624] & 0x7fffffff);
      let next = y >>> 1;
      if (y % 2 !== 0) next ^= 0x9908b0df;
      this.mt[i] = this.mt[(i + 397) % 624] ^ next;
    }
    this.index = 0;
  }

  random(): number {
    if (this.index >= 624) this.twist();
    let v = this.mt[this.index++];
    v ^= v >>> 11;
    v ^= (v << 7) & 0x9d2c5680;
    v ^= (v << 15) & 0xefc60000;
    v ^= v >>> 18;
    return (v >>> 0) * (1 / 4294967296);
  }
}

export function PlayImageCanvas({
  file,
  descramble,
  lazy = false,
  className = 'mv-image-canvas'
}: {
  file: PlayTreeNode;
  descramble: boolean;
  lazy?: boolean;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(!lazy);
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!lazy) {
      setShouldLoad(true);
      return;
    }
    if (shouldLoad) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldLoad(true);
          io.disconnect();
        }
      },
      { rootMargin: '900px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [lazy, shouldLoad, file.mediaUrl]);

  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    let autoRetryTimer: number | null = null;
    setLoading(true);
    setErrMsg('');

    const rawUrl = file.mediaUrl || '';
    if (!rawUrl) {
      setLoading(false);
      setErrMsg('无法获取图片地址');
      return;
    }

    const loadImg = (attempt: number) => {
      const sep = rawUrl.includes('?') ? '&' : '?';
      const url = attempt > 0 || retryTick > 0 ? `${rawUrl}${sep}_r=${retryTick}_${attempt}` : rawUrl;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const targetW = file.width || img.naturalWidth;
        const targetH = file.height || img.naturalHeight;
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const optName = file.optimizedName || '';
        const seed = optName.length >= 12 ? parseInt(optName.substring(5, 12), 16) : NaN;
        const canUnscramble = descramble && Number.isFinite(seed) && targetW > 0 && targetH > 0;

        if (!canUnscramble) {
          ctx.drawImage(img, 0, 0, targetW, targetH);
        } else {
          const cropW = Math.ceil(targetW / PUZZLE_BLOCK_SIZE);
          const cropH = Math.ceil(targetH / PUZZLE_BLOCK_SIZE);
          const values = Array.from({ length: cropW * cropH }, (_, i) => i);
          const rng = new MersenneTwister(seed);
          for (let i = values.length - 1; i > 0; i--) {
            const j = Math.floor(rng.random() * (i + 1));
            [values[i], values[j]] = [values[j], values[i]];
          }
          const overflowW = Math.max(0, img.naturalWidth - targetW);
          const overflowH = Math.max(0, img.naturalHeight - targetH);

          for (let index = 0; index < values.length; index++) {
            const val = values[index];
            const sx = PUZZLE_BLOCK_SIZE * (index % cropW);
            const sy = PUZZLE_BLOCK_SIZE * Math.floor(index / cropW);
            const dx = PUZZLE_BLOCK_SIZE * (val % cropW);
            const dy = PUZZLE_BLOCK_SIZE * Math.floor(val / cropW);
            const w =
              dx + PUZZLE_BLOCK_SIZE === PUZZLE_BLOCK_SIZE * cropW
                ? PUZZLE_BLOCK_SIZE - overflowW
                : PUZZLE_BLOCK_SIZE;
            const h =
              dy + PUZZLE_BLOCK_SIZE === PUZZLE_BLOCK_SIZE * cropH
                ? PUZZLE_BLOCK_SIZE - overflowH
                : PUZZLE_BLOCK_SIZE;
            if (w > 0 && h > 0) {
              ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h);
            }
          }
        }
        setLoading(false);
      };
      img.onerror = () => {
        if (cancelled) return;
        if (attempt < 1) {
          autoRetryTimer = window.setTimeout(() => {
            if (!cancelled) loadImg(attempt + 1);
          }, 500);
          return;
        }
        setLoading(false);
        setErrMsg('图片加载失败');
      };
      img.src = url;
    };

    loadImg(0);

    return () => {
      cancelled = true;
      if (autoRetryTimer !== null) window.clearTimeout(autoRetryTimer);
    };
  }, [shouldLoad, file.mediaUrl, file.width, file.height, file.optimizedName, descramble, retryTick]);

  return (
    <div ref={wrapRef} className="mv-canvas-wrap">
      {(!shouldLoad || loading) && !errMsg && <div className="mv-loading-tip">正在加载页面...</div>}
      {errMsg && (
        <div className="mv-error-tip">
          <span>{errMsg}</span>
          <button
            type="button"
            className="mv-btn"
            style={{ marginLeft: 10 }}
            onClick={(e) => {
              e.stopPropagation();
              setRetryTick((t) => t + 1);
            }}
          >
            点击重试
          </button>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={className}
        style={{ display: errMsg || !shouldLoad ? 'none' : 'block' }}
      />
    </div>
  );
}

function parseSessionIdFromHash(): string {
  const hash = window.location.hash || '';
  const qIdx = hash.indexOf('?');
  if (qIdx < 0) return '';
  const params = new URLSearchParams(hash.slice(qIdx + 1));
  return params.get('session') || '';
}

export function MediaViewerWindow() {
  const [payload, setPayload] = useState<MediaViewerPayload | null>(null);
  const [index, setIndex] = useState(0);
  const [descramble, setDescramble] = useState(true);
  const [readMode, setReadMode] = useState<'single' | 'scroll'>('single');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [pdfBlobUrl, setPdfBlobUrl] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const load = () => {
      const sid = parseSessionIdFromHash();
      if (!sid) return;
      window.dlsiteApi
        .getMediaViewerPayload(sid)
        .then((data) => {
          if (!data) return;
          setPayload(data);
          const idx = Math.max(0, Math.min(data.items.length - 1, data.initialIndex || 0));
          setIndex(idx);
          const initItem = data.items[idx];
          setDescramble(Boolean(initItem?.crypt));
        })
        .catch(() => {});
    };
    load();
    window.addEventListener('hashchange', load);
    return () => window.removeEventListener('hashchange', load);
  }, []);

  // Auto-hide top/bottom overlay chrome after 3s of mouse inactivity
  const bumpChrome = () => {
    setChromeVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!showDrawer) setChromeVisible(false);
    }, 3000);
  };

  useEffect(() => {
    bumpChrome();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [showDrawer]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isFullscreen) {
          void window.dlsiteApi.toggleMediaWindowFullscreen().then((next) => setIsFullscreen(next));
        } else {
          void window.dlsiteApi.closeMediaWindow();
        }
        return;
      }
      if (!payload) return;
      if (payload.kind === 'image' && readMode === 'single') {
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
          e.preventDefault();
          setIndex((i) => Math.min(payload.items.length - 1, i + 1));
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          setIndex((i) => Math.max(0, i - 1));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payload, readMode, isFullscreen]);

  const handleToggleFullscreen = async () => {
    const next = await window.dlsiteApi.toggleMediaWindowFullscreen();
    setIsFullscreen(next);
  };

  // Preload next 2 pages silently in single-page image reader mode
  useEffect(() => {
    if (!payload || payload.kind !== 'image' || readMode !== 'single') return;
    const preloads: HTMLImageElement[] = [];
    for (let offset = 1; offset <= 2; offset++) {
      const next = payload.items[index + offset];
      if (next?.mediaUrl) {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.src = next.mediaUrl;
        preloads.push(im);
      }
    }
    return () => {
      preloads.length = 0;
    };
  }, [payload, index, readMode]);

  const currentItemForPdf = payload && payload.kind === 'pdf' ? payload.items[index] || payload.items[0] : null;
  useEffect(() => {
    if (!currentItemForPdf?.mediaUrl) {
      setPdfBlobUrl('');
      setPdfLoading(false);
      setPdfError('');
      return;
    }
    let cancelled = false;
    let createdUrl = '';
    setPdfLoading(true);
    setPdfError('');
    setPdfBlobUrl('');

    fetch(currentItemForPdf.mediaUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const blob = new Blob([buf], { type: 'application/pdf' });
        createdUrl = URL.createObjectURL(blob);
        if (!cancelled) setPdfBlobUrl(createdUrl);
      })
      .catch((err) => {
        if (!cancelled) {
          setPdfError(`加载 PDF 失败：${err instanceof Error ? err.message : String(err)}`);
        }
      })
      .finally(() => {
        if (!cancelled) setPdfLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [currentItemForPdf?.mediaUrl]);

  if (!payload || payload.items.length === 0) {
    return (
      <div className="mv-root">
        <div className="mv-empty">正在载入媒体内容...</div>
      </div>
    );
  }

  const currentItem = payload.items[index] || payload.items[0];
  const isVideo = payload.kind === 'video';
  const isPdf = payload.kind === 'pdf';
  const isImage = payload.kind === 'image';

  return (
    <div
      className="mv-root"
      onMouseMove={bumpChrome}
      onWheel={(e) => {
        if (isImage && readMode === 'single') {
          if (e.deltaY > 25) {
            setIndex((i) => Math.min(payload.items.length - 1, i + 1));
          } else if (e.deltaY < -25) {
            setIndex((i) => Math.max(0, i - 1));
          }
        }
      }}
    >
      {/* Top Overlay Header */}
      <header className={`mv-topbar ${chromeVisible || showDrawer || isPdf ? 'visible' : 'hidden'}`}>
        <div className="mv-topbar-left">
          <span className="mv-badge">{isVideo ? '动画播放' : isPdf ? 'PDF 阅读' : '漫画 / 图集'}</span>
          <span className="mv-title" title={payload.workTitle}>
            {payload.workTitle}
          </span>
          <span className="mv-sub">{currentItem.name}</span>
          <span className="mv-counter">
            {index + 1} / {payload.items.length}
          </span>
        </div>

        <div className="mv-topbar-actions">
          {isImage && (
            <>
              <button
                type="button"
                className="mv-btn"
                onClick={() => setReadMode((m) => (m === 'single' ? 'scroll' : 'single'))}
              >
                {readMode === 'single' ? <ScrollText size={15} /> : <Square size={15} />}
                <span>{readMode === 'single' ? '切换滚屏' : '切换单页'}</span>
              </button>
              <button
                type="button"
                className="mv-btn"
                onClick={() => setDescramble((v) => !v)}
              >
                <span>{descramble ? '拼图解码: 开' : '拼图解码: 关'}</span>
              </button>
            </>
          )}
          {payload.items.length > 1 && (
            <button
              type="button"
              className={`mv-btn ${showDrawer ? 'active' : ''}`}
              onClick={() => setShowDrawer((v) => !v)}
            >
              <List size={15} />
              <span>{isVideo ? '选集' : '目录'}</span>
            </button>
          )}
          <button type="button" className="mv-btn" onClick={() => void handleToggleFullscreen()}>
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            <span>{isFullscreen ? '窗口化' : '全屏'}</span>
          </button>
          <button
            type="button"
            className="mv-btn mv-btn-close"
            onClick={() => void window.dlsiteApi.closeMediaWindow()}
          >
            <X size={16} />
            <span>关闭 (ESC)</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className={`mv-stage ${isImage && readMode === 'scroll' ? 'scroll-mode' : ''} ${isPdf ? 'pdf-mode' : ''}`}>
        {isVideo ? (
          <video
            key={currentItem.mediaUrl}
            className="mv-video"
            src={currentItem.mediaUrl}
            controls
            autoPlay
            playsInline
            onEnded={() => {
              if (index + 1 < payload.items.length) {
                setIndex(index + 1);
              }
            }}
          />
        ) : isPdf ? (
          pdfLoading ? (
            <div className="mv-empty">正在载入 PDF 文档...</div>
          ) : pdfError ? (
            <div className="mv-error-tip">{pdfError}</div>
          ) : pdfBlobUrl ? (
            <iframe className="mv-pdf-frame" src={pdfBlobUrl} title={currentItem.name} />
          ) : null
        ) : readMode === 'single' ? (
          <div
            className="mv-single-page"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - rect.left;
              if (x < rect.width * 0.35) {
                setIndex((i) => Math.max(0, i - 1));
              } else {
                setIndex((i) => Math.min(payload.items.length - 1, i + 1));
              }
            }}
          >
            <PlayImageCanvas file={currentItem} descramble={descramble} className="mv-image-single" />
          </div>
        ) : (
          <div className="mv-scroll-pages">
            {payload.items.map((item, idx) => (
              <div key={item.path} className="mv-scroll-page-item">
                <PlayImageCanvas
                  file={item}
                  descramble={descramble}
                  lazy
                  className="mv-image-scroll"
                />
                <div className="mv-scroll-page-num">
                  {idx + 1} / {payload.items.length}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Bottom Bar for Single-Page Manga Navigation */}
      {isImage && readMode === 'single' && payload.items.length > 1 && (
        <footer className={`mv-bottombar ${chromeVisible || showDrawer ? 'visible' : 'hidden'}`}>
          <button
            type="button"
            className="mv-btn"
            disabled={index <= 0}
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft size={16} /> 上一页
          </button>
          <input
            type="range"
            className="mv-page-slider"
            min={0}
            max={Math.max(0, payload.items.length - 1)}
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          />
          <span className="mv-counter">
            {index + 1} / {payload.items.length}
          </span>
          <button
            type="button"
            className="mv-btn"
            disabled={index >= payload.items.length - 1}
            onClick={() => setIndex((i) => Math.min(payload.items.length - 1, i + 1))}
          >
            下一页 <ChevronRight size={16} />
          </button>
        </footer>
      )}

      {/* Episode / Page List Drawer */}
      {showDrawer && (
        <aside className="mv-drawer">
          <div className="mv-drawer-head">
            <span>{isVideo ? `选集列表 (${payload.items.length})` : `页面列表 (${payload.items.length})`}</span>
            <button type="button" className="mv-icon-btn" onClick={() => setShowDrawer(false)}>
              <X size={15} />
            </button>
          </div>
          <div className="mv-drawer-list">
            {payload.items.map((item, i) => (
              <button
                key={item.path}
                type="button"
                className={`mv-drawer-item ${i === index ? 'active' : ''}`}
                onClick={() => {
                  setIndex(i);
                  if (isVideo) setShowDrawer(false);
                }}
              >
                <span className="mv-drawer-idx">{String(i + 1).padStart(2, '0')}</span>
                <span className="mv-drawer-name">{item.name}</span>
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
