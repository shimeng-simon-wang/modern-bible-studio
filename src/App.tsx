import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchBooks,
  fetchChapter,
  fetchInterlinear,
} from './lib/api';
import {
  computeSpokenWeight,
  computeVerseSeekFraction,
  getPlayableAudioTracks,
  resolveBestAudioTrack,
  ScriptureAudioEngine,
  type AudioSegment,
  type PlayerStatus,
} from './lib/audioPlayer';
import {
  getPwaState,
  subscribePwaState,
  triggerInstallPrompt,
  type PwaState,
} from './lib/pwa';
import {
  findMatchingPlanDay,
  loadPlanProgress,
  togglePlanDay,
  type PlanProgressMap,
} from './lib/readingPlans';
import {
  deleteStudyEntry,
  loadLastPosition,
  loadStudyEntries,
  makeVerseKey,
  saveLastPosition,
  upsertStudyEntry,
  type HighlightColor,
  type VerseStudyEntry,
} from './lib/studyStorage';
import {
  loadReaderPrefs,
  saveReaderPrefs,
} from './lib/readerPrefs';
import { groupVersesIntoBlocks } from './lib/paragraphBlocks';
import type {
  AlignedVerse,
  AppMode,
  BookListItem,
  ChapterResponse,
  InterlinearResponse,
  LayoutMode,
  PlayableAudioTrack,
  ReadingMode,
  SleepTimerMode,
  TextFlowMode,
  ZhScript,
} from './lib/types';
import { HeaderBar, type ColorSchemePref } from './components/HeaderBar';
import { BookDrawer } from './components/BookDrawer';
import { BookFlipStage } from './components/BookFlipStage';
import { SearchModal } from './components/SearchModal';
import { InsightPanel } from './components/InsightPanel';
import { ParagraphBlockView } from './components/ParagraphBlockView';
import { VerseRow } from './components/VerseRow';
import { AudioStudioBar } from './components/AudioStudioBar';
import { PronunciationModal } from './components/PronunciationModal';
import { ShareCardModal } from './components/ShareCardModal';
import { ReadingPlansModal } from './components/ReadingPlansModal';
import { StudyNotebookModal } from './components/StudyNotebookModal';

function readInitialRoute(): { bookId: string; chapter: number; verse: number | null } {
  const params = new URLSearchParams(window.location.search);
  const urlBook = params.get('book');
  if (urlBook) {
    const bookId = urlBook.trim().toUpperCase();
    const rawCh = Math.floor(Number(params.get('ch') || 1));
    const chapter = Number.isFinite(rawCh) && rawCh >= 1 ? rawCh : 1;
    const rawV = Math.floor(Number(params.get('v') || 0));
    const verse = Number.isFinite(rawV) && rawV >= 1 ? rawV : null;
    return { bookId, chapter, verse };
  }
  const saved = loadLastPosition();
  if (saved) {
    return { bookId: saved.bookId, chapter: saved.chapter, verse: null };
  }
  return { bookId: 'RUT', chapter: 1, verse: null };
}

function readStoredScheme(): ColorSchemePref {
  try {
    const val = localStorage.getItem('color-scheme');
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // ignore
  }
  return 'light dark';
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
  } catch {
    // ignore
  }
  return fallback;
}

