/**
 * Availability registry for pre-warmed cached Mandarin narration & mirrored BSB human audio.
 * Ensures the UI ONLY offers audio modes/voices that are actually cached locally or in GCS
 * (zero dynamic runtime TTS generation/streaming).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
export const PREWARMED_MANIFEST_PATH = path.join(ROOT, 'data', 'prewarmed_audio_manifest.json');

let cachedManifest = null;
let cachedMtime = 0;

export function loadPrewarmedAudioManifest(manifestPath = PREWARMED_MANIFEST_PATH) {
  try {
    const st = fs.statSync(manifestPath);
    if (cachedManifest && cachedMtime === st.mtimeMs) {
      return cachedManifest;
    }
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    cachedManifest = parsed;
    cachedMtime = st.mtimeMs;
    return parsed;
  } catch {
    return { model: 'gemini-3.8-flash-lite-tts', voices: [], bsbMirroredNarrators: ['souer'] };
  }
}

/**
 * Returns pre-cached Mandarin narration voices available for the given bookId & chapter.
 */
export function getCachedZhVoicesForChapter(bookId, _chapter, manifestPath = PREWARMED_MANIFEST_PATH) {
  const id = String(bookId || '').toUpperCase();
  const manifest = loadPrewarmedAudioManifest(manifestPath);
  return (manifest.voices || [])
    .filter((v) => Array.isArray(v.books) && v.books.includes(id))
    .map((v) => ({
      id: v.id,
      label: v.label,
      shortLabel: v.shortLabel || v.label,
      gender: v.gender || 'unknown',
      model: manifest.model || 'gemini-3.8-flash-lite-tts',
    }));
}

/**
 * Returns a Set/Array of book IDs that have pre-warmed cached Mandarin narration.
 */
export function getCachedZhBookIds(manifestPath = PREWARMED_MANIFEST_PATH) {
  const manifest = loadPrewarmedAudioManifest(manifestPath);
  const set = new Set();
  for (const v of manifest.voices || []) {
    for (const b of v.books || []) {
      set.add(String(b).toUpperCase());
    }
  }
  return Array.from(set);
}

export function getMirroredBsbNarrators(manifestPath = PREWARMED_MANIFEST_PATH) {
  const manifest = loadPrewarmedAudioManifest(manifestPath);
  return Array.isArray(manifest.bsbMirroredNarrators) && manifest.bsbMirroredNarrators.length > 0
    ? manifest.bsbMirroredNarrators
    : ['souer'];
}
