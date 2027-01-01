/**
 * Gemini 3.8 Flash / Flash-Lite TTS engine with:
 *  - Real-time low-latency PCM streaming (`stream: true`, 24 kHz audio/l16 mono)
 *  - Single-speaker AND structured Multi-Speaker Dramatic Narration (`speech_config.speakers` + `speech_metadata.speaker`)
 *  - Curated Voice Design personas (`voice_lce9ffuevaxv`, etc.) + live `/v1beta/voices` discovery + prebuilt voices
 *  - 3-tier cache: Local disk (64 kbps MP3 via ffmpeg / WAV fallback) -> Optional GCS bucket (`AUDIO_CACHE_GCS_BUCKET`) -> Live TTS stream
 *  - Transparent TTS-only Mandarin Biblical pronunciation pre-processor
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { applyPronunciationLexicon } from './pronunciation.mjs';
import { fetchFromGcsCache, getGcsCacheConfig, uploadToGcsCache } from './gcs-cache.mjs';
import { pipeFileToResponse } from './file-stream.mjs';
import { pruneDiskCacheByBytes, touchCacheFile } from './disk-cache.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
export const CACHE_DIR = process.env.AUDIO_CACHE_DIR || path.join(ROOT, 'data', 'audio_cache');

export const TTS_MODELS = [
  {
    id: 'gemini-3.8-flash-lite-tts',
    label: 'Gemini 3.8 Flash-Lite TTS (Fast · Recommended)',
    description: 'Low-latency everyday Scripture reading and real-time streaming.',
  },
  {
    id: 'gemini-3.8-flash-tts',
    label: 'Gemini 3.8 Flash TTS (Studio Expressive)',
    description: 'Highest acoustic fidelity, multi-voice dramatic acting, and nuanced long-form narration.',
  },
];

/**
 * Curated Voice Design personas (stored in project via Gemini Voice Design) + Prebuilt voices.
 * Charon is the locked Documentary Male Narrator from the Gospel of Luke series (Ep 1-9, ZH & EN);
 * voice_lce9ffuevaxv is the Mandarin Cinematic Epic Female Narrator from the Ruth series.
 */
