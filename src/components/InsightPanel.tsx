import { parseCanticleStartVerse } from '../lib/audioPlayer';
import type { ReadingPlan, ReadingPlanDay } from '../lib/readingPlans';
import type { AppMode, ChapterResponse } from '../lib/types';

interface InsightPanelProps {
  appMode: AppMode;
  data: ChapterResponse;
  matchingPlan?: { plan: ReadingPlan; day: ReadingPlanDay; isCompleted: boolean } | null;
  onTogglePlanDay?: (planId: string, dayId: string) => void;
  onJumpToVerse: (verseStart: number) => void;
  onPlayBriefing: () => void;
  onPlayStudioAudio?: (lang: 'zh' | 'en') => void;
  onJumpToCanticle?: (lang: 'zh' | 'en', startVerse: number) => void;
}

export function InsightPanel({
  appMode,
  data,
  matchingPlan,
  onTogglePlanDay,
  onJumpToVerse,
  onPlayBriefing,
  onPlayStudioAudio,
  onJumpToCanticle,
}: InsightPanelProps) {
  // Pure Read mode: zero extra insight cards, buttons, or audio clutter above Scripture
  if (appMode === 'read') return null;

  const { book, chapter, curatedSummary, clarityNotes, studioAudio } = data;
  const bookIntro = book.curated_intro;
  const studioZh = studioAudio?.zh || null;
  const studioEn = studioAudio?.en || null;
  const canticleLang: 'zh' | 'en' = studioZh?.canticles?.length ? 'zh' : 'en';
  const canticlesList = (studioZh?.canticles?.length ? studioZh.canticles : studioEn?.canticles) || [];

  // Listen mode: only sleek 1-tap audio/canticle bar (no bulky study accordions or plan badges)
  if (appMode === 'listen') {
    return (
      <section className="insights-stack insights-listen-strip" aria-label="Chapter audio quick controls" data-testid="listen-quick-strip">
        <div className="chapter-action-strip" data-testid="chapter-action-strip">
          <div className="chapter-action-primary">
            {studioZh && onPlayStudioAudio && (
              <button
                type="button"
                className="nav-pill active-pill"
                onClick={() => onPlayStudioAudio('zh')}
                data-testid="play-studio-zh-btn"
              >
                🎵 中文原声剧{studioZh.hasSinging ? ' (含吟唱)' : ''}
              </button>
            )}
            {studioEn && onPlayStudioAudio && (
              <button
                type="button"
                className="nav-pill primary-pill"
                onClick={() => onPlayStudioAudio('en')}
                data-testid="play-studio-en-btn"
              >
                🎵 BSB Musical Drama
              </button>
            )}
            <button
              type="button"
              className="nav-pill"
              onClick={onPlayBriefing}
              data-testid="play-briefing-btn"
            >
              🎧 听导读 + 经文
            </button>
            <span className="listen-tap-hint">点击任意经节即可从该节开始朗读</span>
          </div>

          {canticlesList.length > 0 && (
            <div className="insight-meta-row" data-testid="studio-canticles-row">
              {canticlesList.map((c, idx) => {
                const startVerse = parseCanticleStartVerse(c);
                return (
                  <button
                    key={idx}
                    type="button"
                    className="canticle-jump-btn"
                    onClick={() => {
                      if (startVerse != null) {
                        if (onJumpToCanticle) {
                          onJumpToCanticle(canticleLang, startVerse);
                        } else {
                          onJumpToVerse(startVerse);
                        }
                      } else if (onPlayStudioAudio) {
                        onPlayStudioAudio(canticleLang);
                      }
                    }}
                    title={startVerse != null ? `点击直接跳转到第 ${startVerse} 节聆听原声圣诗演唱` : '播放原声广播剧'}
                    data-testid={`canticle-jump-btn-${idx}`}
                  >
                    <span>♫ {c}</span>
                    <span className="canticle-jump-cta" aria-hidden="true">
                      ▶ 试听
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="insights-stack" aria-label="Chapter audio, introduction, and study summary">
      {/* Flat Chapter Action Strip — immediate 1-tap audio & canticle access without pushing Scripture below the fold */}
      <div className="chapter-action-strip" data-testid="chapter-action-strip">
        <div className="chapter-action-primary">
          {studioZh && onPlayStudioAudio && (
            <button
              type="button"
              className="nav-pill active-pill"
              onClick={() => onPlayStudioAudio('zh')}
              data-testid="play-studio-zh-btn"
            >
              🎵 中文原声剧{studioZh.hasSinging ? ' (含吟唱)' : ''}
            </button>
          )}
          {studioEn && onPlayStudioAudio && (
            <button
              type="button"
              className="nav-pill primary-pill"
              onClick={() => onPlayStudioAudio('en')}
              data-testid="play-studio-en-btn"
            >
              🎵 BSB Musical Drama
            </button>
          )}
          <button
            type="button"
            className="nav-pill"
            onClick={onPlayBriefing}
            data-testid="play-briefing-btn"
          >
            🎧 听导读 + 经文
          </button>

          {matchingPlan && onTogglePlanDay && (
            <button
              type="button"
              className={`nav-pill ${matchingPlan.isCompleted ? 'clarity-action-pill' : ''}`}
              onClick={() => onTogglePlanDay(matchingPlan.plan.id, matchingPlan.day.dayId)}
              data-testid="plan-chapter-complete-btn"
              title={`${matchingPlan.plan.titleZh} · Day ${matchingPlan.day.dayNumber}`}
            >
              {matchingPlan.isCompleted
                ? `✓ 已完成 Day ${matchingPlan.day.dayNumber}`
                : `○ 打卡计划 Day ${matchingPlan.day.dayNumber}`}
            </button>
          )}
        </div>

        {canticlesList.length > 0 && (
          <div className="insight-meta-row" data-testid="studio-canticles-row">
            {canticlesList.map((c, idx) => {
              const startVerse = parseCanticleStartVerse(c);
              return (
                <button
                  key={idx}
                  type="button"
                  className="canticle-jump-btn"
                  onClick={() => {
                    if (startVerse != null) {
                      if (onJumpToCanticle) {
                        onJumpToCanticle(canticleLang, startVerse);
                      } else {
                        onJumpToVerse(startVerse);
                      }
                    } else if (onPlayStudioAudio) {
                      onPlayStudioAudio(canticleLang);
                    }
                  }}
                  title={startVerse != null ? `点击直接跳转到第 ${startVerse} 节聆听原声圣诗演唱` : '播放原声广播剧'}
                  data-testid={`canticle-jump-btn-${idx}`}
                >
                  <span>♫ {c}</span>
                  <span className="canticle-jump-cta" aria-hidden="true">
                    ▶ 试听
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Chapter Brief (collapsed by default so Verse 1 appears immediately above the fold!) */}
      <div className="insight-accordions">
        {curatedSummary && (
          <details className="insight-card" data-testid="chapter-brief-details">
            <summary>
              <span className="insight-summary-main">
                <span>📖 本章导读 · {curatedSummary.title_zh}</span>
                <span className="insight-summary-en">— {curatedSummary.title_en}</span>
              </span>
              {clarityNotes.length > 0 && (
                <span className="pilot-badge summary-count-badge" data-testid="clarity-count-pill">
                  ✦ {clarityNotes.length} 处译文亮点
                </span>
              )}
            </summary>

            <div className="insight-body">
              <div className="bilingual-grid">
                <div>
                  <p className="insight-zh">{curatedSummary.summary_zh}</p>
                  <p style={{ margin: '0.45rem 0 0', fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                    脉络：{curatedSummary.context_zh}
                  </p>
                </div>
                <div>
                  <p className="insight-en">{curatedSummary.summary_en}</p>
                  <p style={{ margin: '0.45rem 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    Context: {curatedSummary.context_en}
                  </p>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  className="clarity-ref-btn"
                  onClick={() => {
                    const n = Number(String(curatedSummary.key_verse_ref).match(/\d+/)?.[0] || 1);
                    onJumpToVerse(n);
                  }}
                >
                  ★ 核心经文 v.{curatedSummary.key_verse_ref}：{curatedSummary.key_verse_note_zh}
                </button>
              </div>

              {clarityNotes.length > 0 && (
                <div className="clarity-section-flat">
                  <div className="popover-label" style={{ marginBottom: '0.5rem', color: 'var(--clarity-ink)' }}>
                    ✦ 现代译文亮点 · Why cmncbs + BSB Read Clearer Than 1919 CUV
                  </div>
                  <div className="clarity-spotlight-list">
                    {clarityNotes.map((note, idx) => (
                      <div key={`${note.verse_ref}-${idx}`} className="clarity-card" data-testid="clarity-card">
                        <div className="clarity-card-head">
                          <button
                            type="button"
                            className="clarity-ref-btn"
                            onClick={() => onJumpToVerse(note.verse_start)}
                          >
                            第 {chapter}:{note.verse_ref} 节 ↗
                          </button>
                          {note.original_term && <span className="clarity-term">{note.original_term}</span>}
                        </div>

                        <div className="clarity-diff-grid">
                          <div className="diff-cell">
                            <small>和合本 CUV (1919)</small>
                            <span>{note.cuv_phrase}</span>
                          </div>
                          <div className="diff-cell modern-cell">
                            <small>当代译本 cmncbs (2022)</small>
                            <strong>{note.modern_phrase}</strong>
                          </div>
                          <div className="diff-cell modern-cell">
                            <small>Berean Standard Bible</small>
                            <span>{note.bsb_phrase}</span>
                          </div>
                        </div>

                        <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.65 }}>
                          {note.explanation_zh}
                        </p>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                          {note.explanation_en}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </details>
        )}

        {(bookIntro || book.tyndale_intro) && (
          <details className="insight-card" data-testid="book-intro-details">
            <summary>
              <span className="insight-summary-main">
                <span>🏛 书卷简介 · {book.name_zh_hans}</span>
                <span className="insight-summary-en">({book.name_en}) Introduction</span>
              </span>
              {bookIntro && <span className="pilot-badge summary-count-badge">双语精编</span>}
            </summary>

            <div className="insight-body">
              {bookIntro ? (
                <>
                  <div className="bilingual-grid">
                    <div>
                      <div className="popover-label">核心信息 · Big Idea</div>
                      <p className="insight-zh" style={{ fontWeight: 600, marginTop: '0.25rem' }}>
                        {bookIntro.big_idea_zh}
                      </p>
                      <p style={{ margin: '0.6rem 0 0', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                        {bookIntro.setting_zh}
                      </p>
                      <p style={{ margin: '0.5rem 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                        <strong>阅读指引：</strong>
                        {bookIntro.literary_guide_zh}
                      </p>
                    </div>
                    <div>
                      <div className="popover-label">Big Idea &amp; Reading Guide</div>
                      <p className="insight-en" style={{ fontWeight: 600, marginTop: '0.25rem', color: 'var(--ink-primary)' }}>
                        {bookIntro.big_idea_en}
                      </p>
                      <p style={{ margin: '0.6rem 0 0', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                        {bookIntro.setting_en}
                      </p>
                      <p style={{ margin: '0.5rem 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                        <strong>How to read:</strong> {bookIntro.literary_guide_en}
                      </p>
                    </div>
                  </div>

                  <div className="why-modern-callout">
                    <strong>为什么用《当代译本》+ BSB 读《{book.name_zh_hans}》特别清晰？</strong>
                    <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.7 }}>{bookIntro.why_modern_helps_zh}</p>
                    <p style={{ margin: '0.35rem 0 0', fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                      {bookIntro.why_modern_helps_en}
                    </p>
                  </div>

                  {bookIntro.outline?.length > 0 && (
                    <div>
                      <div className="popover-label" style={{ marginBottom: '0.4rem' }}>
                        结构大纲 · Outline
                      </div>
                      <ul className="outline-list">
                        {bookIntro.outline.map((sec) => (
                          <li key={sec.range}>
                            <strong style={{ color: 'var(--accent-strong)' }}>{sec.range}</strong> · {sec.title_zh}{' '}
                            <span style={{ color: 'var(--ink-muted)' }}>({sec.title_en})</span>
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
                <div style={{ paddingTop: '0.85rem' }}>
                  <div className="popover-label" style={{ marginBottom: '0.35rem' }}>
                    Tyndale Open Study Notes Introduction (CC BY-SA 4.0)
                  </div>
                  <p className="insight-en" style={{ whiteSpace: 'pre-line', fontSize: '0.92rem' }}>
                    {book.tyndale_intro}
                  </p>
                </div>
              )}
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
