import { useEffect, useRef, useState } from 'react';
import { resolveVerseMetaForLang, type ScriptureBlock } from '../lib/paragraphBlocks';
import { makeVerseKey, type HighlightColor, type VerseStudyEntry } from '../lib/studyStorage';
import type {
  AlignedVerse,
  AppMode,
  ClarityNote,
  InterlinearWord,
  ZhScript,
} from '../lib/types';
import { VerseStudyPanel, type StudyDrawerTab } from './VerseStudyPanel';

interface ParagraphBlockViewProps {
  block: ScriptureBlock;
  bookId: string;
  chapter: number;
  appMode: AppMode;
  lang: 'zh-only' | 'en-only';
  zhScript: ZhScript;
  activeAudioVerse: number | null;
  highlightVerse: number | null;
  selectedVerse: number | null;
  onSelectVerse: (verseStart: number | null) => void;
  studyEntries: Record<string, VerseStudyEntry>;
  clarityByVerse: Map<number, ClarityNote>;
  tyndaleNotes: Record<string, string>;
  tskNotes: Record<string, string>;
  interlinearByVerse?: Record<string, InterlinearWord[]>;
  interlinearLoading?: boolean;
  onRequestInterlinear: () => void;
  onPlayFromIndex: (verseIndex: number) => void;
  onShareVerse: (verse: AlignedVerse) => void;
  onUpdateStudy?: (
    verse: AlignedVerse,
    patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
  ) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

export function ParagraphBlockView({
  block,
  bookId,
  chapter,
  appMode,
  lang,
  zhScript,
  activeAudioVerse,
  highlightVerse,
  selectedVerse,
  onSelectVerse,
  studyEntries,
  clarityByVerse,
  tyndaleNotes,
  tskNotes,
  interlinearByVerse,
  interlinearLoading,
  onRequestInterlinear,
  onPlayFromIndex,
  onShareVerse,
  onUpdateStudy,
  onJumpToRef,
}: ParagraphBlockViewProps) {
  const [drawerTab, setDrawerTab] = useState<StudyDrawerTab>('none');
  // Tab requested together with a selection change (e.g. the ✦ clarity cue) that must survive the reset effect below
  const pendingTabRef = useRef<StudyDrawerTab | null>(null);

  const selectedItem =
    appMode === 'study' && selectedVerse != null
      ? block.items.find((it) => it.verse.verseStart === selectedVerse) || null
      : null;

  // Reset drawer when selected verse changes or user leaves Study mode
  useEffect(() => {
    const pending = pendingTabRef.current;
    pendingTabRef.current = null;
    setDrawerTab(pending ?? 'none');
  }, [appMode, selectedVerse, bookId, chapter]);

  const isEn = lang === 'en-only';
  const isReadMode = appMode === 'read';
  const isListenMode = appMode === 'listen';
  const isStudyMode = appMode === 'study';

  const renderVerseSpan = (
    verse: AlignedVerse,
    verseIndex: number,
    posInBlock: number,
  ) => {
    const meta = resolveVerseMetaForLang(verse, lang, zhScript);
    const text = meta.text || (isEn ? '' : '（本译本未单独分节）');
    const isActiveAudio = activeAudioVerse === verse.verseStart;
    const isHighlighted = highlightVerse === verse.verseStart;
    const isSelected = isStudyMode && selectedVerse === verse.verseStart;
    const studyEntry = studyEntries[makeVerseKey(bookId, chapter, verse.verseStart)];
    const userHl = studyEntry?.highlight ? `user-hl-${studyEntry.highlight}` : '';
    const clarityNote = clarityByVerse.get(verse.verseStart);

    const verseSpan = (
      <span
        key={`${bookId}-${chapter}-${verse.verseStart}-${verse.verseLabel}`}
        id={`v-${verse.verseStart}`}
        data-testid={`verse-row-${verse.verseStart}`}
        className={[
          'flow-verse',
          block.kind === 'poetry' ? 'flow-verse-poetry' : 'flow-verse-prose',
          `mode-${appMode}`,
          posInBlock === 0 ? 'is-block-first' : '',
          userHl,
          isActiveAudio ? 'is-active-audio' : '',
          isHighlighted ? 'is-highlighted' : '',
          isSelected ? 'is-selected-study' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        tabIndex={isReadMode ? undefined : 0}
        aria-current={isSelected ? 'true' : undefined}
        title={isListenMode ? (isEn ? `Play from verse ${verse.verseLabel}` : `从第 ${verse.verseLabel} 节开始播放`) : undefined}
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
          if (target?.closest('button, a')) return;
          if (window.getSelection()?.toString()) return;
          if (isListenMode) {
            e.stopPropagation();
            onPlayFromIndex(verseIndex);
            return;
          }
          if (isStudyMode) {
            e.stopPropagation();
            onSelectVerse(isSelected ? null : verse.verseStart);
          }
        }}
      >
        <sup className="flow-verse-num">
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
          {isStudyMode && clarityNote && !isSelected && (
            <button
              type="button"
              className="flow-clarity-dot"
              title="查看译文亮点"
              aria-label={`View clarity note for verse ${verse.verseLabel}`}
              data-testid={`clarity-cue-${verse.verseStart}`}
              onClick={(e) => {
                e.stopPropagation();
                if (selectedVerse === verse.verseStart) {
                  setDrawerTab('cuv');
                } else {
                  pendingTabRef.current = 'cuv';
                  onSelectVerse(verse.verseStart);
                }
              }}
            >
              ✦
            </button>
          )}
        </sup>
        {text}
      </span>
    );

    if (block.kind === 'prose' && isEn && posInBlock > 0) {
      return (
        <span key={`wrap-${verse.verseStart}-${verseIndex}`}>
          {' '}
          {verseSpan}
        </span>
      );
    }
    return verseSpan;
  };

  return (
    <div
      className={`scripture-flow-block block-${block.kind} ${selectedItem ? 'has-selected-verse' : ''}`}
      data-testid={block.kind === 'poetry' ? 'poetry-stanza-block' : 'prose-paragraph-block'}
    >
      {block.heading && (
        <div className="section-heading-row flow-heading-row">
          <div className={isEn ? 'section-heading-en' : 'section-heading-zh'}>{block.heading}</div>
        </div>
      )}

      {block.kind === 'prose' ? (
        <p
          className={`prose-paragraph ${isEn ? 'verse-en prose-en' : 'verse-zh prose-zh'} mode-${appMode}`}
          data-testid="prose-paragraph"
        >
          {block.items.map((it, pos) => renderVerseSpan(it.verse, it.index, pos))}
        </p>
      ) : (
        <div
          className={`poetry-stanza ${isEn ? 'verse-en poetry-en' : 'verse-zh poetry-zh'} mode-${appMode}`}
          data-testid="poetry-stanza"
        >
          {block.items.map((it, pos) => renderVerseSpan(it.verse, it.index, pos))}
        </div>
      )}

      {selectedItem && (
        <div
          className="flow-study-tray"
          onClick={(e) => e.stopPropagation()}
        >
          <VerseStudyPanel
            verse={selectedItem.verse}
            layout={lang}
            drawerTab={drawerTab}
            onChangeDrawerTab={setDrawerTab}
            studyEntry={studyEntries[makeVerseKey(bookId, chapter, selectedItem.verse.verseStart)]}
            clarityNote={clarityByVerse.get(selectedItem.verse.verseStart)}
            tyndaleNote={tyndaleNotes[String(selectedItem.verse.verseStart)]}
            tskNote={tskNotes[String(selectedItem.verse.verseStart)]}
            interlinearWords={interlinearByVerse?.[String(selectedItem.verse.verseStart)]}
            interlinearLoading={interlinearLoading}
            onRequestInterlinear={onRequestInterlinear}
            onPlayFromHere={() => onPlayFromIndex(selectedItem.index)}
            onShareVerse={onShareVerse}
            onClose={() => onSelectVerse(null)}
            onUpdateStudy={onUpdateStudy}
            onJumpToRef={onJumpToRef}
            contextBadge={isEn ? `v.${selectedItem.verse.verseLabel}` : `第 ${selectedItem.verse.verseLabel} 节`}
          />
        </div>
      )}
    </div>
  );
}
