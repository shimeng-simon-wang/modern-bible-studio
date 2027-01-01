/**
 * Cross-browser PWA registration, standard beforeinstallprompt handling,
 * iOS Add-to-Home-Screen detection, and online/offline connectivity tracking.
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
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let swRegistered = false;
const listeners = new Set<(state: PwaState) => void>();
let initialized = false;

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
  };
}

function notify() {
  const snapshot = getPwaState();
  for (const fn of listeners) {
    fn(snapshot);
  }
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
    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then(() => {
          swRegistered = true;
          notify();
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
