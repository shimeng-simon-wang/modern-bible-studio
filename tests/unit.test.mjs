import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanUsfmText, parseUsfmBook } from '../scripts/usfm-parser.mjs';
import { buildFtsQuery, tokenizeForIndex } from '../scripts/cjk-tokenizer.mjs';
import { parseBibleReference } from '../server/ref-parser.mjs';
import {
  applyPronunciationLexicon,
  deletePronunciationEntry,
  upsertPronunciationEntry,
} from '../server/pronunciation.mjs';
import { alignChapterVerses } from '../server/db.mjs';
import { buildWavHeader, computeAudioCacheKey } from '../server/tts.mjs';

test('USFM parser cleans inline tags, extracts footnotes, and preserves merged verses', () => {
  const sample = `
\\id RUT - Biblica Open Chinese Contemporary Bible
\\h 路得记
\\toc3 得
\\c 1
\\s1 拿俄米和路得
\\p
\\v 1 在\\pn 犹大\\pn*\\u2005\\pn 伯利恒\\pn*发生饥荒\\f + \\fr 1:1 \\ft 犹大意为赞美。\\f*。
\\v 2-3 拿俄米和两个儿子住在\\pn 摩押\\pn*。
`;
  const parsed = parseUsfmBook(sample.replace('\\u2005', '\u2005'));
  assert.equal(parsed.bookId, 'RUT');
  assert.equal(parsed.title, '路得记');
  assert.equal(parsed.chapters.length, 1);
  assert.equal(parsed.chapters[0].verses.length, 2);

  const v1 = parsed.chapters[0].verses[0];
  assert.equal(v1.heading, '拿俄米和路得');
  assert.equal(v1.text, '在犹大伯利恒发生饥荒。');
  assert.deepEqual(v1.footnotes, ['犹大意为赞美。']);

  const v23 = parsed.chapters[0].verses[1];
  assert.equal(v23.verseStart, 2);
  assert.equal(v23.verseEnd, 3);
  assert.equal(v23.verseLabel, '2-3');
  assert.equal(v23.text, '拿俄米和两个儿子住在摩押。');
});

test('cleanUsfmText preserves sacred pronoun 祂 and strips words-of-Jesus tags cleanly', () => {
  const { text } = cleanUsfmText('耶和华眷顾\\wj 祂的子民\\wj*。');
  assert.equal(text, '耶和华眷顾祂的子民。');
});

test('CJK tokenizer indexes bigrams and builds exact FTS5 queries', () => {
  const indexed = tokenizeForIndex('耶和华是我的牧者，我必不致缺乏。The LORD is my shepherd.');
  assert.ok(indexed.includes('不致'));
  assert.ok(indexed.includes('缺乏'));
  assert.ok(indexed.includes('shepherd'));

  const qZh = buildFtsQuery('必不致缺乏');
  assert.equal(qZh, '"必不" AND "不致" AND "致缺" AND "缺乏"');

  const qEn = buildFtsQuery('green pastures');
  assert.equal(qEn, 'green* AND pastures*');
});

test('Bilingual reference parser handles Simplified, Traditional, and English inputs', () => {
  assert.deepEqual(parseBibleReference('约3:16'), {
    bookId: 'JHN',
    chapter: 3,
    verseStart: 16,
    verseEnd: 16,
  });
  assert.deepEqual(parseBibleReference('約翰福音 3：16-18'), {
    bookId: 'JHN',
    chapter: 3,
    verseStart: 16,
    verseEnd: 18,
  });
  assert.deepEqual(parseBibleReference('路得记 2'), {
    bookId: 'RUT',
    chapter: 2,
    verseStart: null,
    verseEnd: null,
  });
  assert.deepEqual(parseBibleReference('Rom 8:28-30'), {
    bookId: 'ROM',
    chapter: 8,
    verseStart: 28,
    verseEnd: 30,
  });
  assert.deepEqual(parseBibleReference('诗23'), {
    bookId: 'PSA',
    chapter: 23,
    verseStart: null,
    verseEnd: null,
  });
  assert.equal(parseBibleReference('rock of ages'), null);
});

test('Pronunciation lexicon replaces TTS-only homophones without modifying displayed strings', () => {
  const tmpFile = path.join(os.tmpdir(), `lexicon-test-${Date.now()}.json`);
  try {
    upsertPronunciationEntry(
      { source: '拿俄米', spoken: '拿鹅米', lang: 'zh', notes: 'Naomi fix' },
      tmpFile,
    );
    upsertPronunciationEntry(
      { source: '长老', spoken: '掌老', lang: 'zh', notes: 'Elder fix' },
      tmpFile,
    );

    const display = '拿俄米与城里的长老说话。';
    const { spokenText, appliedRules } = applyPronunciationLexicon(display, 'zh', tmpFile);
    assert.equal(display, '拿俄米与城里的长老说话。');
    assert.equal(spokenText, '拿鹅米与城里的掌老说话。');
    assert.equal(appliedRules.length, 2);

    const removed = deletePronunciationEntry(appliedRules[0].id, tmpFile);
    assert.equal(removed, true);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('Verse alignment merges corresponding BSB & CUV verses alongside merged cmncbs ranges', () => {
  const rows = [
    { translation: 'cmncbs', verse_start: 1, verse_end: 2, verse_label: '1-2', text: '合并一二节。', heading: '标题', paragraph_break: 1, is_poetry: 0, footnotes_json: null },
    { translation: 'cmncbt', verse_start: 1, verse_end: 2, verse_label: '1-2', text: '合併一二節。', heading: '標題', paragraph_break: 1, is_poetry: 0, footnotes_json: null },
    { translation: 'bsb', verse_start: 1, verse_end: 1, verse_label: '1', text: 'Verse one.', heading: 'Title', paragraph_break: 1, is_poetry: 0, footnotes_json: null },
    { translation: 'bsb', verse_start: 2, verse_end: 2, verse_label: '2', text: 'Verse two.', heading: null, paragraph_break: 0, is_poetry: 0, footnotes_json: null },
    { translation: 'cuv', verse_start: 1, verse_end: 1, verse_label: '1', text: '第一节。', heading: null, paragraph_break: 0, is_poetry: 0, footnotes_json: null },
    { translation: 'cuv', verse_start: 2, verse_end: 2, verse_label: '2', text: '第二节。', heading: null, paragraph_break: 0, is_poetry: 0, footnotes_json: null },
  ];
  const aligned = alignChapterVerses(rows);
  assert.equal(aligned.length, 1);
  assert.equal(aligned[0].isMerged, true);
  assert.equal(aligned[0].verseLabel, '1-2');
  assert.equal(aligned[0].bsb, '[1] Verse one. [2] Verse two.');
  assert.equal(aligned[0].cuv, '[1] 第一节。 [2] 第二节。');
  assert.equal(aligned[0].cmncbt, '合併一二節。');
});

test('WAV header builder and deterministic TTS cache key', () => {
  const hdr = buildWavHeader(48000, 24000, 1, 16);
  assert.equal(hdr.length, 44);
  assert.equal(hdr.toString('ascii', 0, 4), 'RIFF');
  assert.equal(hdr.toString('ascii', 8, 12), 'WAVE');
  assert.equal(hdr.readUInt32LE(40), 48000);

  const k1 = computeAudioCacheKey({ model: 'm', voice: 'Sulafat', style: 'calm', spokenText: '拿鹅米' });
  const k2 = computeAudioCacheKey({ model: 'm', voice: 'Sulafat', style: 'calm', spokenText: '拿俄米' });
  assert.notEqual(k1, k2);
});
