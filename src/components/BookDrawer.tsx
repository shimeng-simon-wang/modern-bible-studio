import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { BookListItem, ZhScript } from '../lib/types';

interface BookDrawerProps {
  open: boolean;
  books: BookListItem[];
  currentBookId: string;
  currentChapter: number;
  zhScript: ZhScript;
  onSelect: (bookId: string, chapter: number) => void;
  onClose: () => void;
}

const FEATURED_FALLBACK = new Set(['RUT', 'LUK', 'JHN', 'ROM', 'PSA', 'GEN', 'MAT', 'PRO']);

export function BookDrawer({
  open,
  books,
  currentBookId,
  currentChapter,
  zhScript,
  onSelect,
  onClose,
}: BookDrawerProps) {
  const titleId = useId();
  const searchInputId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const chaptersScrollRef = useRef<HTMLDivElement>(null);
  const chaptersHeadingRef = useRef<HTMLHeadingElement>(null);

  const [selectedBookId, setSelectedBookId] = useState(currentBookId);
  const [tab, setTab] = useState<'featured' | 'OT' | 'NT'>('featured');
  const [bookQuery, setBookQuery] = useState('');
  const [mobileStep, setMobileStep] = useState<'books' | 'chapters'>('books');

  useEffect(() => {
    setSelectedBookId(currentBookId);
  }, [currentBookId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setSelectedBookId(currentBookId);
      setBookQuery('');
      setMobileStep('books');
      dialog.showModal();
      // Gently reveal the active chapter in the always-visible desktop chapter pane
      requestAnimationFrame(() => {
        const currentBtn = chaptersScrollRef.current?.querySelector<HTMLElement>('.chapter-btn.is-current');
        if (currentBtn) {
          currentBtn.scrollIntoView({ block: 'nearest' });
        } else if (chaptersScrollRef.current) {
          chaptersScrollRef.current.scrollTop = 0;
        }
      });
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, currentBookId]);

  // Safari fallback for closedby="any"
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const isFeaturedBook = (b: BookListItem) =>
    typeof b.is_featured === 'boolean' ? b.is_featured : FEATURED_FALLBACK.has(b.id);

  const featuredCount = books.filter(isFeaturedBook).length || 8;
  const curatedCount = books.filter((b) => b.has_curated_intro).length;

  const trimmedQuery = bookQuery.trim().toLowerCase();
  const filteredBooks = useMemo(() => {
    if (trimmedQuery) {
      return books.filter(
        (b) =>
          b.name_zh_hans.toLowerCase().includes(trimmedQuery) ||
          b.name_zh_hant.toLowerCase().includes(trimmedQuery) ||
          b.name_en.toLowerCase().includes(trimmedQuery) ||
          b.id.toLowerCase().includes(trimmedQuery),
      );
    }
    return books.filter((b) => {
      if (tab === 'featured') return isFeaturedBook(b);
      return b.testament === tab;
    });
  }, [books, tab, trimmedQuery]);

  const activeBook = books.find((b) => b.id === selectedBookId) || books[0];
  const activeBookZh = activeBook
    ? zhScript === 'cmncbt'
      ? activeBook.name_zh_hant
      : activeBook.name_zh_hans
    : '';

  const handleSelectBook = (bookId: string) => {
    setSelectedBookId(bookId);
    setMobileStep('chapters');
    requestAnimationFrame(() => {
      if (chaptersScrollRef.current) {
        if (bookId === currentBookId) {
          const currentBtn = chaptersScrollRef.current.querySelector<HTMLElement>('.chapter-btn.is-current');
          if (currentBtn) {
            currentBtn.scrollIntoView({ block: 'nearest' });
          } else {
            chaptersScrollRef.current.scrollTop = 0;
          }
        } else {
          chaptersScrollRef.current.scrollTop = 0;
        }
      }
      if (typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches) {
        chaptersHeadingRef.current?.focus({ preventScroll: true });
      }
    });
  };

  return (
    <dialog
      ref={dialogRef}
      className="book-drawer-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      data-testid="book-drawer-dialog"
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>选择经卷与章节 · Choose Book &amp; Chapter</h2>
          {curatedCount > 0 && (
            <div className="book-drawer-subnote">
              ✦ 全本 {curatedCount} 卷均已收录双语导读与现代译文亮点
            </div>
          )}
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close book picker">
            ✕
          </button>
        </form>
      </div>

      {/* Mobile 2-step switcher: instant jump between Book list and Chapter grid without scrolling */}
      <div
        className="book-drawer-mobile-steps"
        role="group"
        aria-label="选择步骤 · Navigation step"
        data-testid="book-drawer-mobile-steps"
      >
        <button
          type="button"
          className="book-step-btn"
          aria-pressed={mobileStep === 'books'}
          onClick={() => setMobileStep('books')}
          data-testid="book-step-books-btn"
        >
          1. 选经卷
        </button>
        <button
          type="button"
          className="book-step-btn"
          aria-pressed={mobileStep === 'chapters'}
          onClick={() => {
            setMobileStep('chapters');
            requestAnimationFrame(() => {
              if (chaptersScrollRef.current) chaptersScrollRef.current.scrollTop = 0;
            });
          }}
          data-testid="book-step-chapters-btn"
        >
          2. 选章节 · {activeBookZh}
        </button>
      </div>

      <div className="book-drawer-split" data-mobile-step={mobileStep}>
        {/* Left Pane: Books filter tabs + instant search + independently scrollable book grid */}
        <section className="book-drawer-books-pane" aria-label="经卷列表 · Books">
          <div className="book-drawer-pane-controls">
            <div className="segmented book-drawer-tabs" role="group" aria-label="Book filter">
              <button
                type="button"
                aria-pressed={!trimmedQuery && tab === 'featured'}
                onClick={() => {
                  setBookQuery('');
                  setTab('featured');
                }}
                data-testid="tab-featured-books"
              >
                ✦ 精选 ({featuredCount})
              </button>
              <button
                type="button"
                aria-pressed={!trimmedQuery && tab === 'OT'}
                onClick={() => {
                  setBookQuery('');
                  setTab('OT');
                }}
                data-testid="tab-ot-books"
              >
                旧约 OT (39)
              </button>
              <button
                type="button"
                aria-pressed={!trimmedQuery && tab === 'NT'}
                onClick={() => {
                  setBookQuery('');
                  setTab('NT');
                }}
                data-testid="tab-nt-books"
              >
                新约 NT (27)
              </button>
            </div>

            <div className="book-filter-input-wrap">
              <label htmlFor={searchInputId} className="sr-only">
                快速筛选经卷 · Filter books by Chinese or English name
              </label>
              <input
                id={searchInputId}
                type="search"
                className="book-filter-input"
                value={bookQuery}
                onChange={(e) => setBookQuery(e.target.value)}
                placeholder="快速找书卷（如 诗篇 / John / ROM）…"
                autoComplete="off"
                data-testid="book-filter-input"
              />
              {bookQuery && (
                <button
                  type="button"
                  className="book-filter-clear"
                  onClick={() => setBookQuery('')}
                  aria-label="Clear book filter"
                  data-testid="book-filter-clear-btn"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="book-drawer-pane-scroll" data-testid="books-pane-scroll">
            {filteredBooks.length === 0 ? (
              <div className="book-drawer-empty">未找到匹配经卷 · No matching books</div>
            ) : (
              <div className="books-grid">
                {filteredBooks.map((b) => {
                  const nameZh = zhScript === 'cmncbt' ? b.name_zh_hant : b.name_zh_hans;
                  const featured = isFeaturedBook(b);
                  const studioCount = b.studioChapters?.length || 0;
                  const isSelected = b.id === selectedBookId;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`book-tile ${isSelected ? 'is-current' : ''} ${b.has_curated_intro ? 'is-pilot' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectBook(b.id)}
                      data-testid={`book-tile-${b.id}`}
                    >
                      <div className="book-tile-top">
                        <strong className="book-tile-name">{nameZh}</strong>
                        {studioCount > 0 ? (
                          <span
                            className="studio-pill-mini"
                            data-testid={`book-studio-badge-${b.id}`}
                            title={`含 ${studioCount} 章原声配乐吟唱广播剧`}
                          >
                            🎵 原声剧
                          </span>
                        ) : b.hasCachedZhAudio ? (
                          <span
                            className="studio-pill-mini"
                            data-testid={`book-zh-audio-badge-${b.id}`}
                            title="已预缓存全本男女双声标准普通话朗读"
                          >
                            🎙 朗读
                          </span>
                        ) : featured ? (
                          <span className="book-tile-tag is-featured">★精选</span>
                        ) : null}
                      </div>
                      <span className="book-tile-meta">
                        {b.name_en} · {b.chapter_count} 章
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right Pane (Desktop) / Step 2 View (Mobile): Immediately visible Chapter Grid */}
        {activeBook && (
          <section
            className="book-drawer-chapters-pane"
            aria-label={`${activeBookZh} 章节列表`}
            data-testid="book-chapters-pane"
          >
            <div className="book-chapters-header">
              <button
                type="button"
                className="book-back-mobile-btn"
                onClick={() => setMobileStep('books')}
                data-testid="book-back-to-books-btn"
              >
                ← 换经卷
              </button>
              <div className="book-chapters-title-group">
                <h3
                  ref={chaptersHeadingRef}
                  tabIndex={-1}
                  className="book-chapters-heading"
                  data-testid="selected-book-chapters-heading"
                >
                  {activeBookZh} · {activeBook.name_en}
                </h3>
                <span className="book-chapters-count">共 {activeBook.chapter_count} 章 — 点击即达</span>
              </div>
              {(activeBook.studioChapters?.length || 0) > 0 && (
                <span className="studio-pill-mini" data-testid="chapter-studio-legend">
                  ♪ = 原声音乐广播剧 ({activeBook.studioChapters!.length} 章)
                </span>
              )}
              {!(activeBook.studioChapters?.length || 0) && activeBook.hasCachedZhAudio && (
                <span className="studio-pill-mini" data-testid="chapter-zh-audio-legend">
                  🎙 全本男女双声中文朗读
                </span>
              )}
            </div>

            <div
              ref={chaptersScrollRef}
              className="book-drawer-pane-scroll book-chapters-scroll"
              data-testid="chapters-pane-scroll"
            >
              <div className="chapter-grid">
                {Array.from({ length: activeBook.chapter_count }, (_, i) => i + 1).map((ch) => {
                  const hasStudio = Boolean(activeBook.studioChapters?.includes(ch));
                  return (
                    <button
                      key={ch}
                      type="button"
                      className={`chapter-btn ${activeBook.id === currentBookId && ch === currentChapter ? 'is-current' : ''} ${hasStudio ? 'has-studio-audio' : ''}`}
                      onClick={() => {
                        onSelect(activeBook.id, ch);
                        dialogRef.current?.close();
                      }}
                      aria-label={hasStudio ? `Chapter ${ch} (Studio Musical Audio-Drama available)` : `Chapter ${ch}`}
                      data-testid={`chapter-btn-${activeBook.id}-${ch}`}
                    >
                      <span>{ch}</span>
                      {hasStudio && (
                        <span
                          className="chapter-studio-note"
                          aria-hidden="true"
                          data-testid={`chapter-studio-dot-${activeBook.id}-${ch}`}
                        >
                          ♪
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
}
