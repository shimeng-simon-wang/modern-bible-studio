import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { formatAudioTime, parseCanticleStartVerse, type PlayerStatus } from '../lib/audioPlayer';
import type { UiCopy } from '../lib/i18n';
import type { ChapterResponse, LayoutMode, PlayableAudioTrack, ZhScript } from '../lib/types';

const PRESENT_RATES = [0.85, 1, 1.15, 1.3] as const;

interface PresentationModeProps {
  open: boolean;
  chapterData: ChapterResponse | null;
  bookTitleZh: string;
  zhScript: ZhScript;
  layout: LayoutMode;
  showVerseNumbers: boolean;
  showHeadings: boolean;
  uiCopy: UiCopy;
  audioStatus: PlayerStatus;
  tracks: PlayableAudioTrack[];
  activeTrack: PlayableAudioTrack | null;
  playbackRate: number;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  onChangeLayout: (layout: LayoutMode) => void;
  onSelectTrack: (trackId: string) => void;
  onChangeRate: (rate: number) => void;
  onPlayChapter: () => void;
  onPlayFromVerse: (verseIndex: number) => void;
  onTogglePause: () => void;
  onSkipSegment: (delta: number) => void;
  onSeekTime: (seconds: number) => void;
  onSeekRelative: (delta: number) => void;
  onJumpToCanticle: (lang: 'zh' | 'en', startVerse: number) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onClose: () => void;
}

/**
 * Full-viewport distraction-free Presentation / Group-Listening Mode for TVs, projectors,
 * Zoom screen-sharing, and family/fellowship devotions. Shares the live audio engine so
 * entering or exiting never interrupts playback.
 */
