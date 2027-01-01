import { useEffect, useId, useRef, type CSSProperties } from 'react';
import { formatAudioTime, formatSleepRemaining, type PlayerStatus } from '../lib/audioPlayer';
import type {
  AudioMode,
  CachedZhVoice,
  SleepTimerMode,
  StudioAudioTrack,
} from '../lib/types';

interface AudioStudioBarProps {
  status: PlayerStatus;
  audioMode: AudioMode;
  voice: string;
  bsbNarrator: string;
  playbackRate: number;
  autoAdvance: boolean;
  sleepTimer: SleepTimerMode;
  studioAudio?: { zh: StudioAudioTrack | null; en: StudioAudioTrack | null } | null;
  cachedZhVoices: CachedZhVoice[];
  availableBsbNarrators: string[];
  onChangeMode: (mode: AudioMode) => void;
  onChangeVoice: (voice: string) => void;
  onChangeBsbNarrator: (narrator: string) => void;
  onChangeRate: (rate: number) => void;
  onChangeAutoAdvance: (enabled: boolean) => void;
  onChangeSleepTimer: (mode: SleepTimerMode) => void;
  onPlayChapter: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onSkip: (delta: number) => void;
  onSeek?: (seconds: number) => void;
}

const BSB_NARRATOR_LABELS: Record<string, string> = {
  souer: 'Bob Souer (BSB 真人朗读 · 已镜像)',
  hays: 'Barry Hays (BSB Human)',
  david: 'David (BSB Human)',
};

