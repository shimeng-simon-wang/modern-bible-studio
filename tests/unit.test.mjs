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
import {
  buildCalvinChapterEntries,
  formatCalvinText,
  resolveCalvinEntryForVerse,
  splitLongParagraph,
} from '../server/calvin-format.mjs';
import {
  VOICE_PRESETS,
  buildTtsInteractionRequest,
  buildWavHeader,
  computeAudioCacheKey,
  isDynamicTtsAllowed,
  mergeVoiceLists,
} from '../server/tts.mjs';
import {
  getCachedZhBookIds,
  getCachedZhVoicesForChapter,
  getMirroredBsbNarrators,
} from '../server/prewarmed-audio.mjs';
import {
  buildChapterDramaticScript,
  inferSpeakerRole,
  splitVerseQuoteSpans,
} from '../server/dramatic.mjs';
import {
  buildGcsObjectName,
  fetchFromGcsCache,
  getGcsCacheConfig,
  uploadToGcsCache,
} from '../server/gcs-cache.mjs';
import {
  loadAllInsights,
  loadBookInsights,
  saveBookInsights,
} from '../scripts/insights-loader.mjs';
import {
  buildChapterPrewarmChunks,
  parsePrewarmArgs,
} from '../scripts/prewarm-audio.mjs';
import {
  CostTracker,
  computeUsdCost,
  estimateTtsCost,
  extractUsageTokens,
  resolveSafeThinkingLevel,
} from '../scripts/cost-guard.mjs';
import {
  buildInsightInteractionRequest,
  parseInsightsArgs,
} from '../scripts/generate-insights.mjs';
import { parseEmbeddingArgs } from '../scripts/generate-embeddings.mjs';
import {
  TAGS_PATH,
  extractChapterQuotes,
  tagSongOfSongsChapter,
} from '../scripts/tag-female-dialogue.mjs';
import {
  FEMALE_VOICE,
  MALE_STYLE,
  MALE_VOICE,
  buildTwoVoiceChapterChunks,
} from '../scripts/prewarm-two-voice-bible.mjs';
import {
  getChapterStudioAudio,
  getStudioAudioStats,
  getStudioChaptersByBook,
  loadStudioAudioManifest,
} from '../server/studio-audio.mjs';
import {
  buildBsbGcsObjectName,
  getBsbLocalFilePath,
  pruneLocalBsbCache,
} from '../server/bsb-audio.mjs';
import {
  ScriptureAudioEngine,
  buildMediaSessionMetadata,
  computeSpokenWeight,
  computeVerseSeekFraction,
  findStudioSeekSec,
  findVerseAtTime,
  formatAudioTime,
  formatSleepRemaining,
  getAvailableAudioModes,
  getPlayableAudioTracks,
  parseCanticleStartVerse,
  resolveBestAudioMode,
  resolveBestAudioTrack,
  resolveSegmentVerseAtTime,
  resolveSegmentVerseProgress,
} from '../src/lib/audioPlayer.ts';
import {
  READING_PLANS,
  findMatchingPlanDay,
  getPlanStats,
  togglePlanDay,
} from '../src/lib/readingPlans.ts';
import {
  computeBibleProgress,
  deleteStudyEntry,
  exportBackupJson,
  exportStudyNotebookMarkdown,
  loadLastPosition,
  loadRecentChapters,
  loadVisitedChapters,
  makeChapterKey,
  makeVerseKey,
  markChapterVisited,
  parseAndMergeBackupJson,
  recordRecentChapter,
  saveLastPosition,
  upsertStudyEntry,
} from '../src/lib/studyStorage.ts';
import { parseTskReferences } from '../src/lib/refJump.ts';
import {
  computeBookSpreadMetrics,
  formatBookPageLabel,
  loadReaderPrefs,
  resolveSpreadForVerseProgress,
  saveReaderPrefs,
} from '../src/lib/readerPrefs.ts';
import { groupVersesIntoBlocks } from '../src/lib/paragraphBlocks.ts';
import { LAYOUT_LABELS, LAYOUT_ORDER, TRANSLATION_NAMES, dayLabel, layoutTranslationSummary } from '../src/lib/labels.ts';
import { getOptionalFontStylesheets } from '../src/lib/fonts.ts';
import { refreshPwaApp } from '../src/lib/pwa.ts';
import { pruneDiskCacheByBytes, touchCacheFile } from '../server/disk-cache.mjs';
import { createLruCache, createRateLimiter } from '../server/rate-limit.mjs';
import { buildBookSlugIndex, injectHtmlMeta, parseShareRoute } from '../server/html-meta.mjs';
import { buildChapterPath, parseAppUrl } from '../src/lib/routing.ts';
import { detectInitialZhScript, getUiCopy, resolveUiLocale } from '../src/lib/i18n.ts';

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

