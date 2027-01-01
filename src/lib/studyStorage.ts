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
    '# 悦读圣经 · 个人灵修笔记本 (Joyful Reader Study Notebook)',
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

export function saveVisitedChapters(
  visited: string[],
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    const deduped = Array.from(new Set(visited.filter((x) => typeof x === 'string' && x.includes(':'))));
    const bounded =
      deduped.length > MAX_VISITED_CHAPTERS ? deduped.slice(deduped.length - MAX_VISITED_CHAPTERS) : deduped;
    storage.setItem(VISITED_CHAPTERS_STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // ignore quota errors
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

export interface BookProgressInput {
  id: string;
  name_zh_hans: string;
  name_zh_hant: string;
  name_en: string;
  testament: 'OT' | 'NT';
  chapter_count: number;
}

export interface BookProgressItem {
  bookId: string;
  nameZhHans: string;
  nameZhHant: string;
  nameEn: string;
  testament: 'OT' | 'NT';
  readCount: number;
  totalCount: number;
  percent: number;
  isComplete: boolean;
  nextUnreadChapter: number;
}

export interface BibleProgressSummary {
  totalRead: number;
  totalChapters: number;
  percent: number;
  percentLabel: string;
  otRead: number;
  otTotal: number;
  ntRead: number;
  ntTotal: number;
  completedBooks: number;
  totalBooks: number;
  byBook: BookProgressItem[];
}

export function computeBibleProgress(
  books: BookProgressInput[],
  visited: Set<string> | string[],
): BibleProgressSummary {
  const visitedSet =
    visited instanceof Set
      ? visited
      : new Set(visited.map((k) => k.toUpperCase()));

  let totalRead = 0;
  let totalChapters = 0;
  let otRead = 0;
  let otTotal = 0;
  let ntRead = 0;
  let ntTotal = 0;
  let completedBooks = 0;

  const byBook: BookProgressItem[] = books.map((book) => {
    const bookId = book.id.toUpperCase();
    const totalCount = Math.max(1, book.chapter_count);
    let readCount = 0;
    let nextUnreadChapter = 1;
    let foundUnread = false;

    for (let ch = 1; ch <= totalCount; ch++) {
      if (visitedSet.has(`${bookId}:${ch}`)) {
        readCount++;
      } else if (!foundUnread) {
        nextUnreadChapter = ch;
        foundUnread = true;
      }
    }

    const isComplete = readCount >= totalCount;
    if (isComplete) {
      completedBooks++;
      nextUnreadChapter = 1;
    }

    totalRead += readCount;
    totalChapters += totalCount;
    if (book.testament === 'OT') {
      otRead += readCount;
      otTotal += totalCount;
    } else {
      ntRead += readCount;
      ntTotal += totalCount;
    }

    return {
      bookId,
      nameZhHans: book.name_zh_hans,
      nameZhHant: book.name_zh_hant,
      nameEn: book.name_en,
      testament: book.testament,
      readCount,
      totalCount,
      percent: Math.round((readCount / totalCount) * 100),
      isComplete,
      nextUnreadChapter,
    };
  });

  const rawPct = totalChapters > 0 ? (totalRead / totalChapters) * 100 : 0;
  const percent = Math.round(rawPct);
  const percentLabel =
    totalRead === 0
      ? '0%'
      : rawPct < 10
        ? `${rawPct.toFixed(1)}%`
        : `${Math.round(rawPct)}%`;

  return {
    totalRead,
    totalChapters,
    percent,
    percentLabel,
    otRead,
    otTotal,
    ntRead,
    ntTotal,
    completedBooks,
    totalBooks: books.length,
    byBook,
  };
}

export interface StudyBackupPayload {
  version: 1;
  app: 'joyful-reader';
  exportedAt: string;
  studyEntries: Record<string, VerseStudyEntry>;
  planProgress: Record<string, string[]>;
  visitedChapters?: string[];
}

const VALID_HIGHLIGHTS = new Set<HighlightColor>(['gold', 'sage', 'clay', 'slate']);

export function exportBackupJson({
  studyEntries,
  planProgress,
  visitedChapters,
  exportedAt = new Date().toISOString(),
}: {
  studyEntries: Record<string, VerseStudyEntry>;
  planProgress: Record<string, string[]>;
  visitedChapters?: string[];
  exportedAt?: string;
}): string {
  const payload: StudyBackupPayload = {
    version: 1,
    app: 'joyful-reader',
    exportedAt,
    studyEntries,
    planProgress,
    ...(visitedChapters && visitedChapters.length > 0 ? { visitedChapters } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates an imported JSON backup and merges it cleanly into existing entries, plan progress,
 * and visited-chapter history (newest `updatedAt` wins per verse; plan & visited IDs are unioned).
 */
export function parseAndMergeBackupJson(
  rawJson: string,
  currentEntries: Record<string, VerseStudyEntry>,
  currentPlanProgress: Record<string, string[]>,
  currentVisitedChapters: string[] = [],
): {
  studyEntries: Record<string, VerseStudyEntry>;
  planProgress: Record<string, string[]>;
  visitedChapters: string[];
  mergedNoteCount: number;
  mergedPlanDays: number;
  mergedVisitedCount: number;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON backup');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup root must be a JSON object');
  }
  const obj = parsed as Record<string, unknown>;
  const rawEntries = obj.studyEntries;
  const rawPlans = obj.planProgress;
  const rawVisited = obj.visitedChapters;
  if (
    (rawEntries !== undefined && (typeof rawEntries !== 'object' || rawEntries === null || Array.isArray(rawEntries))) ||
    (rawPlans !== undefined && (typeof rawPlans !== 'object' || rawPlans === null || Array.isArray(rawPlans))) ||
    (rawVisited !== undefined && !Array.isArray(rawVisited)) ||
    (rawEntries === undefined && rawPlans === undefined && rawVisited === undefined)
  ) {
    throw new Error('Backup is missing studyEntries and planProgress');
  }

  const nextEntries: Record<string, VerseStudyEntry> = { ...currentEntries };
  let mergedNoteCount = 0;

  if (rawEntries && typeof rawEntries === 'object') {
    for (const [k, rawVal] of Object.entries(rawEntries as Record<string, unknown>)) {
      if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) continue;
      const v = rawVal as Record<string, unknown>;
      if (
        typeof v.bookId !== 'string' ||
        !Number.isFinite(Number(v.chapter)) ||
        !Number.isFinite(Number(v.verseStart))
      ) {
        continue;
      }
      const key = makeVerseKey(v.bookId, Number(v.chapter), Number(v.verseStart));
      const highlight = VALID_HIGHLIGHTS.has(v.highlight as HighlightColor)
        ? (v.highlight as HighlightColor)
        : undefined;
      const bookmarked = Boolean(v.bookmarked);
      const note = typeof v.note === 'string' && v.note.trim() ? v.note.trim().slice(0, 8000) : undefined;
      if (!highlight && !bookmarked && !note) continue;

      const updatedAt = typeof v.updatedAt === 'string' ? v.updatedAt : new Date().toISOString();
      const existing = nextEntries[key] || nextEntries[k];
      if (!existing || updatedAt >= existing.updatedAt) {
        nextEntries[key] = {
          key,
          bookId: v.bookId.toUpperCase(),
          bookNameZh: typeof v.bookNameZh === 'string' ? v.bookNameZh : v.bookId.toUpperCase(),
          bookNameEn: typeof v.bookNameEn === 'string' ? v.bookNameEn : v.bookId.toUpperCase(),
          chapter: Number(v.chapter),
          verseStart: Number(v.verseStart),
          verseLabel: typeof v.verseLabel === 'string' ? v.verseLabel : String(v.verseStart),
          zhText: typeof v.zhText === 'string' ? v.zhText : '',
          bsbText: typeof v.bsbText === 'string' ? v.bsbText : '',
          highlight,
          bookmarked,
          note,
          updatedAt,
        };
      }
      mergedNoteCount++;
    }
  }

  const nextPlans: Record<string, string[]> = {};
  for (const [planId, days] of Object.entries(currentPlanProgress)) {
    nextPlans[planId] = Array.isArray(days) ? [...days] : [];
  }
  let mergedPlanDays = 0;
  if (rawPlans && typeof rawPlans === 'object') {
    for (const [planId, rawDays] of Object.entries(rawPlans as Record<string, unknown>)) {
      if (!Array.isArray(rawDays)) continue;
      const set = new Set<string>(nextPlans[planId] || []);
      for (const d of rawDays) {
        if (typeof d === 'string' && d.trim()) {
          set.add(d.trim());
          mergedPlanDays++;
        }
      }
      nextPlans[planId] = Array.from(set);
    }
  }

  const visitedSet = new Set<string>(currentVisitedChapters.map((k) => k.toUpperCase()));
  let mergedVisitedCount = 0;
  if (Array.isArray(rawVisited)) {
    for (const item of rawVisited) {
      if (typeof item === 'string' && /^[A-Z0-9]{2,4}:\d{1,3}$/i.test(item.trim())) {
        visitedSet.add(item.trim().toUpperCase());
        mergedVisitedCount++;
      }
    }
  }
  const visitedChapters = Array.from(visitedSet).slice(-MAX_VISITED_CHAPTERS);

  return {
    studyEntries: nextEntries,
    planProgress: nextPlans,
    visitedChapters,
    mergedNoteCount,
    mergedPlanDays,
    mergedVisitedCount,
  };
}


