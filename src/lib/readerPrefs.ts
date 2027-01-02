/**
 * Persistent reader preferences (layout, Chinese script, font scale, scroll vs book-flip mode,
 * audio voice / speed / track choices) and pure pagination geometry helpers for Book-Flip mode
 * across Mobile, Tablet, and Desktop Web.
 *
 * v2 absorbs the previously scattered `mbs-voice-id` / `mbs-auto-advance` keys and adds the
 * playback rate and per-language track choice. `color-scheme` intentionally keeps its own key
 * because the pre-paint inline script in index.html reads it before React loads.
 */
import type { CalvinViewPref, LayoutMode, ReadingMode, TextFlowMode, ZhScript } from './types';
import type { UiLangPref } from './i18n';
import type { EnFontId, ZhFontId } from './fonts';

export interface ReaderPrefs {
  layout: LayoutMode;
  zhScript: ZhScript;
  uiLang: UiLangPref;
  fontScale: number;
  zhFont: ZhFontId;
  enFont: EnFontId;
  readingMode: ReadingMode;
  focusMode: boolean;
  textFlow: TextFlowMode;
  showVerseNumbers: boolean;
  showHeadings: boolean;
  calvinView: CalvinViewPref;
  playbackRate: number;
  preferredZhVoice: string;
  autoAdvance: boolean;
  preferredTrackByLang: { zh?: string; en?: string };
}

export const READER_PREFS_STORAGE_KEY = 'mbs-reader-prefs-v2';
export const LEGACY_PREFS_KEYS = {
  v1: 'mbs-reader-prefs-v1',
  voice: 'mbs-voice-id',
  autoAdvance: 'mbs-auto-advance',
} as const;

export const ZH_VOICE_IDS = ['voice_a9q5t4vjrjca', 'voice_lce9ffuevaxv'] as const;
export const PLAYBACK_RATES = [0.85, 1, 1.15, 1.3] as const;

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  layout: 'parallel',
  zhScript: 'cmncbs',
  uiLang: 'auto',
  fontScale: 1,
  zhFont: 'serif',
  enFont: 'serif',
  readingMode: 'scroll',
  focusMode: false,
  textFlow: 'paragraph',
  showVerseNumbers: true,
  showHeadings: true,
  calvinView: 'auto',
  playbackRate: 1,
  preferredZhVoice: ZH_VOICE_IDS[0],
  autoAdvance: false,
  preferredTrackByLang: {},
};
const DEFAULT_PREFS = DEFAULT_READER_PREFS;

const VALID_LAYOUTS = new Set<LayoutMode>(['parallel', 'three-col', 'zh-only', 'en-only']);
const VALID_SCRIPTS = new Set<ZhScript>(['cmncbs', 'cmncbt']);
const VALID_UI_LANGS = new Set<UiLangPref>(['auto', 'zh-Hans', 'zh-Hant', 'en']);
const VALID_ZH_FONTS = new Set<ZhFontId>(['serif', 'sans', 'kai']);
const VALID_EN_FONTS = new Set<EnFontId>(['serif', 'literata', 'roboto', 'inter']);
const VALID_MODES = new Set<ReadingMode>(['scroll', 'flip']);
const VALID_TEXT_FLOWS = new Set<TextFlowMode>(['paragraph', 'verse']);
const VALID_CALVIN_VIEWS = new Set<CalvinViewPref>(['auto', 'digest', 'zh', 'bilingual', 'full']);
const VALID_VOICES = new Set<string>(ZH_VOICE_IDS);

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

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function sanitizeTrackMap(value: unknown): { zh?: string; en?: string } {
  if (!value || typeof value !== 'object') return {};
  const out: { zh?: string; en?: string } = {};
  const v = value as Record<string, unknown>;
  if (typeof v.zh === 'string' && v.zh.length <= 80) out.zh = v.zh;
  if (typeof v.en === 'string' && v.en.length <= 80) out.en = v.en;
  return out;
}

/** Validates any partial/untrusted object into a complete ReaderPrefs. */
export function sanitizeReaderPrefs(parsed: Record<string, unknown> | null): ReaderPrefs {
  if (!parsed) return { ...DEFAULT_PREFS, preferredTrackByLang: {} };
  const p = parsed as Record<string, any>;
  return {
    layout: VALID_LAYOUTS.has(p.layout) ? p.layout : DEFAULT_PREFS.layout,
    zhScript: VALID_SCRIPTS.has(p.zhScript) ? p.zhScript : DEFAULT_PREFS.zhScript,
    uiLang: VALID_UI_LANGS.has(p.uiLang) ? p.uiLang : DEFAULT_PREFS.uiLang,
    fontScale:
      typeof p.fontScale === 'number' && p.fontScale >= 0.8 && p.fontScale <= 1.5
        ? p.fontScale
        : DEFAULT_PREFS.fontScale,
    zhFont: VALID_ZH_FONTS.has(p.zhFont) ? p.zhFont : DEFAULT_PREFS.zhFont,
    enFont: VALID_EN_FONTS.has(p.enFont) ? p.enFont : DEFAULT_PREFS.enFont,
    readingMode: VALID_MODES.has(p.readingMode) ? p.readingMode : DEFAULT_PREFS.readingMode,
    // Legacy `appMode: 'read'` intentionally migrates to focusMode: false so readers get the modeless sheet.
    focusMode: typeof p.focusMode === 'boolean' ? p.focusMode : DEFAULT_PREFS.focusMode,
    textFlow: VALID_TEXT_FLOWS.has(p.textFlow) ? p.textFlow : DEFAULT_PREFS.textFlow,
    showVerseNumbers:
      typeof p.showVerseNumbers === 'boolean' ? p.showVerseNumbers : DEFAULT_PREFS.showVerseNumbers,
    showHeadings:
      typeof p.showHeadings === 'boolean' ? p.showHeadings : DEFAULT_PREFS.showHeadings,
    calvinView: VALID_CALVIN_VIEWS.has(p.calvinView) ? p.calvinView : DEFAULT_PREFS.calvinView,
    playbackRate:
      typeof p.playbackRate === 'number' && p.playbackRate >= 0.5 && p.playbackRate <= 2
        ? p.playbackRate
        : DEFAULT_PREFS.playbackRate,
    preferredZhVoice: VALID_VOICES.has(p.preferredZhVoice) ? p.preferredZhVoice : DEFAULT_PREFS.preferredZhVoice,
    autoAdvance: typeof p.autoAdvance === 'boolean' ? p.autoAdvance : DEFAULT_PREFS.autoAdvance,
    preferredTrackByLang: sanitizeTrackMap(p.preferredTrackByLang),
  };
}

