import { useVerseInteraction } from '../hooks/useVerseInteraction';
import { resolveVerseMetaForLang, type ScriptureBlock } from '../lib/paragraphBlocks';
import { makeVerseKey, type VerseStudyEntry } from '../lib/studyStorage';
import type { AlignedVerse, ClarityNote, ZhScript } from '../lib/types';
import { VerseNumber } from './VerseNumber';

interface ParagraphBlockViewProps {
  block: ScriptureBlock;
  bookId: string;
  chapter: number;
  lang: 'zh-only' | 'en-only';
  zhScript: ZhScript;
  focusMode: boolean;
  showVerseNumbers: boolean;
  showHeadings: boolean;
  activeAudioVerse: number | null;
  highlightVerse: number | null;
  selectedVerse: number | null;
  studyEntries: Record<string, VerseStudyEntry>;
  clarityByVerse: Map<number, ClarityNote>;
  onSelectVerse: (verseStart: number | null) => void;
}

function FlowVerseSpan({
  verse,
  bookId,
  chapter,
  lang,
  zhScript,
  focusMode,
  showVerseNumbers,
  kind,
  posInBlock,
  isActiveAudio,
  isHighlighted,
  isSelected,
  hasClarity,
  studyEntry,
  onSelectVerse,
}: {
  verse: AlignedVerse;
  bookId: string;
  chapter: number;
  lang: 'zh-only' | 'en-only';
  zhScript: ZhScript;
  focusMode: boolean;
  showVerseNumbers: boolean;
  kind: ScriptureBlock['kind'];
  posInBlock: number;
  isActiveAudio: boolean;
  isHighlighted: boolean;
  isSelected: boolean;
  hasClarity: boolean;
  studyEntry?: VerseStudyEntry;
  onSelectVerse: (verseStart: number | null) => void;
}) {
  const interaction = useVerseInteraction({
    verseStart: verse.verseStart,
    isSelected,
    onSelectVerse,
  });

  const isEn = lang === 'en-only';
  const meta = resolveVerseMetaForLang(verse, lang, zhScript);
  const text = meta.text || (isEn ? '' : '（本译本未单独分节）');
  const userHl = studyEntry?.highlight ? `user-hl-${studyEntry.highlight}` : '';

  const span = (
    <span
      key={`${bookId}-${chapter}-${verse.verseStart}-${verse.verseLabel}`}
      id={`v-${verse.verseStart}`}
      data-testid={`verse-row-${verse.verseStart}`}
      className={[
        'flow-verse',
        'is-interactive',
        kind === 'poetry' ? 'flow-verse-poetry' : 'flow-verse-prose',
        posInBlock === 0 ? 'is-block-first' : '',
        userHl,
        isActiveAudio ? 'is-active-audio' : '',
        isHighlighted ? 'is-highlighted' : '',
        isSelected ? 'is-selected-study' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      {...interaction}
    >
      <VerseNumber
        as="sup"
        label={verse.verseLabel}
        className="flow-verse-num"
        showNumber={showVerseNumbers}
        isActiveAudio={isActiveAudio}
        isBookmarked={Boolean(studyEntry?.bookmarked)}
        hasClarity={hasClarity}
        hasNote={Boolean(studyEntry?.note)}
        showIndicators={!focusMode}
      />
      {text}
    </span>
  );

  if (kind === 'prose' && isEn && posInBlock > 0) {
    return (
      <span>
        {' '}
        {span}
      </span>
    );
  }
  return span;
}

export function ParagraphBlockView({
  block,
  bookId,
  chapter,
  lang,
  zhScript,
  focusMode,
  showVerseNumbers,
  showHeadings,
  activeAudioVerse,
  highlightVerse,
  selectedVerse,
  studyEntries,
  clarityByVerse,
  onSelectVerse,
}: ParagraphBlockViewProps) {
  const isEn = lang === 'en-only';

  const items = block.items.map((it, pos) => (
    <FlowVerseSpan
      key={`${bookId}-${chapter}-${it.verse.verseStart}-${it.verse.verseLabel}`}
      verse={it.verse}
      bookId={bookId}
      chapter={chapter}
      lang={lang}
      zhScript={zhScript}
      focusMode={focusMode}
      showVerseNumbers={showVerseNumbers}
      kind={block.kind}
      posInBlock={pos}
      isActiveAudio={activeAudioVerse === it.verse.verseStart}
      isHighlighted={highlightVerse === it.verse.verseStart}
      isSelected={selectedVerse === it.verse.verseStart}
      hasClarity={clarityByVerse.has(it.verse.verseStart)}
      studyEntry={studyEntries[makeVerseKey(bookId, chapter, it.verse.verseStart)]}
      onSelectVerse={onSelectVerse}
    />
  ));

  return (
    <div
      className={`scripture-flow-block block-${block.kind}`}
      data-testid={block.kind === 'poetry' ? 'poetry-stanza-block' : 'prose-paragraph-block'}
    >
      {showHeadings && block.heading && (
        <div className="section-heading-row flow-heading-row">
          <div className={isEn ? 'section-heading-en' : 'section-heading-zh'}>{block.heading}</div>
        </div>
      )}

      {block.kind === 'prose' ? (
        <p className={`prose-paragraph ${isEn ? 'verse-en prose-en' : 'verse-zh prose-zh'}`} data-testid="prose-paragraph">
          {items}
        </p>
      ) : (
        <div className={`poetry-stanza ${isEn ? 'verse-en poetry-en' : 'verse-zh poetry-zh'}`} data-testid="poetry-stanza">
          {items}
        </div>
      )}
    </div>
  );
}
