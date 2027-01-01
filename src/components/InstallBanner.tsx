import { useState } from 'react';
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
  onInstall: () => void;
}

/** One-time, dismissible install suggestion (replaces the always-present PWA block in Settings). */
export function InstallBanner({ pwaState, onInstall }: InstallBannerProps) {
  const [dismissed, setDismissed] = useState(readDismissed);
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
          ? '把现代读经室安装到主屏幕，离线也能读经。'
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
