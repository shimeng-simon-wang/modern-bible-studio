import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchTopicDetail, fetchTopics } from '../lib/api';
import type { UiCopy, UiLocale } from '../lib/i18n';
import type { TopicCluster, TopicDetail, TopicSummary, ZhScript } from '../lib/types';

interface TopicsViewProps {
  initialTopicSlug?: string | null;
  zhScript: ZhScript;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  onOpenPassage: (
    bookId: string,
    chapter: number,
    verse: number,
    openCalvinLevel?: 'verse' | 'chapter',
  ) => void;
}

/**
 * Curated Bible + John Calvin Topical Digests browser (4 thematic clusters, 32+ bilingual topics).
 * Clicking any topic loads live-hydrated Scripture verses + Calvin verse/chapter digests with
 * 1-tap jumps straight into the reader or Calvin Commentary sheet.
 */
export function TopicsView({
  initialTopicSlug,
  zhScript,
  uiLocale,
  uiCopy,
  onOpenPassage,
}: TopicsViewProps) {
  const [clusters, setClusters] = useState<TopicCluster[]>([]);
  const [topics, setTopics] = useState<TopicSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [activeCluster, setActiveCluster] = useState<string>('all');
  const [filterText, setFilterText] = useState('');

  const [selectedSlug, setSelectedSlug] = useState<string | null>(initialTopicSlug || null);
  const [detail, setDetail] = useState<TopicDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initialTopicSlug) {
      setSelectedSlug(initialTopicSlug);
    }
  }, [initialTopicSlug]);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    fetchTopics()
      .then((res) => {
        if (cancelled) return;
        setClusters(res.clusters || []);
        setTopics(res.topics || []);
        setListError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setListError(err instanceof Error ? err.message : '加载主题目录失败');
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedSlug) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    setShareCopied(false);
    fetchTopicDetail(selectedSlug)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) setDetailError(err instanceof Error ? err.message : '加载主题精要失败');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSlug]);

  useEffect(
    () => () => {
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    },
    [],
  );

  const filteredTopics = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return topics.filter((t) => {
      if (activeCluster !== 'all' && t.cluster !== activeCluster) return false;
      if (!q) return true;
      return (
        t.title_zh.toLowerCase().includes(q) ||
        t.title_en.toLowerCase().includes(q) ||
        t.tagline_zh.toLowerCase().includes(q) ||
        t.tagline_en.toLowerCase().includes(q) ||
        (t.calvin_quote_zh || '').toLowerCase().includes(q) ||
        (t.keywords || []).some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [topics, activeCluster, filterText]);

  const handleShareTopic = async (topic: TopicDetail) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/?topic=${encodeURIComponent(topic.slug)}`;
    const title = `${topic.title_zh} · ${topic.title_en} | ${uiCopy.brandName}`;
    const text = `【${topic.title_zh} · 圣经与加尔文主题精要】\n${topic.tagline_zh}${topic.calvin_quote_zh ? `\n「${topic.calvin_quote_zh}」` : ''}\n📖 ${uiCopy.brandName}：${url}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch {
        // fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareCopied(true);
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
      shareTimerRef.current = setTimeout(() => setShareCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  if (selectedSlug) {
    return (
      <div className="topics-detail-wrap" data-testid="topic-detail-view">
        <div className="topics-detail-topbar">
          <button
            type="button"
            className="nav-pill"
            onClick={() => setSelectedSlug(null)}
            data-testid="topic-back-btn"
          >
            ← {uiLocale === 'en' ? 'All topics' : '返回全部主题'}
          </button>
          {detail && (
            <button
              type="button"
              className="nav-pill"
              onClick={() => handleShareTopic(detail)}
              data-testid="topic-share-btn"
            >
              {shareCopied ? uiCopy.copiedLink : uiLocale === 'en' ? '↗ Share topic' : '↗ 分享本主题'}
            </button>
          )}
        </div>

        {detailLoading && (
          <p className="sheet-muted-note">
            {uiLocale === 'en' ? 'Loading Bible & Calvin topic digest…' : '正在加载圣经与加尔文主题精要…'}
          </p>
        )}
        {detailError && <p className="sheet-muted-note">{detailError}</p>}

        {detail && !detailLoading && (
          <>
            <header className="topic-hero-card">
              <div className="topic-hero-meta">
                <span className="bridge-tag">
                  {uiLocale === 'en'
                    ? detail.clusterLabelEn
                    : zhScript === 'cmncbt'
                      ? detail.clusterLabelZhHant
                      : detail.clusterLabelZh}
                </span>
                <span className="topic-count-note">
                  {detail.passages.length} {uiLocale === 'en' ? 'key passages' : '处核心经文'}
                </span>
              </div>
              <h3 className="topic-hero-title" data-testid="topic-detail-title">
                {detail.icon} {detail.title_zh}{' '}
                <span className="topic-hero-en">· {detail.title_en}</span>
              </h3>
              <p className="topic-hero-tagline">
                {uiLocale === 'en' ? detail.tagline_en : detail.tagline_zh}
              </p>
            </header>

            <section className="topic-synthesis-grid" aria-label="Biblical and Calvin syntheses">
              <div className="topic-synth-card">
                <div className="popover-label">📖 {uiLocale === 'en' ? 'Biblical Panorama' : '圣经全景精要'}</div>
                <p className="sheet-clarity-zh">{detail.bible_synthesis_zh}</p>
                <p className="sheet-clarity-en">{detail.bible_synthesis_en}</p>
              </div>

              <div className="calvin-digest-box topic-calvin-synth-card">
                <div className="calvin-digest-label">
                  📜 {uiLocale === 'en' ? "John Calvin's Core Insight" : '加尔文核心洞见'}
                </div>
                <p className="sheet-clarity-zh">{detail.calvin_synthesis_zh}</p>
                {detail.calvin_quote_zh && (
                  <blockquote className="calvin-digest-quote">“{detail.calvin_quote_zh}”</blockquote>
                )}
                <p className="sheet-clarity-en">{detail.calvin_synthesis_en}</p>
              </div>
            </section>

            <section className="topic-passages-section" aria-label="Key Scripture passages">
              <div className="popover-label">
                ✦ {uiLocale === 'en' ? 'Canonical Reading Path' : '精选经文脉络（点击直达经文与加尔文注释）'}
              </div>
              <div className="topic-passages-list">
                {detail.passages.map((p, idx) => {
                  const bookLabel = zhScript === 'cmncbt' ? p.bookNameZhHant : p.bookNameZhHans;
                  const refRange = p.verseEnd > p.verse ? `${p.chapter}:${p.verse}–${p.verseEnd}` : `${p.chapter}:${p.verse}`;
                  const zhText = zhScript === 'cmncbt' ? p.cmncbt : p.cmncbs;
                  return (
                    <article
                      key={`${p.bookId}-${p.chapter}-${p.verse}-${idx}`}
                      className="topic-passage-card"
                      data-testid={`topic-passage-${p.bookId}-${p.chapter}-${p.verse}`}
                    >
                      <div className="topic-passage-head">
                        <div className="topic-passage-ref-group">
                          <strong className="topic-passage-ref">
                            {bookLabel} {refRange}
                          </strong>
                          <span className="topic-passage-en-ref">{p.bookNameEn}</span>
                          {p.role_zh && (
                            <span className="bridge-tag">
                              {uiLocale === 'en' ? p.role_en || p.role_zh : p.role_zh}
                            </span>
                          )}
                        </div>
                        <div className="topic-passage-actions">
                          <button
                            type="button"
                            className="micro-btn"
                            onClick={() => onOpenPassage(p.bookId, p.chapter, p.verse)}
                            data-testid={`topic-jump-verse-${p.bookId}-${p.chapter}-${p.verse}`}
                          >
                            {uiLocale === 'en' ? 'Read ↗' : '读经 ↗'}
                          </button>
                          {p.hasCalvinCommentary && (
                            <button
                              type="button"
                              className="micro-btn clarity-pill"
                              onClick={() =>
                                onOpenPassage(
                                  p.bookId,
                                  p.chapter,
                                  p.verse,
                                  p.calvinDigestLevel === 'verse' ? 'verse' : 'chapter',
                                )
                              }
                              data-testid={`topic-jump-calvin-${p.bookId}-${p.chapter}-${p.verse}`}
                            >
                              📜 {uiLocale === 'en' ? 'Calvin →' : '加尔文 →'}
                            </button>
                          )}
                        </div>
                      </div>

                      {zhText && <p className="topic-passage-scripture-zh">{zhText}</p>}
                      {p.bsb && <p className="topic-passage-scripture-en">{p.bsb}</p>}

                      <p className="topic-passage-note">
                        <strong>{uiLocale === 'en' ? 'Why it matters: ' : '脉络要点：'}</strong>
                        {uiLocale === 'en' ? p.note_en || p.note_zh : p.note_zh}
                      </p>

                      {p.calvinDigest && (
                        <div className="topic-passage-calvin-box">
                          <span className="calvin-digest-label">
                            📜{' '}
                            {p.calvinDigestLevel === 'verse'
                              ? uiCopy.calvinVerseLevelTag
                              : uiCopy.calvinChapterLevelTag}
                          </span>
                          <p className="sheet-clarity-zh">
                            {p.calvinDigest.key_quote_zh || p.calvinDigest.summary_zh}
                          </p>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="topics-browser-wrap" data-testid="topics-browser-view">
      <div className="topics-controls">
        <div className="topics-cluster-pills" role="group" aria-label="Topic clusters">
          <button
            type="button"
            className={`nav-pill ${activeCluster === 'all' ? 'active-pill' : ''}`}
            aria-pressed={activeCluster === 'all'}
            onClick={() => setActiveCluster('all')}
            data-testid="topic-cluster-all"
          >
            {uiLocale === 'en' ? `All (${topics.length})` : `全部 (${topics.length})`}
          </button>
          {clusters.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`nav-pill ${activeCluster === c.id ? 'active-pill' : ''}`}
              aria-pressed={activeCluster === c.id}
              onClick={() => setActiveCluster(c.id)}
              data-testid={`topic-cluster-${c.id}`}
            >
              {c.icon} {uiLocale === 'en' ? c.labelEn : zhScript === 'cmncbt' ? c.labelZhHant : c.labelZh}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="book-filter-input topics-filter-input"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder={uiLocale === 'en' ? 'Filter topics (peace, faith, prayer…)' : '筛选主题：焦虑 · 称义 · 祷告 · 饶恕…'}
          aria-label="Filter topics"
          data-testid="topics-filter-input"
        />
      </div>

      {listLoading && (
        <p className="sheet-muted-note">
          {uiLocale === 'en' ? 'Loading curated topics…' : '正在加载圣经与加尔文主题精要…'}
        </p>
      )}
      {listError && <p className="sheet-muted-note">{listError}</p>}

      {!listLoading && !listError && filteredTopics.length === 0 && (
        <p className="sheet-muted-note">
          {uiLocale === 'en' ? 'No matching topics.' : '没有匹配的主题，试试更短的关键词。'}
        </p>
      )}

      {!listLoading && filteredTopics.length > 0 && (
        <div className="topics-cards-grid">
          {filteredTopics.map((t) => (
            <button
              key={t.slug}
              type="button"
              className="topic-grid-card"
              onClick={() => setSelectedSlug(t.slug)}
              data-testid={`topic-card-${t.slug}`}
            >
              <div className="topic-grid-card-top">
                <strong className="topic-grid-title">
                  {t.icon} {t.title_zh}
                </strong>
                <span className="plan-count-pill">{t.passageCount} 处</span>
              </div>
              <span className="topic-grid-en">{t.title_en}</span>
              <span className="topic-grid-tagline">{uiLocale === 'en' ? t.tagline_en : t.tagline_zh}</span>
              {t.calvin_quote_zh && (
                <span className="topic-grid-quote">“{t.calvin_quote_zh}”</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
