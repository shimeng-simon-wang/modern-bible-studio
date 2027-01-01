import type { KeyboardEvent, MouseEvent } from 'react';

const IGNORE_CLICK_SELECTOR = 'button, a, input, textarea, select, label';

interface VerseInteractionOptions {
  verseStart: number;
  isSelected: boolean;
  onSelectVerse: (verseStart: number | null) => void;
}

/**
 * Shared tap / keyboard interaction for both VerseRow and ParagraphBlockView:
 * tapping any verse opens (or toggles) the Verse Sheet, while preserving native text selection.
 */
export function useVerseInteraction({
  verseStart,
  isSelected,
  onSelectVerse,
}: VerseInteractionOptions) {
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(IGNORE_CLICK_SELECTOR)) return;
    if (window.getSelection()?.toString()) return;
    e.stopPropagation();
    onSelectVerse(isSelected ? null : verseStart);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onSelectVerse(isSelected ? null : verseStart);
    }
  };

  return {
    tabIndex: 0,
    'aria-current': (isSelected ? 'true' : undefined) as 'true' | undefined,
    onClick,
    onKeyDown,
  };
}
