/**
 * Bilingual Bible reference parser supporting English, Simplified Chinese,
 * and Traditional Chinese book names and abbreviations.
 * Examples: "约3:16", "約翰福音 3：16-18", "路得记2", "Rom 8:28", "psa 23:1-6", "林前13:4".
 */

const BOOK_ALIASES = [
  ['GEN', ['genesis', 'gen', 'ge', 'gn', '创世记', '創世記', '创', '創']],
  ['EXO', ['exodus', 'exo', 'exod', 'ex', '出埃及记', '出埃及記', '出']],
  ['LEV', ['leviticus', 'lev', 'le', 'lv', '利未记', '利未記', '利']],
  ['NUM', ['numbers', 'num', 'nu', 'nm', '民数记', '民數記', '民']],
  ['DEU', ['deuteronomy', 'deu', 'deut', 'dt', '申命记', '申命記', '申']],
  ['JOS', ['joshua', 'jos', 'josh', '约书亚记', '約書亞記', '书', '書']],
  ['JDG', ['judges', 'jdg', 'judg', '士师记', '士師記', '士']],
  ['RUT', ['ruth', 'rut', 'ru', '路得记', '路得記', '路得', '得']],
  ['1SA', ['1 samuel', '1samuel', '1sam', '1sa', '撒母耳记上', '撒母耳記上', '撒上']],
  ['2SA', ['2 samuel', '2samuel', '2sam', '2sa', '撒母耳记下', '撒母耳記下', '撒下']],
  ['1KI', ['1 kings', '1kings', '1ki', '1kgs', '列王纪上', '列王紀上', '王上']],
  ['2KI', ['2 kings', '2kings', '2ki', '2kgs', '列王纪下', '列王紀下', '王下']],
  ['1CH', ['1 chronicles', '1chronicles', '1chr', '1ch', '历代志上', '歷代志上', '代上']],
  ['2CH', ['2 chronicles', '2chronicles', '2chr', '2ch', '历代志下', '歷代志下', '代下']],
  ['EZR', ['ezra', 'ezr', '以斯拉记', '以斯拉記', '拉']],
  ['NEH', ['nehemiah', 'neh', 'ne', '尼希米记', '尼希米記', '尼']],
  ['EST', ['esther', 'est', 'es', '以斯帖记', '以斯帖記', '斯']],
  ['JOB', ['job', 'jb', '约伯记', '約伯記', '伯']],
  ['PSA', ['psalms', 'psalm', 'psa', 'ps', '诗篇', '詩篇', '诗', '詩']],
  ['PRO', ['proverbs', 'pro', 'prov', 'pr', '箴言', '箴']],
  ['ECC', ['ecclesiastes', 'ecc', 'eccl', 'ec', '传道书', '傳道書', '传', '傳']],
  ['SNG', ['song of solomon', 'song of songs', 'sng', 'song', 'sos', '雅歌', '歌']],
  ['ISA', ['isaiah', 'isa', 'is', '以赛亚书', '以賽亞書', '赛', '賽']],
  ['JER', ['jeremiah', 'jer', 'je', '耶利米书', '耶利米書', '耶']],
  ['LAM', ['lamentations', 'lam', 'la', '耶利米哀歌', '哀']],
  ['EZK', ['ezekiel', 'ezk', 'ezek', 'eze', '以西结书', '以西結書', '结', '結']],
  ['DAN', ['daniel', 'dan', 'da', '但以理书', '但以理書', '但']],
  ['HOS', ['hosea', 'hos', 'ho', '何西阿书', '何西阿書', '何']],
  ['JOL', ['joel', 'jol', 'jl', '约珥书', '約珥書', '珥']],
  ['AMO', ['amos', 'amo', 'am', '阿摩司书', '阿摩司書', '摩']],
  ['OBA', ['obadiah', 'oba', 'ob', '俄巴底亚书', '俄巴底亞書', '俄']],
  ['JON', ['jonah', 'jon', '约拿书', '約拿書', '拿']],
  ['MIC', ['micah', 'mic', '弥迦书', '彌迦書', '弥', '彌']],
  ['NAM', ['nahum', 'nam', 'nah', '那鸿书', '那鴻書', '鸿', '鴻']],
  ['HAB', ['habakkuk', 'hab', '哈巴谷书', '哈巴谷書', '哈']],
  ['ZEP', ['zephaniah', 'zep', 'zeph', '西番雅书', '西番雅書', '番']],
  ['HAG', ['haggai', 'hag', '哈该书', '哈該書', '该', '該']],
  ['ZEC', ['zechariah', 'zec', 'zech', '撒迦利亚书', '撒迦利亞書', '亚', '亞']],
  ['MAL', ['malachi', 'mal', '玛拉基书', '瑪拉基書', '玛', '瑪']],
  ['MAT', ['matthew', 'mat', 'matt', 'mt', '马太福音', '馬太福音', '太']],
  ['MRK', ['mark', 'mrk', 'mk', '马可福音', '馬可福音', '可']],
  ['LUK', ['luke', 'luk', 'lk', '路加福音', '路']],
  ['JHN', ['john', 'jhn', 'jn', '约翰福音', '約翰福音', '约翰', '約翰', '约', '約']],
  ['ACT', ['acts', 'act', 'ac', '使徒行传', '使徒行傳', '徒']],
  ['ROM', ['romans', 'rom', 'ro', 'rm', '罗马书', '羅馬書', '罗', '羅']],
  ['1CO', ['1 corinthians', '1corinthians', '1cor', '1co', '哥林多前书', '哥林多前書', '林前']],
  ['2CO', ['2 corinthians', '2corinthians', '2cor', '2co', '哥林多后书', '哥林多後書', '林后', '林後']],
  ['GAL', ['galatians', 'gal', 'ga', '加拉太书', '加拉太書', '加']],
  ['EPH', ['ephesians', 'eph', '以弗所书', '以弗所書', '弗']],
  ['PHP', ['philippians', 'php', 'phil', '腓立比书', '腓立比書', '腓']],
  ['COL', ['colossians', 'col', '歌罗西书', '歌羅西書', '西']],
  ['1TH', ['1 thessalonians', '1thessalonians', '1thess', '1th', '帖撒罗尼迦前书', '帖撒羅尼迦前書', '帖前']],
  ['2TH', ['2 thessalonians', '2thessalonians', '2thess', '2th', '帖撒罗尼迦后书', '帖撒羅尼迦後書', '帖后', '帖後']],
  ['1TI', ['1 timothy', '1timothy', '1tim', '1ti', '提摩太前书', '提摩太前書', '提前']],
  ['2TI', ['2 timothy', '2timothy', '2tim', '2ti', '提摩太后书', '提摩太後書', '提后', '提後']],
  ['TIT', ['titus', 'tit', '提多书', '提多書', '多']],
  ['PHM', ['philemon', 'phm', 'phlm', '腓利门书', '腓利門書', '门', '門']],
  ['HEB', ['hebrews', 'heb', '希伯来书', '希伯來書', '来', '來']],
  ['JAS', ['james', 'jas', 'jam', 'jm', '雅各书', '雅各書', '雅']],
  ['1PE', ['1 peter', '1peter', '1pet', '1pe', '彼得前书', '彼得前書', '彼前']],
  ['2PE', ['2 peter', '2peter', '2pet', '2pe', '彼得后书', '彼得後書', '彼后', '彼後']],
  ['1JN', ['1 john', '1john', '1jn', '1jhn', '约翰一书', '約翰一書', '约一', '約一', '约壹', '約壹']],
  ['2JN', ['2 john', '2john', '2jn', '2jhn', '约翰二书', '約翰二書', '约二', '約二', '约贰', '約貳']],
  ['3JN', ['3 john', '3john', '3jn', '3jhn', '约翰三书', '約翰三書', '约三', '約三', '约叁', '約叁']],
  ['JUD', ['jude', 'jud', '犹大书', '猶大書', '犹', '猶']],
  ['REV', ['revelation', 'rev', 're', '启示录', '啟示錄', '启', '啟']],
];

