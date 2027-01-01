/**
 * Bilingual CJK + English tokenizer for SQLite FTS5.
 * Because Chinese has no spaces, standard FTS5 treats whole clauses as single tokens.
 * Indexing overlapping CJK bigrams + unigrams alongside lowercase English words gives
 * instant, exact substring recall for Simplified, Traditional, CUV, and English queries.
 */

const CJK_RUN_RE = /[\u3400-\u9FFF\uF900-\uFAFF]+/g;
const LATIN_WORD_RE = /[A-Za-z0-9']+/g;

/**
 * Produces space-separated tokens suitable for inserting into an FTS5 column.
 */
export function tokenizeForIndex(text) {
  if (!text) return '';
  const tokens = [];

  for (const match of text.matchAll(CJK_RUN_RE)) {
    const run = match[0];
    for (let i = 0; i < run.length; i++) {
      tokens.push(run[i]);
      if (i + 1 < run.length) {
        tokens.push(run.slice(i, i + 2));
      }
    }
  }

  for (const match of text.matchAll(LATIN_WORD_RE)) {
    const word = match[0].toLowerCase().replace(/^'+|'+$/g, '');
    if (word.length > 0) tokens.push(word);
  }

  return tokens.join(' ');
}

/**
 * Builds an FTS5 MATCH expression for a user query (Chinese, English, or mixed).
 */
export function buildFtsQuery(query) {
  if (!query || !query.trim()) return '';
  const terms = [];

  for (const match of query.matchAll(CJK_RUN_RE)) {
    const run = match[0];
    if (run.length === 1) {
      terms.push(`"${run}"`);
    } else {
      for (let i = 0; i < run.length - 1; i++) {
        terms.push(`"${run.slice(i, i + 2)}"`);
      }
    }
  }

  // Split on apostrophes/punctuation (unicode61 indexes "don’t" as "don" + "t", "God’s" as "god" + "s")
  for (const match of query.matchAll(/[A-Za-z0-9]+/g)) {
    const word = match[0].toLowerCase();
    if (word.length >= 2) {
      terms.push(`${word}*`);
    } else if (word.length === 1) {
      terms.push(`"${word}"`);
    }
  }

  if (terms.length === 0) return '';
  // Deduplicate while preserving order
  return [...new Set(terms)].join(' AND ');
}
