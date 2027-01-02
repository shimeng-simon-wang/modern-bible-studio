import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { isMobileViewport, MOBILE_MAX } from '../lib/breakpoints';
import { computeBibleProgress, makeChapterKey, type RecentChapterEntry } from '../lib/studyStorage';
import type { BookListItem, ZhScript } from '../lib/types';

interface BookDrawerProps {
  open: boolean;
  books: BookListItem[];
  currentBookId: string;
  currentChapter: number;
  zhScript: ZhScript;
  recentChapters: RecentChapterEntry[];
  visitedChapters: Set<string>;
  onSelect: (bookId: string, chapter: number) => void;
  onClose: () => void;
}

const FEATURED_FALLBACK = new Set(['RUT', 'LUK', 'JHN', 'ROM', 'PSA', 'GEN', 'MAT', 'PRO']);

/**
 * 2-tap Book & Chapter picker:
 *  - One scrollable list with sticky section headers: 最近阅读 · 精选 · 旧约 · 新约
 *  - Desktop (> 720 px): split pane with the selected book's chapter grid always visible on the right
 *  - Mobile (<= 720 px): tapping a book expands its chapter grid inline directly below the tile (2 taps total)
 *  - Visited chapters display a subtle dot
 */
export function BookDrawer({
  open,
  books,
  currentBookId,
  currentChapter,
  zhScript,
  recentChapters,
  visitedChapters,
  onSelect,
  onClose,
}: BookDrawerProps) {
  const titleId = useId();
  const searchInputId = useId();
  const chaptersScrollRef = useRef<HTMLDivElement>(null);

  const [selectedBookId, setSelectedBookId] = useState(currentBookId);
  const [expandedMobileKey, setExpandedMobileKey] = useState<string | null>(null);
  const [bookQuery, setBookQuery] = useState('');
  const [isMobile, setIsMobile] = useState(() => isMobileViewport());

  useEffect(() => {
    setSelectedBookId(currentBookId);
  }, [currentBookId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${MOBILE_MAX}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const { ref: dialogRef, dialogProps } = useModalDialog(open, onClose, {
    onOpen: () => {
      setSelectedBookId(currentBookId);
      setExpandedMobileKey(null);
      setBookQuery('');
    },
    afterOpen: () => {
      requestAnimationFrame(() => {
        const currentBtn = chaptersScrollRef.current?.querySelector<HTMLElement>('.chapter-btn.is-current');
        if (currentBtn) {
          currentBtn.scrollIntoView({ block: 'nearest' });
        } else if (chaptersScrollRef.current) {
          chaptersScrollRef.current.scrollTop = 0;
        }
      });
    },
  });

  const isFeaturedBook = (b: BookListItem) =>
    typeof b.is_featured === 'boolean' ? b.is_featured : FEATURED_FALLBACK.has(b.id);

  const featuredBooks = useMemo(() => books.filter(isFeaturedBook), [books]);
  const otBooks = useMemo(() => books.filter((b) => b.testament === 'OT'), [books]);
  const ntBooks = useMemo(() => books.filter((b) => b.testament === 'NT'), [books]);
  const bibleProgress = useMemo(
    () => computeBibleProgress(books, visitedChapters),
    [books, visitedChapters],
  );

  const trimmedQuery = bookQuery.trim().toLowerCase();
  const filteredBooks = useMemo(() => {
    if (!trimmedQuery) return null;
    return books.filter(
      (b) =>
        b.name_zh_hans.toLowerCase().includes(trimmedQuery) ||
        b.name_zh_hant.toLowerCase().includes(trimmedQuery) ||
        b.name_en.toLowerCase().includes(trimmedQuery) ||
        b.id.toLowerCase().includes(trimmedQuery),
    );
  }, [books, trimmedQuery]);

  const activeBook = books.find((b) => b.id === selectedBookId) || books[0];
  const bookLabelZh = (b: BookListItem) => (zhScript === 'cmncbt' ? b.name_zh_hant : b.name_zh_hans);
  const activeBookZh = activeBook ? bookLabelZh(activeBook) : '';

  const chooseChapter = (bookId: string, ch: number) => {
    onSelect(bookId, ch);
    dialogRef.current?.close();
  };

  const handleTapBook = (bookId: string, sectionKey: string) => {
    setSelectedBookId(bookId);
    if (isMobile) {
      const mobileKey = `${sectionKey}:${bookId}`;
      setExpandedMobileKey((prev) => (prev === mobileKey ? null : mobileKey));
      return;
    }
    requestAnimationFrame(() => {
      if (!chaptersScrollRef.current) return;
      if (bookId === currentBookId) {
        const currentBtn = chaptersScrollRef.current.querySelector<HTMLElement>('.chapter-btn.is-current');
        if (currentBtn) {
          currentBtn.scrollIntoView({ block: 'nearest' });
          return;
        }
      }
      chaptersScrollRef.current.scrollTop = 0;
    });
  };

  const renderChapterGrid = (book: BookListItem) => (
    <div className="chapter-grid">
      {Array.from({ length: book.chapter_count }, (_, i) => i + 1).map((ch) => {
        const hasStudio = Boolean(book.studioChapters?.includes(ch));
        const isCurrent = book.id === currentBookId && ch === currentChapter;
        const isVisited = visitedChapters.has(makeChapterKey(book.id, ch));
        return (
          <button
            key={ch}
            type="button"
            className={`chapter-btn ${isCurrent ? 'is-current' : ''} ${hasStudio ? 'has-studio-audio' : ''} ${isVisited ? 'is-visited' : ''}`}
            onClick={() => chooseChapter(book.id, ch)}
            aria-label={hasStudio ? `第 ${ch} 章（含原声广播剧）` : `第 ${ch} 章`}
            data-visited={isVisited ? 'true' : undefined}
            data-testid={`chapter-btn-${book.id}-${ch}`}
          >
            <span>{ch}</span>
            {hasStudio && (
              <span
                className="chapter-studio-note"
                aria-hidden="true"
                data-testid={`chapter-studio-dot-${book.id}-${ch}`}
              >
                ♪
              </span>
            )}
            {isVisited && !isCurrent && <span className="chapter-visited-dot" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );

  const renderBookRow = (b: BookListItem, sectionKey: 'featured' | 'ot' | 'nt' | 'search') => {
    const nameZh = bookLabelZh(b);
    const studioCount = b.studioChapters?.length || 0;
    const isCanonical = sectionKey !== 'featured';
    const mobileKey = `${sectionKey}:${b.id}`;
    const isExpandedMobile = isMobile && expandedMobileKey === mobileKey;
    const isSelectedDesktop = !isMobile && b.id === selectedBookId;

    return (
      <div
        key={mobileKey}
        className={`book-accordion-item ${isExpandedMobile ? 'is-expanded' : ''}`}
      >
        <button
          type="button"
          className={`book-tile ${isSelectedDesktop || isExpandedMobile ? 'is-current' : ''} ${b.has_curated_intro ? 'is-pilot' : ''}`}
          aria-pressed={!isMobile ? isSelectedDesktop : undefined}
          aria-expanded={isMobile ? isExpandedMobile : undefined}
          onClick={() => handleTapBook(b.id, sectionKey)}
          data-testid={isCanonical ? `book-tile-${b.id}` : `featured-book-tile-${b.id}`}
        >
          <div className="book-tile-top">
            <strong className="book-tile-name">{nameZh}</strong>
            {studioCount > 0 ? (
              <span
                className="studio-pill-mini"
                data-testid={isCanonical ? `book-studio-badge-${b.id}` : undefined}
                title={`${studioCount} 章有原声广播剧`}
              >
                🎵 原声剧
              </span>
            ) : b.hasCachedZhAudio ? (
              <span
                className="studio-pill-mini"
                data-testid={isCanonical ? `book-zh-audio-badge-${b.id}` : undefined}
                title="整卷都有中文朗读"
              >
                🎙 朗读
              </span>
            ) : null}
          </div>
          <span className="book-tile-meta">
            {b.name_en} · {b.chapter_count} 章
          </span>
        </button>

        {isExpandedMobile && (
          <div className="book-inline-chapters" data-testid={`inline-chapters-${b.id}`}>
            {b.calvinCoverage && b.calvinCoverage !== 'english' && (
              <div className="book-calvin-note" data-testid={`mobile-calvin-coverage-${b.id}`}>
                {b.calvinCoverage === 'verse' ? '📜 含加尔文逐节中文精要' : '📜 含加尔文逐章中文精要'}
              </div>
            )}
            {renderChapterGrid(b)}
          </div>
        )}
      </div>
    );
  };

  return (
    <dialog
      className="book-drawer-dialog"
      aria-labelledby={titleId}
      {...dialogProps}
      data-testid="book-drawer-dialog"
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>选择经卷与章节</h2>
          <div className="book-drawer-subnote" data-testid="drawer-bible-progress">
            <span>全本 66 卷 · 已读 {bibleProgress.totalRead} / {bibleProgress.totalChapters || 1189} 章 ({bibleProgress.percentLabel})</span>
            <span className="drawer-progress-mini-bar" aria-hidden="true">
              <span
                className="drawer-progress-mini-fill"
                style={{ width: `${Math.min(100, Math.max(bibleProgress.totalRead > 0 ? 2 : 0, bibleProgress.percent))}%` }}
              />
            </span>
          </div>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="关闭经卷目录">
            ✕
          </button>
        </form>
      </div>

      <div className="book-drawer-split">
        <section className="book-drawer-books-pane" aria-label="经卷列表">
          <div className="book-drawer-pane-controls">
            <div className="book-filter-input-wrap">
              <label htmlFor={searchInputId} className="sr-only">
                筛选经卷
              </label>
              <input
                id={searchInputId}
                type="search"
                className="book-filter-input"
                value={bookQuery}
                onChange={(e) => setBookQuery(e.target.value)}
                placeholder="如 诗篇 / 约翰 / Romans"
                autoComplete="off"
                data-testid="book-filter-input"
              />
              {bookQuery && (
                <button
                  type="button"
                  className="book-filter-clear"
                  onClick={() => setBookQuery('')}
                  aria-label="清空筛选"
                  data-testid="book-filter-clear-btn"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="book-drawer-pane-scroll" data-testid="books-pane-scroll">
            {filteredBooks ? (
              filteredBooks.length === 0 ? (
                <div className="book-drawer-empty">未找到匹配经卷</div>
              ) : (
                <div className="books-grid">
                  {filteredBooks.map((b) => renderBookRow(b, 'search'))}
                </div>
              )
            ) : (
              <div className="book-sections-list">
                {recentChapters.length > 0 && (
                  <div className="book-section-block" data-testid="recent-chapters-section">
                    <div className="book-section-sticky">最近阅读</div>
                    <div className="recent-chapters-row">
                      {recentChapters.map((r) => (
                        <button
                          key={`${r.bookId}:${r.chapter}`}
                          type="button"
                          className={`nav-pill recent-chapter-pill ${r.bookId === currentBookId && r.chapter === currentChapter ? 'primary-pill' : ''}`}
                          onClick={() => chooseChapter(r.bookId, r.chapter)}
                          data-testid={`recent-chapter-${r.bookId}-${r.chapter}`}
                        >
                          {r.bookNameZh} {r.chapter}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="book-section-block">
                  <div className="book-section-sticky">✦ 精选 ({featuredBooks.length})</div>
                  <div className="books-grid">
                    {featuredBooks.map((b) => renderBookRow(b, 'featured'))}
                  </div>
                </div>

                <div className="book-section-block">
                  <div className="book-section-sticky">旧约 ({otBooks.length})</div>
                  <div className="books-grid">
                    {otBooks.map((b) => renderBookRow(b, 'ot'))}
                  </div>
                </div>

                <div className="book-section-block">
                  <div className="book-section-sticky">新约 ({ntBooks.length})</div>
                  <div className="books-grid">
                    {ntBooks.map((b) => renderBookRow(b, 'nt'))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {!isMobile && activeBook && (
          <section
            className="book-drawer-chapters-pane"
            aria-label={`${activeBookZh} 章节列表`}
            data-testid="book-chapters-pane"
          >
            <div className="book-chapters-header">
              <div className="book-chapters-title-group">
                <h3 className="book-chapters-heading" data-testid="selected-book-chapters-heading">
                  {activeBookZh} · {activeBook.name_en}
                </h3>
                <span className="book-chapters-count">共 {activeBook.chapter_count} 章 · 小圆点表示已读过</span>
              </div>
              <div className="book-chapters-badges">
                {(activeBook.studioChapters?.length || 0) > 0 && (
                  <span className="studio-pill-mini" data-testid="chapter-studio-legend">
                    ♪ = 原声广播剧 ({activeBook.studioChapters!.length} 章)
                  </span>
                )}
                {!(activeBook.studioChapters?.length || 0) && activeBook.hasCachedZhAudio && (
                  <span className="studio-pill-mini" data-testid="chapter-zh-audio-legend">
                    🎙 全本男女双声中文朗读
                  </span>
                )}
                {activeBook.calvinCoverage && activeBook.calvinCoverage !== 'english' && (
                  <span className="studio-pill-mini calvin-coverage-pill" data-testid="chapter-calvin-legend">
                    {activeBook.calvinCoverage === 'verse'
                      ? '📜 含加尔文逐节中文精要'
                      : '📜 含加尔文逐章中文精要'}
                  </span>
                )}
              </div>
            </div>

            <div
              ref={chaptersScrollRef}
              className="book-drawer-pane-scroll book-chapters-scroll"
              data-testid="chapters-pane-scroll"
            >
              {renderChapterGrid(activeBook)}
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
}