test('Expanded Biblical Mandarin lexicon preserves verified core & OT/NT polyphone rules', () => {
  const sample = '拿俄米和俄备得在迦南，祭司长与长老差遣差役，长子朝见上帝、撒种、弹琴并省察己心，耶稣被钉十字架。';
  const { spokenText, appliedRules } = applyPronunciationLexicon(sample, 'zh');
  assert.ok(spokenText.includes('拿鹅米'));
  assert.ok(spokenText.includes('鹅备得'));
  assert.ok(spokenText.includes('加南'));
  assert.ok(spokenText.includes('祭司掌'));
  assert.ok(spokenText.includes('掌老'));
  assert.ok(spokenText.includes('掌子'));
  assert.ok(spokenText.includes('潮见'));
  assert.ok(spokenText.includes('撒肿'));
  assert.ok(spokenText.includes('谈琴'));
  assert.ok(spokenText.includes('醒察'));
  assert.ok(spokenText.includes('定十字架'));
  assert.ok(appliedRules.length >= 10);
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

test('WAV header builder, deterministic cache keys, Voice Design presets, and multi-speaker request builder', () => {
  const hdr = buildWavHeader(48000, 24000, 1, 16);
  assert.equal(hdr.length, 44);
  assert.equal(hdr.toString('ascii', 0, 4), 'RIFF');
  assert.equal(hdr.toString('ascii', 8, 12), 'WAVE');
  assert.equal(hdr.readUInt32LE(40), 48000);

  assert.equal(VOICE_PRESETS[0].id, 'voice_a9q5t4vjrjca', 'Ear-audited Mandarin Warm Baritone voice_a9q5t4vjrjca must be the default voice');
  assert.ok(VOICE_PRESETS.some((v) => v.id === 'Charon' && v.gender === 'male'), 'Charon should remain configured in presets');
  assert.ok(VOICE_PRESETS.some((v) => v.id === 'Orus' && v.gender === 'male'), 'Male voice Orus should be configured');
  assert.ok(VOICE_PRESETS.some((v) => v.id === 'Schedar' && v.gender === 'male'), 'Male voice Schedar should be configured');
  assert.ok(VOICE_PRESETS.some((v) => v.id === 'voice_lce9ffuevaxv'), 'Flagship Voice Design narrator must be configured');
  assert.ok(VOICE_PRESETS.some((v) => v.id === 'Sulafat'), 'Prebuilt Sulafat voice must remain available');

  const merged = mergeVoiceLists(
    [{ id: 'voice_lce9ffuevaxv', label: 'A' }],
    [{ id: 'voice_lce9ffuevaxv', label: 'Dup' }, { id: 'voice_extra', label: 'B' }],
  );
  assert.equal(merged.length, 2);

  const k1 = computeAudioCacheKey({ model: 'm', voice: 'Sulafat', style: 'calm', spokenText: '拿鹅米' });
  const k2 = computeAudioCacheKey({ model: 'm', voice: 'Sulafat', style: 'calm', spokenText: '拿俄米' });
  assert.notEqual(k1, k2);

  const singleReq = buildTtsInteractionRequest({
    model: 'gemini-3.8-flash-lite-tts',
    voice: 'voice_lce9ffuevaxv',
    style: 'warm narration',
    spokenText: '平安。',
    stream: true,
  });
  assert.ok(Array.isArray(singleReq.generation_config.speech_config));
  assert.equal(singleReq.generation_config.speech_config[0].voice, 'voice_lce9ffuevaxv');
  assert.equal(singleReq.response_format.mime_type, 'audio/l16');

  const turns = [
    { speaker: 'Narrator', text: '波阿斯对路得说：', style: 'calm' },
    { speaker: 'Boaz', text: '“女儿啊，听我说。”', style: 'noble' },
  ];
  const speakers = [
    { speaker: 'Narrator', voice: 'voice_lce9ffuevaxv' },
    { speaker: 'Boaz', voice: 'voice_ec7iun0e8cyo' },
  ];
  const multiReq = buildTtsInteractionRequest({
    model: 'gemini-3.8-flash-tts',
    turns,
    speakers,
    stream: false,
    serviceTier: 'flex',
  });
  assert.deepEqual(multiReq.generation_config.speech_config, { speakers });
  assert.equal(multiReq.input[0].content.length, 2);
  assert.equal(multiReq.input[0].content[0].annotations[0].speaker, 'Narrator');
  assert.equal(multiReq.input[0].content[1].annotations[0].speaker, 'Boaz');
  assert.equal(multiReq.service_tier, 'flex');

  const km1 = computeAudioCacheKey({ model: 'gemini-3.8-flash-tts', speakers, turns });
  const km2 = computeAudioCacheKey({ model: 'gemini-3.8-flash-tts', speakers, turns });
  assert.equal(km1, km2);
  assert.notEqual(km1, k1);
});

test('Dramatic script builder preserves 100% verbatim Scripture text and maps multi-voice roles cleanly', () => {
  const sampleVerses = [
    {
      verseStart: 8,
      verseEnd: 8,
      verseLabel: '8',
      cmncbs: '拿俄米对两个儿媳说：“你们各自回娘家去吧！”',
      bsb: 'Then Naomi said to her two daughters-in-law, "Go back, each of you, to your mother\'s home."',
    },
    {
      verseStart: 16,
      verseEnd: 16,
      verseLabel: '16',
      cmncbs: '路得说：“不要逼我撇你而去，你去哪里，我就去哪里。”',
      bsb: 'But Ruth replied, "Do not urge me to leave you or to turn from following you."',
    },
  ];

  const { spans } = splitVerseQuoteSpans(sampleVerses[0].cmncbs);
  assert.equal(spans.map((s) => s.text).join(''), sampleVerses[0].cmncbs);
  assert.equal(inferSpeakerRole('拿俄米对两个儿媳说：', { bookId: 'RUT', lang: 'zh' }), 'Naomi');
  assert.equal(inferSpeakerRole('耶稣回答说：', { bookId: 'JHN', lang: 'zh' }), 'Jesus');

  const script = buildChapterDramaticScript({
    bookId: 'RUT',
    chapter: 1,
    verses: sampleVerses,
    lang: 'zh',
  });
  assert.equal(script.hasDialogue, true);
  assert.ok(script.cast.length >= 3, 'Expected Narrator + Naomi + FemaleSpeaker cast');
  assert.ok(script.cast.some((c) => c.voice === 'voice_lce9ffuevaxv'));
  assert.ok(script.cast.some((c) => c.voice === 'voice_c3xnhygcxzz1'));

  // Verify zero dropped/altered words across all turns
  const reconstructed = script.chunks
    .flatMap((c) => c.turns.map((t) => t.text))
    .join('')
    .replace(/\s+/g, '');
  const expected = sampleVerses
    .map((v) => v.cmncbs)
    .join('')
    .replace(/\s+/g, '');
  assert.equal(reconstructed, expected);

  // Gospel of Luke & other books use Book of Luke Documentary Male Narrator (Charon) + Disciples (Schedar)
  const lukeScript = buildChapterDramaticScript({
    bookId: 'LUK',
    chapter: 10,
    verses: [
      { verseStart: 17, verseEnd: 17, verseLabel: '17', cmncbs: '那七十个门徒兴高采烈地回来，说：“主啊，我们奉你的名甚至降服了鬼魔！”', bsb: 'The seventy-two returned with joy and said, "Lord, even the demons submit to us in Your name."' },
    ],
    lang: 'zh',
  });
  assert.ok(lukeScript.cast.some((c) => c.speaker === 'Narrator' && c.voice === 'Charon'));
  assert.ok(lukeScript.cast.some((c) => c.speaker === 'MaleSpeaker' && c.voice === 'Schedar'));
});

test('Per-book insights loader persists, sorts chapters, and overlays cleanly over legacy JSON', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbs-insights-'));
  const legacyFile = path.join(tmpDir, 'legacy.json');
  const insightsDir = path.join(tmpDir, 'insights');
  try {
    fs.writeFileSync(
      legacyFile,
      JSON.stringify({
        books: { RUT: { big_idea_zh: 'legacy-ruth' }, GEN: { big_idea_zh: 'legacy-gen' } },
        chapters: { 'RUT:1': { title_zh: 'legacy-ruth-1' } },
      }),
    );

    saveBookInsights(
      'GEN',
      {
        model: 'gemini-helium',
        intro: { big_idea_zh: 'fresh-gen' },
        chapters: { '2': { title_zh: 'ch2' }, '1': { title_zh: 'ch1' } },
      },
      insightsDir,
    );

    const loadedGen = loadBookInsights('GEN', insightsDir);
    assert.deepEqual(Object.keys(loadedGen.chapters), ['1', '2']);
    assert.equal(loadedGen.intro.big_idea_zh, 'fresh-gen');

    const all = loadAllInsights({ insightsDir, legacyPath: legacyFile });
    assert.equal(all.books.GEN.big_idea_zh, 'fresh-gen');
    assert.equal(all.books.RUT.big_idea_zh, 'legacy-ruth');
    assert.equal(all.chapters['GEN:1'].title_zh, 'ch1');
    assert.equal(all.chapters['RUT:1'].title_zh, 'legacy-ruth-1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Optional GCS cache helpers stay disabled without bucket and write-through cleanly when configured', async () => {
  assert.equal(getGcsCacheConfig({}).enabled, false);
  const env = {
    AUDIO_CACHE_GCS_BUCKET: 'test-bible-audio-bucket',
    AUDIO_CACHE_GCS_PREFIX: 'tts-v1/',
    AUDIO_CACHE_GCS_TOKEN: 'fake-test-token',
  };
  assert.equal(getGcsCacheConfig(env).enabled, true);
  assert.equal(buildGcsObjectName('abc123', 'mp3', env), 'tts-v1/abc123.mp3');

  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'mbs-gcs-'));
  try {
    const fakeMp3 = Buffer.alloc(512, 0x49);
    let uploadedUrl = '';
    const mockFetch = async (url, init = {}) => {
      if (init.method === 'POST') {
        uploadedUrl = url;
        return { ok: true, status: 200 };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => fakeMp3.buffer.slice(fakeMp3.byteOffset, fakeMp3.byteOffset + fakeMp3.byteLength),
      };
    };

    const hit = await fetchFromGcsCache('abc123', tmpCache, { env, fetchImpl: mockFetch });
    assert.ok(hit);
    assert.equal(hit.source, 'gcs');
    assert.equal(hit.mimeType, 'audio/mpeg');
    assert.ok(fs.existsSync(hit.filePath));

    const uploaded = await uploadToGcsCache('abc123', hit.filePath, 'audio/mpeg', { env, fetchImpl: mockFetch });
    assert.equal(uploaded, true);
    assert.ok(uploadedUrl.includes('test-bible-audio-bucket'));
  } finally {
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});

test('Prewarm CLI argument parser and chunk builder match server TTS cache keys exactly', () => {
  const opts = parsePrewarmArgs([
    '--books=RUT,ROM',
    '--chapters=PSA:23',
    '--mode=zh,briefing',
    '--model=gemini-3.8-flash-lite-tts',
    '--voice=voice_lce9ffuevaxv',
    '--tier=flex',
  ]);
  assert.deepEqual(opts.targets, ['RUT', 'ROM', 'PSA:23']);
  assert.deepEqual(opts.modes, ['zh', 'briefing']);
  assert.equal(opts.tier, 'flex');

  const mockChapter = {
    book: { id: 'RUT', name_zh_hans: '路得记' },
    chapter: 1,
    curatedSummary: {
      title_zh: '患难见真情',
      briefing_intro_zh: '这一章讲述拿俄米与路得的故事。',
      briefing_takeaway_zh: '愿我们持守忠贞之爱。',
    },
    verses: [
      { verseStart: 1, verseEnd: 1, verseLabel: '1', cmncbs: '拿俄米住在摩押。', bsb: 'Naomi lived in Moab.' },
      { verseStart: 2, verseEnd: 2, verseLabel: '2', cmncbs: '城里的长老聚集。', bsb: 'The elders gathered.' },
    ],
  };

  const chunks = buildChapterPrewarmChunks(mockChapter, {
    modes: ['zh', 'briefing'],
    model: 'gemini-3.8-flash-lite-tts',
    voice: 'voice_lce9ffuevaxv',
  });
  // 1 grouped verse chunk + intro + outro (deduped across zh & briefing!)
  assert.equal(chunks.length, 3);
  const verseChunk = chunks.find((c) => c.label.includes('RUT 1:1-2'));
  assert.ok(verseChunk);
  assert.ok(verseChunk.spokenText.includes('拿鹅米'), 'Pronunciation lexicon must be applied identically');
  assert.ok(verseChunk.spokenText.includes('掌老'), 'Polyphone fix must be applied identically');

  const preset = VOICE_PRESETS.find((v) => v.id === 'voice_lce9ffuevaxv');
  const serverKey = computeAudioCacheKey({
    model: 'gemini-3.8-flash-lite-tts',
    voice: 'voice_lce9ffuevaxv',
    style: preset.defaultStyle,
    spokenText: verseChunk.spokenText,
  });
  assert.equal(verseChunk.cacheKey, serverKey, 'Prewarm cache key MUST match server/tts.mjs key byte-for-byte');
});

test('Media Session metadata builder and Sleep Timer state transitions work cleanly', () => {
  assert.equal(formatSleepRemaining(null), '');
  assert.equal(formatSleepRemaining(0), '');
  assert.equal(formatSleepRemaining(65), '1:05');
  assert.equal(formatSleepRemaining(900), '15:00');

  const meta = buildMediaSessionMetadata(
    { id: 's1', label: '路得记 1:16-17', text: '', lang: 'zh' },
    { title: '路得记 第1章 · Ruth 1', album: '路得记 (Ruth) · Modern Bible Studio' },
    '诗意叙事女声',
  );
  assert.equal(meta.title, '路得记 1:16-17');
  assert.ok(meta.artist.includes('诗意叙事女声'));
  assert.equal(meta.album, '路得记 (Ruth) · Modern Bible Studio');
  assert.equal(meta.artwork[0].src, '/icon.svg');

  const emitted = [];
  const engine = new ScriptureAudioEngine((st) => emitted.push(st));
  engine.setSleepTimer('15m');
  const latest15 = emitted[emitted.length - 1];
  assert.equal(latest15.sleepTimerMode, '15m');
  assert.ok(latest15.sleepRemainingSec >= 898 && latest15.sleepRemainingSec <= 900);

  engine.setSleepTimer('chapter');
  assert.equal(emitted[emitted.length - 1].sleepTimerMode, 'chapter');
  assert.equal(emitted[emitted.length - 1].sleepRemainingSec, null);

  engine.setSleepTimer('off');
  assert.equal(emitted[emitted.length - 1].sleepTimerMode, 'off');
  engine.stop();
});

test('Studio Musical Audio manifest loads 28 Ruth & Luke tracks and findVerseAtTime syncs accurately', () => {
  const manifest = loadStudioAudioManifest();
  const stats = getStudioAudioStats();
  assert.equal(stats.tracks, 28);
  assert.deepEqual(stats.books, ['LUK', 'RUT']);
  assert.ok(stats.totalDurationMin > 110);
  assert.equal(manifest.gcsPrefix, 'studio-dramas/');

  const rut1 = getChapterStudioAudio('RUT', 1);
  assert.ok(rut1?.zh && rut1?.en);
  assert.equal(rut1.zh.hasSinging, true);
  assert.equal(rut1.en.hasSinging, true);
  assert.equal(rut1.zh.verses.length, 22);
  assert.equal(rut1.en.verses.length, 22);

  const luk1 = getChapterStudioAudio('LUK', 1);
  assert.ok(luk1?.zh && luk1?.en);
  assert.equal(luk1.zh.canticles.length, 2);
  assert.equal(luk1.en.canticles.length, 2);

  const luk2 = getChapterStudioAudio('LUK', 2);
  assert.ok(luk2?.zh && luk2?.en);
  assert.equal(luk2.zh.canticles.length, 2);
  assert.ok(luk2.en.verses.length === 52, 'Stitched Luke 2 EN should include all 52 verses');

  const luk10 = getChapterStudioAudio('LUK', 10);
  assert.ok(luk10?.zh && luk10?.en);
  assert.equal(luk10.zh.hasSinging, true);
  assert.equal(luk10.en.hasSinging, true);
  assert.equal(luk10.zh.canticles.length, 1);
  assert.equal(luk10.en.canticles.length, 1);
  assert.equal(luk10.zh.verses.length, 42);
  assert.equal(luk10.en.verses.length, 42);

  assert.equal(getChapterStudioAudio('GEN', 1), null);

  const sampleTimings = [
    { v: 1, t: 3.5 },
    { v: 2, t: 14.0 },
    { v: 16, t: 192.4 },
    { v: 17, t: 215.8 },
  ];
  assert.equal(findVerseAtTime(sampleTimings, 0), 1);
  assert.equal(findVerseAtTime(sampleTimings, 13.5), 1);
  assert.equal(findVerseAtTime(sampleTimings, 13.85), 2);
  assert.equal(findVerseAtTime(sampleTimings, 200.0), 16);
  assert.equal(findVerseAtTime(sampleTimings, 220.0), 17);
  assert.equal(findVerseAtTime([], 5), null);
});

test('Gemini cost-control guardrails enforce safe defaults, thinking_level, post-2027 TTS rates, and --max-usd caps', () => {
  // 1. Safe thinking_level resolution (Flash-Lite -> minimal, Gemini 4/Helium -> low, never silent high)
  assert.equal(resolveSafeThinkingLevel('gemini-3.5-flash-lite').level, 'minimal');
  assert.equal(resolveSafeThinkingLevel('gemini-helium').level, 'low');
  assert.equal(resolveSafeThinkingLevel('gemini-4-hydrogen').level, 'low');
  const normMin = resolveSafeThinkingLevel('gemini-helium', 'minimal');
  assert.equal(normMin.level, 'low');
  assert.ok(normMin.warning?.includes('normalized to "low"'));
  const highWarn = resolveSafeThinkingLevel('gemini-helium', 'high');
  assert.equal(highWarn.level, 'high');
  assert.ok(highWarn.warning?.includes('High-cost warning'));
  assert.throws(() => resolveSafeThinkingLevel('gemini-helium', 'invalid'));

  // 2. Output + thinking token billing & Flex 50% discount
  const heliumStd = computeUsdCost({
    model: 'gemini-helium',
    tier: 'standard',
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    thinkingTokens: 3_000_000,
  });
  // $1.50 input + (1M + 3M) * $7.50 = $31.50
  assert.equal(Number(heliumStd.toFixed(2)), 31.5);
  const flashLiteFlex = computeUsdCost({
    model: 'gemini-3.5-flash-lite',
    tier: 'flex',
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    thinkingTokens: 0,
  });
  // $0.15 + $1.25 = $1.40
  assert.equal(Number(flashLiteFlex.toFixed(2)), 1.4);

  // 3. Post-Jan 1, 2027 TTS rates (1 hr = 3600s = 90,000 audio tokens -> $1.08 Std / $0.54 Flex for flash-lite-tts)
  const ttsHrStd = estimateTtsCost({
    model: 'gemini-3.8-flash-lite-tts',
    tier: 'standard',
    chars: 0,
    audioSeconds: 3600,
  });
  assert.equal(ttsHrStd.estUsd, 1.08);
  const ttsHrFlex = estimateTtsCost({
    model: 'gemini-3.8-flash-lite-tts',
    tier: 'flex',
    chars: 0,
    audioSeconds: 3600,
  });
  assert.equal(ttsHrFlex.estUsd, 0.54);
  const ttsFlashStd = estimateTtsCost({
    model: 'gemini-3.8-flash-tts',
    tier: 'standard',
    chars: 0,
    audioSeconds: 3600,
  });
  assert.equal(ttsFlashStd.estUsd, 1.62);

  // 4. Interactions usage extraction + CostTracker hard --max-usd budget stop & calibration projection
  const u = extractUsageTokens({
    usage: { total_input_tokens: 2000, total_output_tokens: 1000, total_thought_tokens: 3000 },
  });
  assert.deepEqual(u, { inputTokens: 2000, outputTokens: 1000, thinkingTokens: 3000, fromApi: true });

  const tracker = new CostTracker({ model: 'gemini-helium', tier: 'standard', maxUsd: 0.05, thinkingLevel: 'low' });
  tracker.record(u); // $0.003 + $0.03 = $0.033
  assert.equal(tracker.isOverBudget(), false);
  tracker.record(u); // $0.066 >= $0.05 -> HARD STOP
  assert.equal(tracker.isOverBudget(), true);
  const report = tracker.formatCalibrationReport(100);
  assert.ok(report.includes('Projected full run (100 calls)'));
  assert.ok(report.includes('75% of billed output'));

  // 5. CLI parsers & Interactions request builder across bulk scripts
  const insDefaults = parseInsightsArgs([]);
  assert.equal(insDefaults.model, 'gemini-3.5-flash-lite');
  assert.equal(insDefaults.thinkingLevel, 'minimal');
  assert.equal(insDefaults.tier, 'flex');
  assert.equal(insDefaults.maxUsd, 5.0);

  const insCustom = parseInsightsArgs([
    '--books=GEN,EXO',
    '--model',
    'gemini-helium',
    '--sample',
    '5',
    '--max-usd',
    '2.50',
    '--dry-run',
  ]);
  assert.equal(insCustom.model, 'gemini-helium');
  assert.equal(insCustom.thinkingLevel, 'low');
  assert.equal(insCustom.sample, 5);
  assert.equal(insCustom.maxUsd, 2.5);
  assert.equal(insCustom.dryRun, true);

  const req = buildInsightInteractionRequest({
    model: 'gemini-helium',
    tier: 'flex',
    prompt: 'hello',
    schema: { type: 'object' },
  });
  assert.equal(req.generation_config.thinking_level, 'low');
  assert.equal(req.service_tier, 'flex');

  const prewarmDefaults = parsePrewarmArgs([]);
  assert.deepEqual(prewarmDefaults.modes, ['briefing-only']);
  assert.equal(prewarmDefaults.model, 'gemini-3.8-flash-lite-tts');
  assert.equal(prewarmDefaults.tier, 'flex');
  assert.equal(prewarmDefaults.maxUsd, 5.0);

  const briefingOnlyChunks = buildChapterPrewarmChunks(
    {
      book: { id: 'RUT', name_zh_hans: '路得记' },
      chapter: 1,
      curatedSummary: {
        title_zh: '患难见真情',
        briefing_intro_zh: '开场导读。',
        briefing_takeaway_zh: '章末默想。',
      },
      verses: [
        { verseStart: 1, verseEnd: 1, verseLabel: '1', cmncbs: '第一节经文。', bsb: 'Verse one.' },
      ],
    },
    { modes: ['briefing-only'], model: 'gemini-3.8-flash-lite-tts', voice: 'voice_lce9ffuevaxv' },
  );
  assert.equal(briefingOnlyChunks.length, 2, 'briefing-only should generate ONLY intro + takeaway, skipping full Scripture');

  const embOpts = parseEmbeddingArgs(['--sample', '5', '--max-usd', '1.25', '--dry-run']);
  assert.equal(embOpts.sample, 5);
  assert.equal(embOpts.maxUsd, 1.25);
  assert.equal(embOpts.dryRun, true);
});

test('Audio timeline helpers, canticle verse parser, studio chapter map, 150-entry lexicon, and 66-book verse_ref integrity', () => {
  assert.equal(formatAudioTime(0), '0:00');
  assert.equal(formatAudioTime(-5), '0:00');
  assert.equal(formatAudioTime(295.32), '4:55');
  assert.equal(formatAudioTime(751.7), '12:31');

  assert.equal(parseCanticleStartVerse('圣诗一（路得）· 你往哪里去，我也往那里去 (1:16b–17)'), 16);
  assert.equal(parseCanticleStartVerse('圣诗一：玛丽亚《尊主颂》Magnificat (1:46–55)'), 46);
  assert.equal(parseCanticleStartVerse('Canticle III · The Angels’ Chorus / Gloria (2:14)'), 14);
  assert.equal(parseCanticleStartVerse('圣诗：《论四福与论四祸》Beatitudes & Woes (6:20–26)'), 20);
  assert.equal(parseCanticleStartVerse('圣诗：《耶稣喜乐颂赞》Song of Praise (10:21–22)'), 21);
  assert.equal(parseCanticleStartVerse('No verse reference'), null);

  const byBook = getStudioChaptersByBook();
  assert.deepEqual(byBook.RUT, [1, 2, 3, 4]);
  assert.deepEqual(byBook.LUK, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  // Verify newly expanded 66-book Mandarin polyphone & rare proper name lexicon rules
  const otNtSample =
    '千夫长与省长看守牲畜、献供物并领受冠冕，撒母耳与撒玛利亚的迦勒在大马士革和以马忤斯看见预言应验。';
  const { spokenText } = applyPronunciationLexicon(otNtSample, 'zh');
  assert.ok(spokenText.includes('千夫掌'));
  assert.ok(spokenText.includes('省掌'));
  assert.ok(spokenText.includes('刊守'));
  assert.ok(spokenText.includes('牲触'));
  assert.ok(spokenText.includes('共物'));
  assert.ok(spokenText.includes('官冕'));
  assert.ok(spokenText.includes('萨母耳'));
  assert.ok(spokenText.includes('萨玛利亚'));
  assert.ok(spokenText.includes('加勒'));
  assert.ok(spokenText.includes('大马士格'));
  assert.ok(spokenText.includes('以马午斯'));
  assert.ok(spokenText.includes('映验'));

  // Regression guard: ensure zero double-chapter verse_ref colons (e.g. "8:21") across all 66 insight files
  const insightsDir = path.resolve(process.cwd(), 'data', 'insights');
  const files = fs.readdirSync(insightsDir).filter((f) => f.endsWith('.json'));
  assert.equal(files.length, 66);
  let totalNotes = 0;
  for (const f of files) {
    const doc = JSON.parse(fs.readFileSync(path.join(insightsDir, f), 'utf8'));
    for (const chObj of Object.values(doc.chapters || {})) {
      for (const note of chObj.clarity_notes || []) {
        totalNotes++;
        assert.ok(
          !String(note.verse_ref || '').includes(':'),
          `Unexpected chapter prefix in ${f} verse_ref: ${note.verse_ref}`,
        );
      }
    }
  }
  assert.ok(totalNotes >= 2300, `Expected >=2300 curated clarity notes, found ${totalNotes}`);
});

test('Reading plans progress, Study Notebook Markdown export, last position, and TSK reference jump parser', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  // 1. Reading plans
  assert.equal(READING_PLANS.length, 5);
  let prog = togglePlanDay('ruth-musical', 'ruth-1', {}, mockStorage);
  const ruthPlan = READING_PLANS.find((p) => p.id === 'ruth-musical');
  const st1 = getPlanStats(ruthPlan, prog);
  assert.equal(st1.completed, 1);
  assert.equal(st1.percent, 25);
  assert.equal(st1.nextDay.dayId, 'ruth-2');
  const match = findMatchingPlanDay('RUT', 1, prog);
  assert.equal(match?.isCompleted, true);
  prog = togglePlanDay('ruth-musical', 'ruth-1', prog, mockStorage);
  assert.equal(getPlanStats(ruthPlan, prog).completed, 0);

  // 2. Study notebook & Markdown export
  let entries = {};
  entries = upsertStudyEntry(
    entries,
    {
      bookId: 'RUT',
      bookNameZh: '路得记',
      bookNameEn: 'Ruth',
      chapter: 1,
      verseStart: 16,
      verseLabel: '16',
      zhText: '不要逼我撇你而去。',
      bsbText: 'Do not urge me to leave you.',
      highlight: 'gold',
      bookmarked: true,
      note: '忠贞的爱。',
    },
    mockStorage,
  );
  const key = makeVerseKey('RUT', 1, 16);
  assert.ok(entries[key]);
  const md = exportStudyNotebookMarkdown(entries, '2027-01-01');
  assert.ok(md.includes('路得记 1:16'));
  assert.ok(md.includes('忠贞的爱。'));
  assert.ok(md.includes('琥珀金'));

  // Clearing highlight, bookmark, and note automatically removes the entry
  entries = upsertStudyEntry(
    entries,
    {
      bookId: 'RUT',
      bookNameZh: '路得记',
      bookNameEn: 'Ruth',
      chapter: 1,
      verseStart: 16,
      verseLabel: '16',
      zhText: '不要逼我撇你而去。',
      bsbText: 'Do not urge me to leave you.',
    },
    mockStorage,
  );
  assert.equal(Object.keys(entries).length, 0);

  // Delete helper + last position round-trip
  entries = upsertStudyEntry(
    entries,
    {
      bookId: 'PSA',
      bookNameZh: '诗篇',
      bookNameEn: 'Psalms',
      chapter: 23,
      verseStart: 1,
      verseLabel: '1',
      zhText: '耶和华是我的牧者。',
      bsbText: 'The LORD is my shepherd.',
      bookmarked: true,
    },
    mockStorage,
  );
  entries = deleteStudyEntry(entries, makeVerseKey('PSA', 23, 1), mockStorage);
  assert.equal(Object.keys(entries).length, 0);

  saveLastPosition({ bookId: 'LUK', chapter: 2, bookNameZh: '路加福音', bookNameEn: 'Luke' }, mockStorage);
  const restored = loadLastPosition(mockStorage);
  assert.equal(restored?.bookId, 'LUK');
  assert.equal(restored?.chapter, 2);

  // 3. TSK Cross-reference parser (including exact DB abbreviations Jud vs Jude, De, Lu, Joh, Mr, So, Joe)
  const tskSample =
    'Jud 2:16; Ge 12:10; De 28:38; 1Sa 1:1; Ps 23:1-3; So 2:1; Joe 1:10; Mt 1:5; Mr 1:1; Lu 24:28; Joh 13:37; 1Co 13:4; Jude 1:14; Re 21:4; Ge 12:10';
  const refs = parseTskReferences(tskSample);
  assert.equal(refs.length, 14, 'Should deduplicate repeat references and parse all 14 distinct TSK refs');
  assert.deepEqual(
    refs.map((r) => `${r.bookId}:${r.chapter}:${r.verseStart}`),
    [
      'JDG:2:16',
      'GEN:12:10',
      'DEU:28:38',
      '1SA:1:1',
      'PSA:23:1',
      'SNG:2:1',
      'JOL:1:10',
      'MAT:1:5',
      'MRK:1:1',
      'LUK:24:28',
      'JHN:13:37',
      '1CO:13:4',
      'JUD:1:14',
      'REV:21:4',
    ],
  );
});

test('Reader prefs persistence (focusMode + legacy appMode migration), language labels, and Book-Flip 2-page/1-page pagination math', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  const AUDIO_DEFAULTS = {
    playbackRate: 1,
    preferredZhVoice: 'voice_a9q5t4vjrjca',
    autoAdvance: false,
    preferredTrackByLang: {},
  };

  assert.deepEqual(loadReaderPrefs(mockStorage), {
    focusMode: false,
    layout: 'parallel',
    zhScript: 'cmncbs',
    uiLang: 'auto',
    fontScale: 1,
    zhFont: 'serif',
    enFont: 'serif',
    readingMode: 'scroll',
    textFlow: 'paragraph',
    showVerseNumbers: true,
    showHeadings: true,
    calvinView: 'auto',
    ...AUDIO_DEFAULTS,
  });

  // v1 + legacy standalone keys migrate on first v2 load
  mem.set('mbs-reader-prefs-v1', JSON.stringify({ appMode: 'read', layout: 'en-only', fontScale: 1.3 }));
  mem.set('mbs-voice-id', 'voice_lce9ffuevaxv');
  mem.set('mbs-auto-advance', 'true');
  const migrated = loadReaderPrefs(mockStorage);
  assert.equal(migrated.focusMode, false, 'Legacy appMode:read must migrate to focusMode:false');
  assert.equal(migrated.layout, 'en-only');
  assert.equal(migrated.fontScale, 1.3);
  assert.equal(migrated.showVerseNumbers, true);
  assert.equal(migrated.showHeadings, true);
  assert.equal(migrated.calvinView, 'auto');
  assert.equal(migrated.preferredZhVoice, 'voice_lce9ffuevaxv');
  assert.equal(migrated.autoAdvance, true);
  mem.set('mbs-voice-id', 'evil-voice');
  assert.equal(loadReaderPrefs(mockStorage).preferredZhVoice, 'voice_a9q5t4vjrjca');

  const saved = {
    focusMode: true, layout: 'zh-only', zhScript: 'cmncbt', uiLang: 'en', fontScale: 1.15, zhFont: 'sans', enFont: 'roboto', readingMode: 'flip', textFlow: 'verse',
    showVerseNumbers: false, showHeadings: false, calvinView: 'digest',
    playbackRate: 1.15, preferredZhVoice: 'voice_lce9ffuevaxv', autoAdvance: true,
    preferredTrackByLang: { zh: 'studio-zh', en: 'bsb:souer' },
  };
  saveReaderPrefs(saved, mockStorage);
  assert.ok(mem.has('mbs-reader-prefs-v2'));
  assert.deepEqual(loadReaderPrefs(mockStorage), saved);

  // Invalid stored focusMode / textFlow / display switches / rate / uiLang / track map safely fall back to defaults
  mem.set('mbs-reader-prefs-v2', JSON.stringify({ focusMode: 'yes', textFlow: 'invalid', showVerseNumbers: 'no', showHeadings: 0, uiLang: 'klingon', layout: 'parallel', playbackRate: 9, preferredTrackByLang: 'x' }));
  assert.equal(loadReaderPrefs(mockStorage).focusMode, false);
  assert.equal(loadReaderPrefs(mockStorage).textFlow, 'paragraph');
  assert.equal(loadReaderPrefs(mockStorage).showVerseNumbers, true);
  assert.equal(loadReaderPrefs(mockStorage).showHeadings, true);
  assert.equal(loadReaderPrefs(mockStorage).uiLang, 'auto');
  assert.equal(loadReaderPrefs(mockStorage).playbackRate, 1);
  assert.deepEqual(loadReaderPrefs(mockStorage).preferredTrackByLang, {});
  mem.set('mbs-reader-prefs-v2', JSON.stringify({ calvinView: 'zh' }));
  assert.equal(loadReaderPrefs(mockStorage).calvinView, 'zh');
  mem.set('mbs-reader-prefs-v2', JSON.stringify({ calvinView: 'bilingual' }));
  assert.equal(loadReaderPrefs(mockStorage).calvinView, 'bilingual');

  // Flowing paragraph & poetry block grouping uses per-translation paragraphBreaks & poetryFlags
  const sampleVerses = [
    {
      verseStart: 1,
      verseEnd: 1,
      verseLabel: '1',
      isMerged: false,
      paragraphBreak: true,
      isPoetry: false,
      paragraphBreaks: { cmncbs: true, cmncbt: true, bsb: true },
      poetryFlags: { cmncbs: false, cmncbt: false, bsb: false },
      headings: { cmncbs: '序言', cmncbt: '序言', bsb: 'Prologue' },
      cmncbs: '第一句。',
      cmncbt: '第一句。',
      bsb: 'First sentence.',
      cuv: '',
      footnotes: { cmncbs: [], cmncbt: [], bsb: [], cuv: [] },
    },
    {
      verseStart: 2,
      verseEnd: 2,
      verseLabel: '2',
      isMerged: false,
      paragraphBreak: true,
      isPoetry: false,
      // BSB breaks paragraph on v2 while cmncbs keeps v1+v2 in one paragraph!
      paragraphBreaks: { cmncbs: false, cmncbt: false, bsb: true },
      poetryFlags: { cmncbs: false, cmncbt: false, bsb: false },
      headings: { cmncbs: null, cmncbt: null, bsb: null },
      cmncbs: '第二句。',
      cmncbt: '第二句。',
      bsb: 'Second paragraph in BSB.',
      cuv: '',
      footnotes: { cmncbs: [], cmncbt: [], bsb: [], cuv: [] },
    },
    {
      verseStart: 3,
      verseEnd: 3,
      verseLabel: '3',
      isMerged: false,
      paragraphBreak: false,
      isPoetry: true,
      paragraphBreaks: { cmncbs: false, cmncbt: false, bsb: false },
      poetryFlags: { cmncbs: true, cmncbt: true, bsb: true },
      headings: { cmncbs: null, cmncbt: null, bsb: null },
      cmncbs: '我的心尊主为大，',
      cmncbt: '我的心尊主為大，',
      bsb: 'My soul magnifies the Lord,',
      cuv: '',
      footnotes: { cmncbs: [], cmncbt: [], bsb: [], cuv: [] },
    },
    {
      verseStart: 4,
      verseEnd: 4,
      verseLabel: '4',
      isMerged: false,
      paragraphBreak: true,
      isPoetry: false,
      paragraphBreaks: { cmncbs: true, cmncbt: true, bsb: true },
      poetryFlags: { cmncbs: false, cmncbt: false, bsb: false },
      headings: { cmncbs: null, cmncbt: null, bsb: null },
      cmncbs: '随后回到叙述。',
      cmncbt: '隨後回到敘述。',
      bsb: 'Back to prose narrative.',
      cuv: '',
      footnotes: { cmncbs: [], cmncbt: [], bsb: [], cuv: [] },
    },
  ];

  const zhBlocks = groupVersesIntoBlocks(sampleVerses, 'zh-only', 'cmncbs');
  assert.equal(zhBlocks.length, 3, 'cmncbs should produce prose(v1-2) -> poetry(v3) -> prose(v4)');
  assert.equal(zhBlocks[0].kind, 'prose');
  assert.equal(zhBlocks[0].heading, '序言');
  assert.deepEqual(
    zhBlocks[0].items.map((x) => x.verse.verseStart),
    [1, 2],
  );
  assert.equal(zhBlocks[1].kind, 'poetry');
  assert.equal(zhBlocks[2].kind, 'prose');

  const bsbBlocks = groupVersesIntoBlocks(sampleVerses, 'en-only', 'cmncbs');
  assert.equal(bsbBlocks.length, 4, 'BSB should respect its own v2 paragraph break -> 4 blocks');
  assert.equal(bsbBlocks[0].heading, 'Prologue');
  assert.deepEqual(
    bsbBlocks[1].items.map((x) => x.verse.verseStart),
    [2],
  );

  // The language menu lists every layout exactly once, in menu order.
  assert.deepEqual([...LAYOUT_ORDER].sort(), ['en-only', 'parallel', 'three-col', 'zh-only']);
  assert.equal(LAYOUT_LABELS['zh-only'], '中文');
  assert.equal(LAYOUT_LABELS['en-only'], 'English');

  // Desktop single-language -> true 2-page spread
  const wideZh = computeBookSpreadMetrics({
    viewportWidth: 1100,
    layout: 'zh-only',
    scrollWidth: 2252, // 2 spreads of (1100 + 52) - 52
  });
  assert.equal(wideZh.columnsPerSpread, 2);
  assert.equal(wideZh.totalSpreads, 2);
  assert.equal(wideZh.totalPages, 4);
  assert.equal(formatBookPageLabel(0, wideZh), '第 1–2 / 4 页');
  assert.equal(formatBookPageLabel(1, wideZh), '第 3–4 / 4 页');

  // Desktop bilingual -> 1 facing spread (zh left + BSB right)
  const wideBi = computeBookSpreadMetrics({
    viewportWidth: 1100,
    layout: 'parallel',
    scrollWidth: 3404,
  });
  assert.equal(wideBi.columnsPerSpread, 1);
  assert.equal(wideBi.totalSpreads, 3);
  assert.equal(formatBookPageLabel(1, wideBi), '第 2 / 3 页');

  // Mobile -> 1 single page
  const mob = computeBookSpreadMetrics({
    viewportWidth: 350,
    layout: 'zh-only',
    scrollWidth: 1106,
  });
  assert.equal(mob.columnsPerSpread, 1);
  assert.equal(mob.trackWidth, 350);
  assert.equal(mob.totalSpreads, 3);

  // Sub-pixel mobile (iPhone 18 Pro 356.844px) & odd fractional desktop (1123.7px) lock exact integers <= viewportWidth
  const fracMob = computeBookSpreadMetrics({
    viewportWidth: 356.844,
    layout: 'zh-only',
    scrollWidth: 5745,
  });
  assert.equal(Number.isInteger(fracMob.trackWidth), true);
  assert.equal(Number.isInteger(fracMob.columnWidth), true);
  assert.equal(Number.isInteger(fracMob.spreadStride), true);
  assert.ok(fracMob.trackWidth <= 356.844);
  assert.equal(fracMob.spreadStride, fracMob.trackWidth + fracMob.columnGap);

  const oddDesk = computeBookSpreadMetrics({
    viewportWidth: 1123.7,
    layout: 'zh-only',
    scrollWidth: 4600,
  });
  assert.equal(oddDesk.columnsPerSpread, 2);
  assert.equal(Number.isInteger(oddDesk.columnWidth), true);
  assert.equal(Number.isInteger(oddDesk.trackWidth), true);
  assert.equal(oddDesk.trackWidth, oddDesk.columnWidth * 2 + oddDesk.columnGap);
  assert.ok(oddDesk.trackWidth <= 1123.7);
});

test('Audio cursor resolver tracks every verse in 2-verse chunks, studio timings, and whole-chapter BSB audio', () => {
  const w7 = computeSpokenWeight('他作为见证人来为光做见证，叫世人可以借着他相信。');
  const w8 = computeSpokenWeight('约翰不是那光，而是那光的见证人。');
  assert.ok(w7 > w8, `Longer v7 (${w7}) should outweigh shorter v8 (${w8})`);

  const groupedSeg = {
    id: 'zh-7',
    label: '约翰福音 1:7-8',
    verseStart: 7,
    verseWeights: [
      { v: 7, weight: w7 },
      { v: 8, weight: w8 },
    ],
    text: '...',
    lang: 'zh',
  };
  assert.equal(resolveSegmentVerseAtTime(groupedSeg, 0, 14), 7, 'Start of chunk highlights v7');
  assert.equal(resolveSegmentVerseAtTime(groupedSeg, 6.0, 14), 7, 'Mid-v7 still highlights v7');
  assert.equal(resolveSegmentVerseAtTime(groupedSeg, 11.5, 14), 8, 'Late in chunk cleanly advances cursor to v8');
  assert.equal(resolveSegmentVerseAtTime(groupedSeg, 14.0, 14), 8, 'End of chunk stays on v8');

  // Exact Studio SRT timings override weights
  const studioSeg = {
    id: 'studio-ruth-1',
    label: 'Ruth 1 Studio',
    verseStart: 1,
    verseTimings: [
      { v: 1, t: 4.5 },
      { v: 16, t: 183.0 },
      { v: 17, t: 205.2 },
    ],
    text: '',
    lang: 'zh',
  };
  assert.equal(resolveSegmentVerseAtTime(studioSeg, 10, 295), 1);
  assert.equal(resolveSegmentVerseAtTime(studioSeg, 183.0, 295), 16);
  assert.equal(resolveSegmentVerseAtTime(studioSeg, 206.0, 295), 17);

  // Whole-chapter BSB human audio honors leadInSec before proportional split
  const bsbSeg = {
    id: 'bsb-1',
    label: 'John 1 (BSB)',
    verseStart: 1,
    leadInSec: 4.0,
    verseWeights: [
      { v: 1, weight: 50 },
      { v: 2, weight: 50 },
    ],
    text: '',
    lang: 'en',
  };
  assert.equal(resolveSegmentVerseAtTime(bsbSeg, 2.0, 24), 1, 'During chapter title lead-in stays on v1');
  assert.equal(resolveSegmentVerseAtTime(bsbSeg, 16.0, 24), 2, 'Past midpoint of spoken body advances to v2');

  // Fallback for single-verse or briefing segment
  assert.equal(resolveSegmentVerseAtTime({ id: 'b', label: 'Intro', text: '', lang: 'zh' }, 5, 20), null);
  assert.equal(
    resolveSegmentVerseAtTime({ id: 's', label: 'v3', verseStart: 3, text: '', lang: 'zh' }, 5, 20),
    3,
  );

  // Engine stop() always clears activeVerse cleanly
  const statuses = [];
  const engine = new ScriptureAudioEngine((st) => statuses.push(st));
  engine.stop();
  const last = statuses[statuses.length - 1];
  assert.equal(last.state, 'idle');
  assert.equal(last.activeVerse, null);
  assert.equal(last.activeSegment, null);
});

test('BSB human audio GCS naming and bounded local cache LRU pruning work cleanly', () => {
  assert.equal(buildBsbGcsObjectName('souer', 'jhn', 1), 'bsb-human/souer/JHN_1.mp3');
  assert.equal(buildBsbGcsObjectName('David', '1co', 13, 'custom/'), 'custom/david/1CO_13.mp3');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbs-bsb-cache-'));
  try {
    const f1 = getBsbLocalFilePath('souer', 'GEN', 1, tmpDir);
    const f2 = getBsbLocalFilePath('souer', 'GEN', 2, tmpDir);
    const f3 = getBsbLocalFilePath('souer', 'GEN', 3, tmpDir);
    fs.mkdirSync(path.dirname(f1), { recursive: true });
    fs.writeFileSync(f1, Buffer.alloc(2048, 1));
    fs.writeFileSync(f2, Buffer.alloc(2048, 2));
    fs.writeFileSync(f3, Buffer.alloc(2048, 3));
    const t0 = Date.now() / 1000;
    fs.utimesSync(f1, t0 - 30, t0 - 30);
    fs.utimesSync(f2, t0 - 10, t0 - 10);
    fs.utimesSync(f3, t0, t0);

    const removed = pruneLocalBsbCache(tmpDir, 2);
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(f1), false, 'Oldest cached chapter should be evicted');
    assert.equal(fs.existsSync(f2), true);
    assert.equal(fs.existsSync(f3), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Pre-warmed cached audio registry, dynamic TTS off-by-default guard, and cached-only audio mode resolver', () => {
  // 1. Dynamic runtime TTS generation MUST default to disabled (cache-only)
  assert.equal(isDynamicTtsAllowed({}), false);
  assert.equal(isDynamicTtsAllowed({ ALLOW_DYNAMIC_TTS: 'false' }), false);
  assert.equal(isDynamicTtsAllowed({ ALLOW_DYNAMIC_TTS: 'true' }), true);

  // 2. Pre-warmed manifest maps exact cached Mandarin voices across all 66 books (never accented Charon)
  assert.deepEqual(getMirroredBsbNarrators(), ['souer']);
  assert.equal(getCachedZhBookIds().length, 66);
  for (const id of ['GEN', 'RUT', 'EST', 'SNG', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', 'PSA', 'PRO', 'REV']) {
    assert.ok(getCachedZhBookIds().includes(id), `Expected ${id} in cachedZhBookIds`);
  }
  assert.deepEqual(
    getCachedZhVoicesForChapter('JHN', 1).map((v) => v.id),
    ['voice_a9q5t4vjrjca', 'voice_lce9ffuevaxv'],
  );
  assert.deepEqual(
    getCachedZhVoicesForChapter('ROM', 8).map((v) => v.id),
    ['voice_a9q5t4vjrjca', 'voice_lce9ffuevaxv'],
  );
  assert.deepEqual(
    getCachedZhVoicesForChapter('PSA', 23).map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  assert.deepEqual(
    getCachedZhVoicesForChapter('GEN', 1).map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  assert.deepEqual(
    getCachedZhVoicesForChapter('RUT', 1).map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  assert.deepEqual(
    getCachedZhVoicesForChapter('SNG', 2).map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );
  assert.deepEqual(
    getCachedZhVoicesForChapter('REV', 22).map((v) => v.id),
    ['voice_a9q5t4vjrjca'],
  );

  // 3. Cached-only audio mode availability & layout alignment
  const ruthData = {
    studioAudio: { zh: { lang: 'zh' }, en: { lang: 'en' } },
    cachedZhVoices: [{ id: 'voice_a9q5t4vjrjca', label: 'Baritone', shortLabel: '温厚男中音', gender: 'male', model: 'gemini-3.8-flash-lite-tts' }],
    mirroredBsbNarrators: ['souer'],
    bsbAudioLinks: { souer: 'https://example.com/rut1.mp3' },
  };
  assert.deepEqual(getAvailableAudioModes(ruthData), ['studio-zh', 'studio-en', 'zh', 'bsb-human']);
  assert.equal(resolveBestAudioMode(ruthData, 'parallel', null), 'studio-zh');
  assert.equal(resolveBestAudioMode(ruthData, 'en-only', null), 'studio-en');

  const jhnData = {
    studioAudio: null,
    cachedZhVoices: [{ id: 'voice_a9q5t4vjrjca', label: 'Baritone', shortLabel: '温厚男中音', gender: 'male', model: 'gemini-3.8-flash-lite-tts' }],
    mirroredBsbNarrators: ['souer'],
    bsbAudioLinks: { souer: 'https://example.com/jhn1.mp3' },
  };
  assert.deepEqual(getAvailableAudioModes(jhnData), ['zh', 'bsb-human']);
  assert.equal(resolveBestAudioMode(jhnData, 'zh-only', null), 'zh');
  assert.equal(resolveBestAudioMode(jhnData, 'en-only', null), 'bsb-human');
  assert.equal(resolveBestAudioMode(jhnData, 'parallel', 'bsb-human'), 'bsb-human');

  const noZhData = {
    studioAudio: null,
    cachedZhVoices: [],
    mirroredBsbNarrators: ['souer'],
    bsbAudioLinks: { souer: 'https://example.com/gen1.mp3' },
  };
  assert.deepEqual(getAvailableAudioModes(noZhData), ['bsb-human']);
  assert.equal(resolveBestAudioMode(noZhData, 'zh-only', 'zh'), 'bsb-human');

  // 4. Proportional seek fraction inside 2-verse cached chunk or whole-chapter BSB
  const pairWeights = [
    { v: 1, weight: 30 },
    { v: 2, weight: 70 },
  ];
  assert.equal(computeVerseSeekFraction(pairWeights, 1), 0);
  assert.equal(Number(computeVerseSeekFraction(pairWeights, 2).toFixed(2)), 0.3);

  // 5. Unified PlayableAudioTrack list excludes uncached BSB narrators (david/hays) and resolves cleanly by language
  const ruthTracks = getPlayableAudioTracks({
    studioAudio: {
      zh: { lang: 'zh', durationSec: 295, hasSinging: true, url: '/api/studio-audio/RUT/1/zh', canticles: [], sourceLabel: '', verses: [], bookId: 'RUT', chapter: 1 },
      en: { lang: 'en', durationSec: 300, hasSinging: true, url: '/api/studio-audio/RUT/1/en', canticles: [], sourceLabel: '', verses: [], bookId: 'RUT', chapter: 1 },
    },
    cachedZhVoices: [{ id: 'voice_a9q5t4vjrjca', label: 'Baritone', shortLabel: '温厚男中音', gender: 'male', model: 'gemini-3.8-flash-lite-tts' }],
    mirroredBsbNarrators: ['souer'],
    bsbAudioLinks: { souer: 'https://example.com/rut1.mp3', david: 'https://ignored', hays: 'https://ignored' },
  });
  assert.deepEqual(
    ruthTracks.map((t) => t.id),
    ['studio-zh', 'zh:voice_a9q5t4vjrjca', 'studio-en', 'bsb:souer'],
    'Must strictly omit uncached david/hays narrators while keeping Studio + full-Bible 2-voice Mandarin',
  );
  assert.equal(ruthTracks[1].badge, '男女双声');
  assert.ok(ruthTracks[1].description.includes('全本 66 卷'));
  assert.equal(resolveBestAudioTrack(ruthTracks, 'parallel', null)?.id, 'studio-zh');
  assert.equal(resolveBestAudioTrack(ruthTracks, 'en-only', null)?.id, 'studio-en');

  const jhnTracks = getPlayableAudioTracks({
    studioAudio: null,
    cachedZhVoices: [
      { id: 'voice_a9q5t4vjrjca', label: 'Baritone', shortLabel: '温厚男中音', gender: 'male', model: 'gemini-3.8-flash-lite-tts' },
      { id: 'voice_lce9ffuevaxv', label: 'Narrator', shortLabel: '诗意女声', gender: 'female', model: 'gemini-3.8-flash-lite-tts' },
    ],
    mirroredBsbNarrators: ['souer'],
    bsbAudioLinks: { souer: 'https://example.com/jhn1.mp3' },
  });
  assert.deepEqual(jhnTracks.map((t) => t.id), ['zh:voice_a9q5t4vjrjca', 'zh:voice_lce9ffuevaxv', 'bsb:souer']);
  assert.equal(resolveBestAudioTrack(jhnTracks, 'zh-only', null, 'voice_a9q5t4vjrjca')?.id, 'zh:voice_a9q5t4vjrjca');
  assert.equal(resolveBestAudioTrack(jhnTracks, 'zh-only', null, 'voice_lce9ffuevaxv')?.id, 'zh:voice_lce9ffuevaxv');
  assert.equal(resolveBestAudioTrack(jhnTracks, 'en-only', null, 'voice_a9q5t4vjrjca')?.id, 'bsb:souer');

  // 6. ScriptureAudioEngine.stop() must clear queue & error state so subsequent sleep-timer ticks stay cleanly idle
  const log = [];
  const eng = new ScriptureAudioEngine((st) => log.push(st));
  eng.stop();
  eng.setSleepTimer('15m');
  const afterTick = log[log.length - 1];
  assert.equal(afterTick.state, 'idle');
  assert.equal(afterTick.activeSegment, null);
  assert.equal(afterTick.totalSegments, 0);
  assert.equal(afterTick.activeVerse, null);
  assert.equal(afterTick.errorMessage, null);
  eng.setSleepTimer('off');
  eng.stop();
});

test('Whole-Bible 2-Voice Mandarin pipeline: quote extraction, Song of Songs headings, chunk turns, cache-key parity, and 召见/宣召 lexicon', () => {
  // 1. Lexicon rules spotted during Esther 4 audit (TTS-only; never alter displayed text)
  const zhaoResult = applyPronunciationLexicon('王已经三十天没有召见我，未蒙宣召不可进去。', 'zh');
  assert.equal(zhaoResult.spokenText, '王已经三十天没有照见我，未蒙宣照不可进去。');
  const ruleIds = zhaoResult.appliedRules.map((r) => r.id);
  assert.ok(ruleIds.includes('summon-zhaojian-zh'));
  assert.ok(ruleIds.includes('summon-xuanzhao-zh'));

  // 2. Deterministic outer-quote extraction preserves nested single quotes inside enclosing female speech
  const sampleVerses = [
    { verse_start: 14, text: '耶稣说：“喝我所赐的水，永远不会再渴。”' },
    { verse_start: 15, text: '妇人说：“先生，请把这水赐给我，叫我不再渴，有人说‘真好’。”' },
  ];
  const { quotes } = extractChapterQuotes(sampleVerses);
  assert.equal(quotes.length, 2);
  assert.equal(quotes[0].startVerse, 14);
  assert.equal(quotes[1].startVerse, 15);
  assert.ok(quotes[1].text.includes('‘真好’'), 'Nested single quotes must stay inside outer female quote');

  // 3. buildTwoVoiceChapterChunks isolates female turns, keeps Voice #1 cache key identical to server/tts.mjs
  const chunks = buildTwoVoiceChapterChunks('JHN', 4, sampleVerses, {
    mode: 'quotes',
    femaleQuoteIds: [1],
  });
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].hasFemale, true);
  assert.equal(chunks[0].turns.length, 2);
  assert.equal(chunks[0].turns[0].gender, 'male');
  assert.equal(chunks[0].turns[1].gender, 'female');
  assert.ok(chunks[0].turns[0].text.includes('耶稣说'));
  assert.ok(chunks[0].turns[0].text.includes('妇人说：'));
  assert.equal(chunks[0].turns[1].text, '先生，请把这水赐给我，叫我不再渴，有人说‘真好’。');

  const expectedKey = computeAudioCacheKey({
    model: 'gemini-3.8-flash-lite-tts',
    voice: MALE_VOICE,
    style: MALE_STYLE,
    spokenText: applyPronunciationLexicon(sampleVerses.map((v) => v.text).join('\n'), 'zh').spokenText,
  });
  assert.equal(chunks[0].cacheKey, expectedKey, '2-voice chunk must reuse exact Voice #1 cache key');
  assert.equal(MALE_VOICE, 'voice_a9q5t4vjrjca');
  assert.equal(FEMALE_VOICE, 'voice_lce9ffuevaxv');

  // 4. Deterministic Song of Songs speaker-heading tagger
  const sngVerses = [
    { verse_start: 1, heading: '女子：', text: '我是沙仑的玫瑰，谷中的百合。' },
    { verse_start: 2, heading: '男子：', text: '我的佳偶在众女子中，宛如荆棘中的百合。' },
    { verse_start: 3, heading: '耶路撒冷的少女：', text: '请听她的声音。' },
    { verse_start: 4, heading: '女子的兄长：', text: '我们有个小妹妹。' },
  ];
  const sngTag = tagSongOfSongsChapter(sngVerses);
  assert.equal(sngTag.mode, 'verses');
  assert.deepEqual(sngTag.femaleVerses, [1, 3]);
  const sngChunks = buildTwoVoiceChapterChunks('SNG', 2, sngVerses, sngTag);
  assert.equal(sngChunks.length, 2);
  assert.deepEqual(
    sngChunks[0].turns.map((t) => t.gender),
    ['female', 'male'],
  );
  assert.deepEqual(
    sngChunks[1].turns.map((t) => t.gender),
    ['female', 'male'],
  );

  // 5. Committed whole-Bible female_dialogue_tags.json covers all 1,189 chapters
  assert.equal(fs.existsSync(TAGS_PATH), true, 'data/female_dialogue_tags.json must exist');
  const tagsDoc = JSON.parse(fs.readFileSync(TAGS_PATH, 'utf8'));
  const chapterKeys = Object.keys(tagsDoc.chapters || {});
  assert.equal(chapterKeys.length, 1189, `Expected all 1,189 chapters tagged, got ${chapterKeys.length}`);
  assert.equal(tagsDoc.chapters['SNG:2']?.mode, 'verses');
  assert.ok((tagsDoc.chapters['SNG:2']?.femaleVerses?.length || 0) > 0, 'SNG 2 should have female verses');
  assert.ok((tagsDoc.chapters['GEN:3']?.femaleQuoteIds?.length || 0) > 0, 'GEN 3 (Eve) should have female quotes');
  assert.ok((tagsDoc.chapters['EST:4']?.femaleQuoteIds?.length || 0) > 0, 'EST 4 (Esther) should have female quotes');
  assert.ok((tagsDoc.chapters['JHN:4']?.femaleQuoteIds?.length || 0) > 0, 'JHN 4 (Samaritan woman) should have female quotes');
});









test('findStudioSeekSec picks the first timing at/after the verse (with 0.15 s lead) and handles empty tracks', () => {
  const studio = { verses: [{ v: 1, t: 0 }, { v: 2, t: 10 }, { v: 4, t: 30 }] };
  assert.equal(findStudioSeekSec(studio, 1), 0);
  assert.equal(findStudioSeekSec(studio, 2), 9.85);
  assert.equal(findStudioSeekSec(studio, 3), 29.85);
  assert.equal(findStudioSeekSec(studio, 99), 29.85);
  assert.equal(findStudioSeekSec({ verses: [] }, 1), null);
  assert.equal(findStudioSeekSec(null, 1), null);
});

test('Plain-language labels: every layout named, no translation codes, day label', () => {
  assert.deepEqual([...LAYOUT_ORDER].sort(), ['en-only', 'parallel', 'three-col', 'zh-only']);
  for (const layout of LAYOUT_ORDER) {
    assert.ok(LAYOUT_LABELS[layout]);
    assert.ok(!/cmncb|CUV/.test(LAYOUT_LABELS[layout]));
    assert.ok(!/cmncb|BSB|CUV/.test(layoutTranslationSummary(layout, 'cmncbs')));
  }
  assert.equal(LAYOUT_LABELS.parallel, '双语');
  assert.equal(layoutTranslationSummary('parallel', 'cmncbt'), `${TRANSLATION_NAMES.cmncbt} + ${TRANSLATION_NAMES.bsb}`);
  assert.equal(dayLabel(3), '第 3 天');
});

test('Recent chapters (max 6, deduped MRU) and visited chapters (capped at 2000) persist cleanly', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
  };

  for (let ch = 1; ch <= 8; ch++) {
    recordRecentChapter({ bookId: 'PSA', chapter: ch, bookNameZh: '诗篇', bookNameEn: 'Psalms' }, storage);
  }
  let recent = loadRecentChapters(storage);
  assert.equal(recent.length, 6, 'Recent chapters must cap at 6 entries');
  assert.deepEqual(
    recent.map((r) => r.chapter),
    [8, 7, 6, 5, 4, 3],
  );

  // Re-visiting an older chapter moves it to the top without creating a duplicate
  recordRecentChapter({ bookId: 'PSA', chapter: 5, bookNameZh: '诗篇', bookNameEn: 'Psalms' }, storage);
  recent = loadRecentChapters(storage);
  assert.equal(recent.length, 6);
  assert.equal(recent[0].chapter, 5);

  // Visited chapters dedupe and enforce the 2000-entry cap
  const prefill = Array.from({ length: 2005 }, (_, i) => `PSA:${i + 1}`);
  storage.setItem('mbs-visited-v1', JSON.stringify(prefill));
  assert.equal(loadVisitedChapters(storage).length, 2000);
  const afterMark = markChapterVisited('RUT', 1, storage);
  assert.equal(afterMark.length, 2000);
  assert.equal(afterMark[afterMark.length - 1], makeChapterKey('RUT', 1));
  const afterRepeat = markChapterVisited('RUT', 1, storage);
  assert.equal(afterRepeat.filter((k) => k === 'RUT:1').length, 1);
});

test('Disk cache byte-budget LRU pruner evicts oldest files first while protecting touched and kept files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbs-lru-test-'));
  try {
    const sub = path.join(tmpDir, 'studio-dramas');
    fs.mkdirSync(sub, { recursive: true });
    const fOld = path.join(tmpDir, 'old.mp3');
    const fMid = path.join(sub, 'mid.mp3');
    const fNew = path.join(tmpDir, 'new.mp3');
    fs.writeFileSync(fOld, Buffer.alloc(1000, 1));
    fs.writeFileSync(fMid, Buffer.alloc(1000, 2));
    fs.writeFileSync(fNew, Buffer.alloc(1000, 3));

    const t0 = new Date(Date.now() - 30_000);
    const t1 = new Date(Date.now() - 20_000);
    const t2 = new Date(Date.now() - 10_000);
    fs.utimesSync(fOld, t0, t0);
    fs.utimesSync(fMid, t1, t1);
    fs.utimesSync(fNew, t2, t2);

    // Touching fOld makes it the most recent so fMid gets evicted first under a 2100-byte budget
    touchCacheFile(fOld);
    const res = pruneDiskCacheByBytes(tmpDir, 2100, { keepPath: fNew });
    assert.equal(res.removed, 1);
    assert.equal(fs.existsSync(fMid), false, 'Least-recently-used file should be evicted');
    assert.equal(fs.existsSync(fOld), true, 'Recently touched file should stay');
    assert.equal(fs.existsSync(fNew), true, 'Protected keepPath file should stay');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Rate limiter sliding window & bounded LRU cache enforce quotas cleanly', () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, maxKeys: 10 });
  assert.equal(limiter.check('1.2.3.4', 100).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 200).allowed, true);
  const blocked = limiter.check('1.2.3.4', 300);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(limiter.check('1.2.3.4', 1200).allowed, true, 'Window resets after windowMs');

  const cache = createLruCache(2);
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1); // a becomes most recent
  cache.set('c', 3); // evicts b
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('Server HTML meta parser, XSS escaping, clean URL routing, i18n, and JSON notebook backup merge cleanly', () => {
  const slugMap = buildBookSlugIndex([
    { id: 'RUT', name_en: 'Ruth' },
    { id: 'JHN', name_en: 'John' },
    { id: 'PSA', name_en: 'Psalms' },
  ]);
  assert.deepEqual(parseShareRoute('/ruth/1/16-17', new URLSearchParams(), slugMap), {
    bookId: 'RUT',
    chapter: 1,
    verseStart: 16,
    verseEnd: 17,
    planId: null,
    topicSlug: null,
    institutesRef: null,
  });
  assert.deepEqual(parseShareRoute('/', new URLSearchParams('?book=JHN&ch=3&v=16'), slugMap), {
    bookId: 'JHN',
    chapter: 3,
    verseStart: 16,
    verseEnd: 16,
    planId: null,
    topicSlug: null,
    institutesRef: null,
  });
  assert.equal(parseShareRoute('/', new URLSearchParams('?plan=ruth-musical'), slugMap).planId, 'ruth-musical');
  assert.equal(parseShareRoute('/topic/anxiety-and-peace', new URLSearchParams(), slugMap).topicSlug, 'anxiety-and-peace');
  assert.equal(parseAppUrl('/topic/justification-by-faith', '').topicSlug, 'justification-by-faith');
  assert.deepEqual(parseShareRoute('/institutes/3/11', new URLSearchParams(), slugMap).institutesRef, {
    book: 3,
    chapter: 11,
    section: null,
  });
  assert.deepEqual(parseAppUrl('/', '?institutes=3.11.2').institutesRef, {
    book: 3,
    chapter: 11,
    section: 2,
  });

  const injected = injectHtmlMeta(
    '<html><head><title>Old</title><meta property="og:title" content="x" /></head></html>',
    {
      title: '约翰福音 3:16 <script>"bad"</script>',
      description: 'desc',
      ogTitle: '约翰福音 3:16 "quote"',
      ogDescription: '上帝爱世人',
      ogUrl: 'https://joyful-reader.cloud.run/JHN/3?v=16',
      ogImage: 'https://joyful-reader.cloud.run/og-card.png',
      canonicalUrl: 'https://joyful-reader.cloud.run/JHN/3',
    },
  );
  assert.ok(!injected.includes('<script>'), 'HTML title must escape script tags');
  assert.ok(injected.includes('&quot;quote&quot;'), 'OG attribute must escape quotes');
  assert.ok(injected.includes('rel="canonical" href="https://joyful-reader.cloud.run/JHN/3"'));

  // Client routing + i18n
  const parsed = parseAppUrl('/john/3/16', '?play=1&lang=en');
  assert.equal(parsed.bookId, 'JHN');
  assert.equal(parsed.chapter, 3);
  assert.equal(parsed.verse, 16);
  assert.equal(parsed.playRequested, true);
  assert.equal(parsed.langParam, 'en');
  assert.equal(buildChapterPath({ bookId: 'RUT', chapter: 1, verse: 16, verseEnd: 17 }), '/RUT/1?v=16&ve=17');

  assert.equal(detectInitialZhScript('zh-TW'), 'cmncbt');
  assert.equal(detectInitialZhScript('zh-HK'), 'cmncbt');
  assert.equal(detectInitialZhScript('en-US'), 'cmncbs');
  assert.equal(resolveUiLocale({ uiLang: 'auto', layout: 'en-only', zhScript: 'cmncbs' }), 'en');
  assert.equal(resolveUiLocale({ uiLang: 'auto', layout: 'parallel', zhScript: 'cmncbt' }), 'zh-Hant');
  assert.equal(getUiCopy('en').brandName, 'Joyful Reader');
  assert.equal(getUiCopy('zh-Hant').brandName, '悅讀聖經');

  // JSON Backup & Merge-Restore
  const backupStr = exportBackupJson({
    studyEntries: {
      'JHN:3:16': {
        key: 'JHN:3:16',
        bookId: 'JHN',
        bookNameZh: '约翰福音',
        bookNameEn: 'John',
        chapter: 3,
        verseStart: 16,
        verseLabel: '16',
        zhText: '上帝爱世人',
        bsbText: 'For God so loved the world',
        highlight: 'gold',
        bookmarked: true,
        note: '恩典核心',
        updatedAt: '2027-01-01T12:00:00.000Z',
      },
    },
    planProgress: { 'ruth-musical': ['ruth-1', 'ruth-2'] },
  });
  const merged = parseAndMergeBackupJson(backupStr, {}, { 'ruth-musical': ['ruth-1', 'ruth-3'] });
  assert.equal(merged.mergedNoteCount, 1);
  assert.equal(merged.studyEntries['JHN:3:16'].note, '恩典核心');
  assert.deepEqual(merged.planProgress['ruth-musical'].sort(), ['ruth-1', 'ruth-2', 'ruth-3']);
  assert.throws(() => parseAndMergeBackupJson('not json', {}, {}));
});

test('Whole-Bible Progress Map computation, plan daily time estimates, and visitedChapters backup merge', () => {
  for (const plan of READING_PLANS) {
    assert.ok(
      Number.isFinite(plan.estMinutesPerDay) && plan.estMinutesPerDay >= 2 && plan.estMinutesPerDay <= 30,
      `Expected realistic estMinutesPerDay for plan ${plan.id}, got ${plan.estMinutesPerDay}`,
    );
  }

  const sampleBooks = [
    { id: 'RUT', name_zh_hans: '路得记', name_zh_hant: '路得記', name_en: 'Ruth', testament: 'OT', chapter_count: 4 },
    { id: 'PSA', name_zh_hans: '诗篇', name_zh_hant: '詩篇', name_en: 'Psalms', testament: 'OT', chapter_count: 150 },
    { id: 'PHM', name_zh_hans: '腓利门书', name_zh_hant: '腓利門書', name_en: 'Philemon', testament: 'NT', chapter_count: 1 },
    { id: 'JHN', name_zh_hans: '约翰福音', name_zh_hant: '約翰福音', name_en: 'John', testament: 'NT', chapter_count: 21 },
  ];

  const empty = computeBibleProgress(sampleBooks, []);
  assert.equal(empty.totalRead, 0);
  assert.equal(empty.totalChapters, 176);
  assert.equal(empty.percentLabel, '0%');
  assert.equal(empty.completedBooks, 0);
  assert.equal(empty.byBook[0].nextUnreadChapter, 1);

  const partial = computeBibleProgress(sampleBooks, ['RUT:1', 'RUT:3', 'PHM:1', 'JHN:1', 'JHN:2']);
  assert.equal(partial.totalRead, 5);
  assert.equal(partial.otRead, 2);
  assert.equal(partial.otTotal, 154);
  assert.equal(partial.ntRead, 3);
  assert.equal(partial.ntTotal, 22);
  assert.equal(partial.completedBooks, 1);
  assert.equal(partial.percentLabel, '2.8%');
  assert.equal(partial.byBook[0].readCount, 2);
  assert.equal(partial.byBook[0].nextUnreadChapter, 2, 'Ruth read ch 1 & 3 -> next unread should be ch 2');
  assert.equal(partial.byBook[2].isComplete, true);
  assert.equal(partial.byBook[2].nextUnreadChapter, 1, 'Completed book cycles cleanly back to ch 1');
  assert.equal(partial.byBook[3].nextUnreadChapter, 3);

  // Backup export/restore unions visitedChapters cleanly
  const backupWithVisited = exportBackupJson({
    studyEntries: {},
    planProgress: {},
    visitedChapters: ['RUT:1', 'RUT:2'],
  });
  const merged = parseAndMergeBackupJson(backupWithVisited, {}, {}, ['RUT:1', 'JHN:1']);
  assert.deepEqual(merged.visitedChapters.sort(), ['JHN:1', 'RUT:1', 'RUT:2']);
  assert.equal(merged.mergedVisitedCount, 2);
});

test('Mid-verse Book-Flip smart page turn: intra-verse progress resolver & split-spread geometry math', () => {
  // 1. Studio Drama SRT timings produce smooth 0..1 progress within each verse
  const studioSeg = {
    id: 'studio-ruth-1',
    label: 'Ruth 1',
    verseStart: 1,
    verseTimings: [
      { v: 16, t: 100 },
      { v: 17, t: 120 },
    ],
    text: '',
    lang: 'zh',
  };
  const atStart = resolveSegmentVerseProgress(studioSeg, 100, 150);
  assert.equal(atStart.verse, 16);
  assert.equal(atStart.progress, 0);

  const atMid = resolveSegmentVerseProgress(studioSeg, 110, 150);
  assert.equal(atMid.verse, 16);
  assert.equal(Number(atMid.progress.toFixed(2)), 0.5);

  const atNext = resolveSegmentVerseProgress(studioSeg, 120, 150);
  assert.equal(atNext.verse, 17);
  assert.equal(atNext.progress, 0);

  // 2. Multi-verse spoken-weight chunk resolves progress independently for v7 and v8
  const chunkSeg = {
    id: 'zh-7',
    label: 'John 1:7-8',
    verseStart: 7,
    leadInSec: 0,
    verseWeights: [
      { v: 7, weight: 60 },
      { v: 8, weight: 40 },
    ],
    text: '',
    lang: 'zh',
  };
  const v7Mid = resolveSegmentVerseProgress(chunkSeg, 3.0, 10.0); // v7 spans 0..6s -> 3s is 50%
  assert.equal(v7Mid.verse, 7);
  assert.equal(Number(v7Mid.progress.toFixed(2)), 0.5);

  const v8Mid = resolveSegmentVerseProgress(chunkSeg, 8.0, 10.0); // v8 spans 6..10s -> 8s is 50%
  assert.equal(v8Mid.verse, 8);
  assert.equal(Number(v8Mid.progress.toFixed(2)), 0.5);

  // 3. Split-verse spread resolver flips right as narrator crosses page boundary (with gentle 0.06 lead)
  const split2Pages = [
    { spread: 1, weight: 250 }, // 25% of verse at bottom of Page 2
    { spread: 2, weight: 750 }, // 75% of verse at top of Page 3
  ];
  assert.equal(resolveSpreadForVerseProgress(split2Pages, 0.0), 1, 'Starts on Page 2 for opening lines');
  assert.equal(resolveSpreadForVerseProgress(split2Pages, 0.15), 1, 'Still on Page 2 while reading opening lines');
  assert.equal(resolveSpreadForVerseProgress(split2Pages, 0.22), 2, 'Turns mid-verse to Page 3 as Page 2 lines finish');
  assert.equal(resolveSpreadForVerseProgress(split2Pages, 0.8), 2, 'Remains on Page 3 through end of verse');

  // Tiny orphan stub (< 6% lead) at bottom of Page 2 skips straight to main body on Page 3
  const orphanStub = [
    { spread: 1, weight: 40 },
    { spread: 2, weight: 960 },
  ];
  assert.equal(resolveSpreadForVerseProgress(orphanStub, 0.0), 2);

  // Extra-long verse spanning 3 mobile pages transitions 0 -> 1 -> 2 cleanly
  const split3Pages = [
    { spread: 0, weight: 300 },
    { spread: 1, weight: 400 },
    { spread: 2, weight: 300 },
  ];
  assert.equal(resolveSpreadForVerseProgress(split3Pages, 0.1), 0);
  assert.equal(resolveSpreadForVerseProgress(split3Pages, 0.45), 1);
  assert.equal(resolveSpreadForVerseProgress(split3Pages, 0.8), 2);

  // Unbroken verse always stays on its single spread
  assert.equal(resolveSpreadForVerseProgress([{ spread: 4, weight: 500 }], 0.95), 4);
  assert.equal(resolveSpreadForVerseProgress([], 0.5), null);
});

test('Standalone PWA refresh activates waiting SW, clears only app caches when online, and preserves caches offline', async () => {
  // 1. Online refresh: sends SKIP_WAITING, calls reg.update(), deletes ONLY mbs-shell-*/mbs-api-*, then reloads
  const postedMessages = [];
  const deletedCaches = [];
  let updateCalls = 0;
  let reloadCalls = 0;

  await refreshPwaApp({
    isOnline: true,
    getRegistration: async () => ({
      waiting: { postMessage: (msg) => postedMessages.push(msg) },
      update: async () => {
        updateCalls += 1;
      },
    }),
    cacheStorage: {
      keys: async () => ['mbs-shell-v8', 'mbs-api-v9', 'unrelated-third-party-cache'],
      delete: async (k) => {
        deletedCaches.push(k);
        return true;
      },
    },
    reload: () => {
      reloadCalls += 1;
    },
  });

  assert.equal(updateCalls, 1, 'Online refresh must check for a newer SW');
  assert.ok(
    postedMessages.some((m) => m && m.type === 'SKIP_WAITING'),
    'Online refresh must activate waiting SW via SKIP_WAITING',
  );
  assert.deepEqual(
    deletedCaches.sort(),
    ['mbs-api-v9', 'mbs-shell-v8'],
    'Online refresh must clear only mbs-shell-* and mbs-api-* caches',
  );
  assert.equal(reloadCalls, 1, 'Online refresh must finish with a single reload');

  // 2. Offline refresh: preserves ALL offline caches and skips SW update so offline reading never breaks
  const offlineDeleted = [];
  let offlineUpdateCalls = 0;
  let offlineReloadCalls = 0;

  await refreshPwaApp({
    isOnline: false,
    getRegistration: async () => ({
      waiting: null,
      update: async () => {
        offlineUpdateCalls += 1;
      },
    }),
    cacheStorage: {
      keys: async () => ['mbs-shell-v9', 'mbs-api-v9'],
      delete: async (k) => {
        offlineDeleted.push(k);
        return true;
      },
    },
    reload: () => {
      offlineReloadCalls += 1;
    },
  });

  assert.equal(offlineUpdateCalls, 0, 'Offline refresh must skip network SW update');
  assert.deepEqual(offlineDeleted, [], 'Offline refresh must preserve offline caches');
  assert.equal(offlineReloadCalls, 1, 'Offline refresh still reloads current page cleanly');

  // 3. Service Worker handles SKIP_WAITING message
  const swSource = fs.readFileSync(path.resolve(process.cwd(), 'public', 'sw.js'), 'utf8');
  assert.ok(
    swSource.includes("type === 'SKIP_WAITING'") && swSource.includes('self.skipWaiting()'),
    'public/sw.js must listen for SKIP_WAITING and call self.skipWaiting()',
  );
});

test('Reading font preferences (SiYuanHeiTi, Kaiti, Literata, Roboto, Inter) sanitize cleanly and load on demand', () => {
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  const defaults = loadReaderPrefs(mockStorage);
  assert.equal(defaults.zhFont, 'serif');
  assert.equal(defaults.enFont, 'serif');

  saveReaderPrefs({ ...defaults, zhFont: 'sans', enFont: 'roboto' }, mockStorage);
  const reloaded = loadReaderPrefs(mockStorage);
  assert.equal(reloaded.zhFont, 'sans');
  assert.equal(reloaded.enFont, 'roboto');

  // Unknown/untrusted font IDs sanitize safely back to defaults
  mockStorage.setItem(
    'mbs-reader-prefs-v2',
    JSON.stringify({ zhFont: 'comic-sans', enFont: 'papyrus' }),
  );
  const sanitized = loadReaderPrefs(mockStorage);
  assert.equal(sanitized.zhFont, 'serif');
  assert.equal(sanitized.enFont, 'serif');

  // Lazy font stylesheet resolver stays empty for defaults/native fonts and loads Noto Sans SC/TC, Roboto, Literata on demand
  assert.deepEqual(getOptionalFontStylesheets('serif', 'serif'), []);
  assert.deepEqual(getOptionalFontStylesheets('kai', 'inter'), []);
  const sansRoboto = getOptionalFontStylesheets('sans', 'roboto');
  assert.equal(sansRoboto.length, 2);
  assert.ok(sansRoboto[0].href.includes('Noto+Sans+SC') && sansRoboto[0].href.includes('Noto+Sans+TC'));
  assert.ok(sansRoboto[1].href.includes('family=Roboto'));
  const literataOnly = getOptionalFontStylesheets('serif', 'literata');
  assert.equal(literataOnly.length, 1);
  assert.ok(literataOnly[0].href.includes('family=Literata'));
});

test('John Calvin commentary formatter: lemma extraction, abbreviation-safe paragraph splits, and verse-range resolution', () => {
  const romSample =
    '1. There is then, etc. After having described the contest (cf. Rom. 7:15 and Ps. 32:1), he returns to the consolation which was very needful for them.';
  const fmt = formatCalvinText(romSample);
  assert.equal(fmt.lemma, '1. There is then, etc.');
  assert.equal(fmt.paragraphs.length, 1);
  assert.ok(fmt.paragraphs[0].startsWith('After having described'));

  const psFmt = formatCalvinText('PSALM 23.\nThis psalm is a thanksgiving.\n1. The Lord is my shepherd.');
  assert.equal(psFmt.lemma, 'PSALM 23');
  assert.equal(psFmt.paragraphs.length, 2);

  // Long single-block prose (> 760 chars) splits cleanly without breaking abbreviations like Rom. / Ps. / etc.
  const longBlock = Array.from(
    { length: 12 },
    (_, i) => `Sentence ${i + 1} cites Rom. 8:${i + 1} and Ps. 23:1 to explain the grace of God clearly and faithfully.`,
  ).join(' ');
  const parts = splitLongParagraph(longBlock);
  assert.ok(parts.length >= 2, `Expected long prose to split into >=2 paragraphs, got ${parts.length}`);
  assert.ok(!parts.some((p) => /\bRom\.$|\bPs\.$/.test(p)), 'Must never split right after biblical abbreviations');

  // Whole-chapter Psalm 23 entry spans 1..6 and resolves verse 4
  const psaEntries = buildCalvinChapterEntries(
    [{ type: 'verse', number: 1, content: ['PSALM 23.\nDavid praises the Lord as his shepherd across all six verses.'] }],
    6,
  );
  assert.equal(psaEntries.length, 1);
  assert.equal(psaEntries[0].verseStart, 1);
  assert.equal(psaEntries[0].verseEnd, 6);
  const psaMatch = resolveCalvinEntryForVerse(psaEntries, 4);
  assert.equal(psaMatch?.entry.verseStart, 1);
  assert.equal(psaMatch?.isRangeMatch, true);

  // Combined pericope entries (e.g. Matthew 26:1 covering vv.1-2, then v.3) resolve verse 2 to v.1-2
  const matEntries = buildCalvinChapterEntries(
    [
      { type: 'verse', number: 1, content: ['1. Christ confirms his prediction of the cross.'] },
      { type: 'verse', number: 3, content: ['3. Then assembled together the chief priests.'] },
    ],
    4,
  );
  assert.equal(matEntries[0].verseEnd, 2);
  assert.equal(resolveCalvinEntryForVerse(matEntries, 2)?.entry.verseStart, 1);
  assert.equal(resolveCalvinEntryForVerse(matEntries, 3)?.entry.verseStart, 3);
});


