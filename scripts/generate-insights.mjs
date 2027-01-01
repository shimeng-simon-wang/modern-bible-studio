#!/usr/bin/env node
/**
 * Generates curated bilingual Book Introductions, Chapter Summaries, Spoken Audio Briefings,
 * and Modern Clarity Notes (CUV 1919 vs cmncbs 2022 + BSB) for any subset or ALL 66 books
 * (1,189 chapters) into per-book Git-friendly JSON files under data/insights/<BOOK_ID>.json.
 *
 * Cost-Safe Defaults (Permanent Cost-Control Policy):
 *  - Default model: `gemini-3.5-flash-lite` (thinking_level="minimal", $0.30/$2.50 Std, 50% off Flex)
 *  - Default tier: `flex` (50% discount for offline bulk generation)
 *  - Gemini 4 / `gemini-helium` automatically enforces `thinking_level: "low"` unless explicitly overridden
 *  - Built-in `--dry-run`, `--sample <N>` calibration report, live token (in/out/thinking) + USD logging,
 *    and hard `--max-usd` budget cap (default $5.00).
 *
 * Safe Workflow:
 *   node --no-warnings scripts/generate-insights.mjs --books=GEN,EXO --dry-run
 *   node --no-warnings scripts/generate-insights.mjs --books=GEN,EXO --sample 5
 *   node --no-warnings scripts/generate-insights.mjs --all --tier=flex --max-usd 5.00
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GoogleGenAI } from '@google/genai';
import {
  CostTracker,
  DEFAULT_BULK_TEXT_MODEL,
  DEFAULT_MAX_USD,
  computeUsdCost,
  extractUsageTokens,
  parsePositiveFloatFlag,
  parsePositiveIntFlag,
  readFlagValue,
  resolveSafeThinkingLevel,
} from './cost-guard.mjs';
import {
  INSIGHTS_DIR,
  loadBookInsights,
  migrateLegacyPilotInsights,
  saveBookInsights,
} from './insights-loader.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');

export const PILOT_BOOK_IDS = ['RUT', 'LUK', 'JHN', 'ROM', 'PSA'];

export const BOOK_INTRO_SCHEMA = {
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

export const CHAPTER_INSIGHT_SCHEMA = {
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

export function parseInsightsArgs(argv = process.argv.slice(2), defaultAll = true) {
  const allFlag = argv.includes('--all');
  const onlyArg = readFlagValue(argv, '--books');
  const model = readFlagValue(argv, '--model') || process.env.GEMINI_TEXT_MODEL || DEFAULT_BULK_TEXT_MODEL;
  const requestedThinking = readFlagValue(argv, '--thinking-level') || process.env.GEMINI_THINKING_LEVEL || null;
  const { level: thinkingLevel, warning: thinkingWarning } = resolveSafeThinkingLevel(model, requestedThinking);
  const rawTier = (readFlagValue(argv, '--tier') || 'flex').toLowerCase();
  const tier = rawTier === 'standard' ? 'standard' : 'flex';
  const concurrency = parsePositiveIntFlag(
    argv,
    '--concurrency',
    Number(process.env.INSIGHTS_CONCURRENCY || 16),
  );
  const sample = parsePositiveIntFlag(argv, '--sample', null);
  const maxUsd = parsePositiveFloatFlag(argv, '--max-usd', DEFAULT_MAX_USD);
  const dryRun = argv.includes('--dry-run');

  return {
    all: allFlag || (!onlyArg && defaultAll),
    books: onlyArg
      ? onlyArg
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : null,
    concurrency,
    model,
    thinkingLevel,
    thinkingWarning,
    tier,
    sample,
    maxUsd,
    dryRun,
  };
}

/**
 * Builds an Interactions API request with explicit generation_config.thinking_level
 * so Gemini 4 / Helium models can never silently default to thinking_level="high".
 */
