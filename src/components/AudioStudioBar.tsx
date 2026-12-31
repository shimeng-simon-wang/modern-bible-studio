import type { PlayerStatus } from '../lib/audioPlayer';
import type { AudioMode, TtsConfigResponse } from '../lib/types';

interface AudioStudioBarProps {
  status: PlayerStatus;
  audioMode: AudioMode;
  ttsModel: string;
  voice: string;
  bsbNarrator: string;
  playbackRate: number;
  ttsConfig: TtsConfigResponse | null;
  availableBsbNarrators: string[];
  onChangeMode: (mode: AudioMode) => void;
  onChangeModel: (model: string) => void;
  onChangeVoice: (voice: string) => void;
  onChangeBsbNarrator: (narrator: string) => void;
  onChangeRate: (rate: number) => void;
  onPlayChapter: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onSkip: (delta: number) => void;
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
  ttsConfig,
  availableBsbNarrators,
  onChangeMode,
  onChangeModel,
  onChangeVoice,
  onChangeBsbNarrator,
  onChangeRate,
  onPlayChapter,
  onTogglePause,
  onStop,
  onSkip,
  onOpenLexicon,
}: AudioStudioBarProps) {
  const isActive = status.state === 'playing' || status.state === 'loading' || status.state === 'paused';

  return (
    <aside className="audio-bar" aria-label="Audio Scripture player" data-testid="audio-studio-bar">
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
          <option value="zh">现代中文朗读 (cmncbs/t)</option>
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
        ) : (
          <>
            <select
              className="audio-select"
              value={voice}
              onChange={(e) => onChangeVoice(e.target.value)}
              aria-label="Voice selection"
              data-testid="audio-voice-select"
            >
              {(ttsConfig?.voices || [{ id: 'Sulafat', label: 'Sulafat · Warm Devotional' }]).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>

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
          style={{ maxWidth: '5.5rem' }}
          value={playbackRate}
          onChange={(e) => onChangeRate(Number(e.target.value))}
          aria-label="Playback speed"
        >
          <option value={0.85}>0.85×</option>
          <option value={1}>1.0×</option>
          <option value={1.15}>1.15×</option>
          <option value={1.3}>1.3×</option>
        </select>
      </div>

      <div className="audio-status">
        <span className={`status-dot ${status.state}`} aria-hidden="true" />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '22rem' }}>
          {status.state === 'error'
            ? status.errorMessage
            : status.activeSegment
              ? `${status.activeSegment.label} (${status.segmentIndex + 1}/${status.totalSegments})${status.cacheState ? ` · ${status.cacheState}` : ''}`
              : '就绪 · 点击朗读或任意经节的 ▶ 按钮'}
        </span>

        <button
          type="button"
          className="micro-btn"
          onClick={onOpenLexicon}
          title="Flag or add Mandarin Biblical TTS pronunciation overrides"
          data-testid="audio-lexicon-btn"
        >
          正音词典
        </button>
      </div>
    </aside>
  );
}
