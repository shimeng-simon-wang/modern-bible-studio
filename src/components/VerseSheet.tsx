import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { resolveCalvinEntryForVerse } from '../lib/calvin';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { buildShareUrl } from '../lib/routing';
import type { HighlightColor, VerseStudyEntry } from '../lib/studyStorage';
import type {
  AlignedVerse,
  CalvinChapterResponse,
  CalvinDisplayMode,
  ClarityNote,
  InstitutesBibleRef,
  InstitutesRefTarget,
  InterlinearWord,
  LayoutMode,
  ZhScript,
} from '../lib/types';
import { SheetShell } from './SheetShell';
import { VerseStudyPanel, type SheetTab } from './VerseStudyPanel';

interface VerseSheetProps {
  bookId: string;
  bookTitleZh: string;
  bookTitleEn: string;
  chapter: number;
  zhScript: ZhScript;
  layout: LayoutMode;
  uiLocale: UiLocale;
  verse: AlignedVerse | null;
  studyEntry?: VerseStudyEntry;
  clarityNote?: ClarityNote;
  tyndaleNote?: string;
  tskNote?: string;
  interlinearWords?: InterlinearWord[];
  interlinearLoading?: boolean;
  hasCalvinCommentary?: boolean;
  calvinCommentary?: CalvinChapterResponse | null;
  calvinLoading?: boolean;
  calvinError?: string | null;
  calvinViewMode: CalvinDisplayMode;
  onChangeCalvinViewMode: (mode: CalvinDisplayMode) => void;
  institutesRefs?: InstitutesBibleRef[];
  onOpenInstitutes?: (ref: InstitutesRefTarget) => void;
  preferredOpenTab?: SheetTab | null;
  onConsumePreferredTab?: () => void;
  canPrevVerse?: boolean;
  canNextVerse?: boolean;
  onPrevVerse?: () => void;
  onNextVerse?: () => void;
  uiCopy: UiCopy;
  onRequestInterlinear: () => void;
  onRequestCalvin?: () => void;
  onOpenFullCalvin?: () => void;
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
 * Keeps the active study tab sticky as readers step verse-to-verse, and prefetches Calvin digests
 * on covered chapters so a 1-card verse digest preview appears immediately on tap.
 */
export function VerseSheet({
  bookId,
  bookTitleZh,
  bookTitleEn,
  chapter,
  zhScript,
  layout,
  uiLocale,
  verse,
  studyEntry,
  clarityNote,
  tyndaleNote,
  tskNote,
  interlinearWords,
  interlinearLoading,
  hasCalvinCommentary,
  calvinCommentary,
  calvinLoading,
  calvinError,
  calvinViewMode,
  onChangeCalvinViewMode,
  institutesRefs,
  onOpenInstitutes,
  preferredOpenTab,
  onConsumePreferredTab,
  canPrevVerse,
  canNextVerse,
  onPrevVerse,
  onNextVerse,
  uiCopy,
  onRequestInterlinear,
  onRequestCalvin,
  onOpenFullCalvin,
  onPlayFromHere,
  onShareVerse,
  onUpdateStudy,
  onJumpToRef,
  onClose,
}: VerseSheetProps) {
  const [activeTab, setActiveTab] = useState<SheetTab>('none');
  const [rovingIndex, setRovingIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const lastVerseStartRef = useRef<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (verse) {
    lastVerseStartRef.current = verse.verseStart;
  }

  const hasNotes = Boolean(
    verse &&
      (tyndaleNote || tskNote || verse.footnotes.cmncbs.length > 0 || verse.footnotes.bsb.length > 0),
  );

  // Reset activeTab only when closing the sheet or changing chapter; keep it sticky while stepping verses!
  useEffect(() => {
    if (!verse) {
      setActiveTab('none');
      setRovingIndex(0);
      setCopied(false);
    }
  }, [verse]);

  useEffect(() => {
    setActiveTab('none');
    setRovingIndex(0);
    setCopied(false);
  }, [bookId, chapter]);

  useEffect(() => {
    setCopied(false);
    if (verse && activeTab === 'notes' && !hasNotes) {
      setActiveTab('none');
    }
    if (verse && activeTab === 'calvin' && !hasCalvinCommentary) {
      setActiveTab('none');
    }
  }, [verse?.verseStart, hasNotes, hasCalvinCommentary, activeTab]);

  // Honor deep-jump requests (e.g. clicking a Calvin digest search hit opens the Calvin tab directly)
  useEffect(() => {
    if (!verse || !preferredOpenTab) return;
    if (preferredOpenTab === 'calvin' && !hasCalvinCommentary) return;
    setActiveTab(preferredOpenTab);
    if (preferredOpenTab === 'calvin') onRequestCalvin?.();
    if (preferredOpenTab === 'interlinear') onRequestInterlinear();
    onConsumePreferredTab?.();
  }, [verse, preferredOpenTab, hasCalvinCommentary, onRequestCalvin, onRequestInterlinear, onConsumePreferredTab]);

  // Auto-prefetch offline Calvin commentary when VerseSheet opens on a covered chapter
  // so the 1-card verse digest preview and ✦ badge appear immediately with zero extra click.
  useEffect(() => {
    if (verse && hasCalvinCommentary) {
      onRequestCalvin?.();
    }
  }, [verse?.verseStart, hasCalvinCommentary, onRequestCalvin]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const resolvedCalvinEntry = useMemo(
    () => (verse ? resolveCalvinEntryForVerse(calvinCommentary?.entries, verse.verseStart) : null),
    [calvinCommentary?.entries, verse?.verseStart],
  );
  const hasVerseCalvinDigest = Boolean(resolvedCalvinEntry?.entry.digest);

  const handleCopyVerse = async () => {
    if (!verse) return;
    const zhText = (zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs).trim();
    const enText = (verse.bsb || '').trim();
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://joyful-reader.cloud.run';
    const shareUrl = buildShareUrl(origin, {
      bookId,
      chapter,
      verse: verse.verseStart,
      lang: uiLocale === 'en' ? 'en' : uiLocale === 'zh-Hant' ? 'zh-Hant' : null,
    });
    const lines: string[] = [];
    if (layout === 'en-only') {
      lines.push(`“${enText}”`);
      lines.push(`— ${bookTitleEn} ${chapter}:${verse.verseLabel}`);
    } else if (layout === 'zh-only') {
      lines.push(`「${zhText}」`);
      lines.push(`—— ${bookTitleZh} ${chapter}:${verse.verseLabel}`);
    } else {
      if (zhText) lines.push(`「${zhText}」`);
      if (enText) lines.push(`“${enText}”`);
      lines.push(`—— ${bookTitleZh} ${chapter}:${verse.verseLabel} · ${bookTitleEn} ${chapter}:${verse.verseLabel}`);
    }
    lines.push(`📖 ${uiCopy.brandName}：${shareUrl}`);
    const textToCopy = lines.join('\n');
    let didCopy = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        didCopy = true;
      }
    } catch {
      // fall through to legacy textarea copy fallback
    }
    if (!didCopy && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = textToCopy;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore
      }
    }
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const toggleTab = (tab: Exclude<SheetTab, 'none'>) => {
    if (activeTab === tab) {
      setActiveTab('none');
      return;
    }
    setActiveTab(tab);
    if (tab === 'interlinear') {
      onRequestInterlinear();
    } else if (tab === 'calvin') {
      onRequestCalvin?.();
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
          <div className="sheet-header-action-group">
            {(onPrevVerse || onNextVerse) && (
              <div className="sheet-verse-stepper" role="group" aria-label="切换经节">
                <button
                  type="button"
                  className="icon-btn sheet-step-btn"
                  disabled={!canPrevVerse}
                  onClick={onPrevVerse}
                  title={uiCopy.calvinPrevVerse}
                  aria-label={uiCopy.calvinPrevVerse}
                  data-testid="sheet-prev-verse"
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="icon-btn sheet-step-btn"
                  disabled={!canNextVerse}
                  onClick={onNextVerse}
                  title={uiCopy.calvinNextVerse}
                  aria-label={uiCopy.calvinNextVerse}
                  data-testid="sheet-next-verse"
                >
                  ›
                </button>
              </div>
            )}
            <button
              type="button"
              className="nav-pill sheet-copy-btn"
              onClick={handleCopyVerse}
              data-testid="sheet-copy"
            >
              {copied ? uiCopy.copiedText : uiCopy.copyVerse}
            </button>
            <button
              type="button"
              className="nav-pill sheet-share-btn"
              onClick={() => onShareVerse(verse)}
              data-testid="sheet-share"
            >
              {uiCopy.share}
            </button>
          </div>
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

              {hasCalvinCommentary && (
                <button
                  type="button"
                  className={`nav-pill sheet-secondary-btn ${activeTab === 'calvin' ? 'active-pill' : ''} ${hasVerseCalvinDigest ? 'has-clarity' : ''}`}
                  aria-pressed={activeTab === 'calvin'}
                  onClick={() => toggleTab('calvin')}
                  data-testid="sheet-calvin"
                >
                  <span>{uiCopy.calvinTabBtn}</span>
                  {hasVerseCalvinDigest && (
                    <span className="sheet-clarity-badge" aria-label="含逐节中文精要" title="含逐节中文精要">
                      ✦
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          <VerseStudyPanel
            verse={verse}
            chapter={chapter}
            uiLocale={uiLocale}
            uiCopy={uiCopy}
            activeTab={activeTab}
            studyEntry={studyEntry}
            clarityNote={clarityNote}
            tyndaleNote={tyndaleNote}
            tskNote={tskNote}
            interlinearWords={interlinearWords}
            interlinearLoading={interlinearLoading}
            calvinCommentary={calvinCommentary}
            calvinLoading={calvinLoading}
            calvinError={calvinError}
            calvinViewMode={calvinViewMode}
            onChangeCalvinViewMode={onChangeCalvinViewMode}
            institutesRefs={
              institutesRefs?.filter(
                (r) => r.verse >= verse.verseStart && r.verse <= verse.verseEnd,
              ) || []
            }
            onOpenInstitutes={onOpenInstitutes}
            onSelectCalvinTab={() => toggleTab('calvin')}
            onOpenFullCalvin={onOpenFullCalvin}
            onUpdateStudy={onUpdateStudy}
            onJumpToRef={onJumpToRef}
          />
        </div>
      )}
    </SheetShell>
  );
}