export const VOICE_PRESETS = [
  {
    id: 'voice_a9q5t4vjrjca',
    label: '🎙 温厚男中音 · 全本 66 卷男女双声 (Mandarin Baritone + Female Dialogue)',
    langHint: 'zh',
    source: 'voice-design',
    gender: 'male',
    defaultStyle:
      'Standard Mainland Mandarin Chinese (Putonghua / 标准普通话), pure native Beijing/CCTV broadcast pronunciation, zero foreign accent and zero Cantonese inflection; warm, composed, trustworthy documentary Bible narration with natural unhurried phrasing',
    previewText: '太初，道已经存在，道与上帝同在，道就是上帝。',
  },
  {
    id: 'Charon',
    label: 'Charon · 路加福音男声旁白 (Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'male',
    defaultStyle: 'warm, dignified, steady documentary Bible narrator with crisp unhurried chest tone',
    previewText: '太初，道已经存在，道与上帝同在，道就是上帝。',
  },
  {
    id: 'voice_nhak3au5oc3r',
    label: '✦ 沉静男中音 · Voice Design (Mandarin Psalms Baritone)',
    langHint: 'zh',
    source: 'voice-design',
    gender: 'male',
    defaultStyle: 'warm, deep, serene evening Scripture meditation with crisp unhurried Mandarin diction',
    previewText: '耶和华是我的牧者，我一无所缺。祂使我重新得力，为自己的名引导我走正义之路。',
  },
  {
    id: 'voice_ec7iun0e8cyo',
    label: '✦ 温润沉稳男声 · Voice Design (Noble Boaz Mandarin)',
    langHint: 'zh',
    source: 'voice-design',
    gender: 'male',
    defaultStyle: 'noble, protective, warm resonant baritone narration with gentle dignity',
    previewText: '愿耶和华报答你的善行，愿你从以色列的上帝耶和华那里得到丰厚的赏赐，因为你来投靠在祂的翅膀下。',
  },
  {
    id: 'voice_y6j9265km5m3',
    label: '✦ 路加福音温情男声 · Voice Design (Luke Jesus Warm Male ZH)',
    langHint: 'zh',
    source: 'voice-design',
    gender: 'male',
    defaultStyle: 'compassionate, intimate, natural conversational Mandarin speaking gently and sincerely',
    previewText: '上帝爱世人，甚至把祂的独生子赐给他们，使一切信祂的人不致灭亡，反得永生。',
  },
  {
    id: 'Orus',
    label: 'Orus · 沉稳学者男声 (Book of Luke Scholar · Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'male',
    defaultStyle: 'cultured, clear, steady male narrator with composed scholarly cadence',
    previewText: '因此，如今那些在基督耶稣里的人不被定罪，因为赐人生命之圣灵的律已经在基督耶稣里使我获得自由。',
  },
  {
    id: 'Schedar',
    label: 'Schedar · 明朗叙事男声 (Book of Luke Cast · Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'male',
    defaultStyle: 'clear, earnest, balanced everyday male Bible storyteller',
    previewText: '不要惧怕！我给你们带来大喜的好消息，是关乎万民的。',
  },
  {
    id: 'Iapetus',
    label: 'Iapetus · 浑厚温和男中音 (Warm Baritone · Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'male',
    defaultStyle: 'deep, warm, unhurried resonant baritone narration with quiet authority',
    previewText: '你们要休息，要知道我是上帝；我必在列国中被尊崇，在全地上被尊崇。',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir · 宏阔叙事男声 (Epic Storyteller · Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'male',
    defaultStyle: 'expressive, clear, resonant male storyteller with strong narrative presence',
    previewText: '起初，上帝创造了天地。大地混沌荒凉，深渊一片黑暗，上帝的灵运行在水面上。',
  },
  {
    id: 'voice_2t9rpu90g1v9',
    label: '✦ Contemplative Baritone EN · Voice Design (BSB Psalms)',
    langHint: 'en',
    source: 'voice-design',
    gender: 'male',
    defaultStyle: 'warm, deep, calm American English baritone reading with serene spiritual reverence',
    previewText: 'Even though I walk through the valley of the shadow of death, I will fear no evil, for You are with me.',
  },
  {
    id: 'voice_lce9ffuevaxv',
    label: '✦ 诗意叙事女声 · 路得记旁白 (Voice Design · 已预缓存约翰/罗马书)',
    langHint: 'zh',
    source: 'voice-design',
    gender: 'female',
    defaultStyle: 'warm, reverent, unhurried Mandarin Scripture narration with literary clarity',
    previewText: '耶和华是我的牧者，我一无所缺。祂让我躺卧在青草地上，领我到宁静的水边。',
  },
  {
    id: 'voice_c3xnhygcxzz1',
    label: '✦ 慈祥长辈女声 · Voice Design (Aged Naomi Mandarin)',
    langHint: 'zh',
    source: 'voice-design',
    gender: 'female',
    defaultStyle: 'tender, weathered, deeply loving older mother speaking with quiet warmth',
    previewText: '女儿啊，愿耶和华恩待你们，就像你们恩待我一样。',
  },
  {
    id: 'voice_gmh79klmgxws',
    label: '✦ Cinematic Narrator EN · Voice Design (English)',
    langHint: 'en',
    source: 'voice-design',
    gender: 'female',
    defaultStyle: 'warm, evocative, dignified English Scripture narration with luminous clarity',
    previewText: 'The LORD is my shepherd; I shall not want. He makes me lie down in green pastures.',
  },
  {
    id: 'Sulafat',
    label: 'Sulafat · Warm Devotional (Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'female',
    defaultStyle: 'warm, calm, reverent devotional narration at a gentle, unhurried pace',
    previewText: '耶和华是我的牧者，我一无所缺。The LORD is my shepherd; I shall not want.',
  },
  {
    id: 'Vindemiatrix',
    label: 'Vindemiatrix · Gentle & Reflective (Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'female',
    defaultStyle: 'soft, peaceful, meditative Scripture reading with clear articulation',
    previewText: '你去哪里，我就去哪里；你住在哪里，我就住在哪里。',
  },
  {
    id: 'Gacrux',
    label: 'Gacrux · Mature Narrator (Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'female',
    defaultStyle: 'rich, mature, dignified literary narration suitable for Gospels and Epistles',
    previewText: '我们知道，上帝使万事互相效力，叫爱祂的人，就是按祂旨意蒙召的人得益处。',
  },
  {
    id: 'Achernar',
    label: 'Achernar · Soft & Clear (Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'female',
    defaultStyle: 'gentle, clear, expressive reading suitable for Psalms and Ruth',
    previewText: '不要逼我撇你而去，你去哪里，我就去哪里。',
  },
  {
    id: 'Kore',
    label: 'Kore · Crisp Study Reader (Prebuilt)',
    langHint: 'bilingual',
    source: 'prebuilt',
    gender: 'female',
    defaultStyle: 'clear, articulate, balanced narration ideal for bilingual study',
    previewText: 'In the beginning was the Word, and the Word was with God, and the Word was God.',
  },
];

if (process.env.GEMINI_ZH_VOICE_ID && !VOICE_PRESETS.some((v) => v.id === process.env.GEMINI_ZH_VOICE_ID)) {
  VOICE_PRESETS.unshift({
    id: process.env.GEMINI_ZH_VOICE_ID,
    label: `✦ Custom Voice (${process.env.GEMINI_ZH_VOICE_ID})`,
    langHint: 'zh',
    source: 'voice-design',
    gender: 'unknown',
    defaultStyle: 'warm, reverent, unhurried Mandarin Scripture narration',
    previewText: '耶和华是我的牧者，我一无所缺。',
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

let discoveredVoicesCache = null;
let discoveredVoicesAt = 0;
const DISCOVER_TTL_MS = 10 * 60 * 1000;

/**
 * Discovers any additional stored Voice Design personas from GET /v1beta/voices
 * and merges them cleanly with VOICE_PRESETS (cached for 10 minutes).
 */
export async function getAvailableVoices({ forceRefresh = false, fetchImpl = fetch } = {}) {
  const base = [...VOICE_PRESETS];
  if (!process.env.GEMINI_API_KEY) {
    return base;
  }

  const now = Date.now();
  if (!forceRefresh && discoveredVoicesCache && now - discoveredVoicesAt < DISCOVER_TTL_MS) {
    return mergeVoiceLists(base, discoveredVoicesCache);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetchImpl(
        'https://generativelanguage.googleapis.com/v1beta/voices?type=prompted&pageSize=100',
        {
          headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY },
          signal: controller.signal,
        },
      );
      if (res.ok) {
        const data = await res.json();
        const customList = (data.voices || [])
          .filter((v) => v?.id && String(v.id).startsWith('voice_'))
          .map((v) => {
            const lc = String(v.language_code || '').toLowerCase();
            const langHint = lc.startsWith('en') ? 'en' : lc.startsWith('zh') || lc.startsWith('cmn') ? 'zh' : 'bilingual';
            return {
              id: v.id,
              label: `✦ ${v.display_name || v.id} (Voice Design)`,
              langHint,
              source: 'voice-design',
              gender: v.gender || 'unknown',
              languageCode: v.language_code || null,
              defaultStyle:
                langHint === 'en'
                  ? 'warm, clear, expressive English Scripture narration'
                  : 'warm, clear, unhurried Mandarin Scripture narration',
              previewText:
                langHint === 'en'
                  ? 'The LORD is my shepherd; I shall not want.'
                  : '耶和华是我的牧者，我一无所缺。',
            };
          });
        discoveredVoicesCache = customList;
        discoveredVoicesAt = now;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Non-fatal: fall back cleanly to curated VOICE_PRESETS
  }

  return mergeVoiceLists(base, discoveredVoicesCache || []);
}

export function mergeVoiceLists(primary, discovered) {
  const seen = new Set(primary.map((v) => v.id));
  const merged = [...primary];
  for (const v of discovered) {
    if (!seen.has(v.id)) {
      seen.add(v.id);
      merged.push(v);
    }
  }
  return merged;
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

export function computeAudioCacheKey({ model, voice, style, spokenText, turns, speakers }) {
  if (Array.isArray(turns) && turns.length > 0 && Array.isArray(speakers) && speakers.length > 0) {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify({ v: 2, mode: 'multi-speaker', model, speakers, turns }))
      .digest('hex')
      .slice(0, 32);
  }
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ v: 1, model, voice, style, spokenText }))
    .digest('hex')
    .slice(0, 32);
}

/**
 * Pure request builder for Gemini 3.8 TTS Interactions API supporting both:
 *  - Single-speaker: `speech_config: [{ voice }]`
 *  - Multi-speaker dramatic cast: `speech_config: { speakers: [{ speaker, voice }, ...] }`
 *    with per-turn `speech_metadata: { speaker, style }`.
 */
export function buildTtsInteractionRequest({
  model = 'gemini-3.8-flash-lite-tts',
  voice = VOICE_PRESETS[0].id,
  style = 'warm, calm, clear Scripture narration',
  spokenText = '',
  turns = null,
  speakers = null,
  stream = true,
  mimeType = null,
  serviceTier = null,
} = {}) {
  const isMulti = Array.isArray(turns) && turns.length > 0 && Array.isArray(speakers) && speakers.length >= 2;
  const resolvedMime = mimeType || (stream ? 'audio/l16' : 'audio/wav');

  const req = {
    model,
    store: false,
    input: [
      {
        type: 'user_input',
        content: isMulti
          ? turns.map((t) => ({
              type: 'text',
              text: t.text,
              annotations: [
                {
                  type: 'speech_metadata',
                  speaker: t.speaker,
                  ...(t.style ? { style: t.style } : {}),
                },
              ],
            }))
          : [
              {
                type: 'text',
                text: spokenText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style,
                  },
                ],
              },
            ],
      },
    ],
    response_format: { type: 'audio', mime_type: resolvedMime },
    generation_config: {
      speech_config: isMulti
        ? {
            speakers: speakers.map((s) => ({ speaker: s.speaker, voice: s.voice })),
          }
        : [{ voice }],
    },
    ...(stream ? { stream: true } : {}),
    ...(serviceTier && serviceTier !== 'standard' ? { service_tier: serviceTier } : {}),
  };

  return req;
}

