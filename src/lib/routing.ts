/**
 * Clean URL routing & deep-link parser/builder for 悦读圣经 · Joyful Reader.
 * Supports both semantic paths (`/RUT/1`, `/JHN/3/16`, `/ruth/1/16-17`) and legacy query params
 * (`/?book=RUT&ch=1&v=16`), plus `?plan=<id>`, `?play=1`, and `?lang=en|zh-hant|zh-hans`.
 */

const BOOK_ALIASES: Record<string, string> = {
  gen: 'GEN', genesis: 'GEN',
  exo: 'EXO', exodus: 'EXO',
  lev: 'LEV', leviticus: 'LEV',
  num: 'NUM', numbers: 'NUM',
  deu: 'DEU', deuteronomy: 'DEU',
  jos: 'JOS', joshua: 'JOS',
  jdg: 'JDG', judges: 'JDG',
  rut: 'RUT', ruth: 'RUT',
  '1sa': '1SA', '1samuel': '1SA',
  '2sa': '2SA', '2samuel': '2SA',
  '1ki': '1KI', '1kings': '1KI',
  '2ki': '2KI', '2kings': '2KI',
  '1ch': '1CH', '1chronicles': '1CH',
  '2ch': '2CH', '2chronicles': '2CH',
  ezr: 'EZR', ezra: 'EZR',
  neh: 'NEH', nehemiah: 'NEH',
  est: 'EST', esther: 'EST',
  job: 'JOB',
  psa: 'PSA', psalm: 'PSA', psalms: 'PSA',
  pro: 'PRO', proverbs: 'PRO',
  ecc: 'ECC', ecclesiastes: 'ECC',
  sng: 'SNG', song: 'SNG', songofsolomon: 'SNG', songofsongs: 'SNG',
  isa: 'ISA', isaiah: 'ISA',
  jer: 'JER', jeremiah: 'JER',
  lam: 'LAM', lamentations: 'LAM',
  ezk: 'EZK', ezekiel: 'EZK',
  dan: 'DAN', daniel: 'DAN',
  hos: 'HOS', hosea: 'HOS',
  jol: 'JOL', joel: 'JOL',
  amo: 'AMO', amos: 'AMO',
  oba: 'OBA', obadiah: 'OBA',
  jon: 'JON', jonah: 'JON',
  mic: 'MIC', micah: 'MIC',
  nam: 'NAM', nahum: 'NAM',
  hab: 'HAB', habakkuk: 'HAB',
  zep: 'ZEP', zephaniah: 'ZEP',
  hag: 'HAG', haggai: 'HAG',
  zec: 'ZEC', zechariah: 'ZEC',
  mal: 'MAL', malachi: 'MAL',
  mat: 'MAT', matthew: 'MAT',
  mrk: 'MRK', mark: 'MRK',
  luk: 'LUK', luke: 'LUK',
  jhn: 'JHN', john: 'JHN',
  act: 'ACT', acts: 'ACT',
  rom: 'ROM', romans: 'ROM',
  '1co': '1CO', '1corinthians': '1CO',
  '2co': '2CO', '2corinthians': '2CO',
  gal: 'GAL', galatians: 'GAL',
  eph: 'EPH', ephesians: 'EPH',
  php: 'PHP', philippians: 'PHP',
  col: 'COL', colossians: 'COL',
  '1th': '1TH', '1thessalonians': '1TH',
  '2th': '2TH', '2thessalonians': '2TH',
  '1ti': '1TI', '1timothy': '1TI',
  '2ti': '2TI', '2timothy': '2TI',
  tit: 'TIT', titus: 'TIT',
  phm: 'PHM', philemon: 'PHM',
  heb: 'HEB', hebrews: 'HEB',
  jas: 'JAS', james: 'JAS',
  '1pe': '1PE', '1peter': '1PE',
  '2pe': '2PE', '2peter': '2PE',
  '1jn': '1JN', '1john': '1JN',
  '2jn': '2JN', '2john': '2JN',
  '3jn': '3JN', '3john': '3JN',
  jud: 'JUD', jude: 'JUD',
  rev: 'REV', revelation: 'REV',
};

export function resolveBookSlug(raw: string): string | null {
  if (!raw) return null;
  const cleaned = decodeURIComponent(raw).trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (BOOK_ALIASES[cleaned]) return BOOK_ALIASES[cleaned];
  const upper = raw.trim().toUpperCase();
  if (/^[1-3]?[A-Z]{2,3}$/.test(upper)) return upper;
  return null;
}

export interface ParsedAppRoute {
  bookId: string | null;
  chapter: number | null;
  verse: number | null;
  verseEnd: number | null;
  planId: string | null;
  topicSlug: string | null;
  institutesRef: { book: number; chapter: number; section: number | null } | null;
  playRequested: boolean;
  langParam: 'en' | 'zh-Hant' | 'zh-Hans' | null;
}

