/**
 * Clean, deterministic USFM parser for eBible.org archives (cmncbs, cmncbt, cmn-cu89s).
 * Preserves headings (\s1/\s2), Psalm superscriptions (\d), poetry (\q*), paragraphs (\p),
 * footnotes (\f...\f*), and merged verse ranges (\v 14-15).
 */

const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/;

/**
 * Cleans inline USFM markup and extracts footnotes.
 */
export function cleanUsfmText(raw) {
  const footnotes = [];
  let text = raw;

  // Extract \f ... \f* footnotes
  text = text.replace(/\\f\s+([\s\S]*?)\\f\*/g, (_, inner) => {
    const cleaned = inner
      .replace(/^[-+*]\s*/, '')
      .replace(/\\fr\s+[^\\]+/g, '')
      .replace(/\\f[a-z]+\s+/g, '')
      .replace(/\\f[a-z]+\*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) footnotes.push(cleaned);
    return '';
  });

  // Remove \x ... \x* cross-reference blocks
  text = text.replace(/\\x\s+[\s\S]*?\\x\*/g, '');

  // Handle \w word|attrs\w* syntax -> keep word
  text = text.replace(/\\\+?w\s+([^|\\]+)\|[^\\]*\\\+?w\*/g, '$1');

  // Strip paired inline character markers (\pn ...\pn*, \wj ...\wj*, \add ...\add*, \nd ...\nd*, \qs ...\qs*, etc.)
  text = text.replace(/\\\+?[a-z]+[0-9]*\*/g, '');
  text = text.replace(/\\\+?[a-z]+[0-9]*\s?/g, '');

  // Normalize thin/em spaces between CJK characters (common in eBible \pn tags like 犹大 伯利恒)
  text = text.replace(/[\u2000-\u200B\uFEFF]/g, ' ');
  text = text.replace(/([^\S\r\n]+)/g, ' ');
  // Remove spaces between two CJK chars (e.g., "犹大 伯利恒" or "神 爱世人" in CUV honorific spacing)
  let prev;
  do {
    prev = text;
    text = text.replace(/([\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF01-\uFF5E])\s+([\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF01-\uFF5E])/g, '$1$2');
  } while (text !== prev);

  // Clean up spaces around newlines
  text = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && idx < arr.length - 1))
    .join('\n')
    .trim();

  return { text, footnotes };
}

/**
 * Parses a single USFM book file into structured metadata and chapters/verses.
 */
