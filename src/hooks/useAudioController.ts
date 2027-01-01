import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeSpokenWeight,
  computeVerseSeekFraction,
  findStudioSeekSec,
  getPlayableAudioTracks,
  resolveBestAudioTrack,
  ScriptureAudioEngine,
  type AudioSegment,
  type PlayerStatus,
} from '../lib/audioPlayer';
import type {
  ChapterResponse,
  LayoutMode,
  PlayableAudioTrack,
  ReadingMode,
  SleepTimerMode,
  ZhScript,
} from '../lib/types';

const IDLE_STATUS: PlayerStatus = {
  state: 'idle',
  segmentIndex: 0,
  totalSegments: 0,
  activeSegment: null,
  activeVerse: null,
  activeVerseProgress: 0,
  cacheState: '',
  errorMessage: null,
  prefetchedNext: false,
  isPreviewing: false,
  sleepTimerMode: 'off',
  sleepRemainingSec: null,
  currentTimeSec: 0,
  durationSec: 0,
  canSeek: false,
};

interface AudioControllerOptions {
  chapterData: ChapterResponse | null;
  loading: boolean;
  bookId: string;
  chapter: number;
  layout: LayoutMode;
  zhScript: ZhScript;
  readingMode: ReadingMode;
  playbackRate: number;
  preferredZhVoice: string;
  preferredTrackByLang: { zh?: string; en?: string };
  autoAdvance: boolean;
  onPreferredZhVoiceChange: (voiceId: string) => void;
  onPreferredTrackChange: (lang: 'zh' | 'en', trackId: string) => void;
  /** Called whenever playback is (re)started by the user, e.g. to clear a jump highlight. */
  onPlaybackStart?: () => void;
  /** Called on natural queue completion when auto-advance should go to the next chapter. */
  onAdvanceToChapter?: (bookId: string, chapter: number) => void;
  /** Extra gate for auto-advance (e.g. not while in pure-read mode). */
  canAutoAdvance?: () => boolean;
}

/**
 * Owns the ScriptureAudioEngine, its status, the track list / active track and every
 * play / seek / canticle / auto-advance action. App only renders.
 */
