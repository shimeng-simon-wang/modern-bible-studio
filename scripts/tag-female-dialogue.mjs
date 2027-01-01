#!/usr/bin/env node
/**
 * Whole-Bible Verbatim Female-Dialogue Tagger for 2-Voice Mandarin Audio Narration.
 *
 * - Never rewrites or drops a single character of Scripture.
 * - Song of Songs (SNG): tagged 100% deterministically from canonical cmncbs speaker headings
 *   (`女子：`, `耶路撒冷的少女：`, `男子：`, `女子的兄长：`).
 * - All other 65 books:
 *   1. Deterministically extracts chapter-level outer quote spans (`“...”` / `「...」`, preserving
 *      nested `‘...’` inside enclosing female speech) with exact character offsets.
 *   2. Pre-filters candidate chapters that contain quotes AND any female cue (pronoun, title,
 *      biblical woman's name, or Proverbs Lady Wisdom).
 *   3. Calls `gemini-3.5-flash-lite` (`thinking_level="minimal"`, Flex 50% off) with strict JSON
 *      schema returning ONLY integer quote IDs spoken by female characters.
 *
 * Cost-Control Guardrails:
 *   --model=gemini-3.5-flash-lite (default)
 *   --thinking-level=minimal (default)
 *   --tier=flex|standard (default: flex)
 *   --books=GEN,EST,JHN | --all
 *   --dry-run | --sample <N> | --max-usd <N> (default 5.00) | --concurrency <N> (default 20)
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
  extractUsageTokens,
  parsePositiveFloatFlag,
  parsePositiveIntFlag,
  readFlagValue,
  resolveSafeThinkingLevel,
} from './cost-guard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');
export const TAGS_PATH = path.join(ROOT, 'data', 'female_dialogue_tags.json');

const FEMALE_CANDIDATE_RE =
  /(她|夏娃|撒拉|撒莱|夏甲|利百加|拉结|利亚|辟拉|悉帕|底拿|他玛|米利暗|西坡拉|喇合|底波拉|雅亿|大利拉|哈拿|拿俄米|路得|俄珥巴|米甲|亚比该|拔示巴|示巴女王|书念|耶洗别|亚他利雅|户勒大|以斯帖|瓦实提|书拉密|马利亚|玛利亚|伊利莎白|亚拿|马大|撒玛利亚妇人|抹大拉|吕底亚|罗大|百基拉|撒非喇|希罗底|妇|女子|女儿|母亲|母后|妻子|妻|王后|太后|女孩|少女|婢|女仆|使女|丫鬟|寡妇|婆婆|儿媳|媳妇|姐妹|姊妹|妹妹|姐姐|姑娘|新娘|处女|产妇|奶妈|乳母|岳母|继母|妾|妃|妓|女先知|女主|女主人)/;

const PROVERBS_WISDOM_RE = /(智慧|愚昧的妇人|淫妇|陌生女子)/;

/**
 * Deterministic chapter-level outer quote span extractor.
 * Joins chapter verses with '\n', walks exact char offsets, and captures outer `“...”` / `「...」`
 * spans while leaving nested single quotes `‘...’` inside their enclosing outer quote.
 */
export function extractChapterQuotes(verses) {
  const fullText = verses.map((v) => String(v.text || '').trim()).join('\n');
  const verseOffsets = [];
  let cursor = 0;
  for (const v of verses) {
    const t = String(v.text || '').trim();
    verseOffsets.push({
      verseStart: v.verse_start,
      heading: v.heading || '',
      text: t,
      start: cursor,
      end: cursor + t.length,
    });
    cursor += t.length + 1;
  }

  const quotes = [];
  let inQuote = false;
  let quoteStart = -1;
  for (let i = 0; i < fullText.length; i++) {
    const ch = fullText[i];
    if (!inQuote && (ch === '“' || ch === '「')) {
      inQuote = true;
      quoteStart = i;
    } else if (inQuote && (ch === '”' || ch === '」')) {
      const qEnd = i + 1;
      const before = fullText.slice(Math.max(0, quoteStart - 45), quoteStart).replace(/\n/g, ' ');
      const text = fullText.slice(quoteStart, qEnd);
      const startVerse = verseOffsets.find((vo) => quoteStart >= vo.start && quoteStart <= vo.end)?.verseStart ?? null;
      quotes.push({
        id: quotes.length,
        start: quoteStart,
        end: qEnd,
        startVerse,
        contextBefore: before,
        text,
      });
      inQuote = false;
      quoteStart = -1;
    }
  }
  // Handle rare unclosed quote at chapter end cleanly
  if (inQuote && quoteStart >= 0 && quoteStart < fullText.length - 1) {
    const before = fullText.slice(Math.max(0, quoteStart - 45), quoteStart).replace(/\n/g, ' ');
    const text = fullText.slice(quoteStart);
    const startVerse = verseOffsets.find((vo) => quoteStart >= vo.start && quoteStart <= vo.end)?.verseStart ?? null;
    quotes.push({
      id: quotes.length,
      start: quoteStart,
      end: fullText.length,
      startVerse,
      contextBefore: before,
      text,
    });
  }
  return { fullText, verseOffsets, quotes };
}

