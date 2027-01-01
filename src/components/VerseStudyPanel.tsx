import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { parseTskReferences } from '../lib/refJump';
import {
  HIGHLIGHT_SWATCHES,
  type HighlightColor,
  type VerseStudyEntry,
} from '../lib/studyStorage';
import type {
  AlignedVerse,
  ClarityNote,
  InterlinearWord,
  LayoutMode,
} from '../lib/types';

export type StudyDrawerTab = 'none' | 'cuv' | 'interlinear' | 'notes' | 'study';

interface VerseStudyPanelProps {
  verse: AlignedVerse;
  layout: LayoutMode;
  drawerTab: StudyDrawerTab;
  onChangeDrawerTab: (tab: StudyDrawerTab) => void;
  studyEntry?: VerseStudyEntry;
  clarityNote?: ClarityNote;
  tyndaleNote?: string;
  tskNote?: string;
  interlinearWords?: InterlinearWord[];
  interlinearLoading?: boolean;
  onRequestInterlinear: () => void;
  onPlayFromHere: () => void;
  onShareVerse: (verse: AlignedVerse) => void;
  onClose: () => void;
  onUpdateStudy?: (
    verse: AlignedVerse,
    patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
  ) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
  /** Optional header badge shown when docked below a flowing prose paragraph */
  contextBadge?: string;
}

export function VerseStudyPanel({
  verse,
  layout,
  drawerTab,
  onChangeDrawerTab,
  studyEntry,
  clarityNote,
  tyndaleNote,
  tskNote,
  interlinearWords,
  interlinearLoading,
  onRequestInterlinear,
  onPlayFromHere,
  onShareVerse,
  onClose,
  onUpdateStudy,
  onJumpToRef,
  contextBadge,
}: VerseStudyPanelProps) {
  const noteInputId = useId();
  const [draftNote, setDraftNote] = useState(studyEntry?.note || '');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);

  useEffect(() => {
    setDraftNote(studyEntry?.note || '');
  }, [studyEntry?.note, verse.verseStart]);

  // Snapshot of the last committed render; cleanups below run before it is refreshed, so they see the
  // previous verse's entry/draft/callback when the panel closes or switches verses.
  const lastCommittedRef = useRef({ verse, studyEntry, draftNote, onUpdateStudy });
  useEffect(() => {
    lastCommittedRef.current = { verse, studyEntry, draftNote, onUpdateStudy };
  });

  // Autosave an unsaved note draft when the panel closes or moves to another verse (never silently lose typing)
  useEffect(
    () => () => {
      const snap = lastCommittedRef.current;
      const saved = (snap.studyEntry?.note || '').trim();
      if (snap.draftNote.trim() !== saved) {
        snap.onUpdateStudy?.(snap.verse, {
          highlight: snap.studyEntry?.highlight,
          bookmarked: snap.studyEntry?.bookmarked,
          note: snap.draftNote,
        });
      }
    },
    [verse.verseStart],
  );

  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    },
    [],
  );

  const parsedTskRefs = useMemo(() => (tskNote ? parseTskReferences(tskNote, 18) : []), [tskNote]);

  const toggleTab = (tab: Exclude<StudyDrawerTab, 'none'>) => {
    if (drawerTab === tab) {
      onChangeDrawerTab('none');
      return;
    }
    onChangeDrawerTab(tab);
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
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setNoteSavedFlash(false), 1800);
  };

  return (
    <>
      <div
        className="verse-actions"
        role="toolbar"
        aria-label={`Verse ${verse.verseLabel} study tools`}
        data-testid={`verse-actions-${verse.verseStart}`}
      >
        {contextBadge && (
          <span className="verse-actions-badge" aria-hidden="true">
            {contextBadge}
          </span>
        )}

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
          onClick={onClose}
          aria-label="Close verse study tools"
          title="收起经节工具 (Esc)"
          data-testid={`close-verse-actions-${verse.verseStart}`}
        >
          ✕
        </button>
      </div>

      {drawerTab === 'study' && onUpdateStudy && (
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

      {drawerTab === 'cuv' && (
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

      {drawerTab === 'interlinear' && (
        <div className="verse-drawer" data-testid={`interlinear-drawer-${verse.verseStart}`}>
          <div className="verse-drawer-label">Berean Interlinear · 希伯来文 / 希腊文逐词对照</div>
          {interlinearLoading && <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>正在加载原文逐词表…</span>}
          {!interlinearLoading && interlinearWords && interlinearWords.length > 0 && (
            <div className="interlinear-grid">
              {interlinearWords.map((w, i) => (
                <div key={i} className="interlinear-word" title={w.grammar || undefined}>
                  {(() => {
                    const isHebrew = /[\u0590-\u05FF]/.test(w.original);
                    // NFC-compose Greek accents; drop Hebrew cantillation marks (U+0591–U+05AF), which most
                    // system fonts lack and render as stacked tofu boxes (vowel points are kept)
                    const display = isHebrew
                      ? w.original.normalize('NFC').replace(/[\u0591-\u05AF\u05BD\u05C0\u05C3]/g, '')
                      : w.original.normalize('NFC');
                    return (
                      <div
                        className={`interlinear-orig ${isHebrew ? 'is-hebrew' : 'is-greek'}`}
                        lang={isHebrew ? 'hbo' : 'grc'}
                        dir={isHebrew ? 'rtl' : 'ltr'}
                      >
                        {display}
                      </div>
                    );
                  })()}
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

      {drawerTab === 'notes' && (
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
    </>
  );
}
