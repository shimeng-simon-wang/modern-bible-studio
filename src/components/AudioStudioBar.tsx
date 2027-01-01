import { useId, type CSSProperties } from 'react';
import { formatAudioTime, formatSleepRemaining, type PlayerStatus } from '../lib/audioPlayer';
import type {
  AudioMode,
  DramaticScriptResponse,
  SleepTimerMode,
  StudioAudioTrack,
  TtsConfigResponse,
} from '../lib/types';

interface AudioStudioBarProps {
  status: PlayerStatus;
  audioMode: AudioMode;
  ttsModel: string;
  voice: string;
  bsbNarrator: string;
  playbackRate: number;
  autoAdvance: boolean;
  sleepTimer: SleepTimerMode;
  dramaticScript: DramaticScriptResponse | null;
  studioAudio?: { zh: StudioAudioTrack | null; en: StudioAudioTrack | null } | null;
  ttsConfig: TtsConfigResponse | null;
  availableBsbNarrators: string[];
  onChangeMode: (mode: AudioMode) => void;
  onChangeModel: (model: string) => void;
  onChangeVoice: (voice: string) => void;
  onChangeBsbNarrator: (narrator: string) => void;
  onChangeRate: (rate: number) => void;
  onChangeAutoAdvance: (enabled: boolean) => void;
  onChangeSleepTimer: (mode: SleepTimerMode) => void;
  onPreviewVoice: () => void;
  onPlayChapter: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onSkip: (delta: number) => void;
  onSeek?: (seconds: number) => void;
  onOpenLexicon: () => void;
}

const BSB_NARRATOR_LABELS: Record<string, string> = {
  souer: 'Bob Souer (BSB Human)',
  hays: 'Barry Hays (BSB Human)',
  david: 'David (BSB Human)',
};

