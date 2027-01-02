import { useMemo } from 'react';
import { estimateCalvinReadMinutes, formatCalvinRangeLabel } from '../lib/calvin';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { parseTskReferences } from '../lib/refJump';
import type { CalvinChapterResponse, CalvinVerseEntry } from '../lib/types';

interface CalvinEntryCardProps {
  entry: CalvinVerseEntry;
  chapter: number;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  /** Compact verse-sheet mode collapses extra paragraphs beyond `collapseAfter` behind <details>. */
  collapseAfter?: number;
  /** Apply `content-visibility: auto` to trailing cards in long chapter lists (Modern Web Guidance). */
  deferred?: boolean;
  onJumpToVerse?: (verseStart: number) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

/**
 * Heirloom editorial card rendering a single John Calvin commentary entry
 * (optional Phase 3 Chinese digest, verse lemma, well-paced serif paragraphs,
 * progressive disclosure for very long entries, and clickable cited Scripture pills).
 */
export function CalvinEntryCard({
  entry,
  chapter,
  uiLocale,
  uiCopy,
  collapseAfter,
  deferred = false,
  onJumpToVerse,
  onJumpToRef,
}: CalvinEntryCardProps) {
  const rangeLabel = formatCalvinRangeLabel(entry, uiLocale);
  const readMins = estimateCalvinReadMinutes(entry.charCount);

  const citedRefs = useMemo(() => {
    const joined = entry.paragraphs.join(' ');
    return parseTskReferences(joined, 10);
  }, [entry.paragraphs]);

  const shouldCollapse = Boolean(collapseAfter && entry.paragraphs.length > collapseAfter + 1);
  const headParagraphs = shouldCollapse ? entry.paragraphs.slice(0, collapseAfter) : entry.paragraphs;
  const tailParagraphs = shouldCollapse ? entry.paragraphs.slice(collapseAfter) : [];

  return (
    <article
      id={`calvin-v-${entry.verseStart}`}
      className={`calvin-entry-card ${deferred ? 'calvin-card-deferred' : ''}`}
      data-testid={`calvin-entry-${entry.verseStart}`}
    >
      <div className="calvin-entry-head">
        {onJumpToVerse ? (
          <button
            type="button"
            className="clarity-ref-btn"
            onClick={() => onJumpToVerse(entry.verseStart)}
            data-testid={`calvin-jump-verse-${entry.verseStart}`}
          >
            {chapter}:{entry.verseStart}
            {entry.verseEnd > entry.verseStart ? `–${entry.verseEnd}` : ''} · {rangeLabel} ↗
          </button>
        ) : (
          <span className="calvin-range-pill">{rangeLabel}</span>
        )}
        <span className="calvin-read-meta">{uiCopy.calvinReadMinutes(readMins)}</span>
      </div>

      {entry.digest && (
        <div className="calvin-digest-box" data-testid={`calvin-digest-${entry.verseStart}`}>
          <div className="calvin-digest-label">{uiCopy.calvinDigestBadge}</div>
          <p className="sheet-clarity-zh">{entry.digest.summary_zh}</p>
          {entry.digest.key_quote_zh && (
            <blockquote className="calvin-digest-quote">“{entry.digest.key_quote_zh}”</blockquote>
          )}
          {entry.digest.modern_en && <p className="sheet-clarity-en">{entry.digest.modern_en}</p>}
        </div>
      )}

      {entry.lemma && (
        <p className="calvin-lemma" lang="en">
          {entry.lemma}
        </p>
      )}

      <div className="calvin-prose" lang="en">
        {headParagraphs.map((para, idx) => (
          <p key={idx} className="calvin-para">
            {para}
          </p>
        ))}

        {tailParagraphs.length > 0 && (
          <details className="calvin-more-details">
            <summary className="calvin-more-summary" data-testid={`calvin-expand-${entry.verseStart}`}>
              {uiCopy.calvinExpandMore(tailParagraphs.length)}
            </summary>
            <div className="calvin-more-body">
              {tailParagraphs.map((para, idx) => (
                <p key={idx} className="calvin-para">
                  {para}
                </p>
              ))}
            </div>
          </details>
        )}
      </div>

      {citedRefs.length > 0 && onJumpToRef && (
        <div className="calvin-cited-block">
          <div className="verse-drawer-label">{uiCopy.calvinCitedRefs}</div>
          <div className="tsk-pills-row">
            {citedRefs.map((ref, idx) => (
              <button
                key={`${ref.bookId}-${ref.chapter}-${ref.verseStart}-${idx}`}
                type="button"
                className="tsk-ref-pill"
                onClick={() => onJumpToRef(ref.bookId, ref.chapter, ref.verseStart)}
              >
                {ref.label} ↗
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

interface CalvinChapterViewProps {
  commentary: CalvinChapterResponse | null;
  loading: boolean;
  error?: string | null;
  chapter: number;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  onJumpToVerse: (verseStart: number) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

/**
 * Chapter-level Calvin commentary browser inside InsightSheet:
 * single-row horizontally scrollable verse-jump bar + deferred off-screen verse cards.
 */
export function CalvinChapterView({
  commentary,
  loading,
  error,
  chapter,
  uiLocale,
  uiCopy,
  onJumpToVerse,
  onJumpToRef,
}: CalvinChapterViewProps) {
  if (loading) {
    return (
      <div className="insight-sheet-section" data-testid="insight-calvin-loading">
        <p className="sheet-muted-note">{uiCopy.calvinLoading}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="insight-sheet-section" data-testid="insight-calvin-error">
        <p className="sheet-muted-note">{error}</p>
      </div>
    );
  }

  if (!commentary || commentary.entries.length === 0) {
    return null;
  }

  return (
    <div className="insight-sheet-section calvin-chapter-view" data-testid="insight-calvin-content">
      <div className="calvin-source-banner">
        <span>{uiCopy.calvinSourceNote}</span>
        <span className="calvin-entry-count">{commentary.entries.length}</span>
      </div>

      {commentary.chapterDigest && (
        <div className="calvin-digest-box" data-testid="calvin-chapter-digest">
          <div className="calvin-digest-label">{uiCopy.calvinDigestBadge}</div>
          <p className="sheet-clarity-zh">{commentary.chapterDigest.summary_zh}</p>
          {commentary.chapterDigest.key_quote_zh && (
            <blockquote className="calvin-digest-quote">“{commentary.chapterDigest.key_quote_zh}”</blockquote>
          )}
          {commentary.chapterDigest.modern_en && (
            <p className="sheet-clarity-en">{commentary.chapterDigest.modern_en}</p>
          )}
        </div>
      )}

      {commentary.entries.length > 1 && (
        <div className="calvin-verse-strip" role="navigation" aria-label="Jump to verse in Calvin's commentary">
          {commentary.entries.map((entry) => (
            <button
              key={entry.verseStart}
              type="button"
              className="calvin-verse-pill"
              onClick={() => {
                document
                  .getElementById(`calvin-v-${entry.verseStart}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              v.{entry.verseStart}
              {entry.verseEnd > entry.verseStart ? `–${entry.verseEnd}` : ''}
            </button>
          ))}
        </div>
      )}

      <div className="calvin-entries-list">
        {commentary.entries.map((entry, idx) => (
          <CalvinEntryCard
            key={entry.verseStart}
            entry={entry}
            chapter={chapter}
            uiLocale={uiLocale}
            uiCopy={uiCopy}
            deferred={idx >= 2}
            onJumpToVerse={onJumpToVerse}
            onJumpToRef={onJumpToRef}
          />
        ))}
      </div>
    </div>
  );
}
