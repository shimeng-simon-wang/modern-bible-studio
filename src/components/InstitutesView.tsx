import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchInstitutesChapter, fetchInstitutesList } from '../lib/api';
import type { UiCopy, UiLocale } from '../lib/i18n';
import type {
  InstitutesBookSummary,
  InstitutesChapterDetail,
  InstitutesDisplayMode,
  InstitutesRefTarget,
  InstitutesStats,
} from '../lib/types';

interface InstitutesViewProps {
  initialRef?: InstitutesRefTarget | null;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  onJumpToScripture: (bookId: string, chapter: number, verse: number) => void;
}

const MODE_STORAGE_KEY = 'mbs_institutes_view_mode';

function loadSavedMode(): InstitutesDisplayMode {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === 'digest' || raw === 'zh' || raw === 'bilingual' || raw === 'en') return raw;
  } catch {
    // ignore storage failures
  }
  return 'digest';
}

/**
 * Heirloom reader & 4-Book / 80-Chapter navigator for John Calvin's
 * *Institutes of the Christian Religion* (1559 Edition / Beveridge 1845, Public Domain).
 * Supports Chinese Digests, Unabridged Chinese Translation, Paragraph-Aligned Bilingual,
 * and 1845 English Original with 1-tap Scripture jump pills.
 */
