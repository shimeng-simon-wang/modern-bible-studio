import { useEffect, useId, useRef } from 'react';
import type { PwaState } from '../lib/pwa';
import type { AppMode, LayoutMode, ReadingMode, TextFlowMode, ZhScript } from '../lib/types';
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
  appMode: AppMode;
  zhScript: ZhScript;
  layout: LayoutMode;
  readingMode: ReadingMode;
  textFlow: TextFlowMode;
  fontScale: number;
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
  onChangeAppMode: (mode: AppMode) => void;
  onChangeScript: (script: ZhScript) => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onChangeReadingMode: (mode: ReadingMode) => void;
  onChangeTextFlow: (flow: TextFlowMode) => void;
  onChangeFontScale: (scale: number) => void;
  onChangeColorScheme: (scheme: ColorSchemePref) => void;
  onOpenLexicon: () => void;
}

export function HeaderBar({
  bookTitleZh,
  bookTitleEn,
  chapter,
  appMode,
  zhScript,
  layout,
  readingMode,
  textFlow,
  fontScale,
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
  onChangeAppMode,
  onChangeScript,
  onChangeLayout,
  onChangeReadingMode,
  onChangeTextFlow,
  onChangeFontScale,
  onChangeColorScheme,
  onOpenLexicon,
}: HeaderBarProps) {
  const settingsId = useId();
  const barRef = useRef<HTMLElement>(null);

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
          aria-label="现代读经室 · 回到顶部"
        >
          <img src="/icon.svg" alt="" width={26} height={26} />
          <span className="brand-label-text">现代读经室</span>
        </a>

        <div className="chapter-stepper" role="group" aria-label="章节导航">
          <button
            type="button"
            className="icon-btn chapter-step-btn"
            onClick={onPrevChapter}
            disabled={!hasPrevChapter}
            aria-label="上一章"
            title="上一章 ( [ )"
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
            aria-label="下一章"
            title="下一章 ( ] )"
            data-testid="header-next-chapter"
          >
            ›
          </button>
        </div>

        {!pwaState.isOnline && (
          <span className="offline-pill" data-testid="offline-indicator" title="离线模式：已缓存章节可继续阅读">
            离线
          </span>
        )}
      </div>

      {/* First-class 3-Mode Experience Switcher: Pure Read | Listen | Study */}
      <div
        className="mode-switcher"
        role="group"
        aria-label="阅读体验模式"
        data-testid="app-mode-switcher"
      >
        <button
          type="button"
          className="mode-switch-btn"
          aria-pressed={appMode === 'read'}
          onClick={() => onChangeAppMode('read')}
          title="纯读模式 · 沉浸无干扰读经，隐藏播放器与研经控件 (1)"
          data-testid="app-mode-read"
        >
          <span className="mode-switch-icon" aria-hidden="true">📖</span>
          <span>纯读</span>
        </button>
        <button
          type="button"
          className="mode-switch-btn"
          aria-pressed={appMode === 'listen'}
          onClick={() => onChangeAppMode('listen')}
          title="听经模式 · 语音播放器与经节实时高亮跟随 (2)"
          data-testid="app-mode-listen"
        >
          <span className="mode-switch-icon" aria-hidden="true">🎧</span>
          <span>听经</span>
        </button>
        <button
          type="button"
          className="mode-switch-btn"
          aria-pressed={appMode === 'study'}
          onClick={() => onChangeAppMode('study')}
          title="研经模式 · 导读、和合本对照、原文词义、高亮笔记与计划 (3)"
          data-testid="app-mode-study"
        >
          <span className="mode-switch-icon" aria-hidden="true">✦</span>
          <span>研经</span>
        </button>
      </div>

      <div className="top-bar-group top-bar-right">
        <LanguageMenu layout={layout} onChangeLayout={onChangeLayout} />

        <button
          type="button"
          className="nav-pill compact-action-btn flip-toggle-pill"
          onClick={() => onChangeReadingMode(readingMode === 'flip' ? 'scroll' : 'flip')}
          aria-pressed={readingMode === 'flip'}
          data-testid="reading-mode-toggle-btn"
          aria-label="仿纸书翻页 (F)"
          title="切换仿纸书翻页 / 垂直滚动 (F)"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11a3 3 0 0 1 3 3v14.5a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 1 2 16V5.5z" />
            <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13a3 3 0 0 0-3 3v14.5a2 2 0 0 1 2-2h7.5A2.5 2.5 0 0 0 22 16V5.5z" />
          </svg>
          <span className="nav-label-md">翻页</span>
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn desktop-tool-pill"
          onClick={onOpenPlans}
          data-testid="plans-btn"
          aria-label="读经计划 (P)"
          title="读经计划 (P)"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="3" />
            <path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
          </svg>
          <span className="nav-label-md">计划</span>
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn desktop-tool-pill"
          onClick={onOpenNotebook}
          data-testid="notebook-btn"
          aria-label={`我的笔记（${savedCount} 条）(N)`}
          title="书签、高亮与笔记 (N)"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3h11a2 2 0 0 1 2 2v16l-7-3.5L5 21V5a2 2 0 0 1 1-2z" />
          </svg>
          <span className="nav-label-md">笔记</span>
          {savedCount > 0 && (
            <span className="nav-count-dot" data-testid="notebook-count-badge">
              {savedCount}
            </span>
          )}
        </button>

        <button
          type="button"
          className="nav-pill compact-action-btn"
          onClick={onOpenSearch}
          data-testid="search-btn"
          aria-label="搜索经文 (⌘K)"
          title="搜索经文 (⌘K)"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="nav-label-lg">搜索</span>
          <kbd className="kbd-hint">⌘K</kbd>
        </button>

        <button
          type="button"
          className="icon-btn"
          {...({ popovertarget: settingsId } as Record<string, string>)}
          aria-label="阅读设置"
          data-testid="settings-btn"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>

        <div
          id={settingsId}
          {...({ popover: 'auto' } as Record<string, string>)}
          className="settings-popover"
          role="dialog"
          aria-label="阅读设置"
          data-testid="settings-popover"
        >
          <div className="popover-section">
            <span className="popover-label">字号</span>
            <div className="segmented" role="group" aria-label="字号">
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
            <span className="popover-label">配色</span>
            <div className="segmented" role="group" aria-label="配色">
              <button
                type="button"
                aria-pressed={colorScheme === 'light dark'}
                onClick={() => onChangeColorScheme('light dark')}
                data-testid="theme-system-btn"
              >
                跟随系统
              </button>
              <button
                type="button"
                aria-pressed={colorScheme === 'light'}
                onClick={() => onChangeColorScheme('light')}
                data-testid="theme-light-btn"
              >
                羊皮纸
              </button>
              <button
                type="button"
                aria-pressed={colorScheme === 'dark'}
                onClick={() => onChangeColorScheme('dark')}
                data-testid="theme-dark-btn"
              >
                夜间
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">简 / 繁</span>
            <div className="segmented" role="group" aria-label="简体或繁体">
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

          {isSingleLanguage && (
            <div className="popover-section">
              <span className="popover-label">排版</span>
              <div className="segmented" role="group" aria-label="排版">
                <button
                  type="button"
                  aria-pressed={textFlow === 'paragraph'}
                  onClick={() => onChangeTextFlow('paragraph')}
                  data-testid="flow-paragraph-btn"
                >
                  自然段落
                </button>
                <button
                  type="button"
                  aria-pressed={textFlow === 'verse'}
                  onClick={() => onChangeTextFlow('verse')}
                  data-testid="flow-verse-btn"
                >
                  逐节分行
                </button>
              </div>
            </div>
          )}

          <div className="popover-section">
            <span className="popover-label">翻页</span>
            <div className="segmented" role="group" aria-label="阅读方式">
              <button
                type="button"
                aria-pressed={readingMode === 'scroll'}
                onClick={() => onChangeReadingMode('scroll')}
                data-testid="mode-scroll-btn"
              >
                上下滚动
              </button>
              <button
                type="button"
                aria-pressed={readingMode === 'flip'}
                onClick={() => onChangeReadingMode('flip')}
                data-testid="mode-flip-btn"
              >
                仿纸书翻页
              </button>
            </div>
          </div>

          <div className="popover-extra settings-mobile-tools">
            <button type="button" className="nav-pill" onClick={onOpenPlans} data-testid="open-plans-from-settings">
              读经计划
            </button>
            <button type="button" className="nav-pill" onClick={onOpenNotebook} data-testid="open-notebook-from-settings">
              我的笔记{savedCount > 0 ? ` (${savedCount})` : ''}
            </button>
          </div>

          <button
            type="button"
            className="popover-extra settings-shortcuts-hint"
            onClick={onOpenShortcuts}
            data-testid="open-shortcuts-from-settings"
          >
            按 <kbd>?</kbd> 查看快捷键
          </button>

          {isAdmin && (
            <button
              type="button"
              className="popover-extra nav-pill"
              onClick={onOpenLexicon}
              data-testid="open-lexicon-from-settings"
            >
              朗读正音词典（管理）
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
