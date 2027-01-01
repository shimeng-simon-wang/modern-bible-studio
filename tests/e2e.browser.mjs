#!/usr/bin/env node
/**
 * Headless Chromium E2E browser test suite via playwright-core.
 * Launches the real Express server serving built dist/, opens Chrome, and verifies:
 *  - Scripture-first above-the-fold layout (Verse 1 immediately visible, single <h1>, collapsed Chapter Brief)
 *  - Side-by-side cmncbs + BSB rendering with zero console/page errors
 *  - Simplified (cmncbs) <-> Traditional (cmncbt) script toggle
 *  - Inline CUV cross-reference peek + 3-Column CUV comparison mode + Berean Interlinear
 *  - Curated Book Intro, Chapter Brief, and Modern Clarity Spotlight cards (Ruth 1, Luke 1, Genesis 1)
 *  - CUV-to-Modern bridge search ("必不致缺乏" -> Psalm 23) + dynamic document.title updates
 *  - Featured 8-book Book Drawer tab, Studio Audio badges, & full 66-book navigation
 *  - Sleek Audio Studio Mini-Player + floating Audio Settings popover (Voice Design `voice_lce9ffuevaxv`,
 *    Preview Voice, Dramatized Cast, Studio Musical Drama scrubber, Sleep Timer, Auto-Advance, Media Session)
 *  - Guided Reading Plans modal + progress persistence
 *  - Personal Study Notebook (4-color highlight, bookmark, private note, Markdown export, jump back)
 *  - Clickable TSK cross-reference pills navigating directly across books
 *  - Pronunciation Lexicon modal & Bilingual Share Card modal
 *  - Light/Dark theme switcher via <meta name="color-scheme">
 *  - Mobile viewport (390x844) single-row header/player ergonomics & zero horizontal overflow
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

    // 1. Load default Ruth 1 — verify Scripture-first above-the-fold layout & single <h1>
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="chapter-heading"]');
    const heading = await page.textContent('[data-testid="chapter-heading"]');
    assert.ok(heading.includes('路得记') && heading.includes('1'), `Unexpected heading: ${heading}`);
    const ruthTitle = await page.title();
    assert.ok(ruthTitle.includes('路得记') && ruthTitle.includes('Ruth 1'), `Unexpected page title: ${ruthTitle}`);

    const h1Count = await page.locator('h1').count();
    assert.equal(h1Count, 1, `Expected single <h1> per page for clean semantics, got ${h1Count}`);

    // Chapter Brief starts collapsed so Verse 1 appears immediately above the fold
    const briefOpenInitial = await page.locator('[data-testid="chapter-brief-details"]').getAttribute('open');
    assert.equal(briefOpenInitial, null, 'Chapter Brief should start collapsed so Scripture is visible above the fold');
    const v1BoxDesktop = await page.locator('[data-testid="verse-row-1"]').boundingBox();
    assert.ok(v1BoxDesktop && v1BoxDesktop.y < 620, `Expected Verse 1 visible above fold on desktop, got y=${v1BoxDesktop?.y}`);

    // Verify cmncbs + BSB both visible side-by-side on Ruth 1:16
    const v16Text = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Text.includes('不要逼我撇你而去'), 'cmncbs text missing');
    assert.ok(v16Text.includes('wherever you go'), 'BSB text missing');

    // Expand Curated Chapter Brief & verify Modern Clarity Spotlight cards
    await page.click('[data-testid="chapter-brief-details"] summary');
    const clarityCount = await page.locator('[data-testid="clarity-card"]').count();
    assert.ok(clarityCount >= 1, 'Expected at least 1 Modern Clarity Spotlight card on Ruth 1');
    await page.click('[data-testid="chapter-brief-details"] summary');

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

    // 4. Personal Study Notebook: Highlight + Bookmark + Private Note on Ruth 1:16 -> verify Notebook modal
    await page.click('[data-testid="bookmark-btn-16"]');
    await page.click('[data-testid="note-btn-16"]');
    await page.click('[data-testid="highlight-gold-16"]');
    await page.fill('[data-testid="note-textarea-16"]', '路得的盟约之爱：无论顺逆都忠贞相随。');
    await page.click('[data-testid="save-note-btn-16"]');
    const v16Class = await page.getAttribute('[data-testid="verse-row-16"]', 'class');
    assert.ok(v16Class.includes('user-hl-gold'), `Expected gold highlight class, got: ${v16Class}`);
    const badgeCountText = await page.textContent('[data-testid="notebook-count-badge"]');
    assert.equal((badgeCountText || '').trim(), '1', 'Notebook header badge should show 1 saved verse');

    await page.click('[data-testid="notebook-btn"]');
    await page.waitForSelector('[data-testid="study-notebook-dialog"][open]');
    const noteCardText = await page.textContent('[data-testid="notebook-entry-RUT:1:16"]');
    assert.ok(noteCardText.includes('路得的盟约之爱'), 'Saved private note missing inside Study Notebook');
    assert.equal(await page.locator('[data-testid="notebook-export-md-btn"]').isDisabled(), false);
    await page.keyboard.press('Escape');

    // 5. Guided Reading Plans modal + progress persistence + direct chapter open
    await page.click('[data-testid="plans-btn"]');
    await page.waitForSelector('[data-testid="reading-plans-dialog"][open]');
    await page.check('[data-testid="plan-check-ruth-1"]');
    const planStored = await page.evaluate(() => localStorage.getItem('mbs-plan-progress'));
    assert.ok((planStored || '').includes('ruth-1'), 'Reading plan completion should persist to localStorage');
    await page.click('[data-testid="plan-tab-psalms-peace"]');
    await page.waitForSelector('[data-testid="plan-day-psa-23"]');
    await page.keyboard.press('Escape');

    // 6. Open Book Intro <details>
    await page.click('[data-testid="book-intro-details"] summary');
    const bookIntroText = await page.textContent('[data-testid="book-intro-details"]');
    assert.ok(bookIntroText.includes('核心信息') || bookIntroText.includes('Big Idea'));

    // 7. Audio Studio Mini-Player + Floating Audio Settings Popover
    await page.waitForSelector('[data-testid="play-studio-zh-btn"]');
    await page.waitForSelector('[data-testid="play-studio-en-btn"]');
    const ruthCanticles = await page.textContent('[data-testid="studio-canticles-row"]');
    assert.ok(ruthCanticles.includes('你往哪里去'), `Expected Ruth 1 canticle badge, got: ${ruthCanticles}`);
    await page.waitForSelector('[data-testid="canticle-jump-btn-0"]');

    // Open Audio Settings popover & verify Book of Luke Narrator Charon default, Male/Female voices, Preview button, Sleep Timer, Auto-Advance
    await page.click('[data-testid="audio-settings-btn"]');
    await page.waitForSelector('[data-testid="audio-voice-select"]');
    const defaultVoiceVal = await page.locator('[data-testid="audio-voice-select"]').inputValue();
    assert.equal(defaultVoiceVal, 'Charon', `Expected default voice to be Book of Luke narrator Charon, got: ${defaultVoiceVal}`);
    const voiceOptionValues = await page
      .locator('[data-testid="audio-voice-select"] option')
      .evaluateAll((els) => els.map((e) => e.getAttribute('value')));
    assert.ok(voiceOptionValues.includes('Charon'), 'Book of Luke narrator Charon should be selectable');
    assert.ok(voiceOptionValues.includes('Orus'), 'Male voice Orus should be selectable');
    assert.ok(voiceOptionValues.includes('voice_nhak3au5oc3r'), 'Voice Design male Psalms baritone should be selectable');
    assert.ok(voiceOptionValues.includes('voice_lce9ffuevaxv'), 'Voice Design narrator voice_lce9ffuevaxv should be selectable');
    assert.ok(voiceOptionValues.includes('Sulafat'), 'Prebuilt Sulafat voice should be selectable');
    await page.waitForSelector('[data-testid="voice-preview-btn"]');

    await page.selectOption('[data-testid="sleep-timer-select"]', '15m');
    await page.waitForSelector('[data-testid="sleep-timer-badge"]');
    const timerText15 = await page.textContent('[data-testid="sleep-timer-badge"]');
    assert.ok(/\d+:\d{2}/.test(timerText15 || ''), `Expected mm:ss countdown badge, got ${timerText15}`);

    await page.selectOption('[data-testid="sleep-timer-select"]', 'chapter');
    const timerTextCh = await page.textContent('[data-testid="sleep-timer-badge"]');
    assert.ok((timerTextCh || '').includes('本章后停'), `Expected end-of-chapter badge, got ${timerTextCh}`);
    await page.selectOption('[data-testid="sleep-timer-select"]', 'off');

    await page.check('[data-testid="auto-advance-toggle"]');
    const storedAuto = await page.evaluate(() => localStorage.getItem('mbs-auto-advance'));
    assert.equal(storedAuto, 'true', 'Auto-advance preference should persist to localStorage');
    await page.uncheck('[data-testid="auto-advance-toggle"]');

    // Open Pronunciation Lexicon directly from Audio Settings popover
    await page.click('[data-testid="audio-lexicon-btn"]');
    await page.waitForSelector('[data-testid="lexicon-entry-拿俄米"]');
    await page.keyboard.press('Escape');

    // Switch to Studio Musical Drama mode & verify singing badge + scrubber + duration
    await page.selectOption('[data-testid="audio-mode-select"]', 'studio-zh');
    await page.waitForSelector('[data-testid="studio-audio-badge"]');
    const studioBadgeText = await page.textContent('[data-testid="studio-audio-badge"]');
    assert.ok(studioBadgeText.includes('含配乐吟唱'), `Unexpected studio badge: ${studioBadgeText}`);
    await page.waitForSelector('[data-testid="audio-scrubber"]');
    const durationText = await page.textContent('[data-testid="audio-time-duration"]');
    assert.ok(/^\d+:\d{2}$/.test((durationText || '').trim()), `Expected mm:ss duration readout, got: ${durationText}`);
    await page.selectOption('[data-testid="audio-mode-select"]', 'zh');

    // Switch to Dramatized Cast mode on Ruth 1 & verify multi-voice cast status
    await page.selectOption('[data-testid="audio-mode-select"]', 'dramatic');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="audio-studio-bar"]')?.textContent?.includes('声部'),
    );
    await page.selectOption('[data-testid="audio-mode-select"]', 'zh');

    // Verify Media Session API support present in Chromium
    const hasMediaSession = await page.evaluate(() => 'mediaSession' in navigator);
    assert.equal(hasMediaSession, true, 'Expected navigator.mediaSession in Chromium');

    // 8. Clickable TSK Cross-Reference pill on Ruth 1:1 jumps across books cleanly
    await page.click('[data-testid="notes-btn-1"]');
    await page.waitForSelector('[data-testid="tsk-ref-pill-1-0"]');
    await page.click('[data-testid="tsk-ref-pill-1-0"]');
    await page.waitForFunction(() => {
      const h = document.querySelector('[data-testid="chapter-heading"]')?.textContent || '';
      return h.length > 0 && !h.includes('路得记 第 1 章');
    });

    // 9. Open Search Modal, test CUV bridge ("必不致缺乏") -> jump to Psalm 23!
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

    // 10. Book Drawer Featured 8-book tab: Studio Audio badges on Ruth & Luke + Genesis 1 curated clarity notes
    await page.click('[data-testid="book-picker-btn"]');
    await page.waitForSelector('[data-testid="tab-featured-books"]');
    await page.waitForSelector('[data-testid="book-studio-badge-RUT"]');
    await page.waitForSelector('[data-testid="book-studio-badge-LUK"]');
    await page.click('[data-testid="book-tile-LUK"]');
    await page.waitForSelector('[data-testid="chapter-studio-legend"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-1"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-10"]');
    assert.equal(await page.locator('[data-testid="chapter-studio-dot-LUK-11"]').count(), 0);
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
    await page.click('[data-testid="chapter-brief-details"] summary');
    const genClarityCount = await page.locator('[data-testid="clarity-card"]').count();
    assert.ok(genClarityCount >= 1, 'Expected curated Modern Clarity Spotlight cards on Genesis 1');
    assert.equal(await page.locator('[data-testid="play-studio-zh-btn"]').count(), 0, 'Genesis 1 should not show studio drama button');

    // 11. 1-tap Language View toggle (双语 -> 仅中文 -> EN -> 双语) & Desktop 2-Page Book-Flip Mode
    await page.click('[data-testid="lang-cycle-btn"]');
    assert.equal((await page.textContent('[data-testid="lang-cycle-btn"]'))?.trim(), '仅中');
    assert.equal(await page.locator('.verse-en').count(), 0, 'zh-only mode should hide English column');
    assert.ok((await page.locator('.verse-zh').count()) > 0, 'zh-only mode should show Chinese column');

    // Enter Book-Flip mode on Desktop while in zh-only -> true 2-page spread!
    await page.click('[data-testid="reading-mode-toggle-btn"]');
    await page.waitForSelector('[data-testid="book-flip-stage"]');
    const spreadClass = await page.locator('.book-spread-paper').getAttribute('class');
    assert.ok((spreadClass || '').includes('is-two-page-spread'), `Expected 2-page spread on wide zh-only, got: ${spreadClass}`);
    const pageLabel1 = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(pageLabel1.includes('1'), `Expected initial page indicator to start at 1, got: ${pageLabel1}`);

    // Test next page button & ArrowLeft keyboard return when chapter spans >1 spread
    const nextDisabled = await page.locator('[data-testid="book-next-page-btn"]').isDisabled();
    if (!nextDisabled) {
      await page.click('[data-testid="book-next-page-btn"]');
      const pageLabel2 = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
      assert.notEqual(pageLabel2, pageLabel1, 'Turning forward should advance Book-Flip page indicator');
      await page.keyboard.press('ArrowLeft');
      const pageLabelBack = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
      assert.equal(pageLabelBack, pageLabel1, 'ArrowLeft should flip cleanly back to previous spread');
    }

    // Exit Book-Flip mode & cycle to EN-only then back to Parallel
    await page.click('[data-testid="exit-flip-mode-btn"]');
    assert.equal(await page.locator('[data-testid="book-flip-stage"]').count(), 0);
    await page.click('[data-testid="lang-cycle-btn"]');
    assert.equal((await page.textContent('[data-testid="lang-cycle-btn"]'))?.trim(), 'EN');
    assert.equal(await page.locator('.verse-zh').count(), 0, 'en-only mode should hide Chinese column');
    assert.ok((await page.locator('.verse-en').count()) > 0, 'en-only mode should show English BSB column');
    await page.click('[data-testid="lang-cycle-btn"]');
    assert.equal((await page.textContent('[data-testid="lang-cycle-btn"]'))?.trim(), '双语');

    // 12. Bilingual Share Card modal + Dark Mode toggle
    await page.click('[data-testid="share-verse-1"]');
    await page.waitForSelector('[data-testid="share-card-dialog"][open]');
    await page.keyboard.press('Escape');

    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="theme-dark-btn"]');
    const scheme = await page.getAttribute('meta[name="color-scheme"]', 'content');
    assert.equal(scheme, 'dark', 'Expected meta color-scheme=dark');

    // 13. Mobile 390x844 ergonomics check: single-row header/player, zero horizontal overflow, Verse 1 above fold, plus Mobile Book-Flip
    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[mobile] ${msg.text()}`);
    });
    mobilePage.on('pageerror', (err) => pageErrors.push(`[mobile] ${err.message}`));

    await mobilePage.goto(`${baseUrl}/?book=RUT&ch=1`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="verse-row-1"]');
    const mobileMetrics = await mobilePage.evaluate(() => {
      const topBar = document.querySelector('.top-bar')?.getBoundingClientRect();
      const audioBar = document.querySelector('.audio-bar')?.getBoundingClientRect();
      const v1 = document.querySelector('[data-testid="verse-row-1"]')?.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        topBarHeight: topBar ? Math.round(topBar.height) : 999,
        audioBarHeight: audioBar ? Math.round(audioBar.height) : 999,
        v1Top: v1 ? Math.round(v1.top) : 999,
      };
    });
    assert.equal(mobileMetrics.overflowX, 0, `Mobile horizontal overflow detected: ${mobileMetrics.overflowX}px`);
    assert.ok(mobileMetrics.topBarHeight <= 64, `Mobile top bar too tall: ${mobileMetrics.topBarHeight}px`);
    assert.ok(mobileMetrics.audioBarHeight <= 76, `Mobile mini-player too tall: ${mobileMetrics.audioBarHeight}px`);
    assert.ok(mobileMetrics.v1Top < 680, `Verse 1 should appear above the fold on 390x844 mobile, got y=${mobileMetrics.v1Top}px`);

    // Enable Book-Flip mode on Mobile and verify multi-page pagination & clean forward turn
    await mobilePage.click('[data-testid="reading-mode-toggle-btn"]');
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    const mobPage1 = (await mobilePage.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(mobPage1.startsWith('第 1 /'), `Expected mobile flip page 1, got: ${mobPage1}`);
    await mobilePage.click('[data-testid="book-next-page-btn"]');
    const mobPage2 = (await mobilePage.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(mobPage2.startsWith('第 2 /'), `Expected mobile flip page 2 after next click, got: ${mobPage2}`);
    const mobileFlipOverflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.equal(mobileFlipOverflow, 0, `Mobile flip horizontal overflow: ${mobileFlipOverflow}px`);
    await mobilePage.close();

    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log(
      `E2E headless browser suite PASSED (13 end-to-end checks including Desktop 2-page & Mobile Book-Flip [top=${mobileMetrics.topBarHeight}px, audio=${mobileMetrics.audioBarHeight}px, v1.y=${mobileMetrics.v1Top}px], 0 errors).`,
    );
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
