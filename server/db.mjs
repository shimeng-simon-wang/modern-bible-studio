/**
 * SQLite query layer for Modern Bible Studio.
 * Provides aligned bilingual chapters (handling merged verse ranges in cmncbs/cmncbt),
 * unified search (reference jump + CJK/CUV/BSB FTS5 + Gemini Embedding 2 semantic search),
 * curated pilot insights, Tyndale/TSK study notes, and cached BSB Hebrew/Greek interlinear.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { buildFtsQuery } from '../scripts/cjk-tokenizer.mjs';
import { parseBibleReference } from './ref-parser.mjs';
import { createLruCache } from './rate-limit.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseJsonSafe(raw, fallback = null) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Aligns verses across cmncbs, cmncbt, bsb, and cuv into clean reading units.
 * Respects merged verse ranges in cmncbs/cmncbt (e.g., 3-4) by grouping the
 * corresponding individual verses from BSB and CUV into the same aligned row.
 */
export function alignChapterVerses(rows) {
  const byTr = { cmncbs: [], cmncbt: [], bsb: [], cuv: [] };
  for (const r of rows) {
    if (byTr[r.translation]) {
      byTr[r.translation].push({
        verseStart: r.verse_start,
        verseEnd: r.verse_end,
        verseLabel: r.verse_label,
        text: r.text,
        heading: r.heading || null,
        paragraphBreak: Boolean(r.paragraph_break),
        isPoetry: Boolean(r.is_poetry),
        footnotes: parseJsonSafe(r.footnotes_json, []),
      });
    }
  }

  // Primary anchor is cmncbs if available, else BSB
  const anchors = byTr.cmncbs.length > 0 ? byTr.cmncbs : byTr.bsb;
  const aligned = [];
  const usedBsb = new Set();
  const usedCuv = new Set();
  const usedHant = new Set();

  const collectRange = (list, start, end, usedSet) => {
    const matched = [];
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v.verseStart >= start && v.verseStart <= end) {
        matched.push(v);
        usedSet.add(i);
      }
    }
    return matched;
  };

  const joinVerseText = (list) => {
    if (list.length === 0) return '';
    if (list.length === 1) return list[0].text;
    return list.map((v) => `[${v.verseLabel}] ${v.text}`).join(' ');
  };

  for (const anchor of anchors) {
    const start = anchor.verseStart;
    const end = anchor.verseEnd;

    const hantMatches = collectRange(byTr.cmncbt, start, end, usedHant);
    const bsbMatches = collectRange(byTr.bsb, start, end, usedBsb);
    const cuvMatches = collectRange(byTr.cuv, start, end, usedCuv);

    const headingZhHans = anchor.heading || null;
    const headingZhHant = hantMatches.find((v) => v.heading)?.heading || headingZhHans;
    const headingEn = bsbMatches.find((v) => v.heading)?.heading || null;

    const zhHansBreak = Boolean(anchor.paragraphBreak);
    const zhHantBreak = hantMatches.length ? hantMatches.some((v) => v.paragraphBreak) : zhHansBreak;
    const bsbBreak = bsbMatches.some((v) => v.paragraphBreak);
    const zhHansPoetry = Boolean(anchor.isPoetry);
    const zhHantPoetry = hantMatches.length ? hantMatches.some((v) => v.isPoetry) : zhHansPoetry;
    const bsbPoetry = bsbMatches.some((v) => v.isPoetry);

    aligned.push({
      verseStart: start,
      verseEnd: end,
      verseLabel: anchor.verseLabel,
      isMerged: end > start,
      paragraphBreak: zhHansBreak || bsbBreak,
      isPoetry: zhHansPoetry || bsbPoetry,
      paragraphBreaks: {
        cmncbs: zhHansBreak,
        cmncbt: zhHantBreak,
        bsb: bsbBreak,
      },
      poetryFlags: {
        cmncbs: zhHansPoetry,
        cmncbt: zhHantPoetry,
        bsb: bsbPoetry,
      },
      headings: {
        cmncbs: headingZhHans,
        cmncbt: headingZhHant,
        bsb: headingEn,
      },
      cmncbs: anchor.text,
      cmncbt: hantMatches.length ? hantMatches.map((v) => v.text).join('') : anchor.text,
      bsb: joinVerseText(bsbMatches),
      cuv: joinVerseText(cuvMatches),
      footnotes: {
        cmncbs: anchor.footnotes || [],
        cmncbt: hantMatches.flatMap((v) => v.footnotes || []),
        bsb: bsbMatches.flatMap((v) => v.footnotes || []),
        cuv: cuvMatches.flatMap((v) => v.footnotes || []),
      },
    });
  }

  // Append any remaining BSB verses not covered by cmncbs (e.g., textual-variant verses)
  for (let i = 0; i < byTr.bsb.length; i++) {
    if (usedBsb.has(i)) continue;
    const bsbV = byTr.bsb[i];
    const cuvMatches = collectRange(byTr.cuv, bsbV.verseStart, bsbV.verseEnd, usedCuv);
    aligned.push({
      verseStart: bsbV.verseStart,
      verseEnd: bsbV.verseEnd,
      verseLabel: bsbV.verseLabel,
      isMerged: false,
      paragraphBreak: bsbV.paragraphBreak,
      isPoetry: bsbV.isPoetry,
      paragraphBreaks: {
        cmncbs: false,
        cmncbt: false,
        bsb: Boolean(bsbV.paragraphBreak),
      },
      poetryFlags: {
        cmncbs: false,
        cmncbt: false,
        bsb: Boolean(bsbV.isPoetry),
      },
      headings: { cmncbs: null, cmncbt: null, bsb: bsbV.heading },
      cmncbs: '',
      cmncbt: '',
      bsb: bsbV.text,
      cuv: joinVerseText(cuvMatches),
      footnotes: { cmncbs: [], cmncbt: [], bsb: bsbV.footnotes || [], cuv: [] },
    });
  }

  aligned.sort((a, b) => a.verseStart - b.verseStart);
  return aligned;
}

