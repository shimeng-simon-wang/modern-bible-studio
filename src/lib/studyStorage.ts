/**
 * Personal Study Notebook persistence (Highlights, Bookmarks, Private Notes, Last Position)
 * & clean bilingual Markdown export ($0 server/API cost, 100% private local-first storage).
 */

export type HighlightColor = 'gold' | 'sage' | 'clay' | 'slate';

export interface VerseStudyEntry {
  key: string; // e.g. "RUT:1:16"
  bookId: string;
  bookNameZh: string;
  bookNameEn: string;
  chapter: number;
  verseStart: number;
  verseLabel: string;
  zhText: string;
  bsbText: string;
  highlight?: HighlightColor;
  bookmarked?: boolean;
  note?: string;
  updatedAt: string;
}

export interface LastReadPosition {
  bookId: string;
  chapter: number;
  bookNameZh?: string;
  bookNameEn?: string;
  updatedAt: string;
}

export const STUDY_ENTRIES_STORAGE_KEY = 'mbs-study-notebook-v1';
export const LAST_POSITION_STORAGE_KEY = 'mbs-last-position-v1';

export const HIGHLIGHT_SWATCHES: Array<{
  id: HighlightColor;
  labelZh: string;
  labelEn: string;
  dotColor: string;
}> = [
  { id: 'gold', labelZh: '琥珀金', labelEn: 'Gold', dotColor: '#D9A441' },
  { id: 'sage', labelZh: '橄榄绿', labelEn: 'Sage', dotColor: '#5B9A6E' },
  { id: 'clay', labelZh: '赤陶暖', labelEn: 'Clay', dotColor: '#C96D53' },
  { id: 'slate', labelZh: '黛青蓝', labelEn: 'Slate', dotColor: '#5C7F9E' },
];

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

export function makeVerseKey(bookId: string, chapter: number, verseStart: number): string {
  return `${bookId.toUpperCase()}:${chapter}:${verseStart}`;
}

export function loadStudyEntries(
  storage: StorageLike | null = getDefaultStorage(),
): Record<string, VerseStudyEntry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(STUDY_ENTRIES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, VerseStudyEntry>) : {};
  } catch {
    return {};
  }
}

export function saveStudyEntries(
  entries: Record<string, VerseStudyEntry>,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(STUDY_ENTRIES_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

export function upsertStudyEntry(
  entries: Record<string, VerseStudyEntry>,
  patch: Omit<VerseStudyEntry, 'key' | 'updatedAt'>,
  storage: StorageLike | null = getDefaultStorage(),
): Record<string, VerseStudyEntry> {
  const key = makeVerseKey(patch.bookId, patch.chapter, patch.verseStart);
  const next = { ...entries };
  const cleanedNote = patch.note?.trim() || '';
  const hasAnything = Boolean(patch.highlight || patch.bookmarked || cleanedNote);

  if (!hasAnything) {
    delete next[key];
  } else {
    next[key] = {
      ...patch,
      key,
      note: cleanedNote || undefined,
      updatedAt: new Date().toISOString(),
    };
  }
  saveStudyEntries(next, storage);
  return next;
}

export function deleteStudyEntry(
  entries: Record<string, VerseStudyEntry>,
  key: string,
  storage: StorageLike | null = getDefaultStorage(),
): Record<string, VerseStudyEntry> {
  const next = { ...entries };
  delete next[key];
  saveStudyEntries(next, storage);
  return next;
}

export function loadLastPosition(
  storage: StorageLike | null = getDefaultStorage(),
): LastReadPosition | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LAST_POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.bookId === 'string' && Number.isFinite(parsed.chapter) && parsed.chapter >= 1) {
      return parsed as LastReadPosition;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastPosition(
  pos: Omit<LastReadPosition, 'updatedAt'>,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      LAST_POSITION_STORAGE_KEY,
      JSON.stringify({ ...pos, updatedAt: new Date().toISOString() }),
    );
  } catch {
    // ignore quota errors
  }
}

const HIGHLIGHT_LABELS: Record<HighlightColor, string> = {
  gold: '琥珀金 / Gold',
  sage: '橄榄绿 / Sage',
  clay: '赤陶暖 / Clay',
  slate: '黛青蓝 / Slate',
};

