import { useEffect, useId, useRef, type CSSProperties } from 'react';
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
  const audioSettingsId = useId();
  const barRef = useRef<HTMLElement>(null);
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

  const allVoices = ttsConfig?.voices || [
    {
      id: 'Charon',
      label: '🎙 Charon · 路加福音男声旁白 (Book of Luke Narrator · 已预缓存诗箴/福音/使徒/罗马书)',
      langHint: 'bilingual',
      source: 'prebuilt' as const,
      gender: 'male',
      defaultStyle: 'warm, dignified, steady documentary Bible narrator with crisp unhurried chest tone',
    },
    {
      id: 'voice_nhak3au5oc3r',
      label: '✦ 沉静男中音 · Voice Design (Mandarin Psalms Baritone)',
      langHint: 'zh',
      source: 'voice-design' as const,
      gender: 'male',
      defaultStyle: 'warm, deep, serene evening Scripture meditation',
    },
    {
      id: 'voice_lce9ffuevaxv',
      label: '✦ 诗意叙事女声 · 路得记旁白 (Voice Design)',
      langHint: 'zh',
      source: 'voice-design' as const,
      gender: 'female',
      defaultStyle: 'warm, reverent Mandarin narration',
    },
    {
      id: 'Sulafat',
      label: 'Sulafat · Warm Devotional (Prebuilt)',
      langHint: 'bilingual',
      source: 'prebuilt' as const,
      gender: 'female',
      defaultStyle: 'warm devotional narration',
    },
  ];
  const maleVoices = allVoices.filter((v) => String(v.gender || '').toLowerCase() === 'male');
  const femaleVoices = allVoices.filter((v) => String(v.gender || '').toLowerCase() === 'female');
  const otherVoices = allVoices.filter(
    (v) =>
      String(v.gender || '').toLowerCase() !== 'male' &&
      String(v.gender || '').toLowerCase() !== 'female',
  );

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
            <button type="button" className="play-btn" onClick={onPlayChapter} data-testid="audio-play-btn">
              <span aria-hidden="true">▶</span>
              <span>{isStudioMode ? '播放原声' : '朗读本章'}</span>
            </button>
          ) : (
            <>
              <button type="button" className="play-btn" onClick={onTogglePause} data-testid="audio-pause-btn">
                {status.state === 'paused' ? '▶ 继续' : status.state === 'loading' ? '⏳ 合成中' : '⏸ 暂停'}
              </button>
              <button type="button" className="icon-btn audio-icon-sm" onClick={() => onSkip(-1)} aria-label="Previous segment">
                ⏮
              </button>
              <button type="button" className="icon-btn audio-icon-sm" onClick={() => onSkip(1)} aria-label="Next segment">
                ⏭
              </button>
              <button type="button" className="icon-btn audio-icon-sm" onClick={onStop} aria-label="Stop playback" data-testid="audio-stop-btn">
                ■
              </button>
            </>
          )}

          <select
            className="audio-select audio-mode-select"
            value={audioMode}
            onChange={(e) => onChangeMode(e.target.value as AudioMode)}
            aria-label="Audio reading mode"
            data-testid="audio-mode-select"
          >
            {studioAudio?.zh && (
              <option value="studio-zh">🎵 中文原声剧 · 配乐吟唱</option>
            )}
            {studioAudio?.en && (
              <option value="studio-en">🎵 BSB Musical Drama</option>
            )}
            <option value="zh">现代中文朗读 (cmncbs/t)</option>
            <option value="dramatic">🎭 多声部戏剧朗读</option>
            <option value="bilingual">中英交替朗读 (ZH ↔ BSB)</option>
            <option value="briefing">本章导读 + 经文</option>
            <option value="en">现代英文朗读 (BSB AI)</option>
            {availableBsbNarrators.length > 0 && (
              <option value="bsb-human">BSB 真人朗读 (Public Domain)</option>
            )}
          </select>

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
                ? `${activeVerseTag}${status.activeSegment.label} (${status.segmentIndex + 1}/${status.totalSegments})${status.cacheState ? ` · ${status.cacheState}` : ''}`
                : isStudioMode && activeStudioTrack
                  ? `${activeStudioTrack.sourceLabel} · 拖动进度条或点击经节跳转`
                  : audioMode === 'dramatic' && dramaticScript
                    ? `🎭 ${dramaticScript.cast.length} 声部 (${dramaticScript.cast.map((c) => c.labelZh).join(' / ')})`
                    : '就绪 · 点击朗读或任意经节 ▶'}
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
            aria-label="Audio voice, speed, sleep timer, and lexicon settings"
            data-testid="audio-settings-btn"
          >
            <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" />
            </svg>
            <span className="audio-settings-label">音色与定时</span>
          </button>
        </div>
      </div>

      {/* Floating Audio Studio Settings Popover — keeps main bar sleek (~58px) on mobile & desktop */}
      <div
        id={audioSettingsId}
        {...({ popover: 'auto' } as Record<string, string>)}
        className="audio-settings-popover"
        aria-label="Audio Studio settings"
        data-testid="audio-settings-popover"
      >
        <div className="popover-section">
          <span className="popover-label">Narrator Voice · 朗读声线</span>
          {audioMode === 'bsb-human' ? (
            <select
              className="audio-select audio-select-full"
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
            <div className="pwa-status-note">
              当前为预制原声多声部音乐剧（{activeStudioTrack?.sourceLabel || 'Studio Master'}），含配乐与经节同步。
            </div>
          ) : audioMode === 'dramatic' ? (
            <div className="pwa-status-note">
              🎭 多声部自动分角朗读{dramaticScript ? `（本章节共 ${dramaticScript.cast.length} 声部：${dramaticScript.cast.map((c) => c.labelZh).join(' / ')}）` : ''}。
            </div>
          ) : (
            <div className="audio-popover-voice-row">
              <select
                className="audio-select audio-select-full"
                value={voice}
                onChange={(e) => onChangeVoice(e.target.value)}
                aria-label="Voice selection"
                data-testid="audio-voice-select"
              >
                {maleVoices.length > 0 && (
                  <optgroup label="🎙 精选男声 · Male Voices (路加福音 & 圣经旁白)">
                    {maleVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {femaleVoices.length > 0 && (
                  <optgroup label="🎙 精选女声 · Female Voices (路得记 & 灵修朗读)">
                    {femaleVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherVoices.length > 0 && (
                  <optgroup label="✦ 其他定制声线 · Custom Voices">
                    {otherVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                )}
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
            </div>
          )}
        </div>

        {!isStudioMode && audioMode !== 'bsb-human' && (
          <div className="popover-section">
            <span className="popover-label">Speech Model · 语音引擎</span>
            <select
              className="audio-select audio-select-full"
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
                  {m.id === 'gemini-3.8-flash-lite-tts' ? 'Flash-Lite · 极速省流' : 'Flash Studio · 电影级表达'}
                </option>
              ))}
            </select>
          </div>
        )}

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
                <option value="off">关 · Off</option>
                <option value="15m">15 分钟</option>
                <option value="30m">30 分钟</option>
                <option value="chapter">本章结束</option>
              </select>
            </div>
          </div>
        </div>

        <div className="popover-section audio-popover-footer-row">
          <label htmlFor={autoAdvanceId} className="audio-switch-label">
            <input
              id={autoAdvanceId}
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => onChangeAutoAdvance(e.target.checked)}
              {...({ switch: '' } as Record<string, string>)}
              data-testid="auto-advance-toggle"
            />
            <span>自动连播下一章</span>
          </label>

          <button
            type="button"
            className="micro-btn"
            onClick={onOpenLexicon}
            aria-label="Open Mandarin Biblical TTS pronunciation lexicon"
            data-testid="audio-lexicon-btn"
          >
            🎙 正音词典
          </button>
        </div>
      </div>
    </aside>
  );
}
