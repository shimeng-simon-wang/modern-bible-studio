import { useEffect, useId, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { isDockViewport } from '../lib/breakpoints';

interface SheetShellProps {
  open: boolean;
  title: string;
  subtitle?: string;
  testId: string;
  headerActions?: ReactNode;
  onClose: () => void;
  /** Element to return focus to when the sheet closes (e.g. the verse that opened it). */
  returnFocus?: () => HTMLElement | null;
  /** Key whose change moves initial focus to the sheet heading when opening from closed. */
  children: ReactNode;
}

/**
 * Shared responsive sheet shell:
 *  - < 880 px: fixed bottom sheet with a swipe-down grab handle (max 70 dvh, scrollable body).
 *  - >= 880 px: docked 360 px right-hand panel alongside Scripture.
 * Non-modal (`aria-modal="false"`) so the reader can keep scrolling, flipping pages, or tapping other verses.
 */
export function SheetShell({
  open,
  title,
  subtitle,
  testId,
  headerActions,
  onClose,
  returnFocus,
  children,
}: SheetShellProps) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const returnFocusRef = useRef(returnFocus);
  returnFocusRef.current = returnFocus;

  const [dragY, setDragY] = useState(0);
  const touchStartYRef = useRef<number | null>(null);

  // Move focus to the heading when the sheet opens from closed, and return focus when it closes.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      requestAnimationFrame(() => {
        headingRef.current?.focus({ preventScroll: true });
      });
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      requestAnimationFrame(() => {
        returnFocusRef.current?.()?.focus({ preventScroll: true });
      });
    }
  }, [open]);

  // Escape closes the sheet regardless of where focus sits inside it (unless IME is composing).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Escape') return;
      if (document.querySelector('dialog[open]')) return;
      try {
        if (document.querySelector('[popover]:popover-open')) return;
      } catch {
        // ignore
      }
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (isDockViewport() || e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    setDragY(0);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current == null || e.touches.length !== 1) return;
    const dy = Math.max(0, e.touches[0].clientY - touchStartYRef.current);
    setDragY(dy);
  };

  const handleTouchEnd = () => {
    if (touchStartYRef.current == null) return;
    const dy = dragY;
    touchStartYRef.current = null;
    setDragY(0);
    if (dy >= 64) {
      onClose();
    }
  };

  return (
    <aside
      className={`sheet-shell ${dragY > 0 ? 'is-dragging' : ''}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      data-testid={testId}
    >
      <div
        className="sheet-header-zone"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <div className="sheet-grab-bar" aria-hidden="true">
          <span className="sheet-grab-pill" />
        </div>
        <div className="sheet-header-row">
          <div className="sheet-title-wrap">
            <h2 ref={headingRef} id={titleId} tabIndex={-1} className="sheet-title" data-testid={`${testId}-title`}>
              {title}
            </h2>
            {subtitle && <span className="sheet-subtitle">{subtitle}</span>}
          </div>
          <div className="sheet-header-actions">
            {headerActions}
            <button
              type="button"
              className="icon-btn sheet-close-btn"
              onClick={onClose}
              aria-label="关闭面板"
              title="关闭 (Esc)"
              data-testid="sheet-close"
            >
              ✕
            </button>
          </div>
        </div>
      </div>

      <div className="sheet-scroll-body">{children}</div>
    </aside>
  );
}
