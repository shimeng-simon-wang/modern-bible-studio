/**
 * Pure formatting & verse-range alignment helpers for John Calvin's Collected Commentaries
 * (Calvin Translation Society, 1844-1856, Public Domain via CrossWire / Free Use Bible API).
 *
 * Shared by `scripts/build-calvin-db.mjs` (offline DB ingest), `server/calvin.mjs`
 * (runtime HelloAO fallback), and `tests/unit.test.mjs`.
 */

// Common historical/biblical abbreviations that must never trigger a paragraph split after `.`
const ABBREV_END_RE =
  /(?:^|\s)(?:etc|ch|chap|ver|v|vv|vs|cf|viz|ie|eg|i\.e|e\.g|vol|no|p|pp|st|dr|mr|ms|rev|gen|ex|exod|lev|num|deut|josh|judg|sam|kgs|chr|neh|esth|ps|psa|pss|prov|eccl|isa|jer|lam|ezek|dan|hos|obad|mic|nah|hab|zeph|hag|zech|mal|matt|mk|lk|jn|joh|rom|cor|gal|eph|phil|col|thess|tim|tit|phlm|heb|jas|pet|rev)\.$/i;

// Leading Scripture lemma / verse header patterns found in CrossWire calvincommentaries:
// e.g. "16. For God so loved the world." | "Matthew 5:1. He went up into a mountain." | "PSALM 23."
const LEADING_LEMMA_RE =
  /^(?:(?:[1-3]\s+)?[A-Z][a-z]+\s+\d+:\d+(?:[-–]\d+)?\.|\d+(?:[-–]\d+)?\.|PSALM\s+\d+\.?)\s+([^\n]{6,180}?[.?!:])(?:\s+|$)/;

/**
 * Gently splits a long single-block Victorian paragraph (> maxChars) at natural sentence
 * boundaries without breaking abbreviations or quoted clauses mid-sentence.
 */
