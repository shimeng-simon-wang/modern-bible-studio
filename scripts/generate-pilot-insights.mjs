#!/usr/bin/env node
/**
 * Generates curated bilingual Book Introductions, Chapter Summaries, Spoken Audio Briefings,
 * and Modern Clarity Notes (CUV 1919 vs cmncbs 2022 + BSB) for the 5 pilot books:
 *   RUT (Ruth), LUK (Luke), JHN (John), ROM (Romans), PSA (Psalms)
 *
 * Uses `gemini-helium` with strict JSON Schema output grounded directly in the exact
 * cmncbs + BSB + CUV verses + Tyndale Open Study Notes from data/bible.db.
 * Resumable and idempotent: writes progress incrementally to data/pilot_insights.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');
const OUT_PATH = path.join(ROOT, 'data', 'pilot_insights.json');
const MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-helium';
const CONCURRENCY = Number(process.env.INSIGHTS_CONCURRENCY || 8);

const PILOT_BOOK_IDS = ['RUT', 'LUK', 'JHN', 'ROM', 'PSA'];

const BOOK_INTRO_SCHEMA = {
  type: 'object',
  properties: {
    big_idea_zh: { type: 'string', description: 'One memorable sentence summarizing the book in modern Simplified Chinese.' },
    big_idea_en: { type: 'string', description: 'One memorable sentence summarizing the book in clear modern English.' },
    author_date_zh: { type: 'string' },
    author_date_en: { type: 'string' },
    setting_zh: { type: 'string', description: 'Historical & cultural backdrop (2-3 sentences).' },
    setting_en: { type: 'string', description: 'Historical & cultural backdrop (2-3 sentences).' },
    literary_guide_zh: { type: 'string', description: 'How to read this book well (genre, structure, reading tips).' },
    literary_guide_en: { type: 'string', description: 'How to read this book well (genre, structure, reading tips).' },
    why_modern_helps_zh: { type: 'string', description: 'Warm, respectful explanation of why reading this book in cmncbs + BSB adds clarity alongside 1919 CUV.' },
    why_modern_helps_en: { type: 'string', description: 'Warm, respectful explanation of why reading this book in cmncbs + BSB adds clarity alongside 1919 CUV.' },
    outline: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          range: { type: 'string' },
          title_zh: { type: 'string' },
          title_en: { type: 'string' },
        },
        required: ['range', 'title_zh', 'title_en'],
      },
    },
    themes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          zh: { type: 'string' },
          en: { type: 'string' },
        },
        required: ['zh', 'en'],
      },
    },
  },
  required: [
    'big_idea_zh', 'big_idea_en',
    'author_date_zh', 'author_date_en',
    'setting_zh', 'setting_en',
    'literary_guide_zh', 'literary_guide_en',
    'why_modern_helps_zh', 'why_modern_helps_en',
    'outline', 'themes',
  ],
};

const CHAPTER_INSIGHT_SCHEMA = {
  type: 'object',
  properties: {
    title_zh: { type: 'string', description: 'Crisp 4-10 char modern Chinese chapter title.' },
    title_en: { type: 'string', description: 'Crisp 3-8 word English chapter title.' },
    summary_zh: { type: 'string', description: '2-3 clear sentences summarizing this chapter in contemporary Chinese.' },
    summary_en: { type: 'string', description: '2-3 clear sentences summarizing this chapter in modern English.' },
    context_zh: { type: 'string', description: '1-2 sentences orienting where we are in the book and who is speaking.' },
    context_en: { type: 'string', description: '1-2 sentences orienting where we are in the book and who is speaking.' },
    key_verse_ref: { type: 'string', description: 'Verse number or range (e.g. "16" or "16-17").' },
    key_verse_note_zh: { type: 'string' },
    key_verse_note_en: { type: 'string' },
    briefing_intro_zh: { type: 'string', description: 'Warm 20-second spoken Chinese introduction (~65-95 chars) ready to read aloud before the chapter.' },
    briefing_intro_en: { type: 'string', description: 'Warm 20-second spoken English introduction (~35-55 words) ready to read aloud before the chapter.' },
    briefing_takeaway_zh: { type: 'string', description: 'Warm 15-second spoken Chinese takeaway (~45-70 chars) after listening to the chapter.' },
    briefing_takeaway_en: { type: 'string', description: 'Warm 15-second spoken English takeaway (~25-40 words) after listening to the chapter.' },
    clarity_notes: {
      type: 'array',
      description: '1 to 2 verses in this chapter where cmncbs + BSB illuminate archaic or opaque 1919 CUV wording. Quote EXACT substrings from the provided verses.',
      items: {
        type: 'object',
        properties: {
          verse_ref: { type: 'string' },
          verse_start: { type: 'integer' },
          cuv_phrase: { type: 'string', description: 'Exact short phrase from the CUV verse provided.' },
          modern_phrase: { type: 'string', description: 'Exact corresponding phrase from the cmncbs verse provided.' },
          bsb_phrase: { type: 'string', description: 'Exact corresponding phrase from the BSB verse provided.' },
          original_term: { type: 'string', description: 'Brief Hebrew/Greek concept or word behind this phrase (e.g., "חֶסֶד (chesed) — covenant loyalty").' },
          explanation_zh: { type: 'string', description: '1-2 respectful sentences explaining why the modern rendering is clearer than 1919 CUV.' },
          explanation_en: { type: 'string', description: '1-2 respectful sentences explaining why the modern rendering is clearer than 1919 CUV.' },
        },
        required: ['verse_ref', 'verse_start', 'cuv_phrase', 'modern_phrase', 'bsb_phrase', 'original_term', 'explanation_zh', 'explanation_en'],
      },
    },
  },
  required: [
    'title_zh', 'title_en', 'summary_zh', 'summary_en',
    'context_zh', 'context_en', 'key_verse_ref',
    'key_verse_note_zh', 'key_verse_note_en',
    'briefing_intro_zh', 'briefing_intro_en',
    'briefing_takeaway_zh', 'briefing_takeaway_en',
    'clarity_notes',
  ],
};

function loadExisting() {
  if (fs.existsSync(OUT_PATH)) {
    return JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
  }
  return {
    version: 1,
    model: MODEL,
    pilot_books: PILOT_BOOK_IDS,
    books: {},
    chapters: {},
  };
}

function saveProgress(data) {
  const tmp = `${OUT_PATH}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, OUT_PATH);
}

async function callJsonWithRetry(ai, prompt, schema, label, retries = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });
      const parsed = JSON.parse(interaction.output_text);
      return parsed;
    } catch (err) {
      lastErr = err;
      const waitMs = 1200 * attempt;
      console.warn(`[retry ${attempt}/${retries}] ${label}: ${err.message || err}`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required.');
  }

  const ai = new GoogleGenAI({});
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const data = loadExisting();
  data.model = MODEL;

  const onlyArg = process.argv.find((a) => a.startsWith('--books='));
  const targetBooks = onlyArg
    ? onlyArg.slice('--books='.length).split(',').map((s) => s.trim().toUpperCase())
    : PILOT_BOOK_IDS;

  // 1. Generate Book Introductions
  for (const bookId of targetBooks) {
    if (data.books[bookId]) {
      console.log(`[skip book] ${bookId}`);
      continue;
    }
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
    if (!book) continue;
    const tyndaleSnippet = (book.tyndale_intro || '').slice(0, 3500);
    const prompt = `You are a thoughtful, orthodox, denomination-neutral bilingual biblical scholar writing for Modern Bible Studio (which pairs Biblica Open Chinese Contemporary Bible cmncbs with the Berean Standard Bible BSB, alongside CUV 1919 as a respected cross-reference).

Write a crisp, warm, scholarly bilingual Book Introduction for:
- Book: ${book.name_en} (${book.name_zh_hans} / ${book.name_zh_hant}), ${book.chapter_count} chapters, Genre: ${book.genre_en} (${book.genre_zh}).

Scholarly reference (Tyndale Open Study Notes):
${tyndaleSnippet}

Requirements:
- Keep Chinese natural, literary yet modern (matching cmncbs tone).
- Be respectful of CUV (1919) while honestly explaining how cmncbs + BSB clarify structure, poetry, or rhetoric in this book.
- Provide 3-6 concise outline sections and 3-5 core themes.`;

    console.log(`[book] Generating intro for ${bookId} (${book.name_en})...`);
    data.books[bookId] = await callJsonWithRetry(ai, prompt, BOOK_INTRO_SCHEMA, `book:${bookId}`);
    saveProgress(data);
  }

  // 2. Build chapter task list
  const chapterTasks = [];
  for (const bookId of targetBooks) {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
    if (!book) continue;
    for (let ch = 1; ch <= book.chapter_count; ch++) {
      const key = `${bookId}:${ch}`;
      if (!data.chapters[key]) {
        chapterTasks.push({ book, chapter: ch, key });
      }
    }
  }

  console.log(`[chapters] ${chapterTasks.length} chapters to generate (concurrency=${CONCURRENCY}, model=${MODEL})...`);

  const getVerses = db.prepare(
    'SELECT translation, verse_start, verse_label, text FROM verses WHERE book_id = ? AND chapter = ? ORDER BY verse_start',
  );
  const getTyndale = db.prepare(
    "SELECT verse, note FROM study_notes WHERE source = 'tyndale' AND book_id = ? AND chapter = ? ORDER BY verse LIMIT 15",
  );

  let completed = 0;
  let dirtyCount = 0;

  await runPool(chapterTasks, CONCURRENCY, async ({ book, chapter, key }) => {
    const rows = getVerses.all(book.id, chapter);
    const byTr = { cmncbs: [], bsb: [], cuv: [] };
    for (const r of rows) {
      if (byTr[r.translation]) {
        byTr[r.translation].push(`[${r.verse_label}] ${r.text}`);
      }
    }
    const tyndaleNotes = getTyndale
      .all(book.id, chapter)
      .map((n) => `v.${n.verse}: ${n.note}`)
      .join('\n')
      .slice(0, 1800);

    // Truncate extremely long chapters (e.g. Psalm 119) gently to stay snappy
    const cmncbsText = byTr.cmncbs.join('\n').slice(0, 5500);
    const bsbText = byTr.bsb.join('\n').slice(0, 5500);
    const cuvText = byTr.cuv.join('\n').slice(0, 5500);

    const prompt = `You are a bilingual biblical scholar writing concise, trustworthy study briefs for Modern Bible Studio (${book.name_en} / ${book.name_zh_hans} Chapter ${chapter}).

Exact chapter texts:
--- cmncbs (Modern Chinese 2022) ---
${cmncbsText}

--- BSB (Berean Standard Bible) ---
${bsbText}

--- CUV (和合本 1919) ---
${cuvText}

--- Tyndale Open Study Notes (reference) ---
${tyndaleNotes || '(none)'}

Requirements:
1. Ground EVERYTHING strictly in the texts above—never invent events or misquote verses.
2. Write warm, clear, concise bilingual summaries and 20-second spoken audio briefing scripts (natural for TTS, no bullet symbols or markdown).
3. In clarity_notes, pick 1 to 2 standout verses in THIS chapter where 1919 CUV uses archaic grammar, outdated vocabulary, or opaque idioms that cmncbs + BSB make dramatically clearer. Quote EXACT phrases verbatim from the CUV, cmncbs, and BSB lines above, include the underlying Hebrew/Greek term or concept, and explain respectfully why the modern wording illuminates the original intent.`;

    const result = await callJsonWithRetry(ai, prompt, CHAPTER_INSIGHT_SCHEMA, key);
    data.chapters[key] = result;
    completed++;
    dirtyCount++;

    if (dirtyCount >= 6 || completed === chapterTasks.length) {
      dirtyCount = 0;
      saveProgress(data);
      console.log(`[progress] ${completed}/${chapterTasks.length} chapters saved (latest: ${key} — ${result.title_zh})`);
    }
  });

  saveProgress(data);
  db.close();
  console.log(`Done! Saved ${Object.keys(data.books).length} book intros and ${Object.keys(data.chapters).length} chapter insights to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
