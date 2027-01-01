import { useCallback, useEffect, useRef, useState } from 'react';
import { loadReaderPrefs, saveReaderPrefs, type ReaderPrefs } from '../lib/readerPrefs';

type Updater<T> = T | ((prev: T) => T);

/**
 * One state object for every persisted reader preference, saved (debounced) to
 * `mbs-reader-prefs-v2` and flushed on page hide so a quick reload never loses a change.
 */
export function useReaderPrefs() {
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => loadReaderPrefs());
  const latestRef = useRef(prefs);
  latestRef.current = prefs;
  const dirtyRef = useRef(false);

  const setPref = useCallback(<K extends keyof ReaderPrefs>(key: K, value: Updater<ReaderPrefs[K]>) => {
    setPrefs((prev) => {
      const nextValue =
        typeof value === 'function' ? (value as (p: ReaderPrefs[K]) => ReaderPrefs[K])(prev[key]) : value;
      if (Object.is(prev[key], nextValue)) return prev;
      return { ...prev, [key]: nextValue };
    });
  }, []);

  const patchPrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const isFirstRef = useRef(true);
  useEffect(() => {
    if (isFirstRef.current) {
      isFirstRef.current = false;
      // Persist once on mount so a v1 → v2 migration is written immediately.
      saveReaderPrefs(prefs);
      return;
    }
    dirtyRef.current = true;
    const timer = setTimeout(() => {
      dirtyRef.current = false;
      saveReaderPrefs(latestRef.current);
    }, 120);
    return () => clearTimeout(timer);
  }, [prefs]);

  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      saveReaderPrefs(latestRef.current);
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, []);

  return { prefs, setPref, patchPrefs };
}