export class BibleStore {
  constructor(
    dbPath = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db'),
    { readOnly = Boolean(process.env.K_SERVICE) } = {},
  ) {
    if (!fs.existsSync(dbPath)) {
      throw new Error(`Bible SQLite database not found at ${dbPath}. Run 'npm run db:build'.`);
    }
    this.dbPath = dbPath;
    this._readOnly = Boolean(readOnly);
    this.db = new DatabaseSync(dbPath, this._readOnly ? { readOnly: true } : {});
    this._embeddingCache = null;
    this._interlinearMemCache = createLruCache(60);
    const bookCols = this.db.prepare('PRAGMA table_info(books)').all();
    this._hasFeaturedCol = bookCols.some((c) => c.name === 'is_featured');
  }

  close() {
    this.db.close();
  }

  getStats() {
    const books = this.db.prepare('SELECT count(*) c FROM books').get().c;
    const pilotBooks = this.db.prepare('SELECT count(*) c FROM books WHERE is_pilot = 1').get().c;
    const curatedBooks = this.db
      .prepare('SELECT count(*) c FROM books WHERE curated_intro_json IS NOT NULL')
      .get().c;
    const featuredBooks = this._hasFeaturedCol
      ? this.db.prepare('SELECT count(*) c FROM books WHERE is_featured = 1').get().c
      : 8;
    const chapters = this.db.prepare('SELECT count(*) c FROM chapters').get().c;
    const curatedChapters = this.db
      .prepare('SELECT count(*) c FROM chapters WHERE curated_summary_json IS NOT NULL')
      .get().c;
    const clarityNotes = this.db.prepare('SELECT count(*) c FROM clarity_notes').get().c;
    const verses = this.db.prepare('SELECT count(*) c FROM verses').get().c;
    const embeddings = this.db.prepare('SELECT count(*) c FROM chapter_embeddings').get().c;
    return {
      books,
      pilotBooks,
      curatedBooks,
      featuredBooks,
      chapters,
      curatedChapters,
      clarityNotes,
      verses,
      embeddings,
    };
  }

