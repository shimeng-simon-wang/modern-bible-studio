/**
 * Persistent reader display preferences (layout, Chinese script, font scale, scroll vs book-flip mode)
 * and pure pagination geometry helpers for Book-Flip mode across Mobile, Tablet, and Desktop Web.
 */
import type { AppMode, LayoutMode, ReadingMode, TextFlowMode, ZhScript } from './types';

export interface ReaderPrefs {
  layout: LayoutMode;
  zhScript: ZhScript;
  fontScale: number;
  readingMode: ReadingMode;
  appMode: AppMode;
  textFlow: TextFlowMode;
}

export const READER_PREFS_STORAGE_KEY = 'mbs-reader-prefs-v1';

const DEFAULT_PREFS: ReaderPrefs = {
  layout: 'parallel',
  zhScript: 'cmncbs',
  fontScale: 1,
  readingMode: 'scroll',
  appMode: 'read',
  textFlow: 'paragraph',
};

const VALID_LAYOUTS = new Set<LayoutMode>(['parallel', 'three-col', 'zh-only', 'en-only']);
const VALID_SCRIPTS = new Set<ZhScript>(['cmncbs', 'cmncbt']);
const VALID_MODES = new Set<ReadingMode>(['scroll', 'flip']);
const VALID_APP_MODES = new Set<AppMode>(['read', 'listen', 'study']);
const VALID_TEXT_FLOWS = new Set<TextFlowMode>(['paragraph', 'verse']);

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadReaderPrefs(storage: StorageLike | null = getDefaultStorage()): ReaderPrefs {
  if (!storage) return { ...DEFAULT_PREFS };
  try {
    const raw = storage.getItem(READER_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_PREFS };
    return {
      layout: VALID_LAYOUTS.has(parsed.layout) ? parsed.layout : DEFAULT_PREFS.layout,
      zhScript: VALID_SCRIPTS.has(parsed.zhScript) ? parsed.zhScript : DEFAULT_PREFS.zhScript,
      fontScale:
        typeof parsed.fontScale === 'number' && parsed.fontScale >= 0.8 && parsed.fontScale <= 1.5
          ? parsed.fontScale
          : DEFAULT_PREFS.fontScale,
      readingMode: VALID_MODES.has(parsed.readingMode) ? parsed.readingMode : DEFAULT_PREFS.readingMode,
      appMode: VALID_APP_MODES.has(parsed.appMode) ? parsed.appMode : DEFAULT_PREFS.appMode,
      textFlow: VALID_TEXT_FLOWS.has(parsed.textFlow) ? parsed.textFlow : DEFAULT_PREFS.textFlow,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveReaderPrefs(
  prefs: ReaderPrefs,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(READER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

/**
 * Cycles the quick 1-tap reading language view smoothly:
 * parallel (双语) -> zh-only (仅中文) -> en-only (BSB) -> parallel (双语)
 * (if currently in three-col, jumps to zh-only so users can always isolate 1 language in 1 tap).
 */
export function cycleLanguageLayout(current: LayoutMode): LayoutMode {
  if (current === 'parallel' || current === 'three-col') return 'zh-only';
  if (current === 'zh-only') return 'en-only';
  return 'parallel';
}

export interface BookSpreadMetrics {
  columnsPerSpread: 1 | 2;
  columnWidth: number;
  columnGap: number;
  spreadStride: number;
  totalSpreads: number;
  totalPages: number;
}

/**
 * Computes pixel-exact multi-column book spread metrics:
 *  - Single-language (`zh-only` or `en-only`) on Tablet/Desktop (>= 880px): true 2-page open book spread!
 *  - Bilingual (`parallel` / `three-col`) or Mobile (< 880px): 1 paginated column per spread
 *    (in desktop parallel mode, Chinese and BSB already form the left & right facing pages!).
 */
export function computeBookSpreadMetrics({
  viewportWidth,
  layout,
  scrollWidth,
  gap,
}: {
  viewportWidth: number;
  layout: LayoutMode;
  scrollWidth: number;
  gap?: number;
}): BookSpreadMetrics {
  const safeW = Math.max(240, Math.floor(viewportWidth));
  const isTwoPageSingleLang = safeW >= 880 && (layout === 'zh-only' || layout === 'en-only');
  const columnsPerSpread: 1 | 2 = isTwoPageSingleLang ? 2 : 1;
  const columnGap = gap ?? (safeW >= 880 ? 52 : 28);
  const columnWidth = columnsPerSpread === 2 ? (safeW - columnGap) / 2 : safeW;
  const spreadStride = safeW + columnGap;

  const effectiveScroll = Math.max(safeW, scrollWidth);
  const totalSpreads = Math.max(1, Math.ceil((effectiveScroll - 6) / spreadStride));
  const totalPages =
    columnsPerSpread === 2
      ? Math.max(1, Math.ceil((effectiveScroll - 6) / (columnWidth + columnGap)))
      : totalSpreads;

  return {
    columnsPerSpread,
    columnWidth,
    columnGap,
    spreadStride,
    totalSpreads,
    totalPages,
  };
}

export function formatBookPageLabel(
  spreadIndex: number,
  metrics: BookSpreadMetrics,
): string {
  if (metrics.columnsPerSpread === 2) {
    const leftPage = spreadIndex * 2 + 1;
    const rightPage = Math.min(metrics.totalPages, leftPage + 1);
    if (leftPage >= rightPage) {
      return `第 ${leftPage} / ${metrics.totalPages} 页`;
    }
    return `第 ${leftPage}–${rightPage} / ${metrics.totalPages} 页`;
  }
  return `第 ${spreadIndex + 1} / ${metrics.totalSpreads} 页`;
}
