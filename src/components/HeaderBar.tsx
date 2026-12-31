import { useEffect, useId, useRef } from 'react';
import type { LayoutMode, ZhScript } from '../lib/types';

export type ColorSchemePref = 'light dark' | 'light' | 'dark';

interface HeaderBarProps {
  bookTitleZh: string;
  bookTitleEn: string;
  chapter: number;
  zhScript: ZhScript;
  layout: LayoutMode;
  fontScale: number;
  colorScheme: ColorSchemePref;
  onOpenBooks: () => void;
  onOpenSearch: () => void;
  onChangeScript: (script: ZhScript) => void;
  onChangeLayout: (layout: LayoutMode) => void;
  onChangeFontScale: (scale: number) => void;
  onChangeColorScheme: (scheme: ColorSchemePref) => void;
  onOpenLexicon: () => void;
}

export function HeaderBar({
  bookTitleZh,
  bookTitleEn,
  chapter,
  zhScript,
  layout,
  fontScale,
  colorScheme,
  onOpenBooks,
  onOpenSearch,
  onChangeScript,
  onChangeLayout,
  onChangeFontScale,
  onChangeColorScheme,
  onOpenLexicon,
}: HeaderBarProps) {
  const settingsId = useId();
  const barRef = useRef<HTMLElement>(null);

  // Fallback for browsers without CSS scroll-state container queries
  useEffect(() => {
    if (typeof CSS !== 'undefined' && CSS.supports('container-type', 'scroll-state')) {
      return;
    }
    const bar = barRef.current;
    if (!bar) return;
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
  }, []);

  const systemScheme =
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'Dark'
      : 'Light';

  return (
    <header ref={barRef} className="top-bar">
      <div className="top-bar-group">
        <a
          href="#top"
          className="brand-mark"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        >
          <img src="/icon.svg" alt="" width={26} height={26} />
          <span className="brand-label-text">现代读经室</span>
        </a>

        <button
          type="button"
          className="nav-pill primary-pill"
          onClick={onOpenBooks}
          data-testid="book-picker-btn"
        >
          <span>
            {bookTitleZh} {chapter}
          </span>
          <span style={{ opacity: 0.72, fontWeight: 400 }}>{bookTitleEn}</span>
          <span aria-hidden="true">▾</span>
        </button>
      </div>

      <div className="top-bar-group">
        <button
          type="button"
          className="nav-pill"
          onClick={onOpenSearch}
          data-testid="search-btn"
          aria-label="Search Scripture (Cmd/Ctrl+K)"
        >
          <span aria-hidden="true">⌕</span>
          <span>搜索 / Search</span>
          <kbd className="kbd-hint">⌘K</kbd>
        </button>

        <button
          type="button"
          className="nav-pill"
          onClick={() => onChangeScript(zhScript === 'cmncbs' ? 'cmncbt' : 'cmncbs')}
          data-testid="script-toggle-btn"
          title="Switch Simplified (cmncbs) / Traditional (cmncbt)"
        >
          {zhScript === 'cmncbs' ? '简 · 当代' : '繁 · 當代'}
        </button>

        <button
          type="button"
          className={`nav-pill ${layout === 'three-col' ? 'active-pill' : ''}`}
          onClick={() => onChangeLayout(layout === 'three-col' ? 'parallel' : 'three-col')}
          data-testid="cuv-col-toggle-btn"
          title="Toggle 3-column CUV cross-reference view"
        >
          {layout === 'three-col' ? '和合本对照：开' : '+ 和合本对照'}
        </button>

        <button
          type="button"
          className="icon-btn"
          {...({ popovertarget: settingsId } as Record<string, string>)}
          aria-label="Reading settings"
          data-testid="settings-btn"
        >
          ⚙
        </button>

        <div
          id={settingsId}
          {...({ popover: 'auto' } as Record<string, string>)}
          className="settings-popover"
          aria-label="Reading settings"
        >
          <div className="popover-section">
            <span className="popover-label">Layout · 阅读排布</span>
            <div className="segmented" role="group" aria-label="Reading layout">
              <button
                type="button"
                aria-pressed={layout === 'parallel'}
                onClick={() => onChangeLayout('parallel')}
              >
                中英并排
              </button>
              <button
                type="button"
                aria-pressed={layout === 'three-col'}
                onClick={() => onChangeLayout('three-col')}
              >
                三栏和合
              </button>
              <button
                type="button"
                aria-pressed={layout === 'zh-only'}
                onClick={() => onChangeLayout('zh-only')}
              >
                仅中文
              </button>
              <button
                type="button"
                aria-pressed={layout === 'en-only'}
                onClick={() => onChangeLayout('en-only')}
              >
                BSB
              </button>
            </div>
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
            <button
              type="button"
              className="nav-pill"
              style={{ width: '100%' }}
              onClick={onOpenLexicon}
              data-testid="open-lexicon-from-settings"
            >
              🎙 朗读正音词典 · TTS Pronunciation Lexicon
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