export function AudioStudioBar({
  status,
  audioMode,
  voice,
  bsbNarrator,
  playbackRate,
  autoAdvance,
  sleepTimer,
  studioAudio,
  cachedZhVoices,
  availableBsbNarrators,
  onChangeMode,
  onChangeVoice,
  onChangeBsbNarrator,
  onChangeRate,
  onChangeAutoAdvance,
  onChangeSleepTimer,
  onPlayChapter,
  onTogglePause,
  onStop,
  onSkip,
  onSeek,
}: AudioStudioBarProps) {
  const autoAdvanceId = useId();
  const scrubberId = useId();
  const audioSettingsId = useId();
  const barRef = useRef<HTMLElement>(null);

  const isActive = status.state === 'playing' || status.state === 'loading' || status.state === 'paused';
  const isStudioMode = audioMode === 'studio-zh' || audioMode === 'studio-en';
  const activeStudioTrack = audioMode === 'studio-en' ? studioAudio?.en : studioAudio?.zh;
  const activeZhVoice = cachedZhVoices.find((v) => v.id === voice) || cachedZhVoices[0] || null;

  const hasStudioZh = Boolean(studioAudio?.zh);
  const hasStudioEn = Boolean(studioAudio?.en);
  const hasCachedZh = cachedZhVoices.length > 0;
  const hasBsbHuman = availableBsbNarrators.length > 0;
  const hasAnyAudio = hasStudioZh || hasStudioEn || hasCachedZh || hasBsbHuman;

  const showScrubber =
    (status.canSeek && status.durationSec > 0) ||
    (isStudioMode && Boolean(activeStudioTrack?.durationSec));
  const scrubberDuration =
    status.canSeek && status.durationSec > 0
      ? status.durationSec
      : activeStudioTrack?.durationSec || 0;
  const scrubberTime = status.canSeek ? Math.min(status.currentTimeSec, scrubberDuration) : 0;
  const scrubberStyle = {
    '--attr-min': 0,
    '--attr-max': Math.max(1, scrubberDuration),
    '--control-value': scrubberTime,
  } as CSSProperties;

  // Dynamically sync exact AudioStudioBar height to CSS var so Book-Flip & Scroll NEVER clip or obscure content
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
  }, [showScrubber]);

  const sleepCountdown =
    sleepTimer === 'chapter'
      ? '本章后停'
      : status.sleepRemainingSec != null
        ? formatSleepRemaining(status.sleepRemainingSec)
        : '';

  const hasCustomAudioSetting =
    sleepTimer !== 'off' || autoAdvance || playbackRate !== 1;

  const activeVerseTag =
    status.activeVerse != null && status.state !== 'idle' ? `第 ${status.activeVerse} 节 · ` : '';

  const readyCaption =
    isStudioMode && activeStudioTrack
      ? `${activeStudioTrack.sourceLabel} · 拖动进度条或点击经节跳转`
      : audioMode === 'zh' && activeZhVoice
        ? `🎙 ${activeZhVoice.shortLabel} · 标准普通话（点击经节即播）`
        : audioMode === 'bsb-human'
          ? '🎧 BSB 英文真人朗读 (Bob Souer · 本地/云端已缓存)'
          : '就绪 · 点击播放或任意经节 ▶';

  return (
    <aside ref={barRef} className="audio-bar" aria-label="Audio Scripture player" data-testid="audio-studio-bar">
      {showScrubber && scrubberDuration > 0 && (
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
            style={scrubberStyle}
            aria-label="Seek audio timeline"
            aria-valuetext={`${formatAudioTime(scrubberTime)} / ${formatAudioTime(scrubberDuration)}`}
            onChange={(e) => onSeek?.(Number(e.target.value))}
            data-testid="audio-scrubber"
          />
          <span className="audio-time-readout" data-testid="audio-time-duration">
            {formatAudioTime(scrubberDuration)}
          </span>
        </div>
      )}

      <div className="audio-main-row">
        <div className="audio-controls">
          {!isActive ? (
            <button
              type="button"
              className="play-btn"
              onClick={onPlayChapter}
              disabled={!hasAnyAudio}
              data-testid="audio-play-btn"
            >
              <span aria-hidden="true">▶</span>
              <span>{isStudioMode ? '播放原声' : '播放本章'}</span>
            </button>
          ) : (
            <>
              <button type="button" className="play-btn" onClick={onTogglePause} data-testid="audio-pause-btn">
                {status.state === 'paused' ? '▶ 继续' : status.state === 'loading' ? '⏳ 加载中' : '⏸ 暂停'}
              </button>
              {status.totalSegments > 1 && (
                <>
                  <button type="button" className="icon-btn audio-icon-sm" onClick={() => onSkip(-1)} aria-label="Previous segment">
                    ⏮
                  </button>
                  <button type="button" className="icon-btn audio-icon-sm" onClick={() => onSkip(1)} aria-label="Next segment">
                    ⏭
                  </button>
                </>
              )}
              <button type="button" className="icon-btn audio-icon-sm" onClick={onStop} aria-label="Stop playback" data-testid="audio-stop-btn">
                ■
              </button>
            </>
          )}

          {hasAnyAudio && (
            <select
              className="audio-select audio-mode-select"
              value={audioMode}
              onChange={(e) => onChangeMode(e.target.value as AudioMode)}
              aria-label="Available audio tracks for this chapter"
              data-testid="audio-mode-select"
            >
              {hasStudioZh && (
                <option value="studio-zh">🎵 中文原声剧 · 配乐吟唱</option>
              )}
              {hasStudioEn && (
                <option value="studio-en">🎵 BSB Musical Drama</option>
              )}
              {hasCachedZh && (
                <option value="zh">
                  🎙 中文朗读 · {activeZhVoice?.shortLabel || '标准普通话'}
                </option>
              )}
              {hasBsbHuman && (
                <option value="bsb-human">🎧 BSB 英文朗读 (Bob Souer)</option>
              )}
            </select>
          )}

          {isStudioMode && (
            <span className="bridge-tag studio-compact-badge" data-testid="studio-audio-badge">
              {activeStudioTrack?.hasSinging ? '♫ 含配乐吟唱 · 经节同步' : '🎬 原声广播剧'}
            </span>
          )}
        </div>

        <div className="audio-status">
          <span className={`status-dot ${status.state}`} aria-hidden="true" />
          <span className="audio-status-text" data-testid="audio-status-text">
            {status.state === 'error'
              ? status.errorMessage
              : status.activeSegment
                ? `${activeVerseTag}${status.activeSegment.label}${status.totalSegments > 1 ? ` (${status.segmentIndex + 1}/${status.totalSegments})` : ''}${status.cacheState ? ` · ${status.cacheState}` : ''}`
                : readyCaption}
          </span>

          {sleepCountdown && (
            <span className="bridge-tag" data-testid="sleep-timer-badge" aria-live="off">
              ⏱ {sleepCountdown}
            </span>
          )}

          {playbackRate !== 1 && (
            <span className="meta-chip audio-rate-chip" aria-label={`Playback rate ${playbackRate}x`}>
              {playbackRate}×
            </span>
          )}

          <button
            type="button"
            className={`nav-pill audio-settings-trigger ${hasCustomAudioSetting ? 'primary-pill' : ''}`}
            {...({ popovertarget: audioSettingsId } as Record<string, string>)}
            aria-label="Audio voice, speed, and sleep timer settings"
            data-testid="audio-settings-btn"
          >
            <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" />
            </svg>
            <span className="audio-settings-label">播放设置</span>
          </button>
        </div>
      </div>

      {/* Floating Audio Settings Popover — strictly cached/available tracks, zero dynamic streaming */}
      <div
        id={audioSettingsId}
        {...({ popover: 'auto' } as Record<string, string>)}
        className="audio-settings-popover"
        aria-label="Audio player settings"
        data-testid="audio-settings-popover"
      >
        <div className="popover-section">
          <span className="popover-label">Available Audio · 本章可用音频</span>
          {audioMode === 'bsb-human' ? (
            availableBsbNarrators.length > 1 ? (
              <select
                className="audio-select audio-select-full"
                value={bsbNarrator}
                onChange={(e) => onChangeBsbNarrator(e.target.value)}
                aria-label="BSB human narrator"
                data-testid="bsb-narrator-select"
              >
                {availableBsbNarrators.map((n) => (
                  <option key={n} value={n}>
                    {BSB_NARRATOR_LABELS[n] || n}
                  </option>
                ))}
              </select>
            ) : (
              <div className="pwa-status-note">
                🎧 {BSB_NARRATOR_LABELS[bsbNarrator] || bsbNarrator} — 全本 66 卷已缓存至自有云端，秒开播放。
              </div>
            )
          ) : isStudioMode ? (
            <div className="pwa-status-note">
              🎵 预制原声多声部音乐剧（{activeStudioTrack?.sourceLabel || 'Studio Master'}），含配乐吟唱与经节同步。
            </div>
          ) : cachedZhVoices.length > 1 ? (
            <select
              className="audio-select audio-select-full"
              value={activeZhVoice?.id || voice}
              onChange={(e) => onChangeVoice(e.target.value)}
              aria-label="Cached Mandarin voice selection"
              data-testid="audio-voice-select"
            >
              {cachedZhVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          ) : activeZhVoice ? (
            <div className="pwa-status-note" data-testid="active-cached-voice-note">
              🎙 {activeZhVoice.label}（已预缓存，零动态合成）
            </div>
          ) : (
            <div className="pwa-status-note">
              本卷中文音频尚未预录，已自动切换至全本可用的 BSB 英文真人朗读。
            </div>
          )}
        </div>

        <div className="popover-section">
          <div className="audio-popover-grid">
            <div>
              <span className="popover-label">Speed · 倍速</span>
              <select
                className="audio-select audio-select-full"
                value={playbackRate}
                onChange={(e) => onChangeRate(Number(e.target.value))}
                aria-label="Playback speed"
                data-testid="playback-rate-select"
              >
                <option value={0.85}>0.85× 慢速</option>
                <option value={1}>1.0× 标准</option>
                <option value={1.15}>1.15× 轻快</option>
                <option value={1.3}>1.3× 速听</option>
              </select>
            </div>

            <div>
              <span className="popover-label">Sleep Timer · 定时停播</span>
              <select
                className="audio-select audio-select-full"
                value={sleepTimer}
                onChange={(e) => onChangeSleepTimer(e.target.value as SleepTimerMode)}
                aria-label="Sleep timer"
                data-testid="sleep-timer-select"
              >
                <option value="off">关闭</option>
                <option value="15m">15 分钟</option>
                <option value="30m">30 分钟</option>
                <option value="chapter">本章结束后</option>
              </select>
            </div>
          </div>
        </div>

        <div className="popover-section">
          <div className="audio-popover-footer">
            <label htmlFor={autoAdvanceId} className="audio-switch-label">
              <input
                id={autoAdvanceId}
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => onChangeAutoAdvance(e.target.checked)}
                data-testid="auto-advance-toggle"
              />
              <span>自动连播下一章</span>
            </label>
          </div>
        </div>
      </div>
    </aside>
  );
}
