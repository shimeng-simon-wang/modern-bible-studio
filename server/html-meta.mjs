/**
 * Server-side dynamic Open Graph / Twitter / WeChat / iMessage metadata injector & clean URL parser.
 * Reads verse/chapter/plan metadata from in-process SQLite (<1 ms) so every shared link displays
 * the exact Scripture quote, chapter title, or musical drama badge instead of a generic shell.
 */

export const PLAN_META = {
  'ruth-musical': {
    titleZh: '路得记 · 4 日原声音乐之旅',
    titleEn: 'Ruth · 4-Day Musical Journey',
    descZh: '四天精读《路得记》，配原声多声部广播剧与吟唱，细味“慈爱 (hesed)”与近亲救赎。',
    descEn: 'Walk through all 4 chapters of Ruth with our studio musical audio-drama and bilingual clarity notes.',
    bookId: 'RUT',
    chapter: 1,
  },
  'luke-drama': {
    titleZh: '路加福音 1–10 · 原声广播剧精读',
    titleEn: 'Luke 1–10 · Studio Musical Drama',
    descZh: '聆听玛丽亚《尊主颂》、天使《荣耀颂》、登山平原宝训与耶稣喜乐颂赞。',
    descEn: 'Experience Luke 1–10 with full studio musical dramas, canticles, and clear modern translations.',
    bookId: 'LUK',
    chapter: 1,
  },
  'psalms-peace': {
    titleZh: '诗篇 · 7 日安息与信靠',
    titleEn: 'Psalms · 7 Days of Peace & Trust',
    descZh: '七篇经典诗篇中英双语精读与朗读，在忙碌与忧虑中重拾安息与信靠。',
    descEn: 'Seven classic Psalms side-by-side in modern Chinese & English for rest and steady trust.',
    bookId: 'PSA',
    chapter: 23,
  },
  'gospel-core': {
    titleZh: '10 日福音核心脉络',
    titleEn: '10-Day Heart of the Gospel',
    descZh: '十章串起旧约创造、受苦仆人、约翰福音与罗马书，快速把握整本圣经的核心福音信息。',
    descEn: 'Ten landmark chapters tracing creation, promise, the incarnation, grace, and life in the Spirit.',
    bookId: 'GEN',
    chapter: 1,
  },
  'modern-clarity': {
    titleZh: '7 日现代译文亮点导览',
    titleEn: '7-Day CUV-to-Modern Clarity Tour',
    descZh: '精选七章最能体会《当代译本》+ BSB 较 1919 和合本豁然开朗之处的经典经文。',
    descEn: 'Seven chapters where Contemporary Chinese + BSB illuminate classic 1919 CUV idioms with fresh clarity.',
    bookId: 'PSA',
    chapter: 23,
  },
};