export function PresentationMode({
  open,
  chapterData,
  bookTitleZh,
  zhScript,
  layout,
  showVerseNumbers,
  showHeadings,
  uiCopy,
  audioStatus,
  tracks,
  activeTrack,
  playbackRate,
  hasPrevChapter,
  hasNextChapter,
  onChangeLayout,
  onSelectTrack,
  onChangeRate,
  onPlayChapter,
  onPlayFromVerse,
  onTogglePause,
  onSkipSegment,
  onSeekTime,
  onSeekRelative,
  onJumpToCanticle,
  onPrevChapter,
  onNextChapter,
  onClose,
}: PresentationModeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [scale, setScale] = useState(1);
  const [manualVerse, setManualVerse] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dragTime, setDragTime] = useState<number | null>(null);

  const isAudioActive =
    audioStatus.state === 'playing' ||
    audioStatus.state === 'loading' ||
    audioStatus.state === 'paused';
  const activeAudioVerse = audioStatus.state !== 'idle' ? audioStatus.activeVerse : null;
  const spotlightVerse = activeAudioVerse ?? manualVerse;

  // Reset manual verse when chapter changes or when live audio drives the spotlight
  useEffect(() => {
    setManualVerse(null);
  }, [chapterData?.book.id, chapterData?.chapter]);

  useEffect(() => {
    if (activeAudioVerse != null) {
      setManualVerse(null);
    }
  }, [activeAudioVerse]);

  // Body scroll lock + focus close button gently when opening
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Track native OS Fullscreen API state (best-effort)
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleClose = () => {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    onClose();
  };

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    }
  };

  // Keyboard shortcuts strictly scoped while Presentation Mode is open
  useEffect(() => {
    if (!open) return;
    const verses = chapterData?.verses || [];
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      const inForm = target && (target.tagName === 'SELECT' || target.tagName === 'INPUT');

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
        return;
      }
      if (inForm) return;

      if (e.key === ' ' && target?.tagName !== 'BUTTON') {
        e.preventDefault();
        if (isAudioActive) onTogglePause();
        else onPlayChapter();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        if (verses.length === 0) return;
        e.preventDefault();
        const curIdx = spotlightVerse != null ? verses.findIndex((v) => v.verseStart === spotlightVerse) : -1;
        const nextIdx = Math.min(verses.length - 1, curIdx + 1);
        setManualVerse(verses[nextIdx].verseStart);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        if (verses.length === 0) return;
        e.preventDefault();
        const curIdx = spotlightVerse != null ? verses.findIndex((v) => v.verseStart === spotlightVerse) : 1;
        const prevIdx = Math.max(0, curIdx - 1);
        setManualVerse(verses[prevIdx].verseStart);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setScale((s) => Math.min(1.5, Number((s + 0.1).toFixed(2))));
      } else if (e.key === '-') {
        e.preventDefault();
        setScale((s) => Math.max(0.8, Number((s - 0.1).toFixed(2))));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [chapterData, isAudioActive, onPlayChapter, onTogglePause, open, spotlightVerse]);

  // Smoothly center the spotlighted verse in the theater stage
  useEffect(() => {
    if (!open || spotlightVerse == null) return;
    const el = document.getElementById(`present-v-${spotlightVerse}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [open, spotlightVerse]);

  const canticles = useMemo(() => {
    if (!chapterData?.studioAudio) return [];
    const primary =
      layout === 'en-only'
        ? chapterData.studioAudio.en || chapterData.studioAudio.zh
        : chapterData.studioAudio.zh || chapterData.studioAudio.en;
    return primary?.canticles || [];
  }, [chapterData, layout]);

  const canticleLang: 'zh' | 'en' =
    layout === 'en-only' && chapterData?.studioAudio?.en
      ? 'en'
      : chapterData?.studioAudio?.zh
        ? 'zh'
        : 'en';

  if (!open || !chapterData) return null;

  const effectiveLayout: 'parallel' | 'zh-only' | 'en-only' =
    layout === 'zh-only' ? 'zh-only' : layout === 'en-only' ? 'en-only' : 'parallel';

  const isChunkedZh = activeTrack?.mode === 'zh';
  const showTimeScrubber =
    !isChunkedZh && ((audioStatus.canSeek && audioStatus.durationSec > 0) || Boolean(activeTrack?.durationSec));
  const durationSec =
    audioStatus.canSeek && audioStatus.durationSec > 0
      ? audioStatus.durationSec
      : activeTrack?.durationSec || 0;
  const currentSec = dragTime ?? (audioStatus.canSeek ? Math.min(audioStatus.currentTimeSec, durationSec) : 0);

  const cycleRate = () => {
    const idx = PRESENT_RATES.indexOf(playbackRate as (typeof PRESENT_RATES)[number]);
    const next = PRESENT_RATES[(idx + 1) % PRESENT_RATES.length];
    onChangeRate(next);
  };

  const stageStyle = { '--present-scale': scale } as CSSProperties;

  return (
    <div
      ref={containerRef}
      className={`present-overlay present-theme-${theme}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${bookTitleZh} ${chapterData.chapter} · ${uiCopy.presentMode}`}
      data-testid="presentation-mode"
      data-present-theme={theme}
      style={stageStyle}
    >
      <header className="present-top-bar">
        <div className="present-title-group">
          <strong className="present-book-title" data-testid="present-chapter-title">
            {bookTitleZh} 第 {chapterData.chapter} 章
          </strong>
          <span className="present-book-en">
            {chapterData.book.name_en} {chapterData.chapter}
          </span>
        </div>

        <div className="present-top-controls">
          <div className="present-segmented" role="group" aria-label="Presentation language">
            <button
              type="button"
              aria-pressed={effectiveLayout === 'parallel'}
              onClick={() => onChangeLayout('parallel')}
              data-testid="present-layout-bilingual"
            >
              {uiCopy.presentLayoutBilingual}
            </button>
            <button
              type="button"
              aria-pressed={effectiveLayout === 'zh-only'}
              onClick={() => onChangeLayout('zh-only')}
              data-testid="present-layout-zh"
            >
              {uiCopy.presentLayoutZh}
            </button>
            <button
              type="button"
              aria-pressed={effectiveLayout === 'en-only'}
              onClick={() => onChangeLayout('en-only')}
              data-testid="present-layout-en"
            >
              {uiCopy.presentLayoutEn}
            </button>
          </div>

          <div className="present-font-group" role="group" aria-label={uiCopy.fontSize}>
            <button
              type="button"
              className="present-pill-btn"
              onClick={() => setScale((s) => Math.max(0.8, Number((s - 0.1).toFixed(2))))}
              aria-label="Decrease projection font size"
              data-testid="present-font-dec"
            >
              A-
            </button>
            <button
              type="button"
              className="present-pill-btn"
              onClick={() => setScale((s) => Math.min(1.5, Number((s + 0.1).toFixed(2))))}
              aria-label="Increase projection font size"
              data-testid="present-font-inc"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            className="present-pill-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            data-testid="present-theme-toggle"
          >
            {theme === 'dark' ? `☀ ${uiCopy.presentThemeLight}` : `🌙 ${uiCopy.presentThemeDark}`}
          </button>

          {typeof document !== 'undefined' && document.fullscreenEnabled && (
            <button
              type="button"
              className="present-pill-btn present-desktop-only"
              onClick={handleToggleFullscreen}
              data-testid="present-fullscreen-btn"
            >
              {isFullscreen ? `⤢ ${uiCopy.presentExitFullscreen}` : `⛶ ${uiCopy.presentFullscreen}`}
            </button>
          )}

          <button
            ref={closeBtnRef}
            type="button"
            className="present-pill-btn present-exit-btn"
            onClick={handleClose}
            data-testid="present-exit-btn"
          >
            ✕ {uiCopy.presentExit}
          </button>
        </div>
      </header>

      <div className="present-stage-scroll" data-testid="present-stage-scroll">
        <div className={`present-stage-inner ${spotlightVerse != null ? 'has-spotlight' : ''}`}>
          <div className="present-hero">
            <h1>
              {bookTitleZh} · 第 {chapterData.chapter} 章
            </h1>
            <p className="present-hero-en">
              {chapterData.book.name_en} {chapterData.chapter}
            </p>
            {canticles.length > 0 && (
              <div className="present-canticles" data-testid="present-canticles">
                {canticles.map((c, idx) => {
                  const startVerse = parseCanticleStartVerse(c);
                  return (
                    <button
                      key={`${c}-${idx}`}
                      type="button"
                      className="present-canticle-chip"
                      disabled={startVerse == null}
                      onClick={() => {
                        if (startVerse != null) onJumpToCanticle(canticleLang, startVerse);
                      }}
                    >
                      ♫ {c}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="present-verses-stack">
            {chapterData.verses.map((v, idx) => {
              const zhText = zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs;
              const headingZh = zhScript === 'cmncbt' ? v.headings.cmncbt : v.headings.cmncbs;
              const headingEn = v.headings.bsb;
              const hasHeading =
                showHeadings &&
                (effectiveLayout === 'zh-only'
                  ? Boolean(headingZh)
                  : effectiveLayout === 'en-only'
                    ? Boolean(headingEn)
                    : Boolean(headingZh || headingEn));
              const isSpotlight = spotlightVerse === v.verseStart;

              return (
                <div key={`${v.verseStart}-${v.verseLabel}`} className="present-verse-group">
                  {hasHeading && (
                    <div className="present-heading">
                      {effectiveLayout !== 'en-only' && headingZh && (
                        <span className="present-heading-zh">{headingZh}</span>
                      )}
                      {effectiveLayout !== 'zh-only' && headingEn && (
                        <span className="present-heading-en">{headingEn}</span>
                      )}
                    </div>
                  )}

                  <article
                    id={`present-v-${v.verseStart}`}
                    className={`present-verse-card ${isSpotlight ? 'is-spotlight' : ''}`}
                    onClick={() => setManualVerse(v.verseStart)}
                    onDoubleClick={() => onPlayFromVerse(idx)}
                    data-testid={`present-verse-${v.verseStart}`}
                  >
                    {effectiveLayout !== 'en-only' && (
                      <p className="present-text-zh">
                        {showVerseNumbers && <span className="present-verse-num">{v.verseLabel}</span>}
                        {zhText || '（本译本未单独分节）'}
                      </p>
                    )}
                    {effectiveLayout !== 'zh-only' && (
                      <p className="present-text-en">
                        {showVerseNumbers && effectiveLayout === 'en-only' && (
                          <span className="present-verse-num">{v.verseLabel}</span>
                        )}
                        {v.bsb}
                      </p>
                    )}
                    {isSpotlight && (
                      <button
                        type="button"
                        className="present-verse-play-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayFromVerse(idx);
                        }}
                        aria-label={`Play from verse ${v.verseLabel}`}
                      >
                        ▶ {v.verseLabel}
                      </button>
                    )}
                  </article>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <footer className="present-bottom-bar">
        {showTimeScrubber && durationSec > 0 && (
          <div className="present-scrubber-row">
            <span className="present-time">{formatAudioTime(currentSec)}</span>
            <input
              type="range"
              className="present-scrubber"
              min={0}
              max={durationSec}
              step={1}
              value={currentSec}
              aria-label="Presentation audio progress"
              onChange={(e) => setDragTime(Number(e.target.value))}
              onMouseUp={(e) => {
                onSeekTime(Number(e.currentTarget.value));
                setDragTime(null);
              }}
              onTouchEnd={(e) => {
                onSeekTime(Number(e.currentTarget.value));
                setDragTime(null);
              }}
              onKeyUp={(e) => {
                onSeekTime(Number(e.currentTarget.value));
                setDragTime(null);
              }}
            />
            <span className="present-time">{formatAudioTime(durationSec)}</span>
          </div>
        )}

        <div className="present-controls-row">
          <div className="present-playback-cluster">
            <button
              type="button"
              className="present-play-btn"
              onClick={() => (isAudioActive ? onTogglePause() : onPlayChapter())}
              disabled={!activeTrack}
              data-testid="present-play-btn"
            >
              {!isAudioActive
                ? '▶ 播放'
                : audioStatus.state === 'paused'
                  ? '▶ 继续'
                  : audioStatus.state === 'loading'
                    ? '⏳ 加载'
                    : '⏸ 暂停'}
            </button>

            {isAudioActive && audioStatus.totalSegments > 1 ? (
              <>
                <button
                  type="button"
                  className="present-pill-btn"
                  onClick={() => onSkipSegment(-1)}
                  aria-label="Previous segment"
                >
                  ⏮
                </button>
                <button
                  type="button"
                  className="present-pill-btn"
                  onClick={() => onSkipSegment(1)}
                  aria-label="Next segment"
                >
                  ⏭
                </button>
              </>
            ) : (
              audioStatus.canSeek && (
                <>
                  <button
                    type="button"
                    className="present-pill-btn"
                    onClick={() => onSeekRelative(-15)}
                    aria-label="Rewind 15 seconds"
                  >
                    -15s
                  </button>
                  <button
                    type="button"
                    className="present-pill-btn"
                    onClick={() => onSeekRelative(15)}
                    aria-label="Forward 15 seconds"
                  >
                    +15s
                  </button>
                </>
              )
            )}

            {tracks.length > 0 && (
              <select
                className="present-track-select"
                aria-label="Audio track"
                value={activeTrack?.id || ''}
                onChange={(e) => onSelectTrack(e.target.value)}
                data-testid="present-track-select"
              >
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.mode === 'studio-zh' || t.mode === 'studio-en' ? '🎵 ' : t.mode === 'zh' ? '🎙 ' : '🎧 '}
                    {t.label}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              className="present-pill-btn"
              onClick={cycleRate}
              aria-label="Playback speed"
              data-testid="present-rate-btn"
            >
              {playbackRate === 1 ? '1.0×' : `${playbackRate}×`}
            </button>
          </div>

          <span className="present-hint-text present-desktop-only">{uiCopy.presentHint}</span>

          <div className="present-chapter-nav">
            <button
              type="button"
              className="present-pill-btn"
              onClick={onPrevChapter}
              disabled={!hasPrevChapter}
              data-testid="present-prev-chapter"
            >
              ‹ {uiCopy.prevChapter}
            </button>
            <button
              type="button"
              className="present-pill-btn"
              onClick={onNextChapter}
              disabled={!hasNextChapter}
              data-testid="present-next-chapter"
            >
              {uiCopy.nextChapter} ›
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
