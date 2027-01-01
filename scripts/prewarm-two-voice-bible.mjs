#!/usr/bin/env node
/**
 * Resumable Whole-Bible 2-Voice Mandarin Audio Builder (Male Narrator + Female Dialogue).
 *
 * Uses the EXACT same cache keys, 2-verse grouping, and Mandarin Biblical pronunciation lexicon
 * as server/tts.mjs + src/App.tsx:
 *   - Male Narrator & Male Speech: voice_a9q5t4vjrjca (Standard Mainland Mandarin Baritone)
 *   - Female Dialogue only:        voice_lce9ffuevaxv (Standard Mainland Mandarin Female)
 *   - Model / Tier:                gemini-3.8-flash-lite-tts / flex (50% off, never silently escalates)
 *
 * Pure-male chunks reuse existing local MP3s for $0. Female-bearing chunks (per data/female_dialogue_tags.json)
 * synthesize minimal merged turns, loudness-match to -17.5 LUFS (-1.5 dBTP) to blend seamlessly with
 * existing Voice #1 chunks, stitch with 120ms/200ms natural breaths, encode 64 kbps mono 24 kHz MP3,
 * save under the exact Voice #1 cache key, and write-through upload to GCS when configured.
 *
 * Flags:
 *   --books=GEN,EXO,...     Optional comma-separated book IDs (default: all 66 books)
 *   --model=<id>            TTS model (default: gemini-3.8-flash-lite-tts)
 *   --tier=flex|standard    Inference tier (default: flex)
 *   --concurrency=<N>       Parallel chunk workers (default: 18)
 *   --sample <N>            Run N pending chunks only and print full-run projection
 *   --max-usd <amount>      Hard USD budget cap (default: 5.00)
 *   --dry-run               Print exact chunk plan, reuse counts & projected cost only
 *   --verify-only           Audit local cache completeness across all target chapters (0 API calls)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GoogleGenAI } from '@google/genai';
import { applyPronunciationLexicon } from '../server/pronunciation.mjs';
import {
  CACHE_DIR,
  VOICE_PRESETS,
  buildTtsInteractionRequest,
  computeAudioCacheKey,
  saveAudioToCache,
} from '../server/tts.mjs';
import { getGcsCacheConfig, uploadToGcsCache } from '../server/gcs-cache.mjs';
import {
  AUDIO_TOKENS_PER_SEC,
  CostTracker,
  DEFAULT_BULK_TTS_MODEL,
  DEFAULT_MAX_USD,
  estimateAudioSecondsFromBuffer,
  estimateTtsCost,
  extractUsageTokens,
  parsePositiveFloatFlag,
  parsePositiveIntFlag,
  readFlagValue,
} from './cost-guard.mjs';
import { TAGS_PATH, extractChapterQuotes } from './tag-female-dialogue.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');
const UPGRADED_LEDGER_PATH = path.join(CACHE_DIR, '.two_voice_done.json');
const BATCH_LEDGER_PATH = path.join(CACHE_DIR, '.two_voice_batches.json');

export const MALE_VOICE = 'voice_a9q5t4vjrjca';
export const FEMALE_VOICE = 'voice_lce9ffuevaxv';
export const MALE_STYLE =
  VOICE_PRESETS.find((v) => v.id === MALE_VOICE)?.defaultStyle ||
  'Standard Mainland Mandarin Chinese (Putonghua / 标准普通话), pure native Beijing/CCTV broadcast pronunciation, zero foreign accent and zero Cantonese inflection; warm, composed, trustworthy documentary Bible narration with natural unhurried phrasing';
export const FEMALE_STYLE =
  'Standard Mainland Mandarin Chinese (Putonghua / 标准普通话), pure native Beijing/CCTV broadcast pronunciation, zero foreign accent and zero Cantonese inflection; warm, sincere, expressive Mandarin female dialogue voice speaking naturally with gentle emotional clarity';

/**
 * Builds the ordered list of 2-verse chunk specs for a single chapter, attaching minimal
 * merged Male / Female turns whenever female speech falls inside that 2-verse slice.
 */
