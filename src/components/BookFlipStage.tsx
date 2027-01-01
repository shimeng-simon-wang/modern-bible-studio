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
  resolveSpreadForVerseProgress,
  type BookSpreadMetrics,
  type SpreadFragment,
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
  /** Normalized 0..1 progress inside `targetVerse` when driven by live audio playback. */
  targetVerseProgress?: number;
  /** True when `targetVerse` tracks live audio (enables mid-verse page turning across split spreads). */
  targetVerseAudioActive?: boolean;
  /** Spoken audio language ('zh' | 'en') so bilingual rows measure the language currently being read. */
  spokenLang?: 'zh' | 'en';
  /**
   * Verse to keep on screen across a language / script switch. A new object (even for the same
   * verse) re-anchors once after the next reflow, then normal paging resumes.
   */
  anchorVerse?: { verse: number } | null;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  immersive?: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onExitFlipMode: () => void;
  onToggleImmersive?: () => void;
  onProgressChange?: (percent: number) => void;
  children: ReactNode;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, summary, label, [role="button"], details summary';

/** True when a modal dialog or an open popover (settings / audio hub) should own keyboard input. */
function isModalUiOpen(): boolean {
  if (document.querySelector('dialog[open], [data-testid="presentation-mode"]')) return true;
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
  targetVerseProgress = 0,
  targetVerseAudioActive = false,
  spokenLang = 'zh',
  anchorVerse = null,
  hasPrevChapter,
  hasNextChapter,
  immersive = false,
  onPrevChapter,
  onNextChapter,
  onExitFlipMode,
  onToggleImmersive,
  onProgressChange,
  children,
}: BookFlipStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [viewportSize, setViewportSize] = useState({ width: 960, height: 600 });
  const [scrollWidth, setScrollWidth] = useState(960);
  const [spreadIndex, setSpreadIndex] = useState(0);
  const spreadIndexRef = useRef(0);
  spreadIndexRef.current = spreadIndex;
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
  const pendingAnchorRef = useRef<number | null>(null);
  const anchorUntilRef = useRef<number>(0);
  const measureRafRef = useRef<number | null>(null);
  const lastAutoTurnRef = useRef<{ verse: number | null; spread: number; progress: number }>({
    verse: null,
    spread: -1,
    progress: 0,
  });
  const manualOverrideVerseRef = useRef<number | null>(null);
  const targetVerseRef = useRef<number | null>(targetVerse);
  targetVerseRef.current = targetVerse;

  const metrics: BookSpreadMetrics = computeBookSpreadMetrics({
    viewportWidth: viewportSize.width,
    layout,
    scrollWidth,
  });

  const effectiveResetKey = resetKey || chapterKey;

  /**
   * Spread index for verse `v`. When `useProgress` is true and the verse spans multiple pages
   * (e.g. flowing prose or long mobile verses), measures every line box via `Range.getClientRects()`
   * so Book-Flip turns smoothly to the continuation page right as audio crosses the page break.
   */
  const spreadIndexForVerse = useCallback(
    (v: number, progress = 0, useProgress = false): number | null => {
      const track = trackRef.current;
      const vp = viewportRef.current;
      if (!track || !vp) return null;
      vp.scrollLeft = 0;
      vp.scrollTop = 0;
      const el = document.getElementById(`v-${v}`);
      if (!el) return null;
      const trackRect = track.getBoundingClientRect();
      const textTarget = el.classList.contains('verse-row')
        ? spokenLang === 'en'
          ? el.querySelector('.verse-en') || el
          : el.querySelector('.verse-zh') || el
        : el;

      let rawRects: DOMRect[] = [];
      if (useProgress && typeof document.createRange === 'function') {
        try {
          const range = document.createRange();
          range.selectNodeContents(textTarget);
          rawRects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
        } catch {
          rawRects = [];
        }
      }
      if (rawRects.length === 0) {
        rawRects = Array.from(textTarget.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
      }
      if (rawRects.length === 0) {
        const br = el.getBoundingClientRect();
        if (br.width > 0 && br.height > 0) rawRects = [br];
      }
      if (rawRects.length === 0) return null;

      const m = computeBookSpreadMetrics({
        viewportWidth: Math.max(240, Math.floor(vp.getBoundingClientRect().width)),
        layout,
        scrollWidth: track.scrollWidth,
      });

      const fragments: SpreadFragment[] = [];
      for (const r of rawRects) {
        const relLeft = r.left - trackRect.left;
        if (relLeft < -16) continue;
        const sp = Math.max(0, Math.min(m.totalSpreads - 1, Math.floor((Math.max(0, relLeft) + 12) / m.spreadStride)));
        fragments.push({ spread: sp, weight: r.width });
      }
      if (fragments.length === 0) return null;

      if (!useProgress) {
        return fragments.reduce((min, f) => Math.min(min, f.spread), fragments[0].spread);
      }
      return resolveSpreadForVerseProgress(fragments, progress, 0.06);
    },
    [layout, spokenLang],
  );

  // A language/script switch keeps the reader on the same passage instead of jumping to page 1.
  useLayoutEffect(() => {
    if (anchorVerse) {
      pendingAnchorRef.current = anchorVerse.verse;
      anchorUntilRef.current = performance.now() + 350;
      pendingEdgeRef.current = null;
    }
  }, [anchorVerse]);

  // Reset initial edge & auto-turn guards synchronously whenever chapter changes
  useLayoutEffect(() => {
    pendingEdgeRef.current = initialEdge;
    lastAutoTurnRef.current = { verse: null, spread: -1, progress: 0 };
    manualOverrideVerseRef.current = null;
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

    // Cancel any stale measurement from an earlier mutation before scheduling the new one.
    if (measureRafRef.current != null) cancelAnimationFrame(measureRafRef.current);
    measureRafRef.current = requestAnimationFrame(() => {
      measureRafRef.current = null;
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

      if (pendingAnchorRef.current != null) {
        const idx = spreadIndexForVerse(pendingAnchorRef.current, 0, false);
        if (performance.now() >= anchorUntilRef.current) {
          pendingAnchorRef.current = null;
        }
        setSpreadIndex(idx ?? Math.max(0, Math.min(spreadIndexRef.current, m.totalSpreads - 1)));
      } else if (pendingEdgeRef.current === 'end') {
        pendingEdgeRef.current = null;
        setSpreadIndex(Math.max(0, m.totalSpreads - 1));
      } else if (pendingEdgeRef.current === 'start') {
        pendingEdgeRef.current = null;
        setSpreadIndex(0);
      } else {
        setSpreadIndex((prev) => Math.max(0, Math.min(prev, m.totalSpreads - 1)));
      }
    });
  }, [layout, spreadIndexForVerse]);

  // Measure on mount, chapter change, layout/font change, resize, font load, and drawer mutations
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
    document.fonts?.addEventListener?.('loadingdone', onFontsReady);

    const onViewportResize = () => measureLayout();
    window.visualViewport?.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onViewportResize);

    return () => {
      ro.disconnect();
      mo.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', onFontsReady);
      window.visualViewport?.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onViewportResize);
      if (measureRafRef.current != null) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
    };
  }, [chapterKey, layoutKey, layout, fontScale, immersive, measureLayout]);

  const triggerTurnPulse = useCallback((dir: 'next' | 'prev') => {
    pendingAnchorRef.current = null;
    anchorUntilRef.current = 0;
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    setTurnPulse(dir);
    pulseTimerRef.current = window.setTimeout(() => {
      setTurnPulse(null);
      pulseTimerRef.current = null;
    }, 300);
  }, []);

  // Jump cleanly to target verse (and advance mid-verse across split spreads during live audio playback)
  useEffect(() => {
    if (!targetVerse) {
      lastAutoTurnRef.current = { verse: null, spread: -1, progress: 0 };
      manualOverrideVerseRef.current = null;
      return;
    }
    if (manualOverrideVerseRef.current != null && manualOverrideVerseRef.current !== targetVerse) {
      manualOverrideVerseRef.current = null;
    }
    if (targetVerseAudioActive && manualOverrideVerseRef.current === targetVerse) {
      return;
    }

    const raf = requestAnimationFrame(() => {
      const idx = spreadIndexForVerse(targetVerse, targetVerseProgress, targetVerseAudioActive);
      if (idx == null) return;
      const prevAuto = lastAutoTurnRef.current;
      const sameVerseForward =
        targetVerseAudioActive &&
        prevAuto.verse === targetVerse &&
        targetVerseProgress >= prevAuto.progress - 0.15;

      // Stay monotonic within the same active verse so tiny timing jitter never flips backwards
      if (sameVerseForward && idx < prevAuto.spread) {
        lastAutoTurnRef.current = { verse: targetVerse, spread: prevAuto.spread, progress: targetVerseProgress };
        return;
      }

      pendingEdgeRef.current = null;
      const prevSpread = spreadIndexRef.current;
      lastAutoTurnRef.current = { verse: targetVerse, spread: idx, progress: targetVerseProgress };
      if (prevSpread !== idx) {
        setSpreadIndex(idx);
        if (targetVerseAudioActive) {
          triggerTurnPulse(idx > prevSpread ? 'next' : 'prev');
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [
    targetVerse,
    targetVerseProgress,
    targetVerseAudioActive,
    spreadIndexForVerse,
    triggerTurnPulse,
    chapterKey,
    layoutKey,
    layout,
    viewportSize.width,
    viewportSize.height,
  ]);

  // Report subtle chapter progress to top hairline bar
  useEffect(() => {
    if (!onProgressChange) return;
    if (metrics.totalSpreads <= 1) {
      onProgressChange(100);
    } else {
      onProgressChange(Math.round((spreadIndex / (metrics.totalSpreads - 1)) * 100));
    }
  }, [spreadIndex, metrics.totalSpreads, onProgressChange]);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    };
  }, []);

  const markManualTurn = useCallback(() => {
    if (targetVerseRef.current != null) {
      manualOverrideVerseRef.current = targetVerseRef.current;
    }
  }, []);

  const goNext = useCallback(() => {
    markManualTurn();
    if (spreadIndex < metrics.totalSpreads - 1) {
      setSpreadIndex((prev) => Math.min(metrics.totalSpreads - 1, prev + 1));
      triggerTurnPulse('next');
    } else if (hasNextChapter) {
      triggerTurnPulse('next');
      onNextChapter();
    }
  }, [spreadIndex, metrics.totalSpreads, hasNextChapter, onNextChapter, triggerTurnPulse, markManualTurn]);

  const goPrev = useCallback(() => {
    markManualTurn();
    if (spreadIndex > 0) {
      setSpreadIndex((prev) => Math.max(0, prev - 1));
      triggerTurnPulse('prev');
    } else if (hasPrevChapter) {
      triggerTurnPulse('prev');
      onPrevChapter();
    }
  }, [spreadIndex, hasPrevChapter, onPrevChapter, triggerTurnPulse, markManualTurn]);

  // The paper-edge chevrons only turn pages; chapter changes are explicit in the footer / header.
  const pageNext = useCallback(() => {
    markManualTurn();
    if (spreadIndex >= metrics.totalSpreads - 1) return;
    setSpreadIndex((prev) => Math.min(metrics.totalSpreads - 1, prev + 1));
    triggerTurnPulse('next');
  }, [spreadIndex, metrics.totalSpreads, triggerTurnPulse, markManualTurn]);

  const pagePrev = useCallback(() => {
    markManualTurn();
    if (spreadIndex <= 0) return;
    setSpreadIndex((prev) => Math.max(0, prev - 1));
    triggerTurnPulse('prev');
  }, [spreadIndex, triggerTurnPulse, markManualTurn]);

  // Keyboard arrow & PageUp/PageDown turning (plus Escape to exit immersive fullscreen)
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

      if (e.key === 'Escape' && immersive && onToggleImmersive) {
        e.preventDefault();
        onToggleImmersive();
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, immersive, onToggleImmersive]);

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

  // Locking explicit integer `width: metrics.trackWidth` guarantees CSS multi-column lays out
  // columns at the exact same integer stride as `translate3d`, eliminating cumulative sub-pixel drift.
  const trackStyle: CSSProperties = {
    width: `${metrics.trackWidth}px`,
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
    <div
      className={`book-flip-shell ${immersive ? 'is-immersive' : ''}`}
      data-testid="book-flip-stage"
      data-immersive={immersive ? 'true' : 'false'}
    >
      <div
        className={`book-spread-paper ${showBookSpine ? 'has-book-spine' : ''} ${metrics.columnsPerSpread === 2 ? 'is-two-page-spread' : 'is-single-spread'}`}
      >
        <button
          type="button"
          className="book-edge-turn-btn book-edge-prev"
          onClick={pagePrev}
          disabled={spreadIndex <= 0}
          aria-label="上一页"
          title="上一页 (←)"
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
          onClick={pageNext}
          disabled={spreadIndex >= metrics.totalSpreads - 1}
          aria-label="下一页"
          title="下一页 (→)"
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
              aria-label="跳到本章某一页"
              aria-valuetext={pageLabel}
              onChange={(e) => {
                markManualTurn();
                setSpreadIndex(Number(e.target.value));
              }}
              data-testid="book-page-scrubber"
            />
          )}
        </div>

        <div className="book-footer-right">
          {onToggleImmersive && (
            <button
              type="button"
              className={`micro-btn book-immersive-btn ${immersive ? 'is-active' : ''}`}
              onClick={onToggleImmersive}
              aria-pressed={immersive}
              aria-label={immersive ? '退出全屏阅读' : '最大化阅读空间'}
              title={immersive ? '退出全屏阅读 (Esc)' : '最大化阅读空间'}
              data-testid="book-immersive-btn"
            >
              {immersive ? (
                <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
                </svg>
              ) : (
                <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
              )}
            </button>
          )}
          <button
            type="button"
            className="micro-btn"
            onClick={onExitFlipMode}
            title="切换回上下滚动"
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