export function parseUsfmBook(usfmContent) {
  const lines = usfmContent.replace(/\r\n/g, '\n').split('\n');
  let bookId = '';
  let title = '';
  let shortTitle = '';
  const chapters = new Map();

  let currentChapter = 0;
  let currentVerse = null;
  let pendingHeading = null;
  let pendingSuperscription = null;
  let pendingParagraph = false;
  let inPoetry = false;

  const ensureChapter = (chNum) => {
    if (!chapters.has(chNum)) {
      chapters.set(chNum, {
        chapter: chNum,
        superscription: null,
        verses: [],
      });
    }
    return chapters.get(chNum);
  };

  const flushVerse = () => {
    if (!currentVerse || currentChapter <= 0) return;
    const { text, footnotes } = cleanUsfmText(currentVerse.raw);
    if (text.length > 0 || footnotes.length > 0) {
      ensureChapter(currentChapter).verses.push({
        verseStart: currentVerse.verseStart,
        verseEnd: currentVerse.verseEnd,
        verseLabel: currentVerse.verseLabel,
        text,
        heading: currentVerse.heading,
        paragraphBreak: currentVerse.paragraphBreak,
        isPoetry: currentVerse.isPoetry,
        footnotes,
      });
    }
    currentVerse = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('\\id ')) {
      bookId = line.slice(4).trim().split(/\s+/)[0].toUpperCase();
      continue;
    }
    if (line.startsWith('\\h ')) {
      title = line.slice(3).trim();
      continue;
    }
    if (line.startsWith('\\toc2 ') && !title) {
      title = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('\\toc3 ')) {
      shortTitle = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('\\mt1 ') && !title) {
      title = line.slice(5).trim();
      continue;
    }

    // Chapter marker
    const chMatch = line.match(/^\\c\s+(\d+)/);
    if (chMatch) {
      flushVerse();
      currentChapter = Number(chMatch[1]);
      ensureChapter(currentChapter);
      pendingHeading = null;
      pendingSuperscription = null;
      pendingParagraph = false;
      inPoetry = false;
      continue;
    }

    if (currentChapter <= 0) continue;

    // Section heading markers
    const headingMatch = line.match(/^\\(?:s\d*|ms\d*|sp)\s+(.*)/);
    if (headingMatch) {
      flushVerse();
      const { text } = cleanUsfmText(headingMatch[1]);
      if (text) {
        pendingHeading = pendingHeading ? `${pendingHeading} · ${text}` : text;
      }
      continue;
    }

    // Descriptive Psalm superscription (\d)
    const descMatch = line.match(/^\\d\s+(.*)/);
    if (descMatch) {
      flushVerse();
      const { text } = cleanUsfmText(descMatch[1]);
      if (text) {
        const ch = ensureChapter(currentChapter);
        ch.superscription = ch.superscription ? `${ch.superscription} ${text}` : text;
        pendingSuperscription = ch.superscription;
      }
      continue;
    }

    // Paragraph / Poetry structural markers
    if (/^\\(?:p|m|mi|pi\d*|pc|nb|b)\b/.test(line)) {
      inPoetry = false;
      const rest = line.replace(/^\\(?:p|m|mi|pi\d*|pc|nb|b)\s*/, '');
      if (!rest) {
        pendingParagraph = true;
        continue;
      }
      // Some USFM lines put text directly after \p (rare, continue into verse handling)
      if (!rest.startsWith('\\v ')) {
        if (currentVerse) {
          currentVerse.raw += `\n${rest}`;
        }
        continue;
      }
    }

    if (/^\\q\d*\b/.test(line)) {
      inPoetry = true;
      const rest = line.replace(/^\\q\d*\s*/, '');
      if (!rest) continue;
      if (!rest.startsWith('\\v ')) {
        if (currentVerse) {
          currentVerse.isPoetry = true;
          currentVerse.raw += `\n${rest}`;
        }
        continue;
      }
    }

    // Verse marker (\v 1 ... or \v 14-15 ... or \v 1a ...)
    const verseLine = line.replace(/^\\(?:p|q\d*|m|nb)\s+/, '');
    const vMatch = verseLine.match(/^\\v\s+(\d+)(?:-(\d+))?[a-z]?\s*(.*)/);
    if (vMatch) {
      flushVerse();
      const verseStart = Number(vMatch[1]);
      const verseEnd = vMatch[2] ? Number(vMatch[2]) : verseStart;
      const verseLabel = verseEnd > verseStart ? `${verseStart}-${verseEnd}` : String(verseStart);
      currentVerse = {
        verseStart,
        verseEnd,
        verseLabel,
        raw: vMatch[3] || '',
        heading: pendingHeading,
        paragraphBreak: pendingParagraph,
        isPoetry: inPoetry,
      };
      pendingHeading = null;
      pendingParagraph = false;
      continue;
    }

    // Ignore non-verse metadata markers
    if (/^\\(?:toc|mt|rem|ide|sts|cl|cp|r|mr|is|ip|im|iot|io|li)/.test(line)) {
      continue;
    }

    // Continuation text for active verse
    if (currentVerse) {
      const sep = CJK_RE.test(line[0]) ? '' : ' ';
      currentVerse.raw += sep + line;
    }
  }

  flushVerse();

  return {
    bookId,
    title: title || bookId,
    shortTitle: shortTitle || title || bookId,
    chapters: Array.from(chapters.values()).sort((a, b) => a.chapter - b.chapter),
  };
}