export function buildTwoVoiceChapterChunks(bookId, chapter, verses, chapterTag, { model = DEFAULT_BULK_TTS_MODEL } = {}) {
  const GROUP_SIZE = 2;
  const isSng = chapterTag?.mode === 'verses';
  const femaleVerseSet = new Set((chapterTag?.femaleVerses || []).map(Number));
  const femaleQuoteSet = new Set((chapterTag?.femaleQuoteIds || []).map(Number));

  const { fullText, verseOffsets, quotes } = extractChapterQuotes(verses);
  const femaleQuotes = quotes.filter((q) => femaleQuoteSet.has(q.id));

  const chunks = [];
  for (let i = 0; i < verses.length; i += GROUP_SIZE) {
    const slice = verses.slice(i, i + GROUP_SIZE);
    const rawText = slice.map((v) => String(v.text || '').trim()).filter(Boolean).join('\n');
    if (!rawText) continue;

    const { spokenText } = applyPronunciationLexicon(rawText, 'zh');
    const cacheKey = computeAudioCacheKey({
      model,
      voice: MALE_VOICE,
      style: MALE_STYLE,
      spokenText,
    });

    const vStart = slice[0].verse_start;
    const vEnd = slice[slice.length - 1].verse_start;
    const label = `${bookId} ${chapter}:${vStart === vEnd ? vStart : `${vStart}-${vEnd}`}`;

    let turns = [];
    if (isSng) {
      for (const v of slice) {
        const clean = String(v.text || '').trim();
        if (!clean) continue;
        const gender = femaleVerseSet.has(v.verse_start) ? 'female' : 'male';
        if (turns.length > 0 && turns[turns.length - 1].gender === gender) {
          turns[turns.length - 1].text += '\n' + clean;
        } else {
          turns.push({ gender, text: clean });
        }
      }
    } else if (femaleQuotes.length > 0) {
      const firstOff = verseOffsets[i];
      const lastOff = verseOffsets[Math.min(i + slice.length - 1, verseOffsets.length - 1)];
      const rangeStart = firstOff.start;
      const rangeEnd = lastOff.end;

      const overlapping = femaleQuotes
        .filter((q) => q.end > rangeStart && q.start < rangeEnd)
        .map((q) => ({ start: Math.max(rangeStart, q.start), end: Math.min(rangeEnd, q.end) }))
        .sort((a, b) => a.start - b.start);

      if (overlapping.length > 0) {
        const rawSegs = [];
        let pos = rangeStart;
        for (const sp of overlapping) {
          if (sp.start > pos) rawSegs.push({ gender: 'male', text: fullText.slice(pos, sp.start) });
          rawSegs.push({ gender: 'female', text: fullText.slice(sp.start, sp.end) });
          pos = sp.end;
        }
        if (pos < rangeEnd) rawSegs.push({ gender: 'male', text: fullText.slice(pos, rangeEnd) });

        for (const seg of rawSegs) {
          let clean = seg.text.trim();
          if (seg.gender === 'female') {
            clean = clean.replace(/^[“「]+/, '').replace(/[”」]+$/, '').trim();
          }
          if (!clean || /^[\s\n“”「」]+$/.test(clean)) continue;
          if (turns.length > 0 && turns[turns.length - 1].gender === seg.gender) {
            turns[turns.length - 1].text += '\n' + clean;
          } else {
            turns.push({ gender: seg.gender, text: clean });
          }
        }
      }
    }

    const hasFemale = turns.some((t) => t.gender === 'female');
    if (!hasFemale) {
      turns = [{ gender: 'male', text: rawText }];
    }

    chunks.push({
      bookId,
      chapter,
      label,
      cacheKey,
      model,
      rawText,
      spokenText,
      hasFemale,
      turns,
      chars: rawText.length,
    });
  }
  return chunks;
}