export function buildInsightInteractionRequest({
  model,
  thinkingLevel,
  tier = 'flex',
  prompt,
  schema,
}) {
  const { level } = resolveSafeThinkingLevel(model, thinkingLevel);
  const req = {
    model,
    input: prompt,
    store: false,
    generation_config: {
      thinking_level: level,
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
  };
  if (tier === 'flex') {
    req.service_tier = 'flex';
  }
  return req;
}

function estimatePreflightUsd({ missingIntros, missingChapters, model, tier, thinkingLevel }) {
  // Empirical averages per book intro / chapter prompt+JSON response
  const thinkingMult =
    thinkingLevel === 'minimal'
      ? 0.05
      : thinkingLevel === 'low'
        ? 0.45
        : thinkingLevel === 'medium'
          ? 1.2
          : 2.7;
  const estInputTokens = missingIntros * 1400 + missingChapters * 3400;
  const estOutputTokens = missingIntros * 750 + missingChapters * 1150;
  const estThinkingTokens = Math.round(estOutputTokens * thinkingMult);
  const estUsd = computeUsdCost({
    model,
    tier,
    inputTokens: estInputTokens,
    outputTokens: estOutputTokens,
    thinkingTokens: estThinkingTokens,
  });
  return { estInputTokens, estOutputTokens, estThinkingTokens, estUsd };
}

async function callJsonWithRetry(ai, { model, thinkingLevel, tier, prompt, schema, label, retries = 5 }) {
  let lastErr;
  const req = buildInsightInteractionRequest({ model, thinkingLevel, tier, prompt, schema });
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const interaction = await ai.interactions.create(req);
      const text = interaction.output_text;
      if (!text) throw new Error('Empty output_text from model');
      const parsed = JSON.parse(text);
      const usage = extractUsageTokens(interaction, {
        inputTokens: Math.ceil(prompt.length * 0.6),
        outputTokens: Math.ceil(text.length * 0.6),
        thinkingTokens: 0,
      });
      return { parsed, usage };
    } catch (err) {
      lastErr = err;
      const backoffMs = Math.min(20000, 1000 * Math.pow(1.8, attempt) + Math.random() * 600);
      console.warn(`[retry ${attempt}/${retries}] ${label}: ${err.message || err} (wait ${Math.round(backoffMs)}ms)`);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, shouldStop, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      if (shouldStop()) return;
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

export async function runGenerateInsights({ argv = process.argv.slice(2), defaultAll = true } = {}) {
  const opts = parseInsightsArgs(argv, defaultAll);
  if (opts.thinkingWarning) {
    console.warn(`[cost-guard] ${opts.thinkingWarning}`);
  }
  if (!opts.dryRun && !process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required.');
  }

  // Migrate legacy pilot_insights.json into data/insights/<BOOK_ID>.json first (idempotent)
  const migrated = migrateLegacyPilotInsights();
  if (migrated.migratedBooks > 0 || migrated.migratedChapters > 0) {
    console.log(
      `[migrate] Preserved ${migrated.migratedBooks} book intros and ${migrated.migratedChapters} chapters from data/pilot_insights.json -> data/insights/`,
    );
  }

  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const allDbBooks = db.prepare('SELECT * FROM books ORDER BY book_order').all();
  const dbBookMap = new Map(allDbBooks.map((b) => [b.id, b]));

  const targetBookIds = opts.books
    ? opts.books.filter((id) => dbBookMap.has(id))
    : opts.all
      ? allDbBooks.map((b) => b.id)
      : PILOT_BOOK_IDS;

  // Load or initialize per-book state in memory
  const bookStates = new Map();
  for (const bookId of targetBookIds) {
    const existing = loadBookInsights(bookId) || {
      version: 2,
      book_id: bookId,
      model: opts.model,
      intro: null,
      chapters: {},
    };
    bookStates.set(bookId, existing);
  }

  const allBookIntroTasks = targetBookIds
    .filter((id) => !bookStates.get(id).intro)
    .map((id) => dbBookMap.get(id));

  const allChapterTasks = [];
  for (const bookId of targetBookIds) {
    const book = dbBookMap.get(bookId);
    const state = bookStates.get(bookId);
    for (let ch = 1; ch <= book.chapter_count; ch++) {
      if (!state.chapters[String(ch)]) {
        allChapterTasks.push({ book, chapter: ch, key: `${bookId}:${ch}` });
      }
    }
  }

  const totalPendingAll = allBookIntroTasks.length + allChapterTasks.length;

  // Apply --sample <N> calibration limit across pending intros + chapters
  let bookIntroTasks = allBookIntroTasks;
  let chapterTasks = allChapterTasks;
  if (opts.sample != null) {
    bookIntroTasks = allBookIntroTasks.slice(0, opts.sample);
    const remainingForChapters = Math.max(0, opts.sample - bookIntroTasks.length);
    chapterTasks = allChapterTasks.slice(0, remainingForChapters);
  }

  const fullEst = estimatePreflightUsd({
    missingIntros: allBookIntroTasks.length,
    missingChapters: allChapterTasks.length,
    model: opts.model,
    tier: opts.tier,
    thinkingLevel: opts.thinkingLevel,
  });
  const runEst = estimatePreflightUsd({
    missingIntros: bookIntroTasks.length,
    missingChapters: chapterTasks.length,
    model: opts.model,
    tier: opts.tier,
    thinkingLevel: opts.thinkingLevel,
  });

  console.log(
    `[plan] Target books: ${targetBookIds.length} | Missing intros: ${allBookIntroTasks.length} | Missing chapters: ${allChapterTasks.length}` +
      (opts.sample != null ? ` | SAMPLE MODE: running ${bookIntroTasks.length + chapterTasks.length} items` : ''),
  );
  console.log(
    `[plan] model=${opts.model} | thinking_level=${opts.thinkingLevel} | tier=${opts.tier} | concurrency=${opts.concurrency} | max-usd=$${opts.maxUsd.toFixed(2)}`,
  );
  console.log(
    `[estimate] This run: ~$${runEst.estUsd.toFixed(4)} USD (full pending ${totalPendingAll} calls: ~$${fullEst.estUsd.toFixed(2)} USD)`,
  );

  if (opts.dryRun || bookIntroTasks.length + chapterTasks.length === 0) {
    db.close();
    return {
      targetBooks: targetBookIds.length,
      missingIntros: allBookIntroTasks.length,
      missingChapters: allChapterTasks.length,
      estUsd: runEst.estUsd,
      fullEstUsd: fullEst.estUsd,
    };
  }

  if (runEst.estUsd > opts.maxUsd) {
    db.close();
    throw new Error(
      `[cost-guard] Projected run cost (~$${runEst.estUsd.toFixed(2)}) exceeds --max-usd=$${opts.maxUsd.toFixed(2)}. ` +
        `Run a 3-5 item calibration first (--sample 5) or raise --max-usd explicitly after review.`,
    );
  }

  const tracker = new CostTracker({
    model: opts.model,
    tier: opts.tier,
    maxUsd: opts.maxUsd,
    thinkingLevel: opts.thinkingLevel,
  });

  const ai = new GoogleGenAI({});

  // 1. Generate missing Book Introductions concurrently
  let doneBooks = 0;
  await runPool(
    bookIntroTasks,
    opts.concurrency,
    () => tracker.isOverBudget(),
    async (book) => {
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

      const { parsed: intro, usage } = await callJsonWithRetry(ai, {
        model: opts.model,
        thinkingLevel: opts.thinkingLevel,
        tier: opts.tier,
        prompt,
        schema: BOOK_INTRO_SCHEMA,
        label: `book:${book.id}`,
      });
      tracker.record(usage);

      const state = bookStates.get(book.id);
      state.intro = intro;
      state.model = opts.model;
      saveBookInsights(book.id, state);
      doneBooks++;
      console.log(
        `[book ${doneBooks}/${bookIntroTasks.length}] Saved intro for ${book.id} (${book.name_zh_hans}) | ${tracker.formatLiveStats()}`,
      );
    },
  );

  // 2. Generate missing Chapter Insights concurrently, saving per-book incrementally
  const getVerses = db.prepare(
    'SELECT translation, verse_start, verse_label, text FROM verses WHERE book_id = ? AND chapter = ? ORDER BY verse_start',
  );
  const getTyndale = db.prepare(
    "SELECT verse, note FROM study_notes WHERE source = 'tyndale' AND book_id = ? AND chapter = ? ORDER BY verse LIMIT 15",
  );

  const bookDirty = new Map();
  let completed = 0;
  const startedAt = Date.now();

  await runPool(
    chapterTasks,
    opts.concurrency,
    () => tracker.isOverBudget(),
    async ({ book, chapter, key }) => {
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

      const cmncbsText = byTr.cmncbs.join('\n').slice(0, 6500);
      const bsbText = byTr.bsb.join('\n').slice(0, 6500);
      const cuvText = byTr.cuv.join('\n').slice(0, 6500);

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

      const { parsed: result, usage } = await callJsonWithRetry(ai, {
        model: opts.model,
        thinkingLevel: opts.thinkingLevel,
        tier: opts.tier,
        prompt,
        schema: CHAPTER_INSIGHT_SCHEMA,
        label: key,
      });
      tracker.record(usage);

      if (!Array.isArray(result.clarity_notes)) {
        result.clarity_notes = [];
      }

      const state = bookStates.get(book.id);
      state.chapters[String(chapter)] = result;
      state.model = opts.model;

      completed++;
      const dirty = (bookDirty.get(book.id) || 0) + 1;
      const isBookComplete = Object.keys(state.chapters).length >= book.chapter_count;
      if (dirty >= 4 || isBookComplete || opts.sample != null) {
        bookDirty.set(book.id, 0);
        saveBookInsights(book.id, state);
      } else {
        bookDirty.set(book.id, dirty);
      }

      if (completed % 10 === 0 || completed === chapterTasks.length || opts.sample != null) {
        const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const rate = (completed / elapsedSec).toFixed(1);
        const etaSec = Math.round((chapterTasks.length - completed) / Math.max(0.1, completed / elapsedSec));
        console.log(
          `[progress] ${completed}/${chapterTasks.length} chapters (${rate}/s, ETA ~${etaSec}s) — ${key} (${result.title_zh}) | ${tracker.formatLiveStats()}`,
        );
      }
    },
  );

  // Final flush for any remaining dirty books (ensuring zero progress lost on budget cap stop)
  for (const [bookId, dirty] of bookDirty.entries()) {
    if (dirty > 0) {
      saveBookInsights(bookId, bookStates.get(bookId));
    }
  }

  db.close();

  if (tracker.isOverBudget()) {
    console.warn(
      `[cost-guard] HARD STOP: cumulative spend ($${tracker.totalUsd.toFixed(4)}) reached --max-usd=$${opts.maxUsd.toFixed(2)}. All completed work was flushed cleanly to data/insights/.`,
    );
  }

  if (opts.sample != null) {
    console.log('\n' + tracker.formatCalibrationReport(totalPendingAll));
  }

  const totalFiles = fs.existsSync(INSIGHTS_DIR)
    ? fs.readdirSync(INSIGHTS_DIR).filter((f) => f.endsWith('.json')).length
    : 0;
  let totalChaptersSaved = 0;
  let totalClarityNotes = 0;
  for (const bookId of targetBookIds) {
    const st = bookStates.get(bookId);
    const chs = Object.values(st.chapters || {});
    totalChaptersSaved += chs.length;
    for (const c of chs) totalClarityNotes += (c.clarity_notes || []).length;
  }
  console.log(
    `Done! ${totalFiles} book files in data/insights/ (${totalChaptersSaved} chapters, ${totalClarityNotes} clarity notes across targeted books) | ${tracker.formatLiveStats()}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runGenerateInsights({ defaultAll: true }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

