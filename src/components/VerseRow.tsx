import { useVerseInteraction } from '../hooks/useVerseInteraction';
import type { VerseStudyEntry } from '../lib/studyStorage';
import type { AlignedVerse, LayoutMode, ZhScript } from '../lib/types';
import { VerseNumber } from './VerseNumber';

interface VerseRowProps {
  verse: AlignedVerse;
  zhScript: ZhScript;
  layout: LayoutMode;
  focusMode: boolean;
  showVerseNumbers: boolean;
  showHeadings: boolean;
  isActiveAudio: boolean;
  isHighlighted: boolean;
  isSelected: boolean;
  hasClarity: boolean;
  studyEntry?: VerseStudyEntry;
  onSelectVerse: (verseStart: number | null) => void;
}

export function VerseRow({
  verse,
  zhScript,
  layout,
  focusMode,
  showVerseNumbers,
  showHeadings,
  isActiveAudio,
  isHighlighted,
  isSelected,
  hasClarity,
  studyEntry,
  onSelectVerse,
}: VerseRowProps) {
  const interaction = useVerseInteraction({
    verseStart: verse.verseStart,
    isSelected,
    onSelectVerse,
  });

  const zhText = zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs;
  const headingZh = zhScript === 'cmncbt' ? verse.headings.cmncbt : verse.headings.cmncbs;
  const headingEn = verse.headings.bsb;
  const hasHeading =
    showHeadings &&
    (layout === 'zh-only'
      ? Boolean(headingZh)
      : layout === 'en-only'
        ? Boolean(headingEn)
        : Boolean(headingZh || headingEn));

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

  const userHighlightClass = studyEntry?.highlight ? `user-hl-${studyEntry.highlight}` : '';
  const showIndicators = !focusMode;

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
        className={`verse-row is-interactive ${hasParagraphBreak && !hasHeading ? 'paragraph-gap' : ''} ${hasPoetry ? 'is-poetry' : ''} ${userHighlightClass} ${isActiveAudio ? 'is-active-audio' : ''} ${isHighlighted ? 'is-highlighted' : ''} ${isSelected ? 'is-selected-study' : ''}`}
        data-testid={`verse-row-${verse.verseStart}`}
        {...interaction}
      >
        <div className="verse-columns">
          {layout !== 'en-only' && (
            <p className="verse-zh">
              <VerseNumber
                label={verse.verseLabel}
                className="verse-num"
                showNumber={showVerseNumbers}
                isActiveAudio={isActiveAudio}
                isBookmarked={Boolean(studyEntry?.bookmarked)}
                hasClarity={hasClarity}
                hasNote={Boolean(studyEntry?.note)}
                showIndicators={showIndicators}
              />
              {zhText || '（本译本未单独分节）'}
            </p>
          )}

          {layout !== 'zh-only' && (
            <p className="verse-en">
              <VerseNumber
                label={verse.verseLabel}
                className="verse-num"
                showNumber={showVerseNumbers}
                isActiveAudio={layout === 'en-only' && isActiveAudio}
                isBookmarked={layout === 'en-only' && Boolean(studyEntry?.bookmarked)}
                hasClarity={layout === 'en-only' && hasClarity}
                hasNote={layout === 'en-only' && Boolean(studyEntry?.note)}
                showIndicators={showIndicators}
              />
              {verse.bsb}
            </p>
          )}

          {layout === 'three-col' && (
            <p className="verse-cuv-col" data-testid={`cuv-col-${verse.verseStart}`}>
              {showVerseNumbers && <span className="verse-num">{verse.verseLabel}</span>}
              {verse.cuv}
            </p>
          )}
        </div>
      </article>
    </>
  );
}
