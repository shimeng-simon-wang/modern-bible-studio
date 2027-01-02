import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.mjs';
import { STUDIO_LOCAL_DIR } from '../server/studio-audio.mjs';
import { getBsbLocalFilePath } from '../server/bsb-audio.mjs';

let server;
let store;
let baseUrl;

test.before(async () => {
  const created = createApp();
  store = created.store;
  await new Promise((resolve) => {
    server = created.app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  store.close();
});

test('GET /api/health reports full 66-book / 1,189-chapter curated corpus and cache-only audio metadata', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.stats.books, 66);
  assert.equal(body.stats.chapters, 1189);
  assert.equal(body.stats.curatedBooks, 66);
  assert.equal(body.stats.curatedChapters, 1189);
  assert.equal(body.stats.featuredBooks, 8);
  assert.ok(body.stats.clarityNotes >= 1189, `Expected >=1189 clarity notes, got ${body.stats.clarityNotes}`);
  assert.ok(body.stats.verses > 120000);
  assert.equal(body.stats.embeddings, 1189);
  assert.ok(body.tts.models.some((m) => m.id === 'gemini-3.8-flash-lite-tts'));
  assert.ok(body.tts.models.some((m) => m.id === 'gemini-3.8-flash-tts'));
  assert.equal(body.tts.voices[0].id, 'voice_a9q5t4vjrjca');
  assert.ok(body.tts.voices.some((v) => v.id === 'voice_lce9ffuevaxv'));
  assert.equal(body.tts.dynamicGenerationEnabled, false);
  assert.deepEqual(body.mirroredBsbNarrators, ['souer']);
  assert.equal(body.cachedZhBooks.length, 66);
  for (const id of ['GEN', 'RUT', 'EST', 'SNG', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', 'PSA', 'PRO', 'REV']) {
    assert.ok(body.cachedZhBooks.includes(id), `Expected ${id} in cachedZhBooks`);
  }
});

test('GET /api/books returns 66 curated books, 8 featured books, Studio Audio chapters, and full 66-book cachedZhAudio flags', async () => {
  const res = await fetch(`${baseUrl}/api/books`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.books.length, 66);
  const curated = body.books.filter((b) => b.has_curated_intro);
  assert.equal(curated.length, 66);
  const featured = body.books.filter((b) => b.is_featured).map((b) => b.id).sort();
  assert.deepEqual(featured, ['GEN', 'JHN', 'LUK', 'MAT', 'PRO', 'PSA', 'ROM', 'RUT']);
  const rut = body.books.find((b) => b.id === 'RUT');
  const luk = body.books.find((b) => b.id === 'LUK');
  const jhn = body.books.find((b) => b.id === 'JHN');
  const mat = body.books.find((b) => b.id === 'MAT');
  const gen = body.books.find((b) => b.id === 'GEN');
  assert.deepEqual(rut.studioChapters, [1, 2, 3, 4]);
  assert.deepEqual(luk.studioChapters, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(gen.studioChapters, []);
  assert.equal(jhn.hasCachedZhAudio, true);
  assert.equal(mat.hasCachedZhAudio, true);
  assert.equal(gen.hasCachedZhAudio, true);
  assert.equal(body.books.every((b) => b.hasCachedZhAudio), true);
});

test('GET /api/chapters/RUT/1 returns aligned cmncbs, cmncbt, BSB, CUV, audio links, and curated insights', async () => {
  const res = await fetch(`${baseUrl}/api/chapters/RUT/1`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.book.id, 'RUT');
  assert.equal(body.verses.length, 22);
  const v16 = body.verses.find((v) => v.verseStart === 16);
  assert.ok(v16.cmncbs.includes('不要逼我撇你而去'));
  assert.ok(v16.cmncbt.includes('不要逼我撇你而去'));
  assert.ok(v16.bsb.includes('wherever you go'));
  assert.ok(v16.cuv.includes('不要催我回去'));
  assert.ok(body.bsbAudioLinks.souer);
  assert.deepEqual(body.mirroredBsbNarrators, ['souer']);
  assert.deepEqual(
    body.cachedZhVoices.map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  assert.ok(body.book.curated_intro, 'Ruth book curated intro should be present');
  assert.ok(body.curatedSummary, 'Ruth 1 curated summary should be present');
  assert.ok(body.clarityNotes.length >= 1, 'Ruth 1 should include Modern Clarity Notes');
});

test('Chapter payloads report exact cachedZhVoices per book (JHN: 2 voices, MAT/GEN/REV: 1 two-voice track)', async () => {
  const jhn = await (await fetch(`${baseUrl}/api/chapters/JHN/1`)).json();
  assert.deepEqual(
    jhn.cachedZhVoices.map((v) => v.id),
    ['voice_a9q5t4vjrjca', 'voice_lce9ffuevaxv'],
  );
  const mat = await (await fetch(`${baseUrl}/api/chapters/MAT/5`)).json();
  assert.deepEqual(
    mat.cachedZhVoices.map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  const gen = await (await fetch(`${baseUrl}/api/chapters/GEN/1`)).json();
  assert.deepEqual(
    gen.cachedZhVoices.map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  const rev = await (await fetch(`${baseUrl}/api/chapters/REV/22`)).json();
  assert.deepEqual(
    rev.cachedZhVoices.map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
});

test('Newly curated non-pilot books (GEN 1, MAT 5, REV 21) include bilingual intros, briefings, and Clarity Notes', async () => {
  for (const [bookId, ch] of [
    ['GEN', 1],
    ['MAT', 5],
    ['REV', 21],
  ]) {
    const res = await fetch(`${baseUrl}/api/chapters/${bookId}/${ch}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.book.curated_intro?.big_idea_zh, `${bookId} curated book intro missing`);
    assert.ok(body.curatedSummary?.summary_zh, `${bookId} ${ch} curated summary missing`);
    assert.ok(body.curatedSummary?.briefing_intro_zh, `${bookId} ${ch} briefing intro missing`);
    assert.ok(body.curatedSummary?.briefing_takeaway_zh, `${bookId} ${ch} briefing takeaway missing`);
    assert.ok(body.clarityNotes.length >= 1, `${bookId} ${ch} expected >=1 Modern Clarity Note`);
  }
});

test('GET /api/chapters/RUT/1/dramatic-script returns verbatim multi-voice cast script', async () => {
  const res = await fetch(`${baseUrl}/api/chapters/RUT/1/dramatic-script?lang=zh`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.bookId, 'RUT');
  assert.equal(body.hasDialogue, true);
  assert.ok(body.cast.length >= 3, 'Ruth 1 should cast Narrator + Naomi + FemaleSpeaker');
  assert.ok(body.chunks.length >= 4);
  assert.ok(body.chunks.some((c) => c.turns.some((t) => t.text.includes('不要逼我撇你而去'))));
});

test('GET /api/tts/config includes Voice Design personas alongside prebuilt voices', async () => {
  const res = await fetch(`${baseUrl}/api/tts/config`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.voices[0].id, 'voice_a9q5t4vjrjca');
  assert.ok(body.voices.some((v) => v.id === 'voice_lce9ffuevaxv' && v.source === 'voice-design'));
  assert.ok(body.voices.some((v) => v.id === 'Sulafat' && v.source === 'prebuilt'));
  assert.ok(body.voices.some((v) => v.id === 'Kore'));
});

test('GET /api/search bridges memorized CUV phrasing (必不致缺乏) to Psalm 23 modern text', async () => {
  const res = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('必不致缺乏')}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  const hit = body.results.find((r) => r.bookId === 'PSA' && r.chapter === 23);
  assert.ok(hit, 'Expected Psalm 23 hit from CUV phrase');
  assert.equal(hit.matchedViaCuvBridge, true);
  assert.ok(hit.cmncbs.includes('一无所缺'));
  assert.ok(hit.bsb.toLowerCase().includes('shepherd'));
});

test('GET /api/search parses direct Chinese & English references', async () => {
  const res = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('约3:16')}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.reference.bookId, 'JHN');
  assert.equal(body.reference.chapter, 3);
  assert.equal(body.reference.verseStart, 16);
  assert.ok(body.reference.cmncbs.includes('上帝爱世人'));
});

test('POST /api/lexicon/preview applies Mandarin Biblical pronunciation fixes cleanly', async () => {
  const res = await fetch(`${baseUrl}/api/lexicon/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '拿俄米对城门的长老和祭司长说话。', lang: 'zh' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.spokenText, '拿鹅米对城门的掌老和祭司掌说话。');
  assert.ok(body.appliedRules.length >= 3);
});

test('POST /api/tts/stream validates bad inputs (400) and rejects uncached dynamic synthesis (404)', async () => {
  const res1 = await fetch(`${baseUrl}/api/tts/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '' }),
  });
  assert.equal(res1.status, 400);

  const res2 = await fetch(`${baseUrl}/api/tts/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ turns: [{ speaker: 'Narrator', text: '   ' }], speakers: [{ speaker: 'Narrator', voice: 'Sulafat' }] }),
  });
  assert.equal(res2.status, 400);

  const resUncached = await fetch(`${baseUrl}/api/tts/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'This uncached dynamic test string must never trigger paid live TTS streaming.',
      voice: 'voice_a9q5t4vjrjca',
      lang: 'zh',
    }),
  });
  assert.equal(resUncached.status, 404, 'Dynamic TTS generation must be blocked with HTTP 404 by default');
});

test('GET /api/studio-audio/manifest, chapter payloads, and HTTP 206 Range streaming work for Ruth 1-4 & Luke 1-10', async () => {
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.studioAudio.tracks, 28);
  assert.deepEqual(health.studioAudio.books, ['LUK', 'RUT']);

  const manifestRes = await fetch(`${baseUrl}/api/studio-audio/manifest`);
  assert.equal(manifestRes.status, 200);
  const manifestBody = await manifestRes.json();
  assert.equal(Object.keys(manifestBody.tracks).length, 28);

  const rut1 = await (await fetch(`${baseUrl}/api/chapters/RUT/1`)).json();
  assert.ok(rut1.studioAudio?.zh?.url === '/api/studio-audio/RUT/1/zh');
  assert.ok(rut1.studioAudio?.en?.url === '/api/studio-audio/RUT/1/en');
  assert.equal(rut1.studioAudio.zh.hasSinging, true);
  assert.ok(rut1.studioAudio.zh.verses.length === 22);

  const luk1 = await (await fetch(`${baseUrl}/api/chapters/LUK/1`)).json();
  assert.equal(luk1.studioAudio?.zh?.canticles.length, 2);
  assert.equal(luk1.studioAudio?.en?.canticles.length, 2);

  const luk10 = await (await fetch(`${baseUrl}/api/chapters/LUK/10`)).json();
  assert.equal(luk10.studioAudio?.zh?.hasSinging, true);
  assert.equal(luk10.studioAudio?.en?.hasSinging, true);
  assert.equal(luk10.studioAudio?.zh?.verses.length, 42);
  assert.equal(luk10.studioAudio?.en?.verses.length, 42);

  const missingRes = await fetch(`${baseUrl}/api/studio-audio/GEN/1/zh`);
  assert.equal(missingRes.status, 404);

  // Verify HTTP 206 Partial Content byte-range seeking (using real file locally or temp fixture in CI)
  const localMp3 = path.join(STUDIO_LOCAL_DIR, 'RUT_01_zh.mp3');
  let createdFixture = false;
  if (!fs.existsSync(localMp3)) {
    fs.mkdirSync(STUDIO_LOCAL_DIR, { recursive: true });
    fs.writeFileSync(localMp3, Buffer.alloc(4096, 0xff));
    createdFixture = true;
  }
  try {
    const rangeRes = await fetch(`${baseUrl}/api/studio-audio/RUT/1/zh`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-type'), 'audio/mpeg');
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.ok((rangeRes.headers.get('content-range') || '').startsWith('bytes 0-1023/'));
    const chunk = new Uint8Array(await rangeRes.arrayBuffer());
    assert.equal(chunk.byteLength, 1024);
  } finally {
    if (createdFixture && fs.existsSync(localMp3)) {
      fs.unlinkSync(localMp3);
    }
  }
});

test('PWA manifest, Service Worker headers, raster icons, and OG preview card are served cleanly', async () => {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(distDir)) return;

  const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.src === '/icon-192.png' && i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.src === '/icon-512.png' && i.sizes === '512x512'));
  assert.ok(manifest.icons.some((i) => i.src === '/icon-maskable-512.png' && i.purpose === 'maskable'));
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3);

  const swRes = await fetch(`${baseUrl}/sw.js`);
  assert.equal(swRes.status, 200);
  assert.ok((swRes.headers.get('cache-control') || '').includes('no-cache'));
  assert.equal(swRes.headers.get('service-worker-allowed'), '/');
  const swText = await swRes.text();
  assert.ok(/mbs-shell-v\d+/.test(swText) && swText.includes('/api/studio-audio/'));

  for (const asset of ['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/og-card.png']) {
    const r = await fetch(`${baseUrl}${asset}`);
    assert.equal(r.status, 200, `Expected 200 for ${asset}`);
    assert.ok((r.headers.get('content-type') || '').includes('image/png'), `Expected PNG content-type for ${asset}`);
  }
});

test('GET /api/bsb-audio/:narrator/:bookId/:chapter rejects uncached narrators and serves HTTP 206 Range for mirrored souer', async () => {
  const badNarrator = await fetch(`${baseUrl}/api/bsb-audio/invalid/JHN/1`);
  assert.equal(badNarrator.status, 400);

  const uncachedDavid = await fetch(`${baseUrl}/api/bsb-audio/david/JHN/1`);
  assert.equal(uncachedDavid.status, 400, 'Uncached BSB narrator david must be rejected');

  const uncachedHays = await fetch(`${baseUrl}/api/bsb-audio/hays/JHN/1`);
  assert.equal(uncachedHays.status, 400, 'Uncached BSB narrator hays must be rejected');

  const rutCh = await (await fetch(`${baseUrl}/api/chapters/RUT/1`)).json();
  assert.deepEqual(Object.keys(rutCh.bsbAudioLinks), ['souer'], 'Chapter payload must only include cached BSB narrator souer');

  const badChapter = await fetch(`${baseUrl}/api/bsb-audio/souer/JHN/99`);
  assert.equal(badChapter.status, 404);

  const localMp3 = getBsbLocalFilePath('souer', 'JHN', 1);
  let createdFixture = false;
  if (!fs.existsSync(localMp3)) {
    fs.mkdirSync(path.dirname(localMp3), { recursive: true });
    fs.writeFileSync(localMp3, Buffer.alloc(4096, 0xaa));
    createdFixture = true;
  }
  try {
    const rangeRes = await fetch(`${baseUrl}/api/bsb-audio/souer/JHN/1`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-type'), 'audio/mpeg');
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.ok((rangeRes.headers.get('content-range') || '').startsWith('bytes 0-1023/'));
    const chunk = new Uint8Array(await rangeRes.arrayBuffer());
    assert.equal(chunk.byteLength, 1024);
  } finally {
    if (createdFixture && fs.existsSync(localMp3)) {
      fs.unlinkSync(localMp3);
    }
  }
});

test('Wave 1 hardening: robots.txt, security headers, Cache-Control, dynamic OG metadata, and interlinear rate limiting', async () => {
  const robotsRes = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robotsRes.status, 200);
  assert.ok((robotsRes.headers.get('content-type') || '').includes('text/plain'));
  const robotsText = await robotsRes.text();
  assert.ok(robotsText.includes('Allow: /') && robotsText.includes('Disallow: /api/'));

  const booksRes = await fetch(`${baseUrl}/api/books`);
  assert.equal(booksRes.headers.get('x-powered-by'), null, 'X-Powered-By must be disabled');
  assert.equal(booksRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(booksRes.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(booksRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.ok((booksRes.headers.get('cache-control') || '').includes('max-age=3600'));

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    const jhnHtmlRes = await fetch(`${baseUrl}/JHN/3?v=16`);
    assert.equal(jhnHtmlRes.status, 200);
    const csp = jhnHtmlRes.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'") && !csp.includes("'unsafe-inline'; style") && csp.includes("object-src 'none'"));
    const jhnHtml = await jhnHtmlRes.text();
    assert.ok(jhnHtml.includes('约翰福音 3:16'), 'Dynamic OG title must include verse ref');
    assert.ok(jhnHtml.includes('上帝爱世人'), 'Dynamic OG description must include verse text');
    assert.ok(jhnHtml.includes('/og-card.png"'), 'OG image must be present');
    assert.ok(/<meta property="og:image" content="https?:\/\/[^"]+\/og-card\.png"/.test(jhnHtml), 'OG image must be an absolute URL');
    assert.ok(/<link rel="canonical" href="https?:\/\/[^"]+\/JHN\/3"/.test(jhnHtml), 'Verse URL must canonicalize to chapter URL');

    const rutHtml = await (await fetch(`${baseUrl}/RUT/1`)).text();
    assert.ok(rutHtml.includes('原声音乐剧'), 'Ruth 1 dynamic OG title should highlight Studio Musical Drama');

    const planHtml = await (await fetch(`${baseUrl}/?plan=ruth-musical`)).text();
    assert.ok(planHtml.includes('路得记 · 4 日原声音乐之旅'), 'Plan invite link should inject plan OG title');
  }

  // Dedicated instance with tight interlinear rate limit (max=2)
  const limited = createApp({ interlinearRateLimitMax: 2 });
  const limServer = await new Promise((resolve) => {
    const s = limited.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const limUrl = `http://127.0.0.1:${limServer.address().port}`;
    const r1 = await fetch(`${limUrl}/api/interlinear/RUT/1`);
    const r2 = await fetch(`${limUrl}/api/interlinear/RUT/1`);
    const r3 = await fetch(`${limUrl}/api/interlinear/RUT/1`);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429, '3rd rapid interlinear request must be rate-limited with 429');
    assert.ok(Number(r3.headers.get('retry-after')) >= 1);
  } finally {
    await new Promise((resolve) => limServer.close(resolve));
    limited.store.close();
  }
});

test('Offline John Calvin Commentary DB: health stats, 48-book chapter coverage flag, Romans 8 & Psalm 23 endpoints, and 404 on uncovered books', async () => {
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.calvinCommentary.offlineReady, true, 'Expected offline data/calvin.db ready');
  assert.equal(health.calvinCommentary.books, 48);
  assert.equal(health.calvinCommentary.chapters, 801);
  assert.ok(health.calvinCommentary.digests >= 11725, `Expected >=11725 Calvin digests (100% of all 48 Calvin books: 48 book lenses + 801 chapters + 10,876 multi-entry verses), got ${health.calvinCommentary.digests}`);
  assert.equal(health.calvinCommentary.bookLenses, 48, 'Expected 48 Calvin book-level lens cards');
  for (const bk of ['JHN', 'ROM', 'PSA', 'EPH', 'GAL', 'PHP', 'COL', '1CO', '2CO', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', 'JUD', 'MAT', 'MRK', 'LUK', 'ACT', 'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL']) {
    assert.ok(
      health.calvinCommentary.zhTranslatedBooks.includes(bk),
      `Expected ${bk} in calvinCommentary.zhTranslatedBooks, got ${JSON.stringify(health.calvinCommentary.zhTranslatedBooks)}`,
    );
  }
  assert.ok(health.calvinCommentary.zhTranslatedChapters >= 664, `Expected >=664 full-ZH commentary chapters (100% NT + Psalms + Pentateuch + Joshua + all 12 Minor Prophets), got ${health.calvinCommentary.zhTranslatedChapters}`);
  assert.equal(health.calvinCommentary.ftsReady, true, 'Expected Calvin FTS5 search index ready');

  // /api/books reports per-book calvinCoverage tiers (100% of all 48 Calvin books at verse-level)
  const booksPayload = await (await fetch(`${baseUrl}/api/books`)).json();
  const bookById = Object.fromEntries(booksPayload.books.map((b) => [b.id, b]));
  const verseBooks = booksPayload.books.filter((b) => b.calvinCoverage === 'verse');
  const chapterOnlyBooks = booksPayload.books.filter((b) => b.calvinCoverage === 'chapter');
  assert.equal(verseBooks.length, 48, `Expected all 48 Calvin books at verse-level coverage, got ${verseBooks.length}`);
  assert.equal(chapterOnlyBooks.length, 0, `Expected 0 chapter-only Calvin books remaining, got ${chapterOnlyBooks.map((b) => b.id).join(', ')}`);
  assert.equal(bookById.RUT.calvinCoverage, null);

  // Ruth is one of the 18 books Calvin did not write a commentary on
  const rutCh = await (await fetch(`${baseUrl}/api/chapters/RUT/1`)).json();
  assert.equal(rutCh.hasCalvinCommentary, false);
  assert.equal(rutCh.calvinBookLens, null);
  assert.equal(rutCh.calvinChapterPreview, null);
  const rutCalvin = await fetch(`${baseUrl}/api/commentary/calvin/RUT/1`);
  assert.equal(rutCalvin.status, 404);

  // Romans 8: 39 verse-level entries + chapter, book lens, & verse-level bilingual Chinese digests + 1-to-1 unabridged ZH
  const romCh = await (await fetch(`${baseUrl}/api/chapters/ROM/8`)).json();
  assert.equal(romCh.hasCalvinCommentary, true);
  assert.ok(romCh.calvinBookLens?.summary_zh?.includes('罗马书'), 'Expected ROM book-level Calvin lens');
  assert.ok(romCh.calvinChapterPreview?.key_quote_zh, 'Expected ROM 8 chapter preview key quote');
  const romRes = await fetch(`${baseUrl}/api/commentary/calvin/ROM/8`);
  assert.equal(romRes.status, 200);
  assert.ok((romRes.headers.get('cache-control') || '').includes('max-age=86400'));
  const romCalvin = await romRes.json();
  assert.equal(romCalvin.source, 'offline-db');
  assert.equal(romCalvin.entryCount, 39);
  assert.equal(romCalvin.hasZhTranslation, true, 'Expected ROM 8 hasZhTranslation=true');
  assert.ok(
    romCalvin.entries.every((e) => Array.isArray(e.paragraphsZh) && e.paragraphsZh.length === e.paragraphs.length),
    'Expected exact 1-to-1 paragraphsZh parity on all 39 ROM 8 commentary entries',
  );
  assert.ok(romCalvin.chapterDigest?.summary_zh && romCalvin.chapterDigest.summary_zh.length >= 60);
  assert.ok(romCalvin.chapterDigest?.key_quote_zh && romCalvin.chapterDigest.key_quote_zh.length >= 15);
  assert.ok(romCalvin.chapterDigest?.modern_en && romCalvin.chapterDigest.modern_en.length >= 40);
  assert.equal(romCalvin.entries[0].verseStart, 1);
  assert.ok(romCalvin.entries[0].digest?.summary_zh && romCalvin.entries[0].digest.summary_zh.length >= 40);
  assert.ok(romCalvin.entries[0].lemma && romCalvin.entries[0].lemma.includes('There is then'));
  assert.ok(romCalvin.entries[2].paragraphs.length >= 10, 'Long Romans 8:3 entry should split cleanly into paragraphs');

  // John 3:16 verse-level digest + unabridged 1-to-1 ZH commentary
  const jhn3 = await (await fetch(`${baseUrl}/api/commentary/calvin/JHN/3`)).json();
  assert.equal(jhn3.hasZhTranslation, true, 'Expected JHN 3 hasZhTranslation=true');
  assert.ok(
    jhn3.entries.every((e) => Array.isArray(e.paragraphsZh) && e.paragraphsZh.length === e.paragraphs.length),
    'Expected exact 1-to-1 paragraphsZh parity on all JHN 3 commentary entries',
  );
  const jhn316 = jhn3.entries.find((e) => e.verseStart === 16);
  assert.ok(jhn316?.digest?.summary_zh && jhn316.digest.summary_zh.length >= 40, 'Expected JHN 3:16 verse-level Chinese digest');

  // Genesis 1:1 & 3:15 verse-level digests + chapter digest
  const gen1 = await (await fetch(`${baseUrl}/api/commentary/calvin/GEN/1`)).json();
  assert.ok(gen1.chapterDigest?.summary_zh && gen1.chapterDigest.summary_zh.length >= 60, 'Expected GEN 1 Chinese chapter digest');
  const gen11 = gen1.entries.find((e) => e.verseStart === 1);
  assert.ok(gen11?.digest?.summary_zh && gen11.digest.summary_zh.length >= 40, 'Expected GEN 1:1 verse-level Chinese digest');
  const gen3 = await (await fetch(`${baseUrl}/api/commentary/calvin/GEN/3`)).json();
  const gen315 = gen3.entries.find((e) => e.verseStart === 15);
  assert.ok(gen315?.digest?.summary_zh && gen315.digest.summary_zh.length >= 40, 'Expected GEN 3:15 verse-level Chinese digest');

  // Wave 5 Pauline Epistles verse-level spot checks (1CO 13:4, EPH 2:8)
  const cor13 = await (await fetch(`${baseUrl}/api/commentary/calvin/1CO/13`)).json();
  const cor134 = cor13.entries.find((e) => e.verseStart === 4);
  assert.ok(cor134?.digest?.summary_zh && cor134.digest.summary_zh.length >= 40, 'Expected 1CO 13:4 verse-level Chinese digest');
  const eph2 = await (await fetch(`${baseUrl}/api/commentary/calvin/EPH/2`)).json();
  const eph28 = eph2.entries.find((e) => e.verseStart === 8);
  assert.ok(eph28?.digest?.summary_zh && eph28.digest.summary_zh.length >= 40, 'Expected EPH 2:8 verse-level Chinese digest');

  // Wave 6 General Epistles + Psalms verse-level spot checks (HEB 11:1, 1JN 4:8, PSA 55:1)
  const heb11 = await (await fetch(`${baseUrl}/api/commentary/calvin/HEB/11`)).json();
  const heb111 = heb11.entries.find((e) => e.verseStart === 1);
  assert.ok(heb111?.digest?.summary_zh && heb111.digest.summary_zh.length >= 40, 'Expected HEB 11:1 verse-level Chinese digest');
  const jn14 = await (await fetch(`${baseUrl}/api/commentary/calvin/1JN/4`)).json();
  const jn148 = jn14.entries.find((e) => e.verseStart === 8);
  assert.ok(jn148?.digest?.summary_zh && jn148.digest.summary_zh.length >= 40, 'Expected 1JN 4:8 verse-level Chinese digest');
  const psa55 = await (await fetch(`${baseUrl}/api/commentary/calvin/PSA/55`)).json();
  assert.ok(psa55.entries[0]?.digest?.summary_zh && psa55.entries[0].digest.summary_zh.length >= 40, 'Expected PSA 55:1 verse-level Chinese digest');

  // Wave 7 Synoptic Gospels + Acts verse-level spot checks (MAT 5:3, LUK 15:11, ACT 2:38)
  const mat5 = await (await fetch(`${baseUrl}/api/commentary/calvin/MAT/5`)).json();
  const mat53 = mat5.entries.find((e) => e.verseStart === 3);
  assert.ok(mat53?.digest?.summary_zh && mat53.digest.summary_zh.length >= 40, 'Expected MAT 5:3 verse-level Chinese digest');
  const luk15 = await (await fetch(`${baseUrl}/api/commentary/calvin/LUK/15`)).json();
  const luk1511 = luk15.entries.find((e) => e.verseStart === 11);
  assert.ok(luk1511?.digest?.summary_zh && luk1511.digest.summary_zh.length >= 40, 'Expected LUK 15:11 verse-level Chinese digest');
  const act2 = await (await fetch(`${baseUrl}/api/commentary/calvin/ACT/2`)).json();
  const act238 = act2.entries.find((e) => e.verseStart === 38);
  assert.ok(act238?.digest?.summary_zh && act238.digest.summary_zh.length >= 40, 'Expected ACT 2:38 verse-level Chinese digest');

  // Wave 8 Pentateuch + Joshua verse-level spot checks (EXO 20:3, DEU 6:4, JOS 1:8)
  const exo20 = await (await fetch(`${baseUrl}/api/commentary/calvin/EXO/20`)).json();
  const exo203 = exo20.entries.find((e) => e.verseStart === 3);
  assert.ok(exo203?.digest?.summary_zh && exo203.digest.summary_zh.length >= 40, 'Expected EXO 20:3 verse-level Chinese digest');
  const deu6 = await (await fetch(`${baseUrl}/api/commentary/calvin/DEU/6`)).json();
  const deu64 = deu6.entries.find((e) => e.verseStart === 4);
  assert.ok(deu64?.digest?.summary_zh && deu64.digest.summary_zh.length >= 40, 'Expected DEU 6:4 verse-level Chinese digest');
  const jos1 = await (await fetch(`${baseUrl}/api/commentary/calvin/JOS/1`)).json();
  const jos18 = jos1.entries.find((e) => e.verseStart === 8);
  assert.ok(jos18?.digest?.summary_zh && jos18.digest.summary_zh.length >= 40, 'Expected JOS 1:8 verse-level Chinese digest');

  // Wave 9 Major Prophets verse-level spot checks (ISA 40:1, LAM 3:22, DAN 7:13)
  const isa40 = await (await fetch(`${baseUrl}/api/commentary/calvin/ISA/40`)).json();
  const isa401 = isa40.entries.find((e) => e.verseStart === 1);
  assert.ok(isa401?.digest?.summary_zh && isa401.digest.summary_zh.length >= 40, 'Expected ISA 40:1 verse-level Chinese digest');
  const lam3 = await (await fetch(`${baseUrl}/api/commentary/calvin/LAM/3`)).json();
  const lam322 = lam3.entries.find((e) => e.verseStart === 22);
  assert.ok(lam322?.digest?.summary_zh && lam322.digest.summary_zh.length >= 40, 'Expected LAM 3:22 verse-level Chinese digest');
  const dan7 = await (await fetch(`${baseUrl}/api/commentary/calvin/DAN/7`)).json();
  const dan713 = dan7.entries.find((e) => e.verseStart === 13);
  assert.ok(dan713?.digest?.summary_zh && dan713.digest.summary_zh.length >= 40, 'Expected DAN 7:13 verse-level Chinese digest');

  // Wave 10 Jeremiah + Minor Prophets verse-level spot checks (JER 31:31, HOS 6:6, MIC 6:8, HAB 2:4)
  const jer31 = await (await fetch(`${baseUrl}/api/commentary/calvin/JER/31`)).json();
  const jer3131 = jer31.entries.find((e) => e.verseStart === 31);
  assert.ok(jer3131?.digest?.summary_zh && jer3131.digest.summary_zh.length >= 40, 'Expected JER 31:31 verse-level Chinese digest');
  const hos6 = await (await fetch(`${baseUrl}/api/commentary/calvin/HOS/6`)).json();
  const hos66 = hos6.entries.find((e) => e.verseStart === 6);
  assert.ok(hos66?.digest?.summary_zh && hos66.digest.summary_zh.length >= 40, 'Expected HOS 6:6 verse-level Chinese digest');
  const mic6 = await (await fetch(`${baseUrl}/api/commentary/calvin/MIC/6`)).json();
  const mic68 = mic6.entries.find((e) => e.verseStart === 8);
  assert.ok(mic68?.digest?.summary_zh && mic68.digest.summary_zh.length >= 40, 'Expected MIC 6:8 verse-level Chinese digest');
  const hab2 = await (await fetch(`${baseUrl}/api/commentary/calvin/HAB/2`)).json();
  const hab24 = hab2.entries.find((e) => e.verseStart === 4);
  assert.ok(hab24?.digest?.summary_zh && hab24.digest.summary_zh.length >= 40, 'Expected HAB 2:4 verse-level Chinese digest');

  // Psalm 23: single whole-psalm entry spans verses 1..6 + OT chapter digest + book lens ("灵魂百态的解剖图")
  const psaCh = await (await fetch(`${baseUrl}/api/chapters/PSA/23`)).json();
  assert.ok(psaCh.calvinBookLens?.key_quote_zh?.includes('灵魂百态'), 'Expected Calvin Psalms book lens quote');
  const psaRes = await fetch(`${baseUrl}/api/commentary/calvin/PSA/23`);
  assert.equal(psaRes.status, 200);
  const psaCalvin = await psaRes.json();
  assert.equal(psaCalvin.entries.length, 1);
  assert.equal(psaCalvin.entries[0].verseStart, 1);
  assert.equal(psaCalvin.entries[0].verseEnd, 6);
  assert.equal(psaCalvin.entries[0].lemma, 'PSALM 23');
  assert.ok(psaCalvin.chapterDigest?.summary_zh && psaCalvin.chapterDigest.summary_zh.length >= 60, 'Expected PSA 23 Chinese chapter digest');

  // Calvin FTS5 bilingual search endpoints
  const calvinSearch = await (await fetch(`${baseUrl}/api/search?mode=calvin&q=${encodeURIComponent('因信称义')}`)).json();
  assert.equal(calvinSearch.mode, 'calvin');
  assert.ok(calvinSearch.calvinResults.length >= 3, 'Expected >=3 Calvin FTS5 hits for 因信称义');
  assert.ok(
    calvinSearch.calvinResults.some((h) => h.bookId === 'ROM' || h.bookId === 'GEN'),
    'Expected Romans or Genesis in top Calvin hits for 因信称义',
  );
  const calvinDirect = await (await fetch(`${baseUrl}/api/commentary/calvin/search?q=${encodeURIComponent('灵魂百态')}`)).json();
  assert.ok(calvinDirect.results.some((h) => h.bookId === 'PSA' && h.level === 'book'), 'Expected PSA book lens hit for 灵魂百态');
});

test('Curated Bible + Calvin Topical Digests: 32 topics across 4 clusters, live hydration, search topicResults, and OG metadata', async () => {
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.topics.count, 32, `Expected 32 curated topics, got ${health.topics.count}`);
  assert.equal(health.topics.clusters, 4);
  assert.ok(health.topics.passages >= 190, `Expected >=190 topic passages, got ${health.topics.passages}`);

  const list = await (await fetch(`${baseUrl}/api/topics`)).json();
  assert.equal(list.clusters.length, 4);
  assert.equal(list.topics.length, 32);

  const detailRes = await fetch(`${baseUrl}/api/topics/justification-by-faith`);
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.equal(detail.slug, 'justification-by-faith');
  assert.ok(detail.bible_synthesis_zh.length >= 60);
  assert.ok(detail.calvin_synthesis_zh.length >= 60);
  assert.ok(detail.passages.length >= 6);
  assert.ok(detail.passages.every((p) => p.cmncbs && p.bsb), 'Every topic passage must live-hydrate cmncbs & bsb from bible.db');
  assert.ok(detail.passages.some((p) => p.calvinDigest?.summary_zh), 'Topic detail must hydrate real Calvin digests');

  const notFound = await fetch(`${baseUrl}/api/topics/non-existent-topic`);
  assert.equal(notFound.status, 404);

  const topicSearch = await (await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('因信称义')}`)).json();
  assert.ok(
    topicSearch.topicResults.some((t) => t.slug === 'justification-by-faith'),
    'Expected justification-by-faith in search topicResults',
  );

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    const topicHtml = await (await fetch(`${baseUrl}/?topic=anxiety-and-peace`)).text();
    assert.ok(topicHtml.includes('焦虑与平安'), 'Topic deep link must inject dynamic Chinese OG title');
    assert.ok(topicHtml.includes('圣经与加尔文主题精要'), 'Topic deep link must inject topical OG description');
  }
});

test('Offline John Calvin Institutes DB: 4 books, 80 chapters, 1,277 sections, reverse Bible cross-links, search, and OG metadata', async () => {
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  assert.equal(health.institutes.offlineReady, true, 'Expected offline data/institutes.db ready');
  assert.equal(health.institutes.books, 4);
  assert.equal(health.institutes.chapters, 80);
  assert.equal(health.institutes.sections, 1277);
  assert.equal(health.institutes.digests, 1361, `Expected 1361 Institutes digests (4 books + 80 chapters + 1277 sections), got ${health.institutes.digests}`);
  assert.equal(health.institutes.zhTranslatedChapters, 80, `Expected all 80/80 unabridged ZH Institutes chapters, got ${health.institutes.zhTranslatedChapters}`);
  assert.ok(health.institutes.scriptureRefs >= 3000, `Expected >=3000 Scripture cross-refs, got ${health.institutes.scriptureRefs}`);
  assert.equal(health.institutes.ftsReady, true);

  // Verify unabridged 1-to-1 Chinese translation across all 4 Books (I.1, II.8, III.11, IV.20)
  for (const [bk, cNum, minSecs] of [[1, 1, 3], [2, 8, 59], [3, 11, 23], [4, 20, 32]]) {
    const chObj = await (await fetch(`${baseUrl}/api/institutes/${bk}/${cNum}`)).json();
    assert.equal(chObj.hasZhTranslation, true, `Expected Institutes ${bk}.${cNum} hasZhTranslation=true`);
    assert.ok(chObj.sections.length >= minSecs);
    assert.ok(
      chObj.sections.every((s) => Array.isArray(s.paragraphsZh) && s.paragraphsZh.length === s.paragraphsEn.length),
      `Expected exact 1-to-1 ZH paragraph parity on Institutes ${bk}.${cNum}`,
    );
  }

  const listRes = await fetch(`${baseUrl}/api/institutes`);
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.equal(list.books.length, 4);
  assert.ok(list.books.every((b) => b.summaryZh && b.summaryZh.length >= 40), 'All 4 Institutes books must have Chinese intros');
  assert.equal(
    list.books.reduce((sum, b) => sum + b.chapters.length, 0),
    80,
    'Expected 80 total chapters across 4 books',
  );

  const chRes = await fetch(`${baseUrl}/api/institutes/3/11`);
  assert.equal(chRes.status, 200);
  assert.ok((chRes.headers.get('cache-control') || '').includes('max-age=86400'));
  const ch = await chRes.json();
  assert.equal(ch.book, 3);
  assert.equal(ch.chapter, 11);
  assert.equal(ch.roman, 'III');
  assert.equal(ch.sections.length, 23);
  assert.ok(ch.chapterDigest?.summary_zh && ch.chapterDigest.summary_zh.length >= 50, 'Expected Institutes 3.11 Chinese chapter digest');
  assert.ok(ch.sections[0].digest?.summary_zh && ch.sections[0].digest.summary_zh.length >= 40, 'Expected Institutes 3.11.1 Chinese section digest');
  assert.ok(ch.sections[0].paragraphsEn.length >= 1);
  assert.ok(ch.prev && ch.prev.book === 3 && ch.prev.chapter === 10);
  assert.ok(ch.next && ch.next.book === 3 && ch.next.chapter === 12);

  const badCh = await fetch(`${baseUrl}/api/institutes/5/1`);
  assert.equal(badCh.status, 404);

  // Reverse Bible -> Institutes cross-links on Romans 8
  const rom8 = await (await fetch(`${baseUrl}/api/chapters/ROM/8`)).json();
  assert.ok(Array.isArray(rom8.institutesRefs) && rom8.institutesRefs.length >= 10, `Expected >=10 Institutes refs on ROM 8, got ${rom8.institutesRefs?.length}`);

  // Direct Institutes reference search (`3.11`) & Chinese FTS5 search (`因信称义`)
  const refSearch = await (await fetch(`${baseUrl}/api/search?mode=calvin&q=${encodeURIComponent('3.11')}`)).json();
  assert.ok(
    refSearch.institutesResults.some((h) => h.book === 3 && h.chapter === 11),
    'Expected Institutes 3.11 direct ref hit in search',
  );
  const ftsSearch = await (await fetch(`${baseUrl}/api/search?mode=calvin&q=${encodeURIComponent('因信称义')}`)).json();
  assert.ok(
    ftsSearch.institutesResults.some((h) => h.book === 3 && h.chapter === 11),
    'Expected Institutes 3.11 FTS5 hit for 因信称义',
  );

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    const instHtml = await (await fetch(`${baseUrl}/institutes/3/11`)).text();
    assert.ok(instHtml.includes('基督教要义') && instHtml.includes('III.11'), 'Institutes URL must inject dynamic OG title');
  }
});
