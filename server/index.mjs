#!/usr/bin/env node
/**
 * Modern Bible Studio — Express API + Static PWA Server.
 * Binds to 127.0.0.1 locally and 0.0.0.0 on Cloud Run (K_SERVICE), honoring PORT (default 8080).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { BibleStore } from './db.mjs';
import {
  TTS_MODELS,
  VOICE_PRESETS,
  getAvailableVoices,
  getCacheStats,
  handleTtsPreviewRequest,
  handleTtsStreamRequest,
  isDynamicTtsAllowed,
} from './tts.mjs';
import { buildChapterDramaticScript } from './dramatic.mjs';
import {
  getChapterStudioAudio,
  getStudioAudioStats,
  getStudioChaptersByBook,
  handleStudioAudioRequest,
  loadStudioAudioManifest,
} from './studio-audio.mjs';
import { createBsbAudioHandler } from './bsb-audio.mjs';
import {
  getCachedZhBookIds,
  getCachedZhVoicesForChapter,
  getMirroredBsbNarrators,
} from './prewarmed-audio.mjs';
import {
  applyPronunciationLexicon,
  deletePronunciationEntry,
  loadPronunciationLexicon,
  upsertPronunciationEntry,
} from './pronunciation.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');

export function createApp({ dbPath } = {}) {
  const app = express();
  const store = new BibleStore(dbPath);
  let embedClient = null;

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      stats: store.getStats(),
      studioAudio: getStudioAudioStats(),
      cachedZhBooks: getCachedZhBookIds(),
      mirroredBsbNarrators: getMirroredBsbNarrators(),
      tts: {
        configured: Boolean(process.env.GEMINI_API_KEY),
        dynamicGenerationEnabled: isDynamicTtsAllowed(),
        models: TTS_MODELS,
        voices: VOICE_PRESETS,
        cache: getCacheStats(),
      },
    });
  });

  app.get('/api/books', (_req, res) => {
    const studioByBook = getStudioChaptersByBook();
    const cachedZhSet = new Set(getCachedZhBookIds());
    const books = store.listBooks().map((b) => ({
      ...b,
      studioChapters: studioByBook[b.id] || [],
      hasCachedZhAudio: cachedZhSet.has(b.id),
    }));
    res.json({ books });
  });

  app.get('/api/books/:bookId', (req, res) => {
    const book = store.getBook(req.params.bookId);
    if (!book) return res.status(404).json({ error: 'Book not found' });
    return res.json(book);
  });

  app.get('/api/chapters/:bookId/:chapter', (req, res) => {
    const data = store.getChapter(req.params.bookId, req.params.chapter);
    if (!data) return res.status(404).json({ error: 'Chapter not found' });
    const mirroredBsbNarrators = getMirroredBsbNarrators();
    const cachedBsbLinks = {};
    for (const narrator of mirroredBsbNarrators) {
      if (data.bsbAudioLinks?.[narrator]) {
        cachedBsbLinks[narrator] = data.bsbAudioLinks[narrator];
      }
    }
    return res.json({
      ...data,
      bsbAudioLinks: cachedBsbLinks,
      studioAudio: getChapterStudioAudio(data.book.id, data.chapter),
      cachedZhVoices: getCachedZhVoicesForChapter(data.book.id, data.chapter),
      mirroredBsbNarrators,
    });
  });

  app.get('/api/studio-audio/manifest', (_req, res) => {
    res.json(loadStudioAudioManifest());
  });

  app.get('/api/studio-audio/:bookId/:chapter/:lang', handleStudioAudioRequest);
  app.get('/api/bsb-audio/:narrator/:bookId/:chapter', createBsbAudioHandler(store));

  // Verbatim multi-voice dramatic narration script for any narrative chapter
  app.get('/api/chapters/:bookId/:chapter/dramatic-script', (req, res) => {
    const data = store.getChapter(req.params.bookId, req.params.chapter);
    if (!data) return res.status(404).json({ error: 'Chapter not found' });
    const lang = String(req.query.lang || 'zh');
    const zhScript = String(req.query.script || (lang === 'zh-Hant' ? 'cmncbt' : 'cmncbs'));
    const usePrebuiltFallback = req.query.prebuilt === '1';
    const script = buildChapterDramaticScript({
      bookId: data.book.id,
      chapter: data.chapter,
      verses: data.verses,
      lang: lang === 'en' ? 'en' : lang === 'zh-Hant' ? 'zh-Hant' : 'zh',
      zhScript: zhScript === 'cmncbt' ? 'cmncbt' : 'cmncbs',
      usePrebuiltFallback,
    });
    return res.json(script);
  });

  app.get('/api/interlinear/:bookId/:chapter', async (req, res) => {
    const chapterData = store.getChapter(req.params.bookId, req.params.chapter);
    if (!chapterData) return res.status(404).json({ error: 'Chapter not found' });
    try {
      const payload = await store.getInterlinear(chapterData.book.id, chapterData.chapter);
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const rawMode = String(req.query.mode || 'fts');
    const mode = rawMode === 'semantic' || rawMode === 'hybrid' ? rawMode : 'fts';
    const rawLimit = Math.floor(Number(req.query.limit || 25));
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 25;

    if (!q) {
      return res.json({ query: '', mode, reference: null, results: [], semantic: [] });
    }

    const fts = store.searchFullText(q, limit);
    let semantic = [];

    if ((mode === 'semantic' || mode === 'hybrid') && process.env.GEMINI_API_KEY) {
      try {
        if (!embedClient) embedClient = new GoogleGenAI({});
        const embRes = await embedClient.models.embedContent({
          model: 'gemini-embedding-2',
          contents: [{ role: 'user', parts: [{ text: q }] }],
          config: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 256 },
        });
        const vec = embRes.embeddings?.[0]?.values;
        if (vec) {
          semantic = store.semanticSearchByVector(vec, 10);
        }
      } catch (err) {
        console.warn('[semantic search fallback]', err.message);
      }
    }

    return res.json({
      query: q,
      mode,
      reference: fts.reference,
      results: fts.results,
      semantic,
    });
  });

  // TTS config (with live /v1beta/voices custom Voice Design discovery), preview, and streaming
  app.get('/api/tts/config', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const voices = await getAvailableVoices({ forceRefresh });
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY),
      models: TTS_MODELS,
      voices,
      cache: getCacheStats(),
    });
  });

  app.post('/api/tts/preview', handleTtsPreviewRequest);
  app.post('/api/tts/stream', handleTtsStreamRequest);

  // Pronunciation lexicon API (TTS-only overrides)
  app.get('/api/lexicon', (_req, res) => {
    res.json(loadPronunciationLexicon());
  });

  app.post('/api/lexicon/preview', (req, res) => {
    const { text = '', lang = 'zh' } = req.body || {};
    res.json(applyPronunciationLexicon(String(text), String(lang)));
  });

  // Lexicon edits re-key every cached TTS passage, so writes are admin-only in production:
  // allowed with a matching X-Admin-Token when LEXICON_ADMIN_TOKEN is set, else only outside Cloud Run.
  const canWriteLexicon = (req) => {
    const token = process.env.LEXICON_ADMIN_TOKEN;
    if (token) return req.get('x-admin-token') === token;
    return !process.env.K_SERVICE;
  };

  app.post('/api/lexicon', (req, res) => {
    if (!canWriteLexicon(req)) {
      return res.status(403).json({ error: '发音词典在线编辑已锁定 · Lexicon editing is disabled on this server.' });
    }
    try {
      const { source, spoken, lang = 'zh', notes = '' } = req.body || {};
      const result = upsertPronunciationEntry({ source, spoken, lang, notes });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/lexicon/:id', (req, res) => {
    if (!canWriteLexicon(req)) {
      return res.status(403).json({ error: '发音词典在线编辑已锁定 · Lexicon editing is disabled on this server.' });
    }
    const deleted = deletePronunciationEntry(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Entry not found' });
    return res.json({ deleted: true, lexicon: loadPronunciationLexicon() });
  });

  // Unknown API routes -> JSON 404 (never the SPA shell or an HTML error page)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Serve built frontend in production / verification mode
  if (fs.existsSync(DIST_DIR)) {
    app.get('/sw.js', (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      next();
    });
    app.get('/manifest.webmanifest', (_req, res, next) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      next();
    });
    app.use(express.static(DIST_DIR));
    // Missing hashed bundles must 404 (not return the SPA shell as 200 with text/html)
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Not found');
    });
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  // JSON error handler: malformed JSON bodies -> 400, everything else -> 500, never leaking stack traces
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    const status = Number(err?.status || err?.statusCode) || 500;
    if (status >= 500) console.error('[server error]', req.method, req.originalUrl, err);
    if (res.headersSent) return res.end();
    const message = status === 400 && err?.type === 'entity.parse.failed' ? 'Malformed JSON body' : status >= 500 ? 'Internal server error' : err?.message || 'Request error';
    return res.status(status).json({ error: message });
  });

  return { app, store };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PORT = Number(process.env.PORT || 8080);
  const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
  const { app, store } = createApp();

  const server = app.listen(PORT, HOST, () => {
    console.log(`Modern Bible Studio running at http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