export function findCachedAudio(cacheKey, cacheDir = CACHE_DIR) {
  const mp3Path = path.join(cacheDir, `${cacheKey}.mp3`);
  if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 200) {
    return { filePath: mp3Path, mimeType: 'audio/mpeg' };
  }
  const wavPath = path.join(cacheDir, `${cacheKey}.wav`);
  if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 200) {
    return { filePath: wavPath, mimeType: 'audio/wav' };
  }
  return null;
}

/**
 * Saves WAV or raw 24 kHz 16-bit LE PCM bytes to local 64 kbps MP3 cache (with WAV fallback)
 * and optionally mirrors to GCS if AUDIO_CACHE_GCS_BUCKET is set.
 */
export async function saveAudioToCache(
  cacheKey,
  audioBuffer,
  { isWav = false, cacheDir = CACHE_DIR, syncGcs = true, awaitGcs = false } = {},
) {
  if (!audioBuffer || audioBuffer.length < 400) return null;
  fs.mkdirSync(cacheDir, { recursive: true });
  const wavTmp = path.join(cacheDir, `${cacheKey}.tmp.${process.pid}.${Date.now()}.wav`);
  const mp3Tmp = path.join(cacheDir, `${cacheKey}.tmp.${process.pid}.${Date.now()}.mp3`);
  const mp3Final = path.join(cacheDir, `${cacheKey}.mp3`);
  const wavFinal = path.join(cacheDir, `${cacheKey}.wav`);

  const wavBuf = isWav
    ? audioBuffer
    : Buffer.concat([buildWavHeader(audioBuffer.length, 24000, 1, 16), audioBuffer]);
  fs.writeFileSync(wavTmp, wavBuf);

  let savedPath = wavFinal;
  let savedMime = 'audio/wav';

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
    savedPath = mp3Final;
    savedMime = 'audio/mpeg';
  } catch {
    if (fs.existsSync(mp3Tmp)) fs.unlinkSync(mp3Tmp);
    fs.renameSync(wavTmp, wavFinal);
  }

  if (syncGcs && getGcsCacheConfig().enabled) {
    const doUpload = async () => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const ok = await uploadToGcsCache(cacheKey, savedPath, savedMime);
          if (ok) return true;
        } catch (err) {
          if (attempt === 3) console.warn('[tts gcs cache upload warning]', err.message);
        }
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
      return false;
    };
    if (awaitGcs) {
      await doUpload();
    } else {
      doUpload().catch((err) => {
        console.warn('[tts gcs cache upload warning]', err.message);
      });
    }
  }

  pruneDiskCacheByBytes(cacheDir, undefined, { keepPath: savedPath });
  return { filePath: savedPath, mimeType: savedMime };
}

