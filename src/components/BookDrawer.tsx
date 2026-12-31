import { useEffect, useId, useRef, useState } from 'react';
import type { BookListItem, ZhScript } from '../lib/types';

interface BookDrawerProps {
  open: boolean;
  books: BookListItem[];
  currentBookId: string;
  currentChapter: number;
  zhScript: ZhScript;
  onSelect: (bookId: string, chapter: number) => void;
  onClose: () => void;
}

export function BookDrawer({
  open,
  books,
  currentBookId,
  currentChapter,
  zhScript,
  onSelect,
  onClose,
}: BookDrawerProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedBookId, setSelectedBookId] = useState(currentBookId);
  const [tab, setTab] = useState<'pilot' | 'OT' | 'NT'>('pilot');

  useEffect(() => {
    setSelectedBookId(currentBookId);
  }, [currentBookId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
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

  const filteredBooks = books.filter((b) => {
    if (tab === 'pilot') return b.is_pilot;
    return b.testament === tab;
  });

  const activeBook = books.find((b) => b.id === selectedBookId) || books[0];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      data-testid="book-drawer-dialog"
    >
      <div className="modal-header">
        <h1 id={titleId}>选择经卷与章节 · Choose Book &amp; Chapter</h1>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close book picker">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
        <div className="segmented" role="tablist" aria-label="Testament filter">
          <button
            type="button"
            aria-pressed={tab === 'pilot'}
            onClick={() => setTab('pilot')}
            data-testid="tab-pilot-books"
          >
            ✦ 精读试点 (5卷)
          </button>
          <button
            type="button"
            aria-pressed={tab === 'OT'}
            onClick={() => setTab('OT')}
            data-testid="tab-ot-books"
          >
            旧约 OT (39)
          </button>
          <button
            type="button"
            aria-pressed={tab === 'NT'}
            onClick={() => setTab('NT')}
            data-testid="tab-nt-books"
          >
            新约 NT (27)
          </button>
        </div>

        <div className="books-grid">
          {filteredBooks.map((b) => {
            const nameZh = zhScript === 'cmncbt' ? b.name_zh_hant : b.name_zh_hans;
            return (
              <button
                key={b.id}
                type="button"
                className={`book-tile ${b.id === selectedBookId ? 'is-current' : ''} ${b.is_pilot ? 'is-pilot' : ''}`}
                onClick={() => setSelectedBookId(b.id)}
                data-testid={`book-tile-${b.id}`}
              >
                <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.94rem' }}>{nameZh}</strong>
                  {b.is_pilot && <span style={{ fontSize: '0.7rem', color: 'var(--clarity-ink)' }}>✦精读</span>}
                </div>
                <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  {b.name_en} · {b.chapter_count} 章
                </span>
              </button>
            );
          })}
        </div>

        {activeBook && (
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.85rem' }}>
            <div style={{ marginBottom: '0.55rem', fontWeight: 600, fontSize: '0.9rem' }}>
              {zhScript === 'cmncbt' ? activeBook.name_zh_hant : activeBook.name_zh_hans} ·{' '}
              {activeBook.name_en} — 选择章节
            </div>
            <div className="chapter-grid">
              {Array.from({ length: activeBook.chapter_count }, (_, i) => i + 1).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className={`chapter-btn ${activeBook.id === currentBookId && ch === currentChapter ? 'is-current' : ''}`}
                  onClick={() => {
                    onSelect(activeBook.id, ch);
                    dialogRef.current?.close();
                  }}
                  data-testid={`chapter-btn-${activeBook.id}-${ch}`}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