export function InstitutesView({
  initialRef,
  uiLocale,
  uiCopy,
  onJumpToScripture,
}: InstitutesViewProps) {
  const [books, setBooks] = useState<InstitutesBookSummary[]>([]);
  const [stats, setStats] = useState<InstitutesStats | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [activeBook, setActiveBook] = useState<number>(initialRef?.book || 1);
  const [filterText, setFilterText] = useState('');

  const [selectedRef, setSelectedRef] = useState<InstitutesRefTarget | null>(initialRef || null);
  const [detail, setDetail] = useState<InstitutesChapterDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [displayMode, setDisplayMode] = useState<InstitutesDisplayMode>(() => loadSavedMode());
  const [shareCopied, setShareCopied] = useState(false);
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initialRef) {
      setActiveBook(initialRef.book);
      setSelectedRef(initialRef);
    }
  }, [initialRef]);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    fetchInstitutesList()
      .then((res) => {
        if (cancelled) return;
        setBooks(res.books || []);
        setStats(res.stats || null);
        setListError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setListError(err instanceof Error ? err.message : '加载《基督教要义》目录失败');
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedRef) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    setShareCopied(false);
    fetchInstitutesChapter(selectedRef.book, selectedRef.chapter)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        // If user has no full ZH translation yet on this chapter and mode is 'zh', show digest gracefully
        if (!res.hasZhTranslation && displayMode === 'zh') {
          setDisplayMode('digest');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setDetailError(err instanceof Error ? err.message : '加载《基督教要义》章节失败');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRef?.book, selectedRef?.chapter]);

  // Smoothly scroll to target section when jumped from a Bible verse cross-link or search hit
  useEffect(() => {
    if (!detail || !selectedRef?.section) return;
    const el = document.getElementById(`inst-sec-${detail.book}-${detail.chapter}-${selectedRef.section}`);
    if (el) {
      requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }, [detail, selectedRef?.section]);

  useEffect(
    () => () => {
      if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    },
    [],
  );

  const handleChangeMode = (next: InstitutesDisplayMode) => {
    setDisplayMode(next);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleShareChapter = async (ch: InstitutesChapterDetail) => {
    if (typeof window === 'undefined') return;
    const secPart = selectedRef?.section ? `.${selectedRef.section}` : '';
    const url = `${window.location.origin}/?institutes=${ch.book}.${ch.chapter}${secPart}`;
    const refTag = `${ch.roman}.${ch.chapter}${secPart}`;
    const title = `《基督教要义》${refTag} · ${ch.titleZh || ch.titleEn} | ${uiCopy.brandName}`;
    const quote = ch.chapterDigest?.key_quote_zh ? `\n「${ch.chapterDigest.key_quote_zh}」` : '';
    const text = `【加尔文《基督教要义》${refTag}】${ch.titleZh || ch.titleEn}${quote}\n📘 ${uiCopy.brandName}：${url}`;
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

  const currentBookObj = useMemo(
    () => books.find((b) => b.book === activeBook) || books[0] || null,
    [books, activeBook],
  );

  const filteredChapters = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return currentBookObj?.chapters || [];
    return books.flatMap((b) =>
      b.chapters.filter(
        (c) =>
          (c.titleZh || '').toLowerCase().includes(q) ||
          c.titleEn.toLowerCase().includes(q) ||
          (c.summaryZh || '').toLowerCase().includes(q) ||
          (c.keyQuoteZh || '').toLowerCase().includes(q) ||
          `${c.book}.${c.chapter}`.includes(q) ||
          `${c.roman.toLowerCase()}.${c.chapter}`.includes(q),
      ),
    );
  }, [books, currentBookObj, filterText]);

  // ── Chapter Reader View ───────────────────────────────────────────────────
  if (selectedRef) {
    const effectiveMode: InstitutesDisplayMode =
      !detail?.hasZhTranslation && displayMode === 'zh' ? 'digest' : displayMode;

    return (
      <div className="inst-reader-wrap" data-testid="institutes-detail-view">
        <div className="topics-detail-topbar">
          <button
            type="button"
            className="nav-pill"
            onClick={() => setSelectedRef(null)}
            data-testid="institutes-back-btn"
          >
            ← {uiLocale === 'en' ? 'All 4 Books' : '返回卷章目录'}
          </button>
          <div className="inst-nav-actions">
            {detail?.prev && (
              <button
                type="button"
                className="micro-btn"
                onClick={() => setSelectedRef({ book: detail.prev!.book, chapter: detail.prev!.chapter, section: null })}
                data-testid="institutes-prev-btn"
              >
                ‹ {detail.prev.roman}.{detail.prev.chapter}
              </button>
            )}
            {detail?.next && (
              <button
                type="button"
                className="micro-btn"
                onClick={() => setSelectedRef({ book: detail.next!.book, chapter: detail.next!.chapter, section: null })}
                data-testid="institutes-next-btn"
              >
                {detail.next.roman}.{detail.next.chapter} ›
              </button>
            )}
            {detail && (
              <button
                type="button"
                className="nav-pill"
                onClick={() => handleShareChapter(detail)}
                data-testid="institutes-share-btn"
              >
                {shareCopied ? uiCopy.copiedLink : uiLocale === 'en' ? '↗ Share' : '↗ 分享本章'}
              </button>
            )}
          </div>
        </div>

        {detailLoading && (
          <p className="sheet-muted-note">
            {uiLocale === 'en' ? 'Loading Institutes chapter…' : '正在加载《基督教要义》章节…'}
          </p>
        )}
        {detailError && <p className="sheet-muted-note">{detailError}</p>}

        {detail && !detailLoading && (
          <>
            <header className="inst-hero-card">
              <div className="topic-hero-meta">
                <span className="bridge-tag">
                  📘 {detail.bookTitleZh} · 第 {detail.chapter} 章 ({detail.roman}.{detail.chapter})
                </span>
                <span className="calvin-entry-count">{detail.sections.length} 节</span>
                {detail.hasZhTranslation && <span className="bridge-tag inst-zh-ready-tag">中文全译</span>}
              </div>
              <h3 className="inst-chapter-title" lang="zh-Hans">
                {detail.titleZh || detail.titleEn}
              </h3>
              <p className="inst-chapter-title-en" lang="en">
                Book {detail.roman}, Chapter {detail.chapter}: {detail.titleEn}
              </p>

              {detail.chapterDigest && (
                <div className="calvin-digest-box inst-chapter-digest">
                  <div className="calvin-digest-label">
                    {uiLocale === 'en' ? 'Chapter Summary' : '本章精要'}
                  </div>
                  <p className="sheet-clarity-zh" lang="zh-Hans">
                    {detail.chapterDigest.summary_zh}
                  </p>
                  {detail.chapterDigest.key_quote_zh && (
                    <blockquote className="calvin-digest-quote" lang="zh-Hans">
                      “{detail.chapterDigest.key_quote_zh}”
                    </blockquote>
                  )}
                  {detail.chapterDigest.modern_en && (
                    <p className="sheet-clarity-en" lang="en">
                      {detail.chapterDigest.modern_en}
                    </p>
                  )}
                </div>
              )}

              <div className="inst-mode-bar">
                <div className="segmented inst-mode-segmented" role="group" aria-label="基督教要义阅读视图">
                  <button
                    type="button"
                    aria-pressed={effectiveMode === 'digest'}
                    onClick={() => handleChangeMode('digest')}
                    data-testid="inst-mode-digest"
                  >
                    中文精要
                  </button>
                  {detail.hasZhTranslation && (
                    <button
                      type="button"
                      aria-pressed={effectiveMode === 'zh'}
                      onClick={() => handleChangeMode('zh')}
                      data-testid="inst-mode-zh"
                    >
                      中文全译
                    </button>
                  )}
                  <button
                    type="button"
                    aria-pressed={effectiveMode === 'bilingual'}
                    onClick={() => handleChangeMode('bilingual')}
                    data-testid="inst-mode-bilingual"
                  >
                    {detail.hasZhTranslation ? '双语全译' : '精要 + 原文'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={effectiveMode === 'en'}
                    onClick={() => handleChangeMode('en')}
                    data-testid="inst-mode-en"
                  >
                    英文原文
                  </button>
                </div>
              </div>

              {detail.sections.length > 1 && (
                <div className="inst-sec-jump-strip" aria-label="快速跳转小节">
                  {detail.sections.map((s) => (
                    <button
                      key={s.section}
                      type="button"
                      className={`micro-btn inst-sec-chip ${selectedRef.section === s.section ? 'is-active' : ''}`}
                      onClick={() => {
                        setSelectedRef({ book: detail.book, chapter: detail.chapter, section: s.section });
                        const el = document.getElementById(`inst-sec-${detail.book}-${detail.chapter}-${s.section}`);
                        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                    >
                      §{s.section}
                    </button>
                  ))}
                </div>
              )}
            </header>

            <div className="inst-sections-list">
              {detail.sections.map((sec) => {
                const isTarget = selectedRef.section === sec.section;
                const hasZhParas = Boolean(sec.paragraphsZh && sec.paragraphsZh.length === sec.paragraphsEn.length);
                return (
                  <article
                    key={sec.section}
                    id={`inst-sec-${detail.book}-${detail.chapter}-${sec.section}`}
                    className={`inst-section-card ${isTarget ? 'is-target-section' : ''}`}
                    data-testid={`inst-section-${sec.section}`}
                  >
                    <header className="inst-section-head">
                      <span className="calvin-range-pill">
                        {detail.roman}.{detail.chapter}.{sec.section}
                      </span>
                      <div className="inst-section-titles">
                        {sec.headingZh && (
                          <h4 className="inst-sec-heading-zh" lang="zh-Hans">
                            {sec.headingZh}
                          </h4>
                        )}
                        {sec.headingEn && (
                          <p className="inst-sec-heading-en" lang="en">
                            {sec.headingEn}
                          </p>
                        )}
                      </div>
                    </header>

                    {sec.digest && (effectiveMode === 'digest' || (!hasZhParas && effectiveMode === 'bilingual')) && (
                      <div className="calvin-digest-box inst-sec-digest">
                        <p className="sheet-clarity-zh" lang="zh-Hans">
                          {sec.digest.summary_zh}
                        </p>
                        {sec.digest.key_quote_zh && (
                          <blockquote className="calvin-digest-quote" lang="zh-Hans">
                            “{sec.digest.key_quote_zh}”
                          </blockquote>
                        )}
                        {sec.digest.modern_en && (
                          <p className="sheet-clarity-en" lang="en">
                            {sec.digest.modern_en}
                          </p>
                        )}
                      </div>
                    )}

                    {effectiveMode === 'digest' && (
                      <details className="calvin-more-details">
                        <summary className="calvin-more-summary">
                          {hasZhParas ? '展开本节中文全译与英文原文' : '展开本节 1845 英文原文'}（{sec.paragraphsEn.length} 段）
                        </summary>
                        <div className="calvin-more-body inst-prose-stack">
                          {hasZhParas &&
                            sec.paragraphsZh!.map((p, idx) => (
                              <p key={`dz-${idx}`} className="inst-para-zh" lang="zh-Hans">
                                {p}
                              </p>
                            ))}
                          {sec.paragraphsEn.map((p, idx) => (
                            <p key={`de-${idx}`} className="inst-para-en" lang="en">
                              {p}
                            </p>
                          ))}
                        </div>
                      </details>
                    )}

                    {effectiveMode === 'zh' && hasZhParas && (
                      <div className="inst-prose-stack">
                        {sec.paragraphsZh!.map((p, idx) => (
                          <p key={idx} className="inst-para-zh" lang="zh-Hans">
                            {p}
                          </p>
                        ))}
                      </div>
                    )}

                    {effectiveMode === 'bilingual' && (
                      <div className="inst-prose-stack">
                        {sec.paragraphsEn.map((pEn, idx) => (
                          <div key={idx} className="inst-bilingual-pair">
                            {hasZhParas && (
                              <p className="inst-para-zh" lang="zh-Hans">
                                {sec.paragraphsZh![idx]}
                              </p>
                            )}
                            <p className="inst-para-en" lang="en">
                              {pEn}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {effectiveMode === 'en' && (
                      <div className="inst-prose-stack">
                        {sec.paragraphsEn.map((p, idx) => (
                          <p key={idx} className="inst-para-en" lang="en">
                            {p}
                          </p>
                        ))}
                      </div>
                    )}

                    {sec.scriptureRefs.length > 0 && (
                      <div className="calvin-cited-block">
                        <div className="verse-drawer-label">
                          {uiLocale === 'en' ? 'Scripture Cited by Calvin' : '本节引用经文（点击直达）'}
                        </div>
                        <div className="tsk-pills-row">
                          {sec.scriptureRefs.slice(0, 12).map((ref, idx) => (
                            <button
                              key={`${ref.bookId}-${ref.chapter}-${ref.verse}-${idx}`}
                              type="button"
                              className="tsk-ref-pill"
                              onClick={() => onJumpToScripture(ref.bookId, ref.chapter, ref.verse)}
                              data-testid={`inst-scripture-ref-${ref.bookId}-${ref.chapter}-${ref.verse}`}
                            >
                              {ref.label} ↗
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  // ── 4-Book / 80-Chapter Catalog View ──────────────────────────────────────
  return (
    <div className="inst-catalog-wrap" data-testid="institutes-catalog-view">
      <div className="inst-catalog-intro">
        <div>
          <strong>约翰·加尔文《基督教要义》（1559 终版）</strong>
          <span className="inst-catalog-meta">
            {stats
              ? `四卷 ${stats.chapters} 章 · ${stats.sections.toLocaleString()} 节 · ${stats.scriptureRefs.toLocaleString()} 处圣经双向索引${stats.zhTranslatedChapters > 0 ? ` · ${stats.zhTranslatedChapters}/${stats.chapters} 章中文全译` : ''}`
              : '公版离线神学经典 · 圣经双向互联'}
          </span>
        </div>
      </div>

      <div className="topics-filter-bar">
        <div className="topics-cluster-pills" role="group" aria-label="基督教要义四卷切换">
          {books.map((b) => (
            <button
              key={b.book}
              type="button"
              className={`micro-btn ${activeBook === b.book && !filterText.trim() ? 'is-active' : ''}`}
              aria-pressed={activeBook === b.book && !filterText.trim()}
              onClick={() => {
                setActiveBook(b.book);
                setFilterText('');
              }}
              data-testid={`inst-book-tab-${b.book}`}
            >
              卷{b.roman} · {b.book === 1 ? '造物主' : b.book === 2 ? '救赎主' : b.book === 3 ? '圣灵与恩典' : '教会与圣礼'} ({b.chapterCount})
            </button>
          ))}
        </div>

        <input
          type="search"
          className="topics-search-input"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder={uiLocale === 'en' ? 'Filter 80 chapters (e.g. Trinity, 3.11, prayer)…' : '筛选 80 章：三位一体 · 因信称义 · 3.11 · 祷告…'}
          aria-label="Filter Institutes chapters"
          data-testid="institutes-filter-input"
        />
      </div>

      {listLoading && <p className="sheet-muted-note">正在加载《基督教要义》目录…</p>}
      {listError && <p className="sheet-muted-note">{listError}</p>}

      {!listLoading && currentBookObj && !filterText.trim() && (
        <div className="calvin-digest-box inst-book-overview">
          <div className="calvin-digest-label">
            📘 {currentBookObj.titleZh} · {currentBookObj.titleEn}
          </div>
          <p className="sheet-clarity-zh" lang="zh-Hans">
            {currentBookObj.summaryZh || currentBookObj.subtitleZh}
          </p>
          {currentBookObj.keyQuoteZh && (
            <blockquote className="calvin-digest-quote" lang="zh-Hans">
              “{currentBookObj.keyQuoteZh}”
            </blockquote>
          )}
        </div>
      )}

      {!listLoading && (
        <div className="inst-chapter-grid">
          {filteredChapters.map((ch) => (
            <button
              key={`${ch.book}.${ch.chapter}`}
              type="button"
              className="inst-chapter-card"
              onClick={() => setSelectedRef({ book: ch.book, chapter: ch.chapter, section: null })}
              data-testid={`inst-chapter-card-${ch.book}-${ch.chapter}`}
            >
              <div className="inst-chapter-card-top">
                <span className="calvin-range-pill">
                  {ch.roman}.{ch.chapter}
                </span>
                <span className="inst-chapter-badges">
                  <span className="plan-count-pill">{ch.sectionCount} 节</span>
                  {ch.hasZhTranslation ? (
                    <span className="bridge-tag inst-zh-ready-tag">中文全译</span>
                  ) : ch.summaryZh ? (
                    <span className="bridge-tag">中文精要</span>
                  ) : null}
                </span>
              </div>
              <strong className="inst-card-title-zh" lang="zh-Hans">
                {ch.titleZh || ch.titleEn}
              </strong>
              <span className="inst-card-title-en" lang="en">
                {ch.titleEn}
              </span>
              {ch.keyQuoteZh && (
                <span className="topic-card-quote" lang="zh-Hans">
                  “{ch.keyQuoteZh}”
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
