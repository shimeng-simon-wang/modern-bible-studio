import { useEffect, useId, useMemo, useState } from 'react';
import { parseTskReferences } from '../lib/refJump';
import {
  HIGHLIGHT_SWATCHES,
  type HighlightColor,
  type VerseStudyEntry,
} from '../lib/studyStorage';
import type {
  AlignedVerse,
  AppMode,
  ClarityNote,
  InterlinearWord,
  LayoutMode,
  ZhScript,
} from '../lib/types';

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
  const noteInputId = useId();
  const [drawerTab, setDrawerTab] = useState<'none' | 'cuv' | 'interlinear' | 'notes' | 'study'>('none');
  const [draftNote, setDraftNote] = useState(studyEntry?.note || '');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);

  useEffect(() => {
    setDraftNote(studyEntry?.note || '');
  }, [studyEntry?.note, verse.verseStart]);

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

  const parsedTskRefs = useMemo(() => (tskNote ? parseTskReferences(tskNote, 18) : []), [tskNote]);

  const toggleTab = (tab: 'cuv' | 'interlinear' | 'notes' | 'study') => {
    if (!isSelected) {
      onSelectVerse(verse.verseStart);
    }
    if (drawerTab === tab) {
      setDrawerTab('none');
      return;
    }
    setDrawerTab(tab);
    if (tab === 'interlinear') {
      onRequestInterlinear();
    }
  };

  const handleToggleBookmark = () => {
    onUpdateStudy?.(verse, {
      highlight: studyEntry?.highlight,
      bookmarked: !studyEntry?.bookmarked,
      note: studyEntry?.note,
    });
  };

  const handleSetHighlight = (color?: HighlightColor) => {
    const nextColor = studyEntry?.highlight === color ? undefined : color;
    onUpdateStudy?.(verse, {
      highlight: nextColor,
      bookmarked: studyEntry?.bookmarked,
      note: studyEntry?.note,
    });
  };

  const handleSaveNote = () => {
    onUpdateStudy?.(verse, {
      highlight: studyEntry?.highlight,
      bookmarked: studyEntry?.bookmarked,
      note: draftNote,
    });
    setNoteSavedFlash(true);
    setTimeout(() => setNoteSavedFlash(false), 1800);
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
        className={`verse-row mode-${appMode} ${verse.paragraphBreak ? 'paragraph-gap' : ''} ${userHighlightClass} ${isActiveAudio ? 'is-active-audio' : ''} ${isHighlighted ? 'is-highlighted' : ''} ${showStudyActions ? 'is-selected-study' : ''} ${showDrawer ? 'has-open-drawer' : ''}`}
        data-testid={`verse-row-${verse.verseStart}`}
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
                  <span className="verse-audio-pulse" aria-label="Currently reading" title="正在朗读本节" />
                )}
                {isStudyMode && studyEntry?.bookmarked && (
                  <span className="verse-mark-star" title="已添加书签" aria-label="Bookmarked">
                    ★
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
                  <span className="verse-audio-pulse" aria-label="Currently reading" title="Currently reading aloud" />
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
                  toggleTab('cuv');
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
                  toggleTab('study');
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
          <div
            className="verse-actions"
            role="toolbar"
            aria-label={`Verse ${verse.verseLabel} study tools`}
            data-testid={`verse-actions-${verse.verseStart}`}
          >
            <button
              type="button"
              className="micro-btn"
              onClick={onPlayFromHere}
              title="Start reading aloud from this verse"
              data-testid={`play-verse-${verse.verseStart}`}
            >
              ▶ 朗读
            </button>

            {onUpdateStudy && (
              <>
                <button
                  type="button"
                  className={`micro-btn ${studyEntry?.bookmarked ? 'is-open' : ''}`}
                  onClick={handleToggleBookmark}
                  aria-pressed={Boolean(studyEntry?.bookmarked)}
                  title="Bookmark verse"
                  data-testid={`bookmark-btn-${verse.verseStart}`}
                >
                  {studyEntry?.bookmarked ? '★ 已收藏' : '☆ 收藏'}
                </button>

                <button
                  type="button"
                  className={`micro-btn ${drawerTab === 'study' || studyEntry?.highlight || studyEntry?.note ? 'is-open' : ''}`}
                  onClick={() => toggleTab('study')}
                  aria-pressed={drawerTab === 'study'}
                  title="Highlight and add private note"
                  data-testid={`note-btn-${verse.verseStart}`}
                >
                  ✎ 高亮与笔记
                </button>
              </>
            )}

            {layout !== 'three-col' && (
              <button
                type="button"
                className={`micro-btn ${drawerTab === 'cuv' ? 'is-open' : ''}`}
                onClick={() => toggleTab('cuv')}
                aria-pressed={drawerTab === 'cuv'}
                data-testid={`peek-cuv-${verse.verseStart}`}
              >
                和合本参考
              </button>
            )}

            {clarityNote && (
              <button
                type="button"
                className={`micro-btn clarity-pill ${drawerTab === 'cuv' ? 'is-open' : ''}`}
                onClick={() => toggleTab('cuv')}
                aria-pressed={drawerTab === 'cuv'}
                data-testid={`clarity-pill-${verse.verseStart}`}
              >
                ✦ 译文亮点
              </button>
            )}

            <button
              type="button"
              className={`micro-btn ${drawerTab === 'interlinear' ? 'is-open' : ''}`}
              onClick={() => toggleTab('interlinear')}
              aria-pressed={drawerTab === 'interlinear'}
              data-testid={`interlinear-btn-${verse.verseStart}`}
            >
              原文词义
            </button>

            {(tyndaleNote || tskNote || verse.footnotes.cmncbs.length > 0 || verse.footnotes.bsb.length > 0) && (
              <button
                type="button"
                className={`micro-btn ${drawerTab === 'notes' ? 'is-open' : ''}`}
                onClick={() => toggleTab('notes')}
                aria-pressed={drawerTab === 'notes'}
                data-testid={`notes-btn-${verse.verseStart}`}
              >
                注释与串珠
              </button>
            )}

            <button
              type="button"
              className="micro-btn"
              onClick={() => onShareVerse(verse)}
              data-testid={`share-verse-${verse.verseStart}`}
            >
              分享卡片
            </button>

            <button
              type="button"
              className="micro-btn verse-actions-close"
              onClick={() => onSelectVerse(null)}
              aria-label="Close verse study tools"
              title="收起经节工具 (Esc)"
              data-testid={`close-verse-actions-${verse.verseStart}`}
            >
              ✕
            </button>
          </div>
        )}

        {showDrawer && drawerTab === 'study' && onUpdateStudy && (
          <div className="verse-drawer study-drawer" data-testid={`study-drawer-${verse.verseStart}`}>
            <div className="study-swatch-row">
              <span className="verse-drawer-label">经文高亮 · Highlight</span>
              <div className="swatch-picker" role="group" aria-label="Verse highlight colors">
                {HIGHLIGHT_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    className={`swatch-btn ${studyEntry?.highlight === sw.id ? 'is-selected' : ''}`}
                    onClick={() => handleSetHighlight(sw.id)}
                    aria-pressed={studyEntry?.highlight === sw.id}
                    title={`${sw.labelZh} (${sw.labelEn})`}
                    data-testid={`highlight-${sw.id}-${verse.verseStart}`}
                  >
                    <span className="swatch-dot" style={{ backgroundColor: sw.dotColor }} />
                    <span>{sw.labelZh}</span>
                  </button>
                ))}
                {studyEntry?.highlight && (
                  <button
                    type="button"
                    className="micro-btn"
                    onClick={() => handleSetHighlight(undefined)}
                  >
                    清除颜色
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor={noteInputId} className="verse-drawer-label" style={{ display: 'block', marginBottom: '0.35rem' }}>
                私人灵修笔记 · Personal Note (Cmd/Ctrl+Enter 保存)
              </label>
              <textarea
                id={noteInputId}
                className="study-note-textarea"
                rows={3}
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveNote();
                  }
                }}
                placeholder="写下你的默想、祷告或查经心得…"
                data-testid={`note-textarea-${verse.verseStart}`}
              />
              <div className="study-note-actions">
                <button
                  type="button"
                  className="nav-pill active-pill"
                  onClick={handleSaveNote}
                  data-testid={`save-note-btn-${verse.verseStart}`}
                >
                  {noteSavedFlash ? '✓ 已保存' : '保存笔记'}
                </button>
                {studyEntry?.note && (
                  <button
                    type="button"
                    className="micro-btn"
                    onClick={() => {
                      setDraftNote('');
                      onUpdateStudy(verse, {
                        highlight: studyEntry.highlight,
                        bookmarked: studyEntry.bookmarked,
                        note: '',
                      });
                    }}
                  >
                    清空笔记
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {showDrawer && drawerTab === 'cuv' && (
          <div className="verse-drawer" data-testid={`cuv-drawer-${verse.verseStart}`}>
            <div>
              <div className="verse-drawer-label">新标点和合本 (CUV 1919 · Cross-Reference)</div>
              <p style={{ margin: '0.25rem 0 0', fontFamily: 'var(--font-serif-zh)', lineHeight: 1.75 }}>
                {verse.cuv || '（和合本无对应节）'}
              </p>
            </div>
            {clarityNote && (
              <div style={{ paddingTop: '0.5rem', borderTop: '1px solid var(--border)' }}>
                <div className="verse-drawer-label" style={{ color: 'var(--clarity-ink)' }}>
                  ✦ 为什么现代译本更清晰 · {clarityNote.original_term}
                </div>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.88rem' }}>{clarityNote.explanation_zh}</p>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                  {clarityNote.explanation_en}
                </p>
              </div>
            )}
          </div>
        )}

        {showDrawer && drawerTab === 'interlinear' && (
          <div className="verse-drawer" data-testid={`interlinear-drawer-${verse.verseStart}`}>
            <div className="verse-drawer-label">Berean Interlinear · 希伯来文 / 希腊文逐词对照</div>
            {interlinearLoading && <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>正在加载原文逐词表…</span>}
            {!interlinearLoading && interlinearWords && interlinearWords.length > 0 && (
              <div className="interlinear-grid">
                {interlinearWords.map((w, i) => (
                  <div key={i} className="interlinear-word" title={w.grammar || undefined}>
                    <div className="interlinear-orig">{w.original}</div>
                    {w.translit && <div className="interlinear-translit">{w.translit}</div>}
                    <div className="interlinear-gloss">{w.english}</div>
                    {w.strongs && <div className="interlinear-strongs">{w.strongs}</div>}
                  </div>
                ))}
              </div>
            )}
            {!interlinearLoading && (!interlinearWords || interlinearWords.length === 0) && (
              <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>本节暂无逐词原文缓存。</span>
            )}
          </div>
        )}

        {showDrawer && drawerTab === 'notes' && (
          <div className="verse-drawer" data-testid={`notes-drawer-${verse.verseStart}`}>
            {verse.footnotes.cmncbs.length > 0 && (
              <div>
                <div className="verse-drawer-label">当代译本脚注</div>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem' }}>{verse.footnotes.cmncbs.join(' · ')}</p>
              </div>
            )}
            {verse.footnotes.bsb.length > 0 && (
              <div>
                <div className="verse-drawer-label">BSB Footnotes</div>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem' }}>{verse.footnotes.bsb.join(' · ')}</p>
              </div>
            )}
            {tyndaleNote && (
              <div>
                <div className="verse-drawer-label">Tyndale Open Study Notes</div>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', lineHeight: 1.6 }}>{tyndaleNote}</p>
              </div>
            )}
            {tskNote && (
              <div>
                <div className="verse-drawer-label">Treasury of Scripture Knowledge · 串珠经文（点击直达）</div>
                {parsedTskRefs.length > 0 && onJumpToRef ? (
                  <div className="tsk-pills-row" data-testid={`tsk-pills-${verse.verseStart}`}>
                    {parsedTskRefs.map((ref, idx) => (
                      <button
                        key={`${ref.bookId}-${ref.chapter}-${ref.verseStart}-${idx}`}
                        type="button"
                        className="tsk-ref-pill"
                        onClick={() => onJumpToRef(ref.bookId, ref.chapter, ref.verseStart)}
                        data-testid={`tsk-ref-pill-${verse.verseStart}-${idx}`}
                      >
                        {ref.label} ↗
                      </button>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)', whiteSpace: 'pre-line' }}>
                    {tskNote.slice(0, 600)}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </article>
    </>
  );
}
