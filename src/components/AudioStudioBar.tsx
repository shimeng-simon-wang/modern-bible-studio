import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { formatAudioTime, formatSleepRemaining, type PlayerStatus } from '../lib/audioPlayer';
import { AUDIO_TOAST_MAX } from '../lib/breakpoints';
import type { PlayableAudioTrack, SleepTimerMode } from '../lib/types';

interface AudioStudioBarProps {
  status: PlayerStatus;
  tracks: PlayableAudioTrack[];
  activeTrack: PlayableAudioTrack | null;
  totalVerses: number;
  playbackRate: number;
  autoAdvance: boolean;
  sleepTimer: SleepTimerMode;
  onSelectTrack: (trackId: string) => void;
  onChangeRate: (rate: number) => void;
  onChangeAutoAdvance: (enabled: boolean) => void;
  onChangeSleepTimer: (mode: SleepTimerMode) => void;
  onPlayChapter: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onClose: () => void;
  onSkipSegment: (delta: number) => void;
  onJumpSegment: (index: number) => void;
  onSeekTime: (seconds: number) => void;
  onSeekRelative: (deltaSec: number) => void;
  onOpenPresentation?: () => void;
}

const SPEED_OPTIONS = [0.85, 1, 1.15, 1.3] as const;

const SLEEP_OPTIONS: Array<{ value: SleepTimerMode; label: string }> = [
  { value: 'off', label: '关闭' },
  { value: '15m', label: '15分' },
  { value: '30m', label: '30分' },
  { value: 'chapter', label: '本章后' },
];

function getTrackIcon(track: PlayableAudioTrack | null): string {
  if (!track) return '🎧';
  if (track.mode === 'studio-zh' || track.mode === 'studio-en') return '🎵';
  if (track.mode === 'zh') return '🎙';
  return '🎧';
}