export function splitLongParagraph(text, targetChars = 540, maxChars = 760) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxChars) return clean ? [clean] : [];

  const sentences = [];
  let start = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch !== '.' && ch !== '?' && ch !== '!') continue;
    // Allow optional closing quote/paren right after punctuation
    let end = i + 1;
    while (end < clean.length && /["'”’)\]]/.test(clean[end])) end++;
    // Sentence break requires whitespace (or end of string) followed by uppercase/quote/digit
    if (end < clean.length && clean[end] !== ' ') continue;
    const nextChar = clean[end + 1] || '';
    if (nextChar && !/[A-Z0-9"“'‘(\[]/.test(nextChar)) continue;
    const candidate = clean.slice(start, end).trim();
    if (ch === '.' && ABBREV_END_RE.test(candidate)) continue;
    if (candidate.length < 24 && sentences.length > 0) continue;
    sentences.push(candidate);
    start = end + 1;
    i = end;
  }
  const tail = clean.slice(start).trim();
  if (tail) sentences.push(tail);
  if (sentences.length <= 1) return [clean];

  const grouped = [];
  let buf = '';
  for (const s of sentences) {
    if (!buf) {
      buf = s;
    } else if (buf.length + 1 + s.length <= targetChars || buf.length < 220) {
      buf += ` ${s}`;
    } else {
      grouped.push(buf);
      buf = s;
    }
  }
  if (buf) grouped.push(buf);
  return grouped;
}

/**
 * Cleans a raw HelloAO commentary entry string into an optional Scripture lemma header
 * plus well-paced reading paragraphs.
 */
export function formatCalvinText(rawText) {
  const normalized = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();

  if (!normalized) {
    return { lemma: null, paragraphs: [] };
  }

  let body = normalized;
  let lemma = null;

  // Separate explicit PSALM N. title line if present
  const psalmLineMatch = body.match(/^(PSALM\s+\d+\.?)\s*\n+/i);
  if (psalmLineMatch) {
    lemma = psalmLineMatch[1].replace(/\.$/, '').trim();
    body = body.slice(psalmLineMatch[0].length).trim();
  } else {
    const lemmaMatch = body.match(LEADING_LEMMA_RE);
    if (lemmaMatch) {
      const fullPrefix = lemmaMatch[0].trim();
      const rest = body.slice(lemmaMatch[0].length).trim();
      // Only split out a lemma when substantial exposition follows
      if (rest.length >= 40) {
        lemma = fullPrefix;
        body = rest;
      }
    }
  }

  const rawBlocks = body
    .split(/\n+/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  const paragraphs = [];
  for (const block of rawBlocks) {
    for (const part of splitLongParagraph(block)) {
      if (part) paragraphs.push(part);
    }
  }

  if (paragraphs.length === 0 && lemma) {
    paragraphs.push(lemma);
    lemma = null;
  }

  return { lemma, paragraphs };
}

/**
 * Converts HelloAO chapter content items into sorted, range-annotated Calvin entries.
 * Because Calvin often groups adjacent verses (e.g., MAT 26:1 covering vv. 1-2, or PSA 23
 * having one unified psalm entry at v. 1), each entry receives `[verseStart, verseEnd]`.
 */
export function buildCalvinChapterEntries(rawItems, chapterMaxVerse = null) {
  const byVerse = new Map();
  for (const item of rawItems || []) {
    if (!item || item.type !== 'verse') continue;
    const vNum = Number(item.number);
    if (!Number.isFinite(vNum) || vNum < 1) continue;
    const rawText = (item.content || [])
      .map((c) => (typeof c === 'string' ? c : c?.text || ''))
      .join('\n')
      .trim();
    if (!rawText) continue;
    if (byVerse.has(vNum)) {
      byVerse.set(vNum, `${byVerse.get(vNum)}\n\n${rawText}`);
    } else {
      byVerse.set(vNum, rawText);
    }
  }

  const sortedVerses = [...byVerse.keys()].sort((a, b) => a - b);
  if (sortedVerses.length === 0) return [];

  const entries = [];
  for (let i = 0; i < sortedVerses.length; i++) {
    const verseStart = sortedVerses[i];
    const nextVerse = i + 1 < sortedVerses.length ? sortedVerses[i + 1] : null;
    let verseEnd = verseStart;
    if (sortedVerses.length === 1 && verseStart === 1 && chapterMaxVerse && chapterMaxVerse > 1) {
      // Single whole-chapter/psalm entry (e.g. Psalm 23) covers the entire chapter
      verseEnd = chapterMaxVerse;
    } else if (nextVerse != null && nextVerse > verseStart + 1) {
      // Calvin combined verses [verseStart .. nextVerse - 1]
      verseEnd = nextVerse - 1;
    } else if (nextVerse == null && chapterMaxVerse && chapterMaxVerse > verseStart) {
      verseEnd = chapterMaxVerse;
    }

    const rawText = byVerse.get(verseStart);
    const { lemma, paragraphs } = formatCalvinText(rawText);
    if (paragraphs.length === 0) continue;

    const charCount = (lemma ? lemma.length : 0) + paragraphs.reduce((acc, p) => acc + p.length, 0);
    entries.push({
      verseStart,
      verseEnd,
      lemma,
      paragraphs,
      charCount,
    });
  }

  return entries;
}

/**
 * Finds the Calvin commentary entry covering `verseNumber` (exact match first, then range match).
 */
export function resolveCalvinEntryForVerse(entries, verseNumber) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const target = Number(verseNumber);
  if (!Number.isFinite(target) || target < 1) return null;

  const exact = entries.find((e) => e.verseStart === target);
  if (exact) return { entry: exact, isRangeMatch: exact.verseEnd > exact.verseStart };

  const covering = entries.find((e) => e.verseStart <= target && target <= e.verseEnd);
  if (covering) return { entry: covering, isRangeMatch: true };

  return null;
}