function loadUpgradedLedger() {
  if (!fs.existsSync(UPGRADED_LEDGER_PATH)) return new Set();
  try {
    const arr = JSON.parse(fs.readFileSync(UPGRADED_LEDGER_PATH, 'utf8'));
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveUpgradedLedger(set) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tmp = `${UPGRADED_LEDGER_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(Array.from(set).sort()), 'utf8');
  fs.renameSync(tmp, UPGRADED_LEDGER_PATH);
}

async function synthesizeTurnBuffer(ai, { text, gender, model, tier, label }, tracker, retries = 6) {
  const voice = gender === 'female' ? FEMALE_VOICE : MALE_VOICE;
  const style = gender === 'female' ? FEMALE_STYLE : MALE_STYLE;
  const { spokenText } = applyPronunciationLexicon(text, 'zh');

  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const req = buildTtsInteractionRequest({
        model,
        voice,
        style,
        spokenText,
        stream: false,
        mimeType: 'audio/wav',
        serviceTier: tier,
      });
      const interaction = await ai.interactions.create(req);
      const b64 = interaction.output_audio?.data;
      if (!b64) throw new Error('Empty output_audio');
      const buf = Buffer.from(b64, 'base64');
      const isWav = buf.length >= 4 && buf.toString('ascii', 0, 4) === 'RIFF';
      const audioSeconds = estimateAudioSecondsFromBuffer(buf, { isWav });
      const usage = extractUsageTokens(interaction, {
        inputTokens: Math.ceil(spokenText.length * 1.2),
        outputTokens: Math.ceil(audioSeconds * AUDIO_TOKENS_PER_SEC),
        thinkingTokens: 0,
      });
      tracker.record({ ...usage, audioSeconds, tier });
      return { buf, isWav, audioSeconds };
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err || '');
      if (/requests per day/i.test(msg)) {
        const rpdErr = new Error(`DAILY_RPD_EXCEEDED: ${msg}`);
        rpdErr.isDailyRpd = true;
        throw rpdErr;
      }
      const waitMs = Math.min(20000, 1200 * Math.pow(1.7, attempt) + Math.random() * 800);
      console.warn(`[retry ${attempt}/${retries} tier=${tier}] ${label}: ${msg}`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

/**
 * Renders a 1-turn female or multi-turn Male+Female chunk into a loudness-matched
 * (-17.5 LUFS, -1.5 dBTP) 64 kbps mono 24 kHz MP3 and writes it atomically to cache + GCS.
 */
async function renderAndSaveTwoVoiceChunk(ai, chunk, { tier, syncGcs = false }, tracker) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `mbs-2v-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    const normPaths = [];
    for (let i = 0; i < chunk.turns.length; i++) {
      const turn = chunk.turns[i];
      const res = await synthesizeTurnBuffer(
        ai,
        {
          text: turn.text,
          gender: turn.gender,
          model: chunk.model,
          tier,
          label: `${chunk.label}#${i}(${turn.gender})`,
        },
        tracker,
      );

      const rawWav = path.join(workDir, `t${i}.wav`);
      if (res.isWav) {
        fs.writeFileSync(rawWav, res.buf);
      } else {
        const rawPcm = path.join(workDir, `t${i}.pcm`);
        fs.writeFileSync(rawPcm, res.buf);
        await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', rawPcm, rawWav]);
      }

      const normWav = path.join(workDir, `t${i}.norm.wav`);
      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        rawWav,
        '-af',
        [
          'aresample=24000',
          'aformat=channel_layouts=mono',
          'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-42dB',
          'areverse',
          'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-42dB',
          'areverse',
          'loudnorm=I=-17.5:TP=-1.5:LRA=9',
          'afade=t=in:st=0:d=0.008',
        ].join(','),
        '-ar',
        '24000',
        '-ac',
        '1',
        normWav,
      ]);
      normPaths.push({ normWav, text: turn.text });
    }

    const outMp3Tmp = path.join(CACHE_DIR, `${chunk.cacheKey}.tmp.${process.pid}.${crypto.randomBytes(3).toString('hex')}.mp3`);
    const outMp3 = path.join(CACHE_DIR, `${chunk.cacheKey}.mp3`);
    fs.mkdirSync(CACHE_DIR, { recursive: true });

    if (normPaths.length === 1) {
      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        normPaths[0].normWav,
        '-af',
        'alimiter=limit=-1.5dB:level=disabled:attack=5:release=50',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '64k',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-f',
        'mp3',
        outMp3Tmp,
      ]);
    } else {
      const gapShort = path.join(workDir, 'gap_120ms.wav');
      const gapTurn = path.join(workDir, 'gap_200ms.wav');
      await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.12', gapShort]);
      await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.20', gapTurn]);

      const entries = [];
      for (let i = 0; i < normPaths.length; i++) {
        entries.push(`file '${normPaths[i].normWav}'`);
        if (i < normPaths.length - 1) {
          const isLeadInColon = /[：:]\s*$/.test(normPaths[i].text.trim());
          entries.push(`file '${isLeadInColon ? gapShort : gapTurn}'`);
        }
      }
      const listPath = path.join(workDir, 'concat.txt');
      fs.writeFileSync(listPath, entries.join('\n') + '\n');

      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-af',
        'alimiter=limit=-1.5dB:level=disabled:attack=5:release=50',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '64k',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-f',
        'mp3',
        outMp3Tmp,
      ]);
    }

    fs.renameSync(outMp3Tmp, outMp3);
    if (syncGcs && getGcsCacheConfig().enabled) {
      await uploadToGcsCache(chunk.cacheKey, outMp3, 'audio/mpeg').catch((err) => {
        console.warn(`[gcs-warn] ${chunk.label}: ${err.message || err}`);
      });
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function stitchWavFilesToMp3(rawTurnEntries, cacheKey, { syncGcs = false } = {}) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `mbs-stitch-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    const normPaths = [];
    for (let i = 0; i < rawTurnEntries.length; i++) {
      const entry = rawTurnEntries[i];
      const normWav = path.join(workDir, `t${i}.norm.wav`);
      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        entry.wavPath,
        '-af',
        [
          'aresample=24000',
          'aformat=channel_layouts=mono',
          'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-42dB',
          'areverse',
          'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-42dB',
          'areverse',
          'loudnorm=I=-17.5:TP=-1.5:LRA=9',
          'afade=t=in:st=0:d=0.008',
        ].join(','),
        '-ar',
        '24000',
        '-ac',
        '1',
        normWav,
      ]);
      normPaths.push({ normWav, text: entry.text });
    }

    const outMp3Tmp = path.join(CACHE_DIR, `${cacheKey}.tmp.${process.pid}.${crypto.randomBytes(3).toString('hex')}.mp3`);
    const outMp3 = path.join(CACHE_DIR, `${cacheKey}.mp3`);
    fs.mkdirSync(CACHE_DIR, { recursive: true });

    if (normPaths.length === 1) {
      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        normPaths[0].normWav,
        '-af',
        'alimiter=limit=-1.5dB:level=disabled:attack=5:release=50',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '64k',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-f',
        'mp3',
        outMp3Tmp,
      ]);
    } else {
      const gapShort = path.join(workDir, 'gap_120ms.wav');
      const gapTurn = path.join(workDir, 'gap_200ms.wav');
      await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.12', gapShort]);
      await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.20', gapTurn]);

      const entries = [];
      for (let i = 0; i < normPaths.length; i++) {
        entries.push(`file '${normPaths[i].normWav}'`);
        if (i < normPaths.length - 1) {
          const isLeadInColon = /[：:]\s*$/.test(normPaths[i].text.trim());
          entries.push(`file '${isLeadInColon ? gapShort : gapTurn}'`);
        }
      }
      const listPath = path.join(workDir, 'concat.txt');
      fs.writeFileSync(listPath, entries.join('\n') + '\n');

      await execFileAsync('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-af',
        'alimiter=limit=-1.5dB:level=disabled:attack=5:release=50',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '64k',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-f',
        'mp3',
        outMp3Tmp,
      ]);
    }

    fs.renameSync(outMp3Tmp, outMp3);
    if (syncGcs && getGcsCacheConfig().enabled) {
      await uploadToGcsCache(cacheKey, outMp3, 'audio/mpeg').catch((err) => {
        console.warn(`[gcs-warn] ${cacheKey}: ${err.message || err}`);
      });
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function encodeSingleWavBufToMp3(buf, cacheKey, { syncGcs = false } = {}) {
  const isWav = buf.length >= 4 && buf.toString('ascii', 0, 4) === 'RIFF';
  await saveAudioToCache(cacheKey, buf, { isWav, syncGcs });
}

function loadBatchLedger() {
  if (!fs.existsSync(BATCH_LEDGER_PATH)) return { jobs: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(BATCH_LEDGER_PATH, 'utf8'));
    const normalized = {};
    for (const [k, v] of Object.entries(parsed.jobs || {})) {
      // Normalize legacy "<kind>_<nn>_<hash>" -> "<kind>_<hash>" so re-runs re-attach identically
      const m = /^(2v|male)_\d+_([a-f0-9]{8})$/.exec(k);
      const canonKey = m ? `${m[1]}_${m[2]}` : k;
      normalized[canonKey] = { ...v, id: canonKey };
    }
    return { jobs: normalized };
  } catch {
    return { jobs: {} };
  }
}

function saveBatchLedger(ledger) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tmp = `${BATCH_LEDGER_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), 'utf8');
  fs.renameSync(tmp, BATCH_LEDGER_PATH);
}

