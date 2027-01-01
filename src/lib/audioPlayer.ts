/**
 * Real-time streaming + prefetched cached audio engine for Modern Bible Studio.
 *
 * Features:
 *  - Live 24 kHz 16-bit LE PCM streaming from Gemini 3.8 TTS via Web Audio API gapless scheduling
 *  - Next-segment background prefetching so transitions across verse chunks, Bilingual Alternating
 *    (ZH <-> BSB), Chapter Briefings (Intro -> Scripture -> Takeaway), and Multi-Voice Dramatic
 *    Casts play with zero gap
 *  - Instant cached MP3/WAV playback (Local Cache HIT / GCS Cache HIT)
 *  - 1-click Voice Audition preview (`previewVoice`)
 *  - Auto-Advance to Next Chapter hook (`onQueueComplete`)
 *  - Sleep Timer (`off` | `15m` | `30m` | `chapter`) with live countdown
 *  - Media Session API (`navigator.mediaSession`) lock-screen / Bluetooth metadata & controls
 */
import type {
  AudioMode,
  ChapterResponse,
  DramaticSpeaker,
  DramaticTurn,
  LayoutMode,
  PlayableAudioTrack,
  SleepTimerMode,
  StudioAudioTrack,
  StudioAudioVerseTiming,
  VerseWeight,
} from './types';

export interface AudioSegment {
  id: string;
  label: string;
  verseStart?: number;
  verseWeights?: VerseWeight[];
  leadInSec?: number;
  text: string;
  lang: 'zh' | 'zh-Hant' | 'en';
  style?: string;
  voice?: string;
  directUrl?: string;
  cacheLabel?: string;
  verseTimings?: StudioAudioVerseTiming[];
  seekOffsetSec?: number;
  seekFraction?: number;
  turns?: DramaticTurn[];
  speakers?: DramaticSpeaker[];
}

export interface ChapterMediaInfo {
  title: string;
  artist?: string;
  album?: string;
}

export interface PlayerStatus {
  state: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  segmentIndex: number;
  totalSegments: number;
  activeSegment: AudioSegment | null;
  activeVerse: number | null;
  /** Normalized 0..1 reading progress within `activeVerse` (used for mid-verse Book-Flip turns). */
  activeVerseProgress: number;
  cacheState: string;
  errorMessage: string | null;
  prefetchedNext: boolean;
  isPreviewing: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number | null;
  currentTimeSec: number;
  durationSec: number;
  canSeek: boolean;
}

interface PrefetchedAudio {
  kind: 'blob' | 'pcm';
  blob?: Blob;
  pcmBytes?: Uint8Array;
  sampleRate?: number;
  cacheState: string;
}

