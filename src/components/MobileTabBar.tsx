import { useEffect, useRef } from 'react';
import type { UiCopy } from '../lib/i18n';

export type MobileActiveTab = 'read' | 'search' | 'plans' | 'notebook';

interface MobileTabBarProps {
  activeTab: MobileActiveTab;
  savedCount: number;
  uiCopy: UiCopy;
  hidden?: boolean;
  onSelectRead: () => void;
  onOpenSearch: () => void;
  onOpenPlans: () => void;
  onOpenNotebook: () => void;
}

/**
 * Fixed 4-tab bottom navigation bar on phones (<= 720 px).
 * Syncs its exact height into `--tabbar-height` so AudioStudioBar and reader padding stack cleanly above it.
 */
export function MobileTabBar({
  activeTab,
  savedCount,
  uiCopy,
  hidden = false,
  onSelectRead,
  onOpenSearch,
  onOpenPlans,
  onOpenNotebook,
}: MobileTabBarProps) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hidden) {
      document.documentElement.style.setProperty('--tabbar-height', '0px');
      return;
    }
    const el = navRef.current;
    if (!el) return;
    const syncHeight = () => {
      const style = window.getComputedStyle(el);
      const h = style.display === 'none' ? 0 : Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--tabbar-height', `${h}px`);
    };
    syncHeight();
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    window.addEventListener('resize', syncHeight, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncHeight);
      document.documentElement.style.setProperty('--tabbar-height', '0px');
    };
  }, [hidden]);

  if (hidden) return null;

  return (
    <nav ref={navRef} className="mobile-tab-bar" aria-label="Primary navigation" data-testid="mobile-tab-bar">
      <button
        type="button"
        className="mobile-tab-btn"
        aria-current={activeTab === 'read' ? 'page' : undefined}
        onClick={onSelectRead}
        data-testid="tab-read"
      >
        <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H11a3 3 0 0 1 3 3v14.5a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 1 2 16V5.5z" />
          <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H13a3 3 0 0 0-3 3v14.5a2 2 0 0 1 2-2h7.5A2.5 2.5 0 0 0 22 16V5.5z" />
        </svg>
        <span>{uiCopy.readTab}</span>
      </button>

      <button
        type="button"
        className="mobile-tab-btn"
        aria-current={activeTab === 'search' ? 'page' : undefined}
        onClick={onOpenSearch}
        data-testid="tab-search"
      >
        <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span>{uiCopy.search}</span>
      </button>

      <button
        type="button"
        className="mobile-tab-btn"
        aria-current={activeTab === 'plans' ? 'page' : undefined}
        onClick={onOpenPlans}
        data-testid="tab-plans"
      >
        <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="3" />
          <path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
        </svg>
        <span>{uiCopy.plans}</span>
      </button>

      <button
        type="button"
        className="mobile-tab-btn"
        aria-current={activeTab === 'notebook' ? 'page' : undefined}
        onClick={onOpenNotebook}
        data-testid="tab-notebook"
      >
        <span className="mobile-tab-icon-wrap">
          <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3h11a2 2 0 0 1 2 2v16l-7-3.5L5 21V5a2 2 0 0 1 1-2z" />
          </svg>
          {savedCount > 0 && (
            <span className="mobile-tab-badge" data-testid="tab-notebook-badge">
              {savedCount}
            </span>
          )}
        </span>
        <span>{uiCopy.notebook}</span>
      </button>
    </nav>
  );
}