export function escapeHtmlAttr(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtmlText(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncateText(text, maxLen = 190) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Resolves a URL book slug (e.g. "RUT", "ruth", "1co", "1-corinthians", "psalms") to a USFM book ID.
 */
export function buildBookSlugIndex(books) {
  const map = new Map();
  for (const b of books) {
    const id = String(b.id).toUpperCase();
    map.set(id.toLowerCase(), id);
    const enSlug = String(b.name_en || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
    if (enSlug) map.set(enSlug, id);
    const enDashed = String(b.name_en || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (enDashed) map.set(enDashed, id);
  }
  // Common singular/plural aliases
  if (map.has('psalms')) map.set('psalm', map.get('psalms'));
  if (map.has('songofsolomon')) {
    map.set('song', map.get('songofsolomon'));
    map.set('songofsongs', map.get('songofsolomon'));
  }
  return map;
}

function parseInstitutesParam(raw) {
  const m = /^([1-4])[./-](\d{1,2})(?:[./-](\d{1,2}))?$/.exec(String(raw || '').trim());
  if (!m) return null;
  const book = Number(m[1]);
  const chapter = Number(m[2]);
  const section = m[3] ? Number(m[3]) : null;
  if (book < 1 || book > 4 || chapter < 1 || chapter > 25) return null;
  return { book, chapter, section };
}

/**
 * Parses either clean paths (`/RUT/1`, `/ruth/1/16`, `/john/3/16-17`, `/topic/slug`, `/institutes/3/11`)
 * or query params (`?book=RUT&ch=1&v=16&ve=17&plan=...&topic=...&institutes=3.11`).
 */
export function parseShareRoute(pathname, searchParams, bookSlugMap) {
  const planId = String(searchParams.get('plan') || '').trim();
  const qTopic = String(searchParams.get('topic') || '').trim();
  const qInst = parseInstitutesParam(searchParams.get('institutes'));
  const qBook = String(searchParams.get('book') || '').trim();
  const qCh = Number(searchParams.get('ch') || 0);
  const qV = Number(searchParams.get('v') || 0);
  const qVe = Number(searchParams.get('ve') || 0);

  if (qBook) {
    const resolved = bookSlugMap.get(qBook.toLowerCase()) || bookSlugMap.get(qBook.toLowerCase().replace(/[^a-z0-9]+/g, ''));
    if (resolved) {
      const chapter = Number.isFinite(qCh) && qCh >= 1 ? Math.floor(qCh) : 1;
      const verseStart = Number.isFinite(qV) && qV >= 1 ? Math.floor(qV) : null;
      const verseEnd = verseStart && Number.isFinite(qVe) && qVe >= verseStart ? Math.floor(qVe) : verseStart;
      return { bookId: resolved, chapter, verseStart, verseEnd, planId: planId || null, topicSlug: qTopic || null, institutesRef: qInst };
    }
  }

  const segments = String(pathname || '/')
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
        verseStart: null,
        verseEnd: null,
        planId: null,
        topicSlug: null,
        institutesRef: { book, chapter, section: section && section >= 1 ? section : null },
      };
    }
  }

  if (segments.length === 2 && segments[0].toLowerCase() === 'topic') {
    const slug = decodeURIComponent(segments[1]).trim().toLowerCase();
    if (slug) {
      return { bookId: null, chapter: null, verseStart: null, verseEnd: null, planId: null, topicSlug: slug, institutesRef: null };
    }
  }

  if (segments.length >= 2) {
    const rawSlug = decodeURIComponent(segments[0]).toLowerCase();
    const resolved = bookSlugMap.get(rawSlug) || bookSlugMap.get(rawSlug.replace(/[^a-z0-9]+/g, ''));
    const chNum = Math.floor(Number(segments[1]));
    if (resolved && Number.isFinite(chNum) && chNum >= 1) {
      let verseStart = Number.isFinite(qV) && qV >= 1 ? Math.floor(qV) : null;
      let verseEnd = verseStart && Number.isFinite(qVe) && qVe >= verseStart ? Math.floor(qVe) : verseStart;
      if (segments[2]) {
        const rangeMatch = /^(\d+)(?:-(\d+))?$/.exec(segments[2]);
        if (rangeMatch) {
          verseStart = Number(rangeMatch[1]);
          verseEnd = rangeMatch[2] ? Math.max(verseStart, Number(rangeMatch[2])) : verseStart;
        }
      }
      return { bookId: resolved, chapter: chNum, verseStart, verseEnd, planId: planId || null, topicSlug: qTopic || null, institutesRef: qInst };
    }
  }

  if (qInst) {
    return { bookId: null, chapter: null, verseStart: null, verseEnd: null, planId: null, topicSlug: null, institutesRef: qInst };
  }

  if (qTopic) {
    return { bookId: null, chapter: null, verseStart: null, verseEnd: null, planId: null, topicSlug: qTopic.toLowerCase(), institutesRef: null };
  }

  if (planId && PLAN_META[planId]) {
    return { bookId: null, chapter: null, verseStart: null, verseEnd: null, planId, topicSlug: null, institutesRef: null };
  }

  return { bookId: null, chapter: null, verseStart: null, verseEnd: null, planId: null, topicSlug: null, institutesRef: null };
}

export function resolvePublicOrigin(req, env = process.env) {
  if (env.PUBLIC_ORIGIN) {
    return String(env.PUBLIC_ORIGIN).replace(/\/+$/, '');
  }
  const host = req?.get?.('x-forwarded-host') || req?.get?.('host') || '';
  if (host) {
    const proto = (req?.get?.('x-forwarded-proto') || req?.protocol || 'https').split(',')[0].trim();
    const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
    return `${safeProto}://${host}`;
  }
  return 'https://joyful-reader.cloud.run';
}

export function buildPageMeta({ req, store, bookSlugMap, getChapterStudioAudio, topicsStore, institutesStore }) {
  const origin = resolvePublicOrigin(req);
  const ogImage = `${origin}/og-card.png`;
  const urlObj = new URL(req.originalUrl || '/', origin);
  const parsed = parseShareRoute(urlObj.pathname, urlObj.searchParams, bookSlugMap);
  const langParam = String(urlObj.searchParams.get('lang') || urlObj.searchParams.get('ui') || '').toLowerCase();
  const preferHant = langParam === 'zh-hant' || langParam === 'hant' || langParam === 'cmncbt';
  const preferEn = langParam === 'en';

  // Default homepage metadata
  let title = '悦读圣经 · Joyful Reader';
  let description =
    '中英现代圣经并排精读（当代译本 + Berean Standard Bible），收录全本 66 卷双语导读、48 卷加尔文圣经注释、《基督教要义》、路得记与路加福音原声音乐剧及离线灵修笔记。';
  let canonicalUrl = `${origin}/`;
  let ogUrl = `${origin}/`;

  const instMeta =
    parsed.institutesRef && !parsed.bookId
      ? institutesStore?.getChapterMeta?.(parsed.institutesRef.book, parsed.institutesRef.chapter)
      : null;
  const topicMeta = parsed.topicSlug && !parsed.bookId ? topicsStore?.getTopicMeta?.(parsed.topicSlug) : null;

  if (instMeta) {
    const secSuffix = parsed.institutesRef.section ? `.${parsed.institutesRef.section}` : '';
    const refTag = `${instMeta.roman}.${instMeta.chapter}${secSuffix}`;
    title = preferEn
      ? `Institutes ${refTag}: ${instMeta.titleEn} | Joyful Reader`
      : `基督教要义 ${refTag} · ${instMeta.titleZh || instMeta.titleEn} | 悦读圣经`;
    description = preferEn
      ? truncateText(instMeta.modernEn || instMeta.titleEn, 190)
      : truncateText(
          `${instMeta.summaryZh || instMeta.titleEn}${instMeta.keyQuoteZh ? ` ——「${instMeta.keyQuoteZh}」` : ''}`,
          190,
        );
    canonicalUrl = `${origin}/?institutes=${instMeta.book}.${instMeta.chapter}${secSuffix}`;
    ogUrl = canonicalUrl;
  } else if (topicMeta) {
    title = preferEn
      ? `${topicMeta.titleEn} · Bible & Calvin Topic Digest | Joyful Reader`
      : `${topicMeta.titleZh} · 圣经与加尔文主题精要 | 悦读圣经`;
    description = preferEn
      ? `${topicMeta.taglineEn}`
      : truncateText(`${topicMeta.taglineZh}${topicMeta.calvinQuoteZh ? ` ——「${topicMeta.calvinQuoteZh}」` : ''}`, 190);
    canonicalUrl = `${origin}/?topic=${encodeURIComponent(topicMeta.slug)}`;
    ogUrl = canonicalUrl;
  } else if (parsed.planId && PLAN_META[parsed.planId] && !parsed.bookId) {
    const plan = PLAN_META[parsed.planId];
    title = preferEn
      ? `${plan.titleEn} | Joyful Reader`
      : `${plan.titleZh} · ${plan.titleEn} | 悦读圣经`;
    description = preferEn ? plan.descEn : `${plan.descZh} ${plan.descEn}`;
    canonicalUrl = `${origin}/?plan=${encodeURIComponent(parsed.planId)}`;
    ogUrl = canonicalUrl;
  } else if (parsed.bookId && parsed.chapter) {
    const chapterData = store.getChapter(parsed.bookId, parsed.chapter);
    if (chapterData) {
      const bookZh = preferHant ? chapterData.book.name_zh_hant : chapterData.book.name_zh_hans;
      const bookEn = chapterData.book.name_en;
      const studio = getChapterStudioAudio ? getChapterStudioAudio(chapterData.book.id, chapterData.chapter) : null;
      const hasStudio = Boolean(studio?.zh || studio?.en);
      canonicalUrl = `${origin}/${chapterData.book.id}/${chapterData.chapter}`;
      ogUrl = canonicalUrl;

      if (parsed.verseStart) {
        const end = parsed.verseEnd || parsed.verseStart;
        const matched = chapterData.verses.filter(
          (v) => v.verseEnd >= parsed.verseStart && v.verseStart <= end,
        );
        if (matched.length > 0) {
          const rangeLabel =
            matched.length > 1
              ? `${matched[0].verseStart}–${matched[matched.length - 1].verseEnd}`
              : matched[0].verseLabel;
          const zhJoined = matched
            .map((v) => (preferHant ? v.cmncbt : v.cmncbs))
            .filter(Boolean)
            .join(' ');
          const enJoined = matched
            .map((v) => v.bsb)
            .filter(Boolean)
            .join(' ');
          title = preferEn
            ? `${bookEn} ${chapterData.chapter}:${rangeLabel} · ${bookZh} | Joyful Reader`
            : `${bookZh} ${chapterData.chapter}:${rangeLabel} · ${bookEn} ${chapterData.chapter}:${rangeLabel} | 悦读圣经`;
          description = preferEn
            ? truncateText(`“${enJoined}” — ${zhJoined}`, 210)
            : truncateText(`“${zhJoined}” — ${enJoined}`, 210);
          ogUrl =
            end > parsed.verseStart
              ? `${canonicalUrl}?v=${parsed.verseStart}&ve=${end}`
              : `${canonicalUrl}?v=${parsed.verseStart}`;
        }
      }

      if (title === '悦读圣经 · Joyful Reader') {
        const dramaTagZh = hasStudio ? ' · 原声音乐剧' : '';
        const dramaTagEn = hasStudio ? ' · Studio Musical Drama' : '';
        title = preferEn
          ? `${bookEn} ${chapterData.chapter}${dramaTagEn} | Joyful Reader`
          : `${bookZh} 第${chapterData.chapter}章${dramaTagZh} · ${bookEn} ${chapterData.chapter} | 悦读圣经`;
        const summaryZh = chapterData.curatedSummary?.summary_zh || '';
        const summaryEn = chapterData.curatedSummary?.summary_en || '';
        const openingZh = chapterData.verses[0]?.[preferHant ? 'cmncbt' : 'cmncbs'] || '';
        const openingEn = chapterData.verses[0]?.bsb || '';
        description = preferEn
          ? truncateText(summaryEn || openingEn || description, 200)
          : truncateText(
              summaryZh
                ? `${summaryZh}${summaryEn ? ` · ${summaryEn}` : ''}`
                : `${openingZh}${openingEn ? ` — ${openingEn}` : ''}`,
              200,
            );
      }
    }
  }

  return {
    title,
    description,
    ogTitle: title,
    ogDescription: description,
    ogUrl,
    ogImage,
    canonicalUrl,
  };
}

/**
 * Injects dynamic title, Open Graph, Twitter Card, and canonical tags into the built index.html template.
 */
export function injectHtmlMeta(templateHtml, meta) {
  let html = String(templateHtml);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(meta.title)}</title>`);

  const replaceMeta = (attrName, attrVal, content) => {
    const escaped = escapeHtmlAttr(content);
    const re = new RegExp(
      `<meta\\s+[^>]*${attrName}=["']${attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>`,
      'i',
    );
    const tag = `<meta ${attrName}="${attrVal}" content="${escaped}" />`;
    if (re.test(html)) {
      html = html.replace(re, tag);
    } else {
      html = html.replace(/<\/head>/i, `    ${tag}\n  </head>`);
    }
  };

  replaceMeta('name', 'description', meta.description);
  replaceMeta('property', 'og:title', meta.ogTitle);
  replaceMeta('property', 'og:description', meta.ogDescription);
  replaceMeta('property', 'og:url', meta.ogUrl);
  replaceMeta('property', 'og:image', meta.ogImage);
  replaceMeta('property', 'og:image:width', '1200');
  replaceMeta('property', 'og:image:height', '630');
  replaceMeta('name', 'twitter:title', meta.ogTitle);
  replaceMeta('name', 'twitter:description', meta.ogDescription);
  replaceMeta('name', 'twitter:image', meta.ogImage);

  const canonicalTag = `<link rel="canonical" href="${escapeHtmlAttr(meta.canonicalUrl)}" />`;
  if (/<link\s+[^>]*rel=["']canonical["'][^>]*>/i.test(html)) {
    html = html.replace(/<link\s+[^>]*rel=["']canonical["'][^>]*>/i, canonicalTag);
  } else {
    html = html.replace(/<\/head>/i, `    ${canonicalTag}\n  </head>`);
  }

  return html;
}
