#!/usr/bin/env node
/**
 * Resumable CLI pre-warmer for Modern Bible Studio TTS audio cache.
 *
 * Pre-generates 64 kbps MP3 chunks into data/audio_cache/ (and optionally uploads to GCS
 * when AUDIO_CACHE_GCS_BUCKET is configured) using the EXACT same cache key, verse grouping,
 * style defaults, and Mandarin Biblical pronunciation lexicon as server/tts.mjs + src/App.tsx.
 *
 * Supports:
 *  --books=RUT,ROM,JHN          Full books (or book:chapter entries like PSA:1,PSA:23)
 *  --chapters=PSA:1,PSA:23      Additional specific book:chapter targets
 *  --mode=zh|briefing|en|dramatic  Comma-separated modes (default: zh)
 *  --model=gemini-3.8-flash-lite-tts|gemini-3.8-flash-tts
 *  --voice=voice_lce9ffuevaxv   Voice ID (default: voice_lce9ffuevaxv)
 *  --tier=standard|flex         Inference tier (flex = 50% off synchronous)
 *  --batch                      Use Gemini Batch API (50% off async batch jobs)
 *  --concurrency=10             Parallel workers for standard/flex mode
 *  --dry-run                    Print chunk plan & cost estimate without calling Gemini API
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GoogleGenAI } from '@google/genai';
import { BibleStore } from '../server/db.mjs';
import { applyPronunciationLexicon } from '../server/pronunciation.mjs';
import { buildChapterDramaticScript } from '../server/dramatic.mjs';
import {
  CACHE_DIR,
  VOICE_PRESETS,
  buildTtsInteractionRequest,
  computeAudioCacheKey,
  findCachedAudio,
  getCacheStats,
  saveAudioToCache,
} from '../server/tts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');

const DEFAULT_TARGETS = [
  'RUT',
  'ROM',
  'JHN',
  'PSA:1',
  'PSA:23',
  'PSA:27',
  'PSA:46',
  'PSA:51',
  'PSA:91',
  'PSA:103',
  'PSA:121',
  'PSA:139',
];

export function parsePrewarmArgs(argv = process.argv.slice(2)) {
  const getArg = (prefix) => argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) || null;
  const booksArg = getArg('--books=');
  const chaptersArg = getArg('--chapters=');
  const modeArg = getArg('--mode=') || 'zh';
  const model = getArg('--model=') || 'gemini-3.8-flash-lite-tts';
  const voice = getArg('--voice=') || VOICE_PRESETS[0].id;
  const tier = getArg('--tier=') || 'standard';
  const batch = argv.includes('--batch');
  const dryRun = argv.includes('--dry-run');
  const concurrency = Math.max(1, Number(getArg('--concurrency=') || 10));

  const rawTargets = [];
  if (booksArg) {
    rawTargets.push(...booksArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
  }
  if (chaptersArg) {
    rawTargets.push(...chaptersArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
  }
  const targets = rawTargets.length > 0 ? rawTargets : DEFAULT_TARGETS;
  const modes = modeArg.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

  return { targets, modes, model, voice, tier, batch, dryRun, concurrency };
}

/**
 * Resolves a list of targets like ["RUT", "PSA:23"] into ordered { bookId, chapter } pairs.
 */
