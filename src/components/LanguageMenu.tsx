import { useId, useRef } from 'react';
import { LAYOUT_HINTS, LAYOUT_LABELS, LAYOUT_ORDER } from '../lib/labels';
import type { LayoutMode } from '../lib/types';

interface LanguageMenuProps {
  layout: LayoutMode;
  onChangeLayout: (layout: LayoutMode) => void;
}

/** The single place to choose which Bible text(s) are on screen (replaces the old cycle button, CUV toggle and audio-hub language block). */
export function LanguageMenu({ layout, onChangeLayout }: LanguageMenuProps) {
  const menuId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);

  const choose = (next: LayoutMode) => {
    onChangeLayout(next);
    try {
      (popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null)?.hidePopover?.();
    } catch {
      // popover already closed
    }
  };

  return (
    <>
      <button
        type="button"
        className="nav-pill compact-action-btn lang-menu-pill"
        {...({ popovertarget: menuId } as Record<string, string>)}
        aria-label={`阅读语言：${LAYOUT_LABELS[layout]}`}
        title="选择显示的经文语言"
        data-testid="lang-menu-btn"
      >
        <span className="lang-menu-label">{layout === 'three-col' ? '三栏' : LAYOUT_LABELS[layout]}</span>
        <span aria-hidden="true">▾</span>
      </button>
      <div
        id={menuId}
        ref={popoverRef}
        {...({ popover: 'auto' } as Record<string, string>)}
        className="lang-menu-popover"
        role="dialog"
        aria-label="阅读语言"
        data-testid="lang-menu-popover"
      >
        <div className="lang-menu-options" role="group" aria-label="阅读语言">
          {LAYOUT_ORDER.map((option) => (
            <button
              key={option}
              type="button"
              className="lang-menu-option"
              aria-pressed={layout === option}
              onClick={() => choose(option)}
              data-testid={`lang-option-${option}`}
            >
              <span className="lang-menu-option-title">{LAYOUT_LABELS[option]}</span>
              <span className="lang-menu-option-hint">{LAYOUT_HINTS[option]}</span>
              <span className="lang-menu-option-check" aria-hidden="true">
                {layout === option ? '✓' : ''}
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