export function useAudioController(opts: AudioControllerOptions) {
  const {
    chapterData,
    loading,
    bookId,
    chapter,
    layout,
    zhScript,
    readingMode,
    playbackRate,
    preferredZhVoice,
    preferredTrackByLang,
    autoAdvance,
  } = opts;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>(IDLE_STATUS);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerMode>('off');
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);

  const engineRef = useRef<ScriptureAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new ScriptureAudioEngine((st) => {
      setPlayerStatus(st);
      setSleepTimer(st.sleepTimerMode);
    });
  }

  const chapterDataRef = useRef(chapterData);
  chapterDataRef.current = chapterData;
  const autoAdvanceRef = useRef(autoAdvance);
  autoAdvanceRef.current = autoAdvance;
  const pendingAutoPlayTrackRef = useRef<string | null>(null);

  const playableTracks = useMemo(() => getPlayableAudioTracks(chapterData), [chapterData]);
  const effectivePreferredTrackId = useMemo(() => {
    if (selectedTrackId) return selectedTrackId;
    const wantLang = layout === 'en-only' ? 'en' : 'zh';
    const saved = preferredTrackByLang[wantLang];
    return saved && playableTracks.some((t) => t.id === saved) ? saved : null;
  }, [layout, playableTracks, preferredTrackByLang, selectedTrackId]);

  const activeTrack = useMemo(
    () => resolveBestAudioTrack(playableTracks, layout, effectivePreferredTrackId, preferredZhVoice),
    [playableTracks, layout, effectivePreferredTrackId, preferredZhVoice],
  );
  const activeTrackRef = useRef<PlayableAudioTrack | null>(null);
  activeTrackRef.current = activeTrack;

  const stop = useCallback(() => {
    pendingAutoPlayTrackRef.current = null;
    engineRef.current?.stop({ keepSleepTimer: true });
  }, []);

  // Auto-advance on natural chapter queue completion
  useEffect(() => {
    engineRef.current?.setCallbacks({
      onQueueComplete: () => {
        const next = chapterDataRef.current?.navigation.next;
        const gate = optsRef.current.canAutoAdvance?.() ?? true;
        if (autoAdvanceRef.current && next && gate) {
          pendingAutoPlayTrackRef.current = activeTrackRef.current?.id || null;
          optsRef.current.onAdvanceToChapter?.(next.bookId, next.chapter);
        }
      },
    });
  }, []);

  // Any book/chapter change stops the current chapter's audio (auto-advance re-queues after load).
  useEffect(() => {
    engineRef.current?.stop({ keepSleepTimer: true });
  }, [bookId, chapter]);

  useEffect(() => {
    engineRef.current?.setOptions({
      model: activeTrack?.model || 'gemini-3.8-flash-lite-tts',
      voice: activeTrack?.voiceId || preferredZhVoice,
      voiceLabel: activeTrack?.shortLabel || '温厚男中音',
      playbackRate,
    });
  }, [activeTrack?.model, activeTrack?.shortLabel, activeTrack?.voiceId, playbackRate, preferredZhVoice]);

  useEffect(() => {
    return () => engineRef.current?.stop();
  }, []);

  const buildAudioQueue = useCallback(
    (
      track: PlayableAudioTrack | null,
      fromVerseIndex = 0,
      overrideSeekSec?: number,
    ): { segments: AudioSegment[]; startIndex: number } => {
      if (!chapterData || !track) return { segments: [], startIndex: 0 };
      const bookZh = zhScript === 'cmncbt' ? chapterData.book.name_zh_hant : chapterData.book.name_zh_hans;
      const langZh = zhScript === 'cmncbt' ? 'zh-Hant' : 'zh';
      const allVerses = chapterData.verses;
      const clampedIdx = Math.max(0, Math.min(fromVerseIndex, Math.max(0, allVerses.length - 1)));
      const targetVerse = allVerses[clampedIdx]?.verseStart || 1;

      if (track.mode === 'studio-zh' || track.mode === 'studio-en') {
        const studio = track.mode === 'studio-en' ? chapterData.studioAudio?.en : chapterData.studioAudio?.zh;
        if (!studio) return { segments: [], startIndex: 0 };
        let seekOffsetSec = 0;
        if (overrideSeekSec != null && overrideSeekSec >= 0) {
          seekOffsetSec = overrideSeekSec;
        } else if (fromVerseIndex > 0) {
          seekOffsetSec = findStudioSeekSec(studio, targetVerse) ?? 0;
        }
        return {
          startIndex: 0,
          segments: [
            {
              id: `studio-${studio.lang}-${bookId}-${chapter}`,
              label:
                studio.lang === 'en'
                  ? `${chapterData.book.name_en} ${chapter} · BSB Studio Drama`
                  : `${bookZh} 第${chapter}章 · 中文原声剧`,
              verseStart: targetVerse,
              text: '',
              lang: studio.lang === 'en' ? 'en' : langZh,
              directUrl: studio.url,
              verseTimings: studio.verses,
              seekOffsetSec,
            },
          ],
        };
      }

      if (track.mode === 'bsb-human') {
        const narrator = track.narratorId || 'souer';
        if (!chapterData.bsbAudioLinks?.[narrator]) return { segments: [], startIndex: 0 };
        const directUrl = `/api/bsb-audio/${encodeURIComponent(narrator)}/${encodeURIComponent(bookId)}/${chapter}`;
        const bsbWeights = allVerses
          .filter((v) => Boolean(v.bsb))
          .map((v) => ({ v: v.verseStart, weight: computeSpokenWeight(v.bsb) }));
        const seekFraction =
          overrideSeekSec == null && fromVerseIndex > 0
            ? computeVerseSeekFraction(bsbWeights, targetVerse)
            : undefined;
        return {
          startIndex: 0,
          segments: [
            {
              id: `bsb-human-${narrator}-${bookId}-${chapter}`,
              label: `${chapterData.book.name_en} ${chapter} · Bob Souer`,
              verseStart: fromVerseIndex > 0 ? targetVerse : bsbWeights[0]?.v || 1,
              verseWeights: bsbWeights,
              leadInSec: 2.2,
              seekOffsetSec: overrideSeekSec,
              seekFraction,
              text: '',
              lang: 'en',
              directUrl,
            },
          ],
        };
      }

      // track.mode === 'zh': build full-chapter aligned 2-verse cached Mandarin queue so scrubbing spans v1..end!
      const voiceId = track.voiceId || preferredZhVoice;
      const GROUP_SIZE = 2;
      const startSegIndex = Math.floor(clampedIdx / GROUP_SIZE);
      const segs: AudioSegment[] = [];
      for (let i = 0; i < allVerses.length; i += GROUP_SIZE) {
        const slice = allVerses.slice(i, i + GROUP_SIZE);
        const first = slice[0];
        const last = slice[slice.length - 1];
        // Always key off cmncbs + lang 'zh' so both Simplified and Traditional UI hit the exact pre-warmed MP3s
        const verseTexts = slice
          .map((v) => ({ v: v.verseStart, txt: v.cmncbs }))
          .filter((item) => Boolean(item.txt));
        const text = verseTexts.map((item) => item.txt).join('\n');
        if (!text) continue;
        const verseWeights =
          verseTexts.length > 1
            ? verseTexts.map((item) => ({ v: item.v, weight: computeSpokenWeight(item.txt) }))
            : undefined;
        const segIdx = segs.length;
        const isStartingChunk = segIdx === startSegIndex;
        const isSecondVerseClick = isStartingChunk && clampedIdx % GROUP_SIZE > 0;
        const seekFraction =
          isSecondVerseClick && verseWeights
            ? computeVerseSeekFraction(verseWeights, targetVerse)
            : undefined;
        const rangeLabel = first.verseStart === last.verseEnd ? first.verseLabel : `${first.verseStart}-${last.verseEnd}`;
        segs.push({
          id: `zh-${voiceId}-${first.verseStart}-${last.verseEnd}`,
          label: `${bookZh} ${chapter}:${rangeLabel}`,
          verseStart: isSecondVerseClick ? targetVerse : first.verseStart,
          verseWeights,
          leadInSec: 0.15,
          seekFraction,
          text,
          lang: 'zh',
          voice: voiceId,
        });
      }
      return {
        segments: segs,
        startIndex: Math.max(0, Math.min(startSegIndex, Math.max(0, segs.length - 1))),
      };
    },
    [bookId, chapter, chapterData, preferredZhVoice, zhScript],
  );

  const playChapter = useCallback(
    (overrideTrackId?: string | null, fromVerseIdx = 0, overrideSeekSec?: number) => {
      if (!chapterData) return;
      optsRef.current.onPlaybackStart?.();
      const track = resolveBestAudioTrack(
        playableTracks,
        layout,
        overrideTrackId !== undefined ? overrideTrackId : activeTrack?.id,
        preferredZhVoice,
      );
      if (!track) return;
      if (track.id !== selectedTrackId) setSelectedTrackId(track.id);
      engineRef.current?.setOptions({
        model: track.model || 'gemini-3.8-flash-lite-tts',
        voice: track.voiceId || preferredZhVoice,
        voiceLabel: track.shortLabel,
        playbackRate,
      });

      const { segments, startIndex } = buildAudioQueue(track, fromVerseIdx, overrideSeekSec);
      if (segments.length === 0) return;
      engineRef.current?.playQueue(segments, startIndex);
    },
    [
      activeTrack?.id,
      buildAudioQueue,
      chapterData,
      layout,
      playableTracks,
      playbackRate,
      preferredZhVoice,
      selectedTrackId,
    ],
  );

  const playFromVerse = useCallback(
    (verseIdx: number) => {
      const verse = chapterData?.verses[verseIdx];
      optsRef.current.onPlaybackStart?.();
      if (
        verse &&
        activeTrack &&
        (activeTrack.mode === 'studio-zh' || activeTrack.mode === 'studio-en') &&
        playerStatus.state !== 'idle'
      ) {
        const lang = activeTrack.mode === 'studio-en' ? 'en' : 'zh';
        const studio = lang === 'en' ? chapterData?.studioAudio?.en : chapterData?.studioAudio?.zh;
        const expectedId = `studio-${lang}-${bookId}-${chapter}`;
        if (playerStatus.activeSegment?.id === expectedId) {
          const sec = findStudioSeekSec(studio, verse.verseStart);
          if (sec != null && engineRef.current?.seekActiveTrack(sec, verse.verseStart)) {
            return;
          }
        }
      }
      if (
        verse &&
        activeTrack?.mode === 'bsb-human' &&
        playerStatus.state !== 'idle' &&
        playerStatus.durationSec > 0 &&
        playerStatus.activeSegment?.id.startsWith('bsb-human-')
      ) {
        const weights = playerStatus.activeSegment.verseWeights;
        const frac = computeVerseSeekFraction(weights, verse.verseStart);
        const leadIn = Math.min(playerStatus.activeSegment.leadInSec ?? 2.2, playerStatus.durationSec * 0.15);
        const targetSec = leadIn + frac * Math.max(0.1, playerStatus.durationSec - leadIn);
        if (engineRef.current?.seekActiveTrack(targetSec, verse.verseStart)) {
          return;
        }
      }
      playChapter(activeTrack?.id, verseIdx);
    },
    [
      activeTrack,
      bookId,
      chapter,
      chapterData,
      playChapter,
      playerStatus.activeSegment,
      playerStatus.durationSec,
      playerStatus.state,
    ],
  );

  const jumpToCanticle = useCallback(
    (lang: 'zh' | 'en', startVerse: number) => {
      optsRef.current.onPlaybackStart?.();
      if (readingMode !== 'flip') {
        document.getElementById(`v-${startVerse}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const targetTrackId = lang === 'en' ? 'studio-en' : 'studio-zh';
      const studio = lang === 'en' ? chapterData?.studioAudio?.en : chapterData?.studioAudio?.zh;
      const expectedId = `studio-${lang}-${bookId}-${chapter}`;
      if (studio && playerStatus.state !== 'idle' && playerStatus.activeSegment?.id === expectedId) {
        const sec = findStudioSeekSec(studio, startVerse);
        if (sec != null && engineRef.current?.seekActiveTrack(sec, startVerse)) {
          return;
        }
      }
      const verseIdx = Math.max(
        0,
        (chapterData?.verses || []).findIndex((v) => v.verseEnd >= startVerse),
      );
      playChapter(targetTrackId, verseIdx);
    },
    [bookId, chapter, chapterData, playChapter, playerStatus.activeSegment?.id, playerStatus.state, readingMode],
  );

  const seekTo = useCallback(
    (seconds: number) => {
      if (engineRef.current?.seekActiveTrack(seconds)) {
        return;
      }
      if (activeTrack && activeTrack.mode !== 'zh') {
        playChapter(activeTrack.id, 0, seconds);
      }
    },
    [activeTrack, playChapter],
  );

  const selectTrack = useCallback(
    (trackId: string) => {
      stop();
      optsRef.current.onPlaybackStart?.();
      setSelectedTrackId(trackId);
      const track = playableTracks.find((t) => t.id === trackId);
      if (track) {
        optsRef.current.onPreferredTrackChange(track.lang, trackId);
      }
      if (trackId.startsWith('zh:')) {
        optsRef.current.onPreferredZhVoiceChange(trackId.slice(3));
      }
    },
    [playableTracks, stop],
  );

  const changeSleepTimer = useCallback((mode: SleepTimerMode) => {
    setSleepTimer(mode);
    engineRef.current?.setSleepTimer(mode);
  }, []);

  /** Queue `trackId` to auto-play once the next chapter finishes loading. */
  const queueAutoPlay = useCallback((trackId: string | null) => {
    pendingAutoPlayTrackRef.current = trackId;
  }, []);

  // Trigger seamless Auto-Advance / Plan Auto-Play after target chapter loads
  useEffect(() => {
    if (!loading && chapterData && pendingAutoPlayTrackRef.current) {
      const nextTrackId = pendingAutoPlayTrackRef.current;
      pendingAutoPlayTrackRef.current = null;
      playChapter(nextTrackId, 0);
    }
  }, [loading, chapterData, playChapter]);

  const playChapterRef = useRef(playChapter);
  playChapterRef.current = playChapter;
  const statusStateRef = useRef(playerStatus.state);
  statusStateRef.current = playerStatus.state;

  /** Space-bar semantics: start the chapter when idle, otherwise pause/resume. */
  const togglePlayback = useCallback(() => {
    if (statusStateRef.current === 'idle') {
      playChapterRef.current();
    } else {
      engineRef.current?.togglePause();
    }
  }, []);

  return {
    engineRef,
    playerStatus,
    sleepTimer,
    playableTracks,
    activeTrack,
    selectedTrackId,
    setSelectedTrackId,
    playChapter,
    playFromVerse,
    jumpToCanticle,
    seekTo,
    selectTrack,
    stop,
    changeSleepTimer,
    queueAutoPlay,
    togglePlayback,
  };
}

export type AudioController = ReturnType<typeof useAudioController>;
