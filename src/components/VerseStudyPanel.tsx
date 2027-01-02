import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { resolveCalvinEntryForVerse } from '../lib/calvin';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { parseTskReferences } from '../lib/refJump';
import {
  HIGHLIGHT_SWATCHES,
  type HighlightColor,
  type VerseStudyEntry,
} from '../lib/studyStorage';
import type {
  AlignedVerse,
  CalvinChapterResponse,
  CalvinDisplayMode,
  ClarityNote,
  InstitutesBibleRef,
  InstitutesRefTarget,
  InterlinearWord,
} from '../lib/types';
import { CalvinEntryCard } from './CalvinCommentaryView';

export type SheetTab = 'none' | 'note' | 'compare' | 'interlinear' | 'notes' | 'calvin';

interface VerseStudyPanelProps {
  verse: AlignedVerse;
  chapter: number;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  activeTab: SheetTab;
  studyEntry?: VerseStudyEntry;
  clarityNote?: ClarityNote;
  tyndaleNote?: string;
  tskNote?: string;
  interlinearWords?: InterlinearWord[];
  interlinearLoading?: boolean;
  calvinCommentary?: CalvinChapterResponse | null;
  calvinLoading?: boolean;
  calvinError?: string | null;
  calvinViewMode: CalvinDisplayMode;
  onChangeCalvinViewMode: (mode: CalvinDisplayMode) => void;
  institutesRefs?: InstitutesBibleRef[];
  onOpenInstitutes?: (ref: InstitutesRefTarget) => void;
  onSelectCalvinTab?: () => void;
  onOpenFullCalvin?: () => void;
  onUpdateStudy?: (
    verse: AlignedVerse,
    patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
  ) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
}

/**
 * Drawers rendered inside VerseSheet (note/highlight editor with draft autosave,
 * merged 和合本 + 译文亮点 comparison, Berean Interlinear, John Calvin's Commentary,
 * and footnotes / Tyndale / TSK).
 */
