import { useEffect, useId, useRef, useState } from 'react';
import {
  READING_PLANS,
  getPlanStats,
  type PlanProgressMap,
} from '../lib/readingPlans';

interface ReadingPlansModalProps {
  open: boolean;
  progress: PlanProgressMap;
  onToggleDay: (planId: string, dayId: string) => void;
  onOpenChapter: (bookId: string, chapter: number, autoPlayStudio?: boolean) => void;
  onClose: () => void;
}

export function ReadingPlansModal({
  open,
  progress,
  onToggleDay,
  onOpenChapter,
  onClose,
}: ReadingPlansModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activePlanId, setActivePlanId] = useState(READING_PLANS[0].id);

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

  const activePlan = READING_PLANS.find((p) => p.id === activePlanId) || READING_PLANS[0];
  const stats = getPlanStats(activePlan, progress);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      data-testid="reading-plans-dialog"
    >
      <div className="modal-header">
        <div>
          <h2 id={titleId}>灵修读经计划 · Guided Reading Plans</h2>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: '0.15rem' }}>
            进度自动保存在本机，随时点击章节即刻阅读或聆听原声广播剧
          </div>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close reading plans">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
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
                <span className="plan-tab-sub">{plan.badgeZh}</span>
              </button>
            );
          })}
        </div>

        <section className="plan-detail-section" aria-label={activePlan.titleEn}>
          <div className="plan-detail-head">
            <div>
              <h3 className="plan-detail-title">{activePlan.titleZh}</h3>
              <p className="plan-detail-desc">{activePlan.descriptionZh}</p>
              <p className="plan-detail-desc-en">{activePlan.descriptionEn}</p>
            </div>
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
                    <span className="plan-day-num">Day {day.dayNumber}</span>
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
      </div>
    </dialog>
  );
}
