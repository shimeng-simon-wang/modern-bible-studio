export type ZhScript = 'cmncbs' | 'cmncbt';
export type LayoutMode = 'parallel' | 'three-col' | 'zh-only' | 'en-only';
export type ReadingMode = 'scroll' | 'flip';
export type TextFlowMode = 'paragraph' | 'verse';
export type AudioMode = 'studio-zh' | 'studio-en' | 'zh' | 'bsb-human';
export type SleepTimerMode = 'off' | '15m' | '30m' | 'chapter';

export interface CachedZhVoice {
  id: string;
  label: string;
  shortLabel: string;
  gender: string;
  model: string;
}

export interface PlayableAudioTrack {
  id: string;
  mode: AudioMode;
  lang: 'zh' | 'en';
  voiceId?: string;
  model?: string;
  narratorId?: string;
  label: string;
  shortLabel: string;
  description: string;
  badge?: string;
  durationSec?: number;
  hasSinging?: boolean;
}

export interface StudioAudioVerseTiming {
  v: number;
  t: number;
}

export interface VerseWeight {
  v: number;
  weight: number;
}

export interface StudioAudioTrack {
  bookId: string;
  chapter: number;
  lang: 'zh' | 'en';
  url: string;
  durationSec: number;
  hasSinging: boolean;
  canticles: string[];
  sourceLabel: string;
  verses: StudioAudioVerseTiming[];
}

export type CalvinCoverageTier = 'verse' | 'chapter' | 'english';
export type CalvinViewPref = 'auto' | 'digest' | 'zh' | 'bilingual' | 'full';
export type CalvinDisplayMode = 'digest' | 'zh' | 'bilingual' | 'full';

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
  is_featured: boolean;
  has_curated_intro: boolean;
  studioChapters?: number[];
  hasCachedZhAudio?: boolean;
  calvinCoverage?: CalvinCoverageTier | null;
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
  paragraphBreaks?: {
    cmncbs: boolean;
    cmncbt: boolean;
    bsb: boolean;
  };
  poetryFlags?: {
    cmncbs: boolean;
    cmncbt: boolean;
    bsb: boolean;
  };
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
    is_featured?: boolean;
    has_curated_intro?: boolean;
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
  studioAudio?: {
    zh: StudioAudioTrack | null;
    en: StudioAudioTrack | null;
  } | null;
  cachedZhVoices?: CachedZhVoice[];
  mirroredBsbNarrators?: string[];
  hasCalvinCommentary?: boolean;
  calvinBookLens?: CalvinDigest | null;
  calvinChapterPreview?: CalvinDigest | null;
  institutesRefs?: InstitutesBibleRef[];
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

export interface DramaticTurn {
  speaker: string;
  text: string;
  style?: string;
}

export interface DramaticSpeaker {
  speaker: string;
  voice: string;
}

export interface DramaticCastMember extends DramaticSpeaker {
  labelZh: string;
  labelEn: string;
}

export interface DramaticChunk {
  id: string;
  verseStart: number;
  verseEnd: number;
  verseRange: string;
  speakers: DramaticSpeaker[];
  turns: DramaticTurn[];
  verbatimText: string;
}

