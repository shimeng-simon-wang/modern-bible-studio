/**
 * Verbatim Multi-Voice Dramatic Narration script builder for narrative Bible chapters.
 *
 * Strictly preserves 100% verbatim Scripture text (zero added/removed words) by splitting
 * quoted dialogue from narration directly on exact quotation boundaries (“...”, 「...」, "...")
 * and inferring speaker roles from surrounding Scripture cues.
 *
 * Maps cast roles to curated Gemini 3.8 Voice Design personas + prebuilt voices so
 * Ruth, Luke, John, and any narrative chapter with quoted dialogue can be synthesized
 * via Gemini 3.8 TTS structured multi-speaker API (`speech_config.speakers` + `speech_metadata.speaker`).
 */

export const DRAMATIC_CAST_PROFILES = {
  zh: {
    Narrator: {
      speaker: 'Narrator',
      labelZh: '旁白叙述',
      labelEn: 'Narrator',
      voice: 'voice_lce9ffuevaxv',
      fallbackVoice: 'Sulafat',
      style: 'warm, evocative, unhurried biblical storytelling narration with dignified clarity',
    },
    Jesus: {
      speaker: 'Jesus',
      labelZh: '耶稣',
      labelEn: 'Jesus',
      voice: 'voice_y6j9265km5m3',
      fallbackVoice: 'Charon',
      style: 'compassionate, calm, grounded authority spoken warmly and personally',
    },
    Naomi: {
      speaker: 'Naomi',
      labelZh: '拿俄米 / 慈祥长辈',
      labelEn: 'Naomi / Elder Woman',
      voice: 'voice_c3xnhygcxzz1',
      fallbackVoice: 'Vindemiatrix',
      style: 'tender, weathered, deeply loving older mother speaking with quiet emotion',
    },
    Boaz: {
      speaker: 'Boaz',
      labelZh: '波阿斯 / 沉稳男声',
      labelEn: 'Boaz / Noble Male',
      voice: 'voice_ec7iun0e8cyo',
      fallbackVoice: 'Gacrux',
      style: 'noble, protective, warm baritone kindness with unhurried dignity',
    },
    FemaleSpeaker: {
      speaker: 'FemaleSpeaker',
      labelZh: '路得 / 女子声部',
      labelEn: 'Ruth / Female Voice',
      voice: 'Achernar',
      fallbackVoice: 'Achernar',
      style: 'sincere, earnest, gentle female voice full of devotion and warmth',
    },
    MaleSpeaker: {
      speaker: 'MaleSpeaker',
      labelZh: '众人 / 门徒与对话男声',
      labelEn: 'Disciples / Male Voice',
      voice: 'Charon',
      fallbackVoice: 'Charon',
      style: 'natural, clear conversational male voice responding in the scene',
    },
  },
  en: {
    Narrator: {
      speaker: 'Narrator',
      labelZh: '英文旁白',
      labelEn: 'Narrator',
      voice: 'voice_gmh79klmgxws',
      fallbackVoice: 'Sulafat',
      style: 'warm, evocative cinematic literary narration with unhurried clarity',
    },
    Jesus: {
      speaker: 'Jesus',
      labelZh: '耶稣 (EN)',
      labelEn: 'Jesus',
      voice: 'voice_oewzjgbe086b',
      fallbackVoice: 'Charon',
      style: 'compassionate, gentle, grounded authority with intimate warmth',
    },
    Naomi: {
      speaker: 'Naomi',
      labelZh: '拿俄米 (EN)',
      labelEn: 'Naomi / Elder Woman',
      voice: 'voice_7m6qgt7pmfnn',
      fallbackVoice: 'Vindemiatrix',
      style: 'tender, weathered, deeply loving elder woman speaking with quiet poise',
    },
    Boaz: {
      speaker: 'Boaz',
      labelZh: '波阿斯 (EN)',
      labelEn: 'Boaz / Noble Male',
      voice: 'voice_md591o3bzypr',
      fallbackVoice: 'Gacrux',
      style: 'noble, warm, protective baritone with calm dignity',
    },
    FemaleSpeaker: {
      speaker: 'FemaleSpeaker',
      labelZh: '路得 / 女声 (EN)',
      labelEn: 'Ruth / Female Voice',
      voice: 'Achernar',
      fallbackVoice: 'Achernar',
      style: 'sincere, warm, earnest young woman speaking with heartfelt clarity',
    },
    MaleSpeaker: {
      speaker: 'MaleSpeaker',
      labelZh: '男声对话 (EN)',
      labelEn: 'Disciples / Male Voice',
      voice: 'Charon',
      fallbackVoice: 'Charon',
      style: 'grounded, natural conversational male dialogue',
    },
  },
};

