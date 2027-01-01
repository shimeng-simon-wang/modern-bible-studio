import { useMemo } from 'react';
import { groupVersesIntoBlocks } from '../lib/paragraphBlocks';
import { makeVerseKey, type VerseStudyEntry } from '../lib/studyStorage';
import type { ReadingPlan, ReadingPlanDay } from '../lib/readingPlans';
import type {
  ChapterResponse,
  LayoutMode,
  TextFlowMode,
  ZhScript,
} from '../lib/types';
import { layoutTranslationSummary, TRANSLATION_NAMES, zhTranslationName } from '../lib/labels';
import { ChapterChips, type InsightSheetTab } from './ChapterChips';
import { ParagraphBlockView } from './ParagraphBlockView';
import { VerseRow } from './VerseRow';

export type ChapterDirection = 'prev' | 'next';

interface ChapterViewProps {
  chapterData: ChapterResponse;
  bookTitleZh: string;
  focusMode: boolean;
  layout: LayoutMode;
  zhScript: ZhScript;
  textFlow: TextFlowMode;
  activeAudioVerse: number | null;
  highlightVerse: number | null;
  selectedVerse: number | null;
  studyEntries: Record<string, VerseStudyEntry>;
  activeInsightSheet: InsightSheetTab | null;
  matchingPlan: { plan: ReadingPlan; day: ReadingPlanDay; isCompleted: boolean } | null;
  onOpenInsightSheet: (tab: InsightSheetTab) => void;
  onSelectVerse: (verse: number | null) => void;
  onTogglePlanDay: (planId: string, dayId: string) => void;
  onJumpToVerse: (verse: number) => void;
  onJumpToCanticle: (lang: 'zh' | 'en', startVerse: number) => void;
}

/** Chapter title area, insights, superscription, column legend and the verse list. */
export function ChapterView({
  chapterData,
  bookTitleZh,
  focusMode,
  layout,
  zhScript,
  textFlow,
  activeAudioVerse,
  highlightVerse,
  selectedVerse,
  studyEntries,
  activeInsightSheet,
  matchingPlan,
  onOpenInsightSheet,
  onSelectVerse,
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
      <header className={`chapter-hero ${focusMode ? 'chapter-hero-focus' : ''}`}>
        <div className="chapter-hero-top">
          <div className="chapter-title-wrap">
            <h1 className="chapter-title-zh" data-testid="chapter-heading">
              {bookTitleZh} 第 {chapterData.chapter} 章
            </h1>
            <span className="chapter-title-en">
              {chapterData.book.name_en} {chapterData.chapter}
            </span>
            {!focusMode && hasCurated && (
              <span className="pilot-badge" data-testid="pilot-badge">
                {isSingleLang ? '✦ 精读' : '✦ 双语精读'}
              </span>
            )}
          </div>
        </div>

        {!focusMode && (
          <p className="chapter-subtitle">
            {chapterData.book.genre_zh} · {layoutTranslationSummary(layout, zhScript)}
          </p>
        )}
      </header>

      <ChapterChips
        focusMode={focusMode}
        layout={layout}
        data={chapterData}
        activeSheet={activeInsightSheet}
        matchingPlan={matchingPlan}
        onOpenInsightSheet={onOpenInsightSheet}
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

      {!focusMode && !isSingleLang && (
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
                lang={layout === 'en-only' ? 'en-only' : 'zh-only'}
                zhScript={zhScript}
                focusMode={focusMode}
                activeAudioVerse={activeAudioVerse}
                highlightVerse={highlightVerse}
                selectedVerse={selectedVerse}
                studyEntries={studyEntries}
                clarityByVerse={clarityByVerse}
                onSelectVerse={onSelectVerse}
              />
            ))
          : chapterData.verses.map((v) => (
              <VerseRow
                key={`${chapterData.book.id}-${chapterData.chapter}-${v.verseStart}-${v.verseLabel}`}
                verse={v}
                zhScript={zhScript}
                layout={layout}
                focusMode={focusMode}
                isActiveAudio={activeAudioVerse === v.verseStart}
                isHighlighted={highlightVerse === v.verseStart}
                isSelected={selectedVerse === v.verseStart}
                hasClarity={clarityByVerse.has(v.verseStart)}
                studyEntry={studyEntries[makeVerseKey(chapterData.book.id, chapterData.chapter, v.verseStart)]}
                onSelectVerse={onSelectVerse}
              />
            ))}
      </section>
    </>
  );
}
