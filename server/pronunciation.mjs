/**
 * TTS-only Mandarin/Biblical pronunciation pre-processor.
 * Keeps displayed Scripture text 100% verbatim while fixing known TTS homophones
 * and polyphones (e.g., 拿俄米 -> 拿鹅米, 长老 -> 掌老) right before synthesis.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LEXICON_PATH = path.resolve(__dirname, '..', 'data', 'pronunciation_lexicon.json');

export function loadPronunciationLexicon(lexiconPath = DEFAULT_LEXICON_PATH) {
  if (!fs.existsSync(lexiconPath)) {
    return { version: 1, description: '', entries: [] };
  }
  return JSON.parse(fs.readFileSync(lexiconPath, 'utf8'));
}

export function savePronunciationLexicon(lexicon, lexiconPath = DEFAULT_LEXICON_PATH) {
  fs.mkdirSync(path.dirname(lexiconPath), { recursive: true });
  const tmpPath = `${lexiconPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(lexicon, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, lexiconPath);
}

export function upsertPronunciationEntry({ source, spoken, lang = 'zh', notes = '' }, lexiconPath = DEFAULT_LEXICON_PATH) {
  const cleanSource = String(source || '').trim();
  const cleanSpoken = String(spoken || '').trim();
  if (!cleanSource || !cleanSpoken) {
    throw new Error('Both source and spoken strings are required.');
  }
  if (cleanSource.length > 32 || cleanSpoken.length > 64) {
    throw new Error('Source must be ≤ 32 characters and spoken ≤ 64 characters.');
  }
  if (!['zh', 'zh-Hans', 'zh-Hant', 'en'].includes(lang)) {
    throw new Error(`Unsupported lexicon language '${String(lang)}'.`);
  }

  const lexicon = loadPronunciationLexicon(lexiconPath);
  const existingIdx = lexicon.entries.findIndex(
    (e) => e.source === cleanSource && (e.lang || 'zh') === lang,
  );
  const entry = {
    id:
      existingIdx >= 0
        ? lexicon.entries[existingIdx].id
        : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: cleanSource,
    spoken: cleanSpoken,
    lang,
    notes: String(notes || '').trim().slice(0, 200),
  };

  if (existingIdx >= 0) {
    lexicon.entries[existingIdx] = entry;
  } else {
    if (lexicon.entries.length >= 1000) {
      throw new Error('Lexicon is full (1000 entries max).');
    }
    lexicon.entries.push(entry);
  }
  savePronunciationLexicon(lexicon, lexiconPath);
  return { entry, lexicon };
}

export function deletePronunciationEntry(id, lexiconPath = DEFAULT_LEXICON_PATH) {
  const lexicon = loadPronunciationLexicon(lexiconPath);
  const before = lexicon.entries.length;
  lexicon.entries = lexicon.entries.filter((e) => e.id !== id);
  if (lexicon.entries.length !== before) {
    savePronunciationLexicon(lexicon, lexiconPath);
    return true;
  }
  return false;
}

/**
 * Applies longest-match-first TTS-only replacements for the requested language.
 * Never mutates the caller's original text.
 */
export function applyPronunciationLexicon(text, lang = 'zh', lexiconPath = DEFAULT_LEXICON_PATH) {
  if (!text) return { spokenText: '', appliedRules: [] };
  const lexicon = loadPronunciationLexicon(lexiconPath);

  const applicable = (lexicon.entries || [])
    .filter((e) => {
      if (!e.source || !e.spoken || e.source === e.spoken) return false;
      const ruleLang = e.lang || 'zh';
      if (lang === 'zh-Hant') return ruleLang === 'zh-Hant' || ruleLang === 'zh';
      if (lang === 'zh' || lang === 'zh-Hans') return ruleLang === 'zh' || ruleLang === 'zh-Hans';
      return ruleLang === lang;
    })
    .sort((a, b) => b.source.length - a.source.length);

  let spokenText = text;
  const appliedRules = [];

  for (const rule of applicable) {
    if (spokenText.includes(rule.source)) {
      spokenText = spokenText.split(rule.source).join(rule.spoken);
      appliedRules.push({ source: rule.source, spoken: rule.spoken, id: rule.id });
    }
  }

  return { spokenText, appliedRules };
}
