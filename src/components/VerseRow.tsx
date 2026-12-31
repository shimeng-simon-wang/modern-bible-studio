import { useState } from 'react';
import type { AlignedVerse, ClarityNote, InterlinearWord, LayoutMode, ZhScript } from '../lib/types';

interface VerseRowProps {
  verse: AlignedVerse;
  zhScript: ZhScript;
  layout: LayoutMode;
  isActiveAudio: boolean;
  isHighlighted: boolean;
  clarityNote?: ClarityNote;
  tyndaleNote?: string;
  tskNote?: string;
  interlinearWords?: InterlinearWord[];
  interlinearLoading?: boolean;
  onRequestInterlinear: () => void;
  onPlayFromHere: () => void;
  onShareVerse: (verse: AlignedVerse) => void;
}

export function VerseRow({
  verse,
  zhScript,
  layout,
  isActiveAudio,
  isHighlighted,
  clarityNote,
  tyndaleNote,
  tskNote,
  interlinearWords,
  interlinearLoading,
  onRequestInterlinear,
  onPlayFromHere,
  onShareVerse,
}: VerseRowProps) {
  const [drawerTab, setDrawerTab] = useState<'none' | 'cuv' | 'interlinear' | 'notes'>('none');

  const zhText = zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs;
  const headingZh = zhScript === 'cmncbt' ? verse.headings.cmncbt : verse.headings.cmncbs;
  const headingEn = verse.headings.bsb;
  const hasHeading = Boolean(headingZh || headingEn);

  const toggleTab = (tab: 'cuv' | 'interlinear' | 'notes') => {
    if (drawerTab === tab) {
      setDrawerTab('none');
      return;
    }
    setDrawerTab(tab);
    if (tab === 'interlinear') {
      onRequestInterlinear();
    }
  };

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
        className={`verse-row ${verse.paragraphBreak ? 'paragraph-gap' : ''} ${isActiveAudio ? 'is-active-audio' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
        data-testid={`verse-row-${verse.verseStart}`}
      >
        <div className="verse-columns">
          {layout !== 'en-only' && (
            <p className="verse-zh">
              <span className="verse-num">{verse.verseLabel}</span>
              {zhText || '（本译本未单独分节）'}
            </p>
          )}

          {layout !== 'zh-only' && (
            <p className="verse-en">
              <span className="verse-num">{verse.verseLabel}</span>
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

        <div className="verse-actions">
          <button
            type="button"
            className="micro-btn"
            onClick={onPlayFromHere}
            title="Start reading aloud from this verse"
            data-testid={`play-verse-${verse.verseStart}`}
          >
            ▶ 朗读
          </button>

          {layout !== 'three-col' && (
            <button
              type="button"
              className={`micro-btn ${drawerTab === 'cuv' ? 'is-open' : ''}`}
              onClick={() => toggleTab('cuv')}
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
              data-testid={`clarity-pill-${verse.verseStart}`}
            >
              ✦ 译文亮点
            </button>
          )}

          <button
            type="button"
            className={`micro-btn ${drawerTab === 'interlinear' ? 'is-open' : ''}`}
            onClick={() => toggleTab('interlinear')}
            data-testid={`interlinear-btn-${verse.verseStart}`}
          >
            原文词义
          </button>

          {(tyndaleNote || tskNote || verse.footnotes.cmncbs.length > 0 || verse.footnotes.bsb.length > 0) && (
            <button
              type="button"
              className={`micro-btn ${drawerTab === 'notes' ? 'is-open' : ''}`}
              onClick={() => toggleTab('notes')}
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
        </div>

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

        {drawerTab === 'notes' && (
          <div className="verse-drawer">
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
                <div className="verse-drawer-label">Treasury of Scripture Knowledge · 串珠经文</div>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)', whiteSpace: 'pre-line' }}>
                  {tskNote.slice(0, 600)}
                </p>
              </div>
            )}
          </div>
        )}
      </article>
    </>
  );
}
