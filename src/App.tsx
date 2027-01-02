import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchBooks, fetchCalvinCommentary, fetchChapter, fetchInterlinear } from './lib/api';
import { ensureReadingFontsLoaded } from './lib/fonts';
import { getUiCopy, resolveUiLocale } from './lib/i18n';
import {
  getPwaState,
  refreshPwaApp,
  subscribePwaState,
  triggerInstallPrompt,
  type PwaState,
} from './lib/pwa';
import {
  findMatchingPlanDay,
  loadPlanProgress,
  READING_PLANS,
  savePlanProgress,
  togglePlanDay,
  type PlanProgressMap,
} from './lib/readingPlans';
import { buildChapterPath, buildShareUrl, parseAppUrl } from './lib/routing';
import {
  deleteStudyEntry,
  loadLastPosition,
  loadRecentChapters,
  loadStudyEntries,
  loadVisitedChapters,
  makeVerseKey,
  markChapterVisited,
  recordRecentChapter,
  saveLastPosition,
  saveStudyEntries,
  saveVisitedChapters,
  upsertStudyEntry,
  type HighlightColor,
  type RecentChapterEntry,
  type VerseStudyEntry,
} from './lib/studyStorage';
import type {
  AlignedVerse,
  BookListItem,
  CalvinChapterResponse,
  CalvinDisplayMode,
  ChapterResponse,
  InstitutesRefTarget,
  InterlinearResponse,
  LayoutMode,
  ZhScript,
} from './lib/types';
import { useReaderPrefs } from './hooks/useReaderPrefs';
import { useAudioController } from './hooks/useAudioController';
import { HeaderBar, type ColorSchemePref } from './components/HeaderBar';
import { BookDrawer } from './components/BookDrawer';
import { BookFlipStage } from './components/BookFlipStage';
import { ChapterView, type ChapterDirection } from './components/ChapterView';
import { SearchModal, type SearchJumpOptions } from './components/SearchModal';
import { AudioStudioBar } from './components/AudioStudioBar';
import { PronunciationModal } from './components/PronunciationModal';
import { ShareCardModal } from './components/ShareCardModal';
import { ReadingPlansModal, type PlansModalView } from './components/ReadingPlansModal';
import { StudyNotebookModal } from './components/StudyNotebookModal';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { AboutModal } from './components/AboutModal';
import { InstallBanner } from './components/InstallBanner';
import { VerseSheet } from './components/VerseSheet';
import type { SheetTab } from './components/VerseStudyPanel';
import { InsightSheet } from './components/InsightSheet';
import type { InsightSheetTab } from './components/ChapterChips';
import { MobileTabBar, type MobileActiveTab } from './components/MobileTabBar';
import { PresentationMode } from './components/PresentationMode';
import { resolveBestAudioTrack } from './lib/audioPlayer';

/** `/?admin=1` unlocks maintainer tools (TTS lexicon) on this device; `/?admin=0` turns them off. */
function readAdminFlag(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('admin');
    if (param === '1') localStorage.setItem('mbs-admin', '1');
    else if (param === '0') localStorage.removeItem('mbs-admin');
    return localStorage.getItem('mbs-admin') === '1';
  } catch {
    return false;
  }
}

