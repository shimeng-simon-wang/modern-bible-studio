import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { dayLabel } from '../lib/labels';
import {
  READING_PLANS,
  getPlanStats,
  type PlanProgressMap,
} from '../lib/readingPlans';
import { computeBibleProgress } from '../lib/studyStorage';
import type { BookListItem, InstitutesRefTarget, ZhScript } from '../lib/types';
import { BibleProgressMap } from './BibleProgressMap';
import { InstitutesView } from './InstitutesView';
import { TopicsView } from './TopicsView';

export type PlansModalView = 'plans' | 'topics' | 'institutes' | 'progress';

interface ReadingPlansModalProps {
  open: boolean;
  initialPlanId?: string | null;
  initialTopicSlug?: string | null;
  initialInstitutesRef?: InstitutesRefTarget | null;
  initialView?: PlansModalView | null;
  books: BookListItem[];
  visitedChapters: Set<string>;
  zhScript: ZhScript;
  uiLocale: UiLocale;
  progress: PlanProgressMap;
  uiCopy: UiCopy;
  onToggleDay: (planId: string, dayId: string) => void;
  onOpenChapter: (bookId: string, chapter: number, autoPlayStudio?: boolean) => void;
  onOpenTopicPassage?: (
    bookId: string,
    chapter: number,
    verse: number,
    openCalvinLevel?: 'verse' | 'chapter',
  ) => void;
  onClose: () => void;
}

