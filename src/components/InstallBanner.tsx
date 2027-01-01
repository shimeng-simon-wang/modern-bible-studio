import { useState } from 'react';
import type { UiCopy } from '../lib/i18n';
import type { PwaState } from '../lib/pwa';

const DISMISS_KEY = 'mbs-install-dismissed';

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

interface InstallBannerProps {
  pwaState: PwaState;
  uiCopy: UiCopy;
  isRefreshing?: boolean;
  onInstall: () => void;
  onRefreshApp: () => void;
}

/**
 * Displays a dismissible "New version ready" refresh banner whenever a Service Worker
 * update is available (critical in standalone PWA mode where no browser reload button exists),
 * or a one-time dismissible install suggestion when running in a regular browser tab.
 */
export function InstallBanner({
  pwaState,
  uiCopy,
  isRefreshing = false,
  onInstall,
  onRefreshApp,
}: InstallBannerProps) {
  const [dismissed, setDismissed] = useState(readDismissed);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  if (pwaState.updateAvailable && !updateDismissed) {
    return (
      <div
        className="install-banner pwa-update-banner"
        role="status"
        aria-live="polite"
        data-testid="pwa-update-banner"
      >
        <span className="install-banner-text">✨ {uiCopy.updateAvailableBanner}</span>
        <button
          type="button"
          className="nav-pill primary-pill"
          onClick={onRefreshApp}
          disabled={isRefreshing}
          data-testid="pwa-update-reload-btn"
        >
          {isRefreshing ? uiCopy.refreshingApp : uiCopy.updateNowBtn}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setUpdateDismissed(true)}
          aria-label="Dismiss update banner"
          data-testid="pwa-update-dismiss-btn"
        >
          ✕
        </button>
      </div>
    );
  }

  if (dismissed || pwaState.isStandalone || (!pwaState.canInstall && !pwaState.isIosSafari)) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
  };

  return (
    <div className="install-banner" role="region" aria-label="安装应用" data-testid="install-banner">
      <span className="install-banner-text">
        {pwaState.canInstall
          ? '把悦读圣经安装到主屏幕，离线也能读经。'
          : '在 Safari 点“分享”→“添加到主屏幕”，离线也能读经。'}
      </span>
      {pwaState.canInstall && (
        <button
          type="button"
          className="nav-pill primary-pill"
          onClick={() => {
            onInstall();
            dismiss();
          }}
          data-testid="pwa-install-btn"
        >
          安装
        </button>
      )}
      <button type="button" className="icon-btn" onClick={dismiss} aria-label="不再提示" data-testid="install-dismiss-btn">
        ✕
      </button>
    </div>
  );
}