export function loadReaderPrefs(storage: StorageLike | null = getDefaultStorage()): ReaderPrefs {
  if (!storage) return sanitizeReaderPrefs(null);
  try {
    const v2 = parseJsonObject(storage.getItem(READER_PREFS_STORAGE_KEY));
    if (v2) return sanitizeReaderPrefs(v2);

    // First run on v2: migrate v1 + the legacy standalone keys, or auto-detect zh-Hant on brand-new devices.
    const rawV1 = parseJsonObject(storage.getItem(LEGACY_PREFS_KEYS.v1));
    const legacyVoice = storage.getItem(LEGACY_PREFS_KEYS.voice);
    const legacyAuto = storage.getItem(LEGACY_PREFS_KEYS.autoAdvance);
    if (!rawV1 && !legacyVoice && !legacyAuto) {
      const navLang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
      const initialScript: ZhScript = /^zh[-_](tw|hk|mo|hant)/i.test(navLang) ? 'cmncbt' : 'cmncbs';
      return sanitizeReaderPrefs({ zhScript: initialScript });
    }
    return sanitizeReaderPrefs({
      ...(rawV1 || {}),
      preferredZhVoice: legacyVoice ?? undefined,
      autoAdvance: legacyAuto === 'true' ? true : legacyAuto === 'false' ? false : undefined,
    });
  } catch {
    return sanitizeReaderPrefs(null);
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

export interface BookSpreadMetrics {
  columnsPerSpread: 1 | 2;
  /** Exact integer width (px) to lock `.book-track` so browser multi-column stride matches JS 1:1. */
  trackWidth: number;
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
 *  - Locks `trackWidth` and `columnWidth` to exact integers <= `viewportWidth` so CSS multi-column
 *    never drifts sub-pixels rightward across pages (preventing right-edge clipping on long chapters).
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
  const columnGap = Math.max(0, Math.round(gap ?? (safeW >= 880 ? 52 : 28)));
  const columnWidth =
    columnsPerSpread === 2 ? Math.floor((safeW - columnGap) / 2) : safeW;
  const trackWidth =
    columnsPerSpread === 2 ? columnWidth * 2 + columnGap : columnWidth;
  const spreadStride = trackWidth + columnGap;

  const effectiveScroll = Math.max(trackWidth, scrollWidth);
  const totalSpreads = Math.max(1, Math.ceil((effectiveScroll - 6) / spreadStride));
  const totalPages =
    columnsPerSpread === 2
      ? Math.max(1, Math.ceil((effectiveScroll - 6) / (columnWidth + columnGap)))
      : totalSpreads;

  return {
    columnsPerSpread,
    trackWidth,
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

export interface SpreadFragment {
  spread: number;
  /** Horizontal line-box width (px) on this spread — proportional to visible character count. */
  weight: number;
}

/**
 * Resolves which Book-Flip spread should be displayed for a verse that may span multiple pages.
 * Aggregates line-box widths per spread and advances to the continuation spread as `verseProgress`
 * crosses each page's share (with a gentle `lead` look-ahead so eyes never stall at the bottom margin).
 */
export function resolveSpreadForVerseProgress(
  fragments: SpreadFragment[],
  verseProgress: number,
  lead = 0.06,
): number | null {
  if (!fragments || fragments.length === 0) return null;

  const bySpread = new Map<number, number>();
  for (const f of fragments) {
    if (!Number.isFinite(f.spread) || f.spread < 0) continue;
    const w = Math.max(0, Number.isFinite(f.weight) ? f.weight : 0);
    if (w <= 0) continue;
    bySpread.set(f.spread, (bySpread.get(f.spread) || 0) + w);
  }
  const ordered = Array.from(bySpread.entries()).sort((a, b) => a[0] - b[0]);
  if (ordered.length === 0) return null;
  if (ordered.length === 1) return ordered[0][0];

  const totalWeight = ordered.reduce((sum, [, w]) => sum + w, 0);
  if (totalWeight <= 0) return ordered[0][0];

  const clamped = Math.max(0, Math.min(1, Number.isFinite(verseProgress) ? verseProgress : 0));
  const effectiveProgress = Math.min(1, clamped + Math.max(0, Number.isFinite(lead) ? lead : 0));

  let cumulative = 0;
  for (let i = 0; i < ordered.length; i++) {
    const [spread, weight] = ordered[i];
    cumulative += weight / totalWeight;
    if (effectiveProgress < cumulative || i === ordered.length - 1) {
      return spread;
    }
  }
  return ordered[ordered.length - 1][0];
}