  listBooks() {
    const featuredExpr = this._hasFeaturedCol ? 'is_featured' : '0 AS is_featured';
    return this.db
      .prepare(`
        SELECT id, book_order, testament, genre_en, genre_zh,
               name_en, name_zh_hans, name_zh_hant, short_zh_hans, short_zh_hant,
               chapter_count, is_pilot, ${featuredExpr},
               (curated_intro_json IS NOT NULL) AS has_curated_intro
        FROM books
        ORDER BY book_order
      `)
      .all()
      .map((b) => ({
        ...b,
        is_pilot: Boolean(b.is_pilot),
        is_featured: Boolean(b.is_featured),
        has_curated_intro: Boolean(b.has_curated_intro),
      }));
  }

  getBook(bookId) {
    const row = this.db.prepare('SELECT * FROM books WHERE id = ?').get(bookId.toUpperCase());
    if (!row) return null;
    return {
      ...row,
      is_pilot: Boolean(row.is_pilot),
      is_featured: Boolean(row.is_featured),
      has_curated_intro: Boolean(row.curated_intro_json),
      curated_intro: parseJsonSafe(row.curated_intro_json, null),
    };
  }

  getChapter(bookId, chapterNum) {
    const id = bookId.toUpperCase();
    const ch = Number(chapterNum);
    const book = this.getBook(id);
    if (!book || ch < 1 || ch > book.chapter_count) return null;

    const chMeta = this.db
      .prepare('SELECT * FROM chapters WHERE book_id = ? AND chapter = ?')
      .get(id, ch);
    if (!chMeta) return null;

    const verseRows = this.db
      .prepare(
        'SELECT * FROM verses WHERE book_id = ? AND chapter = ? ORDER BY verse_start, id',
      )
      .all(id, ch);
    const verses = alignChapterVerses(verseRows);

    const clarityNotes = this.db
      .prepare('SELECT * FROM clarity_notes WHERE book_id = ? AND chapter = ? ORDER BY verse_start, id')
      .all(id, ch);

    const studyRows = this.db
      .prepare('SELECT source, verse, note FROM study_notes WHERE book_id = ? AND chapter = ? ORDER BY verse')
      .all(id, ch);
    const tyndale = {};
    const tsk = {};
    for (const s of studyRows) {
      if (s.source === 'tyndale') tyndale[s.verse] = s.note;
      if (s.source === 'tsk') tsk[s.verse] = s.note;
    }

    // Compute previous / next navigation
    const prev =
      ch > 1
        ? { bookId: id, chapter: ch - 1 }
        : this.getAdjacentBookChapter(book.book_order - 1, 'last');
    const next =
      ch < book.chapter_count
        ? { bookId: id, chapter: ch + 1 }
        : this.getAdjacentBookChapter(book.book_order + 1, 'first');

    return {
      book: {
        id: book.id,
        book_order: book.book_order,
        testament: book.testament,
        genre_en: book.genre_en,
        genre_zh: book.genre_zh,
        name_en: book.name_en,
        name_zh_hans: book.name_zh_hans,
        name_zh_hant: book.name_zh_hant,
        chapter_count: book.chapter_count,
        is_pilot: book.is_pilot,
        is_featured: book.is_featured,
        has_curated_intro: book.has_curated_intro,
        tyndale_intro: book.tyndale_intro,
        tyndale_summary: book.tyndale_summary,
        curated_intro: book.curated_intro,
      },
      chapter: ch,
      superscriptions: {
        cmncbs: chMeta.superscription_cmncbs,
        cmncbt: chMeta.superscription_cmncbt,
        bsb: chMeta.superscription_bsb,
        cuv: chMeta.superscription_cuv,
      },
      bsbAudioLinks: parseJsonSafe(chMeta.bsb_audio_links_json, {}),
      curatedSummary: parseJsonSafe(chMeta.curated_summary_json, null),
      clarityNotes,
      studyNotes: { tyndale, tsk },
      verses,
      navigation: { prev, next },
    };
  }