function parseInstitutesParam(raw: string | null): ParsedAppRoute['institutesRef'] {
  if (!raw) return null;
  const m = /^([1-4])[./-](\d{1,2})(?:[./-](\d{1,2}))?$/.exec(raw.trim());
  if (!m) return null;
  const book = Number(m[1]);
  const chapter = Number(m[2]);
  const section = m[3] ? Number(m[3]) : null;
  if (book < 1 || book > 4 || chapter < 1 || chapter > 25) return null;
  return { book, chapter, section };
}

export function parseAppUrl(pathname: string, search: string): ParsedAppRoute {
  const params = new URLSearchParams(search || '');
  const planId = params.get('plan')?.trim() || null;
  const qTopic = params.get('topic')?.trim().toLowerCase() || null;
  const qInst = parseInstitutesParam(params.get('institutes'));
  const playRequested = params.get('play') === '1' || params.get('play') === 'true';
  const rawLang = (params.get('lang') || params.get('ui') || '').trim().toLowerCase();
  const langParam: ParsedAppRoute['langParam'] =
    rawLang === 'en'
      ? 'en'
      : rawLang === 'zh-hant' || rawLang === 'hant' || rawLang === 'cmncbt'
        ? 'zh-Hant'
        : rawLang === 'zh-hans' || rawLang === 'hans' || rawLang === 'cmncbs'
          ? 'zh-Hans'
          : null;

  const qBook = params.get('book')?.trim();
  const qCh = Math.floor(Number(params.get('ch') || 1));
  const qV = Math.floor(Number(params.get('v') || 0));
  const qVe = Math.floor(Number(params.get('ve') || 0));

  if (qBook) {
    const bookId = resolveBookSlug(qBook) || qBook.toUpperCase();
    const chapter = Number.isFinite(qCh) && qCh >= 1 ? qCh : 1;
    const verse = Number.isFinite(qV) && qV >= 1 ? qV : null;
    const verseEnd = verse && Number.isFinite(qVe) && qVe >= verse ? qVe : verse;
    return { bookId, chapter, verse, verseEnd, planId, topicSlug: qTopic, institutesRef: qInst, playRequested, langParam };
  }

  const segments = (pathname || '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);

  if (segments.length >= 2 && segments[0].toLowerCase() === 'institutes') {
    const book = Number(segments[1]);
    const chapter = segments[2] ? Number(segments[2]) : 1;
    const section = segments[3] ? Number(segments[3]) : null;
    if (book >= 1 && book <= 4 && chapter >= 1 && chapter <= 25) {
      return {
        bookId: null,
        chapter: null,
        verse: null,
        verseEnd: null,
        planId: null,
        topicSlug: null,
        institutesRef: { book, chapter, section: section && section >= 1 ? section : null },
        playRequested,
        langParam,
      };
    }
  }

  if (segments.length === 2 && segments[0].toLowerCase() === 'topic') {
    const slug = decodeURIComponent(segments[1]).trim().toLowerCase();
    if (slug) {
      return { bookId: null, chapter: null, verse: null, verseEnd: null, planId: null, topicSlug: slug, institutesRef: null, playRequested, langParam };
    }
  }

  if (segments.length >= 2) {
    const bookId = resolveBookSlug(segments[0]);
    const chNum = Math.floor(Number(segments[1]));
    if (bookId && Number.isFinite(chNum) && chNum >= 1) {
      let verse = Number.isFinite(qV) && qV >= 1 ? qV : null;
      let verseEnd = verse && Number.isFinite(qVe) && qVe >= verse ? qVe : verse;
      if (segments[2]) {
        const m = /^(\d+)(?:-(\d+))?$/.exec(segments[2]);
        if (m) {
          verse = Number(m[1]);
          verseEnd = m[2] ? Math.max(verse, Number(m[2])) : verse;
        }
      }
      return { bookId, chapter: chNum, verse, verseEnd, planId, topicSlug: qTopic, institutesRef: qInst, playRequested, langParam };
    }
  }

  return { bookId: null, chapter: null, verse: null, verseEnd: null, planId, topicSlug: qTopic, institutesRef: qInst, playRequested, langParam };
}

export function buildChapterPath({
  bookId,
  chapter,
  verse,
  verseEnd,
  play,
  planId,
  lang,
}: {
  bookId: string;
  chapter: number;
  verse?: number | null;
  verseEnd?: number | null;
  play?: boolean;
  planId?: string | null;
  lang?: 'en' | 'zh-Hant' | 'zh-Hans' | null;
}): string {
  const path = `/${encodeURIComponent(bookId.toUpperCase())}/${Math.max(1, Math.floor(chapter))}`;
  const sp = new URLSearchParams();
  if (verse && verse >= 1) {
    sp.set('v', String(Math.floor(verse)));
    if (verseEnd && verseEnd > verse) {
      sp.set('ve', String(Math.floor(verseEnd)));
    }
  }
  if (play) sp.set('play', '1');
  if (planId) sp.set('plan', planId);
  if (lang === 'en') sp.set('lang', 'en');
  else if (lang === 'zh-Hant') sp.set('lang', 'zh-Hant');
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}

export function buildShareUrl(
  origin: string,
  opts: Parameters<typeof buildChapterPath>[0],
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}${buildChapterPath(opts)}`;
}
