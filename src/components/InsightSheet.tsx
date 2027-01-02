import type { UiCopy, UiLocale } from '../lib/i18n';
import type { CalvinChapterResponse, CalvinDisplayMode, ChapterResponse, InstitutesRefTarget } from '../lib/types';
import { CalvinChapterView } from './CalvinCommentaryView';
import type { InsightSheetTab } from './ChapterChips';
import { SheetShell } from './SheetShell';

interface InsightSheetProps {
  tab: InsightSheetTab | null;
  data: ChapterResponse | null;
  bookTitleZh: string;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  calvinCommentary: CalvinChapterResponse | null;
  calvinLoading: boolean;
  calvinError?: string | null;
  calvinViewMode: CalvinDisplayMode;
  onChangeCalvinViewMode: (mode: CalvinDisplayMode) => void;
  onChangeTab: (tab: InsightSheetTab) => void;
  onJumpToVerse: (verseStart: number) => void;
  onJumpToRef?: (bookId: string, chapter: number, verseStart: number) => void;
  onOpenInstitutes?: (ref: InstitutesRefTarget) => void;
  onClose: () => void;
}

/**
 * Chapter Guide, Book Introduction, and John Calvin's Commentary rendered inside
 * the shared SheetShell (right dock on desktop, swipeable bottom sheet on mobile).
 */
