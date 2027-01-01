import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import type { UiCopy } from '../lib/i18n';
import type { PlanProgressMap } from '../lib/readingPlans';
import {
  HIGHLIGHT_SWATCHES,
  exportBackupJson,
  exportStudyNotebookMarkdown,
  parseAndMergeBackupJson,
  type VerseStudyEntry,
} from '../lib/studyStorage';

interface StudyNotebookModalProps {
  open: boolean;
  entries: Record<string, VerseStudyEntry>;
  planProgress: PlanProgressMap;
  visitedChapters: string[];
  isStandalone: boolean;
  uiCopy: UiCopy;
  onJump: (bookId: string, chapter: number, verseStart: number) => void;
  onDelete: (key: string) => void;
  onRestoreBackup: (restored: {
    studyEntries: Record<string, VerseStudyEntry>;
    planProgress: PlanProgressMap;
    visitedChapters: string[];
  }) => void;
  onClose: () => void;
}

type NotebookFilter = 'all' | 'bookmarks' | 'highlights' | 'notes';

export function StudyNotebookModal({
  open,
  entries,
  planProgress,
  visitedChapters,
  isStandalone,
  uiCopy,
  onJump,
  onDelete,
  onRestoreBackup,
  onClose,
}: StudyNotebookModalProps) {
  const titleId = useId();
  const filterInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<NotebookFilter>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  const { ref: dialogRef, dialogProps } = useModalDialog(open, onClose, {
    onOpen: () => {
      setCopied(false);
      setRestoreStatus(null);
    },
  });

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
    a.download = `joyful-reader-notes-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadBackupJson = () => {
    const raw = exportBackupJson({ studyEntries: entries, planProgress, visitedChapters });
    const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `joyful-reader-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const merged = parseAndMergeBackupJson(text, entries, planProgress, visitedChapters);
      onRestoreBackup({
        studyEntries: merged.studyEntries,
        planProgress: merged.planProgress,
        visitedChapters: merged.visitedChapters,
      });
      setRestoreStatus({
        kind: 'ok',
        msg: uiCopy.backupRestored(merged.mergedNoteCount, merged.mergedPlanDays),
      });
    } catch {
      setRestoreStatus({ kind: 'err', msg: uiCopy.backupInvalid });
    }
  };

  const hasPlanProgress =
    Object.values(planProgress).some((d) => Array.isArray(d) && d.length > 0) ||
    visitedChapters.length > 0;

  return (
    <dialog
      aria-labelledby={titleId}
      {...dialogProps}
      data-testid="study-notebook-dialog"
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>灵修笔记本 · Study Notebook ({allList.length})</h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: '0.15rem' }}>
            高亮、收藏与个人默想笔记仅保存在您的设备本地，支持 Markdown 导出与 JSON 完整备份恢复
          </div>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close study notebook">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
        {allList.length >= 3 && !isStandalone && (
          <div className="notebook-safety-tip" role="note" data-testid="notebook-safety-tip">
            <span>💡 {uiCopy.storageSafetyTip}</span>
          </div>
        )}

        {restoreStatus && (
          <div
            role={restoreStatus.kind === 'err' ? 'alert' : 'status'}
            className={`notebook-restore-status is-${restoreStatus.kind}`}
            data-testid="notebook-restore-status"
          >
            {restoreStatus.msg}
          </div>
        )}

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
              {copied ? '✓ 已复制' : '📋 复制笔记'}
            </button>
            <button
              type="button"
              className="nav-pill primary-pill"
              onClick={handleDownloadMarkdown}
              disabled={allList.length === 0}
              data-testid="notebook-export-md-btn"
            >
              ⬇ 导出笔记
            </button>
            <button
              type="button"
              className="nav-pill"
              onClick={handleDownloadBackupJson}
              disabled={allList.length === 0 && !hasPlanProgress}
              data-testid="notebook-backup-json-btn"
            >
              {uiCopy.backupJsonBtn}
            </button>
            <button
              type="button"
              className="nav-pill"
              onClick={() => fileInputRef.current?.click()}
              data-testid="notebook-restore-json-btn"
            >
              {uiCopy.restoreJsonBtn}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={handleImportBackupFile}
              data-testid="notebook-restore-file-input"
            />
          </div>
        </div>

        {filteredList.length === 0 ? (
          <div className="notebook-empty" data-testid="notebook-empty-state">
            {allList.length === 0 ? (
              <>
                <p style={{ margin: 0, fontWeight: 600 }}>尚无保存的经文高亮或笔记</p>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                  点击任意经节，选择 <strong>☆ 收藏</strong> 或 <strong>✎ 笔记</strong>，即可记录灵修感悟并随时导出或备份。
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