function buildBatchSpecs(workList, batchSize = 500) {
  const specs = [];
  const femaleChunks = workList.filter((c) => c.hasFemale);
  const maleChunks = workList.filter((c) => !c.hasFemale);

  // Pack 2-voice female chunks keeping all turns of a chunk inside the same batch
  let curTurns = [];
  let curChunks = [];
  for (const c of femaleChunks) {
    if (curTurns.length > 0 && curTurns.length + c.turns.length > batchSize) {
      specs.push({ kind: '2v', chunks: curChunks, lines: curTurns });
      curTurns = [];
      curChunks = [];
    }
    curChunks.push(c);
    c.turns.forEach((t, ti) => {
      const voiceName = t.gender === 'female' ? FEMALE_VOICE : MALE_VOICE;
      const { spokenText } = applyPronunciationLexicon(t.text, 'zh');
      curTurns.push({
        key: `2v:${c.cacheKey}:${ti}`,
        request: {
          contents: [{ role: 'user', parts: [{ text: spokenText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
          },
        },
      });
    });
  }
  if (curTurns.length > 0) {
    specs.push({ kind: '2v', chunks: curChunks, lines: curTurns });
  }

  // Pack pure-male chunks into clean ~500-request batches
  for (let i = 0; i < maleChunks.length; i += batchSize) {
    const slice = maleChunks.slice(i, i + batchSize);
    const lines = slice.map((c) => ({
      key: `m:${c.cacheKey}`,
      request: {
        contents: [{ role: 'user', parts: [{ text: c.spokenText }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: MALE_VOICE } } },
        },
      },
    }));
    specs.push({ kind: 'male', chunks: slice, lines });
  }

  for (const spec of specs) {
    const hash = crypto.createHash('sha1').update(spec.lines.map((l) => l.key).join(',')).digest('hex').slice(0, 8);
    spec.id = `${spec.kind}_${hash}`;
  }
  return specs;
}

async function runBatchApiMode({ ai, workList, allChunks, model, maxUsd, batchSize, maxActiveBatches, syncGcs, upgradedLedger }) {
  const ledger = loadBatchLedger();
  const tracker = new CostTracker({ model, maxUsd, tier: 'batch' });
  const terminal = new Set(['JOB_STATE_SUCCEEDED', 'JOB_STATE_FAILED', 'JOB_STATE_CANCELLED', 'JOB_STATE_EXPIRED']);
  const chunkByKey = new Map((allChunks || workList).map((c) => [c.cacheKey, c]));

  async function ingestSucceededBatch(rec, jobObj) {
    const outFileName = jobObj.dest?.fileName;
    if (!outFileName) throw new Error(`Batch ${rec.id} succeeded without dest.fileName`);
    const outJsonlPath = path.join(os.tmpdir(), `mbs-batch-out-${rec.id}-${Date.now()}.jsonl`);
    const stitchRoot = path.join(os.tmpdir(), `mbs-batch-2v-${rec.id}-${Date.now()}`);
    if (rec.kind === '2v') fs.mkdirSync(stitchRoot, { recursive: true });

    try {
      const url = `https://generativelanguage.googleapis.com/download/v1beta/${outFileName}:download?alt=media`;
      const res = await fetch(url, { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } });
      if (!res.ok || !res.body) throw new Error(`Download failed HTTP ${res.status} for ${outFileName}`);
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(outJsonlPath));

      const rl = readline.createInterface({ input: fs.createReadStream(outJsonlPath, 'utf8'), crlfDelay: Infinity });
      const maleTasks = [];
      const twoVoiceTurnsMap = new Map();
      let rowErrors = 0;
      let skippedExisting = 0;

      for await (const line of rl) {
        if (!line.trim()) continue;
        const obj = JSON.parse(line);
        const key = String(obj.key || '');
        if (obj.error) {
          rowErrors++;
          console.warn(`[batch-row-err] ${rec.id} ${key}: ${JSON.stringify(obj.error)}`);
          continue;
        }
        const resp = obj.response;
        const part = resp?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        if (!part?.inlineData?.data) {
          rowErrors++;
          console.warn(`[batch-row-missing] ${rec.id} ${key}: no audio data`);
          continue;
        }
        const buf = Buffer.from(part.inlineData.data, 'base64');
        const isWav = buf.length >= 4 && buf.toString('ascii', 0, 4) === 'RIFF';
        const audioSeconds = estimateAudioSecondsFromBuffer(buf, { isWav });
        const um = resp?.usageMetadata || {};
        tracker.record({
          inputTokens: Number(um.promptTokenCount || 0),
          outputTokens: Number(um.candidatesTokenCount || Math.ceil(audioSeconds * AUDIO_TOKENS_PER_SEC)),
          thinkingTokens: 0,
          audioSeconds,
          tier: 'batch',
        });

        if (key.startsWith('m:')) {
          const cacheKey = key.slice(2);
          if (fs.existsSync(path.join(CACHE_DIR, `${cacheKey}.mp3`))) {
            skippedExisting++;
          } else {
            maleTasks.push({ cacheKey, buf });
          }
        } else if (key.startsWith('2v:')) {
          const [, cacheKey, tiStr] = key.split(':');
          const ti = Number(tiStr);
          const cDir = path.join(stitchRoot, cacheKey);
          fs.mkdirSync(cDir, { recursive: true });
          const wavPath = path.join(cDir, `t${ti}.wav`);
          if (isWav) {
            fs.writeFileSync(wavPath, buf);
          } else {
            const pcmPath = `${wavPath}.pcm`;
            fs.writeFileSync(pcmPath, buf);
            await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcmPath, wavPath]);
          }
          if (!twoVoiceTurnsMap.has(cacheKey)) twoVoiceTurnsMap.set(cacheKey, new Map());
          twoVoiceTurnsMap.get(cacheKey).set(ti, wavPath);
        }
      }

      let savedChunks = 0;
      if (rec.kind === 'male') {
        await runPool(maleTasks, 8, () => false, async (t) => {
          await encodeSingleWavBufToMp3(t.buf, t.cacheKey, { syncGcs });
          savedChunks++;
        });
      } else {
        const stitchItems = [];
        for (const [cacheKey, turnMap] of twoVoiceTurnsMap.entries()) {
          const chunk = chunkByKey.get(cacheKey);
          if (!chunk) continue;
          if (turnMap.size < chunk.turns.length) {
            rowErrors++;
            console.warn(`[batch-2v-incomplete] ${chunk.label}: got ${turnMap.size}/${chunk.turns.length} turns`);
            continue;
          }
          const ordered = chunk.turns.map((t, idx) => ({ wavPath: turnMap.get(idx), text: t.text }));
          stitchItems.push({ cacheKey, ordered, label: chunk.label });
        }
        await runPool(stitchItems, 6, () => false, async (item) => {
          await stitchWavFilesToMp3(item.ordered, item.cacheKey, { syncGcs });
          upgradedLedger.add(item.cacheKey);
          savedChunks++;
        });
        saveUpgradedLedger(upgradedLedger);
      }

      console.log(
        `[batch-ingested] ${rec.id} (${rec.kind}): saved=${savedChunks} skippedExisting=${skippedExisting} rowErrors=${rowErrors} | ${tracker.formatLiveStats()}`,
      );
      return { savedChunks, rowErrors };
    } finally {
      fs.rmSync(outJsonlPath, { force: true });
      fs.rmSync(stitchRoot, { recursive: true, force: true });
      if (outFileName) await ai.files.delete({ name: outFileName }).catch(() => {});
      if (rec.inputFile) await ai.files.delete({ name: rec.inputFile }).catch(() => {});
    }
  }

  let totalSaved = 0;
  let totalFailedBatches = 0;

  // Phase A: Drain ALL previously submitted jobs in ledger FIRST (zero duplicate re-submissions!)
  const existingSubmitted = Object.values(ledger.jobs).filter((j) => j.status === 'submitted' && j.jobName);
  if (existingSubmitted.length > 0) {
    console.log(`[batch-drain] Draining ${existingSubmitted.length} previously submitted batch jobs first...`);
    const drainSet = new Set(existingSubmitted.map((j) => j.id));
    let drainPoll = 0;
    while (drainSet.size > 0) {
      drainPoll++;
      const statesCount = {};
      for (const id of Array.from(drainSet)) {
        const rec = ledger.jobs[id];
        let jobObj;
        try {
          jobObj = await ai.batches.get({ name: rec.jobName });
        } catch (err) {
          console.warn(`[batch-drain-warn] ${id}: ${err.message || err}`);
          continue;
        }
        const st = jobObj.state || 'UNKNOWN';
        statesCount[st] = (statesCount[st] || 0) + 1;
        if (terminal.has(st)) {
          drainSet.delete(id);
          if (st === 'JOB_STATE_SUCCEEDED') {
            const { savedChunks, rowErrors } = await ingestSucceededBatch(rec, jobObj);
            totalSaved += savedChunks;
            ledger.jobs[id] = { ...rec, status: 'ingested', savedChunks, rowErrors, finishedAt: new Date().toISOString() };
            saveBatchLedger(ledger);
          } else {
            totalFailedBatches++;
            console.error(`[batch-drain-failed] ${id} (${rec.jobName}): ${st} ${JSON.stringify(jobObj.error || {})}`);
            if (rec.inputFile) await ai.files.delete({ name: rec.inputFile }).catch(() => {});
            ledger.jobs[id] = { ...rec, status: 'failed', state: st, error: jobObj.error || null };
            saveBatchLedger(ledger);
          }
        }
      }
      if (drainSet.size > 0) {
        if (drainPoll % 2 === 1) {
          console.log(`[batch-drain] poll=${drainPoll} remaining=${drainSet.size} states=${JSON.stringify(statesCount)} savedSoFar=${totalSaved}`);
        }
        await new Promise((r) => setTimeout(r, 15000));
      }
    }
  }

  // Phase B: Re-scan local cache after draining and submit ONLY genuinely still-missing chunks!
  const stillMissing = workList.filter((c) => {
    const mp3Exists = fs.existsSync(path.join(CACHE_DIR, `${c.cacheKey}.mp3`));
    return c.hasFemale ? !(mp3Exists && upgradedLedger.has(c.cacheKey)) : !mp3Exists;
  });
  console.log(`[batch-mode] After draining ledger: ${stillMissing.length} chunks still missing.`);

  if (stillMissing.length === 0) {
    console.log(`\n=== BATCH API RUN COMPLETE (ALL CHUNKS PRESENT) ===`);
    console.log(`Saved this run: ${totalSaved} | Failed batches: ${totalFailedBatches}`);
    console.log(`Metered spend (ingested this run): ${tracker.formatLiveStats()}`);
    return;
  }

  const specs = buildBatchSpecs(stillMissing, batchSize);
  console.log(
    `[batch-mode] Prepared ${specs.length} new JSONL batches (${specs.filter((s) => s.kind === '2v').length} 2-voice + ${specs.filter((s) => s.kind === 'male').length} male, total requests=${specs.reduce((a, s) => a + s.lines.length, 0)}, maxActive=${maxActiveBatches})`,
  );

  const specMap = new Map(specs.map((s) => [s.id, s]));
  const activeIds = new Set();
  const unsubmittedQueue = specs.map((s) => s.id);

  async function submitNextFromQueue() {
    while (activeIds.size < maxActiveBatches && unsubmittedQueue.length > 0 && !tracker.isOverBudget()) {
      const id = unsubmittedQueue.shift();
      const spec = specMap.get(id);
      const inPath = path.join(os.tmpdir(), `mbs-batch-in-${id}-${Date.now()}.jsonl`);
      fs.writeFileSync(inPath, spec.lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
      let uploaded = null;
      try {
        uploaded = await ai.files.upload({
          file: inPath,
          config: { mimeType: 'application/jsonl', displayName: `mbs-2v-${id}` },
        });
        const job = await ai.batches.create({
          model,
          src: uploaded.name,
          config: { displayName: `mbs-2v-${id}` },
        });
        ledger.jobs[id] = {
          id,
          kind: spec.kind,
          jobName: job.name,
          inputFile: uploaded.name,
          requests: spec.lines.length,
          status: 'submitted',
          submittedAt: new Date().toISOString(),
        };
        saveBatchLedger(ledger);
        activeIds.add(id);
        console.log(`[batch-submitted] ${id} (${spec.kind}, ${spec.lines.length} reqs) -> ${job.name} (active=${activeIds.size}, queued=${unsubmittedQueue.length})`);
      } catch (err) {
        if (uploaded?.name) await ai.files.delete({ name: uploaded.name }).catch(() => {});
        const msg = String(err?.message || err || '');
        if (/429|RESOURCE_EXHAUSTED|concurrent_tokens|quota/i.test(msg)) {
          unsubmittedQueue.unshift(id);
          if (activeIds.size > 0) {
            console.log(`[batch-backpressure] Concurrent batch token cap reached (active=${activeIds.size}, queued=${unsubmittedQueue.length}); waiting for an active batch to finish.`);
            break;
          }
          console.log(`[batch-cooldown] Concurrent batch tokens still releasing on server; waiting 25s before retrying ${id}...`);
          await new Promise((r) => setTimeout(r, 25000));
          continue;
        }
        throw err;
      } finally {
        fs.rmSync(inPath, { force: true });
      }
    }
  }

  await submitNextFromQueue();

  let pollCycle = 0;
  while (activeIds.size > 0) {
    pollCycle++;
    await new Promise((r) => setTimeout(r, 20000));
    const statesCount = {};
    for (const id of Array.from(activeIds)) {
      const rec = ledger.jobs[id];
      let jobObj;
      try {
        jobObj = await ai.batches.get({ name: rec.jobName });
      } catch (err) {
        console.warn(`[batch-poll-warn] ${id}: ${err.message || err}`);
        continue;
      }
      const st = jobObj.state || 'UNKNOWN';
      statesCount[st] = (statesCount[st] || 0) + 1;

      if (terminal.has(st)) {
        activeIds.delete(id);
        if (st === 'JOB_STATE_SUCCEEDED') {
          const { savedChunks, rowErrors } = await ingestSucceededBatch(rec, jobObj);
          totalSaved += savedChunks;
          ledger.jobs[id] = { ...rec, status: 'ingested', savedChunks, rowErrors, finishedAt: new Date().toISOString() };
          saveBatchLedger(ledger);
        } else {
          totalFailedBatches++;
          console.error(`[batch-failed] ${id} (${rec.jobName}): ${st} ${JSON.stringify(jobObj.error || {})}`);
          if (rec.inputFile) await ai.files.delete({ name: rec.inputFile }).catch(() => {});
          ledger.jobs[id] = { ...rec, status: 'failed', state: st, error: jobObj.error || null };
          saveBatchLedger(ledger);
        }
        await submitNextFromQueue();
      }
    }
    if (pollCycle % 3 === 0 || activeIds.size === 0) {
      console.log(
        `[batch-status] poll=${pollCycle} active=${activeIds.size} queued=${unsubmittedQueue.length} saved=${totalSaved} failedBatches=${totalFailedBatches} states=${JSON.stringify(statesCount)} | ${tracker.formatLiveStats()}`,
      );
    }
  }

  console.log(`\n=== BATCH API RUN COMPLETE ===`);
  console.log(`Saved chunks: ${totalSaved} | Failed batches: ${totalFailedBatches}`);
  console.log(`Metered spend: ${tracker.formatLiveStats()}`);
  if (totalFailedBatches > 0) process.exit(1);
}