export function isDynamicTtsAllowed(env = process.env) {
  return String(env.ALLOW_DYNAMIC_TTS || '').toLowerCase() === 'true';
}

export function getCacheStats(cacheDir = CACHE_DIR, { includeBucket = !process.env.K_SERVICE } = {}) {
  const gcs = getGcsCacheConfig();
  const baseBucket = includeBucket ? { gcsBucket: gcs.bucket || null } : {};
  if (!fs.existsSync(cacheDir)) {
    return {
      files: 0,
      totalMb: 0,
      gcsEnabled: gcs.enabled,
      ...baseBucket,
      dynamicTtsEnabled: isDynamicTtsAllowed(),
    };
  }
  let files = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(cacheDir)) {
    if (name.includes('.tmp.')) continue;
    if (name.endsWith('.mp3') || name.endsWith('.wav')) {
      try {
        const size = fs.statSync(path.join(cacheDir, name)).size;
        files++;
        bytes += size;
      } catch {
        // Ignore transient concurrent cache write/eviction races
      }
    }
  }
  return {
    files,
    totalMb: Math.round((bytes / 1024 / 1024) * 100) / 100,
    gcsEnabled: gcs.enabled,
    ...baseBucket,
    dynamicTtsEnabled: isDynamicTtsAllowed(),
  };
}

