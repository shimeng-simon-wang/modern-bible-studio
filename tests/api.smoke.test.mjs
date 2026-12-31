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

test('GET /api/health reports full 66-book / 1,189-chapter curated corpus and TTS models', async () => {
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
  assert.ok(body.tts.voices.some((v) => v.id === 'voice_lce9ffuevaxv'));
});

test('GET /api/books returns 66 curated books and 8 featured entry books', async () => {
  const res = await fetch(`${baseUrl}/api/books`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.books.length, 66);
  const curated = body.books.filter((b) => b.has_curated_intro);
  assert.equal(curated.length, 66);
  const featured = body.books.filter((b) => b.is_featured).map((b) => b.id).sort();
  assert.deepEqual(featured, ['GEN', 'JHN', 'LUK', 'MAT', 'PRO', 'PSA', 'ROM', 'RUT']);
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
  assert.ok(body.book.curated_intro, 'Ruth book curated intro should be present');
  assert.ok(body.curatedSummary, 'Ruth 1 curated summary should be present');
  assert.ok(body.clarityNotes.length >= 1, 'Ruth 1 should include Modern Clarity Notes');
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

test('POST /api/tts/stream validates empty text and malformed multi-speaker turns with HTTP 400', async () => {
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
});