export function AudioStudioBar({
  status,
  audioMode,
  ttsModel,
  voice,
  bsbNarrator,
  playbackRate,
  autoAdvance,
  sleepTimer,
  dramaticScript,
  studioAudio,
  ttsConfig,
  availableBsbNarrators,
  onChangeMode,
  onChangeModel,
  onChangeVoice,
  onChangeBsbNarrator,
  onChangeRate,
  onChangeAutoAdvance,
  onChangeSleepTimer,
  onPreviewVoice,
  onPlayChapter,
  onTogglePause,
  onStop,
  onSkip,
  onSeek,
  onOpenLexicon,
}: AudioStudioBarProps) {
  const autoAdvanceId = useId();
  const scrubberId = useId();
  const isActive = status.state === 'playing' || status.state === 'loading' || status.state === 'paused';
  const isStudioMode = audioMode === 'studio-zh' || audioMode === 'studio-en';
  const activeStudioTrack = audioMode === 'studio-en' ? studioAudio?.en : studioAudio?.zh;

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

  const allVoices = ttsConfig?.voices || [
    {
      id: 'voice_lce9ffuevaxv',
      label: '✦ 诗意叙事女声 · Voice Design (Mandarin Epic Narrator)',
      langHint: 'zh',
      source: 'voice-design' as const,
      defaultStyle: 'warm, reverent Mandarin narration',
    },
    {
      id: 'Sulafat',
      label: 'Sulafat · Warm Devotional (Prebuilt)',
      langHint: 'bilingual',
      source: 'prebuilt' as const,
      defaultStyle: 'warm devotional narration',
    },
  ];
  const customVoices = allVoices.filter((v) => v.source === 'voice-design' || v.id.startsWith('voice_'));
  const prebuiltVoices = allVoices.filter((v) => v.source !== 'voice-design' && !v.id.startsWith('voice_'));

  const sleepCountdown =
    sleepTimer === 'chapter'
      ? '本章后停'
      : status.sleepRemainingSec != null
        ? formatSleepRemaining(status.sleepRemainingSec)
        : '';

  return (
    <aside className="audio-bar" aria-label="Audio Scripture player" data-testid="audio-studio-bar">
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
            <button type="button" className="play-btn" onClick={onPlayChapter} data-testid="audio-play-btn">
              ▶ 朗读本章
            </button>
          ) : (
            <>
              <button type="button" className="play-btn" onClick={onTogglePause} data-testid="audio-pause-btn">
                {status.state === 'paused' ? '▶ 继续' : status.state === 'loading' ? '⏳ 合成中…' : '⏸ 暂停'}
              </button>
              <button type="button" className="icon-btn" onClick={() => onSkip(-1)} aria-label="Previous segment">
                ⏮
              </button>
              <button type="button" className="icon-btn" onClick={() => onSkip(1)} aria-label="Next segment">
                ⏭
              </button>
              <button type="button" className="icon-btn" onClick={onStop} aria-label="Stop playback">
                ■
              </button>
            </>
          )}

          <select
            className="audio-select"
            value={audioMode}
            onChange={(e) => onChangeMode(e.target.value as AudioMode)}
            aria-label="Audio reading mode"
            data-testid="audio-mode-select"
          >
            {studioAudio?.zh && (
              <option value="studio-zh">🎵 音乐广播剧 · 原声配乐吟唱 (cmncbs)</option>
            )}
            {studioAudio?.en && (
              <option value="studio-en">🎵 Studio Musical Drama · Score &amp; Singing (BSB)</option>
            )}
            <option value="zh">现代中文朗读 (cmncbs/t)</option>
            <option value="dramatic">🎭 多声部戏剧朗读 (Dramatized Cast)</option>
            <option value="bilingual">中英交替朗读 (ZH ↔ BSB)</option>
            <option value="briefing">本章导读 + 经文 (Briefing)</option>
            <option value="en">现代英文朗读 (BSB AI)</option>
            {availableBsbNarrators.length > 0 && (
              <option value="bsb-human">BSB 真人朗读 (Public Domain)</option>
            )}
          </select>

          {audioMode === 'bsb-human' ? (
            <select
              className="audio-select"
              value={bsbNarrator}
              onChange={(e) => onChangeBsbNarrator(e.target.value)}
              aria-label="BSB human narrator"
            >
              {availableBsbNarrators.map((n) => (
                <option key={n} value={n}>
                  {BSB_NARRATOR_LABELS[n] || n}
                </option>
              ))}
            </select>
          ) : isStudioMode ? (
            <span className="bridge-tag" data-testid="studio-audio-badge">
              {activeStudioTrack?.hasSinging ? '♫ 含配乐吟唱 · 经节同步' : '🎬 原声多声部广播剧'}
            </span>
          ) : (
            <>
              {audioMode !== 'dramatic' && (
                <>
                  <select
                    className="audio-select"
                    value={voice}
                    onChange={(e) => onChangeVoice(e.target.value)}
                    aria-label="Voice selection"
                    data-testid="audio-voice-select"
                  >
                    {customVoices.length > 0 && (
                      <optgroup label="✦ Voice Design 定制声线">
                        {customVoices.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Prebuilt 精选声线">
                      {prebuiltVoices.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>

                  <button
                    type="button"
                    className={`micro-btn ${status.isPreviewing ? 'is-open' : ''}`}
                    onClick={onPreviewVoice}
                    aria-label="Preview selected voice"
                    data-testid="voice-preview-btn"
                  >
                    {status.isPreviewing ? '🔊 试听中…' : '🔊 试听音色'}
                  </button>
                </>
              )}

              <select
                className="audio-select"
                value={ttsModel}
                onChange={(e) => onChangeModel(e.target.value)}
                aria-label="Speech model"
                data-testid="audio-model-select"
              >
                {(
                  ttsConfig?.models || [
                    { id: 'gemini-3.8-flash-lite-tts', label: 'Flash-Lite TTS (Fast)' },
                    { id: 'gemini-3.8-flash-tts', label: 'Flash TTS (Studio)' },
                  ]
                ).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id === 'gemini-3.8-flash-lite-tts' ? 'Flash-Lite · 极速' : 'Flash Studio · 电影级'}
                  </option>
                ))}
              </select>
            </>
          )}

          <select
            className="audio-select"
            style={{ maxWidth: '5.2rem' }}
            value={playbackRate}
            onChange={(e) => onChangeRate(Number(e.target.value))}
            aria-label="Playback speed"
            data-testid="playback-rate-select"
          >
            <option value={0.85}>0.85×</option>
            <option value={1}>1.0×</option>
            <option value={1.15}>1.15×</option>
            <option value={1.3}>1.3×</option>
          </select>

          <select
            className="audio-select"
            style={{ maxWidth: '7.5rem' }}
            value={sleepTimer}
            onChange={(e) => onChangeSleepTimer(e.target.value as SleepTimerMode)}
            aria-label="Sleep timer"
            data-testid="sleep-timer-select"
          >
            <option value="off">⏱ 定时：关</option>
            <option value="15m">⏱ 15 分钟</option>
            <option value="30m">⏱ 30 分钟</option>
            <option value="chapter">⏱ 本章结束</option>
          </select>

          <label htmlFor={autoAdvanceId} className="audio-switch-label">
            <input
              id={autoAdvanceId}
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => onChangeAutoAdvance(e.target.checked)}
              {...({ switch: '' } as Record<string, string>)}
              data-testid="auto-advance-toggle"
            />
            <span>连播下章</span>
          </label>
        </div>

        <div className="audio-status">
          <span className={`status-dot ${status.state}`} aria-hidden="true" />
          <span className="audio-status-text">
            {status.state === 'error'
              ? status.errorMessage
              : status.activeSegment
                ? `${status.activeSegment.label} (${status.segmentIndex + 1}/${status.totalSegments})${status.cacheState ? ` · ${status.cacheState}` : ''}`
                : isStudioMode && activeStudioTrack
                  ? `${activeStudioTrack.sourceLabel} · 点击 ▶ 播放或拖动进度条跳转`
                  : audioMode === 'dramatic' && dramaticScript
                    ? `🎭 戏剧配音就绪 · ${dramaticScript.cast.length} 声部 (${dramaticScript.cast.map((c) => c.labelZh).join(' / ')})`
                    : '就绪 · 点击朗读或任意经节的 ▶ 按钮'}
          </span>

          {sleepCountdown && (
            <span className="bridge-tag" data-testid="sleep-timer-badge" aria-live="off">
              ⏱ {sleepCountdown}
            </span>
          )}

          <button
            type="button"
            className="micro-btn"
            onClick={onOpenLexicon}
            aria-label="Open Mandarin Biblical TTS pronunciation lexicon"
            data-testid="audio-lexicon-btn"
          >
            正音词典
          </button>
        </div>
      </div>
    </aside>
  );
}
