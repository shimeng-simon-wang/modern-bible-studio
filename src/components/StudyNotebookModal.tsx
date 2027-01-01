import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  HIGHLIGHT_SWATCHES,
  exportStudyNotebookMarkdown,
  type VerseStudyEntry,
} from '../lib/studyStorage';

interface StudyNotebookModalProps {
  open: boolean;
  entries: Record<string, VerseStudyEntry>;
  onJump: (bookId: string, chapter: number, verseStart: number) => void;
  onDelete: (key: string) => void;
  onClose: () => void;
}

type NotebookFilter = 'all' | 'bookmarks' | 'highlights' | 'notes';

export function StudyNotebookModal({
  open,
  entries,
  onJump,
  onDelete,
  onClose,
}: StudyNotebookModalProps) {
  const titleId = useId();
  const filterInputId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState<NotebookFilter>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setCopied(false);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for closedby="any"
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const allList = useMemo(
    () => Object.values(entries).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [entries],
  );

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allList.filter((item) => {
      if (filter === 'bookmarks' && !item.bookmarked) return false;
      if (filter === 'highlights' && !item.highlight) return false;
      if (filter === 'notes' && !item.note) return false;
      if (!q) return true;
      return (
        item.bookNameZh.toLowerCase().includes(q) ||
        item.bookNameEn.toLowerCase().includes(q) ||
        item.zhText.toLowerCase().includes(q) ||
        item.bsbText.toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q)
      );
    });
  }, [allList, filter, query]);

  const handleCopyMarkdown = async () => {
    const md = exportStudyNotebookMarkdown(entries);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleDownloadMarkdown = () => {
    const md = exportStudyNotebookMarkdown(entries);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modern-bible-studio-notes-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      data-testid="study-notebook-dialog"
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>灵修笔记本 · Study Notebook ({allList.length})</h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: '0.15rem' }}>
            高亮、收藏与个人默想笔记仅保存在您的设备本地，支持一键导出 Markdown
          </div>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close study notebook">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
        <div className="notebook-toolbar">
          <div className="segmented" role="group" aria-label="Filter saved entries">
            <button
              type="button"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
              data-testid="notebook-filter-all"
            >
              全部 ({allList.length})
            </button>
            <button
              type="button"
              aria-pressed={filter === 'bookmarks'}
              onClick={() => setFilter('bookmarks')}
              data-testid="notebook-filter-bookmarks"
            >
              ★ 收藏
            </button>
            <button
              type="button"
              aria-pressed={filter === 'highlights'}
              onClick={() => setFilter('highlights')}
              data-testid="notebook-filter-highlights"
            >
              🖍 高亮
            </button>
            <button
              type="button"
              aria-pressed={filter === 'notes'}
              onClick={() => setFilter('notes')}
              data-testid="notebook-filter-notes"
            >
              ✎ 笔记
            </button>
          </div>

          <div className="notebook-export-row">
            <label htmlFor={filterInputId} className="sr-only">
              Filter notes
            </label>
            <input
              id={filterInputId}
              type="search"
              className="search-input"
              placeholder="筛选书卷、经文或笔记…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="notebook-filter-input"
            />
            <button
              type="button"
              className="nav-pill"
              onClick={handleCopyMarkdown}
              disabled={allList.length === 0}
              data-testid="notebook-copy-md-btn"
            >
              {copied ? '✓ 已复制' : '📋 复制 MD'}
            </button>
            <button
              type="button"
              className="nav-pill primary-pill"
              onClick={handleDownloadMarkdown}
              disabled={allList.length === 0}
              data-testid="notebook-export-md-btn"
            >
              ⬇ 导出 .md
            </button>
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="notebook-empty" data-testid="notebook-empty-state">
            {allList.length === 0 ? (
              <>
                <p style={{ margin: 0, fontWeight: 600 }}>尚无保存的经文高亮或笔记</p>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                  在研经模式点击任意经节，选择 <strong>☆ 收藏</strong> 或 <strong>✎ 高亮与笔记</strong>，即可记录灵修感悟并随时导出。
                </p>
              </>
            ) : (
              <p style={{ margin: 0, color: 'var(--ink-muted)' }}>当前筛选条件下没有匹配记录。</p>
            )}
          </div>
        ) : (
          <div className="notebook-list">
            {filteredList.map((entry) => {
              const swatch = entry.highlight
                ? HIGHLIGHT_SWATCHES.find((s) => s.id === entry.highlight)
                : null;
              return (
                <article
                  key={entry.key}
                  className={`notebook-entry-card ${entry.highlight ? `highlight-${entry.highlight}` : ''}`}
                  data-testid={`notebook-entry-${entry.key}`}
                >
                  <div className="notebook-entry-head">
                    <button
                      type="button"
                      className="clarity-ref-btn"
                      onClick={() => {
                        onJump(entry.bookId, entry.chapter, entry.verseStart);
                        dialogRef.current?.close();
                      }}
                      data-testid={`notebook-jump-${entry.key}`}
                    >
                      {entry.bookNameZh} {entry.chapter}:{entry.verseLabel} · {entry.bookNameEn} ↗
                    </button>

                    <div className="notebook-entry-meta">
                      {entry.bookmarked && <span className="meta-chip">★ 收藏</span>}
                      {swatch && (
                        <span className="meta-chip">
                          <span
                            className="swatch-dot-inline"
                            style={{ backgroundColor: swatch.dotColor }}
                            aria-hidden="true"
                          />
                          {swatch.labelZh}
                        </span>
                      )}
                      <button
                        type="button"
                        className="micro-btn"
                        onClick={() => onDelete(entry.key)}
                        aria-label={`Delete note for ${entry.bookNameEn} ${entry.chapter}:${entry.verseLabel}`}
                      >
                        移除
                      </button>
                    </div>
                  </div>

                  <p className="notebook-quote-zh">{entry.zhText}</p>
                  <p className="notebook-quote-en">{entry.bsbText}</p>
                  {entry.note && (
                    <div className="notebook-note-text" data-testid={`notebook-note-${entry.key}`}>
                      {entry.note}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </dialog>
  );
}
