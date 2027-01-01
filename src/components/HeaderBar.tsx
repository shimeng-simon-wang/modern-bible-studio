import { useEffect, useId, useRef } from 'react';
import type { EnFontId, ZhFontId } from '../lib/fonts';
import type { UiCopy, UiLangPref } from '../lib/i18n';
import type { PwaState } from '../lib/pwa';
import type { LayoutMode, ReadingMode, TextFlowMode, ZhScript } from '../lib/types';
import { LanguageMenu } from './LanguageMenu';

export type ColorSchemePref = 'light dark' | 'light' | 'dark';

const FONT_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.92, label: 'A-' },
  { value: 1, label: '标准' },
  { value: 1.15, label: 'A+' },
  { value: 1.3, label: '大字' },
];

/** Highlights the closest preset even when a stored scale is slightly off (e.g. 1.1499999). */
export function nearestFontPreset(scale: number): number {
  let best = FONT_PRESETS[0].value;
  for (const p of FONT_PRESETS) {
    if (Math.abs(p.value - scale) < Math.abs(best - scale)) best = p.value;
  }
  return best;
}

interface HeaderBarProps {
  bookTitleZh: string;
  bookTitleEn: string;
  chapter: number;
  focusMode: boolean;
  showVerseNumbers: boolean;
  showHeadings: boolean;
  audioOpen: boolean;
  audioPlaying: boolean;
  zhScript: ZhScript;
  uiLang: UiLangPref;
  uiCopy: UiCopy;
  layout: LayoutMode;
  readingMode: ReadingMode;
  textFlow: TextFlowMode;
  fontScale: number;
  zhFont: ZhFontId;
  enFont: EnFontId;
  colorScheme: ColorSchemePref;
  savedCount: number;
  readProgress: number;
  pwaState: PwaState;
  isAdmin: boolean;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  onOpenBooks: () => void;
  onOpenPlans: () => void;
  onOpenNotebook: () => void;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
  onOpenAbout: () => void;
  onOpenPresentation: () => void;
  onChangeFocusMode: (focus: boolean) => void;
  onChangeShowVerseNumbers: (show: boolean) => void;
  onChangeShowHeadings: (show: boolean) => void;
  onToggleAudioBar: () => void;
  onChangeScript: (script: ZhScript) => void;
  onChangeUiLang: (lang: UiLangPref) => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onChangeReadingMode: (mode: ReadingMode) => void;
  onChangeTextFlow: (flow: TextFlowMode) => void;
  onChangeFontScale: (scale: number) => void;
  onChangeZhFont: (font: ZhFontId) => void;
  onChangeEnFont: (font: EnFontId) => void;
  onChangeColorScheme: (scheme: ColorSchemePref) => void;
  onOpenLexicon: () => void;
  isRefreshing?: boolean;
  onRefreshApp: () => void;
}

