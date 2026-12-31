#!/usr/bin/env node
/**
 * Builds data/bible.db from open-licensed archives in data/raw/ plus curated
 * pilot insights (data/pilot_insights.json) and embeddings (data/pilot_embeddings.json).
 *
 * Ingested translations:
 *  - cmncbs   : Biblica Open Chinese Contemporary Bible (Simplified, CC BY-SA 4.0)
 *  - cmncbt   : Biblica Open Chinese Contemporary Bible (Traditional, CC BY-SA 4.0)
 *  - bsb      : Berean Standard Bible (Public Domain) + 3 human audio links
 *  - cuv      : Chinese Union Version Simplified (cmn-cu89s, Public Domain)
 *
 * Ingested study datasets:
 *  - tyndale  : Tyndale Open Study Notes & Book Introductions (all 66 books, CC BY-SA 4.0)
 *  - tsk      : Treasury of Scripture Knowledge (all 66 books, Public Domain)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';
import { parseUsfmBook } from './usfm-parser.mjs';
import { tokenizeForIndex } from './cjk-tokenizer.mjs';
import { loadAllInsights } from './insights-loader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');

export const PILOT_BOOKS = new Set(['RUT', 'LUK', 'JHN', 'ROM', 'PSA']);
export const FEATURED_BOOKS = new Set(['RUT', 'LUK', 'JHN', 'ROM', 'PSA', 'GEN', 'MAT', 'PRO']);

const CANON_GENRES = {
  GEN: ['Law', '摩西五经'], EXO: ['Law', '摩西五经'], LEV: ['Law', '摩西五经'], NUM: ['Law', '摩西五经'], DEU: ['Law', '摩西五经'],
  JOS: ['History', '历史书'], JDG: ['History', '历史书'], RUT: ['History', '历史书'], '1SA': ['History', '历史书'], '2SA': ['History', '历史书'],
  '1KI': ['History', '历史书'], '2KI': ['History', '历史书'], '1CH': ['History', '历史书'], '2CH': ['History', '历史书'],
  EZR: ['History', '历史书'], NEH: ['History', '历史书'], EST: ['History', '历史书'],
  JOB: ['Wisdom & Poetry', '诗歌智慧书'], PSA: ['Wisdom & Poetry', '诗歌智慧书'], PRO: ['Wisdom & Poetry', '诗歌智慧书'],
  ECC: ['Wisdom & Poetry', '诗歌智慧书'], SNG: ['Wisdom & Poetry', '诗歌智慧书'],
  ISA: ['Major Prophets', '大先知书'], JER: ['Major Prophets', '大先知书'], LAM: ['Major Prophets', '大先知书'],
  EZK: ['Major Prophets', '大先知书'], DAN: ['Major Prophets', '大先知书'],
  HOS: ['Minor Prophets', '小先知书'], JOL: ['Minor Prophets', '小先知书'], AMO: ['Minor Prophets', '小先知书'],
  OBA: ['Minor Prophets', '小先知书'], JON: ['Minor Prophets', '小先知书'], MIC: ['Minor Prophets', '小先知书'],
  NAM: ['Minor Prophets', '小先知书'], HAB: ['Minor Prophets', '小先知书'], ZEP: ['Minor Prophets', '小先知书'],
  HAG: ['Minor Prophets', '小先知书'], ZEC: ['Minor Prophets', '小先知书'], MAL: ['Minor Prophets', '小先知书'],
  MAT: ['Gospels', '福音书'], MRK: ['Gospels', '福音书'], LUK: ['Gospels', '福音书'], JHN: ['Gospels', '福音书'],
  ACT: ['Acts', '教会历史'],
  ROM: ['Pauline Epistles', '保罗书信'], '1CO': ['Pauline Epistles', '保罗书信'], '2CO': ['Pauline Epistles', '保罗书信'],
  GAL: ['Pauline Epistles', '保罗书信'], EPH: ['Pauline Epistles', '保罗书信'], PHP: ['Pauline Epistles', '保罗书信'],
  COL: ['Pauline Epistles', '保罗书信'], '1TH': ['Pauline Epistles', '保罗书信'], '2TH': ['Pauline Epistles', '保罗书信'],
  '1TI': ['Pauline Epistles', '保罗书信'], '2TI': ['Pauline Epistles', '保罗书信'], TIT: ['Pauline Epistles', '保罗书信'], PHM: ['Pauline Epistles', '保罗书信'],
  HEB: ['General Epistles', '普通书信'], JAS: ['General Epistles', '普通书信'], '1PE': ['General Epistles', '普通书信'],
  '2PE': ['General Epistles', '普通书信'], '1JN': ['General Epistles', '普通书信'], '2JN': ['General Epistles', '普通书信'],
  '3JN': ['General Epistles', '普通书信'], JUD: ['General Epistles', '普通书信'],
  REV: ['Apocalyptic', '启示文学'],
};

function parseZipUsfm(zipPath) {
  const zip = new AdmZip(zipPath);
  const books = new Map();
  for (const entry of zip.getEntries()) {
    if (!entry.entryName.endsWith('.usfm')) continue;
    const raw = entry.getData().toString('utf8');
    const parsed = parseUsfmBook(raw);
    if (parsed.bookId && CANON_GENRES[parsed.bookId]) {
      books.set(parsed.bookId, parsed);
    }
  }
  return books;
}

function extractBsbContentText(items) {
  const parts = [];
  let isPoetry = false;
  const footnoteIds = [];

  for (const item of items || []) {
    if (typeof item === 'string') {
      parts.push(item);
    } else if (item && typeof item === 'object') {
      if (item.lineBreak) {
        parts.push('\n');
      } else if (typeof item.text === 'string') {
        if (item.poem) {
          isPoetry = true;
          if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
            parts.push('\n');
          }
        }
        parts.push(item.text);
      } else if (item.noteId != null) {
        footnoteIds.push(item.noteId);
      } else if (typeof item.heading === 'string') {
        parts.push(item.heading);
      }
    }
  }

  const text = parts
    .join(' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([“‘("])\s+/g, '$1')
    .replace(/\s+([”’)"])/g, '$1')
    .trim();

  return { text, isPoetry, footnoteIds };
}

function parseBsbBook(bsbBook) {
  const chapters = [];
  for (const chWrapper of bsbBook.chapters || []) {
    const ch = chWrapper.chapter;
    const chNum = Number(ch.number);
    const footnoteMap = new Map();
    for (const fn of ch.footnotes || []) {
      footnoteMap.set(fn.noteId, fn.text);
    }

    let pendingHeading = null;
    let pendingParagraph = false;
    let superscription = null;
    const verses = [];

    for (const block of ch.content || []) {
      if (block.type === 'heading') {
        const h = (block.content || []).join(' ').trim();
        if (h) pendingHeading = pendingHeading ? `${pendingHeading} · ${h}` : h;
      } else if (block.type === 'hebrew_subtitle') {
        const s = extractBsbContentText(block.content).text;
        if (s) superscription = superscription ? `${superscription} ${s}` : s;
      } else if (block.type === 'line_break') {
        pendingParagraph = true;
      } else if (block.type === 'verse') {
        const vNum = Number(block.number);
        const { text, isPoetry, footnoteIds } = extractBsbContentText(block.content);
        const footnotes = footnoteIds
          .map((id) => footnoteMap.get(id))
          .filter(Boolean);
        verses.push({
          verseStart: vNum,
          verseEnd: vNum,
          verseLabel: String(vNum),
          text,
          heading: pendingHeading,
          paragraphBreak: pendingParagraph,
          isPoetry,
          footnotes,
        });
        pendingHeading = null;
        pendingParagraph = false;
      }
    }

    chapters.push({
      chapter: chNum,
      superscription,
      audioLinks: chWrapper.thisChapterAudioLinks || {},
      verses,
    });
  }
  return chapters;
}

function buildSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE books (
      id TEXT PRIMARY KEY,
      book_order INTEGER NOT NULL,
      testament TEXT NOT NULL,
      genre_en TEXT NOT NULL,
      genre_zh TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_zh_hans TEXT NOT NULL,
      name_zh_hant TEXT NOT NULL,
      short_zh_hans TEXT NOT NULL,
      short_zh_hant TEXT NOT NULL,
      chapter_count INTEGER NOT NULL,
      is_pilot INTEGER NOT NULL DEFAULT 0,
      is_featured INTEGER NOT NULL DEFAULT 0,
      tyndale_intro TEXT,
      tyndale_summary TEXT,
      curated_intro_json TEXT
    );

    CREATE TABLE chapters (
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      superscription_cmncbs TEXT,
      superscription_cmncbt TEXT,
      superscription_bsb TEXT,
      superscription_cuv TEXT,
      bsb_audio_links_json TEXT,
      curated_summary_json TEXT,
      PRIMARY KEY (book_id, chapter)
    );

    CREATE TABLE verses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      translation TEXT NOT NULL,
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL,
      verse_end INTEGER NOT NULL,
      verse_label TEXT NOT NULL,
      text TEXT NOT NULL,
      heading TEXT,
      paragraph_break INTEGER NOT NULL DEFAULT 0,
      is_poetry INTEGER NOT NULL DEFAULT 0,
      footnotes_json TEXT
    );

    CREATE INDEX idx_verses_lookup ON verses (book_id, chapter, translation, verse_start);

    CREATE TABLE study_notes (
      source TEXT NOT NULL,
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      note TEXT NOT NULL,
      PRIMARY KEY (source, book_id, chapter, verse)
    );

    CREATE INDEX idx_study_notes_chapter ON study_notes (book_id, chapter, source);

    CREATE TABLE clarity_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_ref TEXT NOT NULL,
      verse_start INTEGER NOT NULL,
      cuv_phrase TEXT NOT NULL,
      modern_phrase TEXT NOT NULL,
      bsb_phrase TEXT NOT NULL,
      original_term TEXT,
      explanation_zh TEXT NOT NULL,
      explanation_en TEXT NOT NULL
    );

    CREATE INDEX idx_clarity_chapter ON clarity_notes (book_id, chapter);

    CREATE TABLE chapter_embeddings (
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      model TEXT NOT NULL,
      dims INTEGER NOT NULL,
      vector_json TEXT NOT NULL,
      snippet_zh TEXT,
      snippet_en TEXT,
      PRIMARY KEY (book_id, chapter)
    );

    CREATE TABLE interlinear_cache (
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      PRIMARY KEY (book_id, chapter)
    );

    CREATE VIRTUAL TABLE verses_fts USING fts5(
      book_id UNINDEXED,
      chapter UNINDEXED,
      verse_start UNINDEXED,
      verse_label UNINDEXED,
      cmncbs_tokens,
      cmncbt_tokens,
      bsb_tokens,
      cuv_tokens,
      tokenize='unicode61'
    );
  `);
}

export function runIngest({ onlyPilot = false } = {}) {
  const requiredFiles = [
    'cmncbs_usfm.zip',
    'cmncbt_usfm.zip',
    'cmn-cu89s_usfm.zip',
    'bsb_complete.json',
    'tyndale_complete.json',
    'tsk_complete.json',
  ];
  for (const file of requiredFiles) {
    const p = path.join(RAW_DIR, file);
    if (!fs.existsSync(p)) {
      throw new Error(`Missing raw file ${p}. Run 'npm run data:download' first.`);
    }
  }

  console.log('[1/6] Parsing USFM archives (cmncbs, cmncbt, cuv)...');
  const cmncbsMap = parseZipUsfm(path.join(RAW_DIR, 'cmncbs_usfm.zip'));
  const cmncbtMap = parseZipUsfm(path.join(RAW_DIR, 'cmncbt_usfm.zip'));
  const cuvMap = parseZipUsfm(path.join(RAW_DIR, 'cmn-cu89s_usfm.zip'));

  console.log('[2/6] Loading BSB, Tyndale, and TSK JSON...');
  const bsbRaw = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'bsb_complete.json'), 'utf8'));
  const tyndaleRaw = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'tyndale_complete.json'), 'utf8'));
  const tskRaw = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'tsk_complete.json'), 'utf8'));

  const tyndaleBooks = new Map(tyndaleRaw.books.map((b) => [b.id, b]));
  const tskBooks = new Map(tskRaw.books.map((b) => [b.id, b]));

  const curatedInsights = loadAllInsights();
  console.log(
    `[2b/6] Loaded curated insights: ${Object.keys(curatedInsights.books).length} books, ${Object.keys(curatedInsights.chapters).length} chapters (${curatedInsights.bookFiles.length} per-book JSON files).`,
  );

  const embeddingsPath = path.join(ROOT, 'data', 'pilot_embeddings.json');
  const embeddingsData = fs.existsSync(embeddingsPath)
    ? JSON.parse(fs.readFileSync(embeddingsPath, 'utf8'))
    : { model: '', dims: 0, entries: [] };

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);

  const db = new DatabaseSync(DB_PATH);
  buildSchema(db);

  const insertBook = db.prepare(`
    INSERT INTO books (
      id, book_order, testament, genre_en, genre_zh,
      name_en, name_zh_hans, name_zh_hant, short_zh_hans, short_zh_hant,
      chapter_count, is_pilot, is_featured, tyndale_intro, tyndale_summary, curated_intro_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertChapter = db.prepare(`
    INSERT INTO chapters (
      book_id, chapter, superscription_cmncbs, superscription_cmncbt,
      superscription_bsb, superscription_cuv, bsb_audio_links_json, curated_summary_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertVerse = db.prepare(`
    INSERT INTO verses (
      translation, book_id, chapter, verse_start, verse_end, verse_label,
      text, heading, paragraph_break, is_poetry, footnotes_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertFts = db.prepare(`
    INSERT INTO verses_fts (
      book_id, chapter, verse_start, verse_label,
      cmncbs_tokens, cmncbt_tokens, bsb_tokens, cuv_tokens
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertNote = db.prepare(`
    INSERT OR REPLACE INTO study_notes (source, book_id, chapter, verse, note)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertClarity = db.prepare(`
    INSERT INTO clarity_notes (
      book_id, chapter, verse_ref, verse_start,
      cuv_phrase, modern_phrase, bsb_phrase, original_term,
      explanation_zh, explanation_en
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertEmb = db.prepare(`
    INSERT OR REPLACE INTO chapter_embeddings (
      book_id, chapter, model, dims, vector_json, snippet_zh, snippet_en
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  console.log('[3/6] Inserting books, chapters, verses, and CJK FTS5 index...');
  db.exec('BEGIN');

  let totalVerses = 0;
  let totalChapters = 0;
  let totalBooks = 0;

  for (const bsbBook of bsbRaw.books) {
    const bookId = bsbBook.id;
    if (onlyPilot && !PILOT_BOOKS.has(bookId)) continue;
    const cmncbsBook = cmncbsMap.get(bookId);
    const cmncbtBook = cmncbtMap.get(bookId);
    const cuvBook = cuvMap.get(bookId);
    const tyndaleBook = tyndaleBooks.get(bookId);
    const tskBook = tskBooks.get(bookId);

    const [genreEn, genreZh] = CANON_GENRES[bookId] || ['Other', '其他'];
    const testament = bsbBook.order <= 39 ? 'OT' : 'NT';
    const bsbChapters = parseBsbBook(bsbBook);

    const curatedBookIntro = curatedInsights.books?.[bookId] || null;
    insertBook.run(
      bookId,
      bsbBook.order,
      testament,
      genreEn,
      genreZh,
      bsbBook.commonName || bsbBook.name,
      cmncbsBook?.title || bsbBook.commonName,
      cmncbtBook?.title || cmncbsBook?.title || bsbBook.commonName,
      cmncbsBook?.shortTitle || cmncbsBook?.title || bookId,
      cmncbtBook?.shortTitle || cmncbtBook?.title || bookId,
      bsbChapters.length,
      curatedBookIntro || PILOT_BOOKS.has(bookId) ? 1 : 0,
      FEATURED_BOOKS.has(bookId) ? 1 : 0,
      tyndaleBook?.introduction || null,
      tyndaleBook?.introductionSummary || null,
      curatedBookIntro ? JSON.stringify(curatedBookIntro) : null,
    );
    totalBooks++;

    const cmncbsByCh = new Map((cmncbsBook?.chapters || []).map((c) => [c.chapter, c]));
    const cmncbtByCh = new Map((cmncbtBook?.chapters || []).map((c) => [c.chapter, c]));
    const cuvByCh = new Map((cuvBook?.chapters || []).map((c) => [c.chapter, c]));

    for (const bsbCh of bsbChapters) {
      const chNum = bsbCh.chapter;
      const cmncbsCh = cmncbsByCh.get(chNum);
      const cmncbtCh = cmncbtByCh.get(chNum);
      const cuvCh = cuvByCh.get(chNum);
      const chKey = `${bookId}:${chNum}`;
      const curatedCh = curatedInsights.chapters?.[chKey] || null;

      insertChapter.run(
        bookId,
        chNum,
        cmncbsCh?.superscription || null,
        cmncbtCh?.superscription || null,
        bsbCh.superscription || null,
        cuvCh?.superscription || null,
        JSON.stringify(bsbCh.audioLinks || {}),
        curatedCh ? JSON.stringify(curatedCh) : null,
      );
      totalChapters++;

      // Insert clarity notes if curated for this chapter
      if (curatedCh && Array.isArray(curatedCh.clarity_notes)) {
        for (const note of curatedCh.clarity_notes) {
          const vs = Number(note.verse_start || String(note.verse_ref || '1').match(/\d+/)?.[0] || 1);
          insertClarity.run(
            bookId,
            chNum,
            String(note.verse_ref || vs),
            vs,
            note.cuv_phrase || '',
            note.modern_phrase || '',
            note.bsb_phrase || '',
            note.original_term || null,
            note.explanation_zh || '',
            note.explanation_en || '',
          );
        }
      }

      const translations = [
        ['bsb', bsbCh.verses],
        ['cmncbs', cmncbsCh?.verses || []],
        ['cmncbt', cmncbtCh?.verses || []],
        ['cuv', cuvCh?.verses || []],
      ];

      // Group text by canonical starting verse for FTS5 indexing across all 4 translations
      const ftsBuckets = new Map();
      const ensureBucket = (vStart) => {
        if (!ftsBuckets.has(vStart)) {
          ftsBuckets.set(vStart, { label: String(vStart), cmncbs: [], cmncbt: [], bsb: [], cuv: [] });
        }
        return ftsBuckets.get(vStart);
      };

      for (const [tr, verseList] of translations) {
        for (const v of verseList) {
          insertVerse.run(
            tr,
            bookId,
            chNum,
            v.verseStart,
            v.verseEnd,
            v.verseLabel,
            v.text,
            v.heading || null,
            v.paragraphBreak ? 1 : 0,
            v.isPoetry ? 1 : 0,
            v.footnotes?.length ? JSON.stringify(v.footnotes) : null,
          );
          totalVerses++;

          const bucket = ensureBucket(v.verseStart);
          if (tr === 'cmncbs' && v.verseEnd > v.verseStart) {
            bucket.label = v.verseLabel;
          }
          bucket[tr].push(v.text);
        }
      }

      for (const [vStart, b] of ftsBuckets.entries()) {
        insertFts.run(
          bookId,
          chNum,
          vStart,
          b.label,
          tokenizeForIndex(b.cmncbs.join(' ')),
          tokenizeForIndex(b.cmncbt.join(' ')),
          tokenizeForIndex(b.bsb.join(' ')),
          tokenizeForIndex(b.cuv.join(' ')),
        );
      }
    }

    // Insert Tyndale verse notes
    for (const chWrapper of tyndaleBook?.chapters || []) {
      const chNum = Number(chWrapper.chapter?.number || 0);
      if (chNum <= 0) continue;
      for (const item of chWrapper.chapter?.content || []) {
        if (item.type !== 'verse') continue;
        const text = (item.content || [])
          .map((c) => (typeof c === 'string' ? c : c?.text || ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text) insertNote.run('tyndale', bookId, chNum, Number(item.number), text);
      }
    }

    // Insert TSK cross-references
    for (const chWrapper of tskBook?.chapters || []) {
      const chNum = Number(chWrapper.chapter?.number || 0);
      if (chNum <= 0) continue;
      for (const item of chWrapper.chapter?.content || []) {
        if (item.type !== 'verse') continue;
        const text = (item.content || [])
          .map((c) => (typeof c === 'string' ? c : c?.text || ''))
          .join('\n')
          .trim();
        if (text) insertNote.run('tsk', bookId, chNum, Number(item.number), text);
      }
    }
  }

  console.log('[4/6] Loading chapter semantic embeddings (if available)...');
  for (const e of embeddingsData.entries || []) {
    insertEmb.run(
      e.book_id,
      e.chapter,
      embeddingsData.model || 'gemini-embedding-2',
      embeddingsData.dims || e.vector.length,
      JSON.stringify(e.vector),
      e.snippet_zh || '',
      e.snippet_en || '',
    );
  }

  db.exec('COMMIT');
  console.log('[5/6] Optimizing SQLite FTS5 & WAL checkpoint...');
  db.exec("INSERT INTO verses_fts(verses_fts) VALUES('optimize');");
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.close();

  const sizeMb = (fs.statSync(DB_PATH).size / 1024 / 1024).toFixed(2);
  console.log(
    `[6/6] Done! Built ${DB_PATH} (${sizeMb} MB): ${totalBooks} books, ${totalChapters} chapters, ${totalVerses} verse rows across 4 translations, ${embeddingsData.entries?.length || 0} embeddings.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runIngest();
}
