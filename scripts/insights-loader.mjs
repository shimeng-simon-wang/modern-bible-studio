/**
 * Per-book curated insights loader & persistence helpers.
 * Stores each book in data/insights/<BOOK_ID>.json for clean Git diffs and fast CI loading,
 * while remaining backward-compatible with legacy data/pilot_insights.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export const INSIGHTS_DIR = path.join(ROOT, 'data', 'insights');
export const LEGACY_PILOT_PATH = path.join(ROOT, 'data', 'pilot_insights.json');

export function bookInsightPath(bookId, insightsDir = INSIGHTS_DIR) {
  return path.join(insightsDir, `${String(bookId).toUpperCase()}.json`);
}

export function loadBookInsights(bookId, insightsDir = INSIGHTS_DIR) {
  const filePath = bookInsightPath(bookId, insightsDir);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function saveBookInsights(bookId, payload, insightsDir = INSIGHTS_DIR) {
  const id = String(bookId).toUpperCase();
  fs.mkdirSync(insightsDir, { recursive: true });
  const sortedChapters = {};
  const chNums = Object.keys(payload.chapters || {}).sort((a, b) => Number(a) - Number(b));
  for (const ch of chNums) {
    sortedChapters[ch] = payload.chapters[ch];
  }
  const normalized = {
    version: 2,
    book_id: id,
    model: payload.model || 'gemini-helium',
    intro: payload.intro || null,
    chapters: sortedChapters,
  };
  const target = bookInsightPath(id, insightsDir);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, target);
  return target;
}

/**
 * Migrates any books/chapters from legacy data/pilot_insights.json into data/insights/<BOOK_ID>.json
 * without overwriting already-present entries.
 */
export function migrateLegacyPilotInsights({
  insightsDir = INSIGHTS_DIR,
  legacyPath = LEGACY_PILOT_PATH,
} = {}) {
  if (!fs.existsSync(legacyPath)) return { migratedBooks: 0, migratedChapters: 0 };
  const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
  const bookIds = new Set([
    ...Object.keys(legacy.books || {}),
    ...Object.keys(legacy.chapters || {}).map((k) => k.split(':')[0]),
  ]);

  let migratedBooks = 0;
  let migratedChapters = 0;

  for (const bookId of bookIds) {
    const existing = loadBookInsights(bookId, insightsDir) || {
      version: 2,
      book_id: bookId,
      model: legacy.model || 'gemini-helium',
      intro: null,
      chapters: {},
    };

    let changed = false;
    if (!existing.intro && legacy.books?.[bookId]) {
      existing.intro = legacy.books[bookId];
      migratedBooks++;
      changed = true;
    }

    for (const [key, chVal] of Object.entries(legacy.chapters || {})) {
      const [bId, chNum] = key.split(':');
      if (bId === bookId && chNum && !existing.chapters[chNum]) {
        existing.chapters[chNum] = chVal;
        migratedChapters++;
        changed = true;
      }
    }

    if (changed || !fs.existsSync(bookInsightPath(bookId, insightsDir))) {
      saveBookInsights(bookId, existing, insightsDir);
    }
  }

  return { migratedBooks, migratedChapters };
}

/**
 * Loads curated insights across all books from data/insights/<BOOK_ID>.json,
 * falling back to legacy data/pilot_insights.json for any book not yet split.
 */
export function loadAllInsights({
  insightsDir = INSIGHTS_DIR,
  legacyPath = LEGACY_PILOT_PATH,
} = {}) {
  const books = {};
  const chapters = {};
  const bookFiles = [];

  if (fs.existsSync(legacyPath)) {
    const legacy = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
    Object.assign(books, legacy.books || {});
    Object.assign(chapters, legacy.chapters || {});
  }

  if (fs.existsSync(insightsDir)) {
    const files = fs
      .readdirSync(insightsDir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
      .sort();

    for (const file of files) {
      const fullPath = path.join(insightsDir, file);
      const doc = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const bookId = String(doc.book_id || path.basename(file, '.json')).toUpperCase();
      bookFiles.push(bookId);
      if (doc.intro) {
        books[bookId] = doc.intro;
      }
      for (const [chKey, chVal] of Object.entries(doc.chapters || {})) {
        const normalizedKey = chKey.includes(':') ? chKey : `${bookId}:${chKey}`;
        chapters[normalizedKey] = chVal;
      }
    }
  }

  return { books, chapters, bookFiles };
}
