/**
 * Pure literary paragraph & poetry stanza grouper for single-language book-style reading.
 * Uses each translation's authentic USFM paragraph_break, is_poetry, and section heading markers
 * preserved in SQLite (`cmncbs`, `cmncbt`, or `bsb`) without altering a single character of Scripture.
 */
import type { AlignedVerse, ZhScript } from './types';

export interface ScriptureBlockItem {
  verse: AlignedVerse;
  index: number;
}

export interface ScriptureBlock {
  id: string;
  kind: 'prose' | 'poetry';
  heading: string | null;
  items: ScriptureBlockItem[];
}

export function resolveVerseMetaForLang(
  verse: AlignedVerse,
  lang: 'zh-only' | 'en-only',
  zhScript: ZhScript,
): { heading: string | null; paragraphBreak: boolean; isPoetry: boolean; text: string } {
  if (lang === 'en-only') {
    return {
      heading: verse.headings.bsb || null,
      paragraphBreak: verse.paragraphBreaks ? verse.paragraphBreaks.bsb : verse.paragraphBreak,
      isPoetry: verse.poetryFlags ? verse.poetryFlags.bsb : verse.isPoetry,
      text: verse.bsb,
    };
  }
  const scriptKey = zhScript === 'cmncbt' ? 'cmncbt' : 'cmncbs';
  return {
    heading: (zhScript === 'cmncbt' ? verse.headings.cmncbt : verse.headings.cmncbs) || null,
    paragraphBreak: verse.paragraphBreaks ? verse.paragraphBreaks[scriptKey] : verse.paragraphBreak,
    isPoetry: verse.poetryFlags ? verse.poetryFlags[scriptKey] : verse.isPoetry,
    text: zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs,
  };
}

/**
 * Groups chapter verses into natural prose paragraphs and poetic stanzas for single-language views.
 */
export function groupVersesIntoBlocks(
  verses: AlignedVerse[],
  lang: 'zh-only' | 'en-only',
  zhScript: ZhScript,
): ScriptureBlock[] {
  const blocks: ScriptureBlock[] = [];
  let current: ScriptureBlock | null = null;

  for (let i = 0; i < verses.length; i++) {
    const verse = verses[i];
    const meta = resolveVerseMetaForLang(verse, lang, zhScript);
    const kind: 'prose' | 'poetry' = meta.isPoetry ? 'poetry' : 'prose';

    if (!current || Boolean(meta.heading) || current.kind !== kind || meta.paragraphBreak) {
      current = {
        id: `blk-${kind}-${verse.verseStart}-${i}`,
        kind,
        heading: meta.heading,
        items: [{ verse, index: i }],
      };
      blocks.push(current);
    } else {
      current.items.push({ verse, index: i });
    }
  }

  return blocks;
}
