/**
 * Client-side helpers for matching verses to John Calvin's commentary entries
 * (supporting both exact single-verse entries and multi-verse ranges like Psalm 23:1-6
 * or Matthew 26:1-2) and formatting clean bilingual range / reading-time badges.
 */
import type { UiLocale } from './i18n';
import type { CalvinVerseEntry } from './types';

export interface ResolvedCalvinMatch {
  entry: CalvinVerseEntry;
  isRangeMatch: boolean;
}

export function resolveCalvinEntryForVerse(
  entries: CalvinVerseEntry[] | undefined,
  verseNumber: number,
): ResolvedCalvinMatch | null {
  if (!entries || entries.length === 0 || !Number.isFinite(verseNumber) || verseNumber < 1) {
    return null;
  }

  const exact = entries.find((e) => e.verseStart === verseNumber);
  if (exact) {
    return { entry: exact, isRangeMatch: exact.verseEnd > exact.verseStart };
  }

  const covering = entries.find((e) => e.verseStart <= verseNumber && verseNumber <= e.verseEnd);
  if (covering) {
    return { entry: covering, isRangeMatch: true };
  }

  return null;
}

export function formatCalvinRangeLabel(
  entry: Pick<CalvinVerseEntry, 'verseStart' | 'verseEnd'>,
  locale: UiLocale,
): string {
  const isRange = entry.verseEnd > entry.verseStart;
  if (locale === 'en') {
    return isRange ? `vv. ${entry.verseStart}–${entry.verseEnd}` : `v. ${entry.verseStart}`;
  }
  const unit = locale === 'zh-Hant' ? '節' : '节';
  return isRange ? `第 ${entry.verseStart}–${entry.verseEnd} ${unit}` : `第 ${entry.verseStart} ${unit}`;
}

export function estimateCalvinReadMinutes(charCount: number): number {
  // Average ~1,100 English characters per minute for thoughtful theology reading
  return Math.max(1, Math.round(Math.max(1, charCount) / 1100));
}
