/**
 * Cross-browser PWA registration, standard beforeinstallprompt handling,
 * iOS Add-to-Home-Screen detection, online/offline connectivity tracking,
 * background Service Worker update detection, and safe standalone PWA refresh.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaState {
  canInstall: boolean;
  isStandalone: boolean;
  isIosSafari: boolean;
  isOnline: boolean;
  swRegistered: boolean;
  updateAvailable: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let swRegistered = false;
let updateAvailable = false;
const listeners = new Set<(state: PwaState) => void>();
let initialized = false;
let lastUpdateCheckMs = 0;

const UPDATE_CHECK_COOLDOWN_MS = 3 * 60 * 1000;

export function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const navStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return Boolean(mq || navStandalone);
}

export function detectIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // iPadOS 13+ reports a desktop "Macintosh" UA; detect it via touch support
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const isWebkit = /WebKit/i.test(ua);
  const isNotCriOS = !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isWebkit && isNotCriOS;
}

export function getPwaState(): PwaState {
  return {
    canInstall: Boolean(deferredPrompt) && !detectStandalone(),
    isStandalone: detectStandalone(),
    isIosSafari: detectIosSafari() && !detectStandalone(),
    isOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
    swRegistered,
    updateAvailable,
  };
}

function notify() {
  const snapshot = getPwaState();
  for (const fn of listeners) {
    fn(snapshot);
  }
}

export function markPwaUpdateAvailable(): void {
  if (updateAvailable) return;
  updateAvailable = true;
  notify();
}

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });

  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);

  const isProd = Boolean((import.meta as ImportMeta & { env?: { PROD?: boolean } }).env?.PROD);
  if ('serviceWorker' in navigator && isProd) {
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) {
        markPwaUpdateAvailable();
      }
    });

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          swRegistered = true;
          lastUpdateCheckMs = Date.now();
          if (reg.waiting && hadController) {
            markPwaUpdateAvailable();
          }
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                markPwaUpdateAvailable();
              }
            });
          });
          notify();

          // Check for new deployments when an installed PWA resumes from the background
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            if (!navigator.onLine) return;
            const now = Date.now();
            if (now - lastUpdateCheckMs < UPDATE_CHECK_COOLDOWN_MS) return;
            lastUpdateCheckMs = now;
            reg.update().catch(() => {});
          });
        })
        .catch(() => {
          // Graceful no-op when SW cannot register (e.g. private browsing restrictions)
        });
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }
}

export function subscribePwaState(listener: (state: PwaState) => void): () => void {
  listeners.add(listener);
  listener(getPwaState());
  return () => {
    listeners.delete(listener);
  };
}

export async function triggerInstallPrompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  notify();
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    notify();
    return outcome;
  } catch {
    notify();
    return 'dismissed';
  }
}

export interface RefreshPwaDeps {
  isOnline?: boolean;
  getRegistration?: () => Promise<{
    waiting?: { postMessage: (msg: unknown) => void } | null;
    update: () => Promise<unknown>;
  } | undefined>;
  cacheStorage?: {
    keys: () => Promise<string[]>;
    delete: (key: string) => Promise<boolean>;
  } | null;
  reload?: () => void;
  updateTimeoutMs?: number;
}

/**
 * Forces a clean app refresh in standalone PWA mode (where no browser reload button exists):
 *  1. Checks for a newer Service Worker and activates any waiting worker.
 *  2. When online, clears only `mbs-shell-*` and `mbs-api-*` caches so fresh HTML/JS/CSS load immediately
 *     (never touches `localStorage` — notes, highlights, plans, and progress remain 100% intact;
 *     when offline, preserves offline caches so offline reading never breaks).
 *  3. Reloads the current chapter URL cleanly.
 */
export async function refreshPwaApp(deps: RefreshPwaDeps = {}): Promise<void> {
  const isOnline =
    deps.isOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine);
  const timeoutMs = deps.updateTimeoutMs ?? 2500;
  const getRegistration =
    deps.getRegistration ??
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? () => navigator.serviceWorker.getRegistration()
      : null);
  const cacheStorage =
    deps.cacheStorage !== undefined
      ? deps.cacheStorage
      : typeof window !== 'undefined' && 'caches' in window
        ? window.caches
        : null;
  const reload =
    deps.reload ??
    (typeof window !== 'undefined' ? () => window.location.reload() : () => {});

  try {
    if (getRegistration && isOnline) {
      const reg = await getRegistration();
      if (reg) {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        await Promise.race([
          reg.update().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
        ]);
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    }

    if (isOnline && cacheStorage) {
      const keys = await cacheStorage.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('mbs-shell-') || k.startsWith('mbs-api-'))
          .map((k) => cacheStorage.delete(k)),
      );
    }
  } catch {
    // Best-effort cache/SW refresh; always finish by reloading cleanly
  }

  reload();
}