export function App() {
  const initial = useMemo(() => readInitialRoute(), []);
  const [books, setBooks] = useState<BookListItem[]>([]);
  const [bookId, setBookId] = useState(initial.bookId);
  const [chapter, setChapter] = useState(initial.chapter);
  const [highlightVerse, setHighlightVerse] = useState<number | null>(initial.verse);
  const [selectedVerse, setSelectedVerse] = useState<number | null>(null);
  const [chapterData, setChapterData] = useState<ChapterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const initialPrefs = useMemo(() => loadReaderPrefs(), []);
  const [appMode, setAppMode] = useState<AppMode>(initialPrefs.appMode);
  const [zhScript, setZhScript] = useState<ZhScript>(initialPrefs.zhScript);
  const [layout, setLayout] = useState<LayoutMode>(initialPrefs.layout);
  const [fontScale, setFontScale] = useState(initialPrefs.fontScale);
  const [readingMode, setReadingMode] = useState<ReadingMode>(initialPrefs.readingMode);
  const [textFlow, setTextFlow] = useState<TextFlowMode>(initialPrefs.textFlow);
  const [flipInitialEdge, setFlipInitialEdge] = useState<'start' | 'end'>('start');
  const [colorScheme, setColorScheme] = useState<ColorSchemePref>(readStoredScheme);
  const [readProgress, setReadProgress] = useState(0);
  const [pwaState, setPwaState] = useState<PwaState>(() => getPwaState());

  const [booksOpen, setBooksOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [lexiconOpen, setLexiconOpen] = useState(false);
  const [shareVerse, setShareVerse] = useState<AlignedVerse | null>(null);

  const [planProgress, setPlanProgress] = useState<PlanProgressMap>(() => loadPlanProgress());
  const [studyEntries, setStudyEntries] = useState<Record<string, VerseStudyEntry>>(() => loadStudyEntries());

  const [interlinear, setInterlinear] = useState<InterlinearResponse | null>(null);
  const [interlinearLoading, setInterlinearLoading] = useState(false);

  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [preferredZhVoice, setPreferredZhVoice] = useState(() => {
    try {
      const stored = localStorage.getItem('mbs-voice-id');
      if (stored === 'voice_a9q5t4vjrjca' || stored === 'voice_lce9ffuevaxv') {
        return stored;
      }
    } catch {
      // ignore
    }
    return 'voice_a9q5t4vjrjca';
  });
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [autoAdvance, setAutoAdvance] = useState(() => readStoredBool('mbs-auto-advance', false));
  const [sleepTimer, setSleepTimer] = useState<SleepTimerMode>('off');
  const [playerStatus, setPlayerStatus] = useState<PlayerStatus>({
    state: 'idle',
    segmentIndex: 0,
    totalSegments: 0,
    activeSegment: null,
    activeVerse: null,
    cacheState: '',
    errorMessage: null,
    prefetchedNext: false,
    isPreviewing: false,
    sleepTimerMode: 'off',
    sleepRemainingSec: null,
    currentTimeSec: 0,
    durationSec: 0,
    canSeek: false,
  });

  const engineRef = useRef<ScriptureAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new ScriptureAudioEngine((st) => {
      setPlayerStatus(st);
      setSleepTimer(st.sleepTimerMode);
    });
  }

  const autoAdvanceRef = useRef(autoAdvance);
  autoAdvanceRef.current = autoAdvance;

  const chapterDataRef = useRef<ChapterResponse | null>(null);
  chapterDataRef.current = chapterData;

  const pendingAutoPlayTrackRef = useRef<string | null>(null);

  const playerStateRef = useRef(playerStatus.state);
  playerStateRef.current = playerStatus.state;

  const appModeRef = useRef(appMode);
  appModeRef.current = appMode;

  const readingModeRef = useRef(readingMode);
  readingModeRef.current = readingMode;

  const selectedVerseRef = useRef(selectedVerse);
  selectedVerseRef.current = selectedVerse;

  useEffect(() => {
    saveReaderPrefs({ layout, zhScript, fontScale, readingMode, appMode, textFlow });
  }, [layout, zhScript, fontScale, readingMode, appMode, textFlow]);

  useEffect(() => {
    if (appMode === 'read') {
      document.documentElement.style.setProperty('--audio-bar-height', '0px');
    }
  }, [appMode]);

  const resetAudioPlayback = useCallback(() => {
    pendingAutoPlayTrackRef.current = null;
    engineRef.current?.stop({ keepSleepTimer: true });
  }, []);

  const handleChangeAppMode = useCallback(
    (nextMode: AppMode) => {
      setAppMode(nextMode);
      setSelectedVerse(null);
      if (nextMode === 'read') {
        resetAudioPlayback();
        setHighlightVerse(null);
      }
    },
    [resetAudioPlayback],
  );

  // Reset current reading (stop audio, clear status/error/verse focus, return to top / Page 1, align cached audio track)
  // whenever switching between Chinese & English Bibles or Simplified/Traditional script
  const resetReadingForBibleSwitch = useCallback(() => {
    resetAudioPlayback();
    setHighlightVerse(null);
    setSelectedVerse(null);
    setFlipInitialEdge('start');
    setReadProgress(0);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('v')) {
        url.searchParams.delete('v');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history errors
    }
    if (readingModeRef.current !== 'flip') {
      window.scrollTo({ top: 0 });
    }
    // Clear any manual track override so activeTrack auto-resolves cleanly for the new language/chapter
    setSelectedTrackId(null);
  }, [resetAudioPlayback]);

  const handleChangeLayout = useCallback(
    (nextLayout: LayoutMode) => {
      if (nextLayout === layout) return;
      resetReadingForBibleSwitch();
      setLayout(nextLayout);
    },
    [layout, resetReadingForBibleSwitch],
  );

  const handleChangeScript = useCallback(
    (nextScript: ZhScript) => {
      if (nextScript === zhScript) return;
      resetReadingForBibleSwitch();
      setZhScript(nextScript);
    },
    [resetReadingForBibleSwitch, zhScript],
  );

  const handleSelectAudioTrack = useCallback(
    (trackId: string) => {
      resetAudioPlayback();
      setHighlightVerse(null);
      setSelectedTrackId(trackId);
      if (trackId.startsWith('zh:')) {
        setPreferredZhVoice(trackId.slice(3));
      }
    },
    [resetAudioPlayback],
  );

  useEffect(() => {
    try {
      localStorage.setItem('mbs-voice-id', preferredZhVoice);
    } catch {
      // ignore
    }
  }, [preferredZhVoice]);

  const handleToggleAutoAdvance = useCallback((enabled: boolean) => {
    setAutoAdvance(enabled);
    try {
      localStorage.setItem('mbs-auto-advance', String(enabled));
    } catch {
      // ignore
    }
  }, []);

  const handleChangeSleepTimer = useCallback((mode: SleepTimerMode) => {
    setSleepTimer(mode);
    engineRef.current?.setSleepTimer(mode);
  }, []);

  // Subscribe to PWA installability & online/offline status
  useEffect(() => subscribePwaState(setPwaState), []);

  // Track chapter reading scroll progress for subtle top hairline meter (scroll mode only)
  useEffect(() => {
    if (readingMode === 'flip') return;
    const updateProgress = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollable <= 20) {
        setReadProgress(0);
        return;
      }
      setReadProgress(Math.round((window.scrollY / scrollable) * 100));
    };
    updateProgress();
    window.addEventListener('scroll', updateProgress, { passive: true });
    window.addEventListener('resize', updateProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateProgress);
      window.removeEventListener('resize', updateProgress);
    };
  }, [chapterData, readingMode, appMode]);

  // Sync color-scheme meta & cross-tab storage per Modern Web Guidance
  const applyColorScheme = useCallback((scheme: ColorSchemePref) => {
    setColorScheme(scheme);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', scheme);
    try {
      if (scheme === 'light dark') {
        localStorage.removeItem('color-scheme');
      } else {
        localStorage.setItem('color-scheme', scheme);
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const next: ColorSchemePref = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
        setColorScheme(next);
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) meta.setAttribute('content', next);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--reader-scale', String(fontScale));
  }, [fontScale]);

  // Load books catalog on mount
  useEffect(() => {
    fetchBooks().then(setBooks).catch(() => {});
  }, []);

  const playableTracks = useMemo(() => getPlayableAudioTracks(chapterData), [chapterData]);
  const activeTrack = useMemo(
    () => resolveBestAudioTrack(playableTracks, layout, selectedTrackId, preferredZhVoice),
    [playableTracks, layout, selectedTrackId, preferredZhVoice],
  );
  const activeTrackRef = useRef<PlayableAudioTrack | null>(null);
  activeTrackRef.current = activeTrack;

  // Wire Auto-Advance on natural chapter queue completion
  useEffect(() => {
    engineRef.current?.setCallbacks({
      onQueueComplete: () => {
        const next = chapterDataRef.current?.navigation.next;
        if (autoAdvanceRef.current && next && appModeRef.current !== 'read') {
          pendingAutoPlayTrackRef.current = activeTrackRef.current?.id || null;
          setBookId(next.bookId);
          setChapter(next.chapter);
          setHighlightVerse(null);
          setSelectedVerse(null);
        }
      },
    });
  }, []);

  // Load chapter data on book/chapter navigation
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setInterlinear(null);
    setSelectedVerse(null);
    engineRef.current?.stop({ keepSleepTimer: true });

    fetchChapter(bookId, chapter)
      .then((data) => {
        if (cancelled) return;
        setChapterData(data);
        setLoading(false);
        if (readingModeRef.current !== 'flip') {
          window.scrollTo({ top: 0 });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setChapterData(null);
        setError(err instanceof Error ? err.message : 'Failed to load chapter');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookId, chapter, reloadNonce]);

  // Keep URL query params and jump-to-verse scroll synced without refetching the chapter
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('book', bookId);
    url.searchParams.set('ch', String(chapter));
    if (highlightVerse) {
      url.searchParams.set('v', String(highlightVerse));
    } else {
      url.searchParams.delete('v');
    }
    window.history.replaceState({}, '', url.toString());

    if (!loading && chapterData && highlightVerse && readingMode !== 'flip') {
      const timer = setTimeout(() => {
        document.getElementById(`v-${highlightVerse}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [bookId, chapter, chapterData, highlightVerse, loading, readingMode]);

  // Sync document title, reading history, and Media Session chapter metadata
  useEffect(() => {
    if (!chapterData) return;
    const zhName = zhScript === 'cmncbt' ? chapterData.book.name_zh_hant : chapterData.book.name_zh_hans;
    saveLastPosition({
      bookId: chapterData.book.id,
      chapter: chapterData.chapter,
      bookNameZh: zhName,
      bookNameEn: chapterData.book.name_en,
    });
    document.title = `${zhName} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter} | 现代读经室`;
    engineRef.current?.setChapterInfo({
      title: `${zhName} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter}`,
      album: `${zhName} (${chapterData.book.name_en}) · Modern Bible Studio`,
    });
  }, [chapterData, zhScript]);

  const activeAudioVerse = playerStatus.state !== 'idle' ? playerStatus.activeVerse : null;

  // Auto-scroll active audio verse smoothly into view in Scroll mode ONLY (BookFlipStage handles Flip turning!)
  useEffect(() => {
    if (readingMode === 'flip') return;
    if ((playerStatus.state === 'playing' || playerStatus.state === 'loading') && activeAudioVerse) {
      const el = document.getElementById(`v-${activeAudioVerse}`);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const topSafe = 78;
      const bottomSafe = window.innerHeight - 120;
      if (rect.top < topSafe || rect.bottom > bottomSafe) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [activeAudioVerse, playerStatus.state, readingMode]);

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

  const navigate = useCallback((nextBookId: string, nextChapter: number, nextVerse?: number) => {
    pendingAutoPlayTrackRef.current = null;
    setBookId(nextBookId);
    setChapter(nextChapter);
    setHighlightVerse(nextVerse ?? null);
  }, []);

  const handleRequestInterlinear = useCallback(() => {
    if (interlinear || interlinearLoading) return;
    setInterlinearLoading(true);
    fetchInterlinear(bookId, chapter)
      .then((res) => setInterlinear(res))
      .catch(() => {})
      .finally(() => setInterlinearLoading(false));
  }, [bookId, chapter, interlinear, interlinearLoading]);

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
        } else if (fromVerseIndex > 0 && studio.verses.length > 0) {
          const match =
            studio.verses.find((vt) => vt.v >= targetVerse) ||
            studio.verses[studio.verses.length - 1];
          if (match) seekOffsetSec = Math.max(0, match.t - 0.15);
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
              label: `${chapterData.book.name_en} ${chapter} · BSB (Bob Souer)`,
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
      if (appModeRef.current === 'read') {
        setAppMode('listen');
      }
      setHighlightVerse(null);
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

  const playChapterRef = useRef(playChapter);
  playChapterRef.current = playChapter;

  // Global keyboard shortcuts (respecting text inputs, IME composition, and open modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      try {
        if (document.querySelector('[popover]:popover-open')) return;
      } catch {
        // :popover-open unsupported
      }

      if (e.key === 'Escape') {
        if (selectedVerseRef.current != null) {
          setSelectedVerse(null);
        }
        return;
      }

      if (e.key === '1') {
        handleChangeAppMode('read');
      } else if (e.key === '2') {
        handleChangeAppMode('listen');
      } else if (e.key === '3') {
        handleChangeAppMode('study');
      } else if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '[') {
        const prev = chapterDataRef.current?.navigation.prev;
        if (prev) navigate(prev.bookId, prev.chapter);
      } else if (e.key === ']') {
        const next = chapterDataRef.current?.navigation.next;
        if (next) navigate(next.bookId, next.chapter);
      } else if (e.key.toLowerCase() === 'b') {
        setBooksOpen(true);
      } else if (e.key.toLowerCase() === 'p') {
        setPlansOpen(true);
      } else if (e.key.toLowerCase() === 'n') {
        setNotebookOpen(true);
      } else if (e.key.toLowerCase() === 'f') {
        setReadingMode((prev) => (prev === 'flip' ? 'scroll' : 'flip'));
      } else if (e.key === ' ' && appModeRef.current !== 'read' && target?.tagName !== 'BUTTON' && target?.tagName !== 'A') {
        e.preventDefault();
        if (playerStateRef.current === 'idle') {
          playChapterRef.current();
        } else {
          engineRef.current?.togglePause();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleChangeAppMode, navigate]);

  const handlePlayFromVerse = useCallback(
    (verseIdx: number) => {
      const verse = chapterData?.verses[verseIdx];
      setHighlightVerse(null);
      if (
        verse &&
        activeTrack &&
        (activeTrack.mode === 'studio-zh' || activeTrack.mode === 'studio-en') &&
        playerStatus.state !== 'idle'
      ) {
        const lang = activeTrack.mode === 'studio-en' ? 'en' : 'zh';
        const studio = lang === 'en' ? chapterData?.studioAudio?.en : chapterData?.studioAudio?.zh;
        const expectedId = `studio-${lang}-${bookId}-${chapter}`;
        if (studio && playerStatus.activeSegment?.id === expectedId && studio.verses.length > 0) {
          const match =
            studio.verses.find((vt) => vt.v >= verse.verseStart) ||
            studio.verses[studio.verses.length - 1];
          if (match && engineRef.current?.seekActiveTrack(Math.max(0, match.t - 0.15), verse.verseStart)) {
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

  const handleJumpToCanticle = useCallback(
    (lang: 'zh' | 'en', startVerse: number) => {
      setHighlightVerse(null);
      if (readingMode !== 'flip') {
        document.getElementById(`v-${startVerse}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const targetTrackId = lang === 'en' ? 'studio-en' : 'studio-zh';
      const studio = lang === 'en' ? chapterData?.studioAudio?.en : chapterData?.studioAudio?.zh;
      const expectedId = `studio-${lang}-${bookId}-${chapter}`;
      if (studio && playerStatus.state !== 'idle' && playerStatus.activeSegment?.id === expectedId) {
        const match =
          studio.verses.find((vt) => vt.v >= startVerse) ||
          studio.verses[studio.verses.length - 1];
        if (match && engineRef.current?.seekActiveTrack(Math.max(0, match.t - 0.15), startVerse)) {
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

  const handleSeekAudio = useCallback(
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

  // Trigger seamless Auto-Advance / Plan Auto-Play after target chapter loads
  useEffect(() => {
    if (!loading && chapterData && pendingAutoPlayTrackRef.current) {
      const nextTrackId = pendingAutoPlayTrackRef.current;
      pendingAutoPlayTrackRef.current = null;
      playChapter(nextTrackId, 0);
    }
  }, [loading, chapterData, playChapter]);

  const handleTogglePlanDay = useCallback((planId: string, dayId: string) => {
    setPlanProgress((prev) => togglePlanDay(planId, dayId, prev));
  }, []);

  const handleOpenPlanChapter = useCallback(
    (targetBook: string, targetChapter: number, autoPlayStudio = false) => {
      if (autoPlayStudio && appModeRef.current === 'read') {
        setAppMode('listen');
      }
      if (targetBook === bookId && targetChapter === chapter) {
        if (autoPlayStudio) playChapter('studio-zh', 0);
        return;
      }
      pendingAutoPlayTrackRef.current = autoPlayStudio ? 'studio-zh' : null;
      setBookId(targetBook);
      setChapter(targetChapter);
      setHighlightVerse(null);
    },
    [bookId, chapter, playChapter],
  );

  const catalogBook = books.find((b) => b.id === bookId) || null;
  const bookTitleZh = chapterData
    ? zhScript === 'cmncbt'
      ? chapterData.book.name_zh_hant
      : chapterData.book.name_zh_hans
    : catalogBook
      ? zhScript === 'cmncbt'
        ? catalogBook.name_zh_hant
        : catalogBook.name_zh_hans
      : error
        ? '选择经卷'
        : '路得记';
  const bookTitleEn = chapterData?.book.name_en || catalogBook?.name_en || (error ? 'Choose a book' : 'Ruth');

  const handleUpdateStudyEntry = useCallback(
    (
      verse: AlignedVerse,
      patch: { highlight?: HighlightColor; bookmarked?: boolean; note?: string },
    ) => {
      if (!chapterData) return;
      const zhText = zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs;
      setStudyEntries((prev) =>
        upsertStudyEntry(prev, {
          bookId: chapterData.book.id,
          bookNameZh: bookTitleZh,
          bookNameEn: bookTitleEn,
          chapter: chapterData.chapter,
          verseStart: verse.verseStart,
          verseLabel: verse.verseLabel,
          zhText,
          bsbText: verse.bsb,
          highlight: patch.highlight,
          bookmarked: patch.bookmarked,
          note: patch.note,
        }),
      );
    },
    [bookTitleEn, bookTitleZh, chapterData, zhScript],
  );

  const handleDeleteStudyEntry = useCallback((key: string) => {
    setStudyEntries((prev) => deleteStudyEntry(prev, key));
  }, []);

  const handleInstallApp = useCallback(() => {
    triggerInstallPrompt().catch(() => {});
  }, []);

  const clarityByVerse = useMemo(() => {
    const map = new Map<number, ChapterResponse['clarityNotes'][number]>();
    for (const note of chapterData?.clarityNotes || []) {
      map.set(note.verse_start, note);
    }
    return map;
  }, [chapterData]);

  const matchingPlan = useMemo(
    () => (chapterData ? findMatchingPlanDay(chapterData.book.id, chapterData.chapter, planProgress) : null),
    [chapterData, planProgress],
  );

  const savedCount = Object.keys(studyEntries).length;
  const hasCurated = Boolean(chapterData?.curatedSummary || chapterData?.book.has_curated_intro || chapterData?.book.is_pilot);

  // Active audio verse ALWAYS takes priority over a stale jump highlight so Book-Flip turns pages cleanly!
  // Flip mode follows the live audio verse, then the open study verse (its panel can push it
  // onto the next page), then a search/jump highlight.
  const activeFlipVerse = activeAudioVerse ?? (appMode === 'study' ? selectedVerse : null) ?? highlightVerse;
  const isSingleLang = layout === 'zh-only' || layout === 'en-only';
  const useParagraphFlow = isSingleLang && textFlow === 'paragraph';
  const scriptureBlocks = useMemo(() => {
    if (!chapterData || !useParagraphFlow) return [];
    return groupVersesIntoBlocks(
      chapterData.verses,
      layout === 'en-only' ? 'en-only' : 'zh-only',
      zhScript,
    );
  }, [chapterData, layout, useParagraphFlow, zhScript]);

  const chapterHeaderBlock = chapterData ? (
    <>
      <header className={`chapter-hero chapter-hero-${appMode}`}>
        <div className="chapter-hero-top">
          <div className="chapter-title-wrap">
            <h1 className="chapter-title-zh" data-testid="chapter-heading">
              {bookTitleZh} 第 {chapterData.chapter} 章
            </h1>
            <span className="chapter-title-en">
              {chapterData.book.name_en} {chapterData.chapter}
            </span>
            {appMode === 'study' && hasCurated && (
              <span className="pilot-badge" data-testid="pilot-badge">
                ✦ 双语精读
              </span>
            )}
          </div>

          {readingMode !== 'flip' && (
            <div className="chapter-quick-bar">
              {chapterData.navigation.prev && (
                <button
                  type="button"
                  className="nav-pill"
                  onClick={() => {
                    setFlipInitialEdge('start');
                    navigate(chapterData.navigation.prev!.bookId, chapterData.navigation.prev!.chapter);
                  }}
                  data-testid="prev-chapter-btn"
                  title="Previous chapter ([)"
                >
                  ← 上一章
                </button>
              )}
              {chapterData.navigation.next && (
                <button
                  type="button"
                  className="nav-pill"
                  onClick={() => {
                    setFlipInitialEdge('start');
                    navigate(chapterData.navigation.next!.bookId, chapterData.navigation.next!.chapter);
                  }}
                  data-testid="next-chapter-btn"
                  title="Next chapter (])"
                >
                  下一章 →
                </button>
              )}
            </div>
          )}
        </div>

        {appMode !== 'read' && (
          <p className="chapter-subtitle">
            {chapterData.book.genre_zh} · {chapterData.book.genre_en} ·{' '}
            {layout === 'zh-only'
              ? zhScript === 'cmncbt'
                ? '當代譯本 (cmncbt)'
                : '当代译本 (cmncbs)'
              : layout === 'en-only'
                ? 'Berean Standard Bible (BSB)'
                : `${zhScript === 'cmncbt' ? '當代譯本 (cmncbt)' : '当代译本 (cmncbs)'} + Berean Standard Bible (BSB)`}
          </p>
        )}
      </header>

      <InsightPanel
        appMode={appMode}
        layout={layout}
        data={chapterData}
        matchingPlan={matchingPlan}
        onTogglePlanDay={handleTogglePlanDay}
        onJumpToVerse={(v) => {
          setHighlightVerse(v);
          if (appMode === 'study') setSelectedVerse(v);
          if (readingMode !== 'flip') {
            document.getElementById(`v-${v}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }}
        onJumpToCanticle={handleJumpToCanticle}
      />

      {(chapterData.superscriptions.cmncbs || chapterData.superscriptions.bsb) && (
        <div className="superscription-banner">
          {layout !== 'en-only' && (
            <div style={{ fontFamily: 'var(--font-serif-zh)' }}>
              {zhScript === 'cmncbt'
                ? chapterData.superscriptions.cmncbt
                : chapterData.superscriptions.cmncbs}
            </div>
          )}
          {layout !== 'zh-only' && chapterData.superscriptions.bsb && (
            <div style={{ fontFamily: 'var(--font-serif-en)', color: 'var(--ink-secondary)', marginTop: '0.2rem' }}>
              {chapterData.superscriptions.bsb}
            </div>
          )}
        </div>
      )}

      {appMode === 'study' && !isSingleLang && (
        <div className={`columns-legend layout-${layout}`} aria-hidden="true">
          <span>{zhScript === 'cmncbt' ? '當代譯本開放資源 · cmncbt (2023)' : '当代译本开放资源 · cmncbs (2022)'}</span>
          <span>Berean Standard Bible · BSB (2023)</span>
          {layout === 'three-col' && <span>新标点和合本 · CUV (1919 交叉参考)</span>}
        </div>
      )}

      <section
        className={useParagraphFlow ? 'verses-flow-list' : 'verses-list'}
        aria-label="Scripture text"
        data-text-flow={useParagraphFlow ? 'paragraph' : 'verse'}
      >
        {useParagraphFlow
          ? scriptureBlocks.map((block) => (
              <ParagraphBlockView
                key={`${chapterData.book.id}-${chapterData.chapter}-${block.id}`}
                block={block}
                bookId={chapterData.book.id}
                chapter={chapterData.chapter}
                appMode={appMode}
                lang={layout === 'en-only' ? 'en-only' : 'zh-only'}
                zhScript={zhScript}
                activeAudioVerse={activeAudioVerse}
                highlightVerse={highlightVerse}
                selectedVerse={selectedVerse}
                onSelectVerse={setSelectedVerse}
                studyEntries={studyEntries}
                clarityByVerse={clarityByVerse}
                tyndaleNotes={chapterData.studyNotes.tyndale}
                tskNotes={chapterData.studyNotes.tsk}
                interlinearByVerse={interlinear?.verses}
                interlinearLoading={interlinearLoading}
                onRequestInterlinear={handleRequestInterlinear}
                onPlayFromIndex={handlePlayFromVerse}
                onShareVerse={setShareVerse}
                onUpdateStudy={handleUpdateStudyEntry}
                onJumpToRef={(b, c, vs) => {
                  setFlipInitialEdge('start');
                  navigate(b, c, vs);
                }}
              />
            ))
          : chapterData.verses.map((v, idx) => (
              <VerseRow
                key={`${chapterData.book.id}-${chapterData.chapter}-${v.verseStart}-${v.verseLabel}`}
                verse={v}
                appMode={appMode}
                zhScript={zhScript}
                layout={layout}
                isActiveAudio={activeAudioVerse === v.verseStart}
                isHighlighted={highlightVerse === v.verseStart}
                isSelected={selectedVerse === v.verseStart}
                onSelectVerse={setSelectedVerse}
                studyEntry={studyEntries[makeVerseKey(chapterData.book.id, chapterData.chapter, v.verseStart)]}
                clarityNote={clarityByVerse.get(v.verseStart)}
                tyndaleNote={chapterData.studyNotes.tyndale[String(v.verseStart)]}
                tskNote={chapterData.studyNotes.tsk[String(v.verseStart)]}
                interlinearWords={interlinear?.verses[String(v.verseStart)]}
                interlinearLoading={interlinearLoading}
                onRequestInterlinear={handleRequestInterlinear}
                onPlayFromHere={() => handlePlayFromVerse(idx)}
                onShareVerse={setShareVerse}
                onUpdateStudy={handleUpdateStudyEntry}
                onJumpToRef={(b, c, vs) => {
                  setFlipInitialEdge('start');
                  navigate(b, c, vs);
                }}
              />
            ))}
      </section>
    </>
  ) : null;

  return (
    <div
      id="top"
      className={`${zhScript === 'cmncbt' ? 'script-hant' : 'script-hans'} app-mode-${appMode} ${readingMode === 'flip' ? 'is-book-flip-mode' : ''}`}
      data-app-mode={appMode}
    >
      <HeaderBar
        bookTitleZh={bookTitleZh}
        bookTitleEn={bookTitleEn}
        chapter={chapter}
        appMode={appMode}
        zhScript={zhScript}
        layout={layout}
        readingMode={readingMode}
        textFlow={textFlow}
        fontScale={fontScale}
        colorScheme={colorScheme}
        savedCount={savedCount}
        readProgress={readProgress}
        pwaState={pwaState}
        onOpenBooks={() => setBooksOpen(true)}
        onOpenPlans={() => setPlansOpen(true)}
        onOpenNotebook={() => setNotebookOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        onChangeAppMode={handleChangeAppMode}
        onChangeScript={handleChangeScript}
        onChangeLayout={handleChangeLayout}
        onChangeReadingMode={setReadingMode}
        onChangeTextFlow={setTextFlow}
        onChangeFontScale={setFontScale}
        onChangeColorScheme={applyColorScheme}
        onOpenLexicon={() => setLexiconOpen(true)}
        onInstallApp={handleInstallApp}
      />

      <main className={`reader-stage layout-${layout} ${readingMode === 'flip' ? 'reader-stage-flip' : ''}`}>
        {loading && (
          <div role="status" aria-live="polite" style={{ padding: '3rem 0', textAlign: 'center', color: 'var(--ink-muted)' }}>
            正在加载双语经文…
          </div>
        )}

        {error && (
          <div role="alert" className="chapter-error-card" data-testid="chapter-error">
            <strong>
              {/not found/i.test(error) ? '找不到该章节 · Chapter not found' : '经文加载失败 · Could not load this chapter'}
            </strong>
            <p>
              {/not found/i.test(error)
                ? catalogBook
                  ? `${bookTitleZh}共 ${catalogBook.chapter_count} 章，请选择有效的章节。`
                  : '链接中的经卷或章节无效，请从经卷目录重新选择。'
                : error}
            </p>
            <div className="chapter-error-actions">
              {catalogBook && chapter > catalogBook.chapter_count && (
                <button
                  type="button"
                  className="nav-pill primary-pill"
                  onClick={() => navigate(catalogBook.id, catalogBook.chapter_count)}
                >
                  前往第 {catalogBook.chapter_count} 章
                </button>
              )}
              {!/not found/i.test(error) && (
                <button
                  type="button"
                  className="nav-pill primary-pill"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  重试 · Retry
                </button>
              )}
              <button type="button" className="nav-pill" onClick={() => setBooksOpen(true)}>
                经卷目录 · Browse books
              </button>
              <button type="button" className="nav-pill" onClick={() => navigate('RUT', 1)}>
                路得记 1 · Ruth 1
              </button>
            </div>
          </div>
        )}

        {!loading && chapterData && readingMode === 'flip' && (
          <BookFlipStage
            chapterKey={`${chapterData.book.id}:${chapterData.chapter}`}
            resetKey={`${chapterData.book.id}:${chapterData.chapter}:${layout}:${zhScript}`}
            layoutKey={`${appMode}:${layout}:${zhScript}:${textFlow}:${fontScale}`}
            chapterTitleLabel={`${bookTitleZh} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter}`}
            layout={layout}
            fontScale={fontScale}
            initialEdge={flipInitialEdge}
            targetVerse={activeFlipVerse}
            followTargetOnReflow={activeAudioVerse == null && appMode === 'study' && selectedVerse != null}
            hasPrevChapter={Boolean(chapterData.navigation.prev)}
            hasNextChapter={Boolean(chapterData.navigation.next)}
            onPrevChapter={() => {
              if (!chapterData.navigation.prev) return;
              setFlipInitialEdge('end');
              navigate(chapterData.navigation.prev.bookId, chapterData.navigation.prev.chapter);
            }}
            onNextChapter={() => {
              if (!chapterData.navigation.next) return;
              setFlipInitialEdge('start');
              navigate(chapterData.navigation.next.bookId, chapterData.navigation.next.chapter);
            }}
            onExitFlipMode={() => setReadingMode('scroll')}
            onProgressChange={setReadProgress}
          >
            {chapterHeaderBlock}
          </BookFlipStage>
        )}

        {!loading && chapterData && readingMode !== 'flip' && (
          <>
            {chapterHeaderBlock}

            <nav className="chapter-footer-nav" aria-label="Chapter navigation">
              <div>
                {chapterData.navigation.prev && (
                  <button
                    type="button"
                    className="nav-pill"
                    onClick={() => {
                      setFlipInitialEdge('start');
                      navigate(chapterData.navigation.prev!.bookId, chapterData.navigation.prev!.chapter);
                    }}
                  >
                    ← 上一章
                  </button>
                )}
              </div>
              <button type="button" className="nav-pill" onClick={() => setBooksOpen(true)}>
                经卷目录 ({books.length || 66} 卷)
              </button>
              <div>
                {chapterData.navigation.next && (
                  <button
                    type="button"
                    className="nav-pill primary-pill"
                    onClick={() => {
                      setFlipInitialEdge('start');
                      navigate(chapterData.navigation.next!.bookId, chapterData.navigation.next!.chapter);
                    }}
                  >
                    下一章 →
                  </button>
                )}
              </div>
            </nav>

            <footer className="attribution-footer">
              <strong>经文版权与开放授权声明 · Scripture Attributions:</strong>
              <br />
              • <strong>Biblica® 圣经当代译本™开放资源</strong>（简体 cmncbs © 1979–2022 / 繁體 cmncbt © 1979–2023 Biblica, Inc.）按{' '}
              <strong>CC BY-SA 4.0</strong> 开放授权提供。“Biblica”为国际圣经协会注册商标，获授权使用。经文文字保持原貌，朗读正音仅于语音合成内部处理。
              <br />
              • <strong>Berean Standard Bible (BSB)</strong> &amp; Interlinear: Public Domain (CC0 2023, berean.bible) ·{' '}
              <strong>新标点和合本 (CUV 1919)</strong>: Public Domain · <strong>Tyndale Open Study Notes</strong>: CC BY-SA 4.0.
            </footer>
          </>
        )}
      </main>

      {appMode !== 'read' && (
        <AudioStudioBar
          status={playerStatus}
          layout={layout}
          zhScript={zhScript}
          tracks={playableTracks}
          activeTrack={activeTrack}
          totalVerses={chapterData?.verses.length || 0}
          playbackRate={playbackRate}
          autoAdvance={autoAdvance}
          sleepTimer={sleepTimer}
          onChangeLayout={handleChangeLayout}
          onChangeScript={handleChangeScript}
          onSelectTrack={handleSelectAudioTrack}
          onChangeRate={setPlaybackRate}
          onChangeAutoAdvance={handleToggleAutoAdvance}
          onChangeSleepTimer={handleChangeSleepTimer}
          onPlayChapter={() => playChapter()}
          onTogglePause={() => engineRef.current?.togglePause()}
          onStop={resetAudioPlayback}
          onSkipSegment={(d) => engineRef.current?.skip(d)}
          onJumpSegment={(idx) => engineRef.current?.jumpToSegment(idx)}
          onSeekTime={handleSeekAudio}
          onSeekRelative={(d) => engineRef.current?.seekRelative(d)}
        />
      )}

      <BookDrawer
        open={booksOpen}
        books={books}
        currentBookId={bookId}
        currentChapter={chapter}
        zhScript={zhScript}
        onSelect={(b, c) => navigate(b, c)}
        onClose={() => setBooksOpen(false)}
      />

      <ReadingPlansModal
        open={plansOpen}
        progress={planProgress}
        onToggleDay={handleTogglePlanDay}
        onOpenChapter={handleOpenPlanChapter}
        onClose={() => setPlansOpen(false)}
      />

      <StudyNotebookModal
        open={notebookOpen}
        entries={studyEntries}
        onJump={(b, c, v) => navigate(b, c, v)}
        onDelete={handleDeleteStudyEntry}
        onClose={() => setNotebookOpen(false)}
      />

      <SearchModal
        open={searchOpen}
        zhScript={zhScript}
        onJump={(b, c, v) => navigate(b, c, v)}
        onClose={() => setSearchOpen(false)}
      />

      <PronunciationModal open={lexiconOpen} onClose={() => setLexiconOpen(false)} />

      <ShareCardModal
        verse={shareVerse}
        bookNameZh={bookTitleZh}
        bookNameEn={bookTitleEn}
        chapter={chapter}
        zhScript={zhScript}
        onClose={() => setShareVerse(null)}
      />
    </div>
  );
}