/**
 * Serves pre-warmed/cached TTS audio from local disk cache -> GCS read/write-through cache.
 * Dynamic live TTS generation/streaming is disabled by default unless ALLOW_DYNAMIC_TTS=true.
 */
export async function handleTtsStreamRequest(req, res) {
  const {
    text = '',
    lang = 'zh',
    model = 'gemini-3.8-flash-lite-tts',
    voice = VOICE_PRESETS[0].id,
    style,
    turns = null,
    speakers = null,
    bypassCache = false,
  } = req.body || {};

  const allowedModel = TTS_MODELS.some((m) => m.id === model)
    ? model
    : 'gemini-3.8-flash-lite-tts';

  const hasMultiTurns = Array.isArray(turns) && turns.length > 0 && Array.isArray(speakers) && speakers.length > 0;

  let totalAppliedRules = 0;
  let cacheKey;
  let interactionReq;

  if (hasMultiTurns) {
    const cleanTurns = [];
    let totalChars = 0;
    for (const t of turns) {
      const tText = String(t?.text || '').trim();
      const tSpeaker = String(t?.speaker || '').trim();
      if (!tText || !tSpeaker) continue;
      totalChars += tText.length;
      const { spokenText, appliedRules } = applyPronunciationLexicon(tText, lang);
      totalAppliedRules += appliedRules.length;
      cleanTurns.push({
        speaker: tSpeaker,
        text: spokenText,
        style: typeof t.style === 'string' && t.style.trim() ? t.style.trim() : undefined,
      });
    }
    if (cleanTurns.length === 0) {
      return res.status(400).json({ error: 'turns must contain non-empty speaker text' });
    }
    if (totalChars > 5000) {
      return res.status(400).json({ error: 'dramatic turns chunk exceeds 5000 characters' });
    }

    const activeSpeakerNames = new Set(cleanTurns.map((t) => t.speaker));
    const cleanSpeakers = speakers
      .filter((s) => s?.speaker && s?.voice && activeSpeakerNames.has(s.speaker))
      .map((s) => ({ speaker: String(s.speaker), voice: String(s.voice) }));

    if (cleanSpeakers.length === 0) {
      return res.status(400).json({ error: 'speakers must match active turns' });
    }

    if (cleanSpeakers.length === 1) {
      // Degenerate single-speaker dramatic chunk -> use single-speaker schema cleanly
      const singleVoice = cleanSpeakers[0].voice;
      const singleStyle = cleanTurns[0].style || 'warm, calm, clear Scripture narration';
      const joinedText = cleanTurns.map((t) => t.text).join(lang === 'en' ? ' ' : '\n');
      cacheKey = computeAudioCacheKey({
        model: allowedModel,
        voice: singleVoice,
        style: singleStyle,
        spokenText: joinedText,
      });
      interactionReq = buildTtsInteractionRequest({
        model: allowedModel,
        voice: singleVoice,
        style: singleStyle,
        spokenText: joinedText,
        stream: true,
      });
    } else {
      cacheKey = computeAudioCacheKey({
        model: allowedModel,
        speakers: cleanSpeakers,
        turns: cleanTurns,
      });
      interactionReq = buildTtsInteractionRequest({
        model: allowedModel,
        speakers: cleanSpeakers,
        turns: cleanTurns,
        stream: true,
      });
    }
  } else {
    const rawText = String(text || '').trim();
    if (!rawText) {
      return res.status(400).json({ error: 'text is required' });
    }
    if (rawText.length > 4000) {
      return res.status(400).json({ error: 'text chunk exceeds 4000 characters' });
    }

    const preset = VOICE_PRESETS.find((v) => v.id === voice);
    const resolvedStyle =
      typeof style === 'string' && style.trim()
        ? style.trim()
        : preset?.defaultStyle || 'warm, calm, clear Scripture narration';

    const { spokenText, appliedRules } = applyPronunciationLexicon(rawText, lang);
    totalAppliedRules = appliedRules.length;
    cacheKey = computeAudioCacheKey({
      model: allowedModel,
      voice,
      style: resolvedStyle,
      spokenText,
    });
    interactionReq = buildTtsInteractionRequest({
      model: allowedModel,
      voice,
      style: resolvedStyle,
      spokenText,
      stream: true,
    });
  }

  res.setHeader('X-Cache-Key', cacheKey);
  res.setHeader('X-Applied-Lexicon-Count', String(totalAppliedRules));

  if (!bypassCache) {
    const localHit = findCachedAudio(cacheKey);
    if (localHit) {
      touchCacheFile(localHit.filePath);
      res.setHeader('Content-Type', localHit.mimeType);
      res.setHeader('X-Audio-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      pipeFileToResponse(res, localHit.filePath);
      return;
    }

    if (getGcsCacheConfig().enabled) {
      const gcsHit = await fetchFromGcsCache(cacheKey, CACHE_DIR);
      if (gcsHit) {
        pruneDiskCacheByBytes(CACHE_DIR, undefined, { keepPath: gcsHit.filePath });
        res.setHeader('Content-Type', gcsHit.mimeType);
        res.setHeader('X-Audio-Cache', 'HIT-GCS');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        pipeFileToResponse(res, gcsHit.filePath);
        return;
      }
    }
  }

  if (!isDynamicTtsAllowed()) {
    return res.status(404).json({
      error: '本段朗读音频尚未缓存，请在音频菜单中改选其他音轨 · Audio for this passage isn’t available yet — try another track.',
      cacheKey,
    });
  }

  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured; live TTS streaming unavailable.',
    });
  }

  try {
    const ai = getClient();
    const stream = await ai.interactions.create(interactionReq);

    res.setHeader('Content-Type', 'audio/l16; rate=24000; channels=1');
    res.setHeader('X-Audio-Cache', 'MISS-STREAM');
    res.setHeader('X-Sample-Rate', '24000');
    res.setHeader('Transfer-Encoding', 'chunked');
    res.flushHeaders?.();

    const pcmChunks = [];
    let clientDisconnected = false;
    // req 'close' never fires once express.json() consumed the body; the response socket is authoritative.
    res.on('close', () => {
      if (!res.writableFinished) clientDisconnected = true;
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

    // Synthesis completed (already paid for) -> cache it even if the listener navigated away mid-stream
    if (pcmChunks.length > 0) {
      const fullPcm = Buffer.concat(pcmChunks);
      saveAudioToCache(cacheKey, fullPcm, { isWav: false }).catch((err) => {
        console.warn('[tts cache save warning]', err.message);
      });
    }
  } catch (err) {
    console.error('[tts stream error]', err);
    if (!res.headersSent) {
      res.status(502).json({ error: err.message || 'TTS synthesis failed' });
    } else if (!res.writableEnded) {
      // Abort the socket so the client sees a failed (not silently truncated) stream
      res.destroy(err instanceof Error ? err : new Error('TTS synthesis failed'));
    }
  }
}

/**
 * 1-click Voice Audition endpoint: synthesizes & caches a short Psalm 23 / Ruth sample
 * using the requested voice and model.
 */
export async function handleTtsPreviewRequest(req, res) {
  const { voice = VOICE_PRESETS[0].id, model = 'gemini-3.8-flash-lite-tts', lang } = req.body || {};
  const voices = await getAvailableVoices();
  const matched = voices.find((v) => v.id === voice);
  const resolvedLang = lang || (matched?.langHint === 'en' ? 'en' : 'zh');
  const previewText =
    matched?.previewText ||
    (resolvedLang === 'en'
      ? 'The LORD is my shepherd; I shall not want.'
      : '耶和华是我的牧者，我一无所缺。');

  req.body = {
    text: previewText,
    lang: resolvedLang,
    model,
    voice,
    style: matched?.defaultStyle,
  };
  return handleTtsStreamRequest(req, res);
}