export interface DramaticScriptResponse {
  bookId: string;
  chapter: number;
  lang: string;
  hasDialogue: boolean;
  quotedSpanCount: number;
  cast: DramaticCastMember[];
  chunks: DramaticChunk[];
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

export interface CalvinSearchHit {
  bookId: string;
  bookNameZhHans: string;
  bookNameZhHant: string;
  bookNameEn: string;
  chapter: number;
  verse: number;
  level: 'book' | 'chapter' | 'verse';
  summary_zh: string;
  key_quote_zh?: string;
  modern_en?: string;
}

export interface TopicCluster {
  id: string;
  labelZh: string;
  labelZhHant: string;
  labelEn: string;
  icon: string;
}

export interface TopicSummary {
  slug: string;
  cluster: string;
  icon: string;
  title_zh: string;
  title_en: string;
  tagline_zh: string;
  tagline_en: string;
  keywords?: string[];
  calvin_quote_zh?: string;
  passageCount: number;
  calvinPassageCount?: number;
}

export interface TopicsListResponse {
  clusters: TopicCluster[];
  topics: TopicSummary[];
}

export interface TopicPassage {
  bookId: string;
  bookNameZhHans: string;
  bookNameZhHant: string;
  bookNameEn: string;
  chapter: number;
  verse: number;
  verseEnd: number;
  role_zh: string;
  role_en: string;
  note_zh: string;
  note_en: string;
  cmncbs: string;
  cmncbt: string;
  bsb: string;
  hasCalvinCommentary: boolean;
  calvinDigestLevel: 'verse' | 'chapter' | null;
  calvinDigest: CalvinDigest | null;
}

export interface TopicDetail {
  slug: string;
  cluster: string;
  clusterLabelZh: string;
  clusterLabelZhHant: string;
  clusterLabelEn: string;
  icon: string;
  title_zh: string;
  title_en: string;
  tagline_zh: string;
  tagline_en: string;
  keywords: string[];
  bible_synthesis_zh: string;
  bible_synthesis_en: string;
  calvin_synthesis_zh: string;
  calvin_synthesis_en: string;
  calvin_quote_zh: string;
  passages: TopicPassage[];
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
  calvinResults?: CalvinSearchHit[];
  topicResults?: TopicSummary[];
  institutesResults?: InstitutesSearchHit[];
}

export type InstitutesDisplayMode = 'digest' | 'zh' | 'bilingual' | 'en';

export interface InstitutesRefTarget {
  book: number;
  chapter: number;
  section?: number | null;
}

export interface InstitutesBibleRef {
  verse: number;
  book: number;
  roman: string;
  chapter: number;
  section: number;
  refLabel: string;
  chapterTitleZh: string | null;
  chapterTitleEn: string;
  sectionTitleZh: string | null;
  summaryZh: string | null;
  hasZhTranslation: boolean;
}

export interface InstitutesChapterSummary {
  book: number;
  roman: string;
  chapter: number;
  titleEn: string;
  titleZh: string | null;
  sectionCount: number;
  paragraphCount: number;
  wordCount: number;
  hasZhTranslation: boolean;
  summaryZh: string | null;
  keyQuoteZh: string | null;
  modernEn: string | null;
}

export interface InstitutesBookSummary {
  book: number;
  roman: string;
  titleEn: string;
  titleZh: string;
  subtitleEn: string;
  subtitleZh: string;
  chapterCount: number;
  sectionCount: number;
  wordCount: number;
  summaryZh: string | null;
  keyQuoteZh: string | null;
  modernEn: string | null;
  zhTranslatedChapters: number;
  chapters: InstitutesChapterSummary[];
}

export interface InstitutesStats {
  offlineReady: boolean;
  books: number;
  chapters: number;
  sections: number;
  paragraphs: number;
  words: number;
  scriptureRefs: number;
  digests: number;
  bookDigests: number;
  chapterDigests: number;
  sectionDigests: number;
  zhTranslatedChapters: number;
  ftsReady: boolean;
  edition: string;
}

export interface InstitutesListResponse {
  stats: InstitutesStats;
  books: InstitutesBookSummary[];
}

export interface InstitutesSection {
  section: number;
  headingEn: string;
  headingZh: string | null;
  paragraphsEn: string[];
  paragraphsZh: string[] | null;
  scriptureRefs: Array<{ bookId: string; chapter: number; verse: number; label: string }>;
  digest: CalvinDigest | null;
}

export interface InstitutesChapterDetail {
  book: number;
  roman: string;
  chapter: number;
  bookTitleZh: string;
  bookTitleEn: string;
  titleEn: string;
  titleZh: string | null;
  overviewEn: string[];
  chapterDigest: (CalvinDigest & { title_zh?: string | null }) | null;
  hasZhTranslation: boolean;
  edition: string;
  sections: InstitutesSection[];
  prev: { book: number; roman: string; chapter: number; titleZh: string | null; titleEn: string } | null;
  next: { book: number; roman: string; chapter: number; titleZh: string | null; titleEn: string } | null;
}

export interface InstitutesSearchHit {
  book: number;
  roman: string;
  chapter: number;
  section: number;
  titleZh: string | null;
  titleEn: string;
  summaryZh: string | null;
  keyQuoteZh: string | null;
  modernEn: string | null;
  hasZhTranslation: boolean;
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

export interface CalvinDigest {
  summary_zh: string;
  key_quote_zh?: string;
  modern_en?: string;
}

export interface CalvinVerseEntry {
  verseStart: number;
  verseEnd: number;
  lemma: string | null;
  lemmaZh?: string | null;
  paragraphs: string[];
  paragraphsZh?: string[] | null;
  charCount: number;
  digest?: CalvinDigest | null;
}

export interface CalvinChapterResponse {
  bookId: string;
  chapter: number;
  author: string;
  authorZh: string;
  edition: string;
  source: 'offline-db' | 'helloao-live';
  entryCount: number;
  hasZhTranslation?: boolean;
  bookLens?: CalvinDigest | null;
  chapterDigest?: CalvinDigest | null;
  entries: CalvinVerseEntry[];
}

export interface LexiconEntry {
  id: string;
  source: string;
  spoken: string;
  lang: string;
  notes: string;
}

export interface TtsVoiceOption {
  id: string;
  label: string;
  langHint: string;
  source?: 'voice-design' | 'prebuilt';
  gender?: string;
  languageCode?: string | null;
  defaultStyle: string;
  previewText?: string;
}

export interface TtsConfigResponse {
  configured: boolean;
  models: Array<{ id: string; label: string; description: string }>;
  voices: TtsVoiceOption[];
  cache: {
    files: number;
    totalMb: number;
    gcsEnabled?: boolean;
    gcsBucket?: string | null;
  };
}
