import { useId } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import type { UiCopy } from '../lib/i18n';

interface AboutModalProps {
  open: boolean;
  uiCopy: UiCopy;
  updateAvailable?: boolean;
  isRefreshing?: boolean;
  onRefreshApp?: () => void;
  onClose: () => void;
}

export function AboutModal({
  open,
  uiCopy,
  updateAvailable = false,
  isRefreshing = false,
  onRefreshApp,
  onClose,
}: AboutModalProps) {
  const titleId = useId();
  const { dialogProps } = useModalDialog(open, onClose);

  return (
    <dialog aria-labelledby={titleId} {...dialogProps} data-testid="about-dialog">
      <div className="modal-header">
        <div className="about-header-lockup">
          <img src="/icon.svg" alt="" width={36} height={36} className="about-logo-img" />
          <div>
            <h2 id={titleId}>{uiCopy.aboutTitle}</h2>
            <div className="about-subtitle">{uiCopy.aboutSubtitle}</div>
          </div>
        </div>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close about dialog">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body about-modal-body">
        <p className="about-lead">{uiCopy.aboutMission}</p>

        <section className="about-card">
          <h3>🔒 {uiCopy.aboutPrivacyTitle}</h3>
          <p>{uiCopy.aboutPrivacyBody}</p>
        </section>

        <section className="about-card">
          <h3>📜 {uiCopy.aboutLicensesTitle}</h3>
          <ul className="about-license-list">
            <li>
              <strong>Biblica® 圣经当代译本™开放资源</strong>（简体 cmncbs © 1979–2022 / 繁體 cmncbt © 1979–2023 Biblica, Inc.）—{' '}
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noopener noreferrer"
              >
                CC BY-SA 4.0
              </a>
              。“Biblica” 为国际圣经协会注册商标，获授权使用。
            </li>
            <li>
              <strong>Berean Standard Bible (BSB)</strong> &amp; Interlinear —{' '}
              <a href="https://berean.bible" target="_blank" rel="noopener noreferrer">
                Public Domain (CC0 1.0)
              </a>
              ，含免费人声朗读（Bob Souer）。
            </li>
            <li>
              <strong>新标点和合本 (CUV 1919)</strong> &amp; <strong>Treasury of Scripture Knowledge (TSK)</strong> — Public Domain。
            </li>
            <li>
              <strong>Tyndale Open Study Notes</strong> —{' '}
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noopener noreferrer"
              >
                CC BY-SA 4.0
              </a>{' '}
              (via{' '}
              <a href="https://bible.helloao.org" target="_blank" rel="noopener noreferrer">
                Free Use Bible API
              </a>
              ).
            </li>
            <li>
              <strong>John Calvin&apos;s Collected Commentaries · 加尔文圣经注释</strong> (Calvin Translation Society, 1844–1856, 48 books) — Public Domain (via CrossWire / Free Use Bible API).
            </li>
            <li>
              <strong>应用源代码 · Application Source</strong> — MIT License (Open Source)。
            </li>
          </ul>
        </section>

        <section className="about-card about-feedback-row">
          <div>
            <h3>💬 {uiCopy.aboutFeedbackTitle}</h3>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
              发现多音字读错、译文排版瑕疵或有功能建议？欢迎随时告诉我们。
            </p>
          </div>
          <div className="about-feedback-actions">
            {onRefreshApp && (
              <button
                type="button"
                className={`nav-pill ${updateAvailable ? 'primary-pill' : ''}`}
                disabled={isRefreshing}
                onClick={onRefreshApp}
                data-testid="about-refresh-app-btn"
              >
                {isRefreshing
                  ? `⏳ ${uiCopy.refreshingApp}`
                  : updateAvailable
                    ? `✨ ${uiCopy.updateNowBtn}`
                    : `🔄 ${uiCopy.refreshApp}`}
              </button>
            )}
            <a
              href="https://github.com/shimeng-simon-wang/modern-bible-studio/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="nav-pill primary-pill"
              data-testid="about-feedback-link"
            >
              {uiCopy.aboutFeedbackBtn}
            </a>
          </div>
        </section>
      </div>
    </dialog>
  );
}
