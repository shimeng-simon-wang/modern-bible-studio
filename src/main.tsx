import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './App';
import { initPwa } from './lib/pwa';

initPwa();

/**
 * Load optional web fonts strictly off the critical render path so slow or restricted networks
 * (e.g., where fonts.googleapis.com is unreachable) render instantaneously with native OS fonts.
 */
function loadOptionalWebFonts() {
  if (typeof document === 'undefined' || document.getElementById('mbs-webfonts')) return;
  const link = document.createElement('link');
  link.id = 'mbs-webfonts';
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Noto+Serif+SC:wght@400;600;700&family=Noto+Serif+TC:wght@400;600;700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&display=swap';
  link.media = 'print';
  link.addEventListener('load', () => {
    link.media = 'all';
  });
  document.head.appendChild(link);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (typeof window !== 'undefined') {
  const schedule = window.requestIdleCallback || ((cb: () => void) => window.setTimeout(cb, 120));
  schedule(() => loadOptionalWebFonts());
}