export function resolveTargetChapters(store, targets) {
  const seen = new Set();
  const list = [];
  const allBooks = new Map(store.listBooks().map((b) => [b.id, b]));

  for (const spec of targets) {
    if (spec.includes(':')) {
      const [bId, chSpec] = spec.split(':');
      const book = allBooks.get(bId);
      if (!book) continue;
      if (chSpec.includes('-')) {
        const [a, b] = chSpec.split('-').map(Number);
        for (let ch = Math.max(1, a); ch <= Math.min(book.chapter_count, b); ch++) {
          const key = `${bId}:${ch}`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({ bookId: bId, chapter: ch });
          }
        }
      } else {
        const ch = Number(chSpec);
        if (ch >= 1 && ch <= book.chapter_count) {
          const key = `${bId}:${ch}`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({ bookId: bId, chapter: ch });
          }
        }
      }
    } else {
      const book = allBooks.get(spec);
      if (!book) continue;
      for (let ch = 1; ch <= book.chapter_count; ch++) {
        const key = `${spec}:${ch}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ bookId: spec, chapter: ch });
        }
      }
    }
  }
  return list;
}

/**
 * Builds the exact synthesis chunk descriptors matching App.tsx + server/tts.mjs cache keys.
 */
export function buildChapterPrewarmChunks(chapterData, { modes = ['zh'], model, voice }) {
  const preset = VOICE_PRESETS.find((v) => v.id === voice);
  const defaultStyle = preset?.defaultStyle || 'warm, calm, clear Scripture narration';
  const chunks = [];
  const seenKeys = new Set();

  const pushSingle = ({ label, rawText, lang = 'zh', style = defaultStyle, useVoice = voice }) => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return;
    const { spokenText } = applyPronunciationLexicon(trimmed, lang);
    const cacheKey = computeAudioCacheKey({ model, voice: useVoice, style, spokenText });
    if (seenKeys.has(cacheKey)) return;
    seenKeys.add(cacheKey);
    chunks.push({
      kind: 'single',
      label,
      cacheKey,
      model,
      voice: useVoice,
      style,
      spokenText,
      lang,
    });
  };

  const buildGroupedVerses = (lang) => {
    const GROUP_SIZE = 2;
    const verses = chapterData.verses || [];
    for (let i = 0; i < verses.length; i += GROUP_SIZE) {
      const slice = verses.slice(i, i + GROUP_SIZE);
      const first = slice[0];
      const last = slice[slice.length - 1];
      const text = slice
        .map((v) => (lang === 'en' ? v.bsb : v.cmncbs))
        .filter(Boolean)
        .join(lang === 'en' ? ' ' : '\n');
      if (!text) continue;
      const rangeLabel = first.verseStart === last.verseEnd ? first.verseLabel : `${first.verseStart}-${last.verseEnd}`;
      pushSingle({
        label: `${chapterData.book.id} ${chapterData.chapter}:${rangeLabel} (${lang})`,
        rawText: text,
        lang,
      });
    }
  };

  for (const mode of modes) {
    if (mode === 'zh') {
      buildGroupedVerses('zh');
    } else if (mode === 'en') {
      buildGroupedVerses('en');
    } else if (mode === 'briefing') {
      const summary = chapterData.curatedSummary;
      if (summary?.briefing_intro_zh) {
        pushSingle({
          label: `${chapterData.book.id} ${chapterData.chapter} briefing-intro`,
          rawText: `${chapterData.book.name_zh_hans}第${chapterData.chapter}章，${summary.title_zh}。${summary.briefing_intro_zh}`,
          lang: 'zh',
          style: 'warm, inviting podcast host introducing a Bible chapter calmly and clearly',
        });
      }
      buildGroupedVerses('zh');
      if (summary?.briefing_takeaway_zh) {
        pushSingle({
          label: `${chapterData.book.id} ${chapterData.chapter} briefing-outro`,
          rawText: summary.briefing_takeaway_zh,
          lang: 'zh',
          style: 'gentle, reflective pastoral closing with calm warmth',
        });
      }
    } else if (mode === 'dramatic') {
      const script = buildChapterDramaticScript({
        bookId: chapterData.book.id,
        chapter: chapterData.chapter,
        verses: chapterData.verses,
        lang: 'zh',
      });
      for (const ch of script.chunks) {
        const cleanTurns = ch.turns.map((t) => ({
          speaker: t.speaker,
          text: applyPronunciationLexicon(t.text, 'zh').spokenText,
          ...(t.style ? { style: t.style } : {}),
        }));
        if (ch.speakers.length === 1) {
          pushSingle({
            label: `${chapterData.book.id} ${chapterData.chapter}:${ch.verseRange} (dramatic-1)`,
            rawText: ch.turns.map((t) => t.text).join('\n'),
            lang: 'zh',
            style: ch.turns[0]?.style || defaultStyle,
            useVoice: ch.speakers[0].voice,
          });
        } else {
          const cacheKey = computeAudioCacheKey({
            model,
            speakers: ch.speakers,
            turns: cleanTurns,
          });
          if (!seenKeys.has(cacheKey)) {
            seenKeys.add(cacheKey);
            chunks.push({
              kind: 'multi',
              label: `${chapterData.book.id} ${chapterData.chapter}:${ch.verseRange} (dramatic-${ch.speakers.length}sp)`,
              cacheKey,
              model,
              speakers: ch.speakers,
              turns: cleanTurns,
              lang: 'zh',
            });
          }
        }
      }
    }
  }

  return chunks;
}

function estimateCostUsd(model, totalChars, isHalfPrice) {
  // Empirical Mandarin spoken rate: ~4.0 chars/sec -> ~25 audio tokens/sec
  const estSec = totalChars / 4.0;
  // Dec 31, 2026 introductory rates: flash-lite $0.0015/10s, flash $0.00225/10s (Batch/Flex = 50% off)
  const basePer10s = model === 'gemini-3.8-flash-tts' ? 0.00225 : 0.0015;
  const ratePer10s = isHalfPrice ? basePer10s * 0.5 : basePer10s;
  const audioUsd = (estSec / 10) * ratePer10s;
  const inputUsd = (totalChars / 1_000_000) * (isHalfPrice ? 0.25 : 0.5);
  return { estSec: Math.round(estSec), estUsd: Number((audioUsd + inputUsd).toFixed(4)) };
}

async function synthesizeViaInteractions(ai, chunk, tier, retries = 5) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const activeTier = attempt === retries && tier === 'flex' ? 'standard' : tier;
    const req =
      chunk.kind === 'multi'
        ? buildTtsInteractionRequest({
            model: chunk.model,
            speakers: chunk.speakers,
            turns: chunk.turns,
            stream: false,
            mimeType: 'audio/wav',
            serviceTier: activeTier,
          })
        : buildTtsInteractionRequest({
            model: chunk.model,
            voice: chunk.voice,
            style: chunk.style,
            spokenText: chunk.spokenText,
            stream: false,
            mimeType: 'audio/wav',
            serviceTier: activeTier,
          });
    try {
      const interaction = await ai.interactions.create(req);
      const b64 = interaction.output_audio?.data;
      if (!b64) throw new Error('No output_audio returned');
      const buf = Buffer.from(b64, 'base64');
      const isWav = buf.length >= 4 && buf.toString('ascii', 0, 4) === 'RIFF';
      return { buf, isWav, usedTier: activeTier };
    } catch (err) {
      lastErr = err;
      const waitMs = Math.min(18000, 1200 * Math.pow(1.7, attempt) + Math.random() * 600);
      console.warn(`[retry ${attempt}/${retries} tier=${activeTier}] ${chunk.label}: ${err.message || err}`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

/**
 * Gemini Batch API 50%-off mode (batches.create using generateContent TTS schema in 50-item sub-batches).
 */
async function synthesizeViaBatchApi(ai, pendingChunks, model) {
  const BATCH_CHUNK = 50;
  let saved = 0;

  for (let i = 0; i < pendingChunks.length; i += BATCH_CHUNK) {
    const slice = pendingChunks.slice(i, i + BATCH_CHUNK);
    const inlinedRequests = slice.map((c) => {
      if (c.kind === 'multi') {
        return {
          contents: [
            {
              role: 'user',
              parts: c.turns.map((t) => ({
                text: t.text,
                speechMetadata: { speaker: t.speaker, ...(t.style ? { style: t.style } : {}) },
              })),
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              multiSpeakerVoiceConfig: {
                speakerVoiceConfigs: c.speakers.map((s) => ({
                  speaker: s.speaker,
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: s.voice } },
                })),
              },
            },
          },
        };
      }
      return {
        contents: [
          {
            role: 'user',
            parts: [{ text: c.spokenText, speechMetadata: { style: c.style } }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: c.voice } },
          },
        },
      };
    });

    console.log(`[batch] Submitting ${slice.length} chunks (${i + 1}-${i + slice.length}/${pendingChunks.length})...`);
    const job = await ai.batches.create({
      model,
      src: inlinedRequests,
      config: { displayName: `mbs-prewarm-${Date.now()}-${i}` },
    });

    const terminal = new Set(['JOB_STATE_SUCCEEDED', 'JOB_STATE_FAILED', 'JOB_STATE_CANCELLED', 'JOB_STATE_EXPIRED']);
    let current = await ai.batches.get({ name: job.name });
    while (!terminal.has(current.state || '')) {
      console.log(`[batch] ${job.name} state=${current.state}...`);
      await new Promise((r) => setTimeout(r, 10000));
      current = await ai.batches.get({ name: job.name });
    }

    if (current.state !== 'JOB_STATE_SUCCEEDED') {
      throw new Error(`Batch job ${job.name} ended with ${current.state}: ${JSON.stringify(current.error || {})}`);
    }

    const responses = current.dest?.inlinedResponses || [];
    for (let j = 0; j < slice.length; j++) {
      const resp = responses[j]?.response;
      const audioPart = resp?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!audioPart?.inlineData?.data) {
        console.warn(`[batch warn] Missing audio for ${slice[j].label}`);
        continue;
      }
      const buf = Buffer.from(audioPart.inlineData.data, 'base64');
      const isWav = buf.length >= 4 && buf.toString('ascii', 0, 4) === 'RIFF';
      await saveAudioToCache(slice[j].cacheKey, buf, { isWav });
      saved++;
    }
  }

  return saved;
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
  const opts = parsePrewarmArgs();
  if (!opts.dryRun && !process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required.');
  }

  const store = new BibleStore(DB_PATH);
  const targetChapters = resolveTargetChapters(store, opts.targets);
  const allChunks = [];
  const globalSeen = new Set();

  // Also pre-warm the 1-click preview clip for the selected voice!
  const preset = VOICE_PRESETS.find((v) => v.id === opts.voice);
  if (preset?.previewText) {
    const previewLang = preset.langHint === 'en' ? 'en' : 'zh';
    const { spokenText } = applyPronunciationLexicon(preset.previewText, previewLang);
    const cacheKey = computeAudioCacheKey({
      model: opts.model,
      voice: opts.voice,
      style: preset.defaultStyle,
      spokenText,
    });
    globalSeen.add(cacheKey);
    allChunks.push({
      kind: 'single',
      label: `voice-preview:${opts.voice}`,
      cacheKey,
      model: opts.model,
      voice: opts.voice,
      style: preset.defaultStyle,
      spokenText,
      lang: previewLang,
    });
  }

  for (const { bookId, chapter } of targetChapters) {
    const chapterData = store.getChapter(bookId, chapter);
    if (!chapterData) continue;
    const chChunks = buildChapterPrewarmChunks(chapterData, {
      modes: opts.modes,
      model: opts.model,
      voice: opts.voice,
    });
    for (const c of chChunks) {
      if (!globalSeen.has(c.cacheKey)) {
        globalSeen.add(c.cacheKey);
        allChunks.push(c);
      }
    }
  }
  store.close();

  const pending = allChunks.filter((c) => !findCachedAudio(c.cacheKey, CACHE_DIR));
  const alreadyCached = allChunks.length - pending.length;
  const pendingChars = pending.reduce(
    (sum, c) => sum + (c.kind === 'multi' ? c.turns.reduce((s, t) => s + t.text.length, 0) : c.spokenText.length),
    0,
  );
  const isHalfPrice = opts.batch || opts.tier === 'flex';
  const est = estimateCostUsd(opts.model, pendingChars, isHalfPrice);

  console.log(
    `[prewarm plan] Chapters: ${targetChapters.length} | Modes: ${opts.modes.join(',')} | Model: ${opts.model} | Voice: ${opts.voice} | Tier: ${opts.batch ? 'batch' : opts.tier}`,
  );
  console.log(
    `[prewarm plan] Total chunks: ${allChunks.length} | Cached: ${alreadyCached} | To generate: ${pending.length} (~${Math.round(est.estSec / 60)} min audio, est ~$${est.estUsd} USD)`,
  );

  if (opts.dryRun || pending.length === 0) {
    const stats = getCacheStats(CACHE_DIR);
    console.log(`[cache] ${stats.files} files (${stats.totalMb} MB) in ${CACHE_DIR}`);
    return;
  }

  const ai = new GoogleGenAI({ httpOptions: { apiVersion: 'v1beta', timeout: 600_000 } });
  const startedAt = Date.now();
  let done = 0;

  if (opts.batch) {
    done = await synthesizeViaBatchApi(ai, pending, opts.model);
  } else {
    await runPool(pending, opts.concurrency, async (chunk) => {
      const { buf, isWav } = await synthesizeViaInteractions(ai, chunk, opts.tier);
      await saveAudioToCache(chunk.cacheKey, buf, { isWav, cacheDir: CACHE_DIR });
      done++;
      if (done % 15 === 0 || done === pending.length) {
        const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const rate = (done / elapsedSec).toFixed(1);
        const etaSec = Math.round((pending.length - done) / Math.max(0.1, done / elapsedSec));
        console.log(
          `[prewarm] ${done}/${pending.length} chunks (${rate}/s, ETA ~${etaSec}s) — latest: ${chunk.label}`,
        );
      }
    });
  }

  const stats = getCacheStats(CACHE_DIR);
  console.log(
    `[prewarm done] Generated ${done} chunks in ${Math.round((Date.now() - startedAt) / 1000)}s. Cache now has ${stats.files} files (${stats.totalMb} MB). Est cost ~$${est.estUsd} USD.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
