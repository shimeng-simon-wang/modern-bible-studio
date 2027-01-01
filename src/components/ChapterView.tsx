import { useMemo } from 'react';
import { groupVersesIntoBlocks } from '../lib/paragraphBlocks';
import { makeVerseKey, type HighlightColor, type VerseStudyEntry } from '../lib/studyStorage';
import type { ReadingPlan, ReadingPlanDay } from '../lib/readingPlans';
import type {
  AlignedVerse,
  AppMode,
  ChapterResponse,
  InterlinearResponse,
  LayoutMode,
  TextFlowMode,
  ZhScript,
} from '../lib/types';
import { layoutTranslationSummary, TRANSLATION_NAMES, zhTranslationName } from '../lib/labels';
import { InsightPanel } from './InsightPanel';
import { ParagraphBlockView } from './ParagraphBlockView';
import { VerseRow } from './VerseRow';

export type ChapterDirection = 'prev' | 'next';

interface ChapterViewProps {
  chapterData: ChapterResponse;
  bookTitleZh: string;
  appMode: AppMode;
  layout: LayoutMode;
  zhScript: ZhScript;
  textFlow: TextFlowMode;
  activeAudioVerse: number | null;
  highlightVerse: number | null;
  selectedVerse: number | null;
  studyEntries: Record<string, VerseStudyEntry>;
  interlinear: InterlinearResponse | null;
  interlinearLoading: boolean;
  matchingPlan: { plan: ReadingPlan; day: ReadingPlanDay; isCompleted: boolean } | null;
  onSelectVerse: (verse: number | null) => void;
  onRequestInterlinear: () => void;
  onPlayFromIndex: (verseIdx: number) => void;
  onShareVerse: (verse: AlignedVerse) => void;
  onUpdateStudy: (
    verse: AlignedVerse,
    patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
  ) => void;
  onJumpToRef: (bookId: string, chapter: number, verse?: number) => void;
  onTogglePlanDay: (planId: string, dayId: string) => void;
  onJumpToVerse: (verse: number) => void;
  onJumpToCanticle: (lang: 'zh' | 'en', startVerse: number) => void;
}