export function ReadingPlansModal({
  open,
  initialPlanId,
  initialTopicSlug,
  initialInstitutesRef,
  initialView,
  books,
  visitedChapters,
  zhScript,
  uiLocale,
  progress,
  uiCopy,
  onToggleDay,
  onOpenChapter,
  onOpenTopicPassage,
  onClose,
}: ReadingPlansModalProps) {
  const titleId = useId();
  const [view, setView] = useState<PlansModalView>(() =>
    initialInstitutesRef || initialView === 'institutes'
      ? 'institutes'
      : initialTopicSlug || initialView === 'topics'
        ? 'topics'
        : initialView === 'progress'
          ? 'progress'
          : 'plans',
  );
  const [activePlanId, setActivePlanId] = useState(READING_PLANS[0].id);
  const [inviteCopied, setInviteCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (initialInstitutesRef || initialView === 'institutes') {
      setView('institutes');
    } else if (initialTopicSlug || initialView === 'topics') {
      setView('topics');
    } else if (initialPlanId && READING_PLANS.some((p) => p.id === initialPlanId)) {
      setActivePlanId(initialPlanId);
      setView('plans');
    } else if (initialView) {
      setView(initialView);
    }
  }, [initialPlanId, initialTopicSlug, initialInstitutesRef, initialView]);

  useEffect(
    () => () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  const { ref: dialogRef, dialogProps } = useModalDialog(open, onClose, {
    onOpen: () => {
      setInviteCopied(false);
      if (initialInstitutesRef || initialView === 'institutes') {
        setView('institutes');
      } else if (initialTopicSlug || initialView === 'topics') {
        setView('topics');
      } else if (initialPlanId && READING_PLANS.some((p) => p.id === initialPlanId)) {
        setActivePlanId(initialPlanId);
        setView('plans');
      } else if (initialView) {
        setView(initialView);
      }
    },
  });

  const bibleSummary = useMemo(
    () => computeBibleProgress(books, visitedChapters),
    [books, visitedChapters],
  );

  const activePlan = READING_PLANS.find((p) => p.id === activePlanId) || READING_PLANS[0];
  const stats = getPlanStats(activePlan, progress);

  const handleSharePlan = async () => {
    if (typeof window === 'undefined') return;
    const planUrl = `${window.location.origin}/?plan=${encodeURIComponent(activePlan.id)}`;
    const inviteText = `邀请一起参加《${activePlan.titleZh}》（${activePlan.titleEn}）\n${activePlan.descriptionZh}\n📖 ${uiCopy.brandName}：${planUrl}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${activePlan.titleZh} · ${uiCopy.brandName}`,
          text: inviteText,
          url: planUrl,
        });
        return;
      } catch {
        // fall through to clipboard if cancelled/unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(inviteText);
      setInviteCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setInviteCopied(false), 2400);
    } catch {
      // ignore
    }
  };

  return (
    <dialog
      aria-labelledby={titleId}
      className={view === 'institutes' ? 'is-institutes-modal' : undefined}
      {...dialogProps}
      data-testid="reading-plans-dialog"
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>读经计划 · 主题精要 · 基督教要义</h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: '0.15rem' }}>
            圣经主题精要、加尔文《基督教要义》、读经计划与全本足迹（均支持离线）
          </div>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close reading plans">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
        <div className="plans-view-switcher">
          <div className="segmented" role="group" aria-label="Plans, Topics, Institutes, or Bible Progress">
            <button
              type="button"
              aria-pressed={view === 'plans'}
              onClick={() => setView('plans')}
              data-testid="plans-view-plans"
            >
              {uiCopy.plansTabLabel}
            </button>
            <button
              type="button"
              aria-pressed={view === 'topics'}
              onClick={() => setView('topics')}
              data-testid="plans-view-topics"
            >
              {uiLocale === 'en' ? '🏷 Topics' : '🏷 主题精要'}
            </button>
            <button
              type="button"
              aria-pressed={view === 'institutes'}
              onClick={() => setView('institutes')}
              data-testid="plans-view-institutes"
            >
              {uiLocale === 'en' ? '📘 Institutes' : '📘 基督教要义'}
            </button>
            <button
              type="button"
              aria-pressed={view === 'progress'}
              onClick={() => setView('progress')}
              data-testid="plans-view-progress"
            >
              {uiCopy.progressTabLabel} ({bibleSummary.totalRead}/{bibleSummary.totalChapters || 1189})
            </button>
          </div>
        </div>

        {view === 'institutes' ? (
          <InstitutesView
            initialRef={initialInstitutesRef}
            uiLocale={uiLocale}
            uiCopy={uiCopy}
            onJumpToScripture={(b, c, v) => {
              if (onOpenTopicPassage) {
                onOpenTopicPassage(b, c, v);
              } else {
                onOpenChapter(b, c, false);
              }
              dialogRef.current?.close();
            }}
          />
        ) : view === 'topics' ? (
          <TopicsView
            initialTopicSlug={initialTopicSlug}
            zhScript={zhScript}
            uiLocale={uiLocale}
            uiCopy={uiCopy}
            onOpenPassage={(b, c, v, openCalvinLevel) => {
              if (onOpenTopicPassage) {
                onOpenTopicPassage(b, c, v, openCalvinLevel);
              } else {
                onOpenChapter(b, c, false);
              }
              dialogRef.current?.close();
            }}
          />
        ) : view === 'progress' ? (
          <BibleProgressMap
            books={books}
            visitedChapters={visitedChapters}
            zhScript={zhScript}
            uiLocale={uiLocale}
            uiCopy={uiCopy}
            onSelectChapter={(b, c) => {
              onOpenChapter(b, c, false);
              dialogRef.current?.close();
            }}
          />
        ) : (
          <>
            <div className="plan-selector-list" role="group" aria-label="Reading plans">
              {READING_PLANS.map((plan) => {
                const pStats = getPlanStats(plan, progress);
                const selected = plan.id === activePlan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    aria-pressed={selected}
                    className={`plan-tab-card ${selected ? 'is-selected' : ''}`}
                    onClick={() => setActivePlanId(plan.id)}
                    data-testid={`plan-tab-${plan.id}`}
                  >
                    <div className="plan-tab-top">
                      <strong>{plan.titleZh}</strong>
                      <span className="plan-count-pill">
                        {pStats.completed}/{pStats.total}
                      </span>
                    </div>
                    <div className="plan-tab-meta-row">
                      <span className="plan-tab-sub">{plan.badgeZh}</span>
                      <span className="plan-time-badge" data-testid={`plan-time-${plan.id}`}>
                        ⏱ {uiCopy.planMinutesPerDay(plan.estMinutesPerDay)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <section className="plan-detail-section" aria-label={activePlan.titleEn}>
              <div className="plan-detail-head">
                <div>
                  <div className="plan-detail-title-row">
                    <h3 className="plan-detail-title">{activePlan.titleZh}</h3>
                    <span className="plan-time-badge">
                      ⏱ {uiCopy.planMinutesPerDay(activePlan.estMinutesPerDay)}
                    </span>
                  </div>
                  <p className="plan-detail-desc">{activePlan.descriptionZh}</p>
                  <p className="plan-detail-desc-en">{activePlan.descriptionEn}</p>
                </div>
                <div className="plan-head-actions">
                  <button
                    type="button"
                    className="nav-pill"
                    onClick={handleSharePlan}
                    data-testid="plan-share-btn"
                  >
                    {inviteCopied ? uiCopy.inviteCopied : uiCopy.inviteGroupBtn}
                  </button>
                  <button
                    type="button"
                    className="nav-pill active-pill"
                    onClick={() => {
                      onOpenChapter(stats.nextDay.bookId, stats.nextDay.chapter, Boolean(stats.nextDay.hasStudioAudio));
                      dialogRef.current?.close();
                    }}
                    data-testid="plan-continue-btn"
                  >
                    {stats.completed === 0 ? '开始第 1 天 →' : stats.completed < stats.total ? `继续第 ${stats.nextDay.dayNumber} 天 →` : '重温第 1 天 →'}
                  </button>
                </div>
              </div>

              <div
                className="plan-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={stats.percent}
                aria-label="Plan completion"
              >
                <div className="plan-progress-fill" style={{ width: `${stats.percent}%` }} />
              </div>

              <div className="plan-days-list">
                {activePlan.days.map((day) => {
                  const isDone = stats.doneSet.has(day.dayId);
                  return (
                    <div
                      key={day.dayId}
                      className={`plan-day-row ${isDone ? 'is-done' : ''}`}
                      data-testid={`plan-day-${day.dayId}`}
                    >
                      <label className="plan-day-check">
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={() => onToggleDay(activePlan.id, day.dayId)}
                          data-testid={`plan-check-${day.dayId}`}
                        />
                        <span className="plan-day-num">{dayLabel(day.dayNumber)}</span>
                      </label>

                      <div className="plan-day-info">
                        <div className="plan-day-ref">
                          <strong>{day.refZh}</strong>
                          <span className="plan-day-ref-en">{day.refEn}</span>
                        </div>
                        <div className="plan-day-topic">{day.titleZh}</div>
                      </div>

                      <div className="plan-day-actions">
                        {day.hasStudioAudio && (
                          <button
                            type="button"
                            className="micro-btn clarity-pill"
                            onClick={() => {
                              onOpenChapter(day.bookId, day.chapter, true);
                              dialogRef.current?.close();
                            }}
                            title="Open chapter and play Studio Musical Drama"
                            data-testid={`plan-play-${day.dayId}`}
                          >
                            🎵 听原声
                          </button>
                        )}
                        <button
                          type="button"
                          className="micro-btn"
                          onClick={() => {
                            onOpenChapter(day.bookId, day.chapter, false);
                            dialogRef.current?.close();
                          }}
                          data-testid={`plan-open-${day.dayId}`}
                        >
                          阅读 ↗
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </dialog>
  );
}
