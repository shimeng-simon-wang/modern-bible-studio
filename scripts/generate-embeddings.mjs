#!/usr/bin/env node
/**
 * Generates compact bilingual semantic embeddings (256-dim, gemini-embedding-2)
 * for all 1,189 chapters so users can search concepts in Chinese or English
 * (e.g., "面对焦虑", "kinsman-redeemer", "饶恕") across the entire 66-book Bible.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { GoogleGenAI } from '@google/genai';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = process.env.BIBLE_DB_PATH || path.join(ROOT, 'data', 'bible.db');
const OUT_PATH = path.join(ROOT, 'data', 'pilot_embeddings.json');
const MODEL = 'gemini-embedding-2';
const DIMS = 256;
const BATCH_SIZE = 40;

function roundVec(values) {
  // Normalize L2 so cosine similarity is a fast dot product
  let norm = 0;
  for (const v of values) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return values.map((v) => Math.round((v / norm) * 10000) / 10000);
}

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required.');
  }

  const ai = new GoogleGenAI({});
  const db = new DatabaseSync(DB_PATH, { readOnly: true });

  const existing = fs.existsSync(OUT_PATH)
    ? JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'))
    : { model: MODEL, dims: DIMS, entries: [] };

  const existingMap = new Map(existing.entries.map((e) => [`${e.book_id}:${e.chapter}`, e]));

  const chapters = db
    .prepare(`
      SELECT c.book_id, c.chapter, c.curated_summary_json,
             b.name_en, b.name_zh_hans, b.genre_en, b.genre_zh
      FROM chapters c
      JOIN books b ON b.id = c.book_id
      ORDER BY b.book_order, c.chapter
    `)
    .all();

  const getHeadings = db.prepare(`
    SELECT DISTINCT heading FROM verses
    WHERE book_id = ? AND chapter = ? AND heading IS NOT NULL AND translation IN ('cmncbs', 'bsb')
  `);
  const getSample = db.prepare(`
    SELECT translation, text FROM verses
    WHERE book_id = ? AND chapter = ? AND translation IN ('cmncbs', 'bsb')
    ORDER BY verse_start LIMIT 12
  `);

  const forceRefreshAll = process.argv.includes('--refresh-all') || process.argv.includes('--refresh-curated');
  const forcePilotRefresh = process.argv.includes('--refresh-pilot');
  const todo = [];

  for (const ch of chapters) {
    const key = `${ch.book_id}:${ch.chapter}`;
    const hasCurated = Boolean(ch.curated_summary_json);
    if (existingMap.has(key) && !forceRefreshAll && !(forcePilotRefresh && hasCurated)) continue;

    const curated = hasCurated ? JSON.parse(ch.curated_summary_json) : null;
    const headings = getHeadings.all(ch.book_id, ch.chapter).map((h) => h.heading).join(' · ');
    const sampleRows = getSample.all(ch.book_id, ch.chapter);
    const zhSample = sampleRows.filter((r) => r.translation === 'cmncbs').map((r) => r.text).join(' ').slice(0, 320);
    const enSample = sampleRows.filter((r) => r.translation === 'bsb').map((r) => r.text).join(' ').slice(0, 320);

    const docText = [
      `${ch.name_zh_hans} ${ch.name_en} Chapter ${ch.chapter} (${ch.genre_zh} / ${ch.genre_en})`,
      headings ? `Headings: ${headings}` : '',
      curated ? `Summary: ${curated.title_zh} ${curated.summary_zh} ${curated.title_en} ${curated.summary_en}` : '',
      `ZH: ${zhSample}`,
      `EN: ${enSample}`,
    ]
      .filter(Boolean)
      .join('\n');

    todo.push({
      key,
      book_id: ch.book_id,
      chapter: ch.chapter,
      docText,
      snippet_zh: curated ? `${curated.title_zh}：${curated.summary_zh}` : zhSample.slice(0, 140),
      snippet_en: curated ? `${curated.title_en}: ${curated.summary_en}` : enSample.slice(0, 160),
    });
  }

  console.log(`[embeddings] ${todo.length} chapters to embed with ${MODEL} (${DIMS}-dim)...`);

  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    const batch = todo.slice(i, i + BATCH_SIZE);
    const response = await ai.models.embedContent({
      model: MODEL,
      contents: batch.map((item) => ({ role: 'user', parts: [{ text: item.docText }] })),
      config: {
        taskType: 'RETRIEVAL_DOCUMENT',
        outputDimensionality: DIMS,
      },
    });

    const embs = response.embeddings || [];
    if (embs.length !== batch.length) {
      throw new Error(`Expected ${batch.length} embeddings, got ${embs.length}`);
    }
    for (let j = 0; j < batch.length; j++) {
      const item = batch[j];
      const vec = embs[j]?.values;
      if (!vec) continue;
      existingMap.set(item.key, {
        book_id: item.book_id,
        chapter: item.chapter,
        vector: roundVec(vec),
        snippet_zh: item.snippet_zh,
        snippet_en: item.snippet_en,
      });
    }
    console.log(`[embeddings] ${Math.min(i + BATCH_SIZE, todo.length)}/${todo.length} embedded`);
  }

  const outObj = {
    model: MODEL,
    dims: DIMS,
    entries: Array.from(existingMap.values()),
  };
  const tmp = `${OUT_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(outObj), 'utf8');
  fs.renameSync(tmp, OUT_PATH);
  db.close();

  const mb = (fs.statSync(OUT_PATH).size / 1024 / 1024).toFixed(2);
  console.log(`Saved ${outObj.entries.length} chapter embeddings to ${OUT_PATH} (${mb} MB).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