/**
 * Deterministic canonical female-verse tagger for Song of Songs (SNG) using cmncbs speaker headings.
 */
export function tagSongOfSongsChapter(verses) {
  let currentGender = 'male';
  const femaleVerses = [];
  const speakers = {};
  for (const v of verses) {
    const h = String(v.heading || '').trim();
    if (h) {
      if (h.includes('男子：') || h.includes('女子的兄长：')) {
        currentGender = 'male';
      } else if (h.includes('女子：') || h.includes('耶路撒冷的少女：')) {
        currentGender = 'female';
      }
    }
    if (currentGender === 'female') {
      femaleVerses.push(v.verse_start);
      speakers[String(v.verse_start)] = h || '女子';
    }
  }
  return { mode: 'verses', femaleVerses, femaleQuoteIds: [], speakers };
}

export function isFemaleCandidateChapter(bookId, verses, quotes) {
  if (bookId === 'SNG') return true;
  if (!quotes.length) return false;
  const full = verses.map((v) => String(v.text || '')).join('\n');
  if (FEMALE_CANDIDATE_RE.test(full)) return true;
  if (bookId === 'PRO' && PROVERBS_WISDOM_RE.test(full)) return true;
  return false;
}

async function classifyChapterQuotes(ai, { bookId, chapter, quotes, model, thinkingLevel, tier }, tracker, retries = 5) {
  const quoteLines = quotes
    .map((q) => {
      const preview = q.text.length > 260 ? `${q.text.slice(0, 180)} ... ${q.text.slice(-60)}` : q.text;
      return `[q${q.id} | v${q.startVerse}] 上文: "${q.contextBefore}" -> 引语: ${preview.replace(/\n/g, ' / ')}`;
    })
    .join('\n');

  const prompt = [
    `Tag speaker gender for Mandarin Bible audio narration (${bookId} Chapter ${chapter}).`,
    `Below are all outer quoted speech spans q0..q${quotes.length - 1} in this chapter.`,
    `Return ONLY quote IDs where the DIRECT speaker is a female character (e.g., Eve, Sarah, Hagar, Rebekah, Rachel, Leah, Miriam, Rahab, Deborah, Hannah, Naomi, Ruth, Abigail, Bathsheba, Queen of Sheba, Jezebel, Esther, Mary, Elizabeth, Anna, Samaritan Woman, Martha, Mary Magdalene, Rhoda, servant girl, mother, widow, queen, daughters of Jerusalem, or personified Lady Wisdom / Woman Folly in Proverbs 1, 7, 8, 9).`,
    `Do NOT mark God, Jesus, angels, serpents, men, male prophets/kings/disciples, mixed crowds, or general OT Scripture citations spoken by Paul/male writers as female.`,
    `If a woman quotes someone else inside her own outer quote (e.g., Eve quoting God in Gen 3:3), keep the outer quote as female.`,
    `If a quote is a continuation of the previous female speaker's speech across verses, mark it female too.`,
    '',
    quoteLines,
  ].join('\n');

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const resp = await ai.interactions.create({
        model,
        input: prompt,
        generation_config: {
          thinking_level: thinkingLevel,
          temperature: 0,
        },
        response_mime_type: 'application/json',
        response_format: {
          type: 'object',
          properties: {
            femaleQuotes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'integer' },
                  speakerZh: { type: 'string' },
                },
                required: ['id', 'speakerZh'],
              },
            },
          },
          required: ['femaleQuotes'],
        },
        service_tier: tier,
      });

      const usage = extractUsageTokens(resp, {
        inputTokens: Math.ceil(prompt.length * 0.9),
        outputTokens: 60,
        thinkingTokens: 0,
      });
      tracker.record({ ...usage, tier });

      const outText =
        resp.outputs?.find((o) => o.type === 'text')?.text ||
        resp.steps?.flatMap((s) => s.content || []).find((c) => c.type === 'text')?.text ||
        '{}';
      const cleaned = outText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      const validIds = [];
      const speakers = {};
      for (const item of parsed.femaleQuotes || []) {
        const id = Number(item.id);
        if (Number.isInteger(id) && id >= 0 && id < quotes.length && !validIds.includes(id)) {
          validIds.push(id);
          speakers[String(id)] = String(item.speakerZh || '女子').trim();
        }
      }
      validIds.sort((a, b) => a - b);
      return { mode: 'quotes', femaleQuoteIds: validIds, femaleVerses: [], speakers, quoteCount: quotes.length };
    } catch (err) {
      if (attempt === retries) throw err;
      const waitMs = Math.min(15000, 1200 * Math.pow(1.6, attempt) + Math.random() * 500);
      console.warn(`[retry ${attempt}/${retries}] ${bookId} ${chapter}: ${err.message || err}`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

async function runPool(items, concurrency, shouldStop, worker) {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (idx < items.length) {
      if (shouldStop()) break;
      const current = items[idx++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

function loadExistingTags() {
  if (!fs.existsSync(TAGS_PATH)) {
    return { version: 1, model: DEFAULT_BULK_TEXT_MODEL, updatedAt: null, chapters: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(TAGS_PATH, 'utf8'));
    return { version: 1, model: parsed.model || DEFAULT_BULK_TEXT_MODEL, updatedAt: parsed.updatedAt || null, chapters: parsed.chapters || {} };
  } catch {
    return { version: 1, model: DEFAULT_BULK_TEXT_MODEL, updatedAt: null, chapters: {} };
  }
}

function saveTags(doc) {
  const sorted = {};
  for (const k of Object.keys(doc.chapters).sort()) {
    sorted[k] = doc.chapters[k];
  }
  const payload = {
    version: 1,
    model: doc.model,
    updatedAt: new Date().toISOString(),
    chapters: sorted,
  };
  const tmp = `${TAGS_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, TAGS_PATH);
}

async function main() {
  const argv = process.argv.slice(2);
  const model = readFlagValue(argv, '--model') || DEFAULT_BULK_TEXT_MODEL;
  const { level: thinkingLevel, warning } = resolveSafeThinkingLevel(model, readFlagValue(argv, '--thinking-level'));
  if (warning) console.warn(`[cost-guard] ${warning}`);
  const tier = (readFlagValue(argv, '--tier') || 'flex').toLowerCase() === 'standard' ? 'standard' : 'flex';
  const booksArg = readFlagValue(argv, '--books');
  const dryRun = argv.includes('--dry-run');
  const force = argv.includes('--force');
  const concurrency = parsePositiveIntFlag(argv, '--concurrency', 20);
  const sample = parsePositiveIntFlag(argv, '--sample', null);
  const maxUsd = parsePositiveFloatFlag(argv, '--max-usd', DEFAULT_MAX_USD);

  const bookFilter = booksArg
    ? new Set(booksArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))
    : null;

  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const rows = db
    .prepare("SELECT book_id, chapter, verse_start, text, heading FROM verses WHERE translation = 'cmncbs' ORDER BY book_id, chapter, verse_start")
    .all();
  db.close();

  const byChapter = new Map();
  for (const r of rows) {
    if (bookFilter && !bookFilter.has(r.book_id)) continue;
    const key = `${r.book_id}:${r.chapter}`;
    if (!byChapter.has(key)) byChapter.set(key, []);
    byChapter.get(key).push(r);
  }

  const tagsDoc = loadExistingTags();
  tagsDoc.model = model;

  const llmQueue = [];
  let sngTagged = 0;
  let skippedNoCandidate = 0;
  let alreadyTagged = 0;

  for (const [key, verses] of byChapter.entries()) {
    const [bookId, chStr] = key.split(':');
    const chapter = Number(chStr);

    if (bookId === 'SNG') {
      tagsDoc.chapters[key] = tagSongOfSongsChapter(verses);
      sngTagged++;
      continue;
    }

    const { quotes } = extractChapterQuotes(verses);
    if (!isFemaleCandidateChapter(bookId, verses, quotes)) {
      if (!tagsDoc.chapters[key] || force) {
        tagsDoc.chapters[key] = { mode: 'quotes', femaleQuoteIds: [], femaleVerses: [], speakers: {}, quoteCount: quotes.length };
      }
      skippedNoCandidate++;
      continue;
    }

    if (!force && tagsDoc.chapters[key] && tagsDoc.chapters[key].quoteCount === quotes.length) {
      alreadyTagged++;
      continue;
    }
    llmQueue.push({ key, bookId, chapter, quotes });
  }

  const targetQueue = sample ? llmQueue.slice(0, sample) : llmQueue;
  console.log(
    `[tag-female-dialogue] chapters=${byChapter.size} | SNG_deterministic=${sngTagged} | non_candidate=${skippedNoCandidate} | already_tagged=${alreadyTagged} | llm_pending=${targetQueue.length} | model=${model} thinking=${thinkingLevel} tier=${tier} maxUsd=$${maxUsd}`,
  );

  if (dryRun) {
    const estInputTok = targetQueue.reduce((s, item) => s + item.quotes.reduce((a, q) => a + Math.min(q.text.length, 260) + 60, 220), 0);
    const estOutTok = targetQueue.length * 65;
    const mult = tier === 'flex' ? 0.5 : 1.0;
    const estUsd = (estInputTok / 1e6) * 0.30 * mult + (estOutTok / 1e6) * 2.50 * mult;
    console.log(`[dry-run] Estimated input≈${estInputTok} tok, output≈${estOutTok} tok -> ~$${estUsd.toFixed(4)} (${tier})`);
    return;
  }

  saveTags(tagsDoc);
  if (targetQueue.length === 0) {
    console.log('[tag-female-dialogue] Nothing pending — tags file up to date.');
    return;
  }

  const ai = new GoogleGenAI({ httpOptions: { apiVersion: 'v1beta' } });
  const tracker = new CostTracker({ model, maxUsd, tier });
  let done = 0;
  let chaptersWithFemale = 0;
  let totalFemaleQuotes = 0;

  await runPool(targetQueue, concurrency, () => tracker.isOverBudget(), async (item) => {
    const result = await classifyChapterQuotes(
      ai,
      { bookId: item.bookId, chapter: item.chapter, quotes: item.quotes, model, thinkingLevel, tier },
      tracker,
    );
    tagsDoc.chapters[item.key] = result;
    done++;
    if (result.femaleQuoteIds.length > 0) {
      chaptersWithFemale++;
      totalFemaleQuotes += result.femaleQuoteIds.length;
    }
    if (done % 40 === 0 || done === targetQueue.length) {
      saveTags(tagsDoc);
      console.log(
        `[progress ${done}/${targetQueue.length}] femaleChapters=${chaptersWithFemale} femaleQuotes=${totalFemaleQuotes} | ${tracker.formatLiveStats()}`,
      );
    }
  });

  saveTags(tagsDoc);

  // Final corpus summary
  let allFemaleCh = 0;
  let allFemaleSpans = 0;
  for (const entry of Object.values(tagsDoc.chapters)) {
    const n = (entry.femaleQuoteIds?.length || 0) + (entry.femaleVerses?.length || 0);
    if (n > 0) {
      allFemaleCh++;
      allFemaleSpans += n;
    }
  }
  console.log(`\n=== TAGGING COMPLETE ===`);
  console.log(`Saved: ${TAGS_PATH}`);
  console.log(`Total chapters with female speech: ${allFemaleCh} / ${Object.keys(tagsDoc.chapters).length} (${allFemaleSpans} female quotes/verses)`);
  console.log(`Final spend: ${tracker.formatLiveStats()}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