  getAdjacentBookChapter(order, which) {
    if (order < 1 || order > 66) return null;
    const b = this.db
      .prepare('SELECT id, chapter_count FROM books WHERE book_order = ?')
      .get(order);
    if (!b) return null;
    return { bookId: b.id, chapter: which === 'last' ? b.chapter_count : 1 };
  }

  searchFullText(rawQuery, limit = 25) {
    const trimmed = String(rawQuery || '').trim();
    if (!trimmed) return { reference: null, results: [] };

    const ref = parseBibleReference(trimmed);
    let referenceResult = null;
    if (ref) {
      const book = this.getBook(ref.bookId);
      if (book && ref.chapter <= book.chapter_count) {
        const previewVerse = this.db
          .prepare(
            `SELECT translation, text FROM verses
             WHERE book_id = ? AND chapter = ? AND verse_start <= ? AND verse_end >= ?`,
          )
          .all(ref.bookId, ref.chapter, ref.verseStart || 1, ref.verseStart || 1);
        const byTr = Object.fromEntries(previewVerse.map((r) => [r.translation, r.text]));
        referenceResult = {
          bookId: ref.bookId,
          bookNameZhHans: book.name_zh_hans,
          bookNameZhHant: book.name_zh_hant,
          bookNameEn: book.name_en,
          chapter: ref.chapter,
          verseStart: ref.verseStart || 1,
          verseEnd: ref.verseEnd || ref.verseStart || 1,
          cmncbs: byTr.cmncbs || '',
          cmncbt: byTr.cmncbt || '',
          bsb: byTr.bsb || '',
          cuv: byTr.cuv || '',
        };
      }
    }

    const ftsExpr = buildFtsQuery(trimmed);
    if (!ftsExpr) {
      return { reference: referenceResult, results: [] };
    }

    let rows = [];
    try {
      rows = this.db
        .prepare(`
          SELECT f.book_id, f.chapter, f.verse_start, f.verse_label,
                 b.name_zh_hans, b.name_zh_hant, b.name_en, b.is_pilot,
                 bm25(verses_fts, 0, 0, 0, 0, 1.5, 1.2, 1.0, 1.1) AS rank
          FROM verses_fts f
          JOIN books b ON b.id = f.book_id
          WHERE verses_fts MATCH ?
          ORDER BY rank
          LIMIT ?
        `)
        .all(ftsExpr, limit);
    } catch {
      return { reference: referenceResult, results: [] };
    }

    const getTexts = this.db.prepare(
      `SELECT translation, text FROM verses
       WHERE book_id = ? AND chapter = ? AND verse_start <= ? AND verse_end >= ?`,
    );

    const lowerQ = trimmed.toLowerCase();
    const results = rows.map((r) => {
      const texts = Object.fromEntries(
        getTexts.all(r.book_id, r.chapter, r.verse_start, r.verse_start).map((t) => [t.translation, t.text]),
      );
      const matchedIn = [];
      if (texts.cmncbs?.includes(trimmed)) matchedIn.push('cmncbs');
      if (texts.cmncbt?.includes(trimmed)) matchedIn.push('cmncbt');
      if (texts.bsb?.toLowerCase().includes(lowerQ)) matchedIn.push('bsb');
      if (texts.cuv?.includes(trimmed)) matchedIn.push('cuv');

      return {
        bookId: r.book_id,
        bookNameZhHans: r.name_zh_hans,
        bookNameZhHant: r.name_zh_hant,
        bookNameEn: r.name_en,
        isPilot: Boolean(r.is_pilot),
        chapter: r.chapter,
        verseStart: r.verse_start,
        verseLabel: r.verse_label,
        matchedIn,
        matchedViaCuvBridge: matchedIn.includes('cuv') && !matchedIn.includes('cmncbs'),
        cmncbs: texts.cmncbs || '',
        cmncbt: texts.cmncbt || '',
        bsb: texts.bsb || '',
        cuv: texts.cuv || '',
      };
    });

    return { reference: referenceResult, results };
  }

