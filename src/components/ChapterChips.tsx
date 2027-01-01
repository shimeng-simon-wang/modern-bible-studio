import { parseCanticleStartVerse } from '../lib/audioPlayer';
import { dayLabel } from '../lib/labels';
import type { ReadingPlan, ReadingPlanDay } from '../lib/readingPlans';
import type { ChapterResponse, LayoutMode } from '../lib/types';

export type InsightSheetTab = 'guide' | 'intro';

interface ChapterChipsProps {
  focusMode: boolean;
  layout: LayoutMode;
  data: ChapterResponse;
  activeSheet: InsightSheetTab | null;
  matchingPlan?: { plan: ReadingPlan; day: ReadingPlanDay; isCompleted: boolean } | null;
  onOpenInsightSheet: (tab: InsightSheetTab) => void;
  onTogglePlanDay?: (planId: string, dayId: string) => void;
  onJumpToVerse: (verseStart: number) => void;
  onJumpToCanticle?: (lang: 'zh' | 'en', startVerse: number) => void;
}

/**
 * Compact single-row chapter chips below the heading:
 * `📖 本章导读`, `🏛 书卷简介`, `♫ <canticle>` (plays immediately), and `○ 打卡 第 N 天`.
 */
export function ChapterChips({
  focusMode,
  layout,
  data,
  activeSheet,
  matchingPlan,
  onOpenInsightSheet,
  onTogglePlanDay,
  onJumpToVerse,
  onJumpToCanticle,
}: ChapterChipsProps) {
  if (focusMode) return null;

  const { book, curatedSummary, clarityNotes, studioAudio } = data;
  const hasIntro = Boolean(book.curated_intro || book.tyndale_intro);
  const studioZh = studioAudio?.zh || null;
  const studioEn = studioAudio?.en || null;
  const preferEnCanticles = layout === 'en-only' && Boolean(studioEn?.canticles?.length);
  const canticleLang: 'zh' | 'en' = preferEnCanticles
    ? 'en'
    : studioZh?.canticles?.length
      ? 'zh'
      : 'en';
  const canticlesList =
    (canticleLang === 'en' ? studioEn?.canticles : studioZh?.canticles) || [];

  const hasAnyChip = Boolean(
    curatedSummary || hasIntro || canticlesList.length > 0 || (matchingPlan && onTogglePlanDay),
  );
  if (!hasAnyChip) return null;

  return (
    <div className="chapter-chips-bar" role="region" aria-label="本章导读与快捷操作" data-testid="chapter-chips-bar">
      {curatedSummary && (
        <button
          type="button"
          className={`nav-pill chapter-chip ${activeSheet === 'guide' ? 'active-pill' : ''}`}
          aria-pressed={activeSheet === 'guide'}
          onClick={() => onOpenInsightSheet('guide')}
          data-testid="chapter-chip-guide"
        >
          <span>📖 本章导读</span>
          {clarityNotes.length > 0 && (
            <span className="chapter-chip-badge" data-testid="clarity-count-pill">
              ✦ {clarityNotes.length}
            </span>
          )}
        </button>
      )}

      {hasIntro && (
        <button
          type="button"
          className={`nav-pill chapter-chip ${activeSheet === 'intro' ? 'active-pill' : ''}`}
          aria-pressed={activeSheet === 'intro'}
          onClick={() => onOpenInsightSheet('intro')}
          data-testid="chapter-chip-intro"
        >
          <span>🏛 书卷简介</span>
        </button>
      )}

      {canticlesList.length > 0 && (
        <span className="chapter-canticles-group" data-testid="studio-canticles-row">
          {canticlesList.map((c, idx) => {
            const startVerse = parseCanticleStartVerse(c);
            return (
              <button
                key={idx}
                type="button"
                className="canticle-jump-btn chapter-chip"
                disabled={startVerse == null}
                onClick={() => {
                  if (startVerse != null) {
                    if (onJumpToCanticle) {
                      onJumpToCanticle(canticleLang, startVerse);
                    } else {
                      onJumpToVerse(startVerse);
                    }
                  }
                }}
                title={startVerse != null ? `点击直接跳转到第 ${startVerse} 节聆听原声圣诗演唱` : '跳转圣诗'}
                data-testid={`canticle-jump-btn-${idx}`}
              >
                <span>♫ {c}</span>
              </button>
            );
          })}
        </span>
      )}

      {matchingPlan && onTogglePlanDay && (
        <button
          type="button"
          className={`nav-pill chapter-chip ${matchingPlan.isCompleted ? 'clarity-action-pill' : ''}`}
          onClick={() => onTogglePlanDay(matchingPlan.plan.id, matchingPlan.day.dayId)}
          data-testid="plan-chapter-complete-btn"
          title={`${matchingPlan.plan.titleZh} · ${dayLabel(matchingPlan.day.dayNumber)}`}
        >
          {matchingPlan.isCompleted
            ? `✓ 已完成 ${dayLabel(matchingPlan.day.dayNumber)}`
            : `○ 打卡 ${dayLabel(matchingPlan.day.dayNumber)}`}
        </button>
      )}
    </div>
  );
}
