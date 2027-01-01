import { useEffect, useState } from 'react';
import type { HighlightColor, VerseStudyEntry } from '../lib/studyStorage';
import type {
  AlignedVerse,
  AppMode,
  ClarityNote,
  InterlinearWord,
  LayoutMode,
  ZhScript,
} from '../lib/types';
import { VerseStudyPanel, type StudyDrawerTab } from './VerseStudyPanel';

interface VerseRowProps {
  verse: AlignedVerse;
  appMode: AppMode;
  zhScript: ZhScript;
  layout: LayoutMode;
  isActiveAudio: boolean;
  isHighlighted: boolean;
  isSelected: boolean;
  onSelectVerse: (verseStart: number | null) => void;
  studyEntry?: VerseStudyEntry;
  clarityNote?: ClarityNote;
  tyndaleNote?: string;
  tskNote?: string;
  interlinearWords?: InterlinearWord[];
  interlinearLoading?: boolean;
  onRequestInterlinear: () => void;
  onPlayFromHere: () => void;
  onShareVerse: (verse: AlignedVerse) => void;
  onUpdateStudy?: (
    verse: AlignedVerse,
    patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
  ) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

export function VerseRow({
  verse,
  appMode,
  zhScript,
  layout,
  isActiveAudio,
  isHighlighted,
  isSelected,
  onSelectVerse,
  studyEntry,
  clarityNote,
  tyndaleNote,
  tskNote,
  interlinearWords,
  interlinearLoading,
  onRequestInterlinear,
  onPlayFromHere,
  onShareVerse,
  onUpdateStudy,
  onJumpToRef,
}: VerseRowProps) {
  const [drawerTab, setDrawerTab] = useState<StudyDrawerTab>('none');

  // Close any open study drawer whenever this verse is deselected or user leaves Study mode
  useEffect(() => {
    if (appMode !== 'study' || !isSelected) {
      setDrawerTab('none');
    }
  }, [appMode, isSelected, verse.verseStart]);

  const zhText = zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs;
  const headingZh = zhScript === 'cmncbt' ? verse.headings.cmncbt : verse.headings.cmncbs;
  const headingEn = verse.headings.bsb;
  const hasHeading =
    layout === 'zh-only'
      ? Boolean(headingZh)
      : layout === 'en-only'
        ? Boolean(headingEn)
        : Boolean(headingZh || headingEn);

  const scriptKey = zhScript === 'cmncbt' ? 'cmncbt' : 'cmncbs';
  const hasParagraphBreak =
    layout === 'zh-only'
      ? verse.paragraphBreaks
        ? verse.paragraphBreaks[scriptKey]
        : verse.paragraphBreak
      : layout === 'en-only'
        ? verse.paragraphBreaks
          ? verse.paragraphBreaks.bsb
          : verse.paragraphBreak
        : verse.paragraphBreak;
  const hasPoetry =
    layout === 'zh-only'
      ? verse.poetryFlags
        ? verse.poetryFlags[scriptKey]
        : verse.isPoetry
      : layout === 'en-only'
        ? verse.poetryFlags
          ? verse.poetryFlags.bsb
          : verse.isPoetry
        : verse.isPoetry;

  const openQuickTab = (tab: Exclude<StudyDrawerTab, 'none'>) => {
    if (!isSelected) {
      onSelectVerse(verse.verseStart);
    }
    setDrawerTab(tab);
    if (tab === 'interlinear') {
      onRequestInterlinear();
    }
  };

  const isStudyMode = appMode === 'study';
  const isListenMode = appMode === 'listen';
  const isReadMode = appMode === 'read';
  const userHighlightClass = studyEntry?.highlight ? `user-hl-${studyEntry.highlight}` : '';
  // Strictly ONE selected verse shows study actions at a time, and ONLY in Study mode!
  const showStudyActions = isStudyMode && isSelected;
  const showDrawer = isStudyMode && isSelected && drawerTab !== 'none';

  return (
    <>
      {hasHeading && (
        <div className="section-heading-row">
          {layout !== 'en-only' && <div className="section-heading-zh">{headingZh || ''}</div>}
          {layout !== 'zh-only' && <div className="section-heading-en">{headingEn || ''}</div>}
          {layout === 'three-col' && <div className="section-heading-en" style={{ opacity: 0.4 }}>和合本参考</div>}
        </div>
      )}

      <article
        id={`v-${verse.verseStart}`}
        className={`verse-row mode-${appMode} ${hasParagraphBreak && !hasHeading ? 'paragraph-gap' : ''} ${hasPoetry ? 'is-poetry' : ''} ${userHighlightClass} ${isActiveAudio ? 'is-active-audio' : ''} ${isHighlighted ? 'is-highlighted' : ''} ${showStudyActions ? 'is-selected-study' : ''} ${showDrawer ? 'has-open-drawer' : ''}`}
        data-testid={`verse-row-${verse.verseStart}`}
        tabIndex={isReadMode ? undefined : 0}
        aria-current={showStudyActions ? 'true' : undefined}
        title={isListenMode ? `从第 ${verse.verseLabel} 节开始播放 · Play from verse ${verse.verseLabel}` : undefined}
        onKeyDown={(e) => {
          if (isReadMode || e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            (e.currentTarget as HTMLElement).click();
          }
        }}
        onClick={(e) => {
          if (isReadMode) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a, input, textarea, select, label, .verse-drawer')) return;
          if (window.getSelection()?.toString()) return;
          if (isListenMode) {
            e.stopPropagation();
            onPlayFromHere();
            return;
          }
          if (isStudyMode) {
            e.stopPropagation();
            onSelectVerse(isSelected ? null : verse.verseStart);
          }
        }}
      >
        <div className="verse-columns">
          {layout !== 'en-only' && (
            <p className="verse-zh">
              <span className="verse-num">
                {verse.verseLabel}
                {isActiveAudio && (
                  <span className="verse-audio-pulse" title="正在朗读本节">
                    <span className="sr-only">Currently reading</span>
                  </span>
                )}
                {isStudyMode && studyEntry?.bookmarked && (
                  <span className="verse-mark-star" title="已添加书签">
                    <span aria-hidden="true">★</span>
                    <span className="sr-only">Bookmarked</span>
                  </span>
                )}
              </span>
              {zhText || '（本译本未单独分节）'}
            </p>
          )}

          {layout !== 'zh-only' && (
            <p className="verse-en">
              <span className="verse-num">
                {verse.verseLabel}
                {layout === 'en-only' && isActiveAudio && (
                  <span className="verse-audio-pulse" title="Currently reading aloud">
                    <span className="sr-only">Currently reading</span>
                  </span>
                )}
              </span>
              {verse.bsb}
            </p>
          )}

          {layout === 'three-col' && (
            <p className="verse-cuv-col" data-testid={`cuv-col-${verse.verseStart}`}>
              <span className="verse-num">{verse.verseLabel}</span>
              {verse.cuv}
            </p>
          )}
        </div>

        {/* Quiet 1-tap play hover cue in Listen mode (no layout shift, never stuck!) */}
        {isListenMode && !isActiveAudio && (
          <span className="verse-listen-cue" aria-hidden="true">
            ▶ 朗读
          </span>
        )}

        {/* Quiet inline study cues on unselected verses in Study mode */}
        {isStudyMode && !isSelected && (clarityNote || studyEntry?.note) && (
          <div className="verse-quiet-cues">
            {clarityNote && (
              <button
                type="button"
                className="micro-btn clarity-pill"
                onClick={(e) => {
                  e.stopPropagation();
                  openQuickTab('cuv');
                }}
                data-testid={`clarity-cue-${verse.verseStart}`}
              >
                ✦ 译文亮点
              </button>
            )}
            {studyEntry?.note && (
              <button
                type="button"
                className="verse-note-preview"
                onClick={(e) => {
                  e.stopPropagation();
                  openQuickTab('study');
                }}
                data-testid={`verse-note-preview-${verse.verseStart}`}
              >
                <span aria-hidden="true">✎</span>
                <span>{studyEntry.note}</span>
              </button>
            )}
          </div>
        )}

        {showStudyActions && (
          <VerseStudyPanel
            verse={verse}
            layout={layout}
            drawerTab={drawerTab}
            onChangeDrawerTab={setDrawerTab}
            studyEntry={studyEntry}
            clarityNote={clarityNote}
            tyndaleNote={tyndaleNote}
            tskNote={tskNote}
            interlinearWords={interlinearWords}
            interlinearLoading={interlinearLoading}
            onRequestInterlinear={onRequestInterlinear}
            onPlayFromHere={onPlayFromHere}
            onShareVerse={onShareVerse}
            onClose={() => onSelectVerse(null)}
            onUpdateStudy={onUpdateStudy}
            onJumpToRef={onJumpToRef}
          />
        )}
      </article>
    </>
  );
}