  loadEmbeddings() {
    if (this._embeddingCache) return this._embeddingCache;
    const rows = this.db
      .prepare(`
        SELECT e.book_id, e.chapter, e.vector_json, e.snippet_zh, e.snippet_en,
               b.name_zh_hans, b.name_zh_hant, b.name_en, b.is_pilot
        FROM chapter_embeddings e
        JOIN books b ON b.id = e.book_id
      `)
      .all();

    this._embeddingCache = rows.map((r) => ({
      bookId: r.book_id,
      chapter: r.chapter,
      bookNameZhHans: r.name_zh_hans,
      bookNameZhHant: r.name_zh_hant,
      bookNameEn: r.name_en,
      isPilot: Boolean(r.is_pilot),
      snippetZh: r.snippet_zh,
      snippetEn: r.snippet_en,
      vector: Float32Array.from(JSON.parse(r.vector_json)),
    }));
    return this._embeddingCache;
  }

  semanticSearchByVector(queryVector, limit = 12) {
    const entries = this.loadEmbeddings();
    if (entries.length === 0) return [];

    // Normalize query vector
    let norm = 0;
    for (let i = 0; i < queryVector.length; i++) norm += queryVector[i] * queryVector[i];
    norm = Math.sqrt(norm) || 1;
    const q = new Float32Array(queryVector.length);
    for (let i = 0; i < queryVector.length; i++) q[i] = queryVector[i] / norm;

    const scored = [];
    for (const item of entries) {
      if (item.vector.length !== q.length) continue;
      let dot = 0;
      for (let i = 0; i < q.length; i++) dot += item.vector[i] * q[i];
      scored.push({ ...item, score: Math.round(dot * 1000) / 1000 });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ vector: _v, ...rest }) => rest);
  }

  async getInterlinear(bookId, chapterNum) {
    const id = bookId.toUpperCase();
    const ch = Number(chapterNum);
    const cacheKey = `${id}:${ch}`;
    const memHit = this._interlinearMemCache.get(cacheKey);
    if (memHit) return memHit;

    const cached = this.db
      .prepare('SELECT payload_json FROM interlinear_cache WHERE book_id = ? AND chapter = ?')
      .get(id, ch);
    if (cached) {
      const parsed = parseJsonSafe(cached.payload_json, null);
      if (parsed) this._interlinearMemCache.set(cacheKey, parsed);
      return parsed;
    }

    const url = `https://bible.helloao.org/api/d/bsb-interlinear/${id}/${ch}.json`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Interlinear unavailable for ${id} ${ch} (HTTP ${res.status})`);
    }
    const raw = await res.json();
    // Distill to compact verse -> words map matching HelloAO { verse, words[] } format
    const byVerse = {};
    for (const item of raw.chapter?.content || []) {
      const verseNum = item.verse ?? item.number;
      const wordList = Array.isArray(item.words) ? item.words : Array.isArray(item.content) ? item.content : [];
      if (!verseNum || wordList.length === 0) continue;
      const words = wordList
        .filter((w) => w && typeof w === 'object' && (w.text || w.original || w.gloss))
        .map((w) => ({
          original: w.text || w.original || '',
          translit: w.transliteration || w.translit || '',
          english: w.gloss || w.english || '',
          strongs: w.strongs || w.strongsNumber || '',
          grammar: w.parsingFull || w.parsing || w.grammar || '',
        }));
      byVerse[String(verseNum)] = words;
    }

    const payload = {
      bookId: id,
      chapter: ch,
      license: 'Public Domain (Berean Standard Bible Interlinear)',
      verses: byVerse,
    };

    this._interlinearMemCache.set(cacheKey, payload);
    if (!this._readOnly) {
      try {
        this.db
          .prepare(
            'INSERT OR REPLACE INTO interlinear_cache (book_id, chapter, payload_json, fetched_at) VALUES (?, ?, ?, ?)',
          )
          .run(id, ch, JSON.stringify(payload), new Date().toISOString());
      } catch {
        // Non-fatal if DB is opened read-only
      }
    }
    return payload;
  }
}