export function HeaderBar({
  bookTitleZh,
  bookTitleEn,
  chapter,
  focusMode,
  showVerseNumbers,
  showHeadings,
  audioOpen,
  audioPlaying,
  zhScript,
  uiLang,
  uiCopy,
  layout,
  readingMode,
  textFlow,
  fontScale,
  zhFont,
  enFont,
  colorScheme,
  savedCount,
  readProgress,
  pwaState,
  isAdmin,
  hasPrevChapter,
  hasNextChapter,
  onPrevChapter,
  onNextChapter,
  onOpenBooks,
  onOpenPlans,
  onOpenNotebook,
  onOpenSearch,
  onOpenShortcuts,
  onOpenAbout,
  onOpenPresentation,
  onChangeFocusMode,
  onChangeShowVerseNumbers,
  onChangeShowHeadings,
  onToggleAudioBar,
  onChangeScript,
  onChangeUiLang,
  onChangeLayout,
  onChangeReadingMode,
  onChangeTextFlow,
  onChangeFontScale,
  onChangeZhFont,
  onChangeEnFont,
  onChangeColorScheme,
  onOpenLexicon,
  isRefreshing = false,
  onRefreshApp,
}: HeaderBarProps) {
  const settingsId = useId();
  const barRef = useRef<HTMLElement>(null);
  const closeSettingsPopover = () => {
    const el = document.getElementById(settingsId) as (HTMLElement & { hidePopover?: () => void }) | null;
    try {
      el?.hidePopover?.();
    } catch {
      // ignore if already closed or unsupported
    }
  };

  // Fallback for browsers without CSS scroll-state container queries (disabled in Book-Flip mode)
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (readingMode === 'flip') {
      bar.classList.remove('is-hidden');
      return;
    }
    if (typeof CSS !== 'undefined' && CSS.supports('container-type', 'scroll-state')) {
      return;
    }
    let lastY = window.scrollY;
    const onScroll = () => {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const y = Math.max(0, Math.min(window.scrollY, maxScroll));
      if (y === lastY) return;
      bar.classList.toggle('is-hidden', y > lastY && y > bar.offsetHeight);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [readingMode]);

  const activeFontPreset = nearestFontPreset(fontScale);
  const isSingleLanguage = layout === 'zh-only' || layout === 'en-only';

  return (
    <header ref={barRef} className="top-bar">
      <div className="top-bar-group top-bar-left">
        <a
          href="#top"
          className="brand-mark"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-label={uiCopy.brandAria}
        >
          <img src="/icon.svg" alt="" width={26} height={26} />
          <span className="brand-label-text">{uiCopy.brandName}</span>
        </a>

        <div className="chapter-stepper" role="group" aria-label="Chapter navigation">
          <button
            type="button"
            className="icon-btn chapter-step-btn"
            onClick={onPrevChapter}
            disabled={!hasPrevChapter}
            aria-label={uiCopy.prevChapter}
            title={`${uiCopy.prevChapter} ( [ )`}
            data-testid="header-prev-chapter"
          >
            ‹
          </button>
          <button
            type="button"
            className="nav-pill primary-pill book-picker-pill"
            onClick={onOpenBooks}
            data-testid="book-picker-btn"
          >
            <span className="book-picker-zh">{bookTitleZh}</span>
            <span className="book-picker-ch">{chapter}</span>
            <span className="book-picker-en">{bookTitleEn}</span>
            <span aria-hidden="true">▾</span>
          </button>
          <button
            type="button"
            className="icon-btn chapter-step-btn"
            onClick={onNextChapter}
            disabled={!hasNextChapter}
            aria-label={uiCopy.nextChapter}
            title={`${uiCopy.nextChapter} ( ] )`}
            data-testid="header-next-chapter"
          >
            ›
          </button>
        </div>

        {!pwaState.isOnline && (
          <span className="offline-pill" data-testid="offline-indicator" title="Offline cached reading">
            {uiCopy.offline}
          </span>
        )}
      </div>

      <div className="top-bar-group top-bar-right">
        <LanguageMenu layout={layout} onChangeLayout={onChangeLayout} />

        <button
          type="button"
          className={`nav-pill compact-action-btn listen-header-pill ${audioOpen || audioPlaying ? 'primary-pill' : ''}`}
          onClick={onToggleAudioBar}
          aria-pressed={audioOpen || audioPlaying}
          aria-label={audioPlaying ? `${uiCopy.listen} (Active)` : `${uiCopy.listen} (Space)`}
          title={`${uiCopy.listen} (Space)`}
          data-testid="listen-btn"
        >
          <span aria-hidden="true">🎧</span>
          <span className="nav-label-md">{uiCopy.listen}</span>
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn flip-toggle-pill"
          onClick={() => onChangeReadingMode(readingMode === 'flip' ? 'scroll' : 'flip')}
          aria-pressed={readingMode === 'flip'}
          data-testid="reading-mode-toggle-btn"
          aria-label={`${uiCopy.modeFlip} (F)`}
          title={`${uiCopy.modeFlip} (F)`}
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11a3 3 0 0 1 3 3v14.5a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 1 2 16V5.5z" />
            <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13a3 3 0 0 0-3 3v14.5a2 2 0 0 1 2-2h7.5A2.5 2.5 0 0 0 22 16V5.5z" />
          </svg>
          <span className="nav-label-md">{uiCopy.flip}</span>
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn desktop-tool-pill"
          onClick={onOpenPlans}
          data-testid="plans-btn"
          aria-label={`${uiCopy.plans} (P)`}
          title={`${uiCopy.plans} (P)`}
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="3" />
            <path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
          </svg>
          <span className="nav-label-md">{uiCopy.plans}</span>
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn desktop-tool-pill"
          onClick={onOpenNotebook}
          data-testid="notebook-btn"
          aria-label={`${uiCopy.notebook} (${savedCount}) (N)`}
          title={`${uiCopy.notebook} (N)`}
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3h11a2 2 0 0 1 2 2v16l-7-3.5L5 21V5a2 2 0 0 1 1-2z" />
          </svg>
          <span className="nav-label-md">{uiCopy.notebook}</span>
          {savedCount > 0 && (
            <span className="nav-count-dot" data-testid="notebook-count-badge">
              {savedCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn desktop-tool-pill"
          onClick={onOpenSearch}
          data-testid="search-btn"
          aria-label={`${uiCopy.search} (⌘K)`}
          title={`${uiCopy.search} (⌘K)`}
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="nav-label-lg">{uiCopy.search}</span>
          <kbd className="kbd-hint">⌘K</kbd>
        </button>

        <button
          type="button"
          className="icon-btn"
          {...({ popovertarget: settingsId } as Record<string, string>)}
          aria-label={
            pwaState.updateAvailable
              ? `${uiCopy.settings} · ${uiCopy.updateReadyShort}`
              : uiCopy.settings
          }
          data-testid="settings-btn"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
          {pwaState.updateAvailable && (
            <span className="settings-update-dot" aria-hidden="true" data-testid="settings-update-dot" />
          )}
        </button>

        <div
          id={settingsId}
          {...({ popover: 'auto' } as Record<string, string>)}
          className="settings-popover"
          role="dialog"
          aria-label={uiCopy.settings}
          data-testid="settings-popover"
        >
          <div className="popover-section">
            <span className="popover-label">{uiCopy.fontSize}</span>
            <div className="segmented" role="group" aria-label={uiCopy.fontSize}>
              {FONT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={activeFontPreset === preset.value}
                  onClick={() => onChangeFontScale(preset.value)}
                  data-testid={`font-${preset.value}-btn`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">{uiCopy.colorScheme}</span>
            <div className="segmented" role="group" aria-label={uiCopy.colorScheme}>
              <button
                type="button"
                aria-pressed={colorScheme === 'light dark'}
                onClick={() => onChangeColorScheme('light dark')}
                data-testid="theme-system-btn"
              >
                {uiCopy.themeSystem}
              </button>
              <button
                type="button"
                aria-pressed={colorScheme === 'light'}
                onClick={() => onChangeColorScheme('light')}
                data-testid="theme-light-btn"
              >
                {uiCopy.themeLight}
              </button>
              <button
                type="button"
                aria-pressed={colorScheme === 'dark'}
                onClick={() => onChangeColorScheme('dark')}
                data-testid="theme-dark-btn"
              >
                {uiCopy.themeDark}
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">{uiCopy.scriptLabel}</span>
            <div className="segmented" role="group" aria-label={uiCopy.scriptLabel}>
              <button
                type="button"
                aria-pressed={zhScript === 'cmncbs'}
                onClick={() => onChangeScript('cmncbs')}
                data-testid="script-hans-btn"
              >
                简体
              </button>
              <button
                type="button"
                aria-pressed={zhScript === 'cmncbt'}
                onClick={() => onChangeScript('cmncbt')}
                data-testid="script-hant-btn"
              >
                繁體
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">{uiCopy.readingModeLabel}</span>
            <div className="segmented" role="group" aria-label={uiCopy.readingModeLabel}>
              <button
                type="button"
                aria-pressed={readingMode === 'scroll'}
                onClick={() => onChangeReadingMode('scroll')}
                data-testid="mode-scroll-btn"
              >
                {uiCopy.modeScroll}
              </button>
              <button
                type="button"
                aria-pressed={readingMode === 'flip'}
                onClick={() => onChangeReadingMode('flip')}
                data-testid="mode-flip-btn"
              >
                {uiCopy.modeFlip}
              </button>
            </div>
          </div>

          <div className="popover-extra settings-font-row">
            <span className="popover-label">{uiCopy.zhFontLabel}</span>
            <div className="segmented" role="group" aria-label={uiCopy.zhFontLabel}>
              <button
                type="button"
                className="font-preview-zh-serif"
                aria-pressed={zhFont === 'serif'}
                onClick={() => onChangeZhFont('serif')}
                data-testid="zhfont-serif-btn"
              >
                {uiCopy.zhFontSerif}
              </button>
              <button
                type="button"
                className="font-preview-zh-sans"
                aria-pressed={zhFont === 'sans'}
                onClick={() => onChangeZhFont('sans')}
                data-testid="zhfont-sans-btn"
              >
                {uiCopy.zhFontSans}
              </button>
              <button
                type="button"
                className="font-preview-zh-kai"
                aria-pressed={zhFont === 'kai'}
                onClick={() => onChangeZhFont('kai')}
                data-testid="zhfont-kai-btn"
              >
                {uiCopy.zhFontKai}
              </button>
            </div>
          </div>

          <div className="popover-extra settings-font-row">
            <span className="popover-label">{uiCopy.enFontLabel}</span>
            <div className="segmented settings-enfont-seg" role="group" aria-label={uiCopy.enFontLabel}>
              <button
                type="button"
                className="font-preview-en-serif"
                aria-pressed={enFont === 'serif'}
                onClick={() => onChangeEnFont('serif')}
                data-testid="enfont-serif-btn"
              >
                Serif
              </button>
              <button
                type="button"
                className="font-preview-en-literata"
                aria-pressed={enFont === 'literata'}
                onClick={() => onChangeEnFont('literata')}
                data-testid="enfont-literata-btn"
              >
                Literata
              </button>
              <button
                type="button"
                className="font-preview-en-roboto"
                aria-pressed={enFont === 'roboto'}
                onClick={() => onChangeEnFont('roboto')}
                data-testid="enfont-roboto-btn"
              >
                Roboto
              </button>
              <button
                type="button"
                className="font-preview-en-inter"
                aria-pressed={enFont === 'inter'}
                onClick={() => onChangeEnFont('inter')}
                data-testid="enfont-inter-btn"
              >
                Inter
              </button>
            </div>
          </div>

          <div className="popover-extra settings-uilang-row">
            <span className="popover-label">{uiCopy.uiLangLabel}</span>
            <div className="segmented" role="group" aria-label={uiCopy.uiLangLabel}>
              <button
                type="button"
                aria-pressed={uiLang === 'auto'}
                onClick={() => onChangeUiLang('auto')}
                data-testid="uilang-auto-btn"
              >
                {uiCopy.uiLangAuto}
              </button>
              <button
                type="button"
                aria-pressed={uiLang === 'zh-Hans'}
                onClick={() => onChangeUiLang('zh-Hans')}
                data-testid="uilang-hans-btn"
              >
                简
              </button>
              <button
                type="button"
                aria-pressed={uiLang === 'zh-Hant'}
                onClick={() => onChangeUiLang('zh-Hant')}
                data-testid="uilang-hant-btn"
              >
                繁
              </button>
              <button
                type="button"
                aria-pressed={uiLang === 'en'}
                onClick={() => onChangeUiLang('en')}
                data-testid="uilang-en-btn"
              >
                EN
              </button>
            </div>
          </div>

          <div className="popover-extra settings-switch-list" data-testid="settings-switch-list">
            <label className="settings-switch-row">
              <span>
                <strong>{uiCopy.showVerseNumbersTitle}</strong>
                <small>{uiCopy.showVerseNumbersDesc}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as Record<string, string>)}
                className="ui-switch"
                checked={showVerseNumbers}
                onChange={(e) => onChangeShowVerseNumbers(e.target.checked)}
                data-testid="show-verse-numbers-switch"
              />
            </label>

            <label className="settings-switch-row">
              <span>
                <strong>{uiCopy.showHeadingsTitle}</strong>
                <small>{uiCopy.showHeadingsDesc}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as Record<string, string>)}
                className="ui-switch"
                checked={showHeadings}
                onChange={(e) => onChangeShowHeadings(e.target.checked)}
                data-testid="show-headings-switch"
              />
            </label>

            {isSingleLanguage && (
              <label className="settings-switch-row">
                <span>
                  <strong>{uiCopy.flowVerse}</strong>
                  <small>{uiCopy.flowVerseDesc}</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  {...({ switch: '' } as Record<string, string>)}
                  className="ui-switch"
                  checked={textFlow === 'verse'}
                  onChange={(e) => onChangeTextFlow(e.target.checked ? 'verse' : 'paragraph')}
                  data-testid="flow-verse-switch"
                />
              </label>
            )}

            <label className="settings-switch-row">
              <span>
                <strong>{uiCopy.focusTitle}</strong>
                <small>{uiCopy.focusDesc}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as Record<string, string>)}
                className="ui-switch"
                checked={focusMode}
                onChange={(e) => onChangeFocusMode(e.target.checked)}
                data-testid="focus-mode-toggle"
              />
            </label>
          </div>

          <button
            type="button"
            className="popover-extra nav-pill settings-present-btn"
            onClick={() => {
              closeSettingsPopover();
              onOpenPresentation();
            }}
            data-testid="open-presentation-from-settings"
          >
            <span>📺 {uiCopy.presentMode}</span>
            <small>{uiCopy.presentModeDesc}</small>
          </button>

          <div className="popover-extra settings-footer-links">
            <button
              type="button"
              className={`settings-footer-link settings-refresh-btn ${pwaState.updateAvailable ? 'has-update' : ''}`}
              disabled={isRefreshing}
              onClick={() => {
                closeSettingsPopover();
                onRefreshApp();
              }}
              data-testid="refresh-app-btn"
            >
              <span aria-hidden="true">{isRefreshing ? '⏳' : pwaState.updateAvailable ? '✨' : '🔄'}</span>
              <span>
                {isRefreshing
                  ? uiCopy.refreshingApp
                  : pwaState.updateAvailable
                    ? uiCopy.updateReadyShort
                    : uiCopy.refreshApp}
              </span>
            </button>
            <button
              type="button"
              className="settings-footer-link"
              onClick={() => {
                closeSettingsPopover();
                onOpenAbout();
              }}
              data-testid="open-about-from-settings"
            >
              ℹ {uiCopy.aboutAndLicenses}
            </button>
            <button
              type="button"
              className="settings-shortcuts-hint"
              onClick={() => {
                closeSettingsPopover();
                onOpenShortcuts();
              }}
              data-testid="open-shortcuts-from-settings"
            >
              <kbd>?</kbd> {uiCopy.shortcutsHint}
            </button>
          </div>

          {isAdmin && (
            <button
              type="button"
              className="popover-extra nav-pill"
              onClick={() => {
                closeSettingsPopover();
                onOpenLexicon();
              }}
              data-testid="open-lexicon-from-settings"
            >
              {uiCopy.lexiconAdmin}
            </button>
          )}
        </div>
      </div>

      <div className="reading-progress-track" aria-hidden="true">
        <div
          className="reading-progress-fill"
          style={{ width: `${Math.max(0, Math.min(100, readProgress))}%` }}
        />
      </div>
    </header>
  );
}