export function VerseStudyPanel({
  verse,
  chapter,
  uiLocale,
  uiCopy,
  activeTab,
  studyEntry,
  clarityNote,
  tyndaleNote,
  tskNote,
  interlinearWords,
  interlinearLoading,
  calvinCommentary,
  calvinLoading,
  calvinError,
  calvinViewMode,
  onChangeCalvinViewMode,
  institutesRefs,
  onOpenInstitutes,
  onSelectCalvinTab,
  onOpenFullCalvin,
  onUpdateStudy,
  onJumpToRef,
}: VerseStudyPanelProps) {
  const noteInputId = useId();
  const [draftNote, setDraftNote] = useState(studyEntry?.note || '');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);

  useEffect(() => {
    setDraftNote(studyEntry?.note || '');
  }, [studyEntry?.note, verse.verseStart]);

  // Snapshot of the last committed render; cleanup below runs before it is refreshed so switching
  // verses or closing the sheet never silently loses an unsaved note draft.
  const lastCommittedRef = useRef({ verse, studyEntry, draftNote, onUpdateStudy });
  useEffect(() => {
    lastCommittedRef.current = { verse, studyEntry, draftNote, onUpdateStudy };
  });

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

  const resolvedCalvin = useMemo(
    () => resolveCalvinEntryForVerse(calvinCommentary?.entries, verse.verseStart),
    [calvinCommentary?.entries, verse.verseStart],
  );

  if (activeTab === 'none') {
    const previewDigest = resolvedCalvin?.entry.digest || calvinCommentary?.chapterDigest || null;
    const isVerseLevelPreview = Boolean(resolvedCalvin?.entry.digest);
    if (!studyEntry?.note && !previewDigest) return null;
    return (
      <div className="sheet-preview-stack">
        {studyEntry?.note && (
          <div className="sheet-saved-note-preview" data-testid="sheet-note-preview">
            <div className="verse-drawer-label">我的笔记</div>
            <p className="sheet-note-preview-text">{studyEntry.note}</p>
          </div>
        )}
        {previewDigest && onSelectCalvinTab && (
          <button
            type="button"
            className="sheet-calvin-preview-card"
            onClick={onSelectCalvinTab}
            data-testid="sheet-calvin-preview"
          >
            <div className="sheet-calvin-preview-head">
              <span className="calvin-digest-label">
                📜 {isVerseLevelPreview ? `${uiCopy.calvinTabBtn} · ${chapter}:${verse.verseStart}` : `${uiCopy.calvinTabBtn} · ${uiCopy.calvinChapterLevelTag}`}
              </span>
              <span className="sheet-calvin-preview-cta">{uiCopy.calvinVersePreviewAction}</span>
            </div>
            <p className="sheet-calvin-preview-text">
              {previewDigest.key_quote_zh ? `“${previewDigest.key_quote_zh}”` : previewDigest.summary_zh}
            </p>
          </button>
        )}
      </div>
    );
  }

  if (activeTab === 'note' && onUpdateStudy) {
    return (
      <div className="verse-drawer study-drawer" data-testid="sheet-note-drawer">
        <div className="study-swatch-row">
          <span className="verse-drawer-label">经文高亮</span>
          <div className="swatch-picker" role="group" aria-label="经文高亮颜色">
            {HIGHLIGHT_SWATCHES.map((sw) => (
              <button
                key={sw.id}
                type="button"
                className={`swatch-btn ${studyEntry?.highlight === sw.id ? 'is-selected' : ''}`}
                onClick={() => handleSetHighlight(sw.id)}
                aria-pressed={studyEntry?.highlight === sw.id}
                title={sw.labelZh}
                data-testid={`highlight-${sw.id}`}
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
          <label htmlFor={noteInputId} className="verse-drawer-label sheet-note-label">
            私人灵修笔记（⌘/Ctrl + Enter 保存）
          </label>
          <textarea
            id={noteInputId}
            className="study-note-textarea"
            rows={4}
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
            data-testid="sheet-note-textarea"
          />
          <div className="study-note-actions">
            <button
              type="button"
              className="nav-pill active-pill"
              onClick={handleSaveNote}
              data-testid="sheet-save-note-btn"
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
    );
  }

  if (activeTab === 'compare') {
    return (
      <div className="verse-drawer" data-testid="sheet-compare-drawer">
        <div>
          <div className="verse-drawer-label">和合本 (1919)</div>
          <p className="sheet-cuv-text">{verse.cuv || '（和合本无对应节）'}</p>
        </div>
        {clarityNote && (
          <div className="sheet-clarity-block">
            <div className="verse-drawer-label sheet-clarity-label">
              ✦ 译文亮点{clarityNote.original_term ? ` · ${clarityNote.original_term}` : ''}
            </div>
            <p className="sheet-clarity-zh">{clarityNote.explanation_zh}</p>
            <p className="sheet-clarity-en">{clarityNote.explanation_en}</p>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'interlinear') {
    return (
      <div className="verse-drawer" data-testid="sheet-interlinear-drawer">
        <div className="verse-drawer-label">希伯来文 / 希腊文逐词对照</div>
        {interlinearLoading && <span className="sheet-muted-note">正在加载原文逐词表…</span>}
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
          <span className="sheet-muted-note">本节暂无逐词原文缓存。</span>
        )}
      </div>
    );
  }

  if (activeTab === 'notes') {
    return (
      <div className="verse-drawer" data-testid="sheet-notes-drawer">
        {verse.footnotes.cmncbs.length > 0 && (
          <div>
            <div className="verse-drawer-label">当代译本脚注</div>
            <p className="sheet-drawer-para">{verse.footnotes.cmncbs.join(' · ')}</p>
          </div>
        )}
        {verse.footnotes.bsb.length > 0 && (
          <div>
            <div className="verse-drawer-label">英文脚注</div>
            <p className="sheet-drawer-para">{verse.footnotes.bsb.join(' · ')}</p>
          </div>
        )}
        {tyndaleNote && (
          <div>
            <div className="verse-drawer-label">英文研经注释（Tyndale）</div>
            <p className="sheet-drawer-para">{tyndaleNote}</p>
          </div>
        )}
        {tskNote && (
          <div>
            <div className="verse-drawer-label">串珠经文（点击直达）</div>
            {parsedTskRefs.length > 0 && onJumpToRef ? (
              <div className="tsk-pills-row" data-testid="sheet-tsk-pills">
                {parsedTskRefs.map((ref, idx) => (
                  <button
                    key={`${ref.bookId}-${ref.chapter}-${ref.verseStart}-${idx}`}
                    type="button"
                    className="tsk-ref-pill"
                    onClick={() => onJumpToRef(ref.bookId, ref.chapter, ref.verseStart)}
                    data-testid={`tsk-ref-pill-${idx}`}
                  >
                    {ref.label} ↗
                  </button>
                ))}
              </div>
            ) : (
              <p className="sheet-muted-note" style={{ whiteSpace: 'pre-line' }}>
                {tskNote.slice(0, 600)}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'calvin') {
    const resolved = resolvedCalvin;
    const showChapterDigestFallback = Boolean(
      !calvinLoading && !calvinError && calvinCommentary?.chapterDigest && !resolved?.entry.digest,
    );
    const hasAnyDigest = Boolean(resolved?.entry.digest || calvinCommentary?.chapterDigest);
    const hasZhTranslation = Boolean(
      resolved?.entry.paragraphsZh && resolved.entry.paragraphsZh.length === resolved.entry.paragraphs.length,
    );
    const effectiveCalvinMode =
      !hasZhTranslation && (calvinViewMode === 'zh' || calvinViewMode === 'bilingual') ? 'digest' : calvinViewMode;
    return (
      <div className="verse-drawer calvin-verse-drawer" data-testid="sheet-calvin-drawer">
        <div className="verse-drawer-label">{uiCopy.calvinSourceNote}</div>
        {!calvinLoading && !calvinError && (hasAnyDigest || hasZhTranslation) && (
          <div className="calvin-mode-bar" data-testid="sheet-calvin-mode-toggle">
            <div className="segmented calvin-mode-segmented" role="group" aria-label={uiCopy.calvinSheetTitle}>
              <button
                type="button"
                aria-pressed={effectiveCalvinMode === 'digest'}
                onClick={() => onChangeCalvinViewMode('digest')}
                data-testid="sheet-calvin-mode-digest"
              >
                {uiCopy.calvinModeDigest}
              </button>
              {hasZhTranslation && (
                <button
                  type="button"
                  aria-pressed={effectiveCalvinMode === 'zh'}
                  onClick={() => onChangeCalvinViewMode('zh')}
                  data-testid="sheet-calvin-mode-zh"
                >
                  中文全译
                </button>
              )}
              {hasZhTranslation && (
                <button
                  type="button"
                  aria-pressed={effectiveCalvinMode === 'bilingual'}
                  onClick={() => onChangeCalvinViewMode('bilingual')}
                  data-testid="sheet-calvin-mode-bilingual"
                >
                  双语对照
                </button>
              )}
              <button
                type="button"
                aria-pressed={effectiveCalvinMode === 'full'}
                onClick={() => onChangeCalvinViewMode('full')}
                data-testid="sheet-calvin-mode-full"
              >
                {hasZhTranslation ? '英文原文' : uiCopy.calvinModeFull}
              </button>
            </div>
          </div>
        )}
        {calvinLoading && <span className="sheet-muted-note">{uiCopy.calvinLoading}</span>}
        {!calvinLoading && calvinError && <span className="sheet-muted-note">{calvinError}</span>}
        {showChapterDigestFallback && calvinCommentary?.chapterDigest && (
          <div className="calvin-digest-box" data-testid="sheet-calvin-chapter-digest">
            <div className="calvin-digest-label">{uiCopy.calvinDigestBadge}</div>
            <p className="sheet-clarity-zh">{calvinCommentary.chapterDigest.summary_zh}</p>
            {calvinCommentary.chapterDigest.key_quote_zh && (
              <blockquote className="calvin-digest-quote">“{calvinCommentary.chapterDigest.key_quote_zh}”</blockquote>
            )}
            {calvinCommentary.chapterDigest.modern_en && (
              <p className="sheet-clarity-en">{calvinCommentary.chapterDigest.modern_en}</p>
            )}
          </div>
        )}
        {!calvinLoading && !calvinError && resolved && (
          <CalvinEntryCard
            entry={resolved.entry}
            chapter={chapter}
            uiLocale={uiLocale}
            uiCopy={uiCopy}
            viewMode={calvinViewMode}
            hideInlineDigest={showChapterDigestFallback}
            collapseAfter={4}
            onJumpToRef={onJumpToRef}
          />
        )}
        {!calvinLoading && !calvinError && !resolved && (
          <p className="sheet-muted-note">{uiCopy.calvinNoVerseEntry}</p>
        )}
        {institutesRefs && institutesRefs.length > 0 && onOpenInstitutes && (
          <div className="calvin-cited-block inst-verse-refs-block" data-testid="sheet-institutes-refs">
            <div className="verse-drawer-label">
              📘 {uiLocale === 'en' ? 'Cited in Calvin’s Institutes' : '《基督教要义》引用本节'}
            </div>
            <div className="tsk-pills-row">
              {institutesRefs.slice(0, 6).map((ref) => (
                <button
                  key={`${ref.book}-${ref.chapter}-${ref.section}`}
                  type="button"
                  className="tsk-ref-pill inst-ref-pill"
                  onClick={() => onOpenInstitutes({ book: ref.book, chapter: ref.chapter, section: ref.section })}
                  data-testid={`sheet-inst-ref-${ref.book}-${ref.chapter}-${ref.section}`}
                >
                  要义 {ref.roman}.{ref.chapter}.{ref.section} · {(ref.chapterTitleZh || ref.chapterTitleEn).slice(0, 14)} ↗
                </button>
              ))}
            </div>
          </div>
        )}
        {onOpenFullCalvin && (
          <div className="calvin-sheet-footer-action">
            <button
              type="button"
              className="nav-pill"
              onClick={onOpenFullCalvin}
              data-testid="sheet-open-full-calvin"
            >
              {uiCopy.calvinReadFullChapter}
            </button>
          </div>
        )}
      </div>
    );
  }

  return null;
}