/** Chapter title area, insights, superscription, column legend and the verse list. */
export function ChapterView({
  chapterData,
  bookTitleZh,
  appMode,
  layout,
  zhScript,
  textFlow,
  activeAudioVerse,
  highlightVerse,
  selectedVerse,
  studyEntries,
  interlinear,
  interlinearLoading,
  matchingPlan,
  onSelectVerse,
  onRequestInterlinear,
  onPlayFromIndex,
  onShareVerse,
  onUpdateStudy,
  onJumpToRef,
  onTogglePlanDay,
  onJumpToVerse,
  onJumpToCanticle,
}: ChapterViewProps) {
  const isSingleLang = layout === 'zh-only' || layout === 'en-only';
  const useParagraphFlow = isSingleLang && textFlow === 'paragraph';
  const hasCurated = Boolean(
    chapterData.curatedSummary || chapterData.book.has_curated_intro || chapterData.book.is_pilot,
  );

  const clarityByVerse = useMemo(() => {
    const map = new Map<number, ChapterResponse['clarityNotes'][number]>();
    for (const note of chapterData.clarityNotes || []) {
      map.set(note.verse_start, note);
    }
    return map;
  }, [chapterData]);

  const scriptureBlocks = useMemo(() => {
    if (!useParagraphFlow) return [];
    return groupVersesIntoBlocks(chapterData.verses, layout === 'en-only' ? 'en-only' : 'zh-only', zhScript);
  }, [chapterData, layout, useParagraphFlow, zhScript]);

  return (
    <>
      <header className={`chapter-hero chapter-hero-${appMode}`}>
        <div className="chapter-hero-top">
          <div className="chapter-title-wrap">
            <h1 className="chapter-title-zh" data-testid="chapter-heading">
              {bookTitleZh} 第 {chapterData.chapter} 章
            </h1>
            <span className="chapter-title-en">
              {chapterData.book.name_en} {chapterData.chapter}
            </span>
            {appMode === 'study' && hasCurated && (
              <span className="pilot-badge" data-testid="pilot-badge">
                {isSingleLang ? '✦ 精读' : '✦ 双语精读'}
              </span>
            )}
          </div>
        </div>

        {appMode !== 'read' && (
          <p className="chapter-subtitle">
            {chapterData.book.genre_zh} · {layoutTranslationSummary(layout, zhScript)}
          </p>
        )}
      </header>

      <InsightPanel
        appMode={appMode}
        layout={layout}
        data={chapterData}
        matchingPlan={matchingPlan}
        onTogglePlanDay={onTogglePlanDay}
        onJumpToVerse={onJumpToVerse}
        onJumpToCanticle={onJumpToCanticle}
      />

      {(chapterData.superscriptions.cmncbs || chapterData.superscriptions.bsb) && (
        <div className="superscription-banner">
          {layout !== 'en-only' && (
            <div className="superscription-zh">
              {zhScript === 'cmncbt' ? chapterData.superscriptions.cmncbt : chapterData.superscriptions.cmncbs}
            </div>
          )}
          {layout !== 'zh-only' && chapterData.superscriptions.bsb && (
            <div className="superscription-en">{chapterData.superscriptions.bsb}</div>
          )}
        </div>
      )}

      {appMode === 'study' && !isSingleLang && (
        <div className={`columns-legend layout-${layout}`} aria-hidden="true">
          <span title={zhScript === 'cmncbt' ? 'cmncbt (2023)' : 'cmncbs (2022)'}>{zhTranslationName(zhScript)}</span>
          <span title="Berean Standard Bible (2023)">{TRANSLATION_NAMES.bsb}</span>
          {layout === 'three-col' && <span title="CUV (1919)">{TRANSLATION_NAMES.cuv} (1919)</span>}
        </div>
      )}

      <section
        className={useParagraphFlow ? 'verses-flow-list' : 'verses-list'}
        aria-label="Scripture text"
        data-text-flow={useParagraphFlow ? 'paragraph' : 'verse'}
      >
        {useParagraphFlow
          ? scriptureBlocks.map((block) => (
              <ParagraphBlockView
                key={`${chapterData.book.id}-${chapterData.chapter}-${block.id}`}
                block={block}
                bookId={chapterData.book.id}
                chapter={chapterData.chapter}
                appMode={appMode}
                lang={layout === 'en-only' ? 'en-only' : 'zh-only'}
                zhScript={zhScript}
                activeAudioVerse={activeAudioVerse}
                highlightVerse={highlightVerse}
                selectedVerse={selectedVerse}
                onSelectVerse={onSelectVerse}
                studyEntries={studyEntries}
                clarityByVerse={clarityByVerse}
                tyndaleNotes={chapterData.studyNotes.tyndale}
                tskNotes={chapterData.studyNotes.tsk}
                interlinearByVerse={interlinear?.verses}
                interlinearLoading={interlinearLoading}
                onRequestInterlinear={onRequestInterlinear}
                onPlayFromIndex={onPlayFromIndex}
                onShareVerse={onShareVerse}
                onUpdateStudy={onUpdateStudy}
                onJumpToRef={onJumpToRef}
              />
            ))
          : chapterData.verses.map((v, idx) => (
              <VerseRow
                key={`${chapterData.book.id}-${chapterData.chapter}-${v.verseStart}-${v.verseLabel}`}
                verse={v}
                appMode={appMode}
                zhScript={zhScript}
                layout={layout}
                isActiveAudio={activeAudioVerse === v.verseStart}
                isHighlighted={highlightVerse === v.verseStart}
                isSelected={selectedVerse === v.verseStart}
                onSelectVerse={onSelectVerse}
                studyEntry={studyEntries[makeVerseKey(chapterData.book.id, chapterData.chapter, v.verseStart)]}
                clarityNote={clarityByVerse.get(v.verseStart)}
                tyndaleNote={chapterData.studyNotes.tyndale[String(v.verseStart)]}
                tskNote={chapterData.studyNotes.tsk[String(v.verseStart)]}
                interlinearWords={interlinear?.verses[String(v.verseStart)]}
                interlinearLoading={interlinearLoading}
                onRequestInterlinear={onRequestInterlinear}
                onPlayFromHere={() => onPlayFromIndex(idx)}
                onShareVerse={onShareVerse}
                onUpdateStudy={onUpdateStudy}
                onJumpToRef={onJumpToRef}
              />
            ))}
      </section>
    </>
  );
}