const GOSPEL_OR_NT_JESUS_BOOKS = new Set(['MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'REV']);

const ZH_SPEAKER_PATTERNS = [
  { role: 'Jesus', re: /(耶稣|主)(对[^说问回答喊叫告]{0,14})?(说|回答|问|叫|喊|告诉|吩咐|呼唤|叹息|宣称|应声)/ },
  { role: 'Naomi', re: /(拿俄米|拿俄米对|婆婆|伊利莎白|亚拿|撒拉|利百加)[^。！？\n]{0,18}(说|回答|问|嘱咐|劝|哭|叫|叹)/ },
  { role: 'Boaz', re: /(波阿斯|耶和华|上帝|神|天使|主的天使|撒迦利亚|西面|施洗约翰|施洗的约翰|约翰|摩西|亚伯拉罕|大卫|所罗门|以利亚|先知|法老|彼拉多|大祭司|百夫长|长老)[^。！？\n]{0,18}(说|回答|问|嘱咐|命令|吩咐|宣告|呼唤|起誓|祝福)/ },
  { role: 'FemaleSpeaker', re: /(路得|俄珥巴|俄珥巴和路得|玛利亚|马利亚|马大|马大对|抹大拉|妇人|女子|撒玛利亚妇人|以斯帖|哈拿|夏娃|拉结|利亚|婢女|少女|城里的妇女|邻舍的妇人)[^。！？\n]{0,18}(说|回答|问|哭|唱|赞美|叫|请求)/ },
  { role: 'MaleSpeaker', re: /(彼得|西门|多马|腓力|安得烈|拿但业|尼哥底母|犹大|门徒|众人|法利赛人|文士|祭司|长老们|仆人|工头|收割的人|那近亲|至近的亲属|那人|哥哥|弟弟|弟兄|儿子)[^。！？\n]{0,18}(说|回答|问|喊|叫|议论|回话)/ },
];

const EN_SPEAKER_PATTERNS = [
  { role: 'Jesus', re: /\b(Jesus|the Lord)\b[^.?!\n]{0,36}\b(said|replied|answered|asked|told|called|cried|declared|spoke|exclaimed)\b/i },
  { role: 'Naomi', re: /\b(Naomi|Elizabeth|Anna|Sarah|Rebekah|her mother-in-law)\b[^.?!\n]{0,36}\b(said|replied|answered|asked|told|urged|called)\b/i },
  { role: 'Boaz', re: /\b(Boaz|the LORD|God|the angel|Gabriel|Zechariah|Simeon|John|Moses|Abraham|David|Solomon|Elijah|Pharaoh|Pilate|high priest|centurion)\b[^.?!\n]{0,36}\b(said|replied|answered|asked|told|declared|commanded|called|spoke)\b/i },
  { role: 'FemaleSpeaker', re: /\b(Ruth|Orpah|Mary|Martha|Esther|Hannah|Eve|Rachel|Leah|the woman|women|servant girl|she)\b[^.?!\n]{0,32}\b(said|replied|answered|asked|told|cried|sang|exclaimed)\b/i },
  { role: 'MaleSpeaker', re: /\b(Peter|Simon|Thomas|Philip|Andrew|Nathanael|Nicodemus|Judas|disciples|crowd|Pharisees|scribes|priests|elders|servants|foreman|harvesters|kinsman|redeemer|the man|he|they)\b[^.?!\n]{0,32}\b(said|replied|answered|asked|told|shouted|called)\b/i },
];

/**
 * Infers the most likely speaker role from the narration immediately introducing a quote.
 */
export function inferSpeakerRole(leadInText, { bookId = '', lang = 'zh', lastQuotedRole = null } = {}) {
  const isEn = lang === 'en';
  const text = String(leadInText || '').trim();
  const patterns = isEn ? EN_SPEAKER_PATTERNS : ZH_SPEAKER_PATTERNS;

  // Match the LAST speaker cue closest to the quote opening
  let bestMatch = null;
  for (const p of patterns) {
    const gRe = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`);
    let m;
    while ((m = gRe.exec(text)) !== null) {
      if (!bestMatch || m.index + m[0].length > bestMatch.end) {
        bestMatch = { role: p.role, end: m.index + m[0].length };
      }
    }
  }
  if (bestMatch) return bestMatch.role;

  // Pronoun fallback ("祂说", "她说", "他说")
  if (!isEn) {
    if (/祂[^。！？\n]{0,12}(说|回答|问|吩咐|叫)/.test(text)) {
      return GOSPEL_OR_NT_JESUS_BOOKS.has(bookId) ? 'Jesus' : 'Boaz';
    }
    if (/她[^。！？\n]{0,12}(说|回答|问|哭|喊)/.test(text)) {
      if (bookId === 'RUT') return lastQuotedRole === 'Naomi' ? 'FemaleSpeaker' : 'Naomi';
      return 'FemaleSpeaker';
    }
    if (/他[^。！？\n]{0,12}(说|回答|问|吩咐|喊)/.test(text)) {
      if (bookId === 'RUT') return 'Boaz';
      if (GOSPEL_OR_NT_JESUS_BOOKS.has(bookId) && lastQuotedRole === 'Jesus') return 'MaleSpeaker';
      return GOSPEL_OR_NT_JESUS_BOOKS.has(bookId) ? 'Jesus' : 'MaleSpeaker';
    }
  } else {
    if (/\b(she)\b[^.?!\n]{0,20}\b(said|replied|answered|asked)\b/i.test(text)) {
      if (bookId === 'RUT') return lastQuotedRole === 'Naomi' ? 'FemaleSpeaker' : 'Naomi';
      return 'FemaleSpeaker';
    }
    if (/\b(he)\b[^.?!\n]{0,20}\b(said|replied|answered|asked)\b/i.test(text)) {
      if (bookId === 'RUT') return 'Boaz';
      return GOSPEL_OR_NT_JESUS_BOOKS.has(bookId) ? 'Jesus' : 'MaleSpeaker';
    }
  }

  // Continuation of a multi-paragraph speech
  if (!text && lastQuotedRole) return lastQuotedRole;

  if (bookId === 'RUT') return lastQuotedRole || 'FemaleSpeaker';
  if (GOSPEL_OR_NT_JESUS_BOOKS.has(bookId)) return 'Jesus';
  return 'MaleSpeaker';
}

/**
 * Splits a single verbatim verse string into ordered narration vs quoted-speech spans
 * without dropping or modifying a single character. Tracks multi-verse quote state.
 */
export function splitVerseQuoteSpans(text, initialState = { inQuote: false, openChar: '' }) {
  const spans = [];
  let inQuote = Boolean(initialState.inQuote);
  let openChar = initialState.openChar || '';
  let buf = '';

  const flush = (isQuote) => {
    if (buf.length > 0) {
      spans.push({ text: buf, isQuote });
      buf = '';
    }
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inQuote) {
      if (ch === '“' || ch === '「' || ch === '"') {
        flush(false);
        inQuote = true;
        openChar = ch;
        buf += ch;
      } else {
        buf += ch;
      }
    } else {
      buf += ch;
      const matchesClose =
        (openChar === '“' && ch === '”') ||
        (openChar === '「' && ch === '」') ||
        (openChar === '"' && ch === '"');
      if (matchesClose) {
        flush(true);
        inQuote = false;
        openChar = '';
      }
    }
  }
  flush(inQuote);

  return { spans, nextState: { inQuote, openChar } };
}

/**
 * Builds a complete, 100% verbatim multi-speaker dramatic script for a chapter,
 * grouped into playback chunks (each chunk <= maxSpeakers speakers and ~2-4 verses)
 * ready for Gemini 3.8 TTS `speech_config.speakers` + `speech_metadata.speaker`.
 */
export function buildChapterDramaticScript({
  bookId = '',
  chapter = 1,
  verses = [],
  lang = 'zh',
  zhScript = 'cmncbs',
  usePrebuiltFallback = false,
  maxVersesPerChunk = 3,
} = {}) {
  const isEn = lang === 'en';
  const castBank = isEn ? DRAMATIC_CAST_PROFILES.en : DRAMATIC_CAST_PROFILES.zh;
  const useRuthFemaleNarrator = String(bookId || '').toUpperCase() === 'RUT';
  const pickVoice = (role) => {
    const profile = castBank[role] || castBank.Narrator;
    if (!useRuthFemaleNarrator && role === 'Narrator') {
      return {
        speaker: profile.speaker,
        voice: 'Charon',
        style: isEn
          ? 'warm, dignified standard American English documentary Bible narrator with steady unhurried chest voice'
          : 'crisp standard Beijing Mandarin documentary Bible narrator with steady unhurried chest tone',
        labelZh: '旁白叙述 (路加男声)',
        labelEn: 'Documentary Narrator (Charon)',
      };
    }
    if (!useRuthFemaleNarrator && role === 'MaleSpeaker') {
      return {
        speaker: profile.speaker,
        voice: 'Schedar',
        style: profile.style,
        labelZh: profile.labelZh,
        labelEn: profile.labelEn,
      };
    }
    return {
      speaker: profile.speaker,
      voice: usePrebuiltFallback ? profile.fallbackVoice : profile.voice,
      style: profile.style,
      labelZh: profile.labelZh,
      labelEn: profile.labelEn,
    };
  };

  let quoteState = { inQuote: false, openChar: '' };
  let activeQuotedRole = null;
  let totalQuotedSpans = 0;

  const verseScripts = [];

  for (const v of verses) {
    const rawText = isEn ? v.bsb || '' : zhScript === 'cmncbt' ? v.cmncbt || v.cmncbs || '' : v.cmncbs || '';
    if (!rawText) continue;

    const { spans, nextState } = splitVerseQuoteSpans(rawText, quoteState);
    quoteState = nextState;

    const turns = [];
    let recentNarration = '';

    for (const span of spans) {
      if (!span.isQuote) {
        recentNarration += span.text;
        const trimmed = span.text.trim();
        if (trimmed) {
          const p = pickVoice('Narrator');
          turns.push({
            speaker: p.speaker,
            text: span.text,
            style: p.style,
            isQuote: false,
            verseStart: v.verseStart,
          });
        }
      } else {
        totalQuotedSpans++;
        const role = inferSpeakerRole(recentNarration, {
          bookId,
          lang: isEn ? 'en' : 'zh',
          lastQuotedRole: activeQuotedRole,
        });
        activeQuotedRole = role;
        recentNarration = '';
        const p = pickVoice(role);
        turns.push({
          speaker: p.speaker,
          text: span.text,
          style: p.style,
          isQuote: true,
          verseStart: v.verseStart,
        });
      }
    }

    // Merge adjacent turns with identical speaker within the same verse for smoother prosody
    const mergedTurns = [];
    for (const t of turns) {
      const prev = mergedTurns[mergedTurns.length - 1];
      if (prev && prev.speaker === t.speaker) {
        prev.text += t.text;
      } else {
        mergedTurns.push({ ...t });
      }
    }

    verseScripts.push({
      verseStart: v.verseStart,
      verseEnd: v.verseEnd,
      verseLabel: v.verseLabel,
      rawText,
      turns: mergedTurns,
    });
  }

  // Group verses into low-latency streaming chunks (2-3 verses per chunk, <= 4 speakers per chunk)
  const chunks = [];
  let currentVerses = [];
  let currentTurns = [];
  let currentSpeakers = new Set();

  const flushChunk = () => {
    if (currentVerses.length === 0) return;
    const first = currentVerses[0];
    const last = currentVerses[currentVerses.length - 1];
    const rangeLabel =
      first.verseStart === last.verseEnd ? first.verseLabel : `${first.verseStart}-${last.verseEnd}`;

    // Merge adjacent same-speaker turns across verse boundaries within the chunk
    const compactTurns = [];
    for (const t of currentTurns) {
      const prev = compactTurns[compactTurns.length - 1];
      if (prev && prev.speaker === t.speaker) {
        prev.text = `${prev.text}${isEn ? ' ' : '\n'}${t.text}`;
      } else {
        compactTurns.push({ speaker: t.speaker, text: t.text, style: t.style });
      }
    }

    const speakers = Array.from(new Set(compactTurns.map((t) => t.speaker))).map((sp) => {
      const p = pickVoice(sp);
      return { speaker: p.speaker, voice: p.voice };
    });

    chunks.push({
      id: `dramatic-${lang}-${bookId}-${chapter}-${first.verseStart}-${last.verseEnd}`,
      verseStart: first.verseStart,
      verseEnd: last.verseEnd,
      verseRange: rangeLabel,
      speakers,
      turns: compactTurns,
      verbatimText: currentVerses.map((vs) => vs.rawText).join(isEn ? ' ' : '\n'),
    });

    currentVerses = [];
    currentTurns = [];
    currentSpeakers = new Set();
  };

  for (const vs of verseScripts) {
    const nextSpeakers = new Set(currentSpeakers);
    for (const t of vs.turns) nextSpeakers.add(t.speaker);

    const wouldOverflowVerses = currentVerses.length >= maxVersesPerChunk;
    const wouldOverflowSpeakers = currentVerses.length > 0 && nextSpeakers.size > 4;
    if (wouldOverflowVerses || wouldOverflowSpeakers) {
      flushChunk();
    }

    currentVerses.push(vs);
    for (const t of vs.turns) {
      currentTurns.push(t);
      currentSpeakers.add(t.speaker);
    }
  }
  flushChunk();

  // Summarize full chapter cast
  const castMap = new Map();
  for (const ch of chunks) {
    for (const sp of ch.speakers) {
      if (!castMap.has(sp.speaker)) {
        const p = pickVoice(sp.speaker);
        castMap.set(sp.speaker, {
          speaker: p.speaker,
          voice: p.voice,
          labelZh: p.labelZh,
          labelEn: p.labelEn,
        });
      }
    }
  }

  return {
    bookId,
    chapter,
    lang: isEn ? 'en' : lang,
    hasDialogue: totalQuotedSpans > 0,
    quotedSpanCount: totalQuotedSpans,
    cast: Array.from(castMap.values()),
    chunks,
  };
}
