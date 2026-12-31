#!/usr/bin/env node
/**
 * Headless Chromium E2E browser test suite via playwright-core.
 * Launches the real Express server serving built dist/, opens Chrome, and verifies:
 *  - Side-by-side cmncbs + BSB rendering with zero console/page errors
 *  - Simplified (cmncbs) <-> Traditional (cmncbt) script toggle
 *  - Inline CUV cross-reference peek + 3-Column CUV comparison mode
 *  - Curated Book Intro, Chapter Brief, and Modern Clarity Spotlight cards
 *  - CUV-to-Modern bridge search ("必不致缺乏" -> Psalm 23)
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

    // Verify cmncbs + BSB both visible side-by-side on Ruth 1:16
    const v16Text = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Text.includes('不要逼我撇你而去'), 'cmncbs text missing');
    assert.ok(v16Text.includes('wherever you go'), 'BSB text missing');

    // Verify Pilot Chapter Brief & Modern Clarity Spotlight rendered
    await page.waitForSelector('[data-testid="chapter-brief-details"]');
    const clarityCount = await page.locator('[data-testid="clarity-card"]').count();
    assert.ok(clarityCount >= 1, 'Expected at least 1 Modern Clarity Spotlight card on Ruth 1');

    // 2. Toggle Simplified (cmncbs) -> Traditional (cmncbt)
    await page.click('[data-testid="script-toggle-btn"]');
    const v16Hant = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Hant.includes('路得說'), 'Expected Traditional Chinese cmncbt after script toggle');
    await page.click('[data-testid="script-toggle-btn"]'); // back to Simplified

    // 3. Inline CUV cross-reference peek + 3-Column mode
    await page.click('[data-testid="peek-cuv-16"]');
    const cuvDrawer = await page.textContent('[data-testid="cuv-drawer-16"]');
    assert.ok(cuvDrawer.includes('不要催我回去'), 'Expected CUV 1919 cross-reference drawer');

    await page.click('[data-testid="cuv-col-toggle-btn"]');
    await page.waitForSelector('[data-testid="cuv-col-16"]');
    await page.click('[data-testid="cuv-col-toggle-btn"]');

    // 3b. Open Berean Interlinear drawer on Ruth 1:2 and verify Hebrew Strong's H5281
    await page.click('[data-testid="interlinear-btn-2"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="interlinear-drawer-2"]')?.textContent?.includes('H5281'),
    );

    // 4. Open Book Intro <details>
    await page.click('[data-testid="book-intro-details"] summary');
    const bookIntroText = await page.textContent('[data-testid="book-intro-details"]');
    assert.ok(bookIntroText.includes('核心信息') || bookIntroText.includes('Big Idea'));

    // 5. Open Search Modal, test CUV bridge ("必不致缺乏") -> jump to Psalm 23!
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

    // 6. Test Book Drawer modal switching to Romans 8
    await page.click('[data-testid="book-picker-btn"]');
    await page.waitForSelector('[data-testid="book-tile-ROM"]');
    await page.click('[data-testid="book-tile-ROM"]');
    await page.click('[data-testid="chapter-btn-ROM-8"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('罗马书'),
    );

    // 7. Test Pronunciation Lexicon modal
    await page.click('[data-testid="audio-lexicon-btn"]');
    await page.waitForSelector('[data-testid="lexicon-entry-拿俄米"]');
    await page.keyboard.press('Escape');

    // 8. Test Bilingual Share Card modal
    await page.click('[data-testid="share-verse-1"]');
    await page.waitForSelector('[data-testid="share-card-dialog"][open]');
    await page.keyboard.press('Escape');

    // 9. Test Dark Mode toggle updates <meta name="color-scheme">
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="theme-dark-btn"]');
    const scheme = await page.getAttribute('meta[name="color-scheme"]', 'content');
    assert.equal(scheme, 'dark', 'Expected meta color-scheme=dark');

    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log('E2E headless browser suite PASSED (9 end-to-end checks, 0 errors).');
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
