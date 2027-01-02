#!/usr/bin/env node
/**
 * Builds the compact offline SQLite database `data/institutes.db` from
 * `data/raw/calvin_institutes.xml` (John Calvin's *Institutes of the Christian Religion*,
 * 1559 4-Book Edition, Henry Beveridge 1845 translation, CCEL ThML XML, Public Domain).
 *
 * Features:
 * - Parses all 4 Books, 80 Chapters, and all sequential numbered sections (1..N),
 *   gracefully normalizing the 3 known CCEL XML digitization quirks (1.7, 2.8, 3.22).
 * - Extracts all canonical inline `<scripRef>` Bible citations into an indexed
 *   two-way reverse lookup table (`institutes_scripture_refs`) so any Bible chapter
 *   or verse surfaces relevant *Institutes* sections in < 1 ms.
 * - Loads optional bilingual Chinese/English digests from `data/institutes_digests/*.json`
 *   and optional 1-to-1 paragraph-aligned unabridged Chinese translations from
 *   `data/institutes_zh/*.json`.
 * - Builds a compact contentless CJK/English FTS5 index (`institutes_fts`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { tokenizeForIndex } from './cjk-tokenizer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW_XML = path.join(ROOT, 'data', 'raw', 'calvin_institutes.xml');
const DIGESTS_DIR = path.join(ROOT, 'data', 'institutes_digests');
const ZH_DIR = path.join(ROOT, 'data', 'institutes_zh');
const OUT_DB = path.join(ROOT, 'data', 'institutes.db');

const BOOK_DEFS = [
  {
    divId: 'iii',
    book: 1,
    roman: 'I',
    titleEn: 'Book First: Of the Knowledge of God the Creator',
    titleZh: '卷一：论认识造物主上帝',
    subtitleEn: 'Scripture, the Trinity, Creation, Humanity, and Divine Providence',
    subtitleZh: '圣经权威、三位一体、创造、人的受造本性与上帝护理',
  },
  {
    divId: 'iv',
    book: 2,
    roman: 'II',
    titleEn: 'Book Second: Of the Knowledge of God the Redeemer in Christ',
    titleZh: '卷二：论在基督里认识救赎主上帝',
    subtitleEn: 'The Fall, Free Will, the Moral Law, Old & New Covenants, and Christ the Mediator',
    subtitleZh: '堕落与原罪、意志受缚、道德律、新旧两约与中保基督',
  },
  {
    divId: 'v',
    book: 3,
    roman: 'III',
    titleEn: 'Book Third: The Mode of Obtaining the Grace of Christ',
    titleZh: '卷三：论领受基督之恩的方式与果效',
    subtitleEn: 'The Holy Spirit, Faith, Repentance, Christian Life, Justification, Prayer, and Election',
    subtitleZh: '圣灵的内在工作、信心、悔改、背十字架、因信称义、祷告与拣选',
  },
  {
    divId: 'vi',
    book: 4,
    roman: 'IV',
    titleEn: 'Book Fourth: Of the External Means — The Church, Sacraments, and Civil Government',
    titleZh: '卷四：论外在蒙恩之道——教会、圣礼与公民政权',
    subtitleEn: 'The True Church, Ministry, Discipline, Baptism, the Lord’s Supper, and Civil Government',
    subtitleZh: '真教会的标记、圣职与纪律、洗礼、圣餐与公民政权',
  },
];

// OSIS book identifiers (from CCEL ThML `<scripRef parsed="|OSIS|ch|v|...">`) -> 66-book USFM IDs
const OSIS_TO_USFM = {
  Gen: 'GEN', Exod: 'EXO', Lev: 'LEV', Num: 'NUM', Deut: 'DEU',
  Josh: 'JOS', Judg: 'JDG', Ruth: 'RUT', '1Sam': '1SA', '2Sam': '2SA',
  '1Kgs': '1KI', '2Kgs': '2KI', '1Chr': '1CH', '2Chr': '2CH',
  Ezra: 'EZR', Neh: 'NEH', Esth: 'EST', Job: 'JOB', Ps: 'PSA',
  Prov: 'PRO', Eccl: 'ECC', Song: 'SNG', Isa: 'ISA', Jer: 'JER',
  Lam: 'LAM', Ezek: 'EZK', Dan: 'DAN', Hos: 'HOS', Joel: 'JOL',
  Amos: 'AMO', Obad: 'OBA', Jonah: 'JON', Mic: 'MIC', Nah: 'NAM',
  Hab: 'HAB', Zeph: 'ZEP', Hag: 'HAG', Zech: 'ZEC', Mal: 'MAL',
  Matt: 'MAT', Mark: 'MRK', Luke: 'LUK', John: 'JHN', Acts: 'ACT',
  Rom: 'ROM', '1Cor': '1CO', '2Cor': '2CO', Gal: 'GAL', Eph: 'EPH',
  Phil: 'PHP', Col: 'COL', '1Thess': '1TH', '2Thess': '2TH',
  '1Tim': '1TI', '2Tim': '2TI', Titus: 'TIT', Phlm: 'PHM', Heb: 'HEB',
  Jas: 'JAS', '1Pet': '1PE', '2Pet': '2PE', '1John': '1JN', '2John': '2JN',
  '3John': '3JN', Jude: 'JUD', Rev: 'REV',
};

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&hellip;/g, '…')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function cleanText(html) {
  return decodeXmlEntities(
    String(html || '')
      .replace(/<note[\s\S]*?<\/note>/gi, ' ')
      .replace(/<pb\b[^>]*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .replace(/\s+([,;:.!?)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .trim();
}

function extractScripRefs(html) {
  const refs = [];
  const seen = new Set();
  for (const m of String(html || '').matchAll(/<scripRef\b([^>]*)>([\s\S]*?)<\/scripRef>/gi)) {
    const attrs = m[1];
    const label = cleanText(m[2]);
    const parsedM = /\bparsed="([^"]+)"/.exec(attrs);
    if (!parsedM) continue;
    for (const seg of parsedM[1].split(';')) {
      const parts = seg.split('|').filter(Boolean);
      if (parts.length < 3) continue;
      const bookId = OSIS_TO_USFM[parts[0]];
      const chapter = Number(parts[1]);
      const verse = Number(parts[2]) || 1;
      if (!bookId || !Number.isFinite(chapter) || chapter <= 0) continue;
      const key = `${bookId}:${chapter}:${verse}`;
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push({
        bookId,
        chapter,
        verse,
        label: label || `${parts[0]} ${chapter}:${verse}`,
      });
    }
  }
  return refs;
}

function cleanChapterTitle(rawTitle) {
  const cleaned = decodeXmlEntities(String(rawTitle || ''))
    .replace(/^CHAPTER\s+\d+\.?\s*[-—–:.]*\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  // Convert shouting ALL-CAPS CCEL headings to clean Title Case while preserving acronyms/Roman numerals
  const isAllCaps = cleaned === cleaned.toUpperCase() && /[A-Z]{4}/.test(cleaned);
  if (!isAllCaps) return cleaned;
  const smallWords = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'nor', 'of', 'on', 'or', 'the', 'to', 'unto', 'upon', 'with', 'without']);
  return cleaned
    .toLowerCase()
    .replace(/(^|[—–\-:;.!?(\s])([a-z]+)/g, (match, sep, word, offset) => {
      if (word === 'god' || word === 'christ' || word === 'lord' || word === 'spirit' || word === 'scripture' || word === 'scriptures' || word === 'church' || word === 'law' || word === 'gospel' || word === 'adam' || word === 'moses' || word === 'paul' || word === 'david' || word === 'israel' || word === 'jews' || word === 'gentiles' || word === 'trinity' || word === 'baptism' || word === 'supper' || word === 'sacrament' || word === 'sacraments') {
        return sep + word[0].toUpperCase() + word.slice(1);
      }
      if (offset === 0 || /[—–:;.!?]\s*$/.test(sep) || !smallWords.has(word)) {
        return sep + word[0].toUpperCase() + word.slice(1);
      }
      return sep + word;
    });
}

function parseInstitutesXml(xmlText) {
  const books = [];
  const div1Map = new Map();
  for (const m of xmlText.matchAll(/<div1\b([^>]*)>([\s\S]*?)<\/div1>/g)) {
    const idM = /\bid="([^"]+)"/.exec(m[1]);
    if (idM) div1Map.set(idM[1], m[2]);
  }

  for (const def of BOOK_DEFS) {
    const bookXml = div1Map.get(def.divId);
    if (!bookXml) throw new Error(`Missing <div1 id="${def.divId}"> in calvin_institutes.xml`);

    const chapters = [];
    for (const d of bookXml.matchAll(/<div2\b([^>]*)>([\s\S]*?)<\/div2>/g)) {
      const titleAttr = (/\btitle="([^"]+)"/.exec(d[1]) || [])[1] || '';
      const chM = /^CHAPTER\s+(\d+)\.?/i.exec(titleAttr.trim());
      if (!chM) continue;
      const chapter = Number(chM[1]);
      const content = d[2].replace(/<note[\s\S]*?<\/note>/gi, '');

      const rawPs = [...content.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)].map((p) => {
        const cls = (/\bclass="([^"]+)"/.exec(p[1]) || [])[1] || '';
        const text = cleanText(p[2]);
        const refs = extractScripRefs(p[2]);
        return { cls, text, refs };
      }).filter((p) => p.text.length > 0);

      // Separate intro outline paragraphs from numbered body sections.
      // Handle CCEL quirks cleanly:
      // - 1.7: outline paragraphs lack class="intro" (contain "Section." and outline 1..5 before body 1..5)
      // - 2.8: outline item "29." lacks class="intro" before body 1..59
      // - 3.22: section 2 is glued onto end of a paragraph ("...is the object of it2. That the proof...")
      const introOverview = [];
      const sectionHeadings = new Map(); // sectionNum -> headingEn
      const bodyPs = [];

      // Find the index of the LAST occurrence of a paragraph starting with "1. " that is followed by body prose
      // (i.e. if "1. " appears twice — once in outline without class="intro" and once in body — start body at the second!)
      let bodyStartIdx = 0;
      const firstBodyCandidateIdxs = [];
      for (let i = 0; i < rawPs.length; i++) {
        if (rawPs[i].cls.startsWith('intro')) continue;
        if (/^1\.\s+/.test(rawPs[i].text)) firstBodyCandidateIdxs.push(i);
      }
      if (firstBodyCandidateIdxs.length >= 2) {
        // E.g. Book 1 Ch 7 where outline 1..5 lacked class="intro"
        bodyStartIdx = firstBodyCandidateIdxs[firstBodyCandidateIdxs.length - 1];
      } else if (firstBodyCandidateIdxs.length === 1) {
        bodyStartIdx = firstBodyCandidateIdxs[0];
      }

      for (let i = 0; i < rawPs.length; i++) {
        const p = rawPs[i];
        const isIntro = p.cls.startsWith('intro') || i < bodyStartIdx;
        if (isIntro) {
          if (p.cls === 'introHead' || /^Sections?\.?$/i.test(p.text)) continue;
          const hm = /^(\d+)\.\s+([\s\S]+)$/.exec(p.text);
          if (hm && Number(hm[1]) <= 65) {
            sectionHeadings.set(Number(hm[1]), hm[2].trim());
          } else if (p.text.length > 20 && p.text !== p.text.toUpperCase()) {
            introOverview.push(p.text);
          }
          continue;
        }

        // Fix CCEL 3.22 glued section 2: "...is the object of it2. That the proof..."
        if (def.book === 3 && chapter === 22 && /object of it2\.\s+That the proof/.test(p.text)) {
          const splitIdx = p.text.indexOf('2. That the proof');
          bodyPs.push({ text: `${p.text.slice(0, splitIdx).trim()}.`, refs: [] });
          bodyPs.push({ text: p.text.slice(splitIdx).trim(), refs: p.refs });
        } else {
          bodyPs.push({ text: p.text, refs: p.refs });
        }
      }

      // Group body paragraphs into sequential numbered sections (1..N)
      const sections = [];
      let current = null;
      for (const bp of bodyPs) {
        const sm = /^(\d+)\.\s+([\s\S]+)$/.exec(bp.text);
        const expectedNext = current ? current.section + 1 : 1;
        if (sm && Number(sm[1]) === expectedNext) {
          if (current) sections.push(current);
          const secNum = Number(sm[1]);
          current = {
            section: secNum,
            headingEn: sectionHeadings.get(secNum) || '',
            paragraphsEn: [bp.text],
            scriptureRefs: [...bp.refs],
          };
        } else {
          if (!current) {
            current = {
              section: 1,
              headingEn: sectionHeadings.get(1) || '',
              paragraphsEn: [],
              scriptureRefs: [],
            };
          }
          current.paragraphsEn.push(bp.text);
          for (const r of bp.refs) {
            if (!current.scriptureRefs.some((x) => x.bookId === r.bookId && x.chapter === r.chapter && x.verse === r.verse)) {
              current.scriptureRefs.push(r);
            }
          }
        }
      }
      if (current) sections.push(current);

      const paragraphCount = sections.reduce((sum, s) => sum + s.paragraphsEn.length, 0);
      const wordCount = sections.reduce(
        (sum, s) => sum + s.paragraphsEn.join(' ').trim().split(/\s+/).filter(Boolean).length,
        0,
      );

      chapters.push({
        book: def.book,
        chapter,
        titleEn: cleanChapterTitle(titleAttr),
        overviewEn: introOverview,
        sections,
        sectionCount: sections.length,
        paragraphCount,
        wordCount,
      });
    }

    chapters.sort((a, b) => a.chapter - b.chapter);
    books.push({
      ...def,
      chapters,
      chapterCount: chapters.length,
      sectionCount: chapters.reduce((s, c) => s + c.sectionCount, 0),
      wordCount: chapters.reduce((s, c) => s + c.wordCount, 0),
    });
  }

  return books;
}

function loadOptionalDigests() {
  const map = new Map(); // "book:chapter:section" -> digest
  if (!fs.existsSync(DIGESTS_DIR)) return map;
  const files = fs.readdirSync(DIGESTS_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(DIGESTS_DIR, file), 'utf8'));
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.digests) ? parsed.digests : [];
      for (const item of list) {
        const book = Number(item?.book);
        const chapter = Number(item?.chapter || 0);
        const section = Number(item?.section || 0);
        if (!Number.isFinite(book) || book < 1 || book > 4 || !item?.summary_zh) continue;
        map.set(`${book}:${chapter}:${section}`, {
          book,
          chapter,
          section,
          title_zh: item.title_zh ? String(item.title_zh).trim() : null,
          summary_zh: String(item.summary_zh).trim(),
          key_quote_zh: item.key_quote_zh ? String(item.key_quote_zh).trim() : null,
          modern_en: item.modern_en ? String(item.modern_en).trim() : null,
        });
      }
    } catch (err) {
      console.warn(`[institutes-digests] Skipping invalid JSON ${file}: ${err.message}`);
    }
  }
  return map;
}

function loadOptionalZhTranslations() {
  const map = new Map(); // "book:chapter" -> { title_zh, sections: Map<secNum, { heading_zh, paragraphs_zh }> }
  if (!fs.existsSync(ZH_DIR)) return map;
  const files = fs.readdirSync(ZH_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(ZH_DIR, file), 'utf8'));
      const chapters = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.chapters) ? parsed.chapters : [];
      for (const ch of chapters) {
        const book = Number(ch?.book ?? parsed?.book);
        const chapter = Number(ch?.chapter);
        if (!Number.isFinite(book) || !Number.isFinite(chapter)) continue;
        const secMap = new Map();
        for (const s of ch.sections || []) {
          const secNum = Number(s?.section);
          if (!Number.isFinite(secNum) || !Array.isArray(s?.paragraphs_zh)) continue;
          secMap.set(secNum, {
            heading_zh: s.heading_zh ? String(s.heading_zh).trim() : null,
            paragraphs_zh: s.paragraphs_zh.map((p) => String(p || '').trim()).filter(Boolean),
          });
        }
        map.set(`${book}:${chapter}`, {
          title_zh: ch.title_zh ? String(ch.title_zh).trim() : null,
          sections: secMap,
        });
      }
    } catch (err) {
      console.warn(`[institutes-zh] Skipping invalid JSON ${file}: ${err.message}`);
    }
  }
  return map;
}

function main() {
  if (!fs.existsSync(RAW_XML)) {
    throw new Error(`Missing ${RAW_XML}. Run "npm run data:download" first.`);
  }

  console.log('[institutes 1/3] Parsing calvin_institutes.xml (1559 / Beveridge 1845)...');
  const xmlText = fs.readFileSync(RAW_XML, 'utf8');
  const books = parseInstitutesXml(xmlText);
  const digestMap = loadOptionalDigests();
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

    CREATE TABLE institutes_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE institutes_books (
      book INTEGER PRIMARY KEY,
      roman TEXT NOT NULL,
      title_en TEXT NOT NULL,
      title_zh TEXT NOT NULL,
      subtitle_en TEXT NOT NULL,
      subtitle_zh TEXT NOT NULL,
      chapter_count INTEGER NOT NULL,
      section_count INTEGER NOT NULL,
      word_count INTEGER NOT NULL,
      summary_zh TEXT,
      key_quote_zh TEXT,
      modern_en TEXT
    );

    CREATE TABLE institutes_chapters (
      book INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      title_en TEXT NOT NULL,
      title_zh TEXT,
      section_count INTEGER NOT NULL,
      paragraph_count INTEGER NOT NULL,
      word_count INTEGER NOT NULL,
      has_zh_translation INTEGER NOT NULL DEFAULT 0,
      payload_gz BLOB NOT NULL,
      PRIMARY KEY (book, chapter)
    );

    CREATE TABLE institutes_digests (
      book INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      section INTEGER NOT NULL,
      title_zh TEXT,
      summary_zh TEXT NOT NULL,
      key_quote_zh TEXT,
      modern_en TEXT,
      PRIMARY KEY (book, chapter, section)
    );

    CREATE TABLE institutes_scripture_refs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bible_book_id TEXT NOT NULL,
      bible_chapter INTEGER NOT NULL,
      bible_verse INTEGER NOT NULL,
      inst_book INTEGER NOT NULL,
      inst_chapter INTEGER NOT NULL,
      inst_section INTEGER NOT NULL,
      ref_label TEXT NOT NULL
    );

    CREATE INDEX idx_inst_bible_ch ON institutes_scripture_refs (bible_book_id, bible_chapter, bible_verse);
    CREATE INDEX idx_inst_target ON institutes_scripture_refs (inst_book, inst_chapter, inst_section);

    CREATE VIRTUAL TABLE institutes_fts USING fts5(
      title_tokens,
      summary_tokens,
      body_tokens,
      content='',
      tokenize = 'unicode61'
    );

    CREATE TABLE institutes_fts_map (
      rowid INTEGER PRIMARY KEY,
      book INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      section INTEGER NOT NULL
    );
  `);

  const insertBook = db.prepare(`
    INSERT INTO institutes_books (book, roman, title_en, title_zh, subtitle_en, subtitle_zh, chapter_count, section_count, word_count, summary_zh, key_quote_zh, modern_en)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertChapter = db.prepare(`
    INSERT INTO institutes_chapters (book, chapter, title_en, title_zh, section_count, paragraph_count, word_count, has_zh_translation, payload_gz)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertDigest = db.prepare(`
    INSERT OR REPLACE INTO institutes_digests (book, chapter, section, title_zh, summary_zh, key_quote_zh, modern_en)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertRef = db.prepare(`
    INSERT INTO institutes_scripture_refs (bible_book_id, bible_chapter, bible_verse, inst_book, inst_chapter, inst_section, ref_label)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertFtsMap = db.prepare(`INSERT INTO institutes_fts_map (rowid, book, chapter, section) VALUES (?, ?, ?, ?)`);
  const insertFts = db.prepare(`INSERT INTO institutes_fts (rowid, title_tokens, summary_tokens, body_tokens) VALUES (?, ?, ?, ?)`);
  const insertMeta = db.prepare(`INSERT OR REPLACE INTO institutes_meta (key, value) VALUES (?, ?)`);

  console.log('[institutes 2/3] Compressing 4 Books / 80 Chapters & building Scripture cross-ref + FTS5 indexes...');
  let totalChapters = 0;
  let totalSections = 0;
  let totalParas = 0;
  let totalWords = 0;
  let totalRefs = 0;
  let zhChapters = 0;
  let ftsRowId = 1;
  const globalRefSeen = new Set();

  db.exec('BEGIN');
  try {
    for (const d of digestMap.values()) {
      insertDigest.run(d.book, d.chapter, d.section, d.title_zh, d.summary_zh, d.key_quote_zh, d.modern_en);
    }

    for (const b of books) {
      const bookDigest = digestMap.get(`${b.book}:0:0`) || null;
      insertBook.run(
        b.book,
        b.roman,
        b.titleEn,
        b.titleZh,
        b.subtitleEn,
        b.subtitleZh,
        b.chapterCount,
        b.sectionCount,
        b.wordCount,
        bookDigest?.summary_zh || null,
        bookDigest?.key_quote_zh || null,
        bookDigest?.modern_en || null,
      );

      for (const ch of b.chapters) {
        totalChapters++;
        totalSections += ch.sectionCount;
        totalParas += ch.paragraphCount;
        totalWords += ch.wordCount;

        const chDigest = digestMap.get(`${b.book}:${ch.chapter}:0`) || null;
        const chZh = zhMap.get(`${b.book}:${ch.chapter}`) || null;
        const titleZh = chDigest?.title_zh || chZh?.title_zh || null;

        let translatedSections = 0;
        const hydratedSections = ch.sections.map((s) => {
          const sDigest = digestMap.get(`${b.book}:${ch.chapter}:${s.section}`) || null;
          const sZh = chZh?.sections?.get(s.section) || null;
          const hasZh = Boolean(sZh && sZh.paragraphs_zh.length === s.paragraphsEn.length);
          if (hasZh) translatedSections++;

          for (const ref of s.scriptureRefs) {
            const rk = `${ref.bookId}:${ref.chapter}:${ref.verse}:${b.book}:${ch.chapter}:${s.section}`;
            if (!globalRefSeen.has(rk)) {
              globalRefSeen.add(rk);
              insertRef.run(ref.bookId, ref.chapter, ref.verse, b.book, ch.chapter, s.section, ref.label);
              totalRefs++;
            }
          }

          return {
            section: s.section,
            headingEn: s.headingEn,
            headingZh: sZh?.heading_zh || sDigest?.title_zh || null,
            paragraphsEn: s.paragraphsEn,
            paragraphsZh: hasZh ? sZh.paragraphs_zh : null,
            scriptureRefs: s.scriptureRefs,
            digest: sDigest
              ? {
                  summary_zh: sDigest.summary_zh,
                  key_quote_zh: sDigest.key_quote_zh,
                  modern_en: sDigest.modern_en,
                }
              : null,
          };
        });

        const hasFullZh = hydratedSections.length > 0 && translatedSections === hydratedSections.length;
        if (hasFullZh) zhChapters++;

        const payload = {
          book: b.book,
          roman: b.roman,
          chapter: ch.chapter,
          titleEn: ch.titleEn,
          titleZh,
          overviewEn: ch.overviewEn,
          chapterDigest: chDigest
            ? {
                title_zh: chDigest.title_zh,
                summary_zh: chDigest.summary_zh,
                key_quote_zh: chDigest.key_quote_zh,
                modern_en: chDigest.modern_en,
              }
            : null,
          hasZhTranslation: hasFullZh,
          sections: hydratedSections,
        };

        const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 9 });
        insertChapter.run(
          b.book,
          ch.chapter,
          ch.titleEn,
          titleZh,
          ch.sectionCount,
          ch.paragraphCount,
          ch.wordCount,
          hasFullZh ? 1 : 0,
          gz,
        );

        // Index chapter-level entry in FTS5
        const chRid = ftsRowId++;
        insertFtsMap.run(chRid, b.book, ch.chapter, 0);
        insertFts.run(
          chRid,
          tokenizeForIndex([titleZh || '', ch.titleEn, b.titleZh].join(' ')),
          tokenizeForIndex([chDigest?.summary_zh || '', chDigest?.key_quote_zh || '', chDigest?.modern_en || ''].join(' ')),
          tokenizeForIndex(ch.overviewEn.join(' ')),
        );

        // Index each section in FTS5 (heading + digest + translated Chinese body if present)
        for (const s of hydratedSections) {
          const sRid = ftsRowId++;
          insertFtsMap.run(sRid, b.book, ch.chapter, s.section);
          insertFts.run(
            sRid,
            tokenizeForIndex([s.headingZh || '', s.headingEn, titleZh || ''].join(' ')),
            tokenizeForIndex([s.digest?.summary_zh || '', s.digest?.key_quote_zh || '', s.digest?.modern_en || ''].join(' ')),
            tokenizeForIndex(s.paragraphsZh ? s.paragraphsZh.join(' ') : s.paragraphsEn.join(' ').slice(0, 600)),
          );
        }
      }
    }

    const digestStats = {
      bookDigests: [...digestMap.values()].filter((d) => d.chapter === 0 && d.section === 0).length,
      chapterDigests: [...digestMap.values()].filter((d) => d.chapter > 0 && d.section === 0).length,
      sectionDigests: [...digestMap.values()].filter((d) => d.section > 0).length,
    };

    insertMeta.run('edition', "John Calvin's Institutes of the Christian Religion (1559 Edition, trans. Henry Beveridge 1845, Public Domain)");
    insertMeta.run('books', String(books.length));
    insertMeta.run('chapters', String(totalChapters));
    insertMeta.run('sections', String(totalSections));
    insertMeta.run('paragraphs', String(totalParas));
    insertMeta.run('words', String(totalWords));
    insertMeta.run('scripture_refs', String(totalRefs));
    insertMeta.run('digests', String(digestMap.size));
    insertMeta.run('book_digests', String(digestStats.bookDigests));
    insertMeta.run('chapter_digests', String(digestStats.chapterDigests));
    insertMeta.run('section_digests', String(digestStats.sectionDigests));
    insertMeta.run('zh_translated_chapters', String(zhChapters));
    insertMeta.run('fts_ready', '1');
    insertMeta.run('built_at', new Date().toISOString());

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.close();
  }

  fs.renameSync(tmpDbPath, OUT_DB);
  const sizeMb = (fs.statSync(OUT_DB).size / 1024 / 1024).toFixed(2);
  console.log(
    `[institutes 3/3] Built ${OUT_DB} (${sizeMb} MB): ${books.length} books, ${totalChapters} chapters, ${totalSections} sections, ${totalParas} paras, ${totalWords} words, ${totalRefs} Bible cross-refs, ${digestMap.size} digests, ${zhChapters}/80 full ZH chapters (with FTS5).`,
  );
}

main();
