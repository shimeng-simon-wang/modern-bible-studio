import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchBooks,
  fetchChapter,
  fetchDramaticScript,
  fetchInterlinear,
  fetchTtsConfig,
} from './lib/api';
import {
  computeSpokenWeight,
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
  AudioMode,
  BookListItem,
  ChapterResponse,
  DramaticScriptResponse,
  InterlinearResponse,
  LayoutMode,
  ReadingMode,
  SleepTimerMode,
  TextFlowMode,
  TtsConfigResponse,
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
    const bookId = urlBook.toUpperCase();
    const chapter = Math.max(1, Number(params.get('ch') || 1));
    const verse = params.get('v') ? Number(params.get('v')) : null;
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
  const [dramaticScript, setDramaticScript] = useState<DramaticScriptResponse | null>(null);

  const [ttsConfig, setTtsConfig] = useState<TtsConfigResponse | null>(null);
  const [audioMode, setAudioMode] = useState<AudioMode>('zh');
  const [ttsModel, setTtsModel] = useState('gemini-3.8-flash-lite-tts');
  const [voice, setVoice] = useState(() => {
    try {
      return localStorage.getItem('mbs-voice-id') || 'Charon';
    } catch {
      return 'Charon';
    }
  });
  const [bsbNarrator, setBsbNarrator] = useState('souer');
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

  const pendingAutoPlayModeRef = useRef<AudioMode | null>(null);
  const audioModeRef = useRef(audioMode);
  audioModeRef.current = audioMode;

  const playerStateRef = useRef(playerStatus.state);
  playerStateRef.current = playerStatus.state;

  const appModeRef = useRef(appMode);
  appModeRef.current = appMode;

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

  const handleChangeAppMode = useCallback((nextMode: AppMode) => {
    setAppMode(nextMode);
    setSelectedVerse(null);
    if (nextMode === 'read') {
      engineRef.current?.stop({ keepSleepTimer: true });
      setHighlightVerse(null);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('mbs-voice-id', voice);
    } catch {
      // ignore
    }
  }, [voice]);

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

  // Load books & TTS config (including discovered Voice Design personas) on mount
  useEffect(() => {
    fetchBooks().then(setBooks).catch(() => {});
    fetchTtsConfig()
      .then((cfg) => {
        setTtsConfig(cfg);
        if (cfg.voices.length > 0 && !cfg.voices.some((v) => v.id === voice)) {
          setVoice(cfg.voices[0].id);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wire Auto-Advance on natural chapter queue completion
  useEffect(() => {
    engineRef.current?.setCallbacks({
      onQueueComplete: () => {
        const next = chapterDataRef.current?.navigation.next;
        if (autoAdvanceRef.current && next && appModeRef.current !== 'read') {
          pendingAutoPlayModeRef.current = audioModeRef.current;
          setBookId(next.bookId);
          setChapter(next.chapter);
          setHighlightVerse(null);
          setSelectedVerse(null);
        }
      },
    });
  }, []);

  // Load chapter data on navigation
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setInterlinear(null);
    setDramaticScript(null);
    setSelectedVerse(null);
    engineRef.current?.stop({ keepSleepTimer: true });

    const url = new URL(window.location.href);
    url.searchParams.set('book', bookId);
    url.searchParams.set('ch', String(chapter));
    if (highlightVerse) {
      url.searchParams.set('v', String(highlightVerse));
    } else {
      url.searchParams.delete('v');
    }
    window.history.replaceState({}, '', url.toString());

    fetchChapter(bookId, chapter)
      .then((data) => {
        if (cancelled) return;
        setChapterData(data);
        setLoading(false);
        setAudioMode((prev) => {
          if (prev === 'studio-zh' && !data.studioAudio?.zh) return 'zh';
          if (prev === 'studio-en' && !data.studioAudio?.en) return 'en';
          return prev;
        });
        const zhName = zhScript === 'cmncbt' ? data.book.name_zh_hant : data.book.name_zh_hans;
        saveLastPosition({
          bookId: data.book.id,
          chapter: data.chapter,
          bookNameZh: zhName,
          bookNameEn: data.book.name_en,
        });
        document.title = `${zhName} 第${data.chapter}章 · ${data.book.name_en} ${data.chapter} | 现代读经室`;
        engineRef.current?.setChapterInfo({
          title: `${zhName} 第${data.chapter}章 · ${data.book.name_en} ${data.chapter}`,
          album: `${zhName} (${data.book.name_en}) · Modern Bible Studio`,
        });
        if (highlightVerse) {
          setTimeout(() => {
            if (readingMode !== 'flip') {
              document.getElementById(`v-${highlightVerse}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, 80);
        } else {
          window.scrollTo({ top: 0 });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load chapter');
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookId, chapter, highlightVerse, zhScript]);

  // Preload dramatic cast script whenever dramatic mode is active for this chapter
  useEffect(() => {
    if (audioMode !== 'dramatic' || !chapterData) return;
    let cancelled = false;
    const langParam = layout === 'en-only' ? 'en' : zhScript === 'cmncbt' ? 'zh-Hant' : 'zh';
    fetchDramaticScript(chapterData.book.id, chapterData.chapter, langParam, zhScript)
      .then((script) => {
        if (!cancelled) setDramaticScript(script);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [audioMode, chapterData, layout, zhScript]);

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

  const activeVoiceLabel = useMemo(() => {
    const found = ttsConfig?.voices.find((v) => v.id === voice);
    return found ? found.label.replace(/^✦\s*/, '') : voice;
  }, [ttsConfig, voice]);

  useEffect(() => {
    engineRef.current?.setOptions({
      model: ttsModel,
      voice,
      voiceLabel: activeVoiceLabel,
      playbackRate,
    });
  }, [ttsModel, voice, activeVoiceLabel, playbackRate]);

  useEffect(() => {
    return () => engineRef.current?.stop();
  }, []);

  const navigate = useCallback((nextBookId: string, nextChapter: number, nextVerse?: number) => {
    pendingAutoPlayModeRef.current = null;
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

  const buildAudioSegments = useCallback(
    (
      mode: AudioMode,
      fromVerseIndex = 0,
      overrideDramatic?: DramaticScriptResponse | null,
      overrideSeekSec?: number,
    ): AudioSegment[] => {
      if (!chapterData) return [];
      const bookZh = zhScript === 'cmncbt' ? chapterData.book.name_zh_hant : chapterData.book.name_zh_hans;
      const langZh = zhScript === 'cmncbt' ? 'zh-Hant' : 'zh';
      const verses = chapterData.verses.slice(fromVerseIndex);

      if (mode === 'studio-zh' || mode === 'studio-en') {
        const track = mode === 'studio-en' ? chapterData.studioAudio?.en : chapterData.studioAudio?.zh;
        if (track) {
          const targetVerse = verses[0]?.verseStart || 1;
          let seekOffsetSec = 0;
          if (overrideSeekSec != null && overrideSeekSec >= 0) {
            seekOffsetSec = overrideSeekSec;
          } else if (fromVerseIndex > 0 && track.verses.length > 0) {
            const match =
              track.verses.find((vt) => vt.v >= targetVerse) ||
              track.verses[track.verses.length - 1];
            if (match) seekOffsetSec = Math.max(0, match.t - 0.15);
          }
          return [
            {
              id: `studio-${track.lang}-${bookId}-${chapter}`,
              label:
                track.lang === 'en'
                  ? `🎵 ${chapterData.book.name_en} ${chapter} · Studio Musical Drama`
                  : `🎵 ${bookZh} 第${chapter}章 · 原声广播剧${track.hasSinging ? ' (含吟唱)' : ''}`,
              verseStart: targetVerse,
              text: '',
              lang: track.lang === 'en' ? 'en' : langZh,
              directUrl: track.url,
              cacheLabel: track.hasSinging ? 'STUDIO-MUSICAL' : 'STUDIO-DRAMA',
              verseTimings: track.verses,
              seekOffsetSec,
            },
          ];
        }
        mode = mode === 'studio-en' ? 'en' : 'zh';
      }

      if (mode === 'bsb-human') {
        const availableNarrators = Object.keys(chapterData.bsbAudioLinks || {});
        if (availableNarrators.length === 0) return [];
        const activeNarrator = chapterData.bsbAudioLinks?.[bsbNarrator] ? bsbNarrator : availableNarrators[0];
        const directUrl = `/api/bsb-audio/${encodeURIComponent(activeNarrator)}/${encodeURIComponent(bookId)}/${chapter}`;
        const bsbWeights = chapterData.verses
          .filter((v) => Boolean(v.bsb))
          .map((v) => ({ v: v.verseStart, weight: computeSpokenWeight(v.bsb) }));
        return [
          {
            id: `bsb-human-${activeNarrator}-${bookId}-${chapter}`,
            label: `${chapterData.book.name_en} ${chapter} · BSB Human (${activeNarrator})`,
            verseStart: bsbWeights[0]?.v || 1,
            verseWeights: bsbWeights,
            leadInSec: 2.2,
            text: '',
            lang: 'en',
            directUrl,
            cacheLabel: activeNarrator === 'souer' ? 'BSB-GCS' : 'BSB-HUMAN',
          },
        ];
      }

      if (mode === 'dramatic') {
        const script = overrideDramatic || dramaticScript;
        if (script && script.chunks.length > 0) {
          const minVerse = verses[0]?.verseStart || 1;
          return script.chunks
            .filter((c) => c.verseEnd >= minVerse)
            .map((c) => {
              const spanVerses = chapterData.verses.filter(
                (v) => v.verseStart >= c.verseStart && v.verseStart <= c.verseEnd,
              );
              const dramaticWeights = spanVerses.map((v) => ({
                v: v.verseStart,
                weight: computeSpokenWeight(
                  script.lang === 'en' ? v.bsb : zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs,
                ),
              }));
              return {
                id: c.id,
                label: `🎭 ${script.lang === 'en' ? chapterData.book.name_en : bookZh} ${chapter}:${c.verseRange} (${c.speakers.length}声部)`,
                verseStart: c.verseStart,
                verseWeights: dramaticWeights.length > 1 ? dramaticWeights : undefined,
                leadInSec: 0.15,
                text: c.verbatimText,
                lang: script.lang === 'en' ? 'en' : langZh,
                turns: c.turns,
                speakers: c.speakers,
              };
            });
        }
      }

      if (mode === 'bilingual') {
        const segs: AudioSegment[] = [];
        const enVoice = voice.startsWith('voice_') ? 'voice_gmh79klmgxws' : voice;
        for (const v of verses) {
          const zhText = zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs;
          if (zhText) {
            segs.push({
              id: `bi-zh-${v.verseStart}`,
              label: `${bookZh} ${chapter}:${v.verseLabel} (中文)`,
              verseStart: v.verseStart,
              text: zhText,
              lang: langZh,
              voice,
            });
          }
          if (v.bsb) {
            segs.push({
              id: `bi-en-${v.verseStart}`,
              label: `${chapterData.book.name_en} ${chapter}:${v.verseLabel} (BSB)`,
              verseStart: v.verseStart,
              text: v.bsb,
              lang: 'en',
              voice: enVoice,
            });
          }
        }
        return segs;
      }

      const buildGroupedVerses = (lang: 'zh' | 'zh-Hant' | 'en') => {
        const segs: AudioSegment[] = [];
        const GROUP_SIZE = 2;
        for (let i = 0; i < verses.length; i += GROUP_SIZE) {
          const slice = verses.slice(i, i + GROUP_SIZE);
          const first = slice[0];
          const last = slice[slice.length - 1];
          const verseTexts = slice
            .map((v) => ({
              v: v.verseStart,
              txt: lang === 'en' ? v.bsb : zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs,
            }))
            .filter((item) => Boolean(item.txt));
          const text = verseTexts.map((item) => item.txt).join(lang === 'en' ? ' ' : '\n');
          if (!text) continue;
          const verseWeights =
            verseTexts.length > 1
              ? verseTexts.map((item) => ({ v: item.v, weight: computeSpokenWeight(item.txt) }))
              : undefined;
          const rangeLabel = first.verseStart === last.verseEnd ? first.verseLabel : `${first.verseStart}-${last.verseEnd}`;
          segs.push({
            id: `${lang}-${first.verseStart}-${last.verseEnd}`,
            label: `${lang === 'en' ? chapterData.book.name_en : bookZh} ${chapter}:${rangeLabel}`,
            verseStart: first.verseStart,
            verseWeights,
            leadInSec: 0.15,
            text,
            lang,
          });
        }
        return segs;
      };

      if (mode === 'briefing') {
        const segs: AudioSegment[] = [];
        const summary = chapterData.curatedSummary;
        if (summary?.briefing_intro_zh) {
          segs.push({
            id: `brief-intro-${bookId}-${chapter}`,
            label: `导读开场 · ${bookZh} 第${chapter}章`,
            text: `${bookZh}第${chapter}章，${summary.title_zh}。${summary.briefing_intro_zh}`,
            lang: langZh,
            style: 'warm, inviting podcast host introducing a Bible chapter calmly and clearly',
          });
        }
        segs.push(...buildGroupedVerses(langZh));
        if (summary?.briefing_takeaway_zh) {
          segs.push({
            id: `brief-outro-${bookId}-${chapter}`,
            label: `章末默想 · ${bookZh} 第${chapter}章`,
            text: summary.briefing_takeaway_zh,
            lang: langZh,
            style: 'gentle, reflective pastoral closing with calm warmth',
          });
        }
        return segs;
      }

      return buildGroupedVerses(mode === 'en' ? 'en' : langZh);
    },
    [bookId, bsbNarrator, chapter, chapterData, dramaticScript, voice, zhScript],
  );

  const playChapter = useCallback(
    async (overrideMode?: AudioMode, fromVerseIdx = 0, overrideSeekSec?: number) => {
      if (appModeRef.current === 'read') {
        setAppMode('listen');
      }
      setHighlightVerse(null);
      let mode = overrideMode || audioMode;
      if (mode === 'studio-zh' && !chapterData?.studioAudio?.zh) mode = 'zh';
      if (mode === 'studio-en' && !chapterData?.studioAudio?.en) mode = 'en';
      if (overrideMode || mode !== audioMode) setAudioMode(mode);
      engineRef.current?.setOptions({
        model: ttsModel,
        voice,
        voiceLabel: activeVoiceLabel,
        playbackRate,
      });

      let fetchedDramatic = dramaticScript;
      if (mode === 'dramatic' && (!fetchedDramatic || fetchedDramatic.bookId !== bookId || fetchedDramatic.chapter !== chapter)) {
        const langParam = layout === 'en-only' ? 'en' : zhScript === 'cmncbt' ? 'zh-Hant' : 'zh';
        try {
          fetchedDramatic = await fetchDramaticScript(bookId, chapter, langParam, zhScript);
          setDramaticScript(fetchedDramatic);
        } catch {
          fetchedDramatic = null;
        }
      }

      const segs = buildAudioSegments(mode, fromVerseIdx, fetchedDramatic, overrideSeekSec);
      engineRef.current?.playQueue(segs, 0);
    },
    [
      activeVoiceLabel,
      audioMode,
      bookId,
      buildAudioSegments,
      chapter,
      chapterData,
      dramaticScript,
      layout,
      playbackRate,
      ttsModel,
      voice,
      zhScript,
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
        (audioMode === 'studio-zh' || audioMode === 'studio-en') &&
        playerStatus.state !== 'idle'
      ) {
        const lang = audioMode === 'studio-en' ? 'en' : 'zh';
        const track = lang === 'en' ? chapterData?.studioAudio?.en : chapterData?.studioAudio?.zh;
        const expectedId = `studio-${lang}-${bookId}-${chapter}`;
        if (track && playerStatus.activeSegment?.id === expectedId && track.verses.length > 0) {
          const match =
            track.verses.find((vt) => vt.v >= verse.verseStart) ||
            track.verses[track.verses.length - 1];
          if (match && engineRef.current?.seekActiveTrack(Math.max(0, match.t - 0.15), verse.verseStart)) {
            return;
          }
        }
      }
      playChapter(audioMode === 'bsb-human' ? (layout === 'en-only' ? 'en' : 'zh') : audioMode, verseIdx);
    },
    [audioMode, bookId, chapter, chapterData, layout, playChapter, playerStatus.activeSegment?.id, playerStatus.state],
  );

  const handleJumpToCanticle = useCallback(
    (lang: 'zh' | 'en', startVerse: number) => {
      setHighlightVerse(null);
      if (readingMode !== 'flip') {
        document.getElementById(`v-${startVerse}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const targetMode: AudioMode = lang === 'en' ? 'studio-en' : 'studio-zh';
      const track = lang === 'en' ? chapterData?.studioAudio?.en : chapterData?.studioAudio?.zh;
      const expectedId = `studio-${lang}-${bookId}-${chapter}`;
      if (track && playerStatus.state !== 'idle' && playerStatus.activeSegment?.id === expectedId) {
        const match =
          track.verses.find((vt) => vt.v >= startVerse) ||
          track.verses[track.verses.length - 1];
        if (match && engineRef.current?.seekActiveTrack(Math.max(0, match.t - 0.15), startVerse)) {
          return;
        }
      }
      const verseIdx = Math.max(
        0,
        (chapterData?.verses || []).findIndex((v) => v.verseEnd >= startVerse),
      );
      playChapter(targetMode, verseIdx);
    },
    [bookId, chapter, chapterData, playChapter, playerStatus.activeSegment?.id, playerStatus.state, readingMode],
  );

  const handleSeekAudio = useCallback(
    (seconds: number) => {
      if (engineRef.current?.seekActiveTrack(seconds)) {
        return;
      }
      if (audioMode === 'studio-zh' || audioMode === 'studio-en') {
        playChapter(audioMode, 0, seconds);
      }
    },
    [audioMode, playChapter],
  );

  // Trigger seamless Auto-Advance / Plan Auto-Play after target chapter loads
  useEffect(() => {
    if (!loading && chapterData && pendingAutoPlayModeRef.current) {
      const nextMode = pendingAutoPlayModeRef.current;
      pendingAutoPlayModeRef.current = null;
      playChapter(nextMode, 0);
    }
  }, [loading, chapterData, playChapter]);

  const handlePreviewVoice = useCallback(() => {
    engineRef.current?.previewVoice({ voice, model: ttsModel, label: activeVoiceLabel });
  }, [activeVoiceLabel, ttsModel, voice]);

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
      pendingAutoPlayModeRef.current = autoPlayStudio ? 'studio-zh' : null;
      setBookId(targetBook);
      setChapter(targetChapter);
      setHighlightVerse(null);
    },
    [bookId, chapter, playChapter],
  );

  const bookTitleZh = chapterData
    ? zhScript === 'cmncbt'
      ? chapterData.book.name_zh_hant
      : chapterData.book.name_zh_hans
    : '路得记';
  const bookTitleEn = chapterData?.book.name_en || 'Ruth';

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
  const availableBsbNarrators = Object.keys(chapterData?.bsbAudioLinks || {});
  const hasCurated = Boolean(chapterData?.curatedSummary || chapterData?.book.has_curated_intro || chapterData?.book.is_pilot);

  // Active audio verse ALWAYS takes priority over a stale jump highlight so Book-Flip turns pages cleanly!
  const activeFlipVerse = activeAudioVerse ?? highlightVerse;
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
        onPlayBriefing={() => playChapter('briefing', 0)}
        onPlayStudioAudio={(lang) => playChapter(lang === 'en' ? 'studio-en' : 'studio-zh', 0)}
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
        onChangeScript={setZhScript}
        onChangeLayout={setLayout}
        onChangeReadingMode={setReadingMode}
        onChangeTextFlow={setTextFlow}
        onChangeFontScale={setFontScale}
        onChangeColorScheme={applyColorScheme}
        onOpenLexicon={() => setLexiconOpen(true)}
        onInstallApp={handleInstallApp}
      />

      <main className={`reader-stage layout-${layout} ${readingMode === 'flip' ? 'reader-stage-flip' : ''}`}>
        {loading && (
          <div style={{ padding: '3rem 0', textAlign: 'center', color: 'var(--ink-muted)' }}>
            正在加载双语经文…
          </div>
        )}

        {error && (
          <div role="alert" style={{ padding: '1rem', borderRadius: '12px', background: '#fcebeb', color: '#8f261e' }}>
            {error}
          </div>
        )}

        {!loading && chapterData && readingMode === 'flip' && (
          <BookFlipStage
            chapterKey={`${chapterData.book.id}:${chapterData.chapter}`}
            layoutKey={`${appMode}:${layout}:${textFlow}:${fontScale}`}
            chapterTitleLabel={`${bookTitleZh} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter}`}
            layout={layout}
            fontScale={fontScale}
            initialEdge={flipInitialEdge}
            targetVerse={activeFlipVerse}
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
          audioMode={audioMode}
          ttsModel={ttsModel}
          voice={voice}
          bsbNarrator={bsbNarrator}
          playbackRate={playbackRate}
          autoAdvance={autoAdvance}
          sleepTimer={sleepTimer}
          dramaticScript={dramaticScript}
          studioAudio={chapterData?.studioAudio}
          ttsConfig={ttsConfig}
          availableBsbNarrators={availableBsbNarrators}
          onChangeMode={setAudioMode}
          onChangeModel={setTtsModel}
          onChangeVoice={setVoice}
          onChangeBsbNarrator={setBsbNarrator}
          onChangeRate={setPlaybackRate}
          onChangeAutoAdvance={handleToggleAutoAdvance}
          onChangeSleepTimer={handleChangeSleepTimer}
          onPreviewVoice={handlePreviewVoice}
          onPlayChapter={() => playChapter()}
          onTogglePause={() => engineRef.current?.togglePause()}
          onStop={() => engineRef.current?.stop({ keepSleepTimer: true })}
          onSkip={(d) => engineRef.current?.skip(d)}
          onSeek={handleSeekAudio}
          onOpenLexicon={() => setLexiconOpen(true)}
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
