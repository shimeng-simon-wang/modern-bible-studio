import { useMemo } from 'react';
import { estimateCalvinReadMinutes, formatCalvinRangeLabel } from '../lib/calvin';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { parseTskReferences } from '../lib/refJump';
import type { CalvinChapterResponse, CalvinDisplayMode, CalvinVerseEntry } from '../lib/types';

interface CalvinEntryCardProps {
  entry: CalvinVerseEntry;
  chapter: number;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  /** 'digest' hides 1844 Victorian prose behind a 1-tap <details> when a Chinese digest is shown; 'full' shows prose upfront. */
  viewMode?: CalvinDisplayMode;
  /** Avoids rendering a second digest box when a single-entry chapter already displays chapterDigest above. */
  hideInlineDigest?: boolean;
  /** Compact mode collapses extra paragraphs beyond `collapseAfter` behind <details>. */
  collapseAfter?: number;
  /** Apply `content-visibility: auto` to trailing cards in long chapter lists (Modern Web Guidance). */
  deferred?: boolean;
  onJumpToVerse?: (verseStart: number) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

/**
 * Heirloom editorial card rendering a single John Calvin commentary entry:
 * bilingual Chinese digest upfront, native <details> disclosure for 1844 English prose
 * in Digest-First mode, progressive disclosure for long entries, and clickable cited Scripture pills.
 */
export function CalvinEntryCard({
  entry,
  chapter,
  uiLocale,
  uiCopy,
  viewMode = 'full',
  hideInlineDigest = false,
  collapseAfter = 3,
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

  const tuckOriginalBehindDetails = viewMode === 'digest' && (Boolean(entry.digest) || hideInlineDigest);
  const shouldCollapse = Boolean(!tuckOriginalBehindDetails && collapseAfter && entry.paragraphs.length > collapseAfter + 1);
  const headParagraphs = shouldCollapse ? entry.paragraphs.slice(0, collapseAfter) : entry.paragraphs;
  const tailParagraphs = shouldCollapse ? entry.paragraphs.slice(collapseAfter) : [];

  const renderCitedRefs = () =>
    citedRefs.length > 0 && onJumpToRef ? (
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
    ) : null;

  return (
    <article
      id={`calvin-v-${entry.verseStart}`}
      className={`calvin-entry-card ${deferred ? 'calvin-card-deferred' : ''} ${tuckOriginalBehindDetails ? 'is-digest-compact' : ''}`}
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

      {entry.digest && !hideInlineDigest && (
        <div className="calvin-digest-box" data-testid={`calvin-digest-${entry.verseStart}`}>
          <div className="calvin-digest-label">{uiCopy.calvinDigestBadge}</div>
          <p className="sheet-clarity-zh">{entry.digest.summary_zh}</p>
          {entry.digest.key_quote_zh && (
            <blockquote className="calvin-digest-quote">“{entry.digest.key_quote_zh}”</blockquote>
          )}
          {entry.digest.modern_en && <p className="sheet-clarity-en">{entry.digest.modern_en}</p>}
        </div>
      )}

      {tuckOriginalBehindDetails ? (
        <details className="calvin-more-details calvin-original-details">
          <summary className="calvin-more-summary" data-testid={`calvin-original-${entry.verseStart}`}>
            {uiCopy.calvinShowOriginal(readMins)}
          </summary>
          <div className="calvin-more-body">
            {entry.lemma && (
              <p className="calvin-lemma" lang="en">
                {entry.lemma}
              </p>
            )}
            <div className="calvin-prose" lang="en">
              {entry.paragraphs.map((para, idx) => (
                <p key={idx} className="calvin-para">
                  {para}
                </p>
              ))}
            </div>
            {renderCitedRefs()}
          </div>
        </details>
      ) : (
        <>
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

          {renderCitedRefs()}
        </>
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
  viewMode: CalvinDisplayMode;
  onChangeViewMode: (mode: CalvinDisplayMode) => void;
  onJumpToVerse: (verseStart: number) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

/**
 * Chapter-level Calvin commentary browser inside InsightSheet:
 * persistent Digest-First / Full Bilingual toggle, chapter digest, single-row verse-jump bar,
 * and deferred off-screen verse cards.
 */
export function CalvinChapterView({
  commentary,
  loading,
  error,
  chapter,
  uiLocale,
  uiCopy,
  viewMode,
  onChangeViewMode,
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

  const isSingleEntryChapter = commentary.entries.length === 1 && Boolean(commentary.chapterDigest);
  const hasAnyDigest = Boolean(
    commentary.chapterDigest || commentary.entries.some((e) => Boolean(e.digest)),
  );

  return (
    <div className="insight-sheet-section calvin-chapter-view" data-testid="insight-calvin-content">
      <div className="calvin-source-banner">
        <span>{uiCopy.calvinSourceNote}</span>
        <span className="calvin-entry-count">{commentary.entries.length}</span>
      </div>

      {hasAnyDigest && (
        <div className="calvin-mode-bar" data-testid="calvin-mode-toggle">
          <div className="segmented calvin-mode-segmented" role="group" aria-label={uiCopy.calvinSheetTitle}>
            <button
              type="button"
              aria-pressed={viewMode === 'digest'}
              onClick={() => onChangeViewMode('digest')}
              data-testid="calvin-mode-digest"
            >
              {uiCopy.calvinModeDigest}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'full'}
              onClick={() => onChangeViewMode('full')}
              data-testid="calvin-mode-full"
            >
              {uiCopy.calvinModeFull}
            </button>
          </div>
        </div>
      )}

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
              className={`calvin-verse-pill ${entry.digest ? 'has-digest' : ''}`}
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
            viewMode={viewMode}
            hideInlineDigest={isSingleEntryChapter}
            collapseAfter={3}
            deferred={idx >= 2}
            onJumpToVerse={onJumpToVerse}
            onJumpToRef={onJumpToRef}
          />
        ))}
      </div>
    </div>
  );
}
