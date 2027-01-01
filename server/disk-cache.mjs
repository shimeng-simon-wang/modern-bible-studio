/**
 * Byte-budgeted LRU eviction for local audio cache directories (prevents Cloud Run /tmp tmpfs OOM).
 * Scans recursively for .mp3 / .wav files (ignoring in-flight .tmp. writes) and evicts oldest mtime first.
 */
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_MAX_AUDIO_CACHE_BYTES = Number(
  process.env.AUDIO_CACHE_MAX_BYTES || 180 * 1024 * 1024,
);

/** Touches file mtime on cache hit so LRU eviction preserves actively played audio. */
export function touchCacheFile(filePath) {
  try {
    const now = new Date();
    fs.utimesSync(filePath, now, now);
  } catch {
    // Non-fatal on read-only or racing filesystems
  }
}

function collectAudioFiles(dir, out = []) {
  if (!dir || !fs.existsSync(dir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectAudioFiles(full, out);
      continue;
    }
    if (entry.name.includes('.tmp.')) continue;
    if (!entry.name.endsWith('.mp3') && !entry.name.endsWith('.wav')) continue;
    try {
      const st = fs.statSync(full);
      if (st.isFile()) {
        out.push({ full, size: st.size, mtimeMs: st.mtimeMs });
      }
    } catch {
      // Ignore concurrent eviction races
    }
  }
  return out;
}

/**
 * Evicts the least-recently-used audio files under `rootDir` until total bytes <= `maxBytes`.
 * Optional `keepPath` protects a file that was just written/served from immediate eviction.
 */
export function pruneDiskCacheByBytes(
  rootDir,
  maxBytes = DEFAULT_MAX_AUDIO_CACHE_BYTES,
  { keepPath = null } = {},
) {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    return { removed: 0, remainingBytes: 0 };
  }
  const files = collectAudioFiles(rootDir);
  let totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  if (totalBytes <= maxBytes) {
    return { removed: 0, remainingBytes: totalBytes };
  }

  const resolvedKeep = keepPath ? path.resolve(keepPath) : null;
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);

  let removed = 0;
  for (const item of files) {
    if (totalBytes <= maxBytes) break;
    if (resolvedKeep && path.resolve(item.full) === resolvedKeep) continue;
    try {
      fs.unlinkSync(item.full);
      totalBytes -= item.size;
      removed++;
    } catch {
      // Ignore concurrent deletion
    }
  }
  return { removed, remainingBytes: Math.max(0, totalBytes) };
}