export function AudioStudioBar({
  status,
  tracks,
  activeTrack,
  totalVerses,
  playbackRate,
  autoAdvance,
  sleepTimer,
  onSelectTrack,
  onChangeRate,
  onChangeAutoAdvance,
  onChangeSleepTimer,
  onPlayChapter,
  onTogglePause,
  onStop,
  onClose,
  onSkipSegment,
  onJumpSegment,
  onSeekTime,
  onSeekRelative,
  onOpenPresentation,
}: AudioStudioBarProps) {
  const autoAdvanceId = useId();
  const scrubberId = useId();
  const audioHubId = useId();
  const barRef = useRef<HTMLElement>(null);

  const isActive = status.state === 'playing' || status.state === 'loading' || status.state === 'paused';
  const isStudioMode = activeTrack?.mode === 'studio-zh' || activeTrack?.mode === 'studio-en';
  const isChunkedZhMode = activeTrack?.mode === 'zh';
  const hasZhTrack = tracks.some((t) => t.lang === 'zh');

  // Time scrubber for single-file Studio Drama & mirrored BSB Human tracks
  const showTimeScrubber =
    !isChunkedZhMode &&
    ((status.canSeek && status.durationSec > 0) || Boolean(activeTrack?.durationSec));
  const scrubberDuration =
    status.canSeek && status.durationSec > 0
      ? status.durationSec
      : activeTrack?.durationSec || 0;
  const liveScrubberTime = status.canSeek ? Math.min(status.currentTimeSec, scrubberDuration) : 0;
  // While dragging, show the local thumb position and only seek on release (native `change`), so the thumb
  // never snaps back and a single drag never triggers dozens of seeks / chapter restarts.
  const [dragTime, setDragTime] = useState<number | null>(null);
  const [dragSegment, setDragSegment] = useState<number | null>(null);
  const scrubberTime = dragTime ?? liveScrubberTime;
  const timeScrubberRef = useRef<HTMLInputElement>(null);
  const segmentScrubberRef = useRef<HTMLInputElement>(null);
  const onSeekTimeRef = useRef(onSeekTime);
  onSeekTimeRef.current = onSeekTime;
  const onJumpSegmentRef = useRef(onJumpSegment);
  onJumpSegmentRef.current = onJumpSegment;

  // Chapter verse-chunk scrubber when playing multi-segment cached Mandarin tracks
  const showSegmentScrubber = isChunkedZhMode && isActive && status.totalSegments > 1;
  const showAnyScrubber = (showTimeScrubber && scrubberDuration > 0) || showSegmentScrubber;

  const timeScrubberStyle = {
    '--attr-min': 0,
    '--attr-max': Math.max(1, scrubberDuration),
    '--control-value': scrubberTime,
  } as CSSProperties;

  const segmentScrubberStyle = {
    '--attr-min': 0,
    '--attr-max': Math.max(1, status.totalSegments - 1),
    '--control-value': dragSegment ?? status.segmentIndex,
  } as CSSProperties;

  useEffect(() => {
    const timeEl = timeScrubberRef.current;
    const segEl = segmentScrubberRef.current;
    const commitTime = () => {
      if (!timeEl) return;
      onSeekTimeRef.current(Number(timeEl.value));
      setDragTime(null);
    };
    const commitSegment = () => {
      if (!segEl) return;
      onJumpSegmentRef.current(Number(segEl.value));
      setDragSegment(null);
    };
    timeEl?.addEventListener('change', commitTime);
    segEl?.addEventListener('change', commitSegment);
    return () => {
      timeEl?.removeEventListener('change', commitTime);
      segEl?.removeEventListener('change', commitSegment);
    };
  });

  // Sync exact bar height to CSS variable so Book-Flip & Scroll never clip or obscure content
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--audio-bar-height', `${h}px`);
    };
    syncHeight();
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.setProperty('--audio-bar-height', '0px');
    };
  }, [showAnyScrubber]);

  const sleepCountdown =
    sleepTimer === 'chapter'
      ? '本章后停'
      : status.sleepRemainingSec != null
        ? formatSleepRemaining(status.sleepRemainingSec)
        : '';

  // On narrow screens the status line is hidden, so surface errors as a transient toast instead.
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const errorMessage = status.state === 'error' ? status.errorMessage || '音频暂不可用' : null;
  useEffect(() => {
    if (!errorMessage || window.innerWidth > AUDIO_TOAST_MAX) {
      setToastMessage(null);
      return;
    }
    setToastMessage(errorMessage);
    const timer = window.setTimeout(() => setToastMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [errorMessage]);

  const hasCustomSetting = sleepTimer !== 'off' || autoAdvance || playbackRate !== 1;

  // Clean, human-readable status (zero raw cache debug headers or stale labels)
  let statusText: string;
  if (status.state === 'error') {
    statusText = status.errorMessage || '音频暂不可用';
  } else if (status.state === 'loading') {
    statusText = status.activeVerse != null ? `加载第 ${status.activeVerse} 节…` : '正在加载…';
  } else if (status.state === 'playing') {
    statusText = status.activeVerse != null ? `正在朗读 · 第 ${status.activeVerse} 节` : '正在播放';
  } else if (status.state === 'paused') {
    statusText = status.activeVerse != null ? `已暂停 · 第 ${status.activeVerse} 节` : '已暂停';
  } else if (activeTrack?.hasSinging) {
    statusText = '含配乐吟唱 · 点击经节即播';
  } else if (activeTrack) {
    statusText = '就绪 · 点击经节即播';
  } else {
    statusText = '本章暂无录音';
  }

  return (
    <aside ref={barRef} className="audio-bar" aria-label="Audio Scripture player" data-testid="audio-studio-bar">
      {toastMessage && (
        <div className="audio-error-toast" role="status" data-testid="audio-error-toast">
          {toastMessage}
        </div>
      )}
      {showTimeScrubber && scrubberDuration > 0 && (
        <div className="audio-scrubber-row" data-testid="audio-scrubber-row">
          <label htmlFor={scrubberId} className="sr-only">
            Audio playback position
          </label>
          <span className="audio-time-readout" data-testid="audio-time-current">
            {formatAudioTime(scrubberTime)}
          </span>
          <input
            id={scrubberId}
            type="range"
            className="audio-scrubber"
            min={0}
            max={Math.max(1, Math.round(scrubberDuration * 10) / 10)}
            step={0.5}
            value={Math.round(scrubberTime * 10) / 10}
            style={timeScrubberStyle}
            aria-label="Seek audio timeline"
            aria-valuetext={`${formatAudioTime(scrubberTime)} / ${formatAudioTime(scrubberDuration)}`}
            ref={timeScrubberRef}
            onChange={(e) => setDragTime(Number(e.target.value))}
            onBlur={() => setDragTime(null)}
            data-testid="audio-scrubber"
          />
          <span className="audio-time-readout" data-testid="audio-time-duration">
            {formatAudioTime(scrubberDuration)}
          </span>
        </div>
      )}

      {showSegmentScrubber && (
        <div className="audio-scrubber-row" data-testid="audio-segment-scrubber-row">
          <label htmlFor={scrubberId} className="sr-only">
            Chapter verse playback progress
          </label>
          <span className="audio-time-readout audio-verse-readout" data-testid="audio-verse-current">
            第 {status.activeVerse || 1} 节
          </span>
          <input
            id={scrubberId}
            type="range"
            className="audio-scrubber"
            min={0}
            max={Math.max(1, status.totalSegments - 1)}
            step={1}
            value={dragSegment ?? status.segmentIndex}
            style={segmentScrubberStyle}
            aria-label="Jump to verse passage"
            aria-valuetext={`第 ${status.activeVerse || 1} 节，共 ${totalVerses} 节`}
            ref={segmentScrubberRef}
            onChange={(e) => setDragSegment(Number(e.target.value))}
            onBlur={() => setDragSegment(null)}
            data-testid="audio-segment-scrubber"
          />
          <span className="audio-time-readout audio-verse-readout" data-testid="audio-verse-total">
            共 {totalVerses} 节
          </span>
        </div>
      )}

      <div className="audio-main-row">
        <div className="audio-controls" role="group" aria-label="Playback controls">
          {!isActive ? (
            <button
              type="button"
              className="play-btn"
              onClick={onPlayChapter}
              disabled={!activeTrack}
              data-testid="audio-play-btn"
            >
              <span aria-hidden="true">▶</span>
              <span>{!activeTrack ? '本章暂无录音' : isStudioMode ? '播放原声' : '播放'}</span>
            </button>
          ) : (
            <>
              <button type="button" className="play-btn" onClick={onTogglePause} data-testid="audio-pause-btn">
                {status.state === 'paused' ? '▶ 继续' : status.state === 'loading' ? '⏳ 加载' : '⏸ 暂停'}
              </button>
              {status.totalSegments > 1 ? (
                <>
                  <button
                    type="button"
                    className="icon-btn audio-icon-sm"
                    onClick={() => onSkipSegment(-1)}
                    aria-label="Previous passage"
                    title="上一组经节"
                    data-testid="audio-prev-btn"
                  >
                    ⏮
                  </button>
                  <button
                    type="button"
                    className="icon-btn audio-icon-sm"
                    onClick={() => onSkipSegment(1)}
                    aria-label="Next passage"
                    title="下一组经节"
                    data-testid="audio-next-btn"
                  >
                    ⏭
                  </button>
                </>
              ) : (
                status.canSeek && (
                  <>
                    <button
                      type="button"
                      className="icon-btn audio-icon-sm audio-seek-step-btn"
                      onClick={() => onSeekRelative(-15)}
                      aria-label="Rewind 15 seconds"
                      title="后退 15 秒"
                      data-testid="audio-back15-btn"
                    >
                      -15s
                    </button>
                    <button
                      type="button"
                      className="icon-btn audio-icon-sm audio-seek-step-btn"
                      onClick={() => onSeekRelative(15)}
                      aria-label="Forward 15 seconds"
                      title="快进 15 秒"
                      data-testid="audio-fwd15-btn"
                    >
                      +15s
                    </button>
                  </>
                )
              )}
              <button
                type="button"
                className="icon-btn audio-icon-sm"
                onClick={onStop}
                aria-label="Stop playback"
                title="停止播放"
                data-testid="audio-stop-btn"
              >
                ■
              </button>
            </>
          )}

          {/* ONE Unified Reading Language + Cached Audio Track + Player Settings Hub Trigger */}
          <button
            type="button"
            className={`nav-pill audio-hub-trigger ${hasCustomSetting ? 'primary-pill' : ''}`}
            {...({ popovertarget: audioHubId } as Record<string, string>)}
            aria-label="Audio track, voice, and player settings"
            data-testid="audio-hub-btn"
          >
            <span className="audio-hub-track-label" data-testid="audio-hub-track-label">
              {getTrackIcon(activeTrack)} {activeTrack?.shortLabel || '无录音'}
            </span>
            {hasCustomSetting && <span className="audio-hub-dot" aria-hidden="true" />}
            <span className="audio-hub-caret" aria-hidden="true">
              ▴
            </span>
          </button>

          {isStudioMode && activeTrack?.hasSinging && (
            <span className="bridge-tag studio-compact-badge" data-testid="studio-audio-badge">
              ♫ 含配乐吟唱
            </span>
          )}
        </div>

        <div className="audio-status">
          <span className={`status-dot ${status.state}`} aria-hidden="true" />
          <span
            className={`audio-status-text ${status.state === 'error' ? 'is-error' : ''}`}
            role="status"
            aria-live="polite"
            data-testid="audio-status-text"
          >
            {statusText}
          </span>

          {sleepCountdown && (
            <span className="bridge-tag" data-testid="sleep-timer-badge" aria-live="off">
              ⏱ {sleepCountdown}
            </span>
          )}

          {playbackRate !== 1 && (
            <span
              className="meta-chip audio-rate-chip"
              aria-label={`Playback rate ${playbackRate}x`}
              data-testid="audio-rate-badge"
            >
              {playbackRate}×
            </span>
          )}

          {onOpenPresentation && (
            <button
              type="button"
              className="icon-btn audio-icon-sm audio-present-btn"
              onClick={onOpenPresentation}
              aria-label="全屏共读"
              title="全屏共读（投影 / 小组同听）"
              data-testid="audio-present-btn"
            >
              📺
            </button>
          )}

          <button
            type="button"
            className="icon-btn audio-icon-sm audio-close-btn"
            onClick={onClose}
            aria-label="关闭播放器"
            title="停止并关闭播放器"
            data-testid="audio-close-btn"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Grouped Audio Hub: 中文 / English tracks + collapsible 更多 (speed, sleep, auto-advance) */}
      <div
        id={audioHubId}
        {...({ popover: 'auto' } as Record<string, string>)}
        className="audio-settings-popover"
        role="dialog"
        aria-label="Audio track and player settings"
        data-testid="audio-hub-popover"
      >
        <div className="popover-section">
          <span className="popover-label">本章录音</span>
          <div className="audio-track-list" role="group" aria-label="可用录音" data-testid="audio-track-list">
            {(['zh', 'en'] as const).map((langGroup) => {
              const groupTracks = tracks.filter((t) => t.lang === langGroup);
              if (groupTracks.length === 0) return null;
              return (
                <div
                  key={langGroup}
                  className="audio-track-group"
                  data-testid={`audio-track-group-${langGroup}`}
                >
                  <div className="audio-track-group-label">{langGroup === 'zh' ? '中文' : 'English'}</div>
                  {groupTracks.map((track) => {
                    const isSelected = activeTrack?.id === track.id;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        className="audio-track-card"
                        aria-pressed={isSelected}
                        onClick={() => onSelectTrack(track.id)}
                        data-testid={`audio-track-${track.id}`}
                      >
                        <span className="audio-track-icon" aria-hidden="true">
                          {getTrackIcon(track)}
                        </span>
                        <span className="audio-track-meta">
                          <span className="audio-track-title-row">
                            <span className="audio-track-title">{track.label}</span>
                            {track.badge && <span className="audio-track-badge">{track.badge}</span>}
                          </span>
                          <span className="audio-track-desc">{track.description}</span>
                        </span>
                        <span className="audio-track-right">
                          {track.durationSec ? (
                            <span className="audio-track-dur">{formatAudioTime(track.durationSec)}</span>
                          ) : null}
                          <span className="audio-track-check" aria-hidden="true">
                            {isSelected ? '✓' : ''}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {!hasZhTrack && (
            <div className="pwa-status-note" data-testid="no-zh-audio-note">
              本卷暂无中文朗读，已为你准备好英文真人朗读。
            </div>
          )}
        </div>

        <details className="audio-hub-more" data-testid="audio-hub-more">
          <summary className="audio-hub-more-summary">
            <span>更多设置（倍速 · 定时 · 连播）</span>
            {hasCustomSetting && (
              <span className="audio-hub-more-pill">
                {[
                  playbackRate !== 1 ? `${playbackRate}×` : null,
                  sleepTimer !== 'off' ? SLEEP_OPTIONS.find((o) => o.value === sleepTimer)?.label : null,
                  autoAdvance ? '连播' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </summary>

          <div className="audio-hub-more-body">
            <div className="popover-section">
              <span className="popover-label">倍速</span>
              <div className="segmented" role="group" aria-label="Playback speed">
                {SPEED_OPTIONS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    aria-pressed={playbackRate === rate}
                    onClick={() => onChangeRate(rate)}
                    data-testid={`speed-btn-${rate}`}
                  >
                    {rate === 1 ? '1.0×' : `${rate}×`}
                  </button>
                ))}
              </div>
            </div>

            <div className="popover-section">
              <span className="popover-label">定时停播</span>
              <div className="segmented" role="group" aria-label="Sleep timer">
                {SLEEP_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={sleepTimer === opt.value}
                    onClick={() => onChangeSleepTimer(opt.value)}
                    data-testid={`sleep-btn-${opt.value}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="audio-popover-footer">
                <label htmlFor={autoAdvanceId} className="audio-switch-label audio-switch-full">
                  <input
                    id={autoAdvanceId}
                    type="checkbox"
                    checked={autoAdvance}
                    onChange={(e) => onChangeAutoAdvance(e.target.checked)}
                    data-testid="auto-advance-toggle"
                  />
                  <span>本章播完自动连播下一章</span>
                </label>
              </div>
            </div>
          </div>
        </details>
      </div>
    </aside>
  );
}
