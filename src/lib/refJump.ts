/**
 * Lightweight client-side parser for Treasury of Scripture Knowledge (TSK)
 * cross-reference strings into clickable Bible jump links across all 66 books.
 * Calibrated directly against the exact TSK abbreviations stored in `data/bible.db`
 * (e.g., `Jud` -> JDG Judges, `Jude` -> JUD Jude, `Lu` -> LUK, `Joh` -> JHN, `Mr` -> MRK, `De` -> DEU, `So` -> SNG).
 */

export interface ParsedTskRef {
  label: string;
  bookId: string;
  chapter: number;
  verseStart: number;
}

const BOOK_ABBREV_TO_ID: Record<string, string> = {
  gen: 'GEN', ge: 'GEN', gn: 'GEN', genesis: 'GEN',
  exod: 'EXO', exo: 'EXO', ex: 'EXO', exodus: 'EXO',
  lev: 'LEV', le: 'LEV', lv: 'LEV', leviticus: 'LEV',
  num: 'NUM', nu: 'NUM', nm: 'NUM', numbers: 'NUM',
  deut: 'DEU', deu: 'DEU', de: 'DEU', dt: 'DEU', deuteronomy: 'DEU',
  josh: 'JOS', jos: 'JOS', joshua: 'JOS',
  judg: 'JDG', jdg: 'JDG', jud: 'JDG', jg: 'JDG', judges: 'JDG',
  ruth: 'RUT', rut: 'RUT', ru: 'RUT',
  '1sam': '1SA', '1sa': '1SA', '1sm': '1SA', '1samuel': '1SA',
  '2sam': '2SA', '2sa': '2SA', '2sm': '2SA', '2samuel': '2SA',
  '1kgs': '1KI', '1ki': '1KI', '1kg': '1KI', '1kings': '1KI',
  '2kgs': '2KI', '2ki': '2KI', '2kg': '2KI', '2kings': '2KI',
  '1chr': '1CH', '1ch': '1CH', '1chron': '1CH', '1chronicles': '1CH',
  '2chr': '2CH', '2ch': '2CH', '2chron': '2CH', '2chronicles': '2CH',
  ezra: 'EZR', ezr: 'EZR',
  neh: 'NEH', ne: 'NEH', nehemiah: 'NEH',
  esth: 'EST', est: 'EST', es: 'EST', esther: 'EST',
  job: 'JOB', jb: 'JOB',
  ps: 'PSA', psa: 'PSA', pss: 'PSA', psalm: 'PSA', psalms: 'PSA',
  prov: 'PRO', pro: 'PRO', pr: 'PRO', proverbs: 'PRO',
  eccl: 'ECC', ecc: 'ECC', ec: 'ECC', ecclesiastes: 'ECC',
  song: 'SNG', sng: 'SNG', sos: 'SNG', so: 'SNG', cant: 'SNG',
  isa: 'ISA', isaiah: 'ISA',
  jer: 'JER', je: 'JER', jr: 'JER', jeremiah: 'JER',
  lam: 'LAM', la: 'LAM', lamentations: 'LAM',
  ezek: 'EZK', ezk: 'EZK', eze: 'EZK', ezekiel: 'EZK',
  dan: 'DAN', da: 'DAN', dn: 'DAN', daniel: 'DAN',
  hos: 'HOS', ho: 'HOS', hosea: 'HOS',
  joel: 'JOL', jol: 'JOL', joe: 'JOL', jl: 'JOL',
  amos: 'AMO', amo: 'AMO', am: 'AMO',
  obad: 'OBA', oba: 'OBA', ob: 'OBA', obadiah: 'OBA',
  jonah: 'JON', jon: 'JON', jnh: 'JON',
  mic: 'MIC', mi: 'MIC', micah: 'MIC',
  nah: 'NAM', nam: 'NAM', na: 'NAM', nahum: 'NAM',
  hab: 'HAB', habakkuk: 'HAB',
  zeph: 'ZEP', zep: 'ZEP', zephaniah: 'ZEP',
  hag: 'HAG', hg: 'HAG', haggai: 'HAG',
  zech: 'ZEC', zec: 'ZEC', zechariah: 'ZEC',
  mal: 'MAL', malachi: 'MAL',
  matt: 'MAT', mat: 'MAT', mt: 'MAT', matthew: 'MAT',
  mark: 'MRK', mrk: 'MRK', mr: 'MRK', mk: 'MRK',
  luke: 'LUK', luk: 'LUK', lu: 'LUK', lk: 'LUK',
  john: 'JHN', jhn: 'JHN', joh: 'JHN', jn: 'JHN',
  acts: 'ACT', act: 'ACT', ac: 'ACT',
  rom: 'ROM', ro: 'ROM', romans: 'ROM',
  '1cor': '1CO', '1co': '1CO', '1corinthians': '1CO',
  '2cor': '2CO', '2co': '2CO', '2corinthians': '2CO',
  gal: 'GAL', ga: 'GAL', galatians: 'GAL',
  eph: 'EPH', ephesians: 'EPH',
  phil: 'PHP', php: 'PHP', philippians: 'PHP',
  col: 'COL', colossians: 'COL',
  '1thess': '1TH', '1th': '1TH', '1thes': '1TH', '1thessalonians': '1TH',
  '2thess': '2TH', '2th': '2TH', '2thes': '2TH', '2thessalonians': '2TH',
  '1tim': '1TI', '1ti': '1TI', '1timothy': '1TI',
  '2tim': '2TI', '2ti': '2TI', '2timothy': '2TI',
  titus: 'TIT', tit: 'TIT',
  phlm: 'PHM', phm: 'PHM', philem: 'PHM', philemon: 'PHM',
  heb: 'HEB', hebrews: 'HEB',
  jas: 'JAS', jam: 'JAS', james: 'JAS',
  '1pet': '1PE', '1pe': '1PE', '1pt': '1PE', '1peter': '1PE',
  '2pet': '2PE', '2pe': '2PE', '2pt': '2PE', '2peter': '2PE',
  '1john': '1JN', '1jn': '1JN', '1jo': '1JN',
  '2john': '2JN', '2jn': '2JN', '2jo': '2JN',
  '3john': '3JN', '3jn': '3JN', '3jo': '3JN',
  jude: 'JUD',
  rev: 'REV', re: 'REV', revelation: 'REV',
};

// Require Title-Cased book token (or numbered book like 1Sa / 2Co) so prose words like "is 3:1" or "so 2:1" never false-match
const REF_PATTERN = /\b((?:[1-3]\s*)?[A-Z][A-Za-z]{1,14})\.?\s+(\d{1,3}):(\d{1,3})(?:[-–]\d{1,3})?\b/g;

export function parseTskReferences(tskText: string, maxItems = 18): ParsedTskRef[] {
  if (!tskText) return [];
  const results: ParsedTskRef[] = [];
  const seen = new Set<string>();

  REF_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = REF_PATTERN.exec(tskText)) !== null) {
    const rawBook = match[1].replace(/\s+/g, '').toLowerCase();
    const bookId = BOOK_ABBREV_TO_ID[rawBook];
    if (!bookId) continue;

    const chapter = Number.parseInt(match[2], 10);
    const verseStart = Number.parseInt(match[3], 10);
    if (!Number.isFinite(chapter) || chapter < 1 || !Number.isFinite(verseStart) || verseStart < 1) {
      continue;
    }

    const dedupeKey = `${bookId}:${chapter}:${verseStart}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      label: match[0].replace(/\s+/g, ' ').trim(),
      bookId,
      chapter,
      verseStart,
    });

    if (results.length >= maxItems) break;
  }

  return results;
}
