#!/usr/bin/env node
/**
 * Headless Chromium E2E browser test suite via playwright-core.
 * Launches the real Express server serving built dist/, opens Chrome, and verifies:
 *  - Side-by-side cmncbs + BSB rendering with zero console/page errors
 *  - Simplified (cmncbs) <-> Traditional (cmncbt) script toggle
 *  - Inline CUV cross-reference peek + 3-Column CUV comparison mode + Berean Interlinear
 *  - Curated Book Intro, Chapter Brief, and Modern Clarity Spotlight cards (including newly curated books like Genesis)
 *  - CUV-to-Modern bridge search ("必不致缺乏" -> Psalm 23) + dynamic document.title updates
 *  - Featured 8-book Book Drawer tab & full 66-book navigation
 *  - Audio Studio Bar: Voice Design selector (`voice_lce9ffuevaxv`), Preview Voice button,
 *    Dramatized Cast mode (`dramatic`), Sleep Timer countdown, Auto-Advance switch, and Media Session readiness
 *  - Pronunciation Lexicon modal & Bilingual Share Card modal
 *  - Light/Dark theme switcher via <meta name="color-scheme">
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { createApp } from '../server/index.mjs';

function resolveChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function main() {
  const { app, store } = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const executablePath = resolveChromeExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Load default Ruth 1
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="chapter-heading"]');
    const heading = await page.textContent('[data-testid="chapter-heading"]');
    assert.ok(heading.includes('路得记') && heading.includes('1'), `Unexpected heading: ${heading}`);
    const ruthTitle = await page.title();
    assert.ok(ruthTitle.includes('路得记') && ruthTitle.includes('Ruth 1'), `Unexpected page title: ${ruthTitle}`);

    // Verify cmncbs + BSB both visible side-by-side on Ruth 1:16
    const v16Text = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Text.includes('不要逼我撇你而去'), 'cmncbs text missing');
    assert.ok(v16Text.includes('wherever you go'), 'BSB text missing');

    // Verify Curated Chapter Brief & Modern Clarity Spotlight rendered
    await page.waitForSelector('[data-testid="chapter-brief-details"]');
    const clarityCount = await page.locator('[data-testid="clarity-card"]').count();
    assert.ok(clarityCount >= 1, 'Expected at least 1 Modern Clarity Spotlight card on Ruth 1');

    // 2. Toggle Simplified (cmncbs) -> Traditional (cmncbt)
    await page.click('[data-testid="script-toggle-btn"]');
    const v16Hant = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Hant.includes('路得說'), 'Expected Traditional Chinese cmncbt after script toggle');
    await page.click('[data-testid="script-toggle-btn"]');

    // 3. Inline CUV cross-reference peek + 3-Column mode + Berean Interlinear
    await page.click('[data-testid="peek-cuv-16"]');
    const cuvDrawer = await page.textContent('[data-testid="cuv-drawer-16"]');
    assert.ok(cuvDrawer.includes('不要催我回去'), 'Expected CUV 1919 cross-reference drawer');

    await page.click('[data-testid="cuv-col-toggle-btn"]');
    await page.waitForSelector('[data-testid="cuv-col-16"]');
    await page.click('[data-testid="cuv-col-toggle-btn"]');

    await page.click('[data-testid="interlinear-btn-2"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="interlinear-drawer-2"]')?.textContent?.includes('H5281'),
    );

    // 4. Open Book Intro <details>
    await page.click('[data-testid="book-intro-details"] summary');
    const bookIntroText = await page.textContent('[data-testid="book-intro-details"]');
    assert.ok(bookIntroText.includes('核心信息') || bookIntroText.includes('Big Idea'));

    // 5. Audio Studio Bar: Voice Design selector, Preview Voice button, Dramatic Cast, Sleep Timer, Auto-Advance, Media Session
    await page.waitForSelector('[data-testid="audio-voice-select"]');
    const voiceOptionValues = await page
      .locator('[data-testid="audio-voice-select"] option')
      .evaluateAll((els) => els.map((e) => e.getAttribute('value')));
    assert.ok(voiceOptionValues.includes('voice_lce9ffuevaxv'), 'Voice Design narrator voice_lce9ffuevaxv should be selectable');
    assert.ok(voiceOptionValues.includes('Sulafat'), 'Prebuilt Sulafat voice should be selectable');
    await page.waitForSelector('[data-testid="voice-preview-btn"]');

    // Verify Studio Musical Audio-Drama buttons & clickable canticle jump chips on Ruth 1
    await page.waitForSelector('[data-testid="play-studio-zh-btn"]');
    await page.waitForSelector('[data-testid="play-studio-en-btn"]');
    const ruthCanticles = await page.textContent('[data-testid="studio-canticles-row"]');
    assert.ok(ruthCanticles.includes('你往哪里去'), `Expected Ruth 1 canticle badge, got: ${ruthCanticles}`);
    await page.waitForSelector('[data-testid="canticle-jump-btn-0"]');

    // Switch to Studio Musical Drama mode and verify singing badge + interactive range scrubber + duration timer
    await page.selectOption('[data-testid="audio-mode-select"]', 'studio-zh');
    await page.waitForSelector('[data-testid="studio-audio-badge"]');
    const studioBadgeText = await page.textContent('[data-testid="studio-audio-badge"]');
    assert.ok(studioBadgeText.includes('含配乐吟唱'), `Unexpected studio badge: ${studioBadgeText}`);
    await page.waitForSelector('[data-testid="audio-scrubber"]');
    const durationText = await page.textContent('[data-testid="audio-time-duration"]');
    assert.ok(/^\d+:\d{2}$/.test((durationText || '').trim()), `Expected mm:ss duration readout, got: ${durationText}`);
    await page.selectOption('[data-testid="audio-mode-select"]', 'zh');

    // Switch to Dramatized Cast mode on Ruth 1 and verify multi-voice cast status
    await page.selectOption('[data-testid="audio-mode-select"]', 'dramatic');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="audio-studio-bar"]')?.textContent?.includes('声部'),
    );
    await page.selectOption('[data-testid="audio-mode-select"]', 'zh');

    // Test Sleep Timer (15m countdown & chapter end)
    await page.selectOption('[data-testid="sleep-timer-select"]', '15m');
    await page.waitForSelector('[data-testid="sleep-timer-badge"]');
    const timerText15 = await page.textContent('[data-testid="sleep-timer-badge"]');
    assert.ok(/\d+:\d{2}/.test(timerText15 || ''), `Expected mm:ss countdown badge, got ${timerText15}`);

    await page.selectOption('[data-testid="sleep-timer-select"]', 'chapter');
    const timerTextCh = await page.textContent('[data-testid="sleep-timer-badge"]');
    assert.ok((timerTextCh || '').includes('本章后停'), `Expected end-of-chapter badge, got ${timerTextCh}`);
    await page.selectOption('[data-testid="sleep-timer-select"]', 'off');

    // Test Auto-Advance switch persists to localStorage
    await page.check('[data-testid="auto-advance-toggle"]');
    const storedAuto = await page.evaluate(() => localStorage.getItem('mbs-auto-advance'));
    assert.equal(storedAuto, 'true', 'Auto-advance preference should persist to localStorage');
    await page.uncheck('[data-testid="auto-advance-toggle"]');

    // Verify Media Session API support present in Chromium with no errors
    const hasMediaSession = await page.evaluate(() => 'mediaSession' in navigator);
    assert.equal(hasMediaSession, true, 'Expected navigator.mediaSession in Chromium');

    // 6. Open Search Modal, test CUV bridge ("必不致缺乏") -> jump to Psalm 23!
    await page.click('[data-testid="search-btn"]');
    await page.waitForSelector('[data-testid="search-input"]');
    await page.fill('[data-testid="search-input"]', '必不致缺乏');
    await page.click('[data-testid="search-submit-btn"]');
    await page.waitForSelector('[data-testid="search-hit-PSA-23-1"]');
    const bridgeCount = await page.locator('[data-testid="cuv-bridge-badge"]').count();
    assert.ok(bridgeCount >= 1, 'Expected CUV-to-Modern bridge badge on Psalm 23 hit');
    await page.click('[data-testid="search-hit-PSA-23-1"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('诗篇'),
    );
    const ps23Text = await page.textContent('[data-testid="verse-row-1"]');
    assert.ok(ps23Text.includes('一无所缺'), 'Expected cmncbs Psalm 23:1 after CUV jump');

    // 7. Test Book Drawer Featured 8-book tab: verify Studio Audio badges on Ruth & Luke + chapter ♪ indicators
    await page.click('[data-testid="book-picker-btn"]');
    await page.waitForSelector('[data-testid="tab-featured-books"]');
    await page.waitForSelector('[data-testid="book-studio-badge-RUT"]');
    await page.waitForSelector('[data-testid="book-studio-badge-LUK"]');
    await page.click('[data-testid="book-tile-LUK"]');
    await page.waitForSelector('[data-testid="chapter-studio-legend"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-1"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-9"]');
    assert.equal(await page.locator('[data-testid="chapter-studio-dot-LUK-10"]').count(), 0);
    await page.click('[data-testid="chapter-btn-LUK-1"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('路加福音'),
    );
    await page.waitForSelector('[data-testid="play-studio-zh-btn"]');
    const lukCanticles = await page.textContent('[data-testid="studio-canticles-row"]');
    assert.ok(lukCanticles.includes('尊主颂') && lukCanticles.includes('撒迦利亚颂'), `Unexpected Luke 1 canticles: ${lukCanticles}`);
    assert.equal(await page.locator('[data-testid^="canticle-jump-btn-"]').count(), 2);

    await page.click('[data-testid="book-picker-btn"]');
    await page.waitForSelector('[data-testid="book-tile-GEN"]');
    await page.click('[data-testid="book-tile-GEN"]');
    await page.click('[data-testid="chapter-btn-GEN-1"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('创世记'),
    );
    await page.waitForSelector('[data-testid="chapter-brief-details"]');
    const genClarityCount = await page.locator('[data-testid="clarity-card"]').count();
    assert.ok(genClarityCount >= 1, 'Expected curated Modern Clarity Spotlight cards on Genesis 1');
    assert.equal(await page.locator('[data-testid="play-studio-zh-btn"]').count(), 0, 'Genesis 1 should not show studio drama button');

    // 8. Test Pronunciation Lexicon modal
    await page.click('[data-testid="audio-lexicon-btn"]');
    await page.waitForSelector('[data-testid="lexicon-entry-拿俄米"]');
    await page.keyboard.press('Escape');

    // 9. Test Bilingual Share Card modal
    await page.click('[data-testid="share-verse-1"]');
    await page.waitForSelector('[data-testid="share-card-dialog"][open]');
    await page.keyboard.press('Escape');

    // 10. Test Dark Mode toggle updates <meta name="color-scheme">
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="theme-dark-btn"]');
    const scheme = await page.getAttribute('meta[name="color-scheme"]', 'content');
    assert.equal(scheme, 'dark', 'Expected meta color-scheme=dark');

    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log('E2E headless browser suite PASSED (10 end-to-end checks, 0 errors).');
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    store.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
