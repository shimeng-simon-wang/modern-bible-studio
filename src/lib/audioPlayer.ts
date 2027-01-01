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
import type { DramaticSpeaker, DramaticTurn, SleepTimerMode, StudioAudioVerseTiming } from './types';

export interface AudioSegment {
  id: string;
  label: string;
  verseStart?: number;
  text: string;
  lang: 'zh' | 'zh-Hant' | 'en';
  style?: string;
  voice?: string;
  directUrl?: string;
  cacheLabel?: string;
  verseTimings?: StudioAudioVerseTiming[];
  seekOffsetSec?: number;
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

export function buildMediaSessionMetadata(
  segment: AudioSegment | null,
  chapterInfo: ChapterMediaInfo | null,
  voiceLabel = 'Gemini 3.8 TTS',
) {
  return {
    title: segment?.label || chapterInfo?.title || 'Modern Bible Studio',
    artist: chapterInfo?.artist || `现代读经室 · ${voiceLabel}`,
    album: chapterInfo?.album || 'Modern Bible Studio (cmncbs + BSB)',
    artwork: [
      { src: '/icon.svg', sizes: '512x512', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}

export class ScriptureAudioEngine {
  private ctx: AudioContext | null = null;
  private abortController: AbortController | null = null;
  private activeHtmlAudio: HTMLAudioElement | null = null;
  private scheduledSources: AudioBufferSourceNode[] = [];
  private queue: AudioSegment[] = [];
  private currentIdx = 0;
  private playbackRate = 1.0;
  private model = 'gemini-3.8-flash-lite-tts';
  private voice = 'voice_lce9ffuevaxv';
  private voiceLabel = 'Voice Design';
  private isStopped = true;
  private isPreviewing = false;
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
  private currentTimeSec = 0;
  private durationSec = 0;
  private canSeek = false;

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

  private emit(partial: Partial<PlayerStatus>) {
    if (partial.state) this.lastState = partial.state;
    if (partial.cacheState !== undefined) this.lastCacheState = partial.cacheState;
    if (partial.currentTimeSec !== undefined) this.currentTimeSec = partial.currentTimeSec;
    if (partial.durationSec !== undefined) this.durationSec = partial.durationSec;
    if (partial.canSeek !== undefined) this.canSeek = partial.canSeek;
    const nextSeg = this.queue[this.currentIdx + 1];
    const status: PlayerStatus = {
      state: this.lastState,
      segmentIndex: this.currentIdx,
      totalSegments: this.queue.length,
      activeSegment: this.queue[this.currentIdx] || null,
      cacheState: this.lastCacheState,
      errorMessage: null,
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
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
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
    this.isStopped = true;
    this.isPreviewing = false;
    this.abortController?.abort();
    this.abortController = null;
    this.clearPrefetchCache();

    if (this.activeHtmlAudio) {
      this.activeHtmlAudio.pause();
      this.activeHtmlAudio.src = '';
      this.activeHtmlAudio = null;
    }
    for (const src of this.scheduledSources) {
      try {
        src.stop();
      } catch {
        // already ended
      }
    }
    this.scheduledSources = [];
    if (!opts.keepSleepTimer && this.sleepMode === 'chapter') {
      // keep user choice unless triggered at end
    }
    this.emit({
      state: 'idle',
      activeSegment: null,
      segmentIndex: 0,
      totalSegments: 0,
      cacheState: '',
      prefetchedNext: false,
      isPreviewing: false,
      currentTimeSec: 0,
      durationSec: 0,
      canSeek: false,
    });
  }

  async togglePause() {
    if (this.activeHtmlAudio) {
      if (this.activeHtmlAudio.paused) {
        await this.activeHtmlAudio.play();
        this.emit({ state: 'playing' });
      } else {
        this.activeHtmlAudio.pause();
        this.emit({ state: 'paused' });
      }
      return;
    }
    if (this.ctx) {
      if (this.ctx.state === 'running') {
        await this.ctx.suspend();
        this.emit({ state: 'paused' });
      } else if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
        this.emit({ state: 'playing' });
      }
    }
  }

  async playQueue(segments: AudioSegment[], startIndex = 0) {
    this.stop({ keepSleepTimer: true });
    if (!segments.length) return;
    this.queue = segments;
    this.currentIdx = Math.max(0, Math.min(startIndex, segments.length - 1));
    this.isStopped = false;
    this.isPreviewing = false;
    await this.playCurrentSegment();
  }

  /**
   * 1-click voice audition preview via POST /api/tts/preview (writes through to cache).
   */
  async previewVoice(opts: { voice: string; model: string; label?: string }) {
    this.stop({ keepSleepTimer: true });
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
    this.emit({ state: 'loading', cacheState: '', isPreviewing: true });

    try {
      const controller = new AbortController();
      this.abortController = controller;
      const response = await fetch('/api/tts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ voice: opts.voice, model: opts.model }),
      });
      await this.consumeTtsResponse(response, controller);
    } catch (err) {
      if (this.isStopped || (err instanceof DOMException && err.name === 'AbortError')) return;
      this.emit({
        state: 'error',
        errorMessage: err instanceof Error ? err.message : 'Voice preview failed',
        isPreviewing: false,
      });
      return;
    }

    if (!this.isStopped) {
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
    await this.playQueue(this.queue, target);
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
  private prefetchSegmentAt(index: number) {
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
        this.prefetchControllers.delete(seg.id);
      }
    })();

    this.prefetchMap.set(seg.id, promise);
    promise.then(() => {
      if (!this.isStopped) this.emit({});
    });
  }

  private async playCurrentSegment() {
    if (this.isStopped || this.currentIdx >= this.queue.length) {
      this.stop({ keepSleepTimer: true });
      return;
    }

    const segment = this.queue[this.currentIdx];
    this.emit({ state: 'loading', cacheState: '' });

    // Kick off next-segment background prefetch immediately for zero-gap transitions
    if (this.currentIdx + 1 < this.queue.length) {
      this.prefetchSegmentAt(this.currentIdx + 1);
    }

    try {
      if (segment.directUrl) {
        await this.playUrlAudio(
          segment.directUrl,
          segment.cacheLabel || 'DIRECT-BSB',
          segment.verseTimings,
          segment.seekOffsetSec,
        );
      } else {
        const prefetchedPromise = this.prefetchMap.get(segment.id);
        if (prefetchedPromise) {
          this.prefetchMap.delete(segment.id);
          const prefetched = await prefetchedPromise;
          if (!this.isStopped && prefetched) {
            await this.playPrefetchedAudio(prefetched);
          } else if (!this.isStopped) {
            await this.streamOrPlayTtsSegment(segment);
          }
        } else {
          await this.streamOrPlayTtsSegment(segment);
        }
      }

      if (!this.isStopped) {
        this.currentIdx++;
        if (this.currentIdx < this.queue.length) {
          await this.playCurrentSegment();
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
      if (this.isStopped || (err instanceof DOMException && err.name === 'AbortError')) {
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
      const cur = this.queue[this.currentIdx];
      const resolvedVerse =
        verseStart != null
          ? verseStart
          : cur?.verseTimings?.length
            ? findVerseAtTime(cur.verseTimings, clamped) ?? undefined
            : undefined;
      if (cur && resolvedVerse != null) {
        cur.verseStart = resolvedVerse;
        this.emit({
          currentTimeSec: clamped,
          durationSec: Number.isFinite(this.activeHtmlAudio.duration) ? this.activeHtmlAudio.duration : this.durationSec,
          canSeek: true,
          activeSegment: { ...cur },
        });
      } else {
        this.emit({
          currentTimeSec: clamped,
          durationSec: Number.isFinite(this.activeHtmlAudio.duration) ? this.activeHtmlAudio.duration : this.durationSec,
          canSeek: true,
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  private async playPrefetchedAudio(prefetched: PrefetchedAudio) {
    if (prefetched.kind === 'blob' && prefetched.blob) {
      const objUrl = URL.createObjectURL(prefetched.blob);
      try {
        await this.playUrlAudio(objUrl, prefetched.cacheState);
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
      );
    }
  }

  private playUrlAudio(
    url: string,
    cacheState: string,
    verseTimings?: StudioAudioVerseTiming[],
    seekOffsetSec?: number,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audio.preload = 'auto';
      audio.playbackRate = this.playbackRate;
      this.activeHtmlAudio = audio;

      let appliedSeek = false;
      const applySeekIfNeeded = () => {
        if (!appliedSeek && seekOffsetSec && seekOffsetSec > 0) {
          appliedSeek = true;
          try {
            audio.currentTime = seekOffsetSec;
          } catch {
            // ignore seek error before metadata
          }
        }
      };

      const emitDurationMeta = () => {
        if (this.isStopped) return;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        if (dur > 0) {
          this.emit({
            currentTimeSec: audio.currentTime || 0,
            durationSec: dur,
            canSeek: true,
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

      let lastSyncedVerse = this.queue[this.currentIdx]?.verseStart ?? null;
      let lastEmittedSec = -1;
      audio.ontimeupdate = () => {
        if (this.isStopped) return;
        const nowSec = audio.currentTime || 0;
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : this.durationSec;
        let verseChanged = false;
        if (verseTimings && verseTimings.length > 0) {
          const v = findVerseAtTime(verseTimings, nowSec);
          if (v != null && v !== lastSyncedVerse) {
            lastSyncedVerse = v;
            verseChanged = true;
            const cur = this.queue[this.currentIdx];
            if (cur) cur.verseStart = v;
          }
        }
        const wholeSec = Math.floor(nowSec);
        if (verseChanged || wholeSec !== lastEmittedSec) {
          lastEmittedSec = wholeSec;
          const cur = this.queue[this.currentIdx];
          this.emit({
            state: audio.paused ? 'paused' : 'playing',
            cacheState,
            currentTimeSec: nowSec,
            durationSec: dur,
            canSeek: dur > 0,
            ...(verseChanged && cur ? { activeSegment: { ...cur } } : {}),
          });
        }
      };

      audio.onplaying = () => {
        applySeekIfNeeded();
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : this.durationSec;
        if (!this.isStopped) {
          this.emit({
            state: 'playing',
            cacheState,
            currentTimeSec: audio.currentTime || 0,
            durationSec: dur,
            canSeek: dur > 0,
          });
        }
      };
      audio.onended = () => {
        this.activeHtmlAudio = null;
        resolve();
      };
      audio.onerror = () => {
        this.activeHtmlAudio = null;
        reject(new Error('Could not load audio track.'));
      };
      audio.play().catch(reject);
    });
  }

  private async playRawPcmBuffer(
    bytes: Uint8Array,
    sampleRate: number,
    cacheState: string,
    controller: AbortController,
  ) {
    const evenLen = bytes.length - (bytes.length % 2);
    if (evenLen < 2) return;
    const ctx = this.ensureAudioContext();
    const sampleCount = evenLen / 2;
    const view = new DataView(bytes.buffer, bytes.byteOffset, evenLen);
    const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = this.playbackRate;
    src.connect(ctx.destination);
    this.scheduledSources = [src];
    src.start(ctx.currentTime + 0.01);
    this.emit({ state: 'playing', cacheState });

    const durationMs = Math.ceil((buffer.duration / this.playbackRate) * 1000) + 40;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, durationMs);
      controller.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }

  private async streamOrPlayTtsSegment(segment: AudioSegment) {
    const controller = new AbortController();
    this.abortController = controller;

    const response = await fetch('/api/tts/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(this.buildRequestBody(segment)),
    });

    await this.consumeTtsResponse(response, controller);
  }

  private async consumeTtsResponse(response: Response, controller: AbortController) {
    if (!response.ok) {
      let msg = `TTS error (${response.status})`;
      try {
        const j = await response.json();
        if (j.error) msg = j.error;
      } catch {
        // ignore parse error
      }
      throw new Error(msg);
    }

    const contentType = response.headers.get('content-type') || '';
    const cacheState = response.headers.get('x-audio-cache') || '';

    // Cache HIT (MP3 or WAV): play via blob URL with full speed control
    if (contentType.includes('audio/mpeg') || contentType.includes('audio/wav')) {
      const blob = await response.blob();
      const objUrl = URL.createObjectURL(blob);
      try {
        await this.playUrlAudio(objUrl, cacheState || 'HIT');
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
    let startedPlaying = false;
    this.scheduledSources = [];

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
      src.playbackRate.value = this.playbackRate;
      src.connect(ctx.destination);

      const startAt = Math.max(nextStartTime, ctx.currentTime + 0.015);
      src.start(startAt);
      nextStartTime = startAt + buffer.duration / this.playbackRate;
      this.scheduledSources.push(src);

      if (!startedPlaying) {
        startedPlaying = true;
        this.emit({ state: 'playing', cacheState: cacheState || 'LIVE' });
      }
    };

    let pending: Uint8Array[] = [];
    let pendingBytes = 0;
    const FLUSH_THRESHOLD = 9600;

    while (true) {
      const { value, done } = await reader.read();
      if (this.isStopped) {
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

    const remainingSec = Math.max(0, nextStartTime - ctx.currentTime);
    if (remainingSec > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.ceil(remainingSec * 1000) + 60);
        controller.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    }
  }
}
