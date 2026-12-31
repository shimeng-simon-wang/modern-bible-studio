import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.mjs';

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

test('GET /api/health reports full 66-book corpus and TTS models', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.stats.books, 66);
  assert.equal(body.stats.chapters, 1189);
  assert.equal(body.stats.pilotBooks, 5);
  assert.ok(body.stats.verses > 120000);
  assert.ok(body.tts.models.some((m) => m.id === 'gemini-3.8-flash-lite-tts'));
  assert.ok(body.tts.models.some((m) => m.id === 'gemini-3.8-flash-tts'));
});

test('GET /api/books returns 66 books including 5 pilot books', async () => {
  const res = await fetch(`${baseUrl}/api/books`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.books.length, 66);
  const pilots = body.books.filter((b) => b.is_pilot).map((b) => b.id).sort();
  assert.deepEqual(pilots, ['JHN', 'LUK', 'PSA', 'ROM', 'RUT']);
});

test('GET /api/chapters/RUT/1 returns aligned cmncbs, cmncbt, BSB, CUV, audio links, and curated pilot insights', async () => {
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
  assert.ok(body.book.curated_intro, 'Ruth book curated intro should be present');
  assert.ok(body.curatedSummary, 'Ruth 1 curated summary should be present');
  assert.ok(body.clarityNotes.length >= 1, 'Ruth 1 should include Modern Clarity Notes');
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
    body: JSON.stringify({ text: '拿俄米对城门的长老说话。', lang: 'zh' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.spokenText, '拿鹅米对城门的掌老说话。');
  assert.ok(body.appliedRules.length >= 2);
});

test('POST /api/tts/stream validates empty input with HTTP 400', async () => {
  const res = await fetch(`${baseUrl}/api/tts/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '' }),
  });
  assert.equal(res.status, 400);
});