export function InsightSheet({
  tab,
  data,
  bookTitleZh,
  uiLocale,
  uiCopy,
  calvinCommentary,
  calvinLoading,
  calvinError,
  calvinViewMode,
  onChangeCalvinViewMode,
  onChangeTab,
  onJumpToVerse,
  onJumpToRef,
  onOpenInstitutes,
  onClose,
}: InsightSheetProps) {
  const open = Boolean(tab && data);
  const curatedSummary = data?.curatedSummary || null;
  const clarityNotes = data?.clarityNotes || [];
  const institutesRefs = data?.institutesRefs || [];
  const uniqueInstitutesRefs = institutesRefs.filter(
    (r, idx, arr) => arr.findIndex((x) => x.book === r.book && x.chapter === r.chapter && x.section === r.section) === idx,
  );
  const book = data?.book;
  const bookIntro = book?.curated_intro || null;
  const hasGuide = Boolean(curatedSummary);
  const hasIntro = Boolean(bookIntro || book?.tyndale_intro);
  const hasCalvin = Boolean(data?.hasCalvinCommentary);
  const calvinBookLens = data?.calvinBookLens || null;
  const calvinChapterPreview = data?.calvinChapterPreview || null;
  const availableTabCount = Number(hasGuide) + Number(hasIntro) + Number(hasCalvin);

  const title =
    tab === 'calvin'
      ? `${bookTitleZh} ${data?.chapter || ''} · ${uiCopy.calvinSheetTitle}`
      : tab === 'guide'
        ? curatedSummary
          ? `本章导读 · ${curatedSummary.title_zh}`
          : `${bookTitleZh} 第 ${data?.chapter || ''} 章导读`
        : `${bookTitleZh} 书卷简介`;

  const subtitle =
    tab === 'calvin'
      ? book
        ? `John Calvin on ${book.name_en} ${data?.chapter || ''}`
        : undefined
      : tab === 'guide'
        ? curatedSummary?.title_en
        : book
          ? `${book.name_en} · ${book.genre_zh}`
          : undefined;

  return (
    <SheetShell
      open={open}
      title={title}
      subtitle={subtitle}
      testId="insight-sheet"
      onClose={onClose}
      returnFocus={() =>
        document.querySelector<HTMLElement>(
          tab === 'intro'
            ? '[data-testid="chapter-chip-intro"]'
            : tab === 'calvin'
              ? '[data-testid="chapter-chip-calvin"]'
              : '[data-testid="chapter-chip-guide"]',
        )
      }
    >
      {data && tab && (
        <div className="insight-sheet-body">
          {availableTabCount >= 2 && (
            <div className="segmented insight-sheet-tabs" role="group" aria-label="导读、简介与注释切换">
              {hasGuide && (
                <button
                  type="button"
                  aria-pressed={tab === 'guide'}
                  onClick={() => onChangeTab('guide')}
                  data-testid="insight-tab-guide"
                >
                  {uiCopy.chapterGuide}
                </button>
              )}
              {hasIntro && (
                <button
                  type="button"
                  aria-pressed={tab === 'intro'}
                  onClick={() => onChangeTab('intro')}
                  data-testid="insight-tab-intro"
                >
                  {uiCopy.bookIntro}
                </button>
              )}
              {hasCalvin && (
                <button
                  type="button"
                  aria-pressed={tab === 'calvin'}
                  onClick={() => onChangeTab('calvin')}
                  data-testid="insight-tab-calvin"
                >
                  {uiCopy.calvinChip}
                </button>
              )}
            </div>
          )}

          {tab === 'guide' && curatedSummary && (
            <div className="insight-sheet-section" data-testid="insight-guide-content">
              <div className="insight-sheet-summary">
                <p className="insight-zh">{curatedSummary.summary_zh}</p>
                <p className="sheet-muted-note">脉络：{curatedSummary.context_zh}</p>
                <p className="insight-en">{curatedSummary.summary_en}</p>
              </div>

              <button
                type="button"
                className="clarity-ref-btn insight-key-verse-btn"
                onClick={() => {
                  const n = Number(String(curatedSummary.key_verse_ref).match(/\d+/)?.[0] || 1);
                  onJumpToVerse(n);
                }}
                data-testid="insight-key-verse-btn"
              >
                ★ 核心经文 v.{curatedSummary.key_verse_ref}：{curatedSummary.key_verse_note_zh}
              </button>

              {hasCalvin && calvinChapterPreview && (
                <div className="calvin-digest-box calvin-guide-teaser" data-testid="guide-calvin-teaser">
                  <div className="calvin-digest-label">{uiCopy.calvinGuideTeaserLabel}</div>
                  {calvinChapterPreview.key_quote_zh ? (
                    <blockquote className="calvin-digest-quote">“{calvinChapterPreview.key_quote_zh}”</blockquote>
                  ) : (
                    <p className="sheet-clarity-zh">{calvinChapterPreview.summary_zh}</p>
                  )}
                  <div className="calvin-teaser-action-row">
                    <button
                      type="button"
                      className="clarity-ref-btn"
                      onClick={() => onChangeTab('calvin')}
                      data-testid="guide-open-calvin-btn"
                    >
                      {uiCopy.calvinReadChapterDigest}
                    </button>
                  </div>
                </div>
              )}

              {uniqueInstitutesRefs.length > 0 && onOpenInstitutes && (
                <div className="calvin-digest-box inst-guide-refs-box" data-testid="guide-institutes-refs">
                  <div className="calvin-digest-label">
                    📘 {uiLocale === 'en' ? 'Cited in Calvin’s Institutes' : '加尔文《基督教要义》引用本章'}（{uniqueInstitutesRefs.length}）
                  </div>
                  <div className="tsk-pills-row">
                    {uniqueInstitutesRefs.slice(0, 8).map((ref) => (
                      <button
                        key={`${ref.book}-${ref.chapter}-${ref.section}`}
                        type="button"
                        className="tsk-ref-pill inst-ref-pill"
                        onClick={() => onOpenInstitutes({ book: ref.book, chapter: ref.chapter, section: ref.section })}
                        data-testid={`guide-inst-ref-${ref.book}-${ref.chapter}-${ref.section}`}
                      >
                        要义 {ref.roman}.{ref.chapter}.{ref.section} · {(ref.chapterTitleZh || ref.chapterTitleEn).slice(0, 14)} ↗
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {clarityNotes.length > 0 && (
                <div className="clarity-section-flat">
                  <div className="popover-label insight-clarity-heading">
                    ✦ 现代译文亮点 · 为什么比和合本更易懂
                  </div>
                  <div className="clarity-spotlight-list">
                    {clarityNotes.map((note, idx) => (
                      <div key={`${note.verse_ref}-${idx}`} className="clarity-card" data-testid="clarity-card">
                        <div className="clarity-card-head">
                          <button
                            type="button"
                            className="clarity-ref-btn"
                            onClick={() => onJumpToVerse(note.verse_start)}
                            data-testid={`clarity-jump-btn-${note.verse_start}`}
                          >
                            第 {data.chapter}:{note.verse_ref} 节 ↗
                          </button>
                          {note.original_term && <span className="clarity-term">{note.original_term}</span>}
                        </div>

                        <div className="clarity-diff-grid insight-sheet-diff-grid">
                          <div className="diff-cell">
                            <small>和合本 (1919)</small>
                            <span>{note.cuv_phrase}</span>
                          </div>
                          <div className="diff-cell modern-cell">
                            <small>当代译本</small>
                            <strong>{note.modern_phrase}</strong>
                          </div>
                          <div className="diff-cell modern-cell">
                            <small title="Berean Standard Bible (BSB)">英文译本</small>
                            <span>{note.bsb_phrase}</span>
                          </div>
                        </div>

                        <p className="sheet-clarity-zh">{note.explanation_zh}</p>
                        <p className="sheet-clarity-en">{note.explanation_en}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'intro' && book && (
            <div className="insight-sheet-section" data-testid="insight-intro-content">
              {bookIntro ? (
                <>
                  <div>
                    <div className="popover-label">核心信息</div>
                    <p className="insight-zh insight-sheet-big-idea">{bookIntro.big_idea_zh}</p>
                    <p className="sheet-drawer-para">{bookIntro.setting_zh}</p>
                    <p className="sheet-drawer-para">
                      <strong>阅读指引：</strong>
                      {bookIntro.literary_guide_zh}
                    </p>
                  </div>

                  {calvinBookLens && (
                    <div className="calvin-digest-box calvin-book-lens-card" data-testid="intro-calvin-lens">
                      <div className="calvin-digest-label">
                        📜 {uiCopy.calvinBookLensTitle(uiLocale === 'en' ? book.name_en : bookTitleZh)}
                      </div>
                      <p className="sheet-clarity-zh">{calvinBookLens.summary_zh}</p>
                      {calvinBookLens.key_quote_zh && (
                        <blockquote className="calvin-digest-quote">“{calvinBookLens.key_quote_zh}”</blockquote>
                      )}
                      {calvinBookLens.modern_en && (
                        <p className="sheet-clarity-en">{calvinBookLens.modern_en}</p>
                      )}
                      {hasCalvin && (
                        <div className="calvin-teaser-action-row">
                          <button
                            type="button"
                            className="clarity-ref-btn"
                            onClick={() => onChangeTab('calvin')}
                            data-testid="intro-open-calvin-btn"
                          >
                            {uiCopy.calvinReadChapterDigest}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="insight-sheet-en-block">
                    <div className="popover-label">Big Idea &amp; Reading Guide</div>
                    <p className="insight-en insight-sheet-big-idea">{bookIntro.big_idea_en}</p>
                    <p className="sheet-clarity-en">{bookIntro.setting_en}</p>
                    <p className="sheet-clarity-en">
                      <strong>How to read:</strong> {bookIntro.literary_guide_en}
                    </p>
                  </div>

                  <div className="why-modern-callout">
                    <strong>为什么用《当代译本》+ 英文译本读《{book.name_zh_hans}》特别清晰？</strong>
                    <p className="sheet-clarity-zh">{bookIntro.why_modern_helps_zh}</p>
                    <p className="sheet-clarity-en">{bookIntro.why_modern_helps_en}</p>
                  </div>

                  {bookIntro.outline?.length > 0 && (
                    <div>
                      <div className="popover-label insight-outline-heading">结构大纲</div>
                      <ul className="outline-list">
                        {bookIntro.outline.map((sec) => (
                          <li key={sec.range}>
                            <strong className="insight-outline-range">{sec.range}</strong> · {sec.title_zh}{' '}
                            <span className="sheet-muted-note">({sec.title_en})</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {bookIntro.themes?.length > 0 && (
                    <div className="insight-meta-row">
                      {bookIntro.themes.map((t, i) => (
                        <span key={i} className="meta-chip">
                          {t.zh.split('：')[0]} · {t.en.split(':')[0]}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <div className="popover-label">Tyndale Open Study Notes Introduction</div>
                  <p className="insight-en" style={{ whiteSpace: 'pre-line', fontSize: '0.9rem' }}>
                    {book.tyndale_intro}
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === 'calvin' && (
            <CalvinChapterView
              commentary={calvinCommentary}
              loading={calvinLoading}
              error={calvinError}
              chapter={data.chapter}
              uiLocale={uiLocale}
              uiCopy={uiCopy}
              viewMode={calvinViewMode}
              onChangeViewMode={onChangeCalvinViewMode}
              onJumpToVerse={onJumpToVerse}
              onJumpToRef={onJumpToRef}
            />
          )}
        </div>
      )}
    </SheetShell>
  );
}
