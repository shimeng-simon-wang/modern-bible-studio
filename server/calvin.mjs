/**
 * Read-only store for John Calvin's Collected Commentaries (`data/calvin.db`).
 *
 * - Keeps an O(1) in-memory coverage map (801 chapters across 48 books) so chapter payloads
 *   can report `hasCalvinCommentary` with zero decompression overhead.
 * - Decompresses per-chapter gzip BLOBs on demand and caches recently read chapters in a
 *   bounded LRU cache (40 chapters).
 * - Gracefully falls back to `https://bible.helloao.org/api/c/calvincommentaries/:book/:ch.json`
 *   if `data/calvin.db` is ever absent in a lightweight environment.
 * - Merges any Phase 3 pre-authored bilingual digests stored in `calvin_digests`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { buildCalvinChapterEntries } from './calvin-format.mjs';
import { createLruCache } from './rate-limit.mjs';
import { buildFtsQuery } from '../scripts/cjk-tokenizer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CALVIN_DB_PATH = path.resolve(__dirname, '..', 'data', 'calvin.db');

// Canonical 48-book coverage set (used only if data/calvin.db is absent and runtime fallback runs)
export const CALVIN_COVERED_BOOKS = new Set([
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'PSA',
  'ISA', 'JER', 'LAM', 'EZK', 'DAN',
  'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL',
  'MAT', 'MRK', 'LUK', 'JHN', 'ACT',
  'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM',
  'HEB', 'JAS', '1PE', '2PE', '1JN', 'JUD',
]);

export class CalvinCommentaryStore {
  constructor(dbPath = DEFAULT_CALVIN_DB_PATH) {
    this.dbPath = dbPath;
    this.db = null;
    this.coverage = new Map(); // "BOOK:CH" -> entry_count
    this.coveredBooks = new Set();
    this.bookLenses = new Map(); // "BOOK" -> CalvinDigest (chapter=0, verse=0)
    this.chapterPreviews = new Map(); // "BOOK:CH" -> CalvinDigest (verse=0)
    this.bookCoverage = new Map(); // "BOOK" -> 'verse' | 'chapter' | 'english'
    this.digestCount = 0;
    this.bookLensCount = 0;
    this.chapterDigestCount = 0;
    this.verseDigestCount = 0;
    this.ftsReady = false;
    this.meta = {
      source: 'CrossWire / Free Use Bible API (calvincommentaries)',
      edition: "John Calvin's Collected Commentaries (1844-1856, Public Domain)",
    };
    this._chapterCache = createLruCache(40);

    if (fs.existsSync(dbPath)) {
      this.db = new DatabaseSync(dbPath, { readOnly: true });
      const bookEntryStats = new Map(); // book_id -> { chapters, multiChapters, multiEntries }
      const rows = this.db.prepare('SELECT book_id, chapter, entry_count FROM calvin_chapters').all();
      for (const r of rows) {
        const key = `${r.book_id}:${r.chapter}`;
        const count = Number(r.entry_count);
        this.coverage.set(key, count);
        this.coveredBooks.add(r.book_id);
        let st = bookEntryStats.get(r.book_id);
        if (!st) {
          st = { chapters: 0, multiChapters: 0, multiEntries: 0 };
          bookEntryStats.set(r.book_id, st);
        }
        st.chapters += 1;
        if (count > 1) {
          st.multiChapters += 1;
          st.multiEntries += count;
        }
      }
      try {
        const metaRows = this.db.prepare('SELECT key, value FROM calvin_meta').all();
        for (const m of metaRows) {
          this.meta[m.key] = m.value;
        }
        const dRow = this.db.prepare('SELECT COUNT(*) AS n FROM calvin_digests').get();
        this.digestCount = Number(dRow?.n || 0);

        const lensRows = this.db
          .prepare('SELECT book_id, summary_zh, key_quote_zh, modern_en FROM calvin_digests WHERE chapter = 0 AND verse = 0')
          .all();
        for (const r of lensRows) {
          this.bookLenses.set(r.book_id, {
            summary_zh: r.summary_zh,
            key_quote_zh: r.key_quote_zh || undefined,
            modern_en: r.modern_en || undefined,
          });
        }
        this.bookLensCount = this.bookLenses.size;

        const chDigestRows = this.db
          .prepare('SELECT book_id, chapter, summary_zh, key_quote_zh, modern_en FROM calvin_digests WHERE chapter > 0 AND verse = 0')
          .all();
        const chDigestsByBook = new Map();
        for (const r of chDigestRows) {
          this.chapterPreviews.set(`${r.book_id}:${r.chapter}`, {
            summary_zh: r.summary_zh,
            key_quote_zh: r.key_quote_zh || undefined,
            modern_en: r.modern_en || undefined,
          });
          chDigestsByBook.set(r.book_id, (chDigestsByBook.get(r.book_id) || 0) + 1);
        }
        this.chapterDigestCount = chDigestRows.length;

        const vDigestRows = this.db
          .prepare('SELECT book_id, COUNT(*) AS n FROM calvin_digests WHERE chapter > 0 AND verse > 0 GROUP BY book_id')
          .all();
        const vDigestsByBook = new Map();
        let vTotal = 0;
        for (const r of vDigestRows) {
          const n = Number(r.n || 0);
          vDigestsByBook.set(r.book_id, n);
          vTotal += n;
        }
        this.verseDigestCount = vTotal;

        for (const [bId, st] of bookEntryStats.entries()) {
          const vCount = vDigestsByBook.get(bId) || 0;
          const chCount = chDigestsByBook.get(bId) || 0;
          if ((st.multiChapters === 0 && chCount >= st.chapters) || (st.multiEntries > 0 && vCount >= st.multiEntries)) {
            this.bookCoverage.set(bId, 'verse');
          } else if (chCount > 0) {
            this.bookCoverage.set(bId, 'chapter');
          } else {
            this.bookCoverage.set(bId, 'english');
          }
        }

        const ftsCheck = this.db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'calvin_digests_fts'")
          .get();
        this.ftsReady = Boolean(ftsCheck);
      } catch {
        // optional metadata tables
      }
    }
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  getStats() {
    const zhBooks = String(this.meta.zh_translated_books || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      offlineReady: Boolean(this.db),
      books: this.db ? this.coveredBooks.size : CALVIN_COVERED_BOOKS.size,
      chapters: this.coverage.size,
      digests: this.digestCount,
      bookLenses: this.bookLensCount,
      chapterDigests: this.chapterDigestCount,
      verseDigests: this.verseDigestCount,
      zhTranslatedBooks: zhBooks,
      zhTranslatedChapters: Number(this.meta.zh_translated_chapters || 0),
      zhTranslatedEntries: Number(this.meta.zh_translated_entries || 0),
      ftsReady: this.ftsReady,
      edition: this.meta.edition,
    };
  }

  getBookLens(bookId) {
    const id = String(bookId || '').toUpperCase();
    return this.bookLenses.get(id) || null;
  }

  getChapterPreview(bookId, chapter) {
    const id = String(bookId || '').toUpperCase();
    const ch = Number(chapter);
    if (!id || !Number.isFinite(ch) || ch < 1) return null;
    return this.chapterPreviews.get(`${id}:${ch}`) || null;
  }

  getBookCoverage(bookId) {
    const id = String(bookId || '').toUpperCase();
    if (this.bookCoverage.has(id)) return this.bookCoverage.get(id);
    if (!this.db && CALVIN_COVERED_BOOKS.has(id)) return 'english';
    return null;
  }

  getDigest(bookId, chapter, verse = 0) {
    if (!this.db) return null;
    const id = String(bookId || '').toUpperCase();
    const ch = Number(chapter);
    const v = Number(verse || 0);
    if (!id || !Number.isFinite(ch) || ch < 0) return null;
    try {
      const row = this.db
        .prepare('SELECT summary_zh, key_quote_zh, modern_en FROM calvin_digests WHERE book_id = ? AND chapter = ? AND verse = ?')
        .get(id, ch, v);
      if (!row) return null;
      return {
        summary_zh: row.summary_zh,
        key_quote_zh: row.key_quote_zh || undefined,
        modern_en: row.modern_en || undefined,
      };
    } catch {
      return null;
    }
  }

  searchDigests(rawQuery, bookMap, limit = 20) {
    if (!this.db || !this.ftsReady) return [];
    const trimmed = String(rawQuery || '').trim();
    if (!trimmed) return [];
    const ftsExpr = buildFtsQuery(trimmed);
    if (!ftsExpr) return [];

    let rows = [];
    try {
      rows = this.db
        .prepare(`
          SELECT d.book_id, d.chapter, d.verse,
                 d.summary_zh, d.key_quote_zh, d.modern_en,
                 bm25(calvin_digests_fts, 1.4, 2.0, 1.0) AS rank
          FROM calvin_digests_fts
          JOIN calvin_digests d ON d.rowid = calvin_digests_fts.rowid
          WHERE calvin_digests_fts MATCH ?
          ORDER BY rank
          LIMIT ?
        `)
        .all(ftsExpr, Math.min(40, Math.max(1, Number(limit) || 20)));
    } catch {
      return [];
    }

    return rows.map((r) => {
      const b = bookMap?.get(r.book_id);
      const ch = Number(r.chapter);
      const v = Number(r.verse);
      return {
        bookId: r.book_id,
        bookNameZhHans: b?.name_zh_hans || r.book_id,
        bookNameZhHant: b?.name_zh_hant || b?.name_zh_hans || r.book_id,
        bookNameEn: b?.name_en || r.book_id,
        chapter: ch,
        verse: v,
        level: ch === 0 ? 'book' : v === 0 ? 'chapter' : 'verse',
        summary_zh: r.summary_zh,
        key_quote_zh: r.key_quote_zh || undefined,
        modern_en: r.modern_en || undefined,
      };
    });
  }

  hasChapter(bookId, chapter) {
    const id = String(bookId || '').toUpperCase();
    const ch = Number(chapter);
    if (!id || !Number.isFinite(ch) || ch < 1) return false;
    if (this.db) {
      return this.coverage.has(`${id}:${ch}`);
    }
    if (!CALVIN_COVERED_BOOKS.has(id)) return false;
    if (id === 'EZK' && ch > 20) return false;
    return true;
  }

  async getChapter(bookId, chapter, chapterMaxVerse = null) {
    const id = String(bookId || '').toUpperCase();
    const ch = Number(chapter);
    if (!id || !Number.isFinite(ch) || ch < 1) return null;

    const cacheKey = `${id}:${ch}`;
    const memHit = this._chapterCache.get(cacheKey);
    if (memHit) return memHit;

    // 1. Primary path: local offline gzip-compressed SQLite (`data/calvin.db`)
    if (this.db) {
      const row = this.db
        .prepare('SELECT entry_count, min_verse, max_verse, payload_gz FROM calvin_chapters WHERE book_id = ? AND chapter = ?')
        .get(id, ch);
      if (!row) return null;

      const parsed = JSON.parse(zlib.gunzipSync(Buffer.from(row.payload_gz)).toString('utf8'));
      const digestsByVerse = new Map();
      let chapterDigest = null;
      try {
        const dRows = this.db
          .prepare('SELECT verse, summary_zh, key_quote_zh, modern_en FROM calvin_digests WHERE book_id = ? AND chapter = ?')
          .all(id, ch);
        for (const d of dRows) {
          const obj = {
            summary_zh: d.summary_zh,
            key_quote_zh: d.key_quote_zh || undefined,
            modern_en: d.modern_en || undefined,
          };
          if (Number(d.verse) === 0) chapterDigest = obj;
          else digestsByVerse.set(Number(d.verse), obj);
        }
      } catch {
        // calvin_digests optional
      }

      const entries = (parsed.entries || []).map((e) => ({
        ...e,
        digest: digestsByVerse.get(e.verseStart) || null,
      }));

      const hasZhTranslation = Boolean(
        parsed.hasZhTranslation ||
          entries.some((e) => Array.isArray(e.paragraphsZh) && e.paragraphsZh.length === e.paragraphs.length),
      );

      const payload = {
        bookId: id,
        chapter: ch,
        author: 'John Calvin',
        authorZh: '约翰·加尔文',
        edition: this.meta.edition,
        source: 'offline-db',
        entryCount: entries.length,
        hasZhTranslation,
        bookLens: this.getBookLens(id),
        chapterDigest,
        entries,
      };
      this._chapterCache.set(cacheKey, payload);
      return payload;
    }

    // 2. Resilient runtime fallback: fetch from Free Use Bible API if calvin.db isn't built locally
    if (!this.hasChapter(id, ch)) return null;
    const url = `https://bible.helloao.org/api/c/calvincommentaries/${id}/${ch}.json`;
    const res = await fetch(url);
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Calvin commentary fetch failed: HTTP ${res.status}`);
    }
    const raw = await res.json();
    const entries = buildCalvinChapterEntries(raw?.chapter?.content || [], chapterMaxVerse).map((e) => ({
      ...e,
      digest: null,
    }));
    if (entries.length === 0) return null;

    const payload = {
      bookId: id,
      chapter: ch,
      author: 'John Calvin',
      authorZh: '约翰·加尔文',
      edition: this.meta.edition,
      source: 'helloao-live',
      entryCount: entries.length,
      bookLens: this.getBookLens(id),
      chapterDigest: null,
      entries,
    };
    this._chapterCache.set(cacheKey, payload);
    return payload;
  }
}
