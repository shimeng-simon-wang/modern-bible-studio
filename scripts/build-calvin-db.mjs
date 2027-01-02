#!/usr/bin/env node
/**
 * Builds the compact offline SQLite database `data/calvin.db` from
 * `data/raw/calvincommentaries_complete.json` (48 books, 801 chapters, Public Domain).
 *
 * Each chapter's cleaned, paragraph-formatted commentary JSON is stored as a level-9
 * gzip BLOB (~11-12 MB total across all 48 books) so Cloud Run deploys stay lean while
 * giving < 1 ms offline reads with zero runtime dependency on upstream APIs.
 *
 * Also loads any optional curated/session-authored bilingual Chinese digests from
 * `data/calvin_digests/*.json` into the `calvin_digests` table (Phase 3 ready).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { buildCalvinChapterEntries } from '../server/calvin-format.mjs';
import { tokenizeForIndex } from './cjk-tokenizer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_FILE = path.join(ROOT, 'data', 'raw', 'calvincommentaries_complete.json');
const BIBLE_DB = path.join(ROOT, 'data', 'bible.db');
const DIGESTS_DIR = path.join(ROOT, 'data', 'calvin_digests');
const ZH_DIR = path.join(ROOT, 'data', 'calvin_zh');
const OUT_DB = path.join(ROOT, 'data', 'calvin.db');

function loadChapterMaxVerses() {
  const map = new Map();
  if (!fs.existsSync(BIBLE_DB)) return map;
  const bdb = new DatabaseSync(BIBLE_DB, { readOnly: true });
  try {
    const rows = bdb
      .prepare('SELECT book_id, chapter, MAX(verse_end) AS max_v FROM verses GROUP BY book_id, chapter')
      .all();
    for (const r of rows) {
      map.set(`${r.book_id}:${r.chapter}`, Number(r.max_v));
    }
  } finally {
    bdb.close();
  }
  return map;
}

function loadOptionalDigests() {
  const rows = [];
  if (!fs.existsSync(DIGESTS_DIR)) return rows;
  const files = fs.readdirSync(DIGESTS_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(DIGESTS_DIR, file), 'utf8'));
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.digests) ? parsed.digests : [];
      for (const item of list) {
        if (!item?.bookId || item?.chapter == null || !item?.summary_zh) continue;
        const ch = Number(item.chapter);
        if (!Number.isFinite(ch) || ch < 0) continue;
        rows.push({
          bookId: String(item.bookId).toUpperCase(),
          chapter: ch,
          verse: Number(item.verse || 0),
          summary_zh: String(item.summary_zh).trim(),
          key_quote_zh: item.key_quote_zh ? String(item.key_quote_zh).trim() : null,
          modern_en: item.modern_en ? String(item.modern_en).trim() : null,
          updated_at: String(item.updated_at || new Date().toISOString()),
        });
      }
    } catch (err) {
      console.warn(`[calvin-digests] Skipping invalid JSON ${file}: ${err.message}`);
    }
  }
  return rows;
}

function loadOptionalZhTranslations() {
  const map = new Map(); // "BOOK:CH" -> Array<{ idx, verseStart, lemmaZh, paragraphsZh }>
  if (!fs.existsSync(ZH_DIR)) return map;
  const files = fs.readdirSync(ZH_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(ZH_DIR, file), 'utf8'));
      const topBook = parsed?.bookId ? String(parsed.bookId).toUpperCase() : null;
      const chapters = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.chapters) ? parsed.chapters : [];
      for (const ch of chapters) {
        const bookId = String(ch?.bookId || topBook || '').toUpperCase();
        const chNum = Number(ch?.chapter);
        if (!bookId || !Number.isFinite(chNum) || chNum <= 0) continue;
        const entries = (ch.entries || []).map((e, i) => ({
          idx: Number.isFinite(Number(e?.idx)) ? Number(e.idx) : i,
          verseStart: Number(e?.verseStart || 0),
          lemmaZh: e?.lemma_zh || e?.lemmaZh ? String(e.lemma_zh || e.lemmaZh).trim() : null,
          paragraphsZh: Array.isArray(e?.paragraphs_zh || e?.paragraphsZh)
            ? (e.paragraphs_zh || e.paragraphsZh).map((p) => String(p || '').trim()).filter(Boolean)
            : [],
        }));
        if (entries.length > 0) {
          map.set(`${bookId}:${chNum}`, entries);
        }
      }
    } catch (err) {
      console.warn(`[calvin-zh] Skipping invalid JSON ${file}: ${err.message}`);
    }
  }
  return map;
}

function main() {
  if (!fs.existsSync(RAW_FILE)) {
    throw new Error(
      `Missing ${RAW_FILE}. Run "npm run data:download" first to fetch calvincommentaries_complete.json.`,
    );
  }

  console.log('[calvin 1/3] Reading calvincommentaries_complete.json & chapter verse counts...');
  const raw = JSON.parse(fs.readFileSync(RAW_FILE, 'utf8'));
  const maxVerseMap = loadChapterMaxVerses();
  const digests = loadOptionalDigests();
  const zhMap = loadOptionalZhTranslations();

  const tmpDbPath = `${OUT_DB}.tmp`;
  for (const p of [tmpDbPath, `${tmpDbPath}-wal`, `${tmpDbPath}-shm`]) {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  const db = new DatabaseSync(tmpDbPath);
  db.exec(`
    PRAGMA journal_mode = OFF;
    PRAGMA synchronous = OFF;
    PRAGMA page_size = 4096;

    CREATE TABLE calvin_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE calvin_chapters (
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      entry_count INTEGER NOT NULL,
      min_verse INTEGER NOT NULL,
      max_verse INTEGER NOT NULL,
      payload_gz BLOB NOT NULL,
      PRIMARY KEY (book_id, chapter)
    );

    CREATE TABLE calvin_digests (
      book_id TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      summary_zh TEXT NOT NULL,
      key_quote_zh TEXT,
      modern_en TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (book_id, chapter, verse)
    );

    CREATE VIRTUAL TABLE calvin_digests_fts USING fts5(
      summary_tokens,
      quote_tokens,
      en_tokens,
      content='',
      tokenize = 'unicode61'
    );
  `);

  const insertChapter = db.prepare(`
    INSERT OR REPLACE INTO calvin_chapters (book_id, chapter, entry_count, min_verse, max_verse, payload_gz)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertDigest = db.prepare(`
    INSERT OR REPLACE INTO calvin_digests (book_id, chapter, verse, summary_zh, key_quote_zh, modern_en, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDigestFts = db.prepare(`
    INSERT INTO calvin_digests_fts (rowid, summary_tokens, quote_tokens, en_tokens)
    VALUES (?, ?, ?, ?)
  `);

  const insertMeta = db.prepare(`INSERT OR REPLACE INTO calvin_meta (key, value) VALUES (?, ?)`);

  console.log('[calvin 2/3] Formatting & compressing 48 books of Calvin Commentaries...');
  let totalBooks = 0;
  let totalChapters = 0;
  let totalEntries = 0;
  let totalRawBytes = 0;
  let totalGzBytes = 0;
  let zhTranslatedChapters = 0;
  let zhTranslatedEntries = 0;
  const zhTranslatedBooks = [];

  db.exec('BEGIN');
  try {
    for (const book of raw.books || []) {
      const bookId = String(book.id || '').toUpperCase();
      if (!bookId) continue;
      let bookHadChapter = false;
      let bookChapterCount = 0;
      let bookZhChapterCount = 0;

      for (const chWrapper of book.chapters || []) {
        const chNum = Number(chWrapper?.chapter?.number || 0);
        if (chNum <= 0) continue;
        const maxVerse = maxVerseMap.get(`${bookId}:${chNum}`) || null;
        const entries = buildCalvinChapterEntries(chWrapper.chapter.content || [], maxVerse);
        if (entries.length === 0) continue;

        const zhEntries = zhMap.get(`${bookId}:${chNum}`) || null;
        let chZhMatched = 0;
        if (zhEntries && zhEntries.length > 0) {
          for (let ei = 0; ei < entries.length; ei++) {
            const entry = entries[ei];
            const match =
              (zhEntries[ei] && zhEntries[ei].verseStart === entry.verseStart ? zhEntries[ei] : null) ||
              zhEntries.find((z) => z.idx === ei) ||
              zhEntries.find((z) => z.verseStart === entry.verseStart) ||
              null;
            if (match && match.paragraphsZh.length === entry.paragraphs.length) {
              if (match.lemmaZh) entry.lemmaZh = match.lemmaZh;
              entry.paragraphsZh = match.paragraphsZh;
              chZhMatched++;
              zhTranslatedEntries++;
            }
          }
        }
        const hasZhTranslation = chZhMatched === entries.length && entries.length > 0;
        if (hasZhTranslation) {
          zhTranslatedChapters++;
          bookZhChapterCount++;
        }

        const payloadJson = JSON.stringify({ hasZhTranslation, entries });
        const payloadBuf = Buffer.from(payloadJson, 'utf8');
        const gz = zlib.gzipSync(payloadBuf, { level: 9 });

        insertChapter.run(
          bookId,
          chNum,
          entries.length,
          entries[0].verseStart,
          entries[entries.length - 1].verseEnd,
          gz,
        );

        bookHadChapter = true;
        bookChapterCount++;
        totalChapters++;
        totalEntries += entries.length;
        totalRawBytes += payloadBuf.length;
        totalGzBytes += gz.length;
      }

      if (bookHadChapter) {
        totalBooks++;
        if (bookZhChapterCount === bookChapterCount && bookChapterCount > 0) {
          zhTranslatedBooks.push(bookId);
        }
      }
    }

    // Deduplicate by (bookId, chapter, verse) before FTS indexing so re-definitions never double-index
    const dedupedDigests = new Map();
    for (const d of digests) {
      dedupedDigests.set(`${d.bookId}:${d.chapter}:${d.verse}`, d);
    }

    let bookLensCount = 0;
    let chapterDigestCount = 0;
    let verseDigestCount = 0;
    for (const d of dedupedDigests.values()) {
      const info = insertDigest.run(d.bookId, d.chapter, d.verse, d.summary_zh, d.key_quote_zh, d.modern_en, d.updated_at);
      insertDigestFts.run(
        info.lastInsertRowid,
        tokenizeForIndex(d.summary_zh),
        tokenizeForIndex(d.key_quote_zh || ''),
        tokenizeForIndex(d.modern_en || ''),
      );
      if (d.chapter === 0) bookLensCount++;
      else if (d.verse === 0) chapterDigestCount++;
      else verseDigestCount++;
    }

    insertMeta.run('source', 'CrossWire / Free Use Bible API (calvincommentaries)');
    insertMeta.run('edition', "John Calvin's Collected Commentaries (Calvin Translation Society, 1844-1856, Public Domain)");
    insertMeta.run('books', String(totalBooks));
    insertMeta.run('chapters', String(totalChapters));
    insertMeta.run('entries', String(totalEntries));
    insertMeta.run('digests', String(dedupedDigests.size));
    insertMeta.run('book_lenses', String(bookLensCount));
    insertMeta.run('chapter_digests', String(chapterDigestCount));
    insertMeta.run('verse_digests', String(verseDigestCount));
    insertMeta.run('zh_translated_books', zhTranslatedBooks.join(','));
    insertMeta.run('zh_translated_chapters', String(zhTranslatedChapters));
    insertMeta.run('zh_translated_entries', String(zhTranslatedEntries));
    insertMeta.run('fts_ready', '1');
    insertMeta.run('built_at', new Date().toISOString());

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    db.close();
    throw err;
  }

  db.exec('VACUUM');
  db.close();

  for (const p of [OUT_DB, `${OUT_DB}-wal`, `${OUT_DB}-shm`]) {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  fs.renameSync(tmpDbPath, OUT_DB);

  const finalMb = (fs.statSync(OUT_DB).size / 1024 / 1024).toFixed(2);
  const rawMb = (totalRawBytes / 1024 / 1024).toFixed(2);
  const gzMb = (totalGzBytes / 1024 / 1024).toFixed(2);
  console.log(
    `[calvin 3/3] Built ${OUT_DB} (${finalMb} MB; JSON ${rawMb} MB -> gzip ${gzMb} MB): ${totalBooks} books, ${totalChapters} chapters, ${totalEntries} entries, ${digests.length} digests, ${zhTranslatedBooks.length} full-ZH books (${zhTranslatedChapters} ch / ${zhTranslatedEntries} entries, with FTS5).`,
  );
}

main();
