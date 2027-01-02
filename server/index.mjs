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
import { createLruCache, createRateLimiter } from './rate-limit.mjs';
import { buildBookSlugIndex, buildPageMeta, injectHtmlMeta } from './html-meta.mjs';
import { CalvinCommentaryStore } from './calvin.mjs';
import { InstitutesStore } from './institutes.mjs';
import { TopicsStore } from './topics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
].join('; ');

export function createApp({
  dbPath,
  calvinDbPath,
  institutesDbPath,
  topicsPath,
  readOnlyDb,
  semanticRateLimitMax = Number(process.env.SEMANTIC_RATE_LIMIT_MAX || 15),
  interlinearRateLimitMax = Number(process.env.INTERLINEAR_RATE_LIMIT_MAX || 60),
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const store = new BibleStore(dbPath, readOnlyDb !== undefined ? { readOnly: readOnlyDb } : undefined);
  const calvinStore = new CalvinCommentaryStore(calvinDbPath);
  const institutesStore = new InstitutesStore(institutesDbPath);
  const topicsStore = new TopicsStore(store, calvinStore, topicsPath);
  const origStoreClose = store.close.bind(store);
  store.close = () => {
    try {
      institutesStore.close();
    } finally {
      try {
        calvinStore.close();
      } finally {
        origStoreClose();
      }
    }
  };
  const allBooksList = store.listBooks();
  const bookById = new Map(allBooksList.map((b) => [b.id, b]));
  const bookSlugMap = buildBookSlugIndex(allBooksList);
  const embeddingCache = createLruCache(500);
  const semanticLimiter = createRateLimiter({ windowMs: 60_000, max: semanticRateLimitMax });
  const interlinearLimiter = createRateLimiter({ windowMs: 60_000, max: interlinearRateLimitMax });
  const commentaryLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });
  let embedClient = null;
  let cachedIndexHtml = null;
  let cachedIndexMtime = 0;

  const readIndexTemplate = () => {
    const indexPath = path.join(DIST_DIR, 'index.html');
    if (!fs.existsSync(indexPath)) return null;
    const st = fs.statSync(indexPath);
    if (!cachedIndexHtml || cachedIndexMtime !== st.mtimeMs) {
      cachedIndexHtml = fs.readFileSync(indexPath, 'utf8');
      cachedIndexMtime = st.mtimeMs;
    }
    return cachedIndexHtml;
  };

  // Baseline security headers on all responses (Modern Web Guidance)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=()');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (req.secure || req.get('x-forwarded-proto') === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Lexicon edits & forced voice discovery are admin-only in production:
  // allowed with a matching X-Admin-Token when LEXICON_ADMIN_TOKEN is set, else only outside Cloud Run.
  const canWriteLexicon = (req) => {
    const token = process.env.LEXICON_ADMIN_TOKEN;
    if (token) return req.get('x-admin-token') === token;
    return !process.env.K_SERVICE;
  };

  app.get('/robots.txt', (_req, res) => {
    const candidates = [path.join(DIST_DIR, 'robots.txt'), path.join(PUBLIC_DIR, 'robots.txt')];
    const file = candidates.find((p) => fs.existsSync(p));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('text/plain; charset=utf-8');
    if (file) return res.sendFile(file);
    return res.send('User-agent: *\nAllow: /\nDisallow: /api/\n');
  });

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      stats: store.getStats(),
      calvinCommentary: calvinStore.getStats(),
      institutes: institutesStore.getStats(),
      topics: topicsStore.getStats(),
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

  app.get('/api/institutes', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.json(institutesStore.listBooks());
  });

  app.get('/api/institutes/:book/:chapter', (req, res) => {
    const data = institutesStore.getChapter(req.params.book, req.params.chapter);
    if (!data) {
      return res.status(404).json({ error: '未找到该章《基督教要义》 · Institutes chapter not found.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    return res.json(data);
  });

  app.get('/api/topics', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.json(topicsStore.listTopics());
  });

  app.get('/api/topics/:slug', (req, res) => {
    const topic = topicsStore.getTopic(req.params.slug);
    if (!topic) {
      return res.status(404).json({ error: '未找到该主题精要 · Topic digest not found.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    return res.json(topic);
  });

  app.get('/api/books', (_req, res) => {
    const studioByBook = getStudioChaptersByBook();
    const cachedZhSet = new Set(getCachedZhBookIds());
    const books = store.listBooks().map((b) => ({
      ...b,
      studioChapters: studioByBook[b.id] || [],
      hasCachedZhAudio: cachedZhSet.has(b.id),
      calvinCoverage: calvinStore.getBookCoverage(b.id),
    }));
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.json({ books });
  });

  app.get('/api/books/:bookId', (req, res) => {
    const book = store.getBook(req.params.bookId);
    if (!book) return res.status(404).json({ error: 'Book not found' });
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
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
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return res.json({
      ...data,
      bsbAudioLinks: cachedBsbLinks,
      studioAudio: getChapterStudioAudio(data.book.id, data.chapter),
      cachedZhVoices: getCachedZhVoicesForChapter(data.book.id, data.chapter),
      mirroredBsbNarrators,
      hasCalvinCommentary: calvinStore.hasChapter(data.book.id, data.chapter),
      calvinBookLens: calvinStore.getBookLens(data.book.id),
      calvinChapterPreview: calvinStore.getChapterPreview(data.book.id, data.chapter),
      institutesRefs: institutesStore.getRefsForBibleChapter(data.book.id, data.chapter, 30),
    });
  });

  app.get('/api/studio-audio/manifest', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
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
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return res.json(script);
  });

  app.get('/api/interlinear/:bookId/:chapter', async (req, res) => {
    const chapterData = store.getChapter(req.params.bookId, req.params.chapter);
    if (!chapterData) return res.status(404).json({ error: 'Chapter not found' });
    const rl = interlinearLimiter.check(req.ip);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ error: '请求过于频繁，请稍后再试 · Too many interlinear requests.' });
    }
    try {
      const payload = await store.getInterlinear(chapterData.book.id, chapterData.chapter);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/commentary/calvin/search', (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 160);
    const rawLimit = Math.floor(Number(req.query.limit || 20));
    const limit = Number.isFinite(rawLimit) ? Math.min(40, Math.max(1, rawLimit)) : 20;
    if (!q) return res.json({ query: '', results: [] });
    const rl = commentaryLimiter.check(req.ip);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ error: '请求过于频繁，请稍后再试 · Too many commentary requests.' });
    }
    const results = calvinStore.searchDigests(q, bookById, limit);
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return res.json({ query: q, results });
  });

  app.get('/api/commentary/calvin/:bookId/:chapter', async (req, res) => {
    const chapterData = store.getChapter(req.params.bookId, req.params.chapter);
    if (!chapterData) return res.status(404).json({ error: 'Chapter not found' });
    const rl = commentaryLimiter.check(req.ip);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ error: '请求过于频繁，请稍后再试 · Too many commentary requests.' });
    }
    try {
      const maxVerse = chapterData.verses.reduce((m, v) => Math.max(m, v.verseEnd || v.verseStart), 0) || null;
      const payload = await calvinStore.getChapter(chapterData.book.id, chapterData.chapter, maxVerse);
      if (!payload) {
        return res.status(404).json({
          error: '加尔文未就本卷或本章撰写注释 · John Calvin did not write a commentary on this chapter.',
        });
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 160);
    const rawMode = String(req.query.mode || 'fts');
    const mode =
      rawMode === 'semantic' || rawMode === 'hybrid' || rawMode === 'calvin' ? rawMode : 'fts';
    const rawLimit = Math.floor(Number(req.query.limit || 25));
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 25;

    if (!q) {
      return res.json({ query: '', mode, reference: null, results: [], semantic: [], calvinResults: [], topicResults: [], institutesResults: [] });
    }

    const topicResults = topicsStore.searchTopics(q, 5);
    const institutesResults = institutesStore.search(q, mode === 'calvin' ? 12 : 6);

    if (mode === 'calvin') {
      const calvinResults = calvinStore.searchDigests(q, bookById, limit);
      return res.json({
        query: q,
        mode,
        reference: null,
        results: [],
        semantic: [],
        calvinResults,
        topicResults,
        institutesResults,
      });
    }

    const fts = store.searchFullText(q, limit);
    let semantic = [];
    let semanticRateLimited = false;

    if ((mode === 'semantic' || mode === 'hybrid') && process.env.GEMINI_API_KEY) {
      const cacheKey = q.toLowerCase();
      const cachedVec = embeddingCache.get(cacheKey);
      if (cachedVec) {
        semantic = store.semanticSearchByVector(cachedVec, 10);
      } else {
        const rl = semanticLimiter.check(req.ip);
        if (!rl.allowed) {
          semanticRateLimited = true;
          res.setHeader('Retry-After', String(rl.retryAfterSec));
        } else {
          try {
            if (!embedClient) embedClient = new GoogleGenAI({});
            const embRes = await embedClient.models.embedContent({
              model: 'gemini-embedding-2',
              contents: [{ role: 'user', parts: [{ text: q }] }],
              config: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 256 },
            });
            const vec = embRes.embeddings?.[0]?.values;
            if (vec) {
              embeddingCache.set(cacheKey, vec);
              semantic = store.semanticSearchByVector(vec, 10);
            }
          } catch (err) {
            console.warn('[semantic search fallback]', err.message);
          }
        }
      }
    }

    return res.json({
      query: q,
      mode,
      reference: fts.reference,
      results: fts.results,
      semantic,
      calvinResults: [],
      topicResults,
      institutesResults,
      ...(semanticRateLimited ? { semanticRateLimited: true } : {}),
    });
  });

  // TTS config (live /v1beta/voices refresh is admin-only to prevent upstream quota abuse)
  app.get('/api/tts/config', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' && canWriteLexicon(req);
    const voices = await getAvailableVoices({ forceRefresh });
    res.setHeader('Cache-Control', 'public, max-age=300');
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
    // Hashed Vite bundles are content-addressed -> 1-year immutable cache
    app.use(
      '/assets',
      express.static(path.join(DIST_DIR, 'assets'), {
        maxAge: '1y',
        immutable: true,
        fallthrough: true,
      }),
    );
    // Missing hashed bundles must 404 (not return the SPA shell as 200 with text/html)
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Not found');
    });
    // Static files (icons, og-card, theme-init.js) — disable automatic index.html so `/` gets dynamic OG meta
    app.use(
      express.static(DIST_DIR, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) return;
          if (/\.(?:png|svg|ico|webp|jpg|jpeg|js)$/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
          }
        },
      }),
    );
    app.get(/^(?!\/api\/).*/, (req, res) => {
      const template = readIndexTemplate();
      if (!template) {
        return res.status(404).type('text/plain').send('Not found');
      }
      const meta = buildPageMeta({ req, store, bookSlugMap, getChapterStudioAudio, topicsStore, institutesStore });
      const html = injectHtmlMeta(template, meta);
      res.setHeader('Content-Security-Policy', CSP_POLICY);
      res.setHeader('Cache-Control', 'no-cache');
      res.type('text/html; charset=utf-8').send(html);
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