// Sort longest alias first so "约翰一书" matches before "约翰" / "约"
const ALIAS_ENTRIES = BOOK_ALIASES
  .flatMap(([bookId, aliases]) => aliases.map((alias) => ({ bookId, alias })))
  .sort((a, b) => b.alias.length - a.alias.length);

/**
 * Parses a Bible reference string into { bookId, chapter, verseStart, verseEnd } or null.
 */
export function parseBibleReference(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null;
  const normalized = rawInput
    .trim()
    .replace(/：/g, ':')
    .replace(/[－—–~～]/g, '-')
    .replace(/第/g, '')
    .replace(/章/g, ':')
    .replace(/篇/g, '')
    .replace(/节|節/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*:\s*$/, '')
    // "1 Cor 13:4" / "1 Jn 1:9" -> "1cor 13:4" / "1jn 1:9"
    .replace(/^([1-3])\s+(?=[a-z])/i, '$1');

  const lower = normalized.toLowerCase();

  for (const { bookId, alias } of ALIAS_ENTRIES) {
    if (!lower.startsWith(alias)) continue;
    const rest = normalized.slice(alias.length).trim();

    // Ensure Latin alias boundary (e.g., "ro" should not match "rock")
    if (/^[a-z0-9 ]+$/.test(alias) && rest.length > 0 && /^[a-z]/i.test(rest)) {
      continue;
    }

    if (!rest) {
      // Bare book name -> chapter 1, but only for unambiguous aliases (avoid "is" -> Isaiah, "来" -> Hebrews)
      const isLatin = /^[a-z0-9 ]+$/.test(alias);
      if (isLatin ? alias.replace(/[^a-z]/g, '').length < 3 : alias.length < 2) return null;
      return { bookId, chapter: 1, verseStart: null, verseEnd: null };
    }

    const m = rest.match(/^(\d+)(?:\s*[:.\s]\s*(\d+)(?:\s*-\s*(\d+))?)?$/);
    if (!m) continue;

    const chapter = Number(m[1]);
    if (chapter < 1 || chapter > 150) continue;
    const verseStart = m[2] ? Number(m[2]) : null;
    const verseEnd = m[3] ? Number(m[3]) : verseStart;
    return { bookId, chapter, verseStart, verseEnd };
  }

  return null;
}
