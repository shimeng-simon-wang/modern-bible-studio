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
    this.digestCount = 0;
    this.meta = {
      source: 'CrossWire / Free Use Bible API (calvincommentaries)',
      edition: "John Calvin's Collected Commentaries (1844-1856, Public Domain)",
    };
    this._chapterCache = createLruCache(40);

    if (fs.existsSync(dbPath)) {
      this.db = new DatabaseSync(dbPath, { readOnly: true });
      const rows = this.db.prepare('SELECT book_id, chapter, entry_count FROM calvin_chapters').all();
      for (const r of rows) {
        const key = `${r.book_id}:${r.chapter}`;
        this.coverage.set(key, Number(r.entry_count));
        this.coveredBooks.add(r.book_id);
      }
      try {
        const metaRows = this.db.prepare('SELECT key, value FROM calvin_meta').all();
        for (const m of metaRows) {
          this.meta[m.key] = m.value;
        }
        const dRow = this.db.prepare('SELECT COUNT(*) AS n FROM calvin_digests').get();
        this.digestCount = Number(dRow?.n || 0);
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
    return {
      offlineReady: Boolean(this.db),
      books: this.db ? this.coveredBooks.size : CALVIN_COVERED_BOOKS.size,
      chapters: this.coverage.size,
      digests: this.digestCount,
      edition: this.meta.edition,
    };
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

      const payload = {
        bookId: id,
        chapter: ch,
        author: 'John Calvin',
        authorZh: '约翰·加尔文',
        edition: this.meta.edition,
        source: 'offline-db',
        entryCount: entries.length,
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
      chapterDigest: null,
      entries,
    };
    this._chapterCache.set(cacheKey, payload);
    return payload;
  }
}
