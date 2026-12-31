/**
 * Gemini 3.8 Flash / Flash-Lite TTS engine with:
 *  - Real-time low-latency PCM streaming (`stream: true`, 24 kHz audio/l16 mono)
 *  - Automatic write-through disk cache (MP3 via ffmpeg if available, else WAV)
 *  - Transparent TTS-only Mandarin Biblical pronunciation pre-processor
 *  - Curated warm devotional voice presets + custom Voice Design ID support
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { applyPronunciationLexicon } from './pronunciation.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CACHE_DIR = process.env.AUDIO_CACHE_DIR || path.join(ROOT, 'data', 'audio_cache');

export const TTS_MODELS = [
  {
    id: 'gemini-3.8-flash-lite-tts',
    label: 'Gemini 3.8 Flash-Lite TTS (Fast · Recommended)',
    description: 'Low-latency everyday Scripture reading and real-time streaming.',
  },
  {
    id: 'gemini-3.8-flash-tts',
    label: 'Gemini 3.8 Flash TTS (Studio Expressive)',
    description: 'Highest acoustic fidelity and nuanced long-form narration.',
  },
];

export const VOICE_PRESETS = [
  { id: 'Sulafat', label: 'Sulafat · Warm Devotional', langHint: 'bilingual', defaultStyle: 'warm, calm, reverent devotional narration at a gentle, unhurried pace' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix · Gentle & Reflective', langHint: 'bilingual', defaultStyle: 'soft, peaceful, meditative Scripture reading with clear articulation' },
  { id: 'Charon', label: 'Charon · Grounded Storyteller', langHint: 'bilingual', defaultStyle: 'steady, clear, warm male narration with natural pauses between sentences' },
  { id: 'Gacrux', label: 'Gacrux · Mature Narrator', langHint: 'bilingual', defaultStyle: 'rich, mature, dignified literary narration suitable for Gospels and Epistles' },
  { id: 'Achernar', label: 'Achernar · Soft & Clear', langHint: 'bilingual', defaultStyle: 'gentle, clear, expressive reading suitable for Psalms and Ruth' },
  { id: 'Kore', label: 'Kore · Crisp Study Reader', langHint: 'bilingual', defaultStyle: 'clear, articulate, balanced narration ideal for bilingual study' },
];

if (process.env.GEMINI_ZH_VOICE_ID) {
  VOICE_PRESETS.unshift({
    id: process.env.GEMINI_ZH_VOICE_ID,
    label: 'Custom Voice Design Persona',
    langHint: 'zh',
    defaultStyle: 'warm, reverent, unhurried Mandarin Scripture narration',
  });
}

let cachedClient = null;
function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ httpOptions: { apiVersion: 'v1beta' } });
  }
  return cachedClient;
}

export function buildWavHeader(pcmByteLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmByteLength, 40);
  return header;
}

export function computeAudioCacheKey({ model, voice, style, spokenText }) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ v: 1, model, voice, style, spokenText }))
    .digest('hex')
    .slice(0, 32);
}

export function findCachedAudio(cacheKey) {
  const mp3Path = path.join(CACHE_DIR, `${cacheKey}.mp3`);
  if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 200) {
    return { filePath: mp3Path, mimeType: 'audio/mpeg' };
  }
  const wavPath = path.join(CACHE_DIR, `${cacheKey}.wav`);
  if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 200) {
    return { filePath: wavPath, mimeType: 'audio/wav' };
  }
  return null;
}

async function savePcmToCache(cacheKey, pcmBuffer) {
  if (!pcmBuffer || pcmBuffer.length < 400) return;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const wavTmp = path.join(CACHE_DIR, `${cacheKey}.tmp.wav`);
  const mp3Tmp = path.join(CACHE_DIR, `${cacheKey}.tmp.mp3`);
  const mp3Final = path.join(CACHE_DIR, `${cacheKey}.mp3`);
  const wavFinal = path.join(CACHE_DIR, `${cacheKey}.wav`);

  const wavBuf = Buffer.concat([buildWavHeader(pcmBuffer.length, 24000, 1, 16), pcmBuffer]);
  fs.writeFileSync(wavTmp, wavBuf);

  try {
    await execFileAsync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', wavTmp,
      '-codec:a', 'libmp3lame',
      '-b:a', '64k',
      '-ac', '1',
      '-ar', '24000',
      mp3Tmp,
    ]);
    fs.renameSync(mp3Tmp, mp3Final);
    fs.unlinkSync(wavTmp);
  } catch {
    // Fallback cleanly to WAV if ffmpeg isn't installed
    if (fs.existsSync(mp3Tmp)) fs.unlinkSync(mp3Tmp);
    fs.renameSync(wavTmp, wavFinal);
  }
}

export function getCacheStats() {
  if (!fs.existsSync(CACHE_DIR)) {
    return { files: 0, totalMb: 0 };
  }
  let files = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(CACHE_DIR)) {
    if (name.endsWith('.mp3') || name.endsWith('.wav')) {
      files++;
      bytes += fs.statSync(path.join(CACHE_DIR, name)).size;
    }
  }
  return { files, totalMb: Math.round((bytes / 1024 / 1024) * 100) / 100 };
}

/**
 * Streams Gemini 3.8 TTS audio directly to an Express response while writing through
 * to disk cache on completion, or serves immediately from cache on hit.
 */
