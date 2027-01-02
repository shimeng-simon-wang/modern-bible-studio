import { useId, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import { searchBible } from '../lib/api';
import type { UiCopy } from '../lib/i18n';
import type { SearchResponse, ZhScript } from '../lib/types';

export interface SearchJumpOptions {
  openCalvin?: 'book' | 'chapter' | 'verse';
}

interface SearchModalProps {
  open: boolean;
  zhScript: ZhScript;
  uiCopy?: UiCopy;
  onJump: (bookId: string, chapter: number, verseStart?: number, opts?: SearchJumpOptions) => void;
  onClose: () => void;
}

type SearchMode = 'fts' | 'hybrid' | 'calvin';

const EXAMPLE_QUERIES: Array<{ label: string; q: string; mode: SearchMode }> = [
  { label: '和合本记忆：必不致缺乏', q: '必不致缺乏', mode: 'fts' },
  { label: '经文速跳：约3:16', q: '约3:16', mode: 'fts' },
  { label: '加尔文论：因信称义', q: '因信称义', mode: 'calvin' },
  { label: '加尔文论：灵魂百态', q: '灵魂百态', mode: 'calvin' },
  { label: 'English: green pastures', q: 'green pastures', mode: 'fts' },
  { label: '按意思找：面对焦虑与忧虑', q: '面对焦虑与忧虑', mode: 'hybrid' },
];

export function SearchModal({ open, zhScript, uiCopy, onJump, onClose }: SearchModalProps) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<SearchMode>('fts');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { ref: dialogRef, dialogProps } = useModalDialog(open, onClose, {
    afterOpen: () => {
      setTimeout(() => inputRef.current?.focus(), 30);
    },
  });

  const searchSeqRef = useRef(0);

  const runSearch = async (q: string, targetMode: SearchMode = mode) => {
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

  const calvinHits = data?.calvinResults || [];
  const noMatches =
    Boolean(data) &&
    !data!.reference &&
    data!.results.length === 0 &&
    data!.semantic.length === 0 &&
    calvinHits.length === 0 &&
    !loading;

  return (
    <dialog
      aria-labelledby={titleId}
      {...dialogProps}
      data-testid="search-dialog"
    >
      <div className="modal-header">
        <h2 id={titleId}>搜索经文与注释</h2>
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
            placeholder={
              mode === 'calvin'
                ? '搜加尔文注释：因信称义 · 谦卑 · 祷告 · providence…'
                : '约3:16 · 必不致缺乏 · green pastures…'
            }
            aria-label="Search Scripture and Calvin Commentary"
            data-testid="search-input"
          />
          <button type="submit" className="nav-pill active-pill" data-testid="search-submit-btn">
            搜索
          </button>
        </form>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
          <div className="segmented" style={{ maxWidth: '24rem' }}>
            <button
              type="button"
              aria-pressed={mode === 'fts'}
              onClick={() => {
                setMode('fts');
                if (query.trim()) runSearch(query, 'fts');
              }}
            >
              经文原句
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
              按意思找
            </button>
            <button
              type="button"
              aria-pressed={mode === 'calvin'}
              onClick={() => {
                setMode('calvin');
                if (query.trim()) runSearch(query, 'calvin');
              }}
              data-testid="search-mode-calvin"
            >
              {uiCopy?.calvinSearchMode || '加尔文注释'}
            </button>
          </div>
          <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
            {mode === 'calvin' ? '检索 48 卷加尔文中文精要与金句' : '也可以搜和合本的旧说法'}
          </span>
        </div>

        {!data && !loading && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {EXAMPLE_QUERIES.map((ex) => (
              <button
                key={`${ex.mode}-${ex.q}`}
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

        {loading && (
          <div style={{ fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            {mode === 'calvin' ? '正在检索加尔文双语注释精要…' : '正在检索 66 卷双语经文…'}
          </div>
        )}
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

        {calvinHits.length > 0 && (
          <div>
            <div className="popover-label" style={{ marginBottom: '0.4rem' }}>
              📜 加尔文注释精要 ({calvinHits.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {calvinHits.map((hit) => {
                const bookLabel = zhScript === 'cmncbt' ? hit.bookNameZhHant : hit.bookNameZhHans;
                const refText =
                  hit.level === 'book'
                    ? bookLabel
                    : hit.level === 'chapter'
                      ? `${bookLabel} 第 ${hit.chapter} 章`
                      : `${bookLabel} ${hit.chapter}:${hit.verse}`;
                const levelLabel =
                  hit.level === 'book'
                    ? uiCopy?.calvinBookLevelTag || '整卷视角'
                    : hit.level === 'chapter'
                      ? uiCopy?.calvinChapterLevelTag || '全章精要'
                      : uiCopy?.calvinVerseLevelTag || '逐节精要';
                return (
                  <button
                    key={`${hit.bookId}:${hit.chapter}:${hit.verse}`}
                    type="button"
                    className="search-result-card calvin-search-card"
                    onClick={() => {
                      onJump(
                        hit.bookId,
                        hit.chapter > 0 ? hit.chapter : 1,
                        hit.verse > 0 ? hit.verse : undefined,
                        { openCalvin: hit.level },
                      );
                      dialogRef.current?.close();
                    }}
                    data-testid={`calvin-search-hit-${hit.bookId}-${hit.chapter}-${hit.verse}`}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
                      <strong style={{ color: 'var(--accent-strong)' }}>{refText}</strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>{hit.bookNameEn}</span>
                      <span className="bridge-tag">{levelLabel}</span>
                    </div>
                    {hit.key_quote_zh && (
                      <span className="calvin-search-quote">“{hit.key_quote_zh}”</span>
                    )}
                    <span style={{ fontSize: '0.88rem', lineHeight: 1.55 }}>{hit.summary_zh}</span>
                    {hit.modern_en && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>{hit.modern_en}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {data?.semantic && data.semantic.length > 0 && (
          <div>
            <div className="popover-label" style={{ marginBottom: '0.4rem' }}>
              相关章节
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
              匹配经文 ({data.results.length})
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

        {noMatches && (
          <div style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
            {mode === 'calvin'
              ? '未找到匹配的加尔文注释精要。试试“因信称义”“祷告”“谦卑”等主题词。'
              : '未找到匹配经文。试试“按意思找”或输入更短的关键词。'}
          </div>
        )}
      </div>
    </dialog>
  );
}
