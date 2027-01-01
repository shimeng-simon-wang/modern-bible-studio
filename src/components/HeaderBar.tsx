import { useEffect, useId, useRef, useState } from 'react';
import type { PwaState } from '../lib/pwa';
import { cycleLanguageLayout } from '../lib/readerPrefs';
import type { AppMode, LayoutMode, ReadingMode, TextFlowMode, ZhScript } from '../lib/types';

export type ColorSchemePref = 'light dark' | 'light' | 'dark';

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
  onOpenBooks: () => void;
  onOpenPlans: () => void;
  onOpenNotebook: () => void;
  onOpenSearch: () => void;
  onChangeAppMode: (mode: AppMode) => void;
  onChangeScript: (script: ZhScript) => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onChangeReadingMode: (mode: ReadingMode) => void;
  onChangeTextFlow: (flow: TextFlowMode) => void;
  onChangeFontScale: (scale: number) => void;
  onChangeColorScheme: (scheme: ColorSchemePref) => void;
  onOpenLexicon: () => void;
  onInstallApp: () => void;
}

const LAYOUT_SHORT_LABELS: Record<LayoutMode, string> = {
  parallel: '双语',
  'three-col': '三栏',
  'zh-only': '仅中',
  'en-only': 'EN',
};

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
  onOpenBooks,
  onOpenPlans,
  onOpenNotebook,
  onOpenSearch,
  onChangeAppMode,
  onChangeScript,
  onChangeLayout,
  onChangeReadingMode,
  onChangeTextFlow,
  onChangeFontScale,
  onChangeColorScheme,
  onOpenLexicon,
  onInstallApp,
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

  const [systemScheme, setSystemScheme] = useState<'Dark' | 'Light'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'Dark' : 'Light',
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemScheme(mq.matches ? 'Dark' : 'Light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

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
          aria-label="Modern Bible Studio — Scroll to top"
        >
          <img src="/icon.svg" alt="" width={26} height={26} />
          <span className="brand-label-text">现代读经室</span>
        </a>

        <button
          type="button"
          className="nav-pill primary-pill book-picker-pill"
          onClick={onOpenBooks}
          data-testid="book-picker-btn"
        >
          <span className="book-picker-zh">
            {bookTitleZh} {chapter}
          </span>
          <span className="book-picker-en">{bookTitleEn}</span>
          <span aria-hidden="true">▾</span>
        </button>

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
        aria-label="Experience mode · 阅读体验模式"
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
        <button
          type="button"
          className={`nav-pill compact-action-btn lang-cycle-pill ${layout === 'zh-only' || layout === 'en-only' ? 'primary-pill' : ''}`}
          onClick={() => onChangeLayout(cycleLanguageLayout(layout))}
          data-testid="lang-cycle-btn"
          aria-label={`Switch reading language view (current: ${LAYOUT_SHORT_LABELS[layout]})`}
          title="一键切换：双语 / 仅中文 / 仅英文 BSB"
        >
          {LAYOUT_SHORT_LABELS[layout]}
        </button>

        <button
          type="button"
          className={`nav-pill compact-action-btn ${readingMode === 'flip' ? 'primary-pill' : ''}`}
          onClick={() => onChangeReadingMode(readingMode === 'flip' ? 'scroll' : 'flip')}
          aria-pressed={readingMode === 'flip'}
          data-testid="reading-mode-toggle-btn"
          aria-label={readingMode === 'flip' ? 'Switch to scroll mode' : 'Switch to Book-Flip page turn mode (F)'}
          title="切换仿纸书翻页 / 垂直滚动模式 (F)"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11a3 3 0 0 1 3 3v14.5a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 1 2 16V5.5z" />
            <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13a3 3 0 0 0-3 3v14.5a2 2 0 0 1 2-2h7.5A2.5 2.5 0 0 0 22 16V5.5z" />
          </svg>
          <span className="nav-label-md">{readingMode === 'flip' ? '翻页中' : '翻页'}</span>
        </button>

        {appMode === 'study' && (
          <>
            <button
              type="button"
              className="nav-pill compact-action-btn study-header-pill"
              onClick={onOpenPlans}
              data-testid="plans-btn"
              aria-label="Reading plans (P)"
              title="读经计划 · Guided Reading Plans (P)"
            >
              <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
              </svg>
              <span className="nav-label-md">计划</span>
            </button>

            <button
              type="button"
              className="nav-pill compact-action-btn study-header-pill"
              onClick={onOpenNotebook}
              data-testid="notebook-btn"
              aria-label={`Study notebook (${savedCount} saved)`}
              title="灵修笔记与书签 · Study Notebook (N)"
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
          </>
        )}

        <button
          type="button"
          className="nav-pill compact-action-btn"
          onClick={onOpenSearch}
          data-testid="search-btn"
          aria-label="Search Scripture (Cmd/Ctrl+K)"
          title="搜索经文与和合本桥梁 (⌘K)"
        >
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="nav-label-lg">搜索</span>
          <kbd className="kbd-hint">⌘K</kbd>
        </button>

        {appMode === 'study' && (
          <>
            <button
              type="button"
              className="nav-pill desktop-only-pill"
              onClick={() => onChangeScript(zhScript === 'cmncbs' ? 'cmncbt' : 'cmncbs')}
              data-testid="script-toggle-btn"
              title="Switch Simplified (cmncbs) / Traditional (cmncbt)"
            >
              {zhScript === 'cmncbs' ? '简 · 当代' : '繁 · 當代'}
            </button>

            <button
              type="button"
              className={`nav-pill desktop-only-pill ${layout === 'three-col' ? 'active-pill' : ''}`}
              onClick={() => onChangeLayout(layout === 'three-col' ? 'parallel' : 'three-col')}
              data-testid="cuv-col-toggle-btn"
              title="Toggle 3-column CUV cross-reference view"
            >
              {layout === 'three-col' ? '和合本对照：开' : '+ 和合本'}
            </button>
          </>
        )}

        <button
          type="button"
          className="icon-btn"
          {...({ popovertarget: settingsId } as Record<string, string>)}
          aria-label="Reading settings"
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
          aria-label="Reading settings"
        >
          <div className="popover-section">
            <span className="popover-label">Experience Mode · 体验模式 (1 / 2 / 3)</span>
            <div className="segmented" role="group" aria-label="Experience mode">
              <button
                type="button"
                aria-pressed={appMode === 'read'}
                onClick={() => onChangeAppMode('read')}
              >
                📖 纯读
              </button>
              <button
                type="button"
                aria-pressed={appMode === 'listen'}
                onClick={() => onChangeAppMode('listen')}
              >
                🎧 听经
              </button>
              <button
                type="button"
                aria-pressed={appMode === 'study'}
                onClick={() => onChangeAppMode('study')}
              >
                ✦ 研经
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">Page Flow · 翻页 / 滚动</span>
            <div className="segmented" role="group" aria-label="Reading mode">
              <button
                type="button"
                aria-pressed={readingMode === 'scroll'}
                onClick={() => onChangeReadingMode('scroll')}
                data-testid="mode-scroll-btn"
              >
                垂直滚动 · Scroll
              </button>
              <button
                type="button"
                aria-pressed={readingMode === 'flip'}
                onClick={() => onChangeReadingMode('flip')}
                data-testid="mode-flip-btn"
              >
                📖 仿纸书翻页 · Flip
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">Layout · 阅读排布</span>
            <div className="segmented" role="group" aria-label="Reading layout">
              <button
                type="button"
                aria-pressed={layout === 'parallel'}
                onClick={() => onChangeLayout('parallel')}
                data-testid="layout-parallel-btn"
              >
                中英并排
              </button>
              <button
                type="button"
                aria-pressed={layout === 'three-col'}
                onClick={() => onChangeLayout('three-col')}
                data-testid="layout-threecol-btn"
              >
                三栏和合
              </button>
              <button
                type="button"
                aria-pressed={layout === 'zh-only'}
                onClick={() => onChangeLayout('zh-only')}
                data-testid="layout-zh-btn"
              >
                仅中文
              </button>
              <button
                type="button"
                aria-pressed={layout === 'en-only'}
                onClick={() => onChangeLayout('en-only')}
                data-testid="layout-en-btn"
              >
                BSB
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">Typography · 单语正文排版</span>
            <div className="segmented" role="group" aria-label="Single-language text flow">
              <button
                type="button"
                aria-pressed={textFlow === 'paragraph'}
                onClick={() => onChangeTextFlow('paragraph')}
                data-testid="flow-paragraph-btn"
              >
                ¶ 自然段落 (书本)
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
            <span style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
              {layout === 'zh-only' || layout === 'en-only'
                ? '自然段落保留原书分段与诗歌缩进；双语对照自动逐节对齐。'
                : '切换至“仅中 / EN”即可体验自然段落与诗歌书本排版。'}
            </span>
          </div>

          <div className="popover-section">
            <span className="popover-label">Chinese Script · 简繁切换</span>
            <div className="segmented" role="group" aria-label="Chinese script">
              <button
                type="button"
                aria-pressed={zhScript === 'cmncbs'}
                onClick={() => onChangeScript('cmncbs')}
              >
                简体 cmncbs
              </button>
              <button
                type="button"
                aria-pressed={zhScript === 'cmncbt'}
                onClick={() => onChangeScript('cmncbt')}
              >
                繁體 cmncbt
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">Text Size · 字号 ({Math.round(fontScale * 100)}%)</span>
            <div className="segmented" role="group" aria-label="Text size">
              <button
                type="button"
                aria-pressed={fontScale === 0.92}
                onClick={() => onChangeFontScale(0.92)}
              >
                A-
              </button>
              <button
                type="button"
                aria-pressed={fontScale === 1}
                onClick={() => onChangeFontScale(1)}
              >
                标准
              </button>
              <button
                type="button"
                aria-pressed={fontScale === 1.15}
                onClick={() => onChangeFontScale(1.15)}
              >
                A+
              </button>
              <button
                type="button"
                aria-pressed={fontScale === 1.3}
                onClick={() => onChangeFontScale(1.3)}
              >
                大字
              </button>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">Appearance · 主题配色</span>
            <div className="segmented" role="group" aria-label="Color theme">
              <button
                type="button"
                aria-pressed={colorScheme === 'light dark'}
                onClick={() => onChangeColorScheme('light dark')}
                data-testid="theme-system-btn"
              >
                System ({systemScheme})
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
            <span className="popover-label">App &amp; Offline · 安装与离线</span>
            {pwaState.canInstall ? (
              <button
                type="button"
                className="nav-pill active-pill"
                style={{ width: '100%' }}
                onClick={onInstallApp}
                data-testid="pwa-install-btn"
              >
                📲 安装到主屏幕 · Install App (PWA)
              </button>
            ) : pwaState.isStandalone ? (
              <div className="pwa-status-note">
                ✓ 已安装为独立应用 · 读过的章节自动离线缓存
              </div>
            ) : pwaState.isIosSafari ? (
              <div className="pwa-status-note">
                iPhone / iPad：点击 Safari 底部分享图标，选择“添加到主屏幕”即可像原生 App 离线读经。
              </div>
            ) : (
              <div className="pwa-status-note">
                ✦ 已启用离线缓存 · 可在浏览器地址栏或菜单安装为桌面/手机应用
              </div>
            )}
          </div>

          <div className="popover-section shortcuts-section">
            <span className="popover-label">Shortcuts · 键盘快捷键</span>
            <div className="shortcuts-grid">
              <span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> 纯读/听经/研经</span>
              <span><kbd>F</kbd> 翻页/滚动</span>
              <span><kbd>[</kbd> <kbd>]</kbd> 上/下一章</span>
              <span><kbd>←</kbd> <kbd>→</kbd> 翻页</span>
              <span><kbd>/</kbd> 搜索经文</span>
              <span><kbd>B</kbd> 经卷目录</span>
              <span><kbd>P</kbd> <kbd>N</kbd> 计划/笔记</span>
              <span><kbd>Space</kbd> 朗读/暂停</span>
            </div>
          </div>

          <div className="popover-section">
            <span className="popover-label">Tools · 灵修工具</span>
            <div className="settings-tools-grid">
              <button
                type="button"
                className="nav-pill"
                onClick={onOpenPlans}
                data-testid="open-plans-from-settings"
              >
                📅 读经计划
              </button>
              <button
                type="button"
                className="nav-pill"
                onClick={onOpenNotebook}
                data-testid="open-notebook-from-settings"
              >
                🔖 笔记{savedCount > 0 ? ` (${savedCount})` : ''}
              </button>
            </div>
            <button
              type="button"
              className="nav-pill"
              style={{ width: '100%' }}
              onClick={onOpenLexicon}
              data-testid="open-lexicon-from-settings"
            >
              🎙 朗读正音词典 · TTS Lexicon
            </button>
          </div>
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
