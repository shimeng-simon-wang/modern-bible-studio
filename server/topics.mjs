/**
 * Offline Bible + John Calvin Topical Digests Store (`data/topics.json`).
 *
 * Hydrates each curated topic's passage arc directly from `bible.db` (Contemporary Chinese,
 * Traditional Chinese, and BSB English text) and `calvin.db` (exact verse-level Calvin digest
 * when available, falling back cleanly to the chapter-level Calvin digest), with <1 ms latency
 * and $0 runtime API cost.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_TOPICS_PATH = path.resolve(__dirname, '..', 'data', 'topics.json');

export const TOPIC_CLUSTERS = [
  { id: 'life', labelZh: '生命与心灵', labelZhHant: '生命與心靈', labelEn: 'Life & Heart', icon: '🌿' },
  { id: 'faith', labelZh: '核心信仰', labelZhHant: '核心信仰', labelEn: 'Core Faith', icon: '✝' },
  { id: 'discipleship', labelZh: '门徒与教会', labelZhHant: '門徒與教會', labelEn: 'Discipleship & Church', icon: '🧭' },
  { id: 'story', labelZh: '圣经大叙事', labelZhHant: '聖經大敘事', labelEn: 'Biblical Arc', icon: '📜' },
];

export class TopicsStore {
  constructor(bibleStore, calvinStore, filePath = DEFAULT_TOPICS_PATH) {
    this.bibleStore = bibleStore;
    this.calvinStore = calvinStore;
    this.filePath = filePath;
    this.topics = [];
    this.bySlug = new Map();
    this._hydratedCache = new Map();
    this._bookMap = new Map((bibleStore?.listBooks?.() || []).map((b) => [b.id, b]));

    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.topics) ? parsed.topics : [];
        for (const item of list) {
          if (!item?.slug || !item?.title_zh) continue;
          this.topics.push(item);
          this.bySlug.set(item.slug, item);
        }
      } catch (err) {
        console.warn(`[topics] Failed to load ${filePath}: ${err.message}`);
      }
    }
  }

  getStats() {
    const passages = this.topics.reduce((sum, t) => sum + (Array.isArray(t.passages) ? t.passages.length : 0), 0);
    return {
      count: this.topics.length,
      clusters: TOPIC_CLUSTERS.length,
      passages,
    };
  }

  getTopicMeta(slug) {
    const t = this.bySlug.get(String(slug || '').trim());
    if (!t) return null;
    return {
      slug: t.slug,
      cluster: t.cluster,
      icon: t.icon,
      titleZh: t.title_zh,
      titleEn: t.title_en,
      taglineZh: t.tagline_zh,
      taglineEn: t.tagline_en,
      calvinQuoteZh: t.calvin_quote_zh,
    };
  }

  listTopics() {
    return {
      clusters: TOPIC_CLUSTERS,
      topics: this.topics.map((t) => {
        const passages = Array.isArray(t.passages) ? t.passages : [];
        const calvinCount = passages.filter((p) =>
          this.calvinStore?.hasChapter?.(p.bookId, p.chapter),
        ).length;
        return {
          slug: t.slug,
          cluster: t.cluster,
          icon: t.icon || '📖',
          title_zh: t.title_zh,
          title_en: t.title_en,
          tagline_zh: t.tagline_zh,
          tagline_en: t.tagline_en,
          keywords: t.keywords || [],
          calvin_quote_zh: t.calvin_quote_zh || '',
          passageCount: passages.length,
          calvinPassageCount: calvinCount,
        };
      }),
    };
  }

  getTopic(slug) {
    const cleanSlug = String(slug || '').trim();
    if (!cleanSlug || !this.bySlug.has(cleanSlug)) return null;
    if (this._hydratedCache.has(cleanSlug)) return this._hydratedCache.get(cleanSlug);

    const raw = this.bySlug.get(cleanSlug);
    const hydratedPassages = (raw.passages || []).map((p) => {
      const bookId = String(p.bookId || '').toUpperCase();
      const chapter = Number(p.chapter || 1);
      const verse = Number(p.verse || 1);
      const verseEnd = Number(p.verseEnd || verse);
      const book = this._bookMap.get(bookId);

      // Pull exact verse slice from bible.db
      let cmncbs = '';
      let cmncbt = '';
      let bsb = '';
      try {
        const chData = this.bibleStore?.getChapter?.(bookId, chapter);
        if (chData?.verses) {
          const matched = chData.verses.filter((v) => v.verseEnd >= verse && v.verseStart <= verseEnd);
          cmncbs = matched.map((v) => v.cmncbs).filter(Boolean).join(' ');
          cmncbt = matched.map((v) => v.cmncbt).filter(Boolean).join(' ');
          bsb = matched.map((v) => v.bsb).filter(Boolean).join(' ');
        }
      } catch {
        // graceful fallback
      }

      // Pull exact verse-level Calvin digest first, else fall back to chapter-level Calvin digest
      const hasCalvin = Boolean(this.calvinStore?.hasChapter?.(bookId, chapter));
      let calvinDigest = null;
      let calvinDigestLevel = null;
      if (hasCalvin) {
        const verseDigest = this.calvinStore?.getDigest?.(bookId, chapter, verse);
        if (verseDigest) {
          calvinDigest = verseDigest;
          calvinDigestLevel = 'verse';
        } else {
          const chDigest = this.calvinStore?.getChapterPreview?.(bookId, chapter);
          if (chDigest) {
            calvinDigest = chDigest;
            calvinDigestLevel = 'chapter';
          }
        }
      }

      return {
        bookId,
        bookNameZhHans: book?.name_zh_hans || bookId,
        bookNameZhHant: book?.name_zh_hant || book?.name_zh_hans || bookId,
        bookNameEn: book?.name_en || bookId,
        chapter,
        verse,
        verseEnd,
        role_zh: p.role_zh || '',
        role_en: p.role_en || '',
        note_zh: p.note_zh || '',
        note_en: p.note_en || '',
        cmncbs,
        cmncbt,
        bsb,
        hasCalvinCommentary: hasCalvin,
        calvinDigestLevel,
        calvinDigest,
      };
    });

    const clusterMeta = TOPIC_CLUSTERS.find((c) => c.id === raw.cluster) || TOPIC_CLUSTERS[0];
    const hydrated = {
      slug: raw.slug,
      cluster: raw.cluster,
      clusterLabelZh: clusterMeta.labelZh,
      clusterLabelZhHant: clusterMeta.labelZhHant,
      clusterLabelEn: clusterMeta.labelEn,
      icon: raw.icon || '📖',
      title_zh: raw.title_zh,
      title_en: raw.title_en,
      tagline_zh: raw.tagline_zh,
      tagline_en: raw.tagline_en,
      keywords: raw.keywords || [],
      bible_synthesis_zh: raw.bible_synthesis_zh,
      bible_synthesis_en: raw.bible_synthesis_en,
      calvin_synthesis_zh: raw.calvin_synthesis_zh,
      calvin_synthesis_en: raw.calvin_synthesis_en,
      calvin_quote_zh: raw.calvin_quote_zh || '',
      passages: hydratedPassages,
    };

    this._hydratedCache.set(cleanSlug, hydrated);
    return hydrated;
  }

  searchTopics(rawQuery, limit = 6) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return [];
    const scored = [];
    for (const t of this.topics) {
      let score = 0;
      if (t.title_zh.toLowerCase().includes(q) || t.title_en.toLowerCase().includes(q)) score += 10;
      if ((t.keywords || []).some((k) => k.toLowerCase().includes(q) || q.includes(k.toLowerCase()))) score += 8;
      if (t.tagline_zh.toLowerCase().includes(q) || t.tagline_en.toLowerCase().includes(q)) score += 5;
      if ((t.calvin_quote_zh || '').toLowerCase().includes(q)) score += 4;
      if ((t.bible_synthesis_zh || '').toLowerCase().includes(q) || (t.calvin_synthesis_zh || '').toLowerCase().includes(q)) score += 2;
      if (score > 0) scored.push({ score, t });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ t }) => ({
      slug: t.slug,
      cluster: t.cluster,
      icon: t.icon || '📖',
      title_zh: t.title_zh,
      title_en: t.title_en,
      tagline_zh: t.tagline_zh,
      tagline_en: t.tagline_en,
      calvin_quote_zh: t.calvin_quote_zh || '',
      passageCount: (t.passages || []).length,
    }));
  }
}
