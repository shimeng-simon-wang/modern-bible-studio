/**
 * Public-Domain (CC0) Berean Standard Bible (BSB) Human Audio server with 3-tier read/write-through caching:
 *  1. Bounded local disk cache (`data/audio_cache/bsb-human/<narrator>/<BOOK>_<CH>.mp3`, max 25 chapters to keep Cloud Run tmpfs lean)
 *  2. Google Cloud Storage mirror (`gs://<AUDIO_CACHE_GCS_BUCKET>/bsb-human/<narrator>/<BOOK>_<CH>.mp3`)
 *  3. Upstream fallback (`audio.bible.helloao.org`) with automatic async GCS write-through
 *
 * Supports full HTTP 206 Range streaming for instant chapter timeline seeking and same-origin PWA playback.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGcsCacheConfig, resolveGcsAccessToken } from './gcs-cache.mjs';
import { getMirroredBsbNarrators } from './prewarmed-audio.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

export const VALID_BSB_NARRATORS = new Set(getMirroredBsbNarrators());
export const BSB_LOCAL_CACHE_DIR =
  process.env.BSB_AUDIO_CACHE_DIR || path.join(ROOT, 'data', 'audio_cache', 'bsb-human');
const MAX_LOCAL_BSB_FILES = Number(process.env.BSB_LOCAL_CACHE_MAX_FILES || 25);

export function buildBsbGcsObjectName(narrator, bookId, chapter, prefix = 'bsb-human/') {
  const cleanPrefix = String(prefix || 'bsb-human/').replace(/^\/+/, '').replace(/\/*$/, '/');
  return `${cleanPrefix}${String(narrator).toLowerCase()}/${String(bookId).toUpperCase()}_${Number(chapter)}.mp3`;
}

export function getBsbLocalFilePath(narrator, bookId, chapter, baseDir = BSB_LOCAL_CACHE_DIR) {
  return path.join(baseDir, String(narrator).toLowerCase(), `${String(bookId).toUpperCase()}_${Number(chapter)}.mp3`);
}

/**
 * Evicts oldest local cached BSB MP3s when exceeding MAX_LOCAL_BSB_FILES so Cloud Run tmpfs stays bounded.
 */
export function pruneLocalBsbCache(baseDir = BSB_LOCAL_CACHE_DIR, maxFiles = MAX_LOCAL_BSB_FILES) {
  try {
    if (!fs.existsSync(baseDir)) return 0;
    const files = [];
    for (const sub of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue;
      const subDir = path.join(baseDir, sub.name);
      for (const f of fs.readdirSync(subDir)) {
        if (!f.endsWith('.mp3')) continue;
        const full = path.join(subDir, f);
        try {
          const st = fs.statSync(full);
          files.push({ full, mtimeMs: st.mtimeMs });
        } catch {
          // ignore
        }
      }
    }
    if (files.length <= maxFiles) return 0;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let removed = 0;
    for (const item of files.slice(0, files.length - maxFiles)) {
      try {
        fs.unlinkSync(item.full);
        removed++;
      } catch {
        // ignore
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

async function fetchBsbFromGcs(
  narrator,
  bookId,
  chapter,
  localPath,
  { env = process.env, fetchImpl = fetch } = {},
) {
  const cfg = getGcsCacheConfig(env);
  if (!cfg.enabled) return false;
  const token = await resolveGcsAccessToken(env, fetchImpl);
  if (!token) return false;

  const objectName = buildBsbGcsObjectName(narrator, bookId, chapter);
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o/${encodeURIComponent(objectName)}?alt=media`;
  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return false;

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000) return false;

  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  const tmp = `${localPath}.gcs.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, localPath);
  return true;
}

async function uploadBsbBufferToGcs(
  narrator,
  bookId,
  chapter,
  buf,
  { env = process.env, fetchImpl = fetch } = {},
) {
  const cfg = getGcsCacheConfig(env);
  if (!cfg.enabled || !buf || buf.length < 1000) return false;
  const token = await resolveGcsAccessToken(env, fetchImpl);
  if (!token) return false;

  const objectName = buildBsbGcsObjectName(narrator, bookId, chapter);
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
    body: buf,
  });
  return res.ok;
}

function streamFileWithRange(req, res, filePath, cacheHeader) {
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

/**
 * Factory creating Express handler for GET /api/bsb-audio/:narrator/:bookId/:chapter
 */
export function createBsbAudioHandler(store, { baseDir = BSB_LOCAL_CACHE_DIR, fetchImpl = fetch } = {}) {
  return async function handleBsbAudioRequest(req, res) {
    const narrator = String(req.params.narrator || '').toLowerCase();
    if (!VALID_BSB_NARRATORS.has(narrator)) {
      return res.status(400).json({ error: `Unsupported BSB narrator '${narrator}'.` });
    }

    const chapterData = store.getChapter(req.params.bookId, req.params.chapter);
    if (!chapterData) {
      return res.status(404).json({ error: 'Chapter not found' });
    }
    const bookId = chapterData.book.id;
    const chapter = chapterData.chapter;
    const upstreamUrl = chapterData.bsbAudioLinks?.[narrator];
    if (!upstreamUrl) {
      return res.status(404).json({ error: `BSB narrator '${narrator}' not available for ${bookId} ${chapter}` });
    }

    const localPath = getBsbLocalFilePath(narrator, bookId, chapter, baseDir);
    if (fs.existsSync(localPath) && fs.statSync(localPath).size > 1000) {
      try {
        const now = new Date();
        fs.utimesSync(localPath, now, now);
      } catch {
        // ignore
      }
      return streamFileWithRange(req, res, localPath, 'HIT');
    }

    // Tier 2: GCS mirror (primary source for mirrored default narrator `souer`)
    try {
      const gotGcs = await fetchBsbFromGcs(narrator, bookId, chapter, localPath, { fetchImpl });
      if (gotGcs) {
        pruneLocalBsbCache(baseDir);
        return streamFileWithRange(req, res, localPath, 'HIT-GCS');
      }
    } catch (err) {
      console.warn('[bsb-audio gcs fetch warning]', err.message);
    }

    // Tier 3: Upstream HelloAO fallback + write-through to local & GCS
    try {
      const upRes = await fetchImpl(upstreamUrl);
      if (!upRes.ok) {
        return res.status(502).json({ error: `Upstream BSB audio failed (HTTP ${upRes.status})` });
      }
      const buf = Buffer.from(await upRes.arrayBuffer());
      if (buf.length < 1000) {
        return res.status(502).json({ error: 'Upstream BSB audio returned empty payload' });
      }
      fs.mkdirSync(path.dirname(localPath), { recursive: true });
      const tmp = `${localPath}.up.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, localPath);
      pruneLocalBsbCache(baseDir);

      // Write through to GCS asynchronously so future requests never leave GCP
      uploadBsbBufferToGcs(narrator, bookId, chapter, buf, { fetchImpl }).catch((err) => {
        console.warn('[bsb-audio gcs write-through warning]', err.message);
      });

      return streamFileWithRange(req, res, localPath, 'MISS-UPSTREAM');
    } catch (err) {
      return res.status(502).json({ error: err.message || 'Failed to fetch BSB audio' });
    }
  };
}
