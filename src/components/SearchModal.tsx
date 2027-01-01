import { useEffect, useId, useRef, useState } from 'react';
import { searchBible } from '../lib/api';
import type { SearchResponse, ZhScript } from '../lib/types';

interface SearchModalProps {
  open: boolean;
  zhScript: ZhScript;
  onJump: (bookId: string, chapter: number, verseStart?: number) => void;
  onClose: () => void;
}

const EXAMPLE_QUERIES = [
  { label: '和合本记忆：必不致缺乏', q: '必不致缺乏', mode: 'fts' as const },
  { label: '经文速跳：约3:16', q: '约3:16', mode: 'fts' as const },
  { label: '当代关键词：近亲救赎', q: '拿俄米', mode: 'fts' as const },
  { label: 'English: green pastures', q: 'green pastures', mode: 'fts' as const },
  { label: '语义检索：面对焦虑与忧虑', q: '面对焦虑与忧虑', mode: 'hybrid' as const },
];

export function SearchModal({ open, zhScript, onJump, onClose }: SearchModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'fts' | 'hybrid'>('fts');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setTimeout(() => inputRef.current?.focus(), 30);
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

  const searchSeqRef = useRef(0);

  const runSearch = async (q: string, targetMode: 'fts' | 'hybrid' = mode) => {
    const trimmed = q.trim();
    const seq = ++searchSeqRef.current;
    if (!trimmed) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await searchBible(trimmed, targetMode);
      if (seq === searchSeqRef.current) setData(res);
    } catch (err) {
      if (seq === searchSeqRef.current) setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      if (seq === searchSeqRef.current) setLoading(false);
    }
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
      data-testid="search-dialog"
    >
      <div className="modal-header">
        <h2 id={titleId}>双语与和合本桥梁搜索 · Search Scripture</h2>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close search">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
        <form
          className="search-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(query, mode);
          }}
        >
          <input
            ref={inputRef}
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) {
                if (e.key === 'Enter') e.preventDefault();
                return;
              }
              // Escape closes the dialog in one press (instead of only clearing the native search field)
              if (e.key === 'Escape') {
                e.preventDefault();
                dialogRef.current?.close();
              }
            }}
            placeholder="约3:16 · 必不致缺乏 · green pastures…"
            aria-label="Search Scripture"
            data-testid="search-input"
          />
          <button type="submit" className="nav-pill active-pill" data-testid="search-submit-btn">
            搜索
          </button>
        </form>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
          <div className="segmented" style={{ maxWidth: '18rem' }}>
            <button
              type="button"
              aria-pressed={mode === 'fts'}
              onClick={() => {
                setMode('fts');
                if (query.trim()) runSearch(query, 'fts');
              }}
            >
              精确全文 (简/繁/和合/BSB)
            </button>
            <button
              type="button"
              aria-pressed={mode === 'hybrid'}
              onClick={() => {
                setMode('hybrid');
                if (query.trim()) runSearch(query, 'hybrid');
              }}
              data-testid="search-mode-hybrid"
            >
              + 语义概念联想
            </button>
          </div>
          <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            搜和合本旧词，自动带你读当代译本 + BSB
          </span>
        </div>

        {!data && !loading && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {EXAMPLE_QUERIES.map((ex) => (
              <button
                key={ex.q}
                type="button"
                className="micro-btn"
                onClick={() => {
                  setQuery(ex.q);
                  setMode(ex.mode);
                  runSearch(ex.q, ex.mode);
                }}
              >
                {ex.label}
              </button>
            ))}
          </div>
        )}

        {loading && <div style={{ fontSize: '0.88rem', color: 'var(--ink-muted)' }}>正在检索 66 卷双语经文…</div>}
        {error && <div style={{ color: '#c43e2f', fontSize: '0.88rem' }}>{error}</div>}

        {data?.reference && (
          <div>
            <div className="popover-label" style={{ marginBottom: '0.4rem' }}>
              Direct Reference · 经文直达
            </div>
            <button
              type="button"
              className="search-result-card"
              onClick={() => {
                onJump(data.reference!.bookId, data.reference!.chapter, data.reference!.verseStart);
                dialogRef.current?.close();
              }}
              data-testid="search-ref-hit"
            >
              <strong style={{ color: 'var(--accent-strong)' }}>
                {zhScript === 'cmncbt' ? data.reference.bookNameZhHant : data.reference.bookNameZhHans}{' '}
                {data.reference.chapter}:{data.reference.verseStart} · {data.reference.bookNameEn}
              </strong>
              <span style={{ fontFamily: 'var(--font-serif-zh)' }}>
                {zhScript === 'cmncbt' ? data.reference.cmncbt : data.reference.cmncbs}
              </span>
              <span style={{ fontFamily: 'var(--font-serif-en)', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                {data.reference.bsb}
              </span>
            </button>
          </div>
        )}

        {data?.semantic && data.semantic.length > 0 && (
          <div>
            <div className="popover-label" style={{ marginBottom: '0.4rem' }}>
              Semantic Chapters · 跨语言主题联想
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {data.semantic.map((s) => (
                <button
                  key={`${s.bookId}:${s.chapter}`}
                  type="button"
                  className="search-result-card"
                  onClick={() => {
                    onJump(s.bookId, s.chapter);
                    dialogRef.current?.close();
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                    <strong>
                      {zhScript === 'cmncbt' ? s.bookNameZhHant : s.bookNameZhHans} {s.chapter} · {s.bookNameEn}
                    </strong>
                    <span className="bridge-tag">相关度 {Math.round(s.score * 100)}%</span>
                  </div>
                  <span style={{ fontSize: '0.88rem' }}>{s.snippetZh}</span>
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>{s.snippetEn}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {data && data.results.length > 0 && (
          <div>
            <div className="popover-label" style={{ marginBottom: '0.4rem' }}>
              Verse Matches ({data.results.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {data.results.map((hit) => (
                <button
                  key={`${hit.bookId}:${hit.chapter}:${hit.verseStart}`}
                  type="button"
                  className="search-result-card"
                  onClick={() => {
                    onJump(hit.bookId, hit.chapter, hit.verseStart);
                    dialogRef.current?.close();
                  }}
                  data-testid={`search-hit-${hit.bookId}-${hit.chapter}-${hit.verseStart}`}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
                    <strong style={{ color: 'var(--accent-strong)' }}>
                      {zhScript === 'cmncbt' ? hit.bookNameZhHant : hit.bookNameZhHans} {hit.chapter}:{hit.verseLabel}
                    </strong>
                    <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{hit.bookNameEn}</span>
                    {hit.matchedViaCuvBridge && (
                      <span className="bridge-tag" data-testid="cuv-bridge-badge">
                        和合本桥梁命中 → 现代译文
                      </span>
                    )}
                  </div>
                  <span style={{ fontFamily: 'var(--font-serif-zh)' }}>
                    {zhScript === 'cmncbt' ? hit.cmncbt : hit.cmncbs}
                  </span>
                  <span style={{ fontFamily: 'var(--font-serif-en)', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                    {hit.bsb}
                  </span>
                  {hit.matchedViaCuvBridge && hit.cuv && (
                    <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                      和合本参考：{hit.cuv}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {data && !data.reference && data.results.length === 0 && data.semantic.length === 0 && !loading && (
          <div style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
            未找到匹配经文。试试切换“语义概念联想”或输入更短的关键词。
          </div>
        )}
      </div>
    </dialog>
  );
}