export async function handleTtsStreamRequest(req, res) {
  const {
    text = '',
    lang = 'zh',
    model = 'gemini-3.8-flash-lite-tts',
    voice = VOICE_PRESETS[0].id,
    style,
    bypassCache = false,
  } = req.body || {};

  const rawText = String(text || '').trim();
  if (!rawText) {
    return res.status(400).json({ error: 'text is required' });
  }
  if (rawText.length > 4000) {
    return res.status(400).json({ error: 'text chunk exceeds 4000 characters' });
  }

  const allowedModel = TTS_MODELS.some((m) => m.id === model)
    ? model
    : 'gemini-3.8-flash-lite-tts';
  const preset = VOICE_PRESETS.find((v) => v.id === voice);
  const resolvedStyle =
    typeof style === 'string' && style.trim()
      ? style.trim()
      : preset?.defaultStyle || 'warm, calm, clear Scripture narration';

  const { spokenText, appliedRules } = applyPronunciationLexicon(rawText, lang);
  const cacheKey = computeAudioCacheKey({
    model: allowedModel,
    voice,
    style: resolvedStyle,
    spokenText,
  });

  res.setHeader('X-Cache-Key', cacheKey);
  res.setHeader('X-Applied-Lexicon-Count', String(appliedRules.length));

  if (!bypassCache) {
    const cached = findCachedAudio(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('X-Audio-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      fs.createReadStream(cached.filePath).pipe(res);
      return;
    }
  }

  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured; live TTS streaming unavailable.',
    });
  }

  try {
    const ai = getClient();
    const stream = await ai.interactions.create({
      model: allowedModel,
      store: false,
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'text',
              text: spokenText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: resolvedStyle,
                },
              ],
            },
          ],
        },
      ],
      response_format: { type: 'audio', mime_type: 'audio/l16' },
      generation_config: {
        speech_config: [{ voice }],
      },
      stream: true,
    });

    res.setHeader('Content-Type', 'audio/l16; rate=24000; channels=1');
    res.setHeader('X-Audio-Cache', 'MISS-STREAM');
    res.setHeader('X-Sample-Rate', '24000');
    res.setHeader('Transfer-Encoding', 'chunked');
    res.flushHeaders?.();

    const pcmChunks = [];
    let clientDisconnected = false;
    req.on('close', () => {
      clientDisconnected = true;
    });

    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta?.type === 'audio' && event.delta?.data) {
        const chunk = Buffer.from(event.delta.data, 'base64');
        pcmChunks.push(chunk);
        if (!clientDisconnected && !res.writableEnded) {
          res.write(chunk);
        }
      }
    }

    if (!res.writableEnded) {
      res.end();
    }

    // Write through to disk cache asynchronously if the full stream completed
    if (!clientDisconnected && pcmChunks.length > 0) {
      const fullPcm = Buffer.concat(pcmChunks);
      savePcmToCache(cacheKey, fullPcm).catch((err) => {
        console.warn('[tts cache save warning]', err.message);
      });
    }
  } catch (err) {
    console.error('[tts stream error]', err);
    if (!res.headersSent) {
      res.status(502).json({ error: err.message || 'TTS synthesis failed' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