export function exportStudyNotebookMarkdown(
  entriesMap: Record<string, VerseStudyEntry>,
  generatedDate = new Date().toISOString().slice(0, 10),
): string {
  const list = Object.values(entriesMap).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const lines: string[] = [
    '# 现代读经室 · 个人灵修笔记本 (Modern Bible Studio Study Notebook)',
    '',
    `> 导出日期 / Exported: ${generatedDate} · 共 ${list.length} 条记录`,
    '',
  ];

  if (list.length === 0) {
    lines.push('_尚无高亮、书签或笔记记录。No highlights, bookmarks, or notes saved yet._');
    return lines.join('\n');
  }

  for (const item of list) {
    const tags: string[] = [];
    if (item.bookmarked) tags.push('★ 书签');
    if (item.highlight) tags.push(`🖍 ${HIGHLIGHT_LABELS[item.highlight]}`);
    const tagStr = tags.length > 0 ? ` — ${tags.join(' · ')}` : '';
    lines.push(`## ${item.bookNameZh} ${item.chapter}:${item.verseLabel} · ${item.bookNameEn}${tagStr}`);
    lines.push('');
    if (item.zhText) lines.push(`> ${item.zhText}`);
    if (item.bsbText) lines.push(`> ${item.bsbText}`);
    if (item.note) {
      lines.push('');
      lines.push(`**笔记 / Note:** ${item.note}`);
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('*Scripture: Biblica® Open Chinese Contemporary Bible (CC BY-SA 4.0) & Berean Standard Bible (Public Domain).*');
  return lines.join('\n');
}

export interface RecentChapterEntry {
  bookId: string;
  chapter: number;
  bookNameZh: string;
  bookNameEn: string;
  updatedAt: string;
}

export const RECENT_CHAPTERS_STORAGE_KEY = 'mbs-recent-v1';
export const VISITED_CHAPTERS_STORAGE_KEY = 'mbs-visited-v1';
export const MAX_RECENT_CHAPTERS = 6;
export const MAX_VISITED_CHAPTERS = 2000;

export function makeChapterKey(bookId: string, chapter: number): string {
  return `${bookId.toUpperCase()}:${chapter}`;
}

export function loadRecentChapters(
  storage: StorageLike | null = getDefaultStorage(),
): RecentChapterEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_CHAPTERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentChapterEntry =>
          Boolean(item) &&
          typeof item.bookId === 'string' &&
          Number.isFinite(item.chapter) &&
          item.chapter >= 1 &&
          typeof item.bookNameZh === 'string',
      )
      .slice(0, MAX_RECENT_CHAPTERS);
  } catch {
    return [];
  }
}

export function recordRecentChapter(
  entry: Omit<RecentChapterEntry, 'updatedAt'>,
  storage: StorageLike | null = getDefaultStorage(),
): RecentChapterEntry[] {
  const existing = loadRecentChapters(storage);
  const key = makeChapterKey(entry.bookId, entry.chapter);
  const next: RecentChapterEntry[] = [
    {
      bookId: entry.bookId.toUpperCase(),
      chapter: entry.chapter,
      bookNameZh: entry.bookNameZh,
      bookNameEn: entry.bookNameEn,
      updatedAt: new Date().toISOString(),
    },
    ...existing.filter((item) => makeChapterKey(item.bookId, item.chapter) !== key),
  ].slice(0, MAX_RECENT_CHAPTERS);
  if (storage) {
    try {
      storage.setItem(RECENT_CHAPTERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

export function loadVisitedChapters(
  storage: StorageLike | null = getDefaultStorage(),
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(VISITED_CHAPTERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.includes(':')).slice(-MAX_VISITED_CHAPTERS);
  } catch {
    return [];
  }
}

export function markChapterVisited(
  bookId: string,
  chapter: number,
  storage: StorageLike | null = getDefaultStorage(),
): string[] {
  const key = makeChapterKey(bookId, chapter);
  const existing = loadVisitedChapters(storage);
  const without = existing.filter((k) => k !== key);
  without.push(key);
  const next = without.length > MAX_VISITED_CHAPTERS ? without.slice(without.length - MAX_VISITED_CHAPTERS) : without;
  if (storage) {
    try {
      storage.setItem(VISITED_CHAPTERS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

