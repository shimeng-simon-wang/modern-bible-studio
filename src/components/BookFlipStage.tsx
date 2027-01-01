import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import {
  computeBookSpreadMetrics,
  formatBookPageLabel,
  type BookSpreadMetrics,
} from '../lib/readerPrefs';
import type { LayoutMode } from '../lib/types';

interface BookFlipStageProps {
  chapterKey: string;
  resetKey?: string;
  layoutKey: string;
  chapterTitleLabel: string;
  layout: LayoutMode;
  fontScale: number;
  initialEdge: 'start' | 'end';
  targetVerse: number | null;
  /** When true, re-snap to targetVerse whenever pagination reflows (e.g. an open study panel grows). */
  followTargetOnReflow?: boolean;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onExitFlipMode: () => void;
  onProgressChange?: (percent: number) => void;
  children: ReactNode;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, summary, label, [role="button"], details summary';

/** True when a modal dialog or an open popover (settings / audio hub) should own keyboard input. */
function isModalUiOpen(): boolean {
  if (document.querySelector('dialog[open]')) return true;
  try {
    return Boolean(document.querySelector('[popover]:popover-open'));
  } catch {
    return false;
  }
}

export function BookFlipStage({
  chapterKey,
  resetKey,
  layoutKey,
  chapterTitleLabel,
  layout,
  fontScale,
  initialEdge,
  targetVerse,
  followTargetOnReflow = false,
  hasPrevChapter,
  hasNextChapter,
  onPrevChapter,
  onNextChapter,
  onExitFlipMode,
  onProgressChange,
  children,
}: BookFlipStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [viewportSize, setViewportSize] = useState({ width: 960, height: 600 });
  const [scrollWidth, setScrollWidth] = useState(960);
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [dragDx, setDragDx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [turnPulse, setTurnPulse] = useState<'next' | 'prev' | null>(null);

  const pendingEdgeRef = useRef<'start' | 'end' | null>(initialEdge);
  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    lockedAxis: 'x' | 'y' | null;
    active: boolean;
    dx: number;
  }>({ startX: 0, startY: 0, lockedAxis: null, active: false, dx: 0 });
  const pulseTimerRef = useRef<number | null>(null);

  const metrics: BookSpreadMetrics = computeBookSpreadMetrics({
    viewportWidth: viewportSize.width,
    layout,
    scrollWidth,
  });

  const effectiveResetKey = resetKey || chapterKey;

  // Reset initial edge synchronously whenever chapter or Bible translation/language changes
  useLayoutEffect(() => {
    pendingEdgeRef.current = initialEdge;
    if (initialEdge === 'start') {
      setSpreadIndex(0);
    }
  }, [effectiveResetKey, initialEdge]);

  const measureLayout = useCallback(() => {
    const vp = viewportRef.current;
    const track = trackRef.current;
    if (!vp || !track) return;
    if (vp.scrollLeft !== 0) vp.scrollLeft = 0;
    if (vp.scrollTop !== 0) vp.scrollTop = 0;
    const rect = vp.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(220, Math.floor(rect.height));
    setViewportSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));

    // Measure scrollWidth on next frame after column-width/height apply
    requestAnimationFrame(() => {
      if (!trackRef.current || !viewportRef.current) return;
      viewportRef.current.scrollLeft = 0;
      viewportRef.current.scrollTop = 0;
      const sw = trackRef.current.scrollWidth;
      setScrollWidth(sw);

      const m = computeBookSpreadMetrics({
        viewportWidth: Math.max(240, Math.floor(viewportRef.current.getBoundingClientRect().width)),
        layout,
        scrollWidth: sw,
      });

      if (pendingEdgeRef.current === 'end') {
        pendingEdgeRef.current = null;
        setSpreadIndex(Math.max(0, m.totalSpreads - 1));
      } else if (pendingEdgeRef.current === 'start') {
        pendingEdgeRef.current = null;
        setSpreadIndex(0);
      } else {
        setSpreadIndex((prev) => Math.max(0, Math.min(prev, m.totalSpreads - 1)));
      }
    });
  }, [layout]);

  // Measure on mount, chapter change, appMode/layout/font change, resize, font load, and drawer mutations
  useLayoutEffect(() => {
    measureLayout();
    const vp = viewportRef.current;
    const track = trackRef.current;
    if (!vp || !track) return;

    const ro = new ResizeObserver(() => measureLayout());
    ro.observe(vp);

    const mo = new MutationObserver(() => measureLayout());
    mo.observe(track, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'class'] });

    const onFontsReady = () => measureLayout();
    document.fonts?.ready?.then(onFontsReady).catch(() => {});

    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [chapterKey, layoutKey, layout, fontScale, measureLayout]);

  // Jump cleanly to target verse spread when searching / clicking canticle / active audio syncing
  useEffect(() => {
    if (!targetVerse) return;
    const raf = requestAnimationFrame(() => {
      const track = trackRef.current;
      const vp = viewportRef.current;
      if (!track || !vp) return;
      vp.scrollLeft = 0;
      vp.scrollTop = 0;
      const el = document.getElementById(`v-${targetVerse}`);
      if (!el) return;
      const trackRect = track.getBoundingClientRect();
      const elRect = el.getClientRects()[0] || el.getBoundingClientRect();
      const relLeft = elRect.left - trackRect.left;
      if (relLeft >= -16) {
        const m = computeBookSpreadMetrics({
          viewportWidth: Math.max(240, Math.floor(vp.getBoundingClientRect().width)),
          layout,
          scrollWidth: track.scrollWidth,
        });
        const idx = Math.max(0, Math.min(m.totalSpreads - 1, Math.floor((Math.max(0, relLeft) + 12) / m.spreadStride)));
        pendingEdgeRef.current = null;
        setSpreadIndex((prev) => (prev === idx ? prev : idx));
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [targetVerse, chapterKey, layoutKey, layout, viewportSize.width, viewportSize.height, followTargetOnReflow ? scrollWidth : 0]);

  // Report subtle chapter progress to top hairline bar
  useEffect(() => {
    if (!onProgressChange) return;
    if (metrics.totalSpreads <= 1) {
      onProgressChange(100);
    } else {
      onProgressChange(Math.round((spreadIndex / (metrics.totalSpreads - 1)) * 100));
    }
  }, [spreadIndex, metrics.totalSpreads, onProgressChange]);

  const triggerTurnPulse = useCallback((dir: 'next' | 'prev') => {
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    setTurnPulse(dir);
    pulseTimerRef.current = window.setTimeout(() => {
      setTurnPulse(null);
      pulseTimerRef.current = null;
    }, 300);
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const goNext = useCallback(() => {
    if (spreadIndex < metrics.totalSpreads - 1) {
      setSpreadIndex((prev) => Math.min(metrics.totalSpreads - 1, prev + 1));
      triggerTurnPulse('next');
    } else if (hasNextChapter) {
      triggerTurnPulse('next');
      onNextChapter();
    }
  }, [spreadIndex, metrics.totalSpreads, hasNextChapter, onNextChapter, triggerTurnPulse]);

  const goPrev = useCallback(() => {
    if (spreadIndex > 0) {
      setSpreadIndex((prev) => Math.max(0, prev - 1));
      triggerTurnPulse('prev');
    } else if (hasPrevChapter) {
      triggerTurnPulse('prev');
      onPrevChapter();
    }
  }, [spreadIndex, hasPrevChapter, onPrevChapter, triggerTurnPulse]);

  // Keyboard arrow & PageUp/PageDown turning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isModalUiOpen()) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

  // Natural finger-tracking swipe gestures
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"], textarea, select')) return;
    const t = e.touches[0];
    touchStateRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      lockedAxis: null,
      active: true,
      dx: 0,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const st = touchStateRef.current;
    if (!st.active || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;

    if (!st.lockedAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      st.lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (st.lockedAxis !== 'x') return;

    setIsDragging(true);
    const atStartEdge = spreadIndex === 0 && !hasPrevChapter && dx > 0;
    const atEndEdge = spreadIndex >= metrics.totalSpreads - 1 && !hasNextChapter && dx < 0;
    const nextDx = atStartEdge || atEndEdge ? dx * 0.22 : dx * 0.92;
    st.dx = nextDx;
    setDragDx(nextDx);
  };

  const handleTouchEnd = () => {
    const st = touchStateRef.current;
    if (!st.active) return;
    st.active = false;
    const threshold = Math.min(64, viewportSize.width * 0.14);
    // Read from the ref: the last touchmove's setState may not have re-rendered yet on a fast flick
    const finalDx = st.dx;
    setIsDragging(false);
    setDragDx(0);
    if (st.lockedAxis === 'x') {
      if (finalDx <= -threshold) {
        goNext();
      } else if (finalDx >= threshold) {
        goPrev();
      }
    }
  };

  // Gentle left/right page-edge tap on empty paper margin (preserves text selection & interactive controls)
  const handleViewportClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    if (window.getSelection()?.toString()) return;
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.12) {
      goPrev();
    } else if (relX > 0.88) {
      goNext();
    }
  };

  const showBookSpine =
    viewportSize.width >= 880 &&
    (metrics.columnsPerSpread === 2 || layout === 'parallel');

  const trackStyle: CSSProperties = {
    height: `${viewportSize.height}px`,
    columnWidth: `${metrics.columnWidth}px`,
    columnGap: `${metrics.columnGap}px`,
    columnFill: 'auto',
    transform: `translate3d(${-(spreadIndex * metrics.spreadStride) + dragDx}px, 0, 0)`,
  };

  const pageLabel = formatBookPageLabel(spreadIndex, metrics);
  const canGoPrev = spreadIndex > 0 || hasPrevChapter;
  const canGoNext = spreadIndex < metrics.totalSpreads - 1 || hasNextChapter;

  return (
    <div className="book-flip-shell" data-testid="book-flip-stage">
      <div
        className={`book-spread-paper ${showBookSpine ? 'has-book-spine' : ''} ${metrics.columnsPerSpread === 2 ? 'is-two-page-spread' : 'is-single-spread'}`}
      >
        <button
          type="button"
          className="book-edge-turn-btn book-edge-prev"
          onClick={goPrev}
          disabled={!canGoPrev}
          aria-label={spreadIndex > 0 ? 'Previous page' : 'Previous chapter'}
          title={spreadIndex > 0 ? '上一页 (←)' : '上一章 (←)'}
          data-testid="book-edge-prev-btn"
        >
          ‹
        </button>

        <div
          ref={viewportRef}
          className="book-viewport"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onClick={handleViewportClick}
        >
          <div
            ref={trackRef}
            className={`book-track ${isDragging ? 'is-dragging' : ''}`}
            style={trackStyle}
          >
            {children}
          </div>

          {turnPulse && (
            <div
              className={`book-turn-sheen book-turn-${turnPulse}`}
              aria-hidden="true"
            />
          )}
        </div>

        <button
          type="button"
          className="book-edge-turn-btn book-edge-next"
          onClick={goNext}
          disabled={!canGoNext}
          aria-label={spreadIndex < metrics.totalSpreads - 1 ? 'Next page' : 'Next chapter'}
          title={spreadIndex < metrics.totalSpreads - 1 ? '下一页 (→)' : '下一章 (→)'}
          data-testid="book-edge-next-btn"
        >
          ›
        </button>
      </div>

      <nav className="book-footer-bar" aria-label="Book page navigation" data-testid="book-footer-bar">
        <button
          type="button"
          className="micro-btn book-footer-turn-btn"
          onClick={goPrev}
          disabled={!canGoPrev}
          data-testid="book-prev-page-btn"
        >
          {spreadIndex > 0 ? '‹ 上一页' : '‹ 上一章'}
        </button>

        <div className="book-footer-center">
          <span className="book-footer-title">{chapterTitleLabel}</span>
          <span className="book-footer-pages" data-testid="book-page-indicator">
            {pageLabel}
          </span>
          {metrics.totalSpreads > 1 && (
            <input
              type="range"
              className="book-page-scrubber"
              min={0}
              max={metrics.totalSpreads - 1}
              step={1}
              value={spreadIndex}
              aria-label="Jump to page in chapter"
              aria-valuetext={pageLabel}
              onChange={(e) => setSpreadIndex(Number(e.target.value))}
              data-testid="book-page-scrubber"
            />
          )}
        </div>

        <div className="book-footer-right">
          <button
            type="button"
            className="micro-btn"
            onClick={onExitFlipMode}
            title="Switch back to vertical scroll mode"
            data-testid="exit-flip-mode-btn"
          >
            滚动
          </button>
          <button
            type="button"
            className="micro-btn book-footer-turn-btn"
            onClick={goNext}
            disabled={!canGoNext}
            data-testid="book-next-page-btn"
          >
            {spreadIndex < metrics.totalSpreads - 1 ? '下一页 ›' : '下一章 ›'}
          </button>
        </div>
      </nav>
    </div>
  );
}
