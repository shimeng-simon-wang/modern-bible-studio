#!/usr/bin/env node
/**
 * Resumable mirror for free Public-Domain (CC0) Berean Standard Bible (BSB) human audio
 * from audio.bible.helloao.org into Google Cloud Storage (`bsb-human/<narrator>/<BOOK>_<CH>.mp3`).
 *
 * Zero TTS API cost ($0.00); streams directly from upstream into GCS without filling local disk.
 *
 * Usage:
 *   AUDIO_CACHE_GCS_BUCKET=joyfuldrinking-modern-bible-audio \
 *     node --no-warnings scripts/mirror-bsb-audio.mjs --narrator=souer --concurrency=16
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { resolveGcsAccessToken } from '../server/gcs-cache.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');

export const VALID_BSB_NARRATORS = ['souer', 'david', 'hays'];

export function buildBsbGcsObjectName(narrator, bookId, chapter, prefix = 'bsb-human/') {
  const cleanPrefix = String(prefix || 'bsb-human/').replace(/^\/+/, '').replace(/\/*$/, '/');
  return `${cleanPrefix}${String(narrator).toLowerCase()}/${String(bookId).toUpperCase()}_${Number(chapter)}.mp3`;
}

function readArg(argv, flag, fallback = '') {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
    if (a === flag && argv[i + 1]) return argv[i + 1];
  }
  return fallback;
}

async function listExistingGcsObjects(bucket, prefix, token) {
  const existing = new Set();
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      prefix,
      fields: 'nextPageToken,items(name,size)',
      maxResults: '1000',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o?${params.toString()}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`GCS list failed (HTTP ${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    for (const item of data.items || []) {
      if (Number(item.size || 0) > 1000) {
        existing.add(item.name);
      }
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return existing;
}

async function mirrorOne({ bucket, objectName, sourceUrl, token }) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const srcRes = await fetch(sourceUrl);
      if (!srcRes.ok) {
        throw new Error(`Upstream HTTP ${srcRes.status}`);
      }
      const buf = Buffer.from(await srcRes.arrayBuffer());
      if (buf.length < 1000) {
        throw new Error(`Upstream audio unexpectedly small (${buf.length} bytes)`);
      }

      const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`;
      const upRes = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
        body: buf,
      });
      if (!upRes.ok) {
        throw new Error(`GCS upload HTTP ${upRes.status}: ${(await upRes.text()).slice(0, 200)}`);
      }
      return buf.length;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  const narrator = readArg(argv, '--narrator', 'souer').toLowerCase();
  if (!VALID_BSB_NARRATORS.includes(narrator)) {
    throw new Error(`Invalid narrator '${narrator}'. Must be one of: ${VALID_BSB_NARRATORS.join(', ')}`);
  }
  const bucket = readArg(argv, '--bucket', process.env.AUDIO_CACHE_GCS_BUCKET || 'joyfuldrinking-modern-bible-audio');
  const concurrency = Math.max(1, Math.min(32, Number(readArg(argv, '--concurrency', '16')) || 16));
  const limit = Number(readArg(argv, '--limit', '0')) || 0;
  const dryRun = argv.includes('--dry-run');

  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const rows = db
    .prepare(
      `SELECT c.book_id, c.chapter, c.bsb_audio_links_json
       FROM chapters c
       JOIN books b ON b.id = c.book_id
       ORDER BY b.book_order, c.chapter`,
    )
    .all();
  db.close();

  const tasks = [];
  for (const r of rows) {
    let links = {};
    try {
      links = JSON.parse(r.bsb_audio_links_json || '{}');
    } catch {
      links = {};
    }
    const sourceUrl = links[narrator];
    if (!sourceUrl) continue;
    tasks.push({
      bookId: r.book_id,
      chapter: r.chapter,
      sourceUrl,
      objectName: buildBsbGcsObjectName(narrator, r.book_id, r.chapter),
    });
  }

  console.log(`BSB Mirror plan: narrator=${narrator}, totalChapters=${tasks.length}, bucket=gs://${bucket}`);
  const token = await resolveGcsAccessToken();
  if (!token) {
    throw new Error('No GCS access token available (set GCP_SA_KEY_JSON or CLOUDSDK_AUTH_ACCESS_TOKEN).');
  }

  const existing = await listExistingGcsObjects(bucket, `bsb-human/${narrator}/`, token);
  let pending = tasks.filter((t) => !existing.has(t.objectName));
  if (limit > 0) pending = pending.slice(0, limit);

  console.log(`Already in GCS: ${existing.size} | Pending to mirror: ${pending.length}`);
  if (dryRun || pending.length === 0) {
    console.log(dryRun ? 'Dry-run complete.' : 'All chapters already mirrored!');
    return;
  }

  let nextIdx = 0;
  let completed = 0;
  let totalBytes = 0;
  const failures = [];
  const startedAt = Date.now();

  const worker = async () => {
    while (true) {
      const i = nextIdx++;
      if (i >= pending.length) return;
      const item = pending[i];
      try {
        const freshToken = await resolveGcsAccessToken();
        const bytes = await mirrorOne({
          bucket,
          objectName: item.objectName,
          sourceUrl: item.sourceUrl,
          token: freshToken,
        });
        totalBytes += bytes;
        completed++;
        if (completed % 50 === 0 || completed === pending.length) {
          const elapsedSec = Math.max(1, (Date.now() - startedAt) / 1000);
          const mb = (totalBytes / (1024 * 1024)).toFixed(1);
          const rate = (totalBytes / (1024 * 1024) / elapsedSec).toFixed(1);
          console.log(
            `[${completed}/${pending.length}] mirrored (${existing.size + completed}/${tasks.length} total) · ${mb} MB · ${rate} MB/s`,
          );
        }
      } catch (err) {
        failures.push({ ref: `${item.bookId} ${item.chapter}`, error: err.message });
        console.error(`[FAIL] ${item.bookId} ${item.chapter}: ${err.message}`);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `Mirror finished in ${elapsedSec}s: ${completed} uploaded (${(totalBytes / (1024 * 1024)).toFixed(1)} MB), ${existing.size} skipped, ${failures.length} failed.`,
  );
  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