/** First verse visible on screen (`v-N` ids), used to keep the reader's place across view switches. */
function findAnchorVerse(readingMode: 'scroll' | 'flip'): number | null {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('[id^="v-"]'));
  if (readingMode === 'flip') {
    const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
    if (!vp) return null;
    for (const el of nodes) {
      const r = el.getClientRects()[0];
      if (r && r.left >= vp.left - 4 && r.left < vp.right - 8 && r.width > 0) {
        const n = Number(el.id.slice(2));
        if (Number.isFinite(n)) return n;
      }
    }
    return null;
  }
  const topSafe = (document.querySelector('.top-bar')?.getBoundingClientRect().bottom ?? 64) + 4;
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    if (r.bottom > topSafe && r.height > 0) {
      const n = Number(el.id.slice(2));
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function readInitialRoute(): {
  bookId: string;
  chapter: number;
  verse: number | null;
  planId: string | null;
  topicSlug: string | null;
  institutesRef: InstitutesRefTarget | null;
  playRequested: boolean;
  langParam: 'en' | 'zh-Hant' | 'zh-Hans' | null;
} {
  const parsed = parseAppUrl(window.location.pathname, window.location.search);
  const validPlan =
    parsed.planId && READING_PLANS.some((p) => p.id === parsed.planId) ? parsed.planId : null;

  if (parsed.bookId && parsed.chapter) {
    return {
      bookId: parsed.bookId,
      chapter: parsed.chapter,
      verse: parsed.verse,
      planId: validPlan,
      topicSlug: parsed.topicSlug,
      institutesRef: parsed.institutesRef,
      playRequested: parsed.playRequested,
      langParam: parsed.langParam,
    };
  }
  if (validPlan) {
    const plan = READING_PLANS.find((p) => p.id === validPlan)!;
    return {
      bookId: plan.days[0]?.bookId || 'RUT',
      chapter: plan.days[0]?.chapter || 1,
      verse: null,
      planId: validPlan,
      topicSlug: parsed.topicSlug,
      institutesRef: parsed.institutesRef,
      playRequested: parsed.playRequested,
      langParam: parsed.langParam,
    };
  }
  const saved = loadLastPosition();
  if (saved) {
    return {
      bookId: saved.bookId,
      chapter: saved.chapter,
      verse: null,
      planId: null,
      topicSlug: parsed.topicSlug,
      institutesRef: parsed.institutesRef,
      playRequested: parsed.playRequested,
      langParam: parsed.langParam,
    };
  }
  return {
    bookId: 'RUT',
    chapter: 1,
    verse: null,
    planId: null,
    topicSlug: parsed.topicSlug,
    institutesRef: parsed.institutesRef,
    playRequested: parsed.playRequested,
    langParam: parsed.langParam,
  };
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

function readDramaDismissed(): boolean {
  try {
    return sessionStorage.getItem('mbs-drama-banner-dismissed') === '1';
  } catch {
    return false;
  }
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

  const { prefs, setPref } = useReaderPrefs();
  const {
    focusMode,
    zhScript,
    uiLang,
    layout,
    fontScale,
    zhFont,
    enFont,
    readingMode,
    textFlow,
    showVerseNumbers,
    showHeadings,
    calvinView,
    playbackRate,
    preferredZhVoice,
    preferredTrackByLang,
    autoAdvance,
  } = prefs;
  const [flipInitialEdge, setFlipInitialEdge] = useState<'start' | 'end'>('start');
  const [colorScheme, setColorScheme] = useState<ColorSchemePref>(readStoredScheme);
  const [readProgress, setReadProgress] = useState(0);
  const [pwaState, setPwaState] = useState<PwaState>(() => getPwaState());
  const [refreshingApp, setRefreshingApp] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);

  const [booksOpen, setBooksOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(() =>
    Boolean(initial.planId || initial.topicSlug || initial.institutesRef),
  );
  const [initialPlanId, setInitialPlanId] = useState<string | null>(initial.planId);
  const [initialTopicSlug, setInitialTopicSlug] = useState<string | null>(initial.topicSlug);
  const [initialInstitutesRef, setInitialInstitutesRef] = useState<InstitutesRefTarget | null>(
    initial.institutesRef,
  );
  const [plansInitialView, setPlansInitialView] = useState<PlansModalView | null>(() =>
    initial.institutesRef ? 'institutes' : initial.topicSlug ? 'topics' : null,
  );
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [lexiconOpen, setLexiconOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [presentationOpen, setPresentationOpen] = useState(false);
  const [bookImmersive, setBookImmersive] = useState(false);
  const [isAdmin] = useState(readAdminFlag);
  const [flipAnchor, setFlipAnchor] = useState<{ verse: number } | null>(null);
  const [shareVerse, setShareVerse] = useState<AlignedVerse | null>(null);
  const [insightSheetTab, setInsightSheetTab] = useState<InsightSheetTab | null>(null);
  const [preferredVerseTab, setPreferredVerseTab] = useState<SheetTab | null>(null);
  const [dramaBannerDismissed, setDramaBannerDismissed] = useState<boolean>(readDramaDismissed);
  const [showDeepLinkPlayCta, setShowDeepLinkPlayCta] = useState<boolean>(initial.playRequested);
  const [chapterShareCopied, setChapterShareCopied] = useState(false);
  const chapterShareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyActionRef = useRef<'initial' | 'push' | 'pop'>('initial');
  const pendingCalvinJumpRef = useRef<{
    bookId: string;
    chapter: number;
    verse?: number;
    level: 'book' | 'chapter' | 'verse';
  } | null>(null);

  const uiLocale = useMemo(
    () => resolveUiLocale({ uiLang, layout, zhScript }),
    [layout, uiLang, zhScript],
  );
  const uiCopy = useMemo(() => getUiCopy(uiLocale), [uiLocale]);
  const calvinViewMode: CalvinDisplayMode =
    calvinView === 'auto' ? (uiLocale === 'en' ? 'full' : 'digest') : calvinView;

  useEffect(() => {
    ensureReadingFontsLoaded(zhFont, enFont);
  }, [zhFont, enFont]);

  const [planProgress, setPlanProgress] = useState<PlanProgressMap>(() => loadPlanProgress());
  const [studyEntries, setStudyEntries] = useState<Record<string, VerseStudyEntry>>(() => loadStudyEntries());
  const [recentChapters, setRecentChapters] = useState<RecentChapterEntry[]>(() => loadRecentChapters());
  const [visitedList, setVisitedList] = useState<string[]>(() => loadVisitedChapters());
  const visitedChaptersSet = useMemo(() => new Set(visitedList), [visitedList]);

  const [interlinear, setInterlinear] = useState<InterlinearResponse | null>(null);
  const [interlinearLoading, setInterlinearLoading] = useState(false);
  const [calvinCommentary, setCalvinCommentary] = useState<CalvinChapterResponse | null>(null);
  const [calvinLoading, setCalvinLoading] = useState(false);
  const [calvinError, setCalvinError] = useState<string | null>(null);
  const calvinReqKeyRef = useRef<string>('');

  const chapterDataRef = useRef<ChapterResponse | null>(null);
  chapterDataRef.current = chapterData;

  const readingModeRef = useRef(readingMode);
  readingModeRef.current = readingMode;

  const audio = useAudioController({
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
    onPreferredZhVoiceChange: (voiceId) => setPref('preferredZhVoice', voiceId),
    onPreferredTrackChange: (lang, trackId) =>
      setPref('preferredTrackByLang', (prev) => ({ ...prev, [lang]: trackId })),
    onPlaybackStart: () => {
      setHighlightVerse(null);
      setPlayerOpen(true);
    },
    onAdvanceToChapter: (nextBook, nextChapter) => {
      historyActionRef.current = 'push';
      setShowDeepLinkPlayCta(false);
      setBookId(nextBook);
      setChapter(nextChapter);
      setHighlightVerse(null);
      setSelectedVerse(null);
    },
  });
  const { engineRef, playerStatus } = audio;

  const showAudioBar = playerOpen;
  const isAudioPlaying = playerStatus.state === 'playing' || playerStatus.state === 'loading';

  useEffect(() => {
    if (!showAudioBar) {
      document.documentElement.style.setProperty('--audio-bar-height', '0px');
    }
  }, [showAudioBar]);

  const handleStopAndHideAudio = useCallback(() => {
    audio.stop();
    setPlayerOpen(false);
  }, [audio.stop]);

  /** Header 🎧 button: when idle opens the bar & starts the chapter; otherwise shows/hides the bar. */
  const handleToggleAudioBar = useCallback(() => {
    if (playerStatus.state === 'idle') {
      if (!playerOpen) {
        setPlayerOpen(true);
        if (audio.activeTrack && chapterDataRef.current) {
          audio.playChapter();
        }
      } else {
        setPlayerOpen(false);
      }
      return;
    }
    if (playerStatus.state === 'error') {
      audio.stop();
      setPlayerOpen(false);
      return;
    }
    setPlayerOpen((prev) => !prev);
  }, [audio.activeTrack, audio.playChapter, audio.stop, playerOpen, playerStatus.state]);

  /**
   * Switch language layout or 简/繁 without losing the reader's place: keep the first visible verse
   * on screen, keep the selected verse, and stop audio only when the *spoken* language changes.
   */
  const switchBibleView = useCallback(
    (next: { layout?: LayoutMode; zhScript?: ZhScript }) => {
      const anchor = findAnchorVerse(readingModeRef.current);
      if (next.layout && next.layout !== layout) {
        const wantLang = next.layout === 'en-only' ? 'en' : 'zh';
        const selected = audio.playableTracks.find((t) => t.id === audio.selectedTrackId) || null;
        const keepSelection = selected?.lang === wantLang;
        const savedLangTrack = preferredTrackByLang[wantLang];
        const nextTrack = resolveBestAudioTrack(
          audio.playableTracks,
          next.layout,
          keepSelection ? selected.id : savedLangTrack || null,
          preferredZhVoice,
        );
        if (nextTrack?.lang !== audio.activeTrack?.lang) {
          audio.stop();
          setHighlightVerse(null);
        }
        if (!keepSelection) audio.setSelectedTrackId(null);
        setPref('layout', next.layout);
      }
      // Mandarin audio always reads the simplified text, so a script switch never touches playback.
      if (next.zhScript && next.zhScript !== zhScript) setPref('zhScript', next.zhScript);

      if (anchor == null) return;
      if (readingModeRef.current === 'flip') {
        setFlipAnchor({ verse: anchor });
        return;
      }
      const el = document.getElementById(`v-${anchor}`);
      const offset = el ? el.getBoundingClientRect().top : 0;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const target = document.getElementById(`v-${anchor}`);
          if (target) window.scrollBy({ top: target.getBoundingClientRect().top - offset });
        });
      });
    },
    [audio, layout, preferredTrackByLang, preferredZhVoice, setPref, zhScript],
  );

  const handleChangeLayout = useCallback(
    (nextLayout: LayoutMode) => switchBibleView({ layout: nextLayout }),
    [switchBibleView],
  );

  const handleChangeScript = useCallback(
    (nextScript: ZhScript) => switchBibleView({ zhScript: nextScript }),
    [switchBibleView],
  );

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
  }, [chapterData, readingMode, focusMode]);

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

  // Load chapter data on book/chapter navigation
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setInterlinear(null);
    setCalvinCommentary(null);
    setCalvinLoading(false);
    setCalvinError(null);
    calvinReqKeyRef.current = '';
    setSelectedVerse(null);
    setInsightSheetTab(null);

    fetchChapter(bookId, chapter)
      .then((data) => {
        if (cancelled) return;
        setChapterData(data);
        setLoading(false);
        const pending = pendingCalvinJumpRef.current;
        if (pending && pending.bookId === data.book.id && pending.chapter === data.chapter) {
          pendingCalvinJumpRef.current = null;
          if (pending.level === 'book') {
            setInsightSheetTab('intro');
          } else if (pending.level === 'chapter') {
            setInsightSheetTab('calvin');
          } else if (pending.level === 'verse' && pending.verse != null) {
            const match = data.verses.find(
              (v) => pending.verse! >= v.verseStart && pending.verse! <= v.verseEnd,
            );
            if (match) {
              setSelectedVerse(match.verseStart);
              setPreferredVerseTab('calvin');
            } else {
              setInsightSheetTab('calvin');
            }
          }
        }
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

  // Apply explicit deep-link ?lang= override once on mount (e.g. YouTube English or Traditional links)
  useEffect(() => {
    if (initial.langParam === 'en') {
      setPref('uiLang', 'en');
    } else if (initial.langParam === 'zh-Hant') {
      setPref('zhScript', 'cmncbt');
    } else if (initial.langParam === 'zh-Hans') {
      setPref('zhScript', 'cmncbs');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.lang = uiLocale;
  }, [uiLocale]);

  useEffect(
    () => () => {
      if (chapterShareTimerRef.current) clearTimeout(chapterShareTimerRef.current);
    },
    [],
  );

  // Clean URL history sync (`/RUT/1`, `/JHN/3?v=16`) + browser Back/Forward support
  useEffect(() => {
    const nextPath = buildChapterPath({
      bookId,
      chapter,
      verse: highlightVerse,
      play: showDeepLinkPlayCta,
    });
    const currentPath = `${window.location.pathname}${window.location.search}`;
    const action = historyActionRef.current;
    historyActionRef.current = 'initial';

    if (action === 'push' && currentPath !== nextPath) {
      window.history.pushState({ bookId, chapter, verse: highlightVerse }, '', nextPath);
    } else if (action !== 'pop' && currentPath !== nextPath) {
      window.history.replaceState({ bookId, chapter, verse: highlightVerse }, '', nextPath);
    }

    if (!loading && chapterData && highlightVerse && readingMode !== 'flip') {
      const timer = setTimeout(() => {
        document.getElementById(`v-${highlightVerse}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [bookId, chapter, chapterData, highlightVerse, loading, readingMode, showDeepLinkPlayCta]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseAppUrl(window.location.pathname, window.location.search);
      historyActionRef.current = 'pop';
      if (parsed.bookId && parsed.chapter) {
        setBookId(parsed.bookId);
        setChapter(parsed.chapter);
        setHighlightVerse(parsed.verse);
      }
      if (parsed.institutesRef) {
        setInitialInstitutesRef(parsed.institutesRef);
        setPlansInitialView('institutes');
        setPlansOpen(true);
      } else if (parsed.planId && READING_PLANS.some((p) => p.id === parsed.planId)) {
        setInitialPlanId(parsed.planId);
        setPlansInitialView('plans');
        setPlansOpen(true);
      } else if (parsed.topicSlug) {
        setInitialTopicSlug(parsed.topicSlug);
        setPlansInitialView('topics');
        setPlansOpen(true);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
    setRecentChapters(
      recordRecentChapter({
        bookId: chapterData.book.id,
        chapter: chapterData.chapter,
        bookNameZh: zhName,
        bookNameEn: chapterData.book.name_en,
      }),
    );
    setVisitedList(markChapterVisited(chapterData.book.id, chapterData.chapter));
    document.title = `${zhName} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter} | 悦读圣经`;
    engineRef.current?.setChapterInfo({
      title: `${zhName} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter}`,
      album: `${zhName} (${chapterData.book.name_en}) · 悦读圣经`,
    });
  }, [chapterData, engineRef, zhScript]);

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

  const navigate = useCallback(
    (nextBookId: string, nextChapter: number, nextVerse?: number) => {
      audio.queueAutoPlay(null);
      historyActionRef.current = 'push';
      setShowDeepLinkPlayCta(false);
      setBookId(nextBookId);
      setChapter(nextChapter);
      setHighlightVerse(nextVerse ?? null);
    },
    [audio.queueAutoPlay],
  );

  /** The one chapter-navigation handler (header, footer, keyboard, flip edges). */
  const goToChapter = useCallback(
    (dir: ChapterDirection, flipEdge: 'start' | 'end' = 'start') => {
      const target = chapterDataRef.current?.navigation[dir];
      if (!target) return;
      setFlipInitialEdge(flipEdge);
      navigate(target.bookId, target.chapter);
    },
    [navigate],
  );

  const jumpToRef = useCallback(
    (b: string, c: number, vs?: number) => {
      setFlipInitialEdge('start');
      navigate(b, c, vs);
    },
    [navigate],
  );

  const handleRequestInterlinear = useCallback(() => {
    if (interlinear || interlinearLoading) return;
    setInterlinearLoading(true);
    fetchInterlinear(bookId, chapter)
      .then((res) => setInterlinear(res))
      .catch(() => {})
      .finally(() => setInterlinearLoading(false));
  }, [bookId, chapter, interlinear, interlinearLoading]);

  const handleRequestCalvin = useCallback(() => {
    if (!chapterDataRef.current?.hasCalvinCommentary) return;
    const reqKey = `${bookId}:${chapter}`;
    if (calvinCommentary && calvinCommentary.bookId === bookId && calvinCommentary.chapter === chapter) {
      return;
    }
    if (calvinLoading && calvinReqKeyRef.current === reqKey) return;
    calvinReqKeyRef.current = reqKey;
    setCalvinLoading(true);
    setCalvinError(null);
    fetchCalvinCommentary(bookId, chapter)
      .then((res) => {
        if (calvinReqKeyRef.current !== reqKey) return;
        setCalvinCommentary(res);
      })
      .catch((err) => {
        if (calvinReqKeyRef.current !== reqKey) return;
        setCalvinError(err instanceof Error ? err.message : '加载加尔文注释失败');
      })
      .finally(() => {
        if (calvinReqKeyRef.current === reqKey) setCalvinLoading(false);
      });
  }, [bookId, chapter, calvinCommentary, calvinLoading]);

  useEffect(() => {
    if (insightSheetTab === 'calvin') {
      handleRequestCalvin();
    }
  }, [insightSheetTab, handleRequestCalvin]);

  const playChapter = useCallback(
    (...args: Parameters<typeof audio.playChapter>) => {
      if (!chapterDataRef.current) return;
      setPlayerOpen(true);
      audio.playChapter(...args);
    },
    [audio.playChapter],
  );

  const handlePlayFromVerse = useCallback(
    (verseIdx: number) => {
      setPlayerOpen(true);
      audio.playFromVerse(verseIdx);
    },
    [audio.playFromVerse],
  );

  const handleJumpToCanticle = useCallback(
    (lang: 'zh' | 'en', startVerse: number) => {
      setPlayerOpen(true);
      audio.jumpToCanticle(lang, startVerse);
    },
    [audio.jumpToCanticle],
  );

  const togglePlaybackRef = useRef(audio.togglePlayback);
  togglePlaybackRef.current = () => {
    setPlayerOpen(true);
    audio.togglePlayback();
  };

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
      if (document.querySelector('dialog[open], [data-testid="presentation-mode"]')) return;
      try {
        if (document.querySelector('[popover]:popover-open')) return;
      } catch {
        // :popover-open unsupported
      }

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === '[') {
        goToChapter('prev');
      } else if (e.key === ']') {
        goToChapter('next');
      } else if (e.key.toLowerCase() === 'b') {
        setBooksOpen(true);
      } else if (e.key.toLowerCase() === 'p') {
        setPlansOpen(true);
      } else if (e.key.toLowerCase() === 'n') {
        setNotebookOpen(true);
      } else if (e.key.toLowerCase() === 'f') {
        setPref('readingMode', (prev) => (prev === 'flip' ? 'scroll' : 'flip'));
      } else if (
        e.key === ' ' &&
        target?.tagName !== 'BUTTON' &&
        target?.tagName !== 'A' &&
        !target?.id?.startsWith('v-')
      ) {
        e.preventDefault();
        togglePlaybackRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToChapter, setPref]);

  const handleTogglePlanDay = useCallback((planId: string, dayId: string) => {
    setPlanProgress((prev) => togglePlanDay(planId, dayId, prev));
  }, []);

  const handleOpenPlanChapter = useCallback(
    (targetBook: string, targetChapter: number, autoPlayStudio = false) => {
      if (autoPlayStudio) setPlayerOpen(true);
      if (targetBook === bookId && targetChapter === chapter) {
        if (autoPlayStudio) audio.playChapter('studio-zh', 0);
        return;
      }
      historyActionRef.current = 'push';
      setShowDeepLinkPlayCta(false);
      audio.queueAutoPlay(autoPlayStudio ? 'studio-zh' : null);
      setBookId(targetBook);
      setChapter(targetChapter);
      setHighlightVerse(null);
    },
    [audio.playChapter, audio.queueAutoPlay, bookId, chapter],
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

  const handleRefreshApp = useCallback(() => {
    setRefreshingApp(true);
    void refreshPwaApp();
  }, []);

  const matchingPlan = useMemo(
    () => (chapterData ? findMatchingPlanDay(chapterData.book.id, chapterData.chapter, planProgress) : null),
    [chapterData, planProgress],
  );

  const savedCount = Object.keys(studyEntries).length;

  const selectedVerseIndex = useMemo(() => {
    if (selectedVerse == null || !chapterData) return -1;
    return chapterData.verses.findIndex((v) => v.verseStart === selectedVerse);
  }, [chapterData, selectedVerse]);
  const selectedVerseObj =
    selectedVerseIndex >= 0 && chapterData ? chapterData.verses[selectedVerseIndex] : null;
  const selectedClarityNote = useMemo(() => {
    if (!selectedVerseObj || !chapterData) return undefined;
    return (chapterData.clarityNotes || []).find((n) => n.verse_start === selectedVerseObj.verseStart);
  }, [chapterData, selectedVerseObj]);

  const handleSelectVerse = useCallback((verseStart: number | null) => {
    setSelectedVerse(verseStart);
    if (verseStart != null) setInsightSheetTab(null);
  }, []);

  const canPrevVerse = selectedVerseIndex > 0;
  const canNextVerse =
    selectedVerseIndex >= 0 && chapterData ? selectedVerseIndex < chapterData.verses.length - 1 : false;

  const handleStepVerse = useCallback(
    (delta: -1 | 1) => {
      if (!chapterData || selectedVerseIndex < 0) return;
      const next = chapterData.verses[selectedVerseIndex + delta];
      if (!next) return;
      setSelectedVerse(next.verseStart);
      if (readingModeRef.current !== 'flip') {
        document.getElementById(`v-${next.verseStart}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    [chapterData, selectedVerseIndex],
  );

  const handleSearchJump = useCallback(
    (nextBookId: string, nextChapter: number, nextVerse?: number, opts?: SearchJumpOptions) => {
      const sameChapter = nextBookId === bookId && nextChapter === chapter && Boolean(chapterDataRef.current);
      if (opts?.openCalvin) {
        if (sameChapter) {
          const data = chapterDataRef.current!;
          if (opts.openCalvin === 'book') {
            setSelectedVerse(null);
            setInsightSheetTab('intro');
          } else if (opts.openCalvin === 'chapter') {
            setSelectedVerse(null);
            setInsightSheetTab('calvin');
          } else if (opts.openCalvin === 'verse' && nextVerse != null) {
            setInsightSheetTab(null);
            const match = data.verses.find((v) => nextVerse >= v.verseStart && nextVerse <= v.verseEnd);
            if (match) {
              setHighlightVerse(match.verseStart);
              setSelectedVerse(match.verseStart);
              setPreferredVerseTab('calvin');
            } else {
              setInsightSheetTab('calvin');
            }
          }
          return;
        }
        pendingCalvinJumpRef.current = {
          bookId: nextBookId,
          chapter: nextChapter,
          verse: nextVerse,
          level: opts.openCalvin,
        };
      } else {
        pendingCalvinJumpRef.current = null;
      }
      navigate(nextBookId, nextChapter, nextVerse);
    },
    [bookId, chapter, navigate],
  );

  const handleOpenInsightSheet = useCallback((tab: InsightSheetTab) => {
    setSelectedVerse(null);
    setInsightSheetTab((prev) => (prev === tab ? null : tab));
  }, []);

  const handleOpenInstitutes = useCallback((ref?: InstitutesRefTarget | null) => {
    setSelectedVerse(null);
    setInsightSheetTab(null);
    setSearchOpen(false);
    setInitialInstitutesRef(ref || null);
    setPlansInitialView('institutes');
    setPlansOpen(true);
  }, []);

  const handleSelectReadTab = useCallback(() => {
    setSearchOpen(false);
    setPlansOpen(false);
    setNotebookOpen(false);
    setBooksOpen(false);
    setSelectedVerse(null);
    setInsightSheetTab(null);
    if (readingModeRef.current !== 'flip') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const mobileActiveTab: MobileActiveTab = searchOpen
    ? 'search'
    : plansOpen
      ? 'plans'
      : notebookOpen
        ? 'notebook'
        : 'read';

  const hasAnySheetOpen = Boolean(selectedVerseObj || (insightSheetTab && chapterData));

  // Active audio verse ALWAYS takes priority over a jump highlight; selecting a verse never reflows/turns Flip pages.
  const activeFlipVerse = activeAudioVerse ?? highlightVerse;

  const handleDismissDramaBanner = useCallback(() => {
    setDramaBannerDismissed(true);
    try {
      sessionStorage.setItem('mbs-drama-banner-dismissed', '1');
    } catch {
      // ignore
    }
  }, []);

  const handlePlayStudioDrama = useCallback(() => {
    if (!chapterDataRef.current) return;
    const preferredTrackId =
      layout === 'en-only' && chapterDataRef.current.studioAudio?.en
        ? 'studio-en'
        : chapterDataRef.current.studioAudio?.zh
          ? 'studio-zh'
          : 'studio-en';
    setShowDeepLinkPlayCta(false);
    playChapter(preferredTrackId, 0);
  }, [layout, playChapter]);

  const handleOpenPresentation = useCallback(
    (autoPlayStudio = false) => {
      setSelectedVerse(null);
      setInsightSheetTab(null);
      setPresentationOpen(true);
      if (autoPlayStudio && chapterDataRef.current) {
        handlePlayStudioDrama();
      }
    },
    [handlePlayStudioDrama],
  );

  const handlePlayDeepLink = useCallback(() => {
    setShowDeepLinkPlayCta(false);
    const data = chapterDataRef.current;
    if (!data) return;
    if (highlightVerse) {
      const idx = data.verses.findIndex(
        (v) => highlightVerse >= v.verseStart && highlightVerse <= v.verseEnd,
      );
      if (idx >= 0) {
        handlePlayFromVerse(idx);
        return;
      }
    }
    playChapter();
  }, [handlePlayFromVerse, highlightVerse, playChapter]);

  const handleShareChapter = useCallback(async () => {
    if (!chapterDataRef.current || typeof window === 'undefined') return;
    const data = chapterDataRef.current;
    const hasStudio = Boolean(data.studioAudio?.zh || data.studioAudio?.en);
    const url = buildShareUrl(window.location.origin, {
      bookId: data.book.id,
      chapter: data.chapter,
      play: hasStudio,
      lang: uiLocale === 'en' ? 'en' : uiLocale === 'zh-Hant' ? 'zh-Hant' : null,
    });
    const title = hasStudio
      ? `${bookTitleZh} 第${data.chapter}章（含原声音乐剧）· ${bookTitleEn} ${data.chapter}`
      : `${bookTitleZh} 第${data.chapter}章 · ${bookTitleEn} ${data.chapter}`;
    const text = `【${title}】\n📖 ${uiCopy.brandName}：${url}`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch {
        // user dismissed or unsupported -> fall back to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setChapterShareCopied(true);
      if (chapterShareTimerRef.current) clearTimeout(chapterShareTimerRef.current);
      chapterShareTimerRef.current = setTimeout(() => setChapterShareCopied(false), 2200);
    } catch {
      // ignore
    }
  }, [bookTitleEn, bookTitleZh, uiCopy.brandName, uiLocale]);

  const handleRestoreBackup = useCallback(
    (restored: {
      studyEntries: Record<string, VerseStudyEntry>;
      planProgress: PlanProgressMap;
      visitedChapters: string[];
    }) => {
      saveStudyEntries(restored.studyEntries);
      savePlanProgress(restored.planProgress);
      saveVisitedChapters(restored.visitedChapters);
      setStudyEntries(restored.studyEntries);
      setPlanProgress(restored.planProgress);
      setVisitedList(restored.visitedChapters);
    },
    [],
  );

  const chapterHeaderBlock = chapterData ? (
    <ChapterView
      chapterData={chapterData}
      bookTitleZh={bookTitleZh}
      focusMode={focusMode}
      layout={layout}
      zhScript={zhScript}
      textFlow={textFlow}
      showVerseNumbers={showVerseNumbers}
      showHeadings={showHeadings}
      activeAudioVerse={activeAudioVerse}
      highlightVerse={highlightVerse}
      selectedVerse={selectedVerse}
      studyEntries={studyEntries}
      activeInsightSheet={insightSheetTab}
      matchingPlan={matchingPlan}
      uiCopy={uiCopy}
      dramaBannerDismissed={dramaBannerDismissed}
      deepLinkPlayVerse={highlightVerse}
      showDeepLinkPlayCta={showDeepLinkPlayCta}
      chapterShareCopied={chapterShareCopied}
      onPlayStudioDrama={handlePlayStudioDrama}
      onOpenPresentation={handleOpenPresentation}
      onPlayDeepLink={handlePlayDeepLink}
      onDismissDramaBanner={handleDismissDramaBanner}
      onDismissDeepLinkCta={() => setShowDeepLinkPlayCta(false)}
      onShareChapter={handleShareChapter}
      onOpenInsightSheet={handleOpenInsightSheet}
      onSelectVerse={handleSelectVerse}
      onTogglePlanDay={handleTogglePlanDay}
      onJumpToVerse={(v) => {
        setInsightSheetTab(null);
        setHighlightVerse(v);
        setSelectedVerse(v);
        if (readingMode !== 'flip') {
          document.getElementById(`v-${v}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }}
      onJumpToCanticle={handleJumpToCanticle}
    />
  ) : null;

  const isBookImmersive = readingMode === 'flip' && bookImmersive;

  return (
    <div
      id="top"
      className={`${zhScript === 'cmncbt' ? 'script-hant' : 'script-hans'} ${focusMode ? 'is-focus-mode' : ''} ${readingMode === 'flip' ? 'is-book-flip-mode' : ''} ${isBookImmersive ? 'is-book-immersive' : ''} ${showAudioBar ? 'has-audio-bar' : ''} ${hasAnySheetOpen ? 'has-sheet-open' : ''}`}
      data-focus-mode={focusMode ? 'true' : 'false'}
      data-zh-font={zhFont}
      data-en-font={enFont}
    >
      <HeaderBar
        bookTitleZh={bookTitleZh}
        bookTitleEn={bookTitleEn}
        chapter={chapter}
        focusMode={focusMode}
        showVerseNumbers={showVerseNumbers}
        showHeadings={showHeadings}
        audioOpen={showAudioBar}
        audioPlaying={isAudioPlaying}
        zhScript={zhScript}
        uiLang={uiLang}
        uiCopy={uiCopy}
        layout={layout}
        readingMode={readingMode}
        textFlow={textFlow}
        fontScale={fontScale}
        zhFont={zhFont}
        enFont={enFont}
        colorScheme={colorScheme}
        savedCount={savedCount}
        readProgress={readProgress}
        pwaState={pwaState}
        isAdmin={isAdmin}
        hasPrevChapter={Boolean(chapterData?.navigation.prev)}
        hasNextChapter={Boolean(chapterData?.navigation.next)}
        onPrevChapter={() => goToChapter('prev')}
        onNextChapter={() => goToChapter('next')}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenAbout={() => setAboutOpen(true)}
        onOpenPresentation={() => handleOpenPresentation(false)}
        onOpenBooks={() => setBooksOpen(true)}
        onOpenPlans={() => setPlansOpen(true)}
        onOpenNotebook={() => setNotebookOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        onChangeFocusMode={(next) => setPref('focusMode', next)}
        onChangeShowVerseNumbers={(next) => setPref('showVerseNumbers', next)}
        onChangeShowHeadings={(next) => setPref('showHeadings', next)}
        onToggleAudioBar={handleToggleAudioBar}
        onChangeScript={handleChangeScript}
        onChangeUiLang={(next) => setPref('uiLang', next)}
        onChangeLayout={handleChangeLayout}
        onChangeReadingMode={(m) => {
          if (m !== 'flip') setBookImmersive(false);
          setPref('readingMode', m);
        }}
        onChangeTextFlow={(f) => setPref('textFlow', f)}
        onChangeFontScale={(s) => setPref('fontScale', s)}
        onChangeZhFont={(f) => setPref('zhFont', f)}
        onChangeEnFont={(f) => setPref('enFont', f)}
        onChangeColorScheme={applyColorScheme}
        onOpenLexicon={() => setLexiconOpen(true)}
        isRefreshing={refreshingApp}
        onRefreshApp={handleRefreshApp}
      />

      <InstallBanner
        pwaState={pwaState}
        uiCopy={uiCopy}
        isRefreshing={refreshingApp}
        onInstall={handleInstallApp}
        onRefreshApp={handleRefreshApp}
      />

      <main className={`reader-stage layout-${layout} ${readingMode === 'flip' ? 'reader-stage-flip' : ''} ${hasAnySheetOpen ? 'has-sheet-open' : ''}`}>
        {loading && (
          <div role="status" aria-live="polite" className="chapter-loading">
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
            resetKey={`${chapterData.book.id}:${chapterData.chapter}`}
            anchorVerse={flipAnchor}
            layoutKey={`${focusMode}:${layout}:${zhScript}:${textFlow}:${fontScale}:${zhFont}:${enFont}:${showVerseNumbers}:${showHeadings}`}
            chapterTitleLabel={`${bookTitleZh} 第${chapterData.chapter}章 · ${chapterData.book.name_en} ${chapterData.chapter}`}
            layout={layout}
            fontScale={fontScale}
            initialEdge={flipInitialEdge}
            targetVerse={activeFlipVerse}
            targetVerseProgress={activeAudioVerse != null ? playerStatus.activeVerseProgress : 0}
            targetVerseAudioActive={activeAudioVerse != null}
            spokenLang={audio.activeTrack?.lang === 'en' ? 'en' : 'zh'}
            hasPrevChapter={Boolean(chapterData.navigation.prev)}
            hasNextChapter={Boolean(chapterData.navigation.next)}
            immersive={isBookImmersive}
            onPrevChapter={() => goToChapter('prev', 'end')}
            onNextChapter={() => goToChapter('next', 'start')}
            onToggleImmersive={() => setBookImmersive((prev) => !prev)}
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
                  <button type="button" className="nav-pill" onClick={() => goToChapter('prev')}>
                    ← {uiCopy.prevChapter}
                  </button>
                )}
              </div>
              <button type="button" className="nav-pill" onClick={() => setBooksOpen(true)}>
                {uiCopy.browseBooks} ({books.length || 66})
              </button>
              <div>
                {chapterData.navigation.next && (
                  <button type="button" className="nav-pill primary-pill" onClick={() => goToChapter('next')}>
                    {uiCopy.nextChapter} →
                  </button>
                )}
              </div>
            </nav>

            <footer className="attribution-footer">
              <strong>经文版权与开放授权声明 · Scripture Attributions:</strong>
              <br />
              • <strong>Biblica® 圣经当代译本™开放资源</strong>（简体 cmncbs © 1979–2022 / 繁體 cmncbt © 1979–2023 Biblica, Inc.）按{' '}
              <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">
                <strong>CC BY-SA 4.0</strong>
              </a>{' '}
              开放授权提供。“Biblica”为国际圣经协会注册商标，获授权使用。经文文字保持原貌，朗读正音仅于语音合成内部处理。
              <br />
              • <strong>Berean Standard Bible (BSB)</strong> &amp; Interlinear: Public Domain (CC0 2023,{' '}
              <a href="https://berean.bible" target="_blank" rel="noopener noreferrer">
                berean.bible
              </a>
              ) · <strong>新标点和合本 (CUV 1919)</strong>: Public Domain · <strong>Tyndale Open Study Notes</strong>: CC BY-SA 4.0 · <strong>John Calvin&apos;s Commentaries &amp; Institutes (1559 / Beveridge 1845)</strong>: Public Domain.
              <div className="attribution-footer-actions">
                <button
                  type="button"
                  className="nav-pill"
                  onClick={() => setAboutOpen(true)}
                  data-testid="footer-about-btn"
                >
                  ℹ {uiCopy.aboutAndLicenses}
                </button>
              </div>
            </footer>
          </>
        )}
      </main>

      <InsightSheet
        tab={insightSheetTab}
        data={chapterData}
        bookTitleZh={bookTitleZh}
        uiLocale={uiLocale}
        uiCopy={uiCopy}
        calvinCommentary={calvinCommentary}
        calvinLoading={calvinLoading}
        calvinError={calvinError}
        calvinViewMode={calvinViewMode}
        onChangeCalvinViewMode={(mode) => setPref('calvinView', mode)}
        onChangeTab={setInsightSheetTab}
        onJumpToVerse={(v) => {
          setInsightSheetTab(null);
          setHighlightVerse(v);
          setSelectedVerse(v);
          if (readingMode !== 'flip') {
            document.getElementById(`v-${v}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }}
        onJumpToRef={(b, c, v) => {
          setInsightSheetTab(null);
          jumpToRef(b, c, v);
        }}
        onOpenInstitutes={handleOpenInstitutes}
        onClose={() => setInsightSheetTab(null)}
      />

      <VerseSheet
        bookId={bookId}
        bookTitleZh={bookTitleZh}
        bookTitleEn={bookTitleEn}
        chapter={chapter}
        zhScript={zhScript}
        layout={layout}
        uiLocale={uiLocale}
        verse={selectedVerseObj}
        studyEntry={
          selectedVerseObj && chapterData
            ? studyEntries[makeVerseKey(chapterData.book.id, chapterData.chapter, selectedVerseObj.verseStart)]
            : undefined
        }
        clarityNote={selectedClarityNote}
        tyndaleNote={selectedVerseObj ? chapterData?.studyNotes.tyndale[String(selectedVerseObj.verseStart)] : undefined}
        tskNote={selectedVerseObj ? chapterData?.studyNotes.tsk[String(selectedVerseObj.verseStart)] : undefined}
        interlinearWords={selectedVerseObj ? interlinear?.verses[String(selectedVerseObj.verseStart)] : undefined}
        interlinearLoading={interlinearLoading}
        hasCalvinCommentary={Boolean(chapterData?.hasCalvinCommentary)}
        calvinCommentary={calvinCommentary}
        calvinLoading={calvinLoading}
        calvinError={calvinError}
        calvinViewMode={calvinViewMode}
        onChangeCalvinViewMode={(mode) => setPref('calvinView', mode)}
        institutesRefs={chapterData?.institutesRefs}
        onOpenInstitutes={handleOpenInstitutes}
        preferredOpenTab={preferredVerseTab}
        onConsumePreferredTab={() => setPreferredVerseTab(null)}
        canPrevVerse={canPrevVerse}
        canNextVerse={canNextVerse}
        onPrevVerse={() => handleStepVerse(-1)}
        onNextVerse={() => handleStepVerse(1)}
        uiCopy={uiCopy}
        onRequestInterlinear={handleRequestInterlinear}
        onRequestCalvin={handleRequestCalvin}
        onOpenFullCalvin={() => {
          setSelectedVerse(null);
          setInsightSheetTab('calvin');
        }}
        onPlayFromHere={() => {
          if (selectedVerseIndex >= 0) handlePlayFromVerse(selectedVerseIndex);
        }}
        onShareVerse={setShareVerse}
        onUpdateStudy={handleUpdateStudyEntry}
        onJumpToRef={jumpToRef}
        onClose={() => setSelectedVerse(null)}
      />

      {showAudioBar && (
        <AudioStudioBar
          status={playerStatus}
          tracks={audio.playableTracks}
          activeTrack={audio.activeTrack}
          totalVerses={chapterData?.verses.length || 0}
          playbackRate={playbackRate}
          autoAdvance={autoAdvance}
          sleepTimer={audio.sleepTimer}
          onSelectTrack={audio.selectTrack}
          onChangeRate={(r) => setPref('playbackRate', r)}
          onChangeAutoAdvance={(enabled) => setPref('autoAdvance', enabled)}
          onChangeSleepTimer={audio.changeSleepTimer}
          onPlayChapter={() => playChapter()}
          onTogglePause={() => engineRef.current?.togglePause()}
          onStop={handleStopAndHideAudio}
          onClose={handleStopAndHideAudio}
          onSkipSegment={(d) => engineRef.current?.skip(d)}
          onJumpSegment={(idx) => engineRef.current?.jumpToSegment(idx)}
          onSeekTime={audio.seekTo}
          onSeekRelative={(d) => engineRef.current?.seekRelative(d)}
          onOpenPresentation={() => handleOpenPresentation(false)}
        />
      )}

      <MobileTabBar
        activeTab={mobileActiveTab}
        savedCount={savedCount}
        uiCopy={uiCopy}
        hidden={isBookImmersive}
        onSelectRead={handleSelectReadTab}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenPlans={() => setPlansOpen(true)}
        onOpenNotebook={() => setNotebookOpen(true)}
      />

      <BookDrawer
        open={booksOpen}
        books={books}
        currentBookId={bookId}
        currentChapter={chapter}
        zhScript={zhScript}
        recentChapters={recentChapters}
        visitedChapters={visitedChaptersSet}
        onSelect={(b, c) => navigate(b, c)}
        onClose={() => setBooksOpen(false)}
      />

      <ReadingPlansModal
        open={plansOpen}
        initialPlanId={initialPlanId}
        initialTopicSlug={initialTopicSlug}
        initialInstitutesRef={initialInstitutesRef}
        initialView={plansInitialView}
        books={books}
        visitedChapters={visitedChaptersSet}
        zhScript={zhScript}
        uiLocale={uiLocale}
        progress={planProgress}
        uiCopy={uiCopy}
        onToggleDay={handleTogglePlanDay}
        onOpenChapter={handleOpenPlanChapter}
        onOpenTopicPassage={(b, c, v, openCalvinLevel) => {
          handleSearchJump(b, c, v, openCalvinLevel ? { openCalvin: openCalvinLevel } : undefined);
        }}
        onClose={() => {
          setPlansOpen(false);
          setPlansInitialView(null);
        }}
      />

      <StudyNotebookModal
        open={notebookOpen}
        entries={studyEntries}
        planProgress={planProgress}
        visitedChapters={visitedList}
        isStandalone={pwaState.isStandalone}
        uiCopy={uiCopy}
        onJump={(b, c, v) => navigate(b, c, v)}
        onDelete={handleDeleteStudyEntry}
        onRestoreBackup={handleRestoreBackup}
        onClose={() => setNotebookOpen(false)}
      />

      <SearchModal
        open={searchOpen}
        zhScript={zhScript}
        uiCopy={uiCopy}
        onJump={handleSearchJump}
        onOpenTopic={(slug) => {
          setSearchOpen(false);
          setInitialTopicSlug(slug || null);
          setPlansInitialView('topics');
          setPlansOpen(true);
        }}
        onOpenInstitutes={handleOpenInstitutes}
        onClose={() => setSearchOpen(false)}
      />

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <AboutModal
        open={aboutOpen}
        uiCopy={uiCopy}
        updateAvailable={pwaState.updateAvailable}
        isRefreshing={refreshingApp}
        onRefreshApp={handleRefreshApp}
        onClose={() => setAboutOpen(false)}
      />

      <PronunciationModal open={lexiconOpen} onClose={() => setLexiconOpen(false)} />

      <ShareCardModal
        verse={shareVerse}
        chapterVerses={chapterData?.verses || []}
        bookId={bookId}
        bookNameZh={bookTitleZh}
        bookNameEn={bookTitleEn}
        chapter={chapter}
        zhScript={zhScript}
        uiLocale={uiLocale}
        uiCopy={uiCopy}
        onClose={() => setShareVerse(null)}
      />

      <PresentationMode
        open={presentationOpen}
        chapterData={chapterData}
        bookTitleZh={bookTitleZh}
        zhScript={zhScript}
        layout={layout}
        showVerseNumbers={showVerseNumbers}
        showHeadings={showHeadings}
        uiCopy={uiCopy}
        audioStatus={playerStatus}
        tracks={audio.playableTracks}
        activeTrack={audio.activeTrack}
        playbackRate={playbackRate}
        hasPrevChapter={Boolean(chapterData?.navigation.prev)}
        hasNextChapter={Boolean(chapterData?.navigation.next)}
        onChangeLayout={handleChangeLayout}
        onSelectTrack={audio.selectTrack}
        onChangeRate={(r) => setPref('playbackRate', r)}
        onPlayChapter={() => playChapter()}
        onPlayFromVerse={handlePlayFromVerse}
        onTogglePause={() => engineRef.current?.togglePause()}
        onSkipSegment={(d) => engineRef.current?.skip(d)}
        onSeekTime={audio.seekTo}
        onSeekRelative={(d) => engineRef.current?.seekRelative(d)}
        onJumpToCanticle={handleJumpToCanticle}
        onPrevChapter={() => goToChapter('prev')}
        onNextChapter={() => goToChapter('next')}
        onClose={() => setPresentationOpen(false)}
      />
    </div>
  );
}