async function runPool(items, concurrency, shouldStop, worker) {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (idx < items.length) {
      if (shouldStop()) break;
      const item = items[idx++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function main() {
  const argv = process.argv.slice(2);
  const model = readFlagValue(argv, '--model') || DEFAULT_BULK_TTS_MODEL;
  const batchMode = argv.includes('--batch');
  const tier = batchMode
    ? 'batch'
    : (readFlagValue(argv, '--tier') || 'flex').toLowerCase() === 'standard'
      ? 'standard'
      : 'flex';
  const booksArg = readFlagValue(argv, '--books');
  const dryRun = argv.includes('--dry-run');
  const verifyOnly = argv.includes('--verify-only');
  const syncGcs = argv.includes('--sync-gcs');
  const concurrency = parsePositiveIntFlag(argv, '--concurrency', 18);
  const batchSize = parsePositiveIntFlag(argv, '--batch-size', 500);
  const maxActiveBatches = parsePositiveIntFlag(argv, '--max-active-batches', 10);
  const sample = parsePositiveIntFlag(argv, '--sample', null);
  const maxUsd = parsePositiveFloatFlag(argv, '--max-usd', DEFAULT_MAX_USD);

  if (!fs.existsSync(TAGS_PATH)) {
    throw new Error(`Missing ${TAGS_PATH}. Run scripts/tag-female-dialogue.mjs first.`);
  }
  const tagsDoc = JSON.parse(fs.readFileSync(TAGS_PATH, 'utf8'));
  const upgradedLedger = loadUpgradedLedger();

  const bookFilter = booksArg
    ? new Set(booksArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))
    : null;

  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const books = db.prepare('SELECT id, book_order FROM books ORDER BY book_order').all();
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

  const allChunks = [];
  const seenKeys = new Set();
  for (const b of books) {
    if (bookFilter && !bookFilter.has(b.id)) continue;
    const chNums = Array.from(byChapter.keys())
      .filter((k) => k.startsWith(`${b.id}:`))
      .map((k) => Number(k.split(':')[1]))
      .sort((a, c) => a - c);
    for (const ch of chNums) {
      const key = `${b.id}:${ch}`;
      const verses = byChapter.get(key);
      const chapterTag = tagsDoc.chapters?.[key] || null;
      const chChunks = buildTwoVoiceChapterChunks(b.id, ch, verses, chapterTag, { model });
      for (const c of chChunks) {
        if (seenKeys.has(c.cacheKey)) continue;
        seenKeys.add(c.cacheKey);
        allChunks.push(c);
      }
    }
  }

  const pending = [];
  let cachedMaleReuse = 0;
  let cachedTwoVoiceReuse = 0;
  let pendingPureMale = 0;
  let pendingTwoVoiceNew = 0;
  let pendingTwoVoiceUpgrade = 0;

  for (const c of allChunks) {
    const mp3Exists = fs.existsSync(path.join(CACHE_DIR, `${c.cacheKey}.mp3`));
    if (c.hasFemale) {
      if (mp3Exists && upgradedLedger.has(c.cacheKey)) {
        cachedTwoVoiceReuse++;
      } else {
        if (mp3Exists) pendingTwoVoiceUpgrade++;
        else pendingTwoVoiceNew++;
        pending.push(c);
      }
    } else {
      if (mp3Exists) {
        cachedMaleReuse++;
      } else {
        pendingPureMale++;
        pending.push(c);
      }
    }
  }

  const pendingChars = pending.reduce((s, c) => s + c.chars, 0);
  const est = estimateTtsCost({ model, tier, chars: pendingChars, lang: 'zh' });
  const gcs = getGcsCacheConfig();

  console.log(
    `[prewarm-2voice] total_unique_chunks=${allChunks.length} | reuse_male=${cachedMaleReuse} reuse_2v=${cachedTwoVoiceReuse} | pending=${pending.length} (male=${pendingPureMale}, 2v_new=${pendingTwoVoiceNew}, 2v_upgrade=${pendingTwoVoiceUpgrade}) | pending_chars=${pendingChars}`,
  );
  console.log(
    `[prewarm-2voice] model=${model} tier=${tier} concurrency=${concurrency} maxUsd=$${maxUsd} gcs=${gcs.enabled ? `gs://${gcs.bucket}/${gcs.prefix}` : 'disabled'} | rough_est=${(est.estSec / 3600).toFixed(1)}h ~$${est.estUsd.toFixed(2)}`,
  );

  if (verifyOnly) {
    console.log(pending.length === 0 ? '[verify-only] PASS: 100% of target chunks are present and 2-voice upgraded!' : `[verify-only] INCOMPLETE: ${pending.length} chunks still pending.`);
    process.exit(pending.length === 0 ? 0 : 1);
  }

  if (dryRun || pending.length === 0) {
    if (batchMode && pending.length > 0) {
      const specs = buildBatchSpecs(sample ? pending.slice(0, sample) : pending, batchSize);
      console.log(
        `[dry-run batch] ${specs.length} batches (${specs.filter((s) => s.kind === '2v').length} 2v + ${specs.filter((s) => s.kind === 'male').length} male, total requests=${specs.reduce((a, s) => a + s.lines.length, 0)}, maxActive=${maxActiveBatches})`,
      );
    }
    if (pending.length === 0) console.log('[prewarm-2voice] All target chunks are already cached & upgraded!');
    return;
  }

  // Process 2-voice female upgrades first, then remaining books in canonical order
  pending.sort((a, b) => Number(b.hasFemale) - Number(a.hasFemale));
  const workList = sample ? pending.slice(0, sample) : pending;

  const ai = new GoogleGenAI({ httpOptions: { apiVersion: 'v1beta' } });
  if (batchMode) {
    await runBatchApiMode({
      ai,
      workList,
      allChunks,
      model,
      maxUsd,
      batchSize,
      maxActiveBatches,
      syncGcs,
      upgradedLedger,
    });
    return;
  }
  const tracker = new CostTracker({ model, maxUsd, tier });
  const startedAt = Date.now();
  let completed = 0;
  let completed2v = 0;
  let failed = 0;
  let consecutiveFailures = 0;
  let stopReason = null;

  await runPool(
    workList,
    concurrency,
    () => tracker.isOverBudget() || Boolean(stopReason),
    async (chunk) => {
      try {
        if (chunk.hasFemale) {
          await renderAndSaveTwoVoiceChunk(ai, chunk, { tier, syncGcs }, tracker);
          upgradedLedger.add(chunk.cacheKey);
          completed2v++;
        } else {
          const res = await synthesizeTurnBuffer(
            ai,
            { text: chunk.rawText, gender: 'male', model: chunk.model, tier, label: chunk.label },
            tracker,
          );
          await saveAudioToCache(chunk.cacheKey, res.buf, { isWav: res.isWav, syncGcs });
        }
        completed++;
        consecutiveFailures = 0;
        if (completed % 50 === 0 || completed === workList.length) {
          saveUpgradedLedger(upgradedLedger);
          const elapsedSec = (Date.now() - startedAt) / 1000;
          const rate = completed / Math.max(1, elapsedSec);
          const remMin = ((workList.length - completed) / Math.max(0.01, rate) / 60).toFixed(1);
          console.log(
            `[progress ${completed}/${workList.length}] 2v=${completed2v} fail=${failed} | ${rate.toFixed(1)} ch/s ETA ${remMin}m | ${tracker.formatLiveStats()}`,
          );
        }
      } catch (err) {
        failed++;
        consecutiveFailures++;
        const msg = String(err?.message || err || '');
        console.error(`[ERROR] ${chunk.label}: ${msg}`);
        if (err?.isDailyRpd || /DAILY_RPD_EXCEEDED|requests per day/i.test(msg)) {
          stopReason = `Daily RPD limit reached: ${msg}`;
        } else if (consecutiveFailures >= 8) {
          stopReason = `Stopped early after ${consecutiveFailures} consecutive failures (last: ${msg})`;
        }
      }
    },
  );

  saveUpgradedLedger(upgradedLedger);
  console.log(`\n=== 2-VOICE PREWARM RUN COMPLETE ===`);
  console.log(`Completed: ${completed}/${workList.length} (2-voice stitched: ${completed2v}, failed: ${failed})`);
  console.log(`Metered spend: ${tracker.formatLiveStats()}`);
  if (stopReason) console.warn(`[STOPPED] ${stopReason}`);
  if (tracker.isOverBudget()) {
    console.warn(`Stopped early due to --max-usd=$${maxUsd} budget cap. Re-run with higher --max-usd to resume seamlessly.`);
  }
  if (failed > 0 || stopReason) process.exit(1);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
