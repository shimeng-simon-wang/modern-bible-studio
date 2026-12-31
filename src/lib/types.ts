export type ZhScript = 'cmncbs' | 'cmncbt';
export type LayoutMode = 'parallel' | 'three-col' | 'zh-only' | 'en-only';
export type AudioMode = 'zh' | 'en' | 'bilingual' | 'briefing' | 'bsb-human';

export interface BookListItem {
  id: string;
  book_order: number;
  testament: 'OT' | 'NT';
  genre_en: string;
  genre_zh: string;
  name_en: string;
  name_zh_hans: string;
  name_zh_hant: string;
  short_zh_hans: string;
  short_zh_hant: string;
  chapter_count: number;
  is_pilot: boolean;
  has_curated_intro: boolean;
}

export interface BookCuratedIntro {
  big_idea_zh: string;
  big_idea_en: string;
  author_date_zh: string;
  author_date_en: string;
  setting_zh: string;
  setting_en: string;
  literary_guide_zh: string;
  literary_guide_en: string;
  why_modern_helps_zh: string;
  why_modern_helps_en: string;
  outline: Array<{ range: string; title_zh: string; title_en: string }>;
  themes: Array<{ zh: string; en: string }>;
}

export interface ClarityNote {
  id?: number;
  verse_ref: string;
  verse_start: number;
  cuv_phrase: string;
  modern_phrase: string;
  bsb_phrase: string;
  original_term?: string | null;
  explanation_zh: string;
  explanation_en: string;
}

export interface ChapterCuratedSummary {
  title_zh: string;
  title_en: string;
  summary_zh: string;
  summary_en: string;
  context_zh: string;
  context_en: string;
  key_verse_ref: string;
  key_verse_note_zh: string;
  key_verse_note_en: string;
  briefing_intro_zh: string;
  briefing_intro_en: string;
  briefing_takeaway_zh: string;
  briefing_takeaway_en: string;
  clarity_notes?: ClarityNote[];
}

export interface AlignedVerse {
  verseStart: number;
  verseEnd: number;
  verseLabel: string;
  isMerged: boolean;
  paragraphBreak: boolean;
  isPoetry: boolean;
  headings: {
    cmncbs: string | null;
    cmncbt: string | null;
    bsb: string | null;
  };
  cmncbs: string;
  cmncbt: string;
  bsb: string;
  cuv: string;
  footnotes: {
    cmncbs: string[];
    cmncbt: string[];
    bsb: string[];
    cuv: string[];
  };
}

export interface ChapterResponse {
  book: {
    id: string;
    book_order: number;
    testament: 'OT' | 'NT';
    genre_en: string;
    genre_zh: string;
    name_en: string;
    name_zh_hans: string;
    name_zh_hant: string;
    chapter_count: number;
    is_pilot: boolean;
    tyndale_intro: string | null;
    tyndale_summary: string | null;
    curated_intro: BookCuratedIntro | null;
  };
  chapter: number;
  superscriptions: {
    cmncbs: string | null;
    cmncbt: string | null;
    bsb: string | null;
    cuv: string | null;
  };
  bsbAudioLinks: Record<string, string>;
  curatedSummary: ChapterCuratedSummary | null;
  clarityNotes: ClarityNote[];
  studyNotes: {
    tyndale: Record<string, string>;
    tsk: Record<string, string>;
  };
  verses: AlignedVerse[];
  navigation: {
    prev: { bookId: string; chapter: number } | null;
    next: { bookId: string; chapter: number } | null;
  };
}

export interface SearchHit {
  bookId: string;
  bookNameZhHans: string;
  bookNameZhHant: string;
  bookNameEn: string;
  isPilot: boolean;
  chapter: number;
  verseStart: number;
  verseLabel: string;
  matchedIn: string[];
  matchedViaCuvBridge: boolean;
  cmncbs: string;
  cmncbt: string;
  bsb: string;
  cuv: string;
}

export interface SemanticHit {
  bookId: string;
  chapter: number;
  bookNameZhHans: string;
  bookNameZhHant: string;
  bookNameEn: string;
  isPilot: boolean;
  snippetZh: string;
  snippetEn: string;
  score: number;
}

export interface SearchResponse {
  query: string;
  mode: string;
  reference: {
    bookId: string;
    bookNameZhHans: string;
    bookNameZhHant: string;
    bookNameEn: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    cmncbs: string;
    cmncbt: string;
    bsb: string;
    cuv: string;
  } | null;
  results: SearchHit[];
  semantic: SemanticHit[];
}

export interface InterlinearWord {
  original: string;
  translit: string;
  english: string;
  strongs: string;
  grammar: string;
}

export interface InterlinearResponse {
  bookId: string;
  chapter: number;
  license: string;
  verses: Record<string, InterlinearWord[]>;
}

export interface LexiconEntry {
  id: string;
  source: string;
  spoken: string;
  lang: string;
  notes: string;
}

export interface TtsConfigResponse {
  configured: boolean;
  models: Array<{ id: string; label: string; description: string }>;
  voices: Array<{ id: string; label: string; langHint: string; defaultStyle: string }>;
  cache: { files: number; totalMb: number };
}
