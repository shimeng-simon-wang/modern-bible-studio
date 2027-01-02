/**
 * Read-only store for John Calvin's *Institutes of the Christian Religion* (`data/institutes.db`).
 *
 * - Serves all 4 Books, 80 Chapters, and 1,277 numbered sections (1559 Edition, trans. Henry Beveridge 1845).
 * - Provides <1 ms indexed reverse Bible-verse lookup (`getRefsForBibleChapter`) from 3,126 canonical
 *   `<scripRef>` citations so Bible reading organically links into Calvin's systematic theology.
 * - Merges session-authored bilingual digests and 1-to-1 paragraph-aligned Chinese translations.
 * - Supports bilingual CJK + English offline FTS5 search.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { createLruCache } from './rate-limit.mjs';
import { buildFtsQuery } from '../scripts/cjk-tokenizer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_INSTITUTES_DB_PATH = path.resolve(__dirname, '..', 'data', 'institutes.db');

export class InstitutesStore {
  constructor(dbPath = DEFAULT_INSTITUTES_DB_PATH) {
    this.dbPath = dbPath;
    this.db = null;
    this.meta = {
      edition: "John Calvin's Institutes of the Christian Religion (1559 Edition, trans. Henry Beveridge 1845, Public Domain)",
    };
    this._booksCatalog = null;
    this._chapterMetaMap = new Map(); // "b:ch" -> { book, roman, chapter, titleEn, titleZh, summaryZh, keyQuoteZh, hasZhTranslation }
    this._chapterOrder = []; // flat ordered [{ book, chapter, titleEn, titleZh }]
    this._chapterCache = createLruCache(32);

    if (fs.existsSync(dbPath)) {
      this.db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        for (const r of this.db.prepare('SELECT key, value FROM institutes_meta').all()) {
          this.meta[r.key] = r.value;
        }
        this._loadCatalog();
      } catch (err) {
        console.warn(`[institutes] Failed to read metadata from ${dbPath}: ${err.message}`);
      }
    }
  }

  _loadCatalog() {
    if (!this.db) return;
    const bookRows = this.db.prepare('SELECT * FROM institutes_books ORDER BY book').all();
    const chRows = this.db
      .prepare(`
        SELECT c.book, c.chapter, c.title_en, c.title_zh, c.section_count, c.paragraph_count,
               c.word_count, c.has_zh_translation,
               d.summary_zh, d.key_quote_zh, d.modern_en
        FROM institutes_chapters c
        LEFT JOIN institutes_digests d
          ON d.book = c.book AND d.chapter = c.chapter AND d.section = 0
        ORDER BY c.book, c.chapter
      `)
      .all();

    const byBook = new Map();
    for (const b of bookRows) {
      byBook.set(b.book, {
        book: b.book,
        roman: b.roman,
        titleEn: b.title_en,
        titleZh: b.title_zh,
        subtitleEn: b.subtitle_en,
        subtitleZh: b.subtitle_zh,
        chapterCount: b.chapter_count,
        sectionCount: b.section_count,
        wordCount: b.word_count,
        summaryZh: b.summary_zh || null,
        keyQuoteZh: b.key_quote_zh || null,
        modernEn: b.modern_en || null,
        zhTranslatedChapters: 0,
        chapters: [],
      });
    }

    this._chapterOrder = [];
    this._chapterMetaMap.clear();
    for (const r of chRows) {
      const b = byBook.get(r.book);
      if (!b) continue;
      const hasZh = Boolean(r.has_zh_translation);
      if (hasZh) b.zhTranslatedChapters += 1;
      const item = {
        book: r.book,
        roman: b.roman,
        chapter: r.chapter,
        titleEn: r.title_en,
        titleZh: r.title_zh || null,
        sectionCount: r.section_count,
        paragraphCount: r.paragraph_count,
        wordCount: r.word_count,
        hasZhTranslation: hasZh,
        summaryZh: r.summary_zh || null,
        keyQuoteZh: r.key_quote_zh || null,
        modernEn: r.modern_en || null,
      };
      b.chapters.push(item);
      this._chapterMetaMap.set(`${r.book}:${r.chapter}`, item);
      this._chapterOrder.push(item);
    }

    this._booksCatalog = [...byBook.values()];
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
      books: Number(this.meta.books || 0),
      chapters: Number(this.meta.chapters || 0),
      sections: Number(this.meta.sections || 0),
      paragraphs: Number(this.meta.paragraphs || 0),
      words: Number(this.meta.words || 0),
      scriptureRefs: Number(this.meta.scripture_refs || 0),
      digests: Number(this.meta.digests || 0),
      bookDigests: Number(this.meta.book_digests || 0),
      chapterDigests: Number(this.meta.chapter_digests || 0),
      sectionDigests: Number(this.meta.section_digests || 0),
      zhTranslatedChapters: Number(this.meta.zh_translated_chapters || 0),
      ftsReady: this.meta.fts_ready === '1',
      edition: this.meta.edition,
    };
  }

  listBooks() {
    return {
      stats: this.getStats(),
      books: this._booksCatalog || [],
    };
  }

  getChapterMeta(book, chapter) {
    const b = Number(book);
    const ch = Number(chapter);
    if (!Number.isFinite(b) || !Number.isFinite(ch)) return null;
    return this._chapterMetaMap.get(`${b}:${ch}`) || null;
  }

  getChapter(book, chapter) {
    if (!this.db) return null;
    const b = Number(book);
    const ch = Number(chapter);
    if (!Number.isFinite(b) || b < 1 || b > 4 || !Number.isFinite(ch) || ch < 1) return null;

    const cacheKey = `${b}:${ch}`;
    const cached = this._chapterCache.get(cacheKey);
    if (cached) return cached;

    const row = this.db
      .prepare('SELECT payload_gz FROM institutes_chapters WHERE book = ? AND chapter = ?')
      .get(b, ch);
    if (!row) return null;

    const payload = JSON.parse(zlib.gunzipSync(row.payload_gz).toString('utf8'));
    const idx = this._chapterOrder.findIndex((c) => c.book === b && c.chapter === ch);
    const prev = idx > 0 ? this._chapterOrder[idx - 1] : null;
    const next = idx >= 0 && idx < this._chapterOrder.length - 1 ? this._chapterOrder[idx + 1] : null;
    const bookMeta = (this._booksCatalog || []).find((x) => x.book === b);

    const result = {
      ...payload,
      bookTitleZh: bookMeta?.titleZh || `卷${b}`,
      bookTitleEn: bookMeta?.titleEn || `Book ${b}`,
      edition: this.meta.edition,
      prev: prev
        ? { book: prev.book, roman: prev.roman, chapter: prev.chapter, titleZh: prev.titleZh, titleEn: prev.titleEn }
        : null,
      next: next
        ? { book: next.book, roman: next.roman, chapter: next.chapter, titleZh: next.titleZh, titleEn: next.titleEn }
        : null,
    };

    this._chapterCache.set(cacheKey, result);
    return result;
  }

  /**
   * Fast indexed lookup of all *Institutes* sections citing a given Bible chapter.
   * Returns deduplicated refs sorted by Bible verse, then Institutes order.
   */
  getRefsForBibleChapter(bookId, chapter, limit = 30) {
    if (!this.db) return [];
    const id = String(bookId || '').toUpperCase();
    const ch = Number(chapter);
    if (!id || !Number.isFinite(ch) || ch < 1) return [];

    try {
      const rows = this.db
        .prepare(`
          SELECT r.bible_verse, r.inst_book, r.inst_chapter, r.inst_section, r.ref_label,
                 c.title_en AS chapter_title_en, c.title_zh AS chapter_title_zh,
                 c.has_zh_translation,
                 ds.title_zh AS section_title_zh, ds.summary_zh AS section_summary_zh,
                 dc.summary_zh AS chapter_summary_zh
          FROM institutes_scripture_refs r
          JOIN institutes_chapters c ON c.book = r.inst_book AND c.chapter = r.inst_chapter
          LEFT JOIN institutes_digests ds
            ON ds.book = r.inst_book AND ds.chapter = r.inst_chapter AND ds.section = r.inst_section
          LEFT JOIN institutes_digests dc
            ON dc.book = r.inst_book AND dc.chapter = r.inst_chapter AND dc.section = 0
          WHERE r.bible_book_id = ? AND r.bible_chapter = ?
          ORDER BY r.bible_verse, r.inst_book, r.inst_chapter, r.inst_section
          LIMIT ?
        `)
        .all(id, ch, Math.min(60, Math.max(1, Number(limit) || 30)));

      const romanMap = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
      return rows.map((r) => ({
        verse: Number(r.bible_verse),
        book: Number(r.inst_book),
        roman: romanMap[r.inst_book] || String(r.inst_book),
        chapter: Number(r.inst_chapter),
        section: Number(r.inst_section),
        refLabel: r.ref_label,
        chapterTitleZh: r.chapter_title_zh || null,
        chapterTitleEn: r.chapter_title_en,
        sectionTitleZh: r.section_title_zh || null,
        summaryZh: r.section_summary_zh || r.chapter_summary_zh || null,
        hasZhTranslation: Boolean(r.has_zh_translation),
      }));
    } catch {
      return [];
    }
  }

  search(rawQuery, limit = 15) {
    if (!this.db) return [];
    const trimmed = String(rawQuery || '').trim();
    if (!trimmed) return [];

    // Direct reference parser: e.g. "3.11", "III.11.2", "要义 3.11", "Institutes 1.1"
    const refM = /^(?:(?:要义|基督教要义|institutes?|inst\.?)\s*)?(I{1,3}|IV|[1-4])\s*[.:：]\s*(\d{1,2})(?:\s*[.:：]\s*(\d{1,2}))?$/i.exec(trimmed);
    if (refM) {
      const romanToNum = { i: 1, ii: 2, iii: 3, iv: 4 };
      const b = romanToNum[refM[1].toLowerCase()] || Number(refM[1]);
      const ch = Number(refM[2]);
      const sec = refM[3] ? Number(refM[3]) : 0;
      const meta = this.getChapterMeta(b, ch);
      if (meta) {
        return [{
          book: meta.book,
          roman: meta.roman,
          chapter: meta.chapter,
          section: sec,
          titleZh: meta.titleZh,
          titleEn: meta.titleEn,
          summaryZh: meta.summaryZh,
          keyQuoteZh: meta.keyQuoteZh,
          modernEn: meta.modernEn,
          hasZhTranslation: meta.hasZhTranslation,
        }];
      }
    }

    const ftsExpr = buildFtsQuery(trimmed);
    if (!ftsExpr) return [];

    let rows = [];
    try {
      rows = this.db
        .prepare(`
          SELECT m.book, m.chapter, m.section,
                 c.title_en, c.title_zh, c.has_zh_translation,
                 d.title_zh AS digest_title_zh, d.summary_zh, d.key_quote_zh, d.modern_en,
                 dc.summary_zh AS chapter_summary_zh,
                 bm25(institutes_fts, 2.2, 1.6, 0.8) AS rank
          FROM institutes_fts
          JOIN institutes_fts_map m ON m.rowid = institutes_fts.rowid
          JOIN institutes_chapters c ON c.book = m.book AND c.chapter = m.chapter
          LEFT JOIN institutes_digests d
            ON d.book = m.book AND d.chapter = m.chapter AND d.section = m.section
          LEFT JOIN institutes_digests dc
            ON dc.book = m.book AND dc.chapter = m.chapter AND dc.section = 0
          WHERE institutes_fts MATCH ?
          ORDER BY rank
          LIMIT ?
        `)
        .all(ftsExpr, Math.min(30, Math.max(1, Number(limit) || 15)));
    } catch {
      return [];
    }

    const romanMap = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
    return rows.map((r) => ({
      book: Number(r.book),
      roman: romanMap[r.book] || String(r.book),
      chapter: Number(r.chapter),
      section: Number(r.section),
      titleZh: r.section > 0 && r.digest_title_zh ? `${r.title_zh || r.title_en} · ${r.digest_title_zh}` : r.title_zh || null,
      titleEn: r.title_en,
      summaryZh: r.summary_zh || r.chapter_summary_zh || null,
      keyQuoteZh: r.key_quote_zh || null,
      modernEn: r.modern_en || null,
      hasZhTranslation: Boolean(r.has_zh_translation),
    }));
  }
}
