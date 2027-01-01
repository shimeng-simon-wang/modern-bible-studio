import { useCallback, useEffect, useRef } from 'react';

interface ModalDialogOptions {
  /** Runs right before `showModal()` (reset local state here). */
  onOpen?: () => void;
  /** Runs right after `showModal()` (focus / scroll tweaks). */
  afterOpen?: (dialog: HTMLDialogElement) => void;
  /** Element to focus on close when the original opener is gone or hidden. */
  fallbackFocus?: () => HTMLElement | null;
}

function isFocusable(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement) || !el.isConnected) return false;
  if (el === document.body) return false;
  const check = (el as HTMLElement & { checkVisibility?: () => boolean }).checkVisibility;
  if (typeof check === 'function') return check.call(el);
  return el.getClientRects().length > 0;
}

/**
 * Shared controller for the app's modal `<dialog>`s:
 *  - syncs the `open` prop with `showModal()` / `close()`
 *  - light-dismiss fallback for browsers without `closedby="any"` (Safari)
 *  - returns focus to the opener, or to a fallback when the opener is hidden
 *    (e.g. a button inside a popover that closed meanwhile).
 */
export function useModalDialog(open: boolean, onClose: () => void, opts: ModalDialogOptions = {}) {
  const ref = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<Element | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current = document.activeElement;
      optsRef.current.onOpen?.();
      dialog.showModal();
      optsRef.current.afterOpen?.(dialog);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for closedby="any"
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleClose = useCallback(() => {
    if (ref.current) ref.current.returnValue = '';
    const opener = openerRef.current;
    openerRef.current = null;
    onCloseRef.current();
    requestAnimationFrame(() => {
      // Native <dialog> already restores focus when it can; only step in when it couldn't.
      const active = document.activeElement;
      if (active && active !== document.body && isFocusable(active)) return;
      if (isFocusable(opener)) {
        opener.focus({ preventScroll: true });
        return;
      }
      optsRef.current.fallbackFocus?.()?.focus({ preventScroll: true });
    });
  }, []);

  return {
    ref,
    dialogProps: {
      ref,
      onClose: handleClose,
      ...({ closedby: 'any' } as Record<string, string>),
    },
  };
}
