/**
 * Real-time streaming + cached audio engine for Modern Bible Studio.
 *
 * Handles:
 *  - Live 24 kHz 16-bit LE PCM streams from Gemini 3.8 TTS via Web Audio API gapless scheduling
 *  - Instant cached MP3/WAV playback (Cache HIT)
 *  - Direct BSB public-domain human narration MP3s (Bob Souer, Barry Hays, David)
 *  - Sequential queues for verse-synced continuous reading, Bilingual Alternating (ZH <-> EN),
 *    and 5-Minute Chapter Audio Briefings (Intro -> Verbatim Scripture -> Takeaway).
 */

export interface AudioSegment {
  id: string;
  label: string;
  verseStart?: number;
  text: string;
  lang: 'zh' | 'zh-Hant' | 'en';
  style?: string;
  directUrl?: string;
}

export interface PlayerStatus {
  state: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  segmentIndex: number;
  totalSegments: number;
  activeSegment: AudioSegment | null;
  cacheState: string;
  errorMessage: string | null;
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
  private voice = 'Sulafat';
  private isStopped = true;
  private onStatus: (status: PlayerStatus) => void;

  constructor(onStatus: (status: PlayerStatus) => void) {
    this.onStatus = onStatus;
  }

  private emit(partial: Partial<PlayerStatus>) {
    this.onStatus({
      state: 'idle',
      segmentIndex: this.currentIdx,
      totalSegments: this.queue.length,
      activeSegment: this.queue[this.currentIdx] || null,
      cacheState: '',
      errorMessage: null,
      ...partial,
    });
  }

  setOptions(opts: { model?: string; voice?: string; playbackRate?: number }) {
    if (opts.model) this.model = opts.model;
    if (opts.voice) this.voice = opts.voice;
    if (opts.playbackRate) {
      this.playbackRate = opts.playbackRate;
      if (this.activeHtmlAudio) {
        this.activeHtmlAudio.playbackRate = opts.playbackRate;
      }
    }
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

  stop() {
    this.isStopped = true;
    this.abortController?.abort();
    this.abortController = null;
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
    this.emit({ state: 'idle', activeSegment: null, segmentIndex: 0, totalSegments: 0, cacheState: '' });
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
    this.stop();
    if (!segments.length) return;
    this.queue = segments;
    this.currentIdx = Math.max(0, Math.min(startIndex, segments.length - 1));
    this.isStopped = false;
    await this.playCurrentSegment();
  }

  async skip(delta: number) {
    if (!this.queue.length) return;
    const target = this.currentIdx + delta;
    if (target < 0 || target >= this.queue.length) {
      this.stop();
      return;
    }
    await this.playQueue(this.queue, target);
  }

  private async playCurrentSegment() {
    if (this.isStopped || this.currentIdx >= this.queue.length) {
      this.stop();
      return;
    }

    const segment = this.queue[this.currentIdx];
    this.emit({ state: 'loading', cacheState: '' });

    try {
      if (segment.directUrl) {
        await this.playUrlAudio(segment.directUrl, 'DIRECT-BSB');
      } else {
        await this.streamOrPlayTtsSegment(segment);
      }

      if (!this.isStopped) {
        this.currentIdx++;
        if (this.currentIdx < this.queue.length) {
          await this.playCurrentSegment();
        } else {
          this.stop();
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

  private playUrlAudio(url: string, cacheState: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audio.playbackRate = this.playbackRate;
      this.activeHtmlAudio = audio;

      audio.onplaying = () => {
        if (!this.isStopped) this.emit({ state: 'playing', cacheState });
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

  private async streamOrPlayTtsSegment(segment: AudioSegment) {
    const controller = new AbortController();
    this.abortController = controller;

    const response = await fetch('/api/tts/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text: segment.text,
        lang: segment.lang,
        model: this.model,
        voice: this.voice,
        style: segment.style,
      }),
    });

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

    // Buffer small packets (~6 KB = ~125ms) to avoid micro-seams while keeping start instant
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

    // Wait for the last scheduled Web Audio buffer to finish playing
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
