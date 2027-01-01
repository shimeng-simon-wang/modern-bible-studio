import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { UiCopy } from '../lib/i18n';
import type { HighlightColor, VerseStudyEntry } from '../lib/studyStorage';
import type { AlignedVerse, ClarityNote, InterlinearWord } from '../lib/types';
import { SheetShell } from './SheetShell';
import { VerseStudyPanel, type SheetTab } from './VerseStudyPanel';

interface VerseSheetProps {
  bookTitleZh: string;
  chapter: number;
  verse: AlignedVerse | null;
  studyEntry?: VerseStudyEntry;
  clarityNote?: ClarityNote;
  tyndaleNote?: string;
  tskNote?: string;
  interlinearWords?: InterlinearWord[];
  interlinearLoading?: boolean;
  uiCopy: UiCopy;
  onRequestInterlinear: () => void;
  onPlayFromHere: () => void;
  onShareVerse: (verse: AlignedVerse) => void;
  onUpdateStudy?: (
    verse: AlignedVerse,
    patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
  ) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
  onClose: () => void;
}

/**
 * Single app-level verse detail sheet (bottom sheet on < 880 px, 360 px right dock on >= 880 px).
 * Replaces per-verse inline toolbars and the 3-mode Read / Listen / Study gate.
 */
export function VerseSheet({
  bookTitleZh,
  chapter,
  verse,
  studyEntry,
  clarityNote,
  tyndaleNote,
  tskNote,
  interlinearWords,
  interlinearLoading,
  uiCopy,
  onRequestInterlinear,
  onPlayFromHere,
  onShareVerse,
  onUpdateStudy,
  onJumpToRef,
  onClose,
}: VerseSheetProps) {
  const [activeTab, setActiveTab] = useState<SheetTab>('none');
  const [rovingIndex, setRovingIndex] = useState(0);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const lastVerseStartRef = useRef<number | null>(null);

  if (verse) {
    lastVerseStartRef.current = verse.verseStart;
  }

  // Collapse drawer cleanly when switching to a different verse or closing the sheet
  useEffect(() => {
    setActiveTab('none');
    setRovingIndex(0);
  }, [verse?.verseStart]);

  const toggleTab = (tab: Exclude<SheetTab, 'none'>) => {
    if (activeTab === tab) {
      setActiveTab('none');
      return;
    }
    setActiveTab(tab);
    if (tab === 'interlinear') {
      onRequestInterlinear();
    }
  };

  const handleToggleBookmark = () => {
    if (!verse) return;
    onUpdateStudy?.(verse, {
      highlight: studyEntry?.highlight,
      bookmarked: !studyEntry?.bookmarked,
      note: studyEntry?.note,
    });
  };

  const handleToolbarKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [],
    );
    if (buttons.length === 0) return;
    const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (currentIdx === -1) return;

    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (currentIdx + 1) % buttons.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = buttons.length - 1;
    }
    if (nextIdx != null) {
      e.preventDefault();
      setRovingIndex(nextIdx);
      buttons[nextIdx].focus();
    }
  };

  const hasNotes = Boolean(
    verse &&
      (tyndaleNote || tskNote || verse.footnotes.cmncbs.length > 0 || verse.footnotes.bsb.length > 0),
  );

  return (
    <SheetShell
      open={Boolean(verse)}
      title={verse ? `${bookTitleZh} ${chapter}:${verse.verseLabel}` : ''}
      testId="verse-sheet"
      onClose={onClose}
      returnFocus={() =>
        lastVerseStartRef.current != null
          ? document.getElementById(`v-${lastVerseStartRef.current}`)
          : null
      }
      headerActions={
        verse ? (
          <button
            type="button"
            className="nav-pill sheet-share-btn"
            onClick={() => onShareVerse(verse)}
            data-testid="sheet-share"
          >
            {uiCopy.share}
          </button>
        ) : null
      }
    >
      {verse && (
        <div className="verse-sheet-content">
          <div
            ref={toolbarRef}
            className="sheet-primary-actions"
            role="toolbar"
            aria-label={`${bookTitleZh} ${chapter}:${verse.verseLabel}`}
            onKeyDown={handleToolbarKeyDown}
          >
            <button
              type="button"
              className="nav-pill primary-pill sheet-action-btn"
              tabIndex={rovingIndex === 0 ? 0 : -1}
              onFocus={() => setRovingIndex(0)}
              onClick={onPlayFromHere}
              data-testid="sheet-play"
            >
              {uiCopy.playFromHere}
            </button>

            <button
              type="button"
              className={`nav-pill sheet-action-btn ${studyEntry?.bookmarked ? 'active-pill' : ''}`}
              tabIndex={rovingIndex === 1 ? 0 : -1}
              onFocus={() => setRovingIndex(1)}
              aria-pressed={Boolean(studyEntry?.bookmarked)}
              onClick={handleToggleBookmark}
              data-testid="sheet-bookmark"
            >
              {studyEntry?.bookmarked ? uiCopy.bookmarked : uiCopy.bookmark}
            </button>

            <button
              type="button"
              className={`nav-pill sheet-action-btn ${activeTab === 'note' || studyEntry?.highlight || studyEntry?.note ? 'active-pill' : ''}`}
              tabIndex={rovingIndex === 2 ? 0 : -1}
              onFocus={() => setRovingIndex(2)}
              aria-pressed={activeTab === 'note'}
              onClick={() => toggleTab('note')}
              data-testid="sheet-note"
            >
              {uiCopy.note}
            </button>

            <button
              type="button"
              className={`nav-pill sheet-action-btn ${activeTab === 'compare' ? 'active-pill' : ''} ${clarityNote ? 'has-clarity' : ''}`}
              tabIndex={rovingIndex === 3 ? 0 : -1}
              onFocus={() => setRovingIndex(3)}
              aria-pressed={activeTab === 'compare'}
              onClick={() => toggleTab('compare')}
              data-testid="sheet-compare"
            >
              <span>{uiCopy.compareCuv}</span>
              {clarityNote && (
                <span className="sheet-clarity-badge" aria-label="含现代译文亮点" title="含现代译文亮点">
                  ✦
                </span>
              )}
            </button>
          </div>

          <div className="sheet-secondary-group">
            <span className="sheet-group-label">{uiCopy.deepStudyGroup}</span>
            <div className="sheet-secondary-actions" role="group" aria-label={uiCopy.deepStudyGroup}>
              <button
                type="button"
                className={`nav-pill sheet-secondary-btn ${activeTab === 'interlinear' ? 'active-pill' : ''}`}
                aria-pressed={activeTab === 'interlinear'}
                onClick={() => toggleTab('interlinear')}
                data-testid="sheet-interlinear"
              >
                {uiCopy.interlinear}
              </button>

              {hasNotes && (
                <button
                  type="button"
                  className={`nav-pill sheet-secondary-btn ${activeTab === 'notes' ? 'active-pill' : ''}`}
                  aria-pressed={activeTab === 'notes'}
                  onClick={() => toggleTab('notes')}
                  data-testid="sheet-notes"
                >
                  {uiCopy.notesAndRefs}
                </button>
              )}
            </div>
          </div>

          <VerseStudyPanel
            verse={verse}
            activeTab={activeTab}
            studyEntry={studyEntry}
            clarityNote={clarityNote}
            tyndaleNote={tyndaleNote}
            tskNote={tskNote}
            interlinearWords={interlinearWords}
            interlinearLoading={interlinearLoading}
            onUpdateStudy={onUpdateStudy}
            onJumpToRef={onJumpToRef}
          />
        </div>
      )}
    </SheetShell>
  );
}
