/**
 * Pre-produced Studio Musical Audio-Drama manager (Ruth 1–4, Luke 1–10, cmncbs & BSB).
 *
 * Serves chapter-sliced 128 kbps stereo MP3s (including multi-voice cast, Lyria 4 chamber score,
 * and character singing) with full HTTP Range (206 Partial Content) seeking support and exact
 * verse-level sync timestamps from data/studio_audio_manifest.json.
 *
 * Storage lookup order:
 *  1. Local disk (${AUDIO_CACHE_DIR}/studio-dramas/<filename> or data/studio_audio/<filename>)
 *  2. Google Cloud Storage (${AUDIO_CACHE_GCS_BUCKET}/studio-dramas/<filename>) with local write-back
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CACHE_DIR } from './tts.mjs';
import { getGcsCacheConfig, resolveGcsAccessToken } from './gcs-cache.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export const STUDIO_MANIFEST_PATH = path.join(ROOT, 'data', 'studio_audio_manifest.json');
export const STUDIO_LOCAL_DIR =
  process.env.STUDIO_AUDIO_DIR || path.join(CACHE_DIR, 'studio-dramas');
const STUDIO_FALLBACK_DIR = path.join(ROOT, 'data', 'studio_audio');

let cachedManifest = null;
let cachedMtime = 0;

export function loadStudioAudioManifest(manifestPath = STUDIO_MANIFEST_PATH) {
  if (!fs.existsSync(manifestPath)) {
    return { version: 1, gcsPrefix: 'studio-dramas/', tracks: {} };
  }
  const stat = fs.statSync(manifestPath);
  if (cachedManifest && cachedMtime === stat.mtimeMs && manifestPath === STUDIO_MANIFEST_PATH) {
    return cachedManifest;
  }
  const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifestPath === STUDIO_MANIFEST_PATH) {
    cachedManifest = parsed;
    cachedMtime = stat.mtimeMs;
  }
  return parsed;
}

export function getStudioTrack(bookId, chapter, lang, manifestPath = STUDIO_MANIFEST_PATH) {
  const manifest = loadStudioAudioManifest(manifestPath);
  const key = `${String(bookId).toUpperCase()}:${Number(chapter)}:${String(lang).toLowerCase()}`;
  return manifest.tracks?.[key] || null;
}

export function getChapterStudioAudio(bookId, chapter, manifestPath = STUDIO_MANIFEST_PATH) {
  const zh = getStudioTrack(bookId, chapter, 'zh', manifestPath);
  const en = getStudioTrack(bookId, chapter, 'en', manifestPath);
  if (!zh && !en) return null;
  const toClient = (t) =>
    t
      ? {
          bookId: t.bookId,
          chapter: t.chapter,
          lang: t.lang,
          url: `/api/studio-audio/${t.bookId}/${t.chapter}/${t.lang}`,
          durationSec: t.durationSec,
          hasSinging: Boolean(t.hasSinging),
          canticles: t.canticles || [],
          sourceLabel: t.sourceLabel || '',
          verses: t.verses || [],
        }
      : null;
  return { zh: toClient(zh), en: toClient(en) };
}

export function getStudioAudioStats(manifestPath = STUDIO_MANIFEST_PATH) {
  const manifest = loadStudioAudioManifest(manifestPath);
  const tracks = Object.values(manifest.tracks || {});
  const books = Array.from(new Set(tracks.map((t) => t.bookId))).sort();
  return {
    tracks: tracks.length,
    books,
    totalDurationMin: Math.round((tracks.reduce((s, t) => s + (t.durationSec || 0), 0) / 60) * 10) / 10,
  };
}

export function getStudioChaptersByBook(manifestPath = STUDIO_MANIFEST_PATH) {
  const manifest = loadStudioAudioManifest(manifestPath);
  const map = {};
  for (const t of Object.values(manifest.tracks || {})) {
    if (!t?.bookId || !t?.chapter) continue;
    if (!map[t.bookId]) map[t.bookId] = new Set();
    map[t.bookId].add(Number(t.chapter));
  }
  const out = {};
  for (const [bookId, chSet] of Object.entries(map)) {
    out[bookId] = Array.from(chSet).sort((a, b) => a - b);
  }
  return out;
}

function findLocalStudioFile(filename) {
  for (const dir of [STUDIO_LOCAL_DIR, STUDIO_FALLBACK_DIR]) {
    const p = path.join(dir, filename);
    if (fs.existsSync(p) && fs.statSync(p).size > 1000) {
      return p;
    }
  }
  return null;
}

async function fetchStudioFileFromGcs(filename, gcsPrefix = 'studio-dramas/', { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = getGcsCacheConfig(env);
  if (!cfg.enabled) return null;
  const token = await resolveGcsAccessToken(env, fetchImpl);
  if (!token) return null;

  const cleanPrefix = String(gcsPrefix || 'studio-dramas/').replace(/^\/+/, '').replace(/\/*$/, '/');
  const objectName = `${cleanPrefix}${filename}`;
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o/${encodeURIComponent(objectName)}?alt=media`;

  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000) return null;

  fs.mkdirSync(STUDIO_LOCAL_DIR, { recursive: true });
  const dst = path.join(STUDIO_LOCAL_DIR, filename);
  const tmp = `${dst}.gcs.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dst);
  return dst;
}

/**
 * Streams a studio musical chapter MP3 with full HTTP Range (206) support for instant seeking.
 */
export async function handleStudioAudioRequest(req, res) {
  const { bookId, chapter, lang } = req.params;
  const manifest = loadStudioAudioManifest();
  const track = getStudioTrack(bookId, chapter, lang);
  if (!track || !track.filename) {
    return res.status(404).json({ error: 'Studio musical audio not found for this chapter' });
  }

  let filePath = findLocalStudioFile(track.filename);
  let cacheHeader = 'HIT';

  if (!filePath) {
    try {
      filePath = await fetchStudioFileFromGcs(track.filename, manifest.gcsPrefix || 'studio-dramas/');
      cacheHeader = 'HIT-GCS';
    } catch (err) {
      console.warn('[studio-audio gcs fetch warning]', err.message);
    }
  }

  if (!filePath) {
    return res.status(404).json({
      error: 'Studio musical audio file unavailable locally or in GCS.',
    });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Audio-Cache', cacheHeader);

  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!m) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(fileSize));
  fs.createReadStream(filePath).pipe(res);
}