export function formatSleepRemaining(sec: number | null): string {
  if (sec == null || sec <= 0) return '';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatAudioTime(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Extracts the starting verse number from a canticle chip label, e.g.
 * "圣诗一：玛丽亚《尊主颂》Magnificat (1:46–55)" -> 46
 * "Song I (Ruth) · Where You Go, I Will Go (1:16b–17)" -> 16
 */
export function parseCanticleStartVerse(label: string): number | null {
  const m = /\(\s*\d+\s*[:：]\s*(\d+)/.exec(String(label || ''));
  if (!m) return null;
  const v = Number.parseInt(m[1], 10);
  return Number.isFinite(v) && v > 0 ? v : null;
}

function clampUnit(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function findVerseAtTime(
  timings: StudioAudioVerseTiming[] | undefined,
  currentSec: number,
): number | null {
  if (!timings || timings.length === 0) return null;
  let active = timings[0].v;
  for (let i = 0; i < timings.length; i++) {
    if (currentSec + 0.25 >= timings[i].t) {
      active = timings[i].v;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Estimates relative spoken duration weight for a verse inside a multi-verse audio chunk.
 * Accounts for visible characters plus natural breath/punctuation pauses so cursor handoff
 * between grouped verses (e.g. v7 -> v8) aligns accurately with speech without extra API calls.
 */
export function computeSpokenWeight(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 1;
  const baseChars = clean.replace(/\s+/g, '').length;
  const majorPauses = (clean.match(/[。！？；.!?;]/g) || []).length * 3.0;
  const minorPauses = (clean.match(/[，、：,:—–]/g) || []).length * 1.4;
  return Math.max(2, baseChars + majorPauses + minorPauses + 2.5);
}

/**
 * Resolves BOTH the active verse AND normalized intra-verse progress (`0..1`) at `currentSec`:
 *  1. Exact SRT `verseTimings` intervals (Studio Musical Audio-Drama).
 *  2. Proportional spoken-weight intervals (2-voice Mandarin chunks & whole-chapter BSB).
 *  3. Single-verse segment fallback (`currentSec / durationSec`).
 */
export function resolveSegmentVerseProgress(
  segment: AudioSegment | null | undefined,
  currentSec: number,
  durationSec: number,
): { verse: number | null; progress: number } {
  if (!segment) return { verse: null, progress: 0 };

  if (segment.verseTimings && segment.verseTimings.length > 0) {
    const timings = segment.verseTimings;
    let activeIdx = 0;
    for (let i = 0; i < timings.length; i++) {
      if (currentSec + 0.25 >= timings[i].t) {
        activeIdx = i;
      } else {
        break;
      }
    }
    const startSec = timings[activeIdx].t;
    const endSec =
      activeIdx + 1 < timings.length
        ? timings[activeIdx + 1].t
        : Math.max(durationSec, startSec + 0.5);
    const span = Math.max(0.2, endSec - startSec);
    return {
      verse: timings[activeIdx].v,
      progress: clampUnit((currentSec - startSec) / span),
    };
  }

  if (segment.verseWeights && segment.verseWeights.length > 1 && durationSec > 0) {
    const weights = segment.verseWeights;
    const totalWeight = weights.reduce((sum, item) => sum + Math.max(0.5, item.weight), 0);
    if (totalWeight > 0) {
      const leadIn = Math.min(segment.leadInSec ?? 0.15, durationSec * 0.15);
      const bodyDur = Math.max(0.1, durationSec - leadIn);
      let elapsedWeight = 0;
      let activeIdx = 0;
      let activeStartSec = leadIn;
      let activeEndSec = durationSec;

      for (let i = 0; i < weights.length; i++) {
        const w = Math.max(0.5, weights[i].weight);
        const startSec = leadIn + (elapsedWeight / totalWeight) * bodyDur;
        const endSec = leadIn + ((elapsedWeight + w) / totalWeight) * bodyDur;
        if (currentSec + 0.18 >= startSec) {
          activeIdx = i;
          activeStartSec = startSec;
          activeEndSec = endSec;
        } else {
          break;
        }
        elapsedWeight += w;
      }
      const span = Math.max(0.2, activeEndSec - activeStartSec);
      return {
        verse: weights[activeIdx].v,
        progress: clampUnit((currentSec - activeStartSec) / span),
      };
    }
  }

  const verse = segment.verseStart ?? null;
  if (verse == null) return { verse: null, progress: 0 };
  const leadIn = durationSec > 0 ? Math.min(segment.leadInSec ?? 0.1, durationSec * 0.12) : 0;
  const span = Math.max(0.2, durationSec - leadIn);
  return {
    verse,
    progress: durationSec > 0 ? clampUnit((currentSec - leadIn) / span) : 0,
  };
}

/**
 * Resolves the exact verse currently being spoken at `currentSec` within `durationSec`:
 *  1. Uses exact SRT `verseTimings` when present (Studio Musical Audio-Drama).
 *  2. Uses proportional spoken-weight splits for multi-verse TTS / Dramatic / BSB Human tracks.
 *  3. Falls back cleanly to `segment.verseStart`.
 */
export function resolveSegmentVerseAtTime(
  segment: AudioSegment | null | undefined,
  currentSec: number,
  durationSec: number,
): number | null {
  return resolveSegmentVerseProgress(segment, currentSec, durationSec).verse;
}

export function buildMediaSessionMetadata(
  segment: AudioSegment | null,
  chapterInfo: ChapterMediaInfo | null,
  voiceLabel = '',
) {
  return {
    title: segment?.label || chapterInfo?.title || '悦读圣经 · Joyful Reader',
    // Narrator name only (e.g. 诗意叙事女声); never a model id.
    artist: chapterInfo?.artist || (voiceLabel ? `悦读圣经 · ${voiceLabel}` : '悦读圣经'),
    album: chapterInfo?.album || '悦读圣经',
    artwork: [
      { src: '/icon.svg', sizes: '512x512', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}

export function getAvailableAudioModes(
  data: Pick<ChapterResponse, 'studioAudio' | 'cachedZhVoices' | 'mirroredBsbNarrators' | 'bsbAudioLinks'> | null | undefined,
): AudioMode[] {
  if (!data) return [];
  const modes: AudioMode[] = [];
  if (data.studioAudio?.zh) modes.push('studio-zh');
  if (data.studioAudio?.en) modes.push('studio-en');
  if ((data.cachedZhVoices?.length || 0) > 0) modes.push('zh');
  const allowedNarrators =
    data.mirroredBsbNarrators && data.mirroredBsbNarrators.length > 0
      ? data.mirroredBsbNarrators
      : Object.keys(data.bsbAudioLinks || {});
  if (allowedNarrators.some((n) => Boolean(data.bsbAudioLinks?.[n]))) {
    modes.push('bsb-human');
  }
  return modes;
}

export function resolveBestAudioMode(
  data: Pick<ChapterResponse, 'studioAudio' | 'cachedZhVoices' | 'mirroredBsbNarrators' | 'bsbAudioLinks'> | null | undefined,
  layout: LayoutMode,
  preferredMode?: AudioMode | null,
): AudioMode {
  const available = getAvailableAudioModes(data);
  if (available.length === 0) return 'bsb-human';
  if (preferredMode && available.includes(preferredMode)) {
    return preferredMode;
  }
  const priority: AudioMode[] =
    layout === 'en-only'
      ? ['studio-en', 'bsb-human', 'studio-zh', 'zh']
      : ['studio-zh', 'zh', 'bsb-human', 'studio-en'];
  for (const candidate of priority) {
    if (available.includes(candidate)) return candidate;
  }
  return available[0];
}

export function getPlayableAudioTracks(
  data: Pick<ChapterResponse, 'studioAudio' | 'cachedZhVoices' | 'mirroredBsbNarrators' | 'bsbAudioLinks'> | null | undefined,
): PlayableAudioTrack[] {
  if (!data) return [];
  const tracks: PlayableAudioTrack[] = [];

  if (data.studioAudio?.zh) {
    tracks.push({
      id: 'studio-zh',
      mode: 'studio-zh',
      lang: 'zh',
      label: '中文原声剧',
      shortLabel: '中文原声剧',
      description: data.studioAudio.zh.hasSinging ? '多声部广播剧 · 含配乐吟唱' : '多声部原声广播剧',
      badge: data.studioAudio.zh.hasSinging ? '含吟唱' : '原声剧',
      durationSec: data.studioAudio.zh.durationSec,
      hasSinging: data.studioAudio.zh.hasSinging,
    });
  }

  for (const v of data.cachedZhVoices || []) {
    tracks.push({
      id: `zh:${v.id}`,
      mode: 'zh',
      lang: 'zh',
      voiceId: v.id,
      model: v.model || 'gemini-3.8-flash-lite-tts',
      label: `中文 · ${v.shortLabel}`,
      shortLabel: v.shortLabel,
      description:
        v.id === 'voice_a9q5t4vjrjca' ? '男声旁白 · 女声对话 · 全本 66 卷' : '普通话女声旁白',
      badge: v.id === 'voice_a9q5t4vjrjca' ? '男女双声' : v.gender === 'female' ? '女声' : '男声',
    });
  }

  if (data.studioAudio?.en) {
    tracks.push({
      id: 'studio-en',
      mode: 'studio-en',
      lang: 'en',
      label: '英文原声剧',
      shortLabel: '英文原声剧',
      description: data.studioAudio.en.hasSinging ? '英文多声部广播剧 · 含配乐吟唱' : '英文多声部原声广播剧',
      badge: data.studioAudio.en.hasSinging ? '含吟唱' : '原声剧',
      durationSec: data.studioAudio.en.durationSec,
      hasSinging: data.studioAudio.en.hasSinging,
    });
  }

  const allowedNarrators =
    data.mirroredBsbNarrators && data.mirroredBsbNarrators.length > 0
      ? data.mirroredBsbNarrators
      : [];
  for (const narrator of allowedNarrators) {
    if (!data.bsbAudioLinks?.[narrator]) continue;
    tracks.push({
      id: `bsb:${narrator}`,
      mode: 'bsb-human',
      lang: 'en',
      narratorId: narrator,
      label: narrator === 'souer' ? '英文 · Bob Souer 真人朗读' : `英文 · ${narrator} 真人朗读`,
      shortLabel: narrator === 'souer' ? '英文真人' : `英文 · ${narrator}`,
      description: '英文真人朗读 · 全本 66 卷',
      badge: '全本',
    });
  }

  return tracks;
}

export function resolveBestAudioTrack(
  tracks: PlayableAudioTrack[],
  layout: LayoutMode,
  preferredTrackId?: string | null,
  preferredZhVoiceId?: string | null,
): PlayableAudioTrack | null {
  if (!tracks.length) return null;
  if (preferredTrackId) {
    const exact = tracks.find((t) => t.id === preferredTrackId);
    if (exact) return exact;
  }

  if (layout === 'en-only') {
    return (
      tracks.find((t) => t.id === 'studio-en') ||
      tracks.find((t) => t.mode === 'bsb-human') ||
      tracks.find((t) => t.lang === 'en') ||
      tracks[0]
    );
  }

  const preferredZhTrack = preferredZhVoiceId
    ? tracks.find((t) => t.id === `zh:${preferredZhVoiceId}`)
    : null;
  return (
    tracks.find((t) => t.id === 'studio-zh') ||
    preferredZhTrack ||
    tracks.find((t) => t.lang === 'zh') ||
    tracks.find((t) => t.mode === 'bsb-human') ||
    tracks[0]
  );
}

export function computeVerseSeekFraction(
  weights: VerseWeight[] | undefined,
  targetVerseStart: number,
): number {
  if (!weights || weights.length <= 1) return 0;
  const totalWeight = weights.reduce((sum, item) => sum + Math.max(0.5, item.weight), 0);
  if (totalWeight <= 0) return 0;
  let elapsed = 0;
  for (const item of weights) {
    if (item.v >= targetVerseStart) break;
    elapsed += Math.max(0.5, item.weight);
  }
  return Math.max(0, Math.min(0.999, elapsed / totalWeight));
}

/**
 * Seconds to seek to inside a studio drama so playback starts just before `verseStart`
 * (first timing at/after the verse, else the last timing). Null when the track has no timings.
 */
export function findStudioSeekSec(
  studio: Pick<StudioAudioTrack, 'verses'> | null | undefined,
  verseStart: number,
): number | null {
  if (!studio || !studio.verses || studio.verses.length === 0) return null;
  const match = studio.verses.find((vt) => vt.v >= verseStart) || studio.verses[studio.verses.length - 1];
  return match ? Math.max(0, match.t - 0.15) : null;
}

export class ScriptureAudioEngine {
  private ctx: AudioContext | null = null;
  private abortController: AbortController | null = null;
  private activeHtmlAudio: HTMLAudioElement | null = null;
  private scheduledSources: AudioBufferSourceNode[] = [];
  private pcmTickInterval: ReturnType<typeof setInterval> | null = null;
  private queue: AudioSegment[] = [];
  private currentIdx = 0;
  private playbackRate = 1.0;
  private model = 'gemini-3.8-flash-lite-tts';
  private voice = 'voice_a9q5t4vjrjca';
  private voiceLabel = '温厚男中音';
  private isStopped = true;
  private isPreviewing = false;
  private playbackSessionId = 0;
  private chapterInfo: ChapterMediaInfo | null = null;
  private onStatus: (status: PlayerStatus) => void;
  private onQueueComplete?: () => void;

  // Next-segment background prefetch state
  private prefetchMap = new Map<string, Promise<PrefetchedAudio | null>>();
  private prefetchControllers = new Map<string, AbortController>();

  // Sleep timer & timeline state
  private sleepMode: SleepTimerMode = 'off';
  private sleepDeadlineMs: number | null = null;
  private sleepInterval: ReturnType<typeof setInterval> | null = null;
  private lastCacheState = '';
  private lastState: PlayerStatus['state'] = 'idle';
  private lastActiveVerse: number | null = null;
  private lastActiveVerseProgress = 0;
  private lastErrorMessage: string | null = null;
  private currentTimeSec = 0;
  private durationSec = 0;
  private canSeek = false;
  private consecutiveMissingSkips = 0;
  // Settles the in-flight playUrlAudio() promise when playback is torn down (so finally-blocks revoke blob URLs)
  private settleActiveAudio: (() => void) | null = null;
  // True while the user has explicitly paused Web Audio playback (prevents silent auto-resume)
  private userPaused = false;

  constructor(
    onStatus: (status: PlayerStatus) => void,
    opts: { onQueueComplete?: () => void } = {},
  ) {
    this.onStatus = onStatus;
    this.onQueueComplete = opts.onQueueComplete;
    this.registerMediaSessionHandlers();
  }

  private getSleepRemainingSec(): number | null {
    if (this.sleepMode === '15m' || this.sleepMode === '30m') {
      if (!this.sleepDeadlineMs) return null;
      return Math.max(0, Math.ceil((this.sleepDeadlineMs - Date.now()) / 1000));
    }
    return null;
  }

  private clearPcmTick() {
    if (this.pcmTickInterval) {
      clearInterval(this.pcmTickInterval);
      this.pcmTickInterval = null;
    }
  }

  private emit(partial: Partial<PlayerStatus>) {
    if (partial.state) this.lastState = partial.state;
    if (partial.cacheState !== undefined) this.lastCacheState = partial.cacheState;
    if (partial.activeVerse !== undefined) this.lastActiveVerse = partial.activeVerse;
    if (partial.activeVerseProgress !== undefined) {
      this.lastActiveVerseProgress = clampUnit(partial.activeVerseProgress);
    }
    if (partial.errorMessage !== undefined) this.lastErrorMessage = partial.errorMessage;
    if (partial.currentTimeSec !== undefined) this.currentTimeSec = partial.currentTimeSec;
    if (partial.durationSec !== undefined) this.durationSec = partial.durationSec;
    if (partial.canSeek !== undefined) this.canSeek = partial.canSeek;
    const nextSeg = this.queue[this.currentIdx + 1];
    const activeSeg = partial.activeSegment !== undefined ? partial.activeSegment : this.queue[this.currentIdx] || null;
    const status: PlayerStatus = {
      state: this.lastState,
      segmentIndex: this.currentIdx,
      totalSegments: this.queue.length,
      activeSegment: activeSeg,
      activeVerse: this.lastActiveVerse,
      activeVerseProgress: this.lastActiveVerseProgress,
      cacheState: this.lastCacheState,
      errorMessage: this.lastErrorMessage,
      prefetchedNext: Boolean(nextSeg && this.prefetchMap.has(nextSeg.id)),
      isPreviewing: this.isPreviewing,
      sleepTimerMode: this.sleepMode,
      sleepRemainingSec: this.getSleepRemainingSec(),
      currentTimeSec: this.currentTimeSec,
      durationSec: this.durationSec,
      canSeek: this.canSeek,
      ...partial,
    };
    this.onStatus(status);
    this.syncMediaSession(status);
  }

  setCallbacks(opts: { onQueueComplete?: () => void }) {
    this.onQueueComplete = opts.onQueueComplete;
  }

  setChapterInfo(info: ChapterMediaInfo | null) {
    this.chapterInfo = info;
  }

  setOptions(opts: { model?: string; voice?: string; voiceLabel?: string; playbackRate?: number }) {
    const voiceOrModelChanged =
      (opts.model && opts.model !== this.model) || (opts.voice && opts.voice !== this.voice);
    if (opts.model) this.model = opts.model;
    if (opts.voice) this.voice = opts.voice;
    if (opts.voiceLabel) this.voiceLabel = opts.voiceLabel;
    if (opts.playbackRate) {
      this.playbackRate = opts.playbackRate;
      if (this.activeHtmlAudio) {
        this.activeHtmlAudio.playbackRate = opts.playbackRate;
      }
    }
    if (voiceOrModelChanged) {
      this.clearPrefetchCache();
    }
  }

  setSleepTimer(mode: SleepTimerMode) {
    this.sleepMode = mode;
    if (this.sleepInterval) {
      clearInterval(this.sleepInterval);
      this.sleepInterval = null;
    }

    if (mode === '15m' || mode === '30m') {
      const minutes = mode === '15m' ? 15 : 30;
      this.sleepDeadlineMs = Date.now() + minutes * 60 * 1000;
      this.sleepInterval = setInterval(() => {
        const rem = this.getSleepRemainingSec();
        if (rem !== null && rem <= 0) {
          this.setSleepTimer('off');
          this.stop();
          return;
        }
        this.emit({});
      }, 1000);
    } else {
      this.sleepDeadlineMs = null;
    }
    this.emit({});
  }

  private clearPrefetchCache() {
    for (const ctrl of this.prefetchControllers.values()) {
      ctrl.abort();
    }
    this.prefetchControllers.clear();
    this.prefetchMap.clear();
  }

  private ensureAudioContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: 24000 });
    }
    if (this.ctx.state === 'suspended' && !this.userPaused) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Stops and forgets every scheduled Web Audio source. */
  private stopScheduledSources() {
    for (const src of this.scheduledSources) {
      try {
        src.stop();
      } catch {
        // already ended
      }
    }
    this.scheduledSources = [];
  }

  /**
   * Resolves once the AudioContext clock reaches `endAt` (or on abort). Unlike a wall-clock setTimeout,
   * this freezes while the context is suspended, so pausing mid-segment never advances the queue.
   */
  private waitForCtxTime(ctx: AudioContext, endAt: number, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        if (timer) clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      if (signal.aborted) {
        resolve();
        return;
      }
      signal.addEventListener('abort', done, { once: true });
      const check = () => {
        if (signal.aborted) return done();
        const rem = endAt - ctx.currentTime;
        if (rem <= 0 || ctx.state === 'closed') return done();
        timer = setTimeout(check, Math.min(250, rem * 1000 + 20));
      };
      check();
    });
  }

  private registerMediaSessionHandlers() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Browser may not support a specific action
      }
    };
    safeSet('play', () => {
      if (this.lastState === 'paused') {
        this.togglePause().catch(() => {});
      }
    });
    safeSet('pause', () => {
      if (this.lastState === 'playing') {
        this.togglePause().catch(() => {});
      }
    });
    safeSet('previoustrack', () => {
      this.skip(-1).catch(() => {});
    });
    safeSet('nexttrack', () => {
      this.skip(1).catch(() => {});
    });
    safeSet('seekbackward', (details) => {
      this.seekRelative(-(details?.seekOffset || 15));
    });
    safeSet('seekforward', (details) => {
      this.seekRelative(details?.seekOffset || 15);
    });
    safeSet('stop', () => {
      this.stop();
    });
  }

  private syncMediaSession(status: PlayerStatus) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      if (status.state === 'idle' || status.state === 'error') {
        navigator.mediaSession.playbackState = 'none';
        return;
      }
      navigator.mediaSession.playbackState = status.state === 'paused' ? 'paused' : 'playing';
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata(
          buildMediaSessionMetadata(status.activeSegment, this.chapterInfo, this.voiceLabel),
        );
      }
    } catch {
      // Ignore MediaSession metadata errors in headless/restricted environments
    }
  }

  stop(opts: { keepSleepTimer?: boolean } = {}) {
    this.playbackSessionId++;
    this.isStopped = true;
    this.isPreviewing = false;
    this.queue = [];
    this.currentIdx = 0;
    this.clearPcmTick();
    this.abortController?.abort();
    this.abortController = null;
    this.clearPrefetchCache();

    if (this.activeHtmlAudio) {
      const prevAudio = this.activeHtmlAudio;
      this.activeHtmlAudio = null;
      prevAudio.onloadedmetadata = null;
      prevAudio.ondurationchange = null;
      prevAudio.ontimeupdate = null;
      prevAudio.onplaying = null;
      prevAudio.onended = null;
      prevAudio.onerror = null;
      try {
        prevAudio.pause();
        prevAudio.removeAttribute('src');
        prevAudio.load();
      } catch {
        // ignore media teardown error
      }
    }
    const settle = this.settleActiveAudio;
    this.settleActiveAudio = null;
    settle?.();
    this.stopScheduledSources();
    this.userPaused = false;
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.consecutiveMissingSkips = 0;
    if (!opts.keepSleepTimer && this.sleepMode === 'chapter') {
      this.sleepMode = 'off';
    }
    this.emit({
      state: 'idle',
      activeSegment: null,
      activeVerse: null,
      activeVerseProgress: 0,
      segmentIndex: 0,
      totalSegments: 0,
      cacheState: '',
      errorMessage: null,
      prefetchedNext: false,
      isPreviewing: false,
      currentTimeSec: 0,
      durationSec: 0,
      canSeek: false,
    });
  }

  async togglePause() {
    try {
      if (this.activeHtmlAudio) {
        if (this.activeHtmlAudio.paused) {
          await this.activeHtmlAudio.play();
          this.emit({ state: 'playing', errorMessage: null });
        } else {
          this.activeHtmlAudio.pause();
          this.emit({ state: 'paused' });
        }
        return;
      }
      if (this.ctx) {
        if (this.ctx.state === 'running') {
          this.userPaused = true;
          await this.ctx.suspend();
          this.emit({ state: 'paused' });
        } else if (this.ctx.state === 'suspended') {
          this.userPaused = false;
          await this.ctx.resume();
          this.emit({ state: 'playing', errorMessage: null });
        }
      }
    } catch (err) {
      this.emit({
        state: 'paused',
        errorMessage: err instanceof Error ? err.message : 'Playback was blocked by the browser.',
      });
    }
  }

  async playQueue(segments: AudioSegment[], startIndex = 0) {
    const nextQueue = segments.slice();
    this.stop({ keepSleepTimer: true });
    if (!nextQueue.length) return;
    const sessionId = ++this.playbackSessionId;
    this.queue = nextQueue;
    this.currentIdx = Math.max(0, Math.min(startIndex, nextQueue.length - 1));
    this.isStopped = false;
    this.isPreviewing = false;
    await this.playCurrentSegment(sessionId);
  }

  /**
   * 1-click voice audition preview via POST /api/tts/preview (writes through to cache).
   */
  async previewVoice(opts: { voice: string; model: string; label?: string }) {
    this.stop({ keepSleepTimer: true });
    const sessionId = ++this.playbackSessionId;
    this.isStopped = false;
    this.isPreviewing = true;
    const previewSeg: AudioSegment = {
      id: `preview-${opts.voice}-${opts.model}`,
      label: `试听音色 · ${opts.label || opts.voice}`,
      text: '',
      lang: 'zh',
      voice: opts.voice,
    };
    this.queue = [previewSeg];
    this.currentIdx = 0;
    this.emit({ state: 'loading', activeVerse: null, activeVerseProgress: 0, cacheState: '', errorMessage: null, isPreviewing: true });

    try {
      const controller = new AbortController();
      this.abortController = controller;
      const response = await fetch('/api/tts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ voice: opts.voice, model: opts.model }),
      });
      if (sessionId !== this.playbackSessionId || this.isStopped) return;
      await this.consumeTtsResponse(response, controller, previewSeg, sessionId);
    } catch (err) {
      if (sessionId !== this.playbackSessionId || this.isStopped || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.emit({
        state: 'error',
        errorMessage: err instanceof Error ? err.message : 'Voice preview failed',
        isPreviewing: false,
      });
      return;
    }

    if (sessionId === this.playbackSessionId && !this.isStopped) {
      this.stop({ keepSleepTimer: true });
    }
  }

  async skip(delta: number) {
    if (!this.queue.length) return;
    const target = this.currentIdx + delta;
    if (target < 0 || target >= this.queue.length) {
      this.stop({ keepSleepTimer: true });
      return;
    }
    await this.jumpToSegment(target);
  }

  async jumpToSegment(index: number) {
    if (!this.queue.length) return;
    const target = Math.max(0, Math.min(index, this.queue.length - 1));
    const cleanQueue = this.queue.map((seg) => ({
      ...seg,
      seekFraction: undefined,
      seekOffsetSec: undefined,
    }));
    await this.playQueue(cleanQueue, target);
  }

  seekRelative(deltaSec: number): boolean {
    if (!this.activeHtmlAudio) return false;
    const dur =
      Number.isFinite(this.activeHtmlAudio.duration) && this.activeHtmlAudio.duration > 0
        ? this.activeHtmlAudio.duration
        : this.durationSec;
    if (dur <= 0) return false;
    const target = Math.max(0, Math.min(Math.max(0, dur - 0.5), (this.activeHtmlAudio.currentTime || 0) + deltaSec));
    return this.seekActiveTrack(target);
  }

  private buildRequestBody(segment: AudioSegment) {
    if (segment.turns?.length && segment.speakers?.length) {
      return {
        lang: segment.lang,
        model: this.model,
        turns: segment.turns,
        speakers: segment.speakers,
      };
    }
    return {
      text: segment.text,
      lang: segment.lang,
      model: this.model,
      voice: segment.voice || this.voice,
      style: segment.style,
    };
  }

  /**
   * Background-prefetches the next segment in the queue so transitions are completely seamless.
   */
  private prefetchSegmentAt(index: number, sessionId: number) {
    const seg = this.queue[index];
    if (!seg || seg.directUrl || this.prefetchMap.has(seg.id)) return;

    const controller = new AbortController();
    this.prefetchControllers.set(seg.id, controller);

    const promise = (async (): Promise<PrefetchedAudio | null> => {
      try {
        const res = await fetch('/api/tts/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(this.buildRequestBody(seg)),
        });
        if (!res.ok) return null;

        const contentType = res.headers.get('content-type') || '';
        const cacheState = res.headers.get('x-audio-cache') || 'PREFETCH';
        if (contentType.includes('audio/mpeg') || contentType.includes('audio/wav')) {
          const blob = await res.blob();
          return { kind: 'blob', blob, cacheState: `${cacheState} · PREFETCH` };
        }
        const sampleRate = Number(res.headers.get('x-sample-rate') || 24000);
        const buf = new Uint8Array(await res.arrayBuffer());
        return { kind: 'pcm', pcmBytes: buf, sampleRate, cacheState: `${cacheState} · PREFETCH` };
      } catch {
        return null;
      } finally {
        if (this.prefetchControllers.get(seg.id) === controller) this.prefetchControllers.delete(seg.id);
      }
    })();

    this.prefetchMap.set(seg.id, promise);
    promise.then(() => {
      if (sessionId === this.playbackSessionId && !this.isStopped) this.emit({});
    });
  }

  private async playCurrentSegment(sessionId: number) {
    if (sessionId !== this.playbackSessionId || this.isStopped || this.currentIdx >= this.queue.length) {
      if (sessionId === this.playbackSessionId && !this.isStopped) {
        this.stop({ keepSleepTimer: true });
      }
      return;
    }

    const segment = this.queue[this.currentIdx];
    const initialVerse =
      segment.seekOffsetSec && segment.verseTimings?.length
        ? findVerseAtTime(segment.verseTimings, segment.seekOffsetSec)
        : segment.verseStart ?? null;
    this.emit({
      state: 'loading',
      activeSegment: segment,
      activeVerse: initialVerse,
      activeVerseProgress: 0,
      cacheState: '',
      currentTimeSec: segment.seekOffsetSec || 0,
      durationSec: 0,
      canSeek: false,
    });

    // Kick off next-segment background prefetch immediately for zero-gap transitions
    if (this.currentIdx + 1 < this.queue.length) {
      this.prefetchSegmentAt(this.currentIdx + 1, sessionId);
    }

    try {
      if (segment.directUrl) {
        await this.playUrlAudio(
          segment.directUrl,
          segment.cacheLabel || 'DIRECT-BSB',
          segment,
          sessionId,
          segment.seekOffsetSec,
        );
      } else {
        const prefetchedPromise = this.prefetchMap.get(segment.id);
        if (prefetchedPromise) {
          this.prefetchMap.delete(segment.id);
          const prefetched = await prefetchedPromise;
          if (sessionId !== this.playbackSessionId || this.isStopped) return;
          if (prefetched) {
            await this.playPrefetchedAudio(prefetched, segment, sessionId);
          } else {
            await this.streamOrPlayTtsSegment(segment, sessionId);
          }
        } else {
          await this.streamOrPlayTtsSegment(segment, sessionId);
        }
      }

      if (sessionId === this.playbackSessionId && !this.isStopped) {
        this.consecutiveMissingSkips = 0;
        this.currentIdx++;
        if (this.currentIdx < this.queue.length) {
          await this.playCurrentSegment(sessionId);
        } else {
          // Natural end of chapter queue!
          const stoppedByChapterTimer = this.sleepMode === 'chapter';
          if (stoppedByChapterTimer) {
            this.setSleepTimer('off');
          }
          this.stop({ keepSleepTimer: true });
          if (!stoppedByChapterTimer && this.onQueueComplete) {
            this.onQueueComplete();
          }
        }
      }
    } catch (err) {
      if (sessionId !== this.playbackSessionId || this.isStopped || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      const status = (err as Error & { status?: number })?.status;
      if (status === 404 && this.consecutiveMissingSkips < 1 && this.currentIdx + 1 < this.queue.length) {
        this.consecutiveMissingSkips += 1;
        this.currentIdx += 1;
        await this.playCurrentSegment(sessionId);
        return;
      }
      const message = err instanceof Error ? err.message : 'Audio playback error';
      this.emit({ state: 'error', errorMessage: message });
    }
  }

  seekActiveTrack(seconds: number, verseStart?: number): boolean {
    if (!this.activeHtmlAudio) return false;
    try {
      const clamped = Math.max(0, seconds);
      this.activeHtmlAudio.currentTime = clamped;
      const cur = this.queue[this.currentIdx] || null;
      const dur = Number.isFinite(this.activeHtmlAudio.duration) && this.activeHtmlAudio.duration > 0
        ? this.activeHtmlAudio.duration
        : this.durationSec;
      const resolved = resolveSegmentVerseProgress(cur, clamped, dur);
      const resolvedVerse = verseStart != null ? verseStart : resolved.verse;
      const resolvedProgress = verseStart != null && verseStart !== resolved.verse ? 0 : resolved.progress;
      this.emit({
        currentTimeSec: clamped,
        durationSec: dur,
        canSeek: dur > 0,
        activeVerse: resolvedVerse,
        activeVerseProgress: resolvedProgress,
      });
      return true;
    } catch {
      return false;
    }
  }

  private async playPrefetchedAudio(prefetched: PrefetchedAudio, segment: AudioSegment, sessionId: number) {
    if (prefetched.kind === 'blob' && prefetched.blob) {
      const objUrl = URL.createObjectURL(prefetched.blob);
      try {
        await this.playUrlAudio(objUrl, prefetched.cacheState, segment, sessionId);
      } finally {
        URL.revokeObjectURL(objUrl);
      }
      return;
    }
    if (prefetched.kind === 'pcm' && prefetched.pcmBytes) {
      const controller = new AbortController();
      this.abortController = controller;
      await this.playRawPcmBuffer(
        prefetched.pcmBytes,
        prefetched.sampleRate || 24000,
        prefetched.cacheState,
        controller,
        segment,
        sessionId,
      );
    }
  }

  private playUrlAudio(
    url: string,
    cacheState: string,
    segment: AudioSegment,
    sessionId: number,
    seekOffsetSec?: number,
  ): Promise<void> {
    return new Promise((rawResolve, rawReject) => {
      if (sessionId !== this.playbackSessionId || this.isStopped) {
        rawResolve();
        return;
      }
      let settled = false;
      const resolve = () => {
        if (settled) return;
        settled = true;
        if (this.settleActiveAudio === resolve) this.settleActiveAudio = null;
        rawResolve();
      };
      const reject = (err: unknown) => {
        if (settled) return;
        settled = true;
        if (this.settleActiveAudio === resolve) this.settleActiveAudio = null;
        rawReject(err);
      };
      this.settleActiveAudio = resolve;
      const audio = new Audio(url);
      audio.preload = 'auto';
      audio.playbackRate = this.playbackRate;
      this.activeHtmlAudio = audio;

      const isCurrent = () => sessionId === this.playbackSessionId && !this.isStopped && this.activeHtmlAudio === audio;

      let appliedSeek = false;
      const applySeekIfNeeded = () => {
        if (appliedSeek) return;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        let targetSec = 0;
        if (seekOffsetSec && seekOffsetSec > 0) {
          targetSec = dur > 0 ? Math.min(seekOffsetSec, Math.max(0, dur - 0.5)) : seekOffsetSec;
        } else if (segment.seekFraction && segment.seekFraction > 0 && dur > 0) {
          const leadIn = Math.min(segment.leadInSec ?? 0.15, dur * 0.15);
          targetSec = leadIn + segment.seekFraction * Math.max(0.1, dur - leadIn);
        }
        if (targetSec > 0) {
          appliedSeek = true;
          try {
            audio.currentTime = targetSec;
          } catch {
            // ignore seek error before metadata
          }
        }
      };

      const emitDurationMeta = () => {
        if (!isCurrent()) return;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        const nowSec = audio.currentTime || 0;
        const resolved = resolveSegmentVerseProgress(segment, nowSec, dur);
        if (dur > 0) {
          this.emit({
            currentTimeSec: nowSec,
            durationSec: dur,
            canSeek: true,
            activeVerse: resolved.verse,
            activeVerseProgress: resolved.progress,
          });
        }
      };

      audio.onloadedmetadata = () => {
        applySeekIfNeeded();
        emitDurationMeta();
      };
      audio.ondurationchange = () => {
        emitDurationMeta();
      };

      let lastEmittedSec = -1;
      audio.ontimeupdate = () => {
        if (!isCurrent()) return;
        const nowSec = audio.currentTime || 0;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : this.durationSec;
        const resolved = resolveSegmentVerseProgress(segment, nowSec, dur);
        const verseChanged = resolved.verse !== this.lastActiveVerse;
        const progressChanged = Math.abs(resolved.progress - this.lastActiveVerseProgress) >= 0.07;
        const wholeSec = Math.floor(nowSec);
        if (verseChanged || progressChanged || wholeSec !== lastEmittedSec) {
          lastEmittedSec = wholeSec;
          this.emit({
            state: audio.paused ? 'paused' : 'playing',
            cacheState,
            currentTimeSec: nowSec,
            durationSec: dur,
            canSeek: dur > 0,
            activeVerse: resolved.verse,
            activeVerseProgress: resolved.progress,
          });
        }
      };

      audio.onplaying = () => {
        applySeekIfNeeded();
        if (!isCurrent()) return;
        const nowSec = audio.currentTime || 0;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : this.durationSec;
        const resolved = resolveSegmentVerseProgress(segment, nowSec, dur);
        this.emit({
          state: 'playing',
          cacheState,
          currentTimeSec: nowSec,
          durationSec: dur,
          canSeek: dur > 0,
          activeVerse: resolved.verse,
          activeVerseProgress: resolved.progress,
        });
      };
      audio.onended = () => {
        if (this.activeHtmlAudio === audio) {
          this.activeHtmlAudio = null;
        }
        resolve();
      };
      audio.onerror = () => {
        if (this.activeHtmlAudio === audio) {
          this.activeHtmlAudio = null;
        }
        if (!isCurrent()) {
          resolve();
          return;
        }
        reject(new Error('音频加载失败，请稍后重试 · Could not load audio track.'));
      };
      audio.play().catch((err) => {
        if (!isCurrent()) {
          resolve();
          return;
        }
        if (err instanceof DOMException && err.name === 'NotSupportedError') {
          reject(new Error('音频加载失败，请稍后重试 · Could not load audio track.'));
        } else if (err instanceof DOMException && err.name === 'NotAllowedError') {
          reject(new Error('浏览器阻止了自动播放，请再次点击播放 · Tap play to start audio.'));
        } else {
          reject(err);
        }
      });
    });
  }

  private async playRawPcmBuffer(
    bytes: Uint8Array,
    sampleRate: number,
    cacheState: string,
    controller: AbortController,
    segment: AudioSegment,
    sessionId: number,
  ) {
    const evenLen = bytes.length - (bytes.length % 2);
    if (evenLen < 2 || sessionId !== this.playbackSessionId || this.isStopped) return;
    const ctx = this.ensureAudioContext();
    const sampleCount = evenLen / 2;
    const view = new DataView(bytes.buffer, bytes.byteOffset, evenLen);
    const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }

    const rate = this.playbackRate;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(ctx.destination);
    this.stopScheduledSources();
    this.scheduledSources = [src];
    const startedAt = ctx.currentTime + 0.01;
    const totalDur = buffer.duration;
    src.start(startedAt);
    const initialPcm = resolveSegmentVerseProgress(segment, 0, totalDur);
    this.emit({
      state: 'playing',
      cacheState,
      currentTimeSec: 0,
      durationSec: totalDur,
      canSeek: false,
      activeVerse: initialPcm.verse,
      activeVerseProgress: initialPcm.progress,
    });

    this.clearPcmTick();
    this.pcmTickInterval = setInterval(() => {
      if (sessionId !== this.playbackSessionId || this.isStopped) {
        this.clearPcmTick();
        return;
      }
      if (ctx.state !== 'running') return;
      const elapsed = Math.max(0, Math.min(totalDur, (ctx.currentTime - startedAt) * rate));
      const resolved = resolveSegmentVerseProgress(segment, elapsed, totalDur);
      const progressChanged = Math.abs(resolved.progress - this.lastActiveVerseProgress) >= 0.07;
      if (resolved.verse !== this.lastActiveVerse || progressChanged || Math.floor(elapsed) !== Math.floor(this.currentTimeSec)) {
        this.emit({
          state: 'playing',
          cacheState,
          currentTimeSec: elapsed,
          durationSec: totalDur,
          canSeek: false,
          activeVerse: resolved.verse,
          activeVerseProgress: resolved.progress,
        });
      }
    }, 180);

    try {
      await this.waitForCtxTime(ctx, startedAt + buffer.duration / rate + 0.04, controller.signal);
    } finally {
      this.clearPcmTick();
    }
  }

  private async streamOrPlayTtsSegment(segment: AudioSegment, sessionId: number) {
    const controller = new AbortController();
    this.abortController = controller;

    const response = await fetch('/api/tts/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(this.buildRequestBody(segment)),
    });
    if (sessionId !== this.playbackSessionId || this.isStopped) return;

    await this.consumeTtsResponse(response, controller, segment, sessionId);
  }

  private async consumeTtsResponse(
    response: Response,
    controller: AbortController,
    segment: AudioSegment,
    sessionId: number,
  ) {
    if (!response.ok) {
      let msg = `TTS error (${response.status})`;
      try {
        const j = await response.json();
        if (j.error) msg = j.error;
      } catch {
        // ignore parse error
      }
      const err = new Error(msg) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }

    const contentType = response.headers.get('content-type') || '';
    const cacheState = response.headers.get('x-audio-cache') || '';

    // Cache HIT (MP3 or WAV): play via blob URL with full speed control & exact verse timing
    if (contentType.includes('audio/mpeg') || contentType.includes('audio/wav')) {
      const blob = await response.blob();
      if (sessionId !== this.playbackSessionId || this.isStopped) return;
      const objUrl = URL.createObjectURL(blob);
      try {
        await this.playUrlAudio(objUrl, cacheState || 'HIT', segment, sessionId);
      } finally {
        URL.revokeObjectURL(objUrl);
      }
      return;
    }

    // Cache MISS (Live Stream): headerless 24 kHz 16-bit LE PCM -> gapless Web Audio scheduling
    const ctx = this.ensureAudioContext();
    const sampleRate = Number(response.headers.get('x-sample-rate') || 24000);
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('Streaming response body unavailable in this browser.');
    }

    let leftoverByte: Uint8Array | null = null;
    let nextStartTime = ctx.currentTime + 0.06;
    let streamStartCtxTime = nextStartTime;
    let startedPlaying = false;
    let totalReceivedAudioSec = 0;
    let streamFinished = false;
    const estCharsPerSec = segment.lang === 'en' ? 14.0 : 3.4;
    const estFallbackDur = Math.max(1.5, (segment.text?.length || 12) / estCharsPerSec);
    const rate = this.playbackRate;
    this.stopScheduledSources();

    const startLiveCursorTicker = () => {
      this.clearPcmTick();
      this.pcmTickInterval = setInterval(() => {
        if (sessionId !== this.playbackSessionId || this.isStopped) {
          this.clearPcmTick();
          return;
        }
        if (ctx.state !== 'running') return;
        const estTotalDur = streamFinished
          ? Math.max(0.5, totalReceivedAudioSec)
          : Math.max(estFallbackDur, totalReceivedAudioSec);
        const elapsed = Math.max(0, Math.min(estTotalDur, (ctx.currentTime - streamStartCtxTime) * rate));
        const resolved = resolveSegmentVerseProgress(segment, elapsed, estTotalDur);
        const progressChanged = Math.abs(resolved.progress - this.lastActiveVerseProgress) >= 0.07;
        if (resolved.verse !== this.lastActiveVerse || progressChanged || Math.floor(elapsed) !== Math.floor(this.currentTimeSec)) {
          this.emit({
            state: 'playing',
            cacheState: cacheState || 'LIVE',
            currentTimeSec: elapsed,
            durationSec: estTotalDur,
            canSeek: false,
            activeVerse: resolved.verse,
            activeVerseProgress: resolved.progress,
          });
        }
      }, 180);
    };

    const schedulePcmBytes = (rawBytes: Uint8Array) => {
      let bytes = rawBytes;
      if (leftoverByte) {
        const merged = new Uint8Array(leftoverByte.length + bytes.length);
        merged.set(leftoverByte, 0);
        merged.set(bytes, leftoverByte.length);
        bytes = merged;
        leftoverByte = null;
      }

      if (bytes.length % 2 === 1) {
        leftoverByte = bytes.slice(bytes.length - 1);
        bytes = bytes.slice(0, bytes.length - 1);
      }
      if (bytes.length < 2) return;

      const sampleCount = bytes.length / 2;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      src.connect(ctx.destination);

      const startAt = Math.max(nextStartTime, ctx.currentTime + 0.015);
      src.start(startAt);
      totalReceivedAudioSec += buffer.duration;
      nextStartTime = startAt + buffer.duration / rate;
      this.scheduledSources.push(src);

      if (!startedPlaying) {
        startedPlaying = true;
        streamStartCtxTime = startAt;
        const initialStream = resolveSegmentVerseProgress(segment, 0, estFallbackDur);
        this.emit({
          state: 'playing',
          cacheState: cacheState || 'LIVE',
          currentTimeSec: 0,
          durationSec: Math.max(estFallbackDur, totalReceivedAudioSec),
          canSeek: false,
          activeVerse: initialStream.verse,
          activeVerseProgress: initialStream.progress,
        });
        startLiveCursorTicker();
      }
    };

    let pending: Uint8Array[] = [];
    let pendingBytes = 0;
    const FLUSH_THRESHOLD = 9600;

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (sessionId !== this.playbackSessionId || this.isStopped) {
          reader.cancel().catch(() => {});
          return;
        }
        if (value && value.length > 0) {
          pending.push(value);
          pendingBytes += value.length;
          if (pendingBytes >= FLUSH_THRESHOLD) {
            const combined = new Uint8Array(pendingBytes);
            let off = 0;
            for (const p of pending) {
              combined.set(p, off);
              off += p.length;
            }
            pending = [];
            pendingBytes = 0;
            schedulePcmBytes(combined);
          }
        }
        if (done) break;
      }

      if (pendingBytes > 0) {
        const combined = new Uint8Array(pendingBytes);
        let off = 0;
        for (const p of pending) {
          combined.set(p, off);
          off += p.length;
        }
        schedulePcmBytes(combined);
      }
      streamFinished = true;

      if (nextStartTime > ctx.currentTime && sessionId === this.playbackSessionId && !this.isStopped) {
        await this.waitForCtxTime(ctx, nextStartTime + 0.06, controller.signal);
      }
    } finally {
      this.clearPcmTick();
    }
  }
}
