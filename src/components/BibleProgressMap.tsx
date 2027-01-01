import { useMemo } from 'react';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { computeBibleProgress, type BookProgressItem } from '../lib/studyStorage';
import type { BookListItem, ZhScript } from '../lib/types';

interface BibleProgressMapProps {
  books: BookListItem[];
  visitedChapters: Set<string>;
  zhScript: ZhScript;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  onSelectChapter: (bookId: string, chapter: number) => void;
}

/**
 * Calm, local-first 66-book Bible Reading Progress Map ($0 API cost, zero account wall).
 * Powered automatically by `visitedChapters` and tapping any book jumps to its next unread chapter.
 */
export function BibleProgressMap({
  books,
  visitedChapters,
  zhScript,
  uiLocale,
  uiCopy,
  onSelectChapter,
}: BibleProgressMapProps) {
  const summary = useMemo(
    () => computeBibleProgress(books, visitedChapters),
    [books, visitedChapters],
  );

  const otItems = useMemo(() => summary.byBook.filter((b) => b.testament === 'OT'), [summary.byBook]);
  const ntItems = useMemo(() => summary.byBook.filter((b) => b.testament === 'NT'), [summary.byBook]);

  const bookLabel = (item: BookProgressItem) => {
    if (uiLocale === 'en') return item.nameEn;
    return zhScript === 'cmncbt' ? item.nameZhHant : item.nameZhHans;
  };

  const renderGrid = (items: BookProgressItem[], testamentId: string) => (
    <div className="progress-book-grid" data-testid={`progress-grid-${testamentId}`}>
      {items.map((item) => (
        <button
          key={item.bookId}
          type="button"
          className={`progress-book-tile ${item.readCount > 0 ? 'has-read' : ''} ${item.isComplete ? 'is-complete' : ''}`}
          onClick={() => onSelectChapter(item.bookId, item.nextUnreadChapter)}
          title={`${bookLabel(item)} · ${item.readCount}/${item.totalCount} → Ch ${item.nextUnreadChapter}`}
          data-testid={`progress-book-${item.bookId}`}
        >
          <span className="progress-book-name">{bookLabel(item)}</span>
          <span className="progress-book-count">
            {item.isComplete ? '✓' : `${item.readCount}/${item.totalCount}`}
          </span>
          <span className="progress-book-bar" aria-hidden="true">
            <span className="progress-book-bar-fill" style={{ width: `${item.percent}%` }} />
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="bible-progress-map" data-testid="bible-progress-map">
      <div className="progress-summary-card">
        <div className="progress-summary-head">
          <div>
            <h3 className="progress-summary-title">{uiCopy.progressSummaryTitle}</h3>
            <p className="progress-summary-tip">{uiCopy.progressMapTip}</p>
          </div>
          <div className="progress-summary-metric" data-testid="bible-progress-metric">
            <strong>{summary.percentLabel}</strong>
            <span>{uiCopy.progressChaptersRead(summary.totalRead, summary.totalChapters)}</span>
          </div>
        </div>

        <div
          className="plan-progress-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={summary.percent}
          aria-label={uiCopy.progressSummaryTitle}
        >
          <div
            className="plan-progress-fill"
            style={{ width: `${Math.min(100, Math.max(summary.totalRead > 0 ? 1.5 : 0, summary.percent))}%` }}
          />
        </div>

        <div className="progress-summary-chips">
          <span className="meta-chip" data-testid="progress-ot-chip">
            {uiCopy.progressOldTestament} {summary.otRead} / {summary.otTotal}
          </span>
          <span className="meta-chip" data-testid="progress-nt-chip">
            {uiCopy.progressNewTestament} {summary.ntRead} / {summary.ntTotal}
          </span>
          <span className="meta-chip" data-testid="progress-books-chip">
            {uiCopy.progressCompletedBooks(summary.completedBooks, summary.totalBooks)}
          </span>
        </div>
      </div>

      <section className="progress-testament-section" aria-label={uiCopy.progressOldTestament}>
        <h4 className="progress-testament-heading">
          {uiCopy.progressOldTestament} ({otItems.length}) · {summary.otRead}/{summary.otTotal}
        </h4>
        {renderGrid(otItems, 'ot')}
      </section>

      <section className="progress-testament-section" aria-label={uiCopy.progressNewTestament}>
        <h4 className="progress-testament-heading">
          {uiCopy.progressNewTestament} ({ntItems.length}) · {summary.ntRead}/{summary.ntTotal}
        </h4>
        {renderGrid(ntItems, 'nt')}
      </section>
    </div>
  );
}
