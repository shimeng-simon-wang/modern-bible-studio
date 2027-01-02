#!/usr/bin/env node
/**
 * Headless Chromium E2E browser test suite via playwright-core.
 * Launches the real Express server serving built dist/, opens Chrome, and verifies:
 *  - Modeless Reading + Contextual VerseSheet (docked 360px right panel >= 880px, bottom sheet < 880px):
 *      - Clean default load: zero audio bar, zero verse sheet, collapsed Chapter Brief, zero translation codes
 *        outside .attribution-footer, unified LanguageMenu, 5-row Settings + Focus toggle, `?` shortcuts, admin-gated lexicon
 *      - Tapping any verse opens the single VerseSheet (`sheet-play`, `sheet-bookmark`, `sheet-note`,
 *        `sheet-compare` merging 和合本 + ✦ 译文亮点, `sheet-interlinear`, `sheet-notes`, `sheet-share`)
 *      - Selecting a verse in Book-Flip NEVER changes the page
 *  - On-demand Audio Player (`listen-btn`, `sheet-play`, `Space`):
 *      - Live intra-chunk verse-by-verse cursor movement, automatic Book-Flip page-turn across spreads,
 *        anchor-preserving ZH→EN language switch, track switching, speed/sleep/auto-advance, Stop/✕ hides bar
 *  - Scholarly features: 简/繁 switch in Settings, 3-col via LanguageMenu (preserving selection),
 *    Berean Interlinear (`H5281`), Study Notebook, Reading Plans, Book Intro, clickable TSK cross-references,
 *    CUV bridge search, BookDrawer split-pane + mobile drill-down, Bilingual Share Card, Dark Mode
 *  - Mobile (390×844) ergonomics: zero overflow, zero header collisions on `1CO 13`, every visible button >= 44px tall,
 *    bottom VerseSheet clears header, Book-Flip footer clears AudioStudioBar, Audio Hub popover fits viewport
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

/** Builds a valid silent 16-bit mono WAV buffer for deterministic, $0-cost CI audio playback tests. */
function buildSilentWavBuffer(durationSec = 1.6, sampleRate = 8000) {
  const numSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

async function main() {
  const { app, store } = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const mockTtsWav = buildSilentWavBuffer(1.5, 8000);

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

    // Deterministic offline WAV mock for /api/tts/stream & studio audio so CI tests real HTMLAudioElement playback at $0 cost
    await page.route('**/api/tts/stream', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'audio/wav', 'X-Audio-Cache': 'HIT' },
        body: mockTtsWav,
      });
    });
    await page.route('**/api/studio-audio/*/*/*', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
        body: mockTtsWav,
      });
    });

    // =========================================================================
    // 1. DEFAULT MODELESS LOAD (RUT 1) — clean Scripture, zero mode switcher, zero audio bar/sheet
    // =========================================================================
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="chapter-heading"]');
    const heading = await page.textContent('[data-testid="chapter-heading"]');
    assert.ok(heading.includes('路得记') && heading.includes('1'), `Unexpected heading: ${heading}`);
    const ruthTitle = await page.title();
    assert.ok(
      ruthTitle.includes('路得记') && ruthTitle.includes('Ruth 1') && ruthTitle.includes('悦读圣经'),
      `Unexpected page title: ${ruthTitle}`,
    );
    assert.equal(await page.locator('h1').count(), 1, 'Expected single <h1> per page');

    // No mode switcher, no audio bar, no verse sheet on initial load
    assert.equal(await page.locator('[data-testid="app-mode-switcher"]').count(), 0, '3-mode switcher must be removed');
    assert.equal(await page.locator('[data-testid="audio-studio-bar"]').count(), 0, 'Audio bar hidden until requested');
    assert.equal(await page.locator('[data-testid="verse-sheet"]').count(), 0, 'Verse sheet hidden until a verse is tapped');
    assert.equal(await page.locator('[data-testid="lang-cycle-btn"]').count(), 0);
    assert.equal(await page.locator('[data-testid="prev-chapter-btn"]').count(), 0);
    assert.equal(await page.locator('[data-testid="next-chapter-btn"]').count(), 0);

    // Header has stepper, language menu, listen button, plans, notebook, search, settings
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '双语');
    await page.waitForSelector('[data-testid="header-prev-chapter"]');
    await page.waitForSelector('[data-testid="header-next-chapter"]');
    await page.waitForSelector('[data-testid="listen-btn"]');
    await page.waitForSelector('[data-testid="plans-btn"]');
    await page.waitForSelector('[data-testid="notebook-btn"]');

    // Chapter Chips sit in one compact row (no inline <details> cards, no InsightSheet open on initial load)
    await page.waitForSelector('[data-testid="chapter-chips-bar"]');
    await page.waitForSelector('[data-testid="chapter-chip-guide"]');
    await page.waitForSelector('[data-testid="chapter-chip-intro"]');
    assert.equal(await page.locator('[data-testid="insight-sheet"]').count(), 0);
    assert.equal(await page.locator('[data-testid="chapter-brief-details"]').count(), 0);
    const v1BoxInitial = await page.locator('[data-testid="verse-row-1"]').boundingBox();
    assert.ok(v1BoxInitial && v1BoxInitial.y < 520, `Expected Verse 1 visible high above fold, got y=${v1BoxInitial?.y}`);

    // Verify cmncbs + BSB both visible side-by-side on Ruth 1:16
    const v16Text = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Text.includes('不要逼我撇你而去'), 'cmncbs text missing');
    assert.ok(v16Text.includes('wherever you go'), 'BSB text missing');

    // Zero visible translation codes (cmncbs / cmncbt / BSB / CUV) outside .attribution-footer
    const leakedCodes = await page.evaluate(() => {
      const footer = document.querySelector('.attribution-footer');
      const prevDisplay = footer ? footer.style.display : '';
      if (footer) footer.style.display = 'none';
      const txt = document.body.innerText || '';
      if (footer) footer.style.display = prevDisplay;
      const m = txt.match(/\b(cmncbs|cmncbt|BSB|CUV)\b/g);
      return m ? [...new Set(m)] : [];
    });
    assert.deepEqual(leakedCodes, [], `Translation codes leaked outside attribution footer: ${leakedCodes.join(', ')}`);

    // Settings has 4 segmented sections + pill switches (verse numbers, headings, focus mode) and hides admin lexicon
    await page.click('[data-testid="settings-btn"]');
    assert.equal(await page.locator('[data-testid="settings-popover"] .popover-section').count(), 4);
    assert.equal(await page.locator('[data-testid="open-lexicon-from-settings"]').count(), 0, 'Lexicon hidden for non-admin');
    await page.uncheck('[data-testid="show-verse-numbers-switch"]');
    assert.equal(await page.locator('[data-verse-numbers="off"]').count(), 1, 'Verse numbers switch should disable verse numerals');
    await page.check('[data-testid="show-verse-numbers-switch"]');
    assert.equal(await page.locator('[data-verse-numbers="on"]').count(), 1);
    await page.uncheck('[data-testid="show-headings-switch"]');
    assert.equal(await page.locator('[data-headings="off"]').count(), 1, 'Headings switch should hide section headings');
    assert.equal(await page.locator('.section-heading-row').count(), 0, 'All section heading rows must hide when showHeadings is off');
    await page.check('[data-testid="show-headings-switch"]');
    assert.ok((await page.locator('.section-heading-row').count()) >= 1, 'Section headings should reappear when showHeadings is on');
    await page.check('[data-testid="focus-mode-toggle"]');
    assert.equal(await page.locator('[data-testid="chapter-chips-bar"]').count(), 0, 'Focus mode hides ChapterChips');
    await page.uncheck('[data-testid="focus-mode-toggle"]');
    await page.waitForSelector('[data-testid="chapter-chips-bar"]');
    await page.keyboard.press('Escape');

    // `?` opens Keyboard Shortcuts dialog (without legacy 1/2/3 rows)
    await page.keyboard.press('?');
    await page.waitForSelector('[data-testid="shortcuts-dialog"][open]');
    await page.keyboard.press('Escape');

    // =========================================================================
    // 2. CONTEXTUAL VERSE SHEET (Desktop 360px right dock) + SCHOLARLY SUITE
    // =========================================================================
    // Tapping Verse 1 opens the single docked VerseSheet with all primary & secondary actions
    await page.click('[data-testid="verse-row-1"]');
    await page.waitForSelector('[data-testid="verse-sheet"]');
    assert.equal(await page.locator('[data-testid="verse-sheet"]').count(), 1);
    assert.equal((await page.textContent('[data-testid="verse-sheet-title"]'))?.trim(), '路得记 1:1');
    await page.waitForSelector('[data-testid="sheet-play"]');
    await page.waitForSelector('[data-testid="sheet-bookmark"]');
    await page.waitForSelector('[data-testid="sheet-note"]');
    await page.waitForSelector('[data-testid="sheet-compare"]');
    await page.waitForSelector('[data-testid="sheet-copy"]');
    await page.waitForSelector('[data-testid="sheet-share"]');
    await page.click('[data-testid="sheet-copy"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="sheet-copy"]')?.textContent?.includes('已复制'),
    );

    // Desktop layout: docked right (360px wide) and verse text stays completely visible beside it
    const desktopDock = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="verse-sheet"]')?.getBoundingClientRect();
      const v1 = document.querySelector('[data-testid="verse-row-1"]')?.getBoundingClientRect();
      return {
        sheetWidth: sheet ? Math.round(sheet.width) : 0,
        sheetLeft: sheet ? Math.round(sheet.left) : 0,
        v1Right: v1 ? Math.round(v1.right) : 9999,
      };
    });
    assert.equal(desktopDock.sheetWidth, 360, `Expected 360px docked sheet on desktop, got ${desktopDock.sheetWidth}px`);
    assert.ok(
      desktopDock.v1Right <= desktopDock.sheetLeft + 4,
      `Verse text must stay unobstructed beside docked sheet (v1Right=${desktopDock.v1Right}, sheetLeft=${desktopDock.sheetLeft})`,
    );

    // Tapping Verse 16 replaces Verse 1 in the SAME sheet (strictly single selection)
    // Ruth is not covered by Calvin's commentaries, so Calvin triggers stay cleanly hidden
    assert.equal(await page.locator('[data-testid="chapter-chip-calvin"]').count(), 0, 'Ruth 1 must hide Calvin chip');
    await page.click('[data-testid="verse-row-16"]');
    assert.equal(await page.locator('[data-testid="verse-sheet"]').count(), 1);
    assert.equal(await page.locator('[data-testid="sheet-calvin"]').count(), 0, 'Ruth 1 must hide Calvin verse button');
    assert.equal((await page.textContent('[data-testid="verse-sheet-title"]'))?.trim(), '路得记 1:16');

    // Merged 对照和合本 button shows CUV (1919) + clarity note
    await page.click('[data-testid="sheet-compare"]');
    const compareDrawer = await page.textContent('[data-testid="sheet-compare-drawer"]');
    assert.ok(compareDrawer.includes('不要催我回去'), 'Expected CUV 1919 text inside merged compare drawer');

    // Toggle Simplified -> Traditional via Settings (preserves open VerseSheet!)
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="script-hant-btn"]');
    await page.keyboard.press('Escape');
    const v16Hant = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Hant.includes('路得說'), 'Expected Traditional Chinese after Settings script toggle');
    assert.equal(await page.locator('[data-testid="verse-sheet"]').count(), 1, 'Script switch preserves open VerseSheet');
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="script-hans-btn"]');
    await page.keyboard.press('Escape');

    // Switch to 3-col via LanguageMenu (preserves open VerseSheet!)
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-three-col"]');
    await page.waitForSelector('[data-testid="cuv-col-16"]');
    assert.equal(await page.locator('[data-testid="verse-sheet"]').count(), 1, 'Layout switch preserves open VerseSheet');
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-parallel"]');

    // Bookmark + Gold Highlight + Private Note via VerseSheet
    await page.click('[data-testid="sheet-bookmark"]');
    await page.click('[data-testid="sheet-note"]');
    await page.click('[data-testid="highlight-gold"]');
    await page.fill('[data-testid="sheet-note-textarea"]', '路得的盟约之爱：无论顺逆都忠贞相随。');
    await page.click('[data-testid="sheet-save-note-btn"]');
    const v16Class = await page.getAttribute('[data-testid="verse-row-16"]', 'class');
    assert.ok(v16Class.includes('user-hl-gold'), `Expected gold highlight class, got: ${v16Class}`);
    assert.equal((await page.textContent('[data-testid="notebook-count-badge"]'))?.trim(), '1');

    // Select Verse 2 -> Berean Interlinear (`H5281`)
    await page.click('[data-testid="verse-row-2"]');
    assert.equal((await page.textContent('[data-testid="verse-sheet-title"]'))?.trim(), '路得记 1:2');
    await page.click('[data-testid="sheet-interlinear"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="sheet-interlinear-drawer"]')?.textContent?.includes('H5281'),
    );

    // Bilingual Share Card 2.0 from VerseSheet header (multi-verse range, themes, 9:16 story, live PNG <img>)
    await page.click('[data-testid="sheet-share"]');
    await page.waitForSelector('[data-testid="share-card-dialog"][open]');
    await page.waitForSelector('[data-testid="share-card-preview-img"]');
    const imgSrc = await page.getAttribute('[data-testid="share-card-preview-img"]', 'src');
    assert.ok(imgSrc && imgSrc.startsWith('data:image/png;base64,'), 'Share card must render a live PNG <img> preview for WeChat long-press');
    await page.selectOption('[data-testid="share-range-select"]', '3');
    await page.click('[data-testid="share-theme-parchment"]');
    await page.click('[data-testid="share-aspect-story"]');
    await page.waitForSelector('[data-testid="copy-card-link-btn"]');
    await page.keyboard.press('Escape');

    // Close sheet cleanly via ✕
    await page.click('[data-testid="sheet-close"]');
    assert.equal(await page.locator('[data-testid="verse-sheet"]').count(), 0);

    // Study Notebook modal verifies saved note
    await page.click('[data-testid="notebook-btn"]');
    await page.waitForSelector('[data-testid="study-notebook-dialog"][open]');
    const noteCardText = await page.textContent('[data-testid="notebook-entry-RUT:1:16"]');
    assert.ok(noteCardText.includes('路得的盟约之爱'), 'Saved private note missing inside Study Notebook');
    assert.equal(await page.locator('[data-testid="notebook-export-md-btn"]').isDisabled(), false);
    await page.keyboard.press('Escape');

    // Guided Reading Plans modal + daily time badges + Whole-Bible Progress Map tab
    await page.click('[data-testid="plans-btn"]');
    await page.waitForSelector('[data-testid="reading-plans-dialog"][open]');
    assert.ok(((await page.textContent('[data-testid="plan-time-ruth-musical"]')) || '').includes('分钟/天'));
    await page.check('[data-testid="plan-check-ruth-1"]');
    const planStored = await page.evaluate(() => localStorage.getItem('mbs-plan-progress'));
    assert.ok((planStored || '').includes('ruth-1'), 'Reading plan completion should persist');
    await page.click('[data-testid="plan-tab-psalms-peace"]');
    await page.waitForSelector('[data-testid="plan-day-psa-23"]');
    await page.click('[data-testid="plans-view-progress"]');
    await page.waitForSelector('[data-testid="bible-progress-map"]');
    await page.waitForSelector('[data-testid="progress-book-RUT"]');
    assert.ok(((await page.textContent('[data-testid="bible-progress-metric"]')) || '').includes('/ 1189'));
    await page.click('[data-testid="plans-view-plans"]');
    await page.keyboard.press('Escape');

    // Chapter Chips -> InsightSheet (Guide with Clarity cards, Intro tab, and clarity jump -> VerseSheet)
    await page.click('[data-testid="chapter-chip-guide"]');
    await page.waitForSelector('[data-testid="insight-sheet"]');
    assert.ok((await page.locator('[data-testid="clarity-card"]').count()) >= 1, 'Expected Clarity Spotlight cards in InsightSheet');
    await page.click('[data-testid="insight-tab-intro"]');
    const bookIntroText = await page.textContent('[data-testid="insight-intro-content"]');
    assert.ok(bookIntroText.includes('核心信息') || bookIntroText.includes('Big Idea'));
    // Switch back to Guide and jump via key-verse button -> swaps InsightSheet cleanly to VerseSheet
    await page.click('[data-testid="insight-tab-guide"]');
    await page.click('[data-testid="insight-key-verse-btn"]');
    await page.waitForSelector('[data-testid="verse-sheet"]');
    assert.equal(await page.locator('[data-testid="insight-sheet"]').count(), 0, 'Jumping to a verse swaps InsightSheet for VerseSheet');
    await page.click('[data-testid="sheet-close"]');

    // Clickable TSK Cross-Reference pill via VerseSheet jumps across books cleanly
    await page.click('[data-testid="verse-row-1"]');
    await page.click('[data-testid="sheet-notes"]');
    await page.waitForSelector('[data-testid="tsk-ref-pill-0"]');
    await page.click('[data-testid="tsk-ref-pill-0"]');
    await page.waitForFunction(() => {
      const h = document.querySelector('[data-testid="chapter-heading"]')?.textContent || '';
      return h.length > 0 && !h.includes('路得记 第 1 章');
    });

    // =========================================================================
    // 3. ON-DEMAND AUDIO PLAYER + LIVE CURSOR + BOOK-FLIP + ANCHOR-PRESERVING SWITCH
    // =========================================================================
    await page.goto(`${baseUrl}/?book=RUT&ch=1&admin=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="verse-row-1"]');
    assert.equal(await page.evaluate(() => localStorage.getItem('mbs-admin')), '1');

    // Admin flag unlocks Pronunciation Lexicon in Settings
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="open-lexicon-from-settings"]');
    await page.waitForSelector('[data-testid="lexicon-entry-拿俄米"]');
    await page.keyboard.press('Escape');

    // Ruth 1 canticle chip visible and starts studio audio immediately on tap
    const ruthCanticles = await page.textContent('[data-testid="studio-canticles-row"]');
    assert.ok(ruthCanticles.includes('你往哪里去'), `Expected Ruth 1 canticle badge, got: ${ruthCanticles}`);
    await page.click('[data-testid="canticle-jump-btn-0"]');
    await page.waitForSelector('[data-testid="audio-studio-bar"]');
    const ruthTrackLabel = (await page.textContent('[data-testid="audio-hub-track-label"]'))?.trim() || '';
    assert.ok(ruthTrackLabel.includes('中文原声剧'), `Expected Ruth 1 default track 中文原声剧, got: ${ruthTrackLabel}`);
    const ruthBarText = (await page.textContent('[data-testid="audio-studio-bar"]')) || '';
    assert.ok(!/HIT-GCS|PREFETCH|BSB-GCS|STUDIO-MUSICAL/i.test(ruthBarText), `Audio bar leaked debug strings: ${ruthBarText}`);
    await page.waitForSelector('[data-testid="studio-audio-badge"]');
    await page.waitForSelector('[data-testid="audio-scrubber"]');
    assert.ok(/^\d+:\d{2}$/.test(((await page.textContent('[data-testid="audio-time-duration"]')) || '').trim()));

    // Audio Hub popover: grouped 中文 / English tracks + audio-hub-more disclosure holding speed, sleep, auto-advance
    await page.click('[data-testid="audio-hub-btn"]');
    await page.waitForSelector('[data-testid="audio-hub-popover"]');
    assert.equal(await page.locator('[data-testid="audio-lang-zh"]').count(), 0);
    await page.waitForSelector('[data-testid="audio-track-group-zh"]');
    await page.waitForSelector('[data-testid="audio-track-group-en"]');
    const ruthTrackIds = await page
      .locator('[data-testid="audio-track-list"] button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    assert.deepEqual(ruthTrackIds, [
      'audio-track-studio-zh',
      'audio-track-zh:voice_a9q5t4vjrjca',
      'audio-track-studio-en',
      'audio-track-bsb:souer',
    ]);
    await page.click('[data-testid="audio-hub-more"] summary');
    await page.click('[data-testid="speed-btn-1.15"]');
    await page.waitForSelector('[data-testid="audio-rate-badge"]');
    assert.equal((await page.textContent('[data-testid="audio-rate-badge"]'))?.trim(), '1.15×');
    await page.click('[data-testid="sleep-btn-15m"]');
    await page.waitForSelector('[data-testid="sleep-timer-badge"]');
    await page.click('[data-testid="sleep-btn-chapter"]');
    assert.ok(((await page.textContent('[data-testid="sleep-timer-badge"]')) || '').includes('本章后停'));
    await page.click('[data-testid="sleep-btn-off"]');
    await page.check('[data-testid="auto-advance-toggle"]');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('mbs-reader-prefs-v2') || '{}').autoAdvance === true);
    await page.uncheck('[data-testid="auto-advance-toggle"]');
    await page.keyboard.press('Escape');

    // Speed (1.15x) must survive a full reload; restore 1.0x afterwards
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('[data-testid="listen-btn"]');
    await page.waitForSelector('[data-testid="audio-rate-badge"]');
    assert.equal((await page.textContent('[data-testid="audio-rate-badge"]'))?.trim(), '1.15×');
    await page.click('[data-testid="audio-hub-btn"]');
    await page.click('[data-testid="audio-hub-more"] summary');
    await page.click('[data-testid="speed-btn-1"]');
    await page.keyboard.press('Escape');

    // Closing the audio bar stops playback and hides it
    await page.click('[data-testid="audio-close-btn"]');
    assert.equal(await page.locator('[data-testid="audio-studio-bar"]').count(), 0);
    assert.equal(await page.evaluate(() => 'mediaSession' in navigator), true);

    // John 1: Chapter Guide Calvin teaser + Book Intro Calvin Lens + Digest-First toggle + VerseSheet preview & sticky stepper
    await page.goto(`${baseUrl}/?book=JHN&ch=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="verse-row-1"]');
    // Chapter Guide shows Calvin chapter teaser & Book Intro shows 48-book Calvin Lens card
    await page.click('[data-testid="chapter-chip-guide"]');
    await page.waitForSelector('[data-testid="guide-calvin-teaser"]');
    await page.click('[data-testid="insight-tab-intro"]');
    await page.waitForSelector('[data-testid="intro-calvin-lens"]');
    // Switch to Calvin tab from Book Intro -> Digest-First mode active by default in Chinese UI!
    await page.click('[data-testid="intro-open-calvin-btn"]');
    await page.waitForSelector('[data-testid="insight-calvin-content"]');
    await page.waitForSelector('[data-testid="calvin-chapter-digest"]');
    assert.equal(await page.getAttribute('[data-testid="calvin-mode-digest"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-testid="calvin-original-1"]');
    // Toggle to Full-ZH, Bilingual, and Original modes cleanly on John 1
    await page.waitForSelector('[data-testid="calvin-mode-zh"]');
    await page.click('[data-testid="calvin-mode-zh"]');
    assert.equal(await page.getAttribute('[data-testid="calvin-mode-zh"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-testid="calvin-zh-prose-1"]');
    await page.click('[data-testid="calvin-mode-bilingual"]');
    assert.equal(await page.getAttribute('[data-testid="calvin-mode-bilingual"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-testid="calvin-bilingual-prose-1"]');
    await page.click('[data-testid="calvin-mode-full"]');
    assert.equal(await page.getAttribute('[data-testid="calvin-mode-full"]', 'aria-pressed'), 'true');
    await page.click('[data-testid="calvin-mode-digest"]');
    const jhnCalvinChapterText = (await page.textContent('[data-testid="insight-calvin-content"]')) || '';
    assert.ok(jhnCalvinChapterText.includes('In the beginning'), 'Expected Calvin John 1 exposition in InsightSheet');
    assert.ok(jhnCalvinChapterText.includes('加尔文'), 'Expected Chinese Calvin chapter digest in InsightSheet');
    await page.keyboard.press('Escape');

    // VerseSheet shows immediate 1-card Calvin verse preview, opens Calvin tab, and keeps it sticky across next-verse stepping!
    await page.click('[data-testid="verse-row-1"]');
    await page.waitForSelector('[data-testid="sheet-calvin-preview"]');
    await page.click('[data-testid="sheet-calvin-preview"]');
    await page.waitForSelector('[data-testid="sheet-calvin-drawer"] [data-testid="calvin-entry-1"]');
    await page.waitForSelector('[data-testid="sheet-calvin-drawer"] [data-testid="calvin-digest-1"]');
    await page.click('[data-testid="sheet-next-verse"]');
    assert.equal((await page.textContent('[data-testid="verse-sheet-title"]'))?.trim(), '约翰福音 1:2');
    await page.waitForSelector('[data-testid="sheet-calvin-drawer"]', { timeout: 3000 });
    await page.click('[data-testid="sheet-open-full-calvin"]');
    await page.waitForSelector('[data-testid="insight-calvin-content"]');
    await page.keyboard.press('Escape');

    // SearchModal -> Calvin FTS5 search finds 因信称义 and deep-jumps directly into VerseSheet Calvin drawer!
    await page.click('[data-testid="search-btn"]');
    await page.waitForSelector('[data-testid="search-mode-calvin"]');
    await page.click('[data-testid="search-mode-calvin"]');
    await page.fill('[data-testid="search-input"]', '因信称义');
    await page.click('[data-testid="search-submit-btn"]');
    await page.waitForSelector('[data-testid="calvin-search-hit-ROM-3-28"]');
    await page.click('[data-testid="calvin-search-hit-ROM-3-28"]');
    await page.waitForSelector('[data-testid="sheet-calvin-drawer"] [data-testid="calvin-digest-28"]');
    await page.waitForSelector('[data-testid="sheet-calvin-mode-zh"]');
    await page.click('[data-testid="sheet-calvin-mode-zh"]');
    await page.waitForSelector('[data-testid="calvin-zh-prose-28"]');
    await page.click('[data-testid="sheet-calvin-mode-digest"]');
    await page.keyboard.press('Escape');
    // SearchModal -> topicResults hit is visible in prior search, clearing input restores featured Topics shelf, and clicking opens hydrated Topic detail!
    await page.click('[data-testid="search-btn"]');
    await page.waitForSelector('[data-testid="search-topic-hit-justification-by-faith"]');
    await page.fill('[data-testid="search-input"]', '');
    await page.waitForSelector('[data-testid="search-topics-shelf"]');
    await page.click('[data-testid="search-topic-pill-justification-by-faith"]');
    await page.waitForSelector('[data-testid="topic-detail-view"]');
    const topicTitle = (await page.textContent('[data-testid="topic-detail-title"]')) || '';
    assert.ok(topicTitle.includes('因信称义'), `Expected justification topic title, got: ${topicTitle}`);
    await page.click('[data-testid="topic-back-btn"]');
    await page.waitForSelector('[data-testid="topics-browser-view"]');
    await page.waitForSelector('[data-testid="topic-card-anxiety-and-peace"]');

    // Calvin's Institutes 4th tab: Book I Ch 1 unabridged Chinese full-text -> Book III Ch 11 reader -> mode switch!
    await page.click('[data-testid="plans-view-institutes"]');
    await page.waitForSelector('[data-testid="institutes-catalog-view"]');
    await page.waitForSelector('[data-testid="inst-chapter-card-1-1"]');
    await page.click('[data-testid="inst-chapter-card-1-1"]');
    await page.waitForSelector('[data-testid="institutes-detail-view"]');
    await page.waitForSelector('[data-testid="inst-mode-zh"]');
    await page.click('[data-testid="inst-mode-zh"]');
    assert.equal(await page.getAttribute('[data-testid="inst-mode-zh"]', 'aria-pressed'), 'true');
    const inst11Text = (await page.textContent('[data-testid="inst-section-1"]')) || '';
    assert.ok(inst11Text.includes('上帝') && inst11Text.length >= 200, 'Expected unabridged Chinese prose on Institutes 1.1.1');
    await page.click('[data-testid="institutes-back-btn"]');
    await page.click('[data-testid="inst-book-tab-3"]');
    await page.waitForSelector('[data-testid="inst-chapter-card-3-11"]');
    await page.click('[data-testid="inst-chapter-card-3-11"]');
    await page.waitForSelector('[data-testid="institutes-detail-view"]');
    await page.waitForSelector('[data-testid="inst-section-1"]');
    await page.click('[data-testid="inst-mode-en"]');
    assert.equal(await page.getAttribute('[data-testid="inst-mode-en"]', 'aria-pressed'), 'true');
    await page.click('[data-testid="inst-mode-digest"]');
    await page.keyboard.press('Escape');

    // Return to John 1 for the zh-only paragraph & Book-Flip checks below
    await page.goto(`${baseUrl}/?book=JHN&ch=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="verse-row-1"]');

    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-zh-only"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '中文');
    assert.equal(await page.locator('[data-text-flow="paragraph"]').count(), 1);
    assert.ok((await page.locator('[data-testid="prose-paragraph"]').count()) >= 15);
    const emptyHeadingCount = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.section-heading-row')).filter((el) => !(el.textContent || '').trim()).length,
    );
    assert.equal(emptyHeadingCount, 0, 'Single-language zh-only must never render empty dashed heading rows');

    // Settings keeps 4 segmented sections and adds the 逐节分行 pill switch in single-language mode
    await page.click('[data-testid="settings-btn"]');
    assert.equal(await page.locator('[data-testid="settings-popover"] .popover-section').count(), 4);
    await page.check('[data-testid="flow-verse-switch"]');
    assert.equal(await page.locator('[data-text-flow="verse"]').count(), 1);
    await page.uncheck('[data-testid="flow-verse-switch"]');
    assert.equal(await page.locator('[data-text-flow="paragraph"]').count(), 1);
    await page.keyboard.press('Escape');

    // Enter Book-Flip
    await page.click('[data-testid="reading-mode-toggle-btn"]');
    await page.waitForSelector('[data-testid="book-flip-stage"]');
    assert.equal((await page.textContent('[data-testid="reading-mode-toggle-btn"]'))?.trim(), '翻页');
    assert.equal(await page.getAttribute('[data-testid="reading-mode-toggle-btn"]', 'aria-pressed'), 'true');
    assert.equal(await page.locator('[data-testid="book-edge-prev-btn"]').isDisabled(), true);
    await page.waitForTimeout(300);

    // Flip mode: selecting a verse opens VerseSheet and MUST NOT change the page!
    const flipPageBeforeSelect = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim();
    await page.click('[data-testid="verse-row-1"]');
    await page.waitForSelector('[data-testid="verse-sheet"]');
    await page.waitForTimeout(150);
    assert.equal(
      (await page.textContent('[data-testid="book-page-indicator"]'))?.trim(),
      flipPageBeforeSelect,
      'Selecting a verse in Book-Flip must never change the page',
    );
    await page.click('[data-testid="sheet-close"]');

    // Find last verse on Spread 0, tap it -> sheet-play -> audio bar appears, cursor advances, Book-Flip auto-turns!
    const boundary = await page.evaluate(() => {
      const track = document.querySelector('.book-track');
      const vp = document.querySelector('.book-viewport');
      const trackLeft = track.getBoundingClientRect().left;
      const stride = Math.floor(vp.getBoundingClientRect().width) + 52;
      const rows = Array.from(document.querySelectorAll('[id^="v-"]')).map((el) => {
        const r = el.getClientRects()[0] || el.getBoundingClientRect();
        return {
          v: Number(el.id.replace('v-', '')),
          spread: Math.floor((Math.max(0, r.left - trackLeft) + 12) / stride),
        };
      });
      const onSpread0 = rows.filter((r) => r.spread === 0);
      const last0 = onSpread0[onSpread0.length - 1];
      const nextVerse = rows.find((r) => r.v === last0.v + 1);
      return { last0: last0.v, nextV: nextVerse?.v || last0.v + 1, nextSpread: nextVerse?.spread ?? 1 };
    });
    assert.equal(boundary.nextSpread, 1, `Expected verse ${boundary.nextV} on Spread 1`);

    await page.click(`[data-testid="verse-row-${boundary.last0}"]`);
    await page.waitForSelector('[data-testid="sheet-play"]');
    await page.click('[data-testid="sheet-play"]');
    await page.click('[data-testid="sheet-close"]');
    await page.waitForSelector('[data-testid="audio-studio-bar"]');
    await page.waitForFunction(
      (v) => document.querySelector(`[data-testid="verse-row-${v}"]`)?.classList.contains('is-active-audio'),
      boundary.last0,
      { timeout: 5000 },
    );
    await page.waitForFunction(
      (v) => document.querySelector(`[data-testid="verse-row-${v}"]`)?.classList.contains('is-active-audio'),
      boundary.nextV,
      { timeout: 6000 },
    );
    // Wait until Book-Flip actually turns past page 1-2 (not just total-page reflow when audio bar mounts)
    await page.waitForFunction(
      () => !/^第 1[–\s/]/.test((document.querySelector('[data-testid="book-page-indicator"]')?.textContent || '').trim()),
      null,
      { timeout: 4000 },
    );
    await page.waitForFunction(
      (v) => {
        const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
        const r = document.getElementById(`v-${v}`)?.getClientRects()[0];
        return Boolean(vp && r && r.left >= vp.left - 4 && r.left < vp.right - 8);
      },
      boundary.nextV,
      { timeout: 4000 },
    );

    const desktopFlipGap = await page.evaluate(() => {
      const footer = document.querySelector('[data-testid="book-footer-bar"]')?.getBoundingClientRect();
      const audio = document.querySelector('[data-testid="audio-studio-bar"]')?.getBoundingClientRect();
      return footer && audio ? Math.round(audio.top - footer.bottom) : -999;
    });
    assert.ok(desktopFlipGap >= 2, `Book-Flip footer must clear AudioStudioBar cleanly, got gap=${desktopFlipGap}px`);

    await page.waitForSelector('[data-testid="audio-segment-scrubber"]');
    const liveStatusText = (await page.textContent('[data-testid="audio-status-text"]')) || '';
    assert.ok(liveStatusText.includes('正在朗读 · 第'), `Expected clean live reading status, got: ${liveStatusText}`);
    assert.ok(!/HIT-GCS|PREFETCH|BSB-GCS|STUDIO-MUSICAL/i.test(liveStatusText));

    // Let the 280ms Book-Flip CSS transition settle, then snapshot the visible anchor verse on Spread 1
    await page.waitForTimeout(380);
    const anchorBeforeSwitch = await page.evaluate(() => {
      const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
      if (!vp) return null;
      for (const el of document.querySelectorAll('[id^="v-"]')) {
        const r = el.getClientRects()[0];
        if (r && r.left >= vp.left - 4 && r.left < vp.right - 8 && r.width > 0) {
          return Number(el.id.slice(2));
        }
      }
      return null;
    });
    assert.ok(anchorBeforeSwitch && anchorBeforeSwitch > 1);
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-en-only"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), 'English');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="verse-row-"].is-active-audio').length === 0,
      null,
      { timeout: 3000 },
    );
    await page.waitForSelector('[data-testid="audio-play-btn"]');
    await page.waitForFunction(
      (anchor) => {
        const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
        const el = document.getElementById(`v-${anchor}`);
        const r = el?.getClientRects()[0];
        return Boolean(vp && r && r.left >= vp.left - 12 && r.left < vp.right - 4);
      },
      anchorBeforeSwitch,
      { timeout: 3000 },
    );
    const pageAfterEnSwitch = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(!/^第 1[–\s/]/.test(pageAfterEnSwitch), `ZH->EN must keep anchor page, got: ${pageAfterEnSwitch}`);

    await page.click('[data-testid="audio-hub-btn"]');
    assert.equal(await page.getAttribute('[data-testid="audio-track-bsb:souer"]', 'aria-pressed'), 'true');
    await page.keyboard.press('Escape');

    // Exit Book-Flip via top toggle (redundant footer 滚动 button removed), restore bilingual, test voice switch stops cleanly, then close audio bar
    assert.equal(await page.locator('[data-testid="exit-flip-mode-btn"]').count(), 0);
    await page.click('[data-testid="reading-mode-toggle-btn"]');
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-parallel"]');
    await page.click('[data-testid="audio-hub-btn"]');
    assert.equal(await page.getAttribute('[data-testid="audio-track-zh:voice_a9q5t4vjrjca"]', 'aria-pressed'), 'true');
    await page.click('[data-testid="audio-track-zh:voice_lce9ffuevaxv"]');
    await page.keyboard.press('Escape');
    assert.ok(((await page.textContent('[data-testid="audio-hub-track-label"]')) || '').includes('诗意女声'));
    await page.click('[data-testid="audio-hub-btn"]');
    await page.click('[data-testid="audio-track-zh:voice_a9q5t4vjrjca"]');
    await page.keyboard.press('Escape');
    await page.click('[data-testid="audio-close-btn"]');

    // =========================================================================
    // 4. SEARCH BRIDGE, BOOK DRAWER SPLIT-PANE, LUKE 1 POETRY, GENESIS 1 & DARK MODE
    // =========================================================================
    await page.click('[data-testid="search-btn"]');
    await page.waitForSelector('[data-testid="search-input"]');
    await page.fill('[data-testid="search-input"]', '必不致缺乏');
    await page.click('[data-testid="search-submit-btn"]');
    await page.waitForSelector('[data-testid="search-hit-PSA-23-1"]');
    assert.ok((await page.locator('[data-testid="cuv-bridge-badge"]').count()) >= 1);
    await page.click('[data-testid="search-hit-PSA-23-1"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('诗篇'));
    assert.ok((await page.textContent('[data-testid="verse-row-1"]')).includes('一无所缺'));

    // Book Drawer Split-Pane on Desktop (sticky sections, recent chapters, visited dot, whole-Bible progress, no legacy tabs)
    await page.click('[data-testid="book-picker-btn"]');
    assert.equal(await page.locator('[data-testid="tab-featured-books"]').count(), 0, 'Legacy book drawer tabs removed');
    await page.waitForSelector('[data-testid="drawer-bible-progress"]');
    await page.waitForSelector('[data-testid="recent-chapters-section"]');
    await page.waitForSelector('[data-testid="recent-chapter-RUT-1"]');
    await page.waitForSelector('[data-testid="book-studio-badge-RUT"]');
    await page.waitForSelector('[data-testid="book-studio-badge-LUK"]');
    await page.waitForSelector('[data-testid="book-zh-audio-badge-JHN"]');
    await page.click('[data-testid="book-tile-RUT"]');
    assert.equal(await page.getAttribute('[data-testid="chapter-btn-RUT-1"]', 'data-visited'), 'true');
    await page.click('[data-testid="book-tile-EXO"]');
    await page.waitForSelector('[data-testid="chapter-btn-EXO-1"]');
    const desktopSplitVisible = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="book-drawer-dialog"]')?.getBoundingClientRect();
      const ch1 = document.querySelector('[data-testid="chapter-btn-EXO-1"]')?.getBoundingClientRect();
      return Boolean(dlg && ch1) && ch1.top >= dlg.top && ch1.bottom <= dlg.bottom && ch1.left >= dlg.left && ch1.right <= dlg.right;
    });
    assert.equal(desktopSplitVisible, true, 'Desktop BookDrawer must display Chapter 1 beside books');

    await page.fill('[data-testid="book-filter-input"]', '路加');
    await page.click('[data-testid="book-tile-LUK"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-1"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-10"]');
    assert.equal(await page.locator('[data-testid="chapter-studio-dot-LUK-11"]').count(), 0);
    await page.click('[data-testid="chapter-btn-LUK-1"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('路加福音'));
    const lukCanticles = await page.textContent('[data-testid="studio-canticles-row"]');
    assert.ok(lukCanticles.includes('尊主颂') && lukCanticles.includes('撒迦利亚颂'));

    // Poetry stanza in single-language mode on Luke 1
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-en-only"]');
    await page.waitForSelector('[data-testid="poetry-stanza"]');
    assert.ok((await page.locator('[data-testid="poetry-stanza"]').count()) >= 1);
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-parallel"]');

    // Dark Mode toggle + Reading Font pickers (SiYuanHeiTi & Roboto) + UI Language toggle + PWA Refresh + About modal
    await page.click('[data-testid="settings-btn"]');
    await page.waitForSelector('[data-testid="refresh-app-btn"]');
    await page.click('[data-testid="zhfont-sans-btn"]');
    await page.click('[data-testid="enfont-roboto-btn"]');
    const fontCheck = await page.evaluate(() => {
      const root = document.getElementById('top');
      const cs = root ? getComputedStyle(root) : null;
      return {
        zhAttr: root?.getAttribute('data-zh-font'),
        enAttr: root?.getAttribute('data-en-font'),
        zhVar: cs?.getPropertyValue('--font-serif-zh') || '',
        enVar: cs?.getPropertyValue('--font-serif-en') || '',
        zhLink: document.getElementById('mbs-font-zh-sans')?.getAttribute('href') || '',
        enLink: document.getElementById('mbs-font-en-roboto')?.getAttribute('href') || '',
      };
    });
    assert.equal(fontCheck.zhAttr, 'sans');
    assert.equal(fontCheck.enAttr, 'roboto');
    assert.ok(fontCheck.zhVar.includes('Noto Sans SC'), `Expected SiYuanHeiTi (Noto Sans SC), got: ${fontCheck.zhVar}`);
    assert.ok(fontCheck.enVar.includes('Roboto'), `Expected Roboto, got: ${fontCheck.enVar}`);
    assert.ok(fontCheck.zhLink.includes('Noto+Sans+SC'), `Expected lazy Noto Sans SC stylesheet, got: ${fontCheck.zhLink}`);
    assert.ok(fontCheck.enLink.includes('Roboto'), `Expected lazy Roboto stylesheet, got: ${fontCheck.enLink}`);
    await page.click('[data-testid="zhfont-serif-btn"]');
    await page.click('[data-testid="enfont-serif-btn"]');
    await page.click('[data-testid="theme-dark-btn"]');
    assert.equal(await page.getAttribute('meta[name="color-scheme"]', 'content'), 'dark');
    await page.click('[data-testid="uilang-en-btn"]');
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
    assert.ok(((await page.textContent('.brand-label-text')) || '').includes('Joyful Reader'));
    await page.click('[data-testid="uilang-auto-btn"]');
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'zh-Hans');
    await page.click('[data-testid="open-about-from-settings"]');
    await page.waitForSelector('[data-testid="about-dialog"][open]');
    await page.waitForSelector('[data-testid="about-refresh-app-btn"]');
    await page.waitForSelector('[data-testid="about-feedback-link"]');
    await page.keyboard.press('Escape');

    // Clean semantic URL + browser Back button (popstate) + Studio Drama banner + Presentation Mode + ?play=1 & ?plan= deep links
    await page.goto(`${baseUrl}/RUT/1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="studio-drama-banner"]');
    await page.waitForSelector('[data-testid="drama-banner-present-btn"]');
    await page.click('[data-testid="drama-banner-present-btn"]');
    await page.waitForSelector('[data-testid="presentation-mode"]');
    assert.equal(await page.getAttribute('[data-testid="presentation-mode"]', 'data-present-theme'), 'dark');
    await page.click('[data-testid="present-theme-toggle"]');
    assert.equal(await page.getAttribute('[data-testid="presentation-mode"]', 'data-present-theme'), 'light');
    await page.click('[data-testid="present-font-inc"]');
    await page.click('[data-testid="present-verse-16"]');
    const presentV16Class = await page.getAttribute('[data-testid="present-verse-16"]', 'class');
    assert.ok((presentV16Class || '').includes('is-spotlight'), 'Clicking a verse in Presentation Mode must spotlight it');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-testid="presentation-mode"]').count(), 0, 'Escape must exit Presentation Mode cleanly');

    await page.waitForSelector('[data-testid="chapter-share-btn"]');
    await page.click('[data-testid="header-next-chapter"]');
    await page.waitForFunction(() => window.location.pathname === '/RUT/2');
    await page.goBack();
    await page.waitForFunction(() => window.location.pathname === '/RUT/1');
    await page.waitForFunction(() => document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('第 1 章'));

    await page.goto(`${baseUrl}/RUT/1?v=16&play=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="deeplink-play-cta"]');
    await page.click('[data-testid="deeplink-play-btn"]');
    await page.waitForSelector('[data-testid="audio-studio-bar"]');
    await page.click('[data-testid="audio-close-btn"]');

    await page.goto(`${baseUrl}/?plan=luke-drama`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="reading-plans-dialog"][open]');
    assert.equal(await page.getAttribute('[data-testid="plan-tab-luke-drama"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-testid="plan-share-btn"]');
    await page.keyboard.press('Escape');

    // Notebook JSON Backup & Restore controls visible
    await page.click('[data-testid="notebook-btn"]');
    await page.waitForSelector('[data-testid="notebook-backup-json-btn"]');
    await page.waitForSelector('[data-testid="notebook-restore-json-btn"]');
    await page.keyboard.press('Escape');

    // =========================================================================
    // 5. MOBILE 390×844 ERGONOMICS — Bottom VerseSheet, 44px Targets, Long Book (1CO 13)
    // =========================================================================
    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[mobile] ${msg.text()}`);
    });
    mobilePage.on('pageerror', (err) => pageErrors.push(`[mobile] ${err.message}`));
    await mobilePage.route('**/api/tts/stream', async (route) => {
      await route.fulfill({ status: 200, headers: { 'Content-Type': 'audio/wav' }, body: mockTtsWav });
    });
    await mobilePage.route('**/api/studio-audio/*/*/*', async (route) => {
      await route.fulfill({ status: 200, headers: { 'Content-Type': 'audio/wav' }, body: mockTtsWav });
    });

    await mobilePage.goto(`${baseUrl}/?book=RUT&ch=1`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="verse-row-1"]');
    const mobileReadMetrics = await mobilePage.evaluate(() => {
      const topBar = document.querySelector('.top-bar')?.getBoundingClientRect();
      const left = document.querySelector('.top-bar-left')?.getBoundingClientRect();
      const right = document.querySelector('.top-bar-right')?.getBoundingClientRect();
      const smallButtons = Array.from(document.querySelectorAll('button'))
        .map((b) => ({
          id: b.getAttribute('data-testid') || b.textContent?.trim().slice(0, 12) || 'btn',
          rect: b.getBoundingClientRect(),
        }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0 && rect.height < 43.5)
        .map(({ id, rect }) => `${id}:${Math.round(rect.height)}px`);
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        topBarHeight: topBar ? Math.round(topBar.height) : 999,
        audioBarCount: document.querySelectorAll('[data-testid="audio-studio-bar"]').length,
        headerGap: left && right ? Math.round(right.left - left.right) : -999,
        smallButtons,
      };
    });
    assert.equal(mobileReadMetrics.overflowX, 0, `Mobile horizontal overflow: ${mobileReadMetrics.overflowX}px`);
    assert.ok(mobileReadMetrics.topBarHeight <= 60, `Mobile top bar too tall: ${mobileReadMetrics.topBarHeight}px`);
    assert.equal(mobileReadMetrics.audioBarCount, 0, 'Mobile default must hide AudioStudioBar');
    assert.ok(mobileReadMetrics.headerGap >= 2, `Mobile header collision: ${mobileReadMetrics.headerGap}px`);
    assert.deepEqual(mobileReadMetrics.smallButtons, [], `Mobile buttons < 44px: ${mobileReadMetrics.smallButtons.join(', ')}`);

    // Mobile VerseSheet opens as a bottom sheet (top > 844 * 0.25) and never covers the header
    await mobilePage.click('[data-testid="verse-row-1"]');
    await mobilePage.waitForSelector('[data-testid="verse-sheet"]');
    const mobileSheetMetrics = await mobilePage.evaluate(() => {
      const sheet = document.querySelector('[data-testid="verse-sheet"]')?.getBoundingClientRect();
      const topBar = document.querySelector('.top-bar')?.getBoundingClientRect();
      const smallSheetBtns = Array.from(document.querySelectorAll('[data-testid="verse-sheet"] button'))
        .map((b) => ({ id: b.getAttribute('data-testid') || 'btn', h: b.getBoundingClientRect().height }))
        .filter(({ h }) => h > 0 && h < 43.5);
      return {
        top: sheet ? Math.round(sheet.top) : 0,
        bottom: sheet ? Math.round(sheet.bottom) : 0,
        barBottom: topBar ? Math.round(topBar.bottom) : 0,
        smallSheetBtns,
      };
    });
    assert.ok(mobileSheetMetrics.top > 844 * 0.25, `Mobile sheet must sit at bottom, got top=${mobileSheetMetrics.top}`);
    assert.ok(mobileSheetMetrics.top > mobileSheetMetrics.barBottom, 'Mobile sheet must not cover header');
    assert.deepEqual(mobileSheetMetrics.smallSheetBtns, [], 'All mobile sheet buttons must be >= 44px');
    await mobilePage.click('[data-testid="sheet-close"]');
    assert.equal(await mobilePage.locator('[data-testid="verse-sheet"]').count(), 0);

    // Mobile Tab Bar (B1): present, >= 44px tall, opens Plans / Notebook / Search dialogs
    await mobilePage.waitForSelector('[data-testid="mobile-tab-bar"]');
    const tabBarMetrics = await mobilePage.evaluate(() => {
      const bar = document.querySelector('[data-testid="mobile-tab-bar"]')?.getBoundingClientRect();
      const btns = Array.from(document.querySelectorAll('[data-testid="mobile-tab-bar"] button')).map((b) => ({
        id: b.getAttribute('data-testid'),
        h: Math.round(b.getBoundingClientRect().height),
      }));
      return { height: bar ? Math.round(bar.height) : 0, btns };
    });
    assert.ok(tabBarMetrics.height >= 44, `Mobile tab bar too short: ${tabBarMetrics.height}px`);
    assert.equal(tabBarMetrics.btns.length, 4, 'Expected 4 mobile tabs');
    for (const btn of tabBarMetrics.btns) {
      assert.ok(btn.h >= 44, `Tab ${btn.id} under 44px: ${btn.h}px`);
    }
    await mobilePage.click('[data-testid="tab-plans"]');
    await mobilePage.waitForSelector('[data-testid="reading-plans-dialog"][open]');
    await mobilePage.keyboard.press('Escape');
    await mobilePage.click('[data-testid="tab-notebook"]');
    await mobilePage.waitForSelector('[data-testid="study-notebook-dialog"][open]');
    await mobilePage.keyboard.press('Escape');
    await mobilePage.click('[data-testid="tab-search"]');
    await mobilePage.waitForSelector('[data-testid="search-dialog"][open]');
    await mobilePage.keyboard.press('Escape');
    // Temporary mobile tools row in Settings removed now that tab bar is live; PWA Refresh & About stay visible >= 44px
    await mobilePage.click('[data-testid="settings-btn"]');
    assert.equal(await mobilePage.locator('[data-testid="open-plans-from-settings"]').count(), 0);
    await mobilePage.waitForSelector('[data-testid="refresh-app-btn"]');
    const mobSettingsFooterMetrics = await mobilePage.evaluate(() => {
      const refBtn = document.querySelector('[data-testid="refresh-app-btn"]')?.getBoundingClientRect();
      const aboutBtn = document.querySelector('[data-testid="open-about-from-settings"]')?.getBoundingClientRect();
      return {
        refreshH: refBtn ? Math.round(refBtn.height) : 0,
        refreshW: refBtn ? Math.round(refBtn.width) : 0,
        aboutH: aboutBtn ? Math.round(aboutBtn.height) : 0,
        aboutW: aboutBtn ? Math.round(aboutBtn.width) : 0,
      };
    });
    assert.ok(
      mobSettingsFooterMetrics.refreshW > 0 && mobSettingsFooterMetrics.refreshH >= 44,
      `Mobile Refresh button must be visible and >= 44px, got ${JSON.stringify(mobSettingsFooterMetrics)}`,
    );
    assert.ok(
      mobSettingsFooterMetrics.aboutW > 0 && mobSettingsFooterMetrics.aboutH >= 44,
      `Mobile About link must be visible and >= 44px, got ${JSON.stringify(mobSettingsFooterMetrics)}`,
    );
    await mobilePage.keyboard.press('Escape');

    // Mobile BookDrawer 2-tap inline accordion: tap book-tile-EXO -> chapter-btn-EXO-1 appears inline -> tap navigates!
    await mobilePage.click('[data-testid="book-picker-btn"]');
    await mobilePage.waitForSelector('[data-testid="recent-chapter-RUT-1"]');
    await mobilePage.locator('[data-testid="book-tile-EXO"]').scrollIntoViewIfNeeded();
    await mobilePage.click('[data-testid="book-tile-EXO"]');
    await mobilePage.waitForSelector('[data-testid="inline-chapters-EXO"] [data-testid="chapter-btn-EXO-1"]');
    await mobilePage.click('[data-testid="chapter-btn-EXO-1"]');
    await mobilePage.waitForFunction(() =>
      document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('出埃及记'),
    );

    // Long book name `1CO 13` (哥林多前书 13) + Audio Bar + Book-Flip on 390×844
    await mobilePage.goto(`${baseUrl}/?book=1CO&ch=13`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="verse-row-1"]');
    await mobilePage.click('[data-testid="listen-btn"]');
    await mobilePage.waitForSelector('[data-testid="audio-studio-bar"]');
    await mobilePage.click('[data-testid="settings-btn"]');
    await mobilePage.click('[data-testid="mode-flip-btn"]');
    await mobilePage.keyboard.press('Escape');
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    await mobilePage.waitForTimeout(300);

    const mobileListenFlip = await mobilePage.evaluate(() => {
      const left = document.querySelector('.top-bar-left')?.getBoundingClientRect();
      const right = document.querySelector('.top-bar-right')?.getBoundingClientRect();
      const footer = document.querySelector('[data-testid="book-footer-bar"]')?.getBoundingClientRect();
      const audio = document.querySelector('[data-testid="audio-studio-bar"]')?.getBoundingClientRect();
      const tabBar = document.querySelector('[data-testid="mobile-tab-bar"]')?.getBoundingClientRect();
      const audioMain = document.querySelector('.audio-main-row')?.getBoundingClientRect();
      const smallButtons = Array.from(document.querySelectorAll('button'))
        .map((b) => ({
          id: b.getAttribute('data-testid') || b.textContent?.trim().slice(0, 12) || 'btn',
          rect: b.getBoundingClientRect(),
        }))
        .filter(({ rect }) => rect.width > 0 && rect.height > 0 && rect.height < 43.5)
        .map(({ id, rect }) => `${id}:${Math.round(rect.height)}px`);
      return {
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        audioBarHeight: audio ? Math.round(audio.height) : 999,
        audioMainHeight: audioMain ? Math.round(audioMain.height) : 999,
        headerGap: left && right ? Math.round(right.left - left.right) : -999,
        footerToAudioGap: footer && audio ? Math.round(audio.top - footer.bottom) : -999,
        audioToTabGap: audio && tabBar ? Math.round(tabBar.top - audio.bottom) : -999,
        smallButtons,
      };
    });
    assert.equal(mobileListenFlip.overflowX, 0, `Mobile Flip overflow: ${mobileListenFlip.overflowX}px`);
    assert.ok(mobileListenFlip.audioMainHeight <= 56, `Mobile audio main row wrapped: ${mobileListenFlip.audioMainHeight}px`);
    assert.ok(mobileListenFlip.audioBarHeight <= 96, `Mobile audio bar (with live scrubber) too tall: ${mobileListenFlip.audioBarHeight}px`);
    assert.ok(mobileListenFlip.headerGap >= 2, `1CO 13 header collision: ${mobileListenFlip.headerGap}px`);
    assert.ok(mobileListenFlip.footerToAudioGap >= 2, `Mobile Book-Flip footer clipped: ${mobileListenFlip.footerToAudioGap}px`);
    assert.ok(mobileListenFlip.audioToTabGap >= -1, `Mobile AudioStudioBar overlaps MobileTabBar: ${mobileListenFlip.audioToTabGap}px`);
    assert.deepEqual(mobileListenFlip.smallButtons, [], `Mobile Flip buttons < 44px: ${mobileListenFlip.smallButtons.join(', ')}`);

    // Audio Hub popover fits inside 390×844 viewport & clears AudioStudioBar
    await mobilePage.click('[data-testid="audio-hub-btn"]');
    await mobilePage.waitForSelector('[data-testid="audio-hub-popover"]');
    const mobileHubRect = await mobilePage.evaluate(() => {
      const pop = document.querySelector('[data-testid="audio-hub-popover"]')?.getBoundingClientRect();
      const bar = document.querySelector('[data-testid="audio-studio-bar"]')?.getBoundingClientRect();
      return pop && bar
        ? { left: Math.round(pop.left), right: Math.round(pop.right), top: Math.round(pop.top), bottom: Math.round(pop.bottom), barTop: Math.round(bar.top) }
        : null;
    });
    assert.ok(
      mobileHubRect && mobileHubRect.left >= 0 && mobileHubRect.right <= 390 && mobileHubRect.top >= 0 && mobileHubRect.bottom <= mobileHubRect.barTop + 4,
      `Mobile Audio Hub popover clipped viewport: ${JSON.stringify(mobileHubRect)}`,
    );
    await mobilePage.keyboard.press('Escape');

    const mobPage1 = (await mobilePage.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(mobPage1.startsWith('第 1 /'), `Expected mobile flip page 1, got: ${mobPage1}`);
    await mobilePage.click('[data-testid="book-next-page-btn"]');
    const mobPage2 = (await mobilePage.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(mobPage2.startsWith('第 2 /'), `Expected mobile flip page 2, got: ${mobPage2}`);

    // Mobile 390×844 Mid-Verse Smart Page Turn: a flowing-prose verse crossing a mobile page boundary
    // MUST flip to its continuation page MID-VERSE (while still active), not wait until the next verse!
    const longMockWav = buildSilentWavBuffer(6.0, 8000);
    await mobilePage.unroute('**/api/tts/stream');
    await mobilePage.route('**/api/tts/stream', async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'audio/wav', 'X-Audio-Cache': 'HIT' },
        body: longMockWav,
      });
    });
    await mobilePage.goto(`${baseUrl}/?book=JHN&ch=1`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    await mobilePage.click('[data-testid="lang-menu-btn"]');
    await mobilePage.click('[data-testid="lang-option-zh-only"]');
    // Mount AudioStudioBar first so the mobile Book-Flip viewport height is locked before scanning splits
    await mobilePage.click('[data-testid="listen-btn"]');
    await mobilePage.waitForSelector('[data-testid="audio-studio-bar"]');
    await mobilePage.waitForTimeout(350);
    await mobilePage.click('[data-testid="audio-pause-btn"]');
    await mobilePage.waitForTimeout(200);

    const splitCandidate = await mobilePage.evaluate(() => {
      const track = document.querySelector('.book-track');
      const vp = document.querySelector('.book-viewport');
      if (!track || !vp) return null;
      const trackLeft = track.getBoundingClientRect().left;
      const vpW = Math.max(240, Math.floor(vp.getBoundingClientRect().width));
      const stride = vpW + 28; // mobile single-column gap in computeBookSpreadMetrics

      const verses = Array.from(document.querySelectorAll('[id^="v-"]'));
      for (const el of verses) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
        const bySpread = new Map();
        for (const r of rects) {
          const sp = Math.max(0, Math.floor((Math.max(0, r.left - trackLeft) + 12) / stride));
          bySpread.set(sp, (bySpread.get(sp) || 0) + r.width);
        }
        const entries = Array.from(bySpread.entries()).sort((a, b) => a[0] - b[0]);
        if (entries.length >= 2) {
          const total = entries.reduce((s, [, w]) => s + w, 0);
          const firstShare = entries[0][1] / total;
          if (firstShare >= 0.18 && firstShare <= 0.78) {
            return {
              v: Number(el.id.slice(2)),
              startSpread: entries[0][0],
              endSpread: entries[1][0],
              firstShare: Number(firstShare.toFixed(2)),
            };
          }
        }
      }
      return null;
    });
    assert.ok(splitCandidate, 'Expected at least one split flowing-prose verse across mobile Book-Flip pages on JHN 1');

    // Navigate directly to startSpread via scrubber, start playing the split verse, and assert mid-verse page turn
    await mobilePage.locator('[data-testid="book-page-scrubber"]').evaluate((el, sp) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(sp));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, splitCandidate.startSpread);
    await mobilePage.waitForTimeout(350);
    await mobilePage.click(`[data-testid="verse-row-${splitCandidate.v}"]`);
    await mobilePage.waitForSelector('[data-testid="sheet-play"]');
    await mobilePage.click('[data-testid="sheet-play"]');
    await mobilePage.click('[data-testid="sheet-close"]');

    // Starts on startSpread while split verse is active
    await mobilePage.waitForFunction(
      ({ v, startPage }) => {
        const active = document.querySelector(`[data-testid="verse-row-${v}"]`)?.classList.contains('is-active-audio');
        const ind = (document.querySelector('[data-testid="book-page-indicator"]')?.textContent || '').trim();
        return Boolean(active) && ind.startsWith(`第 ${startPage} /`);
      },
      { v: splitCandidate.v, startPage: splitCandidate.startSpread + 1 },
      { timeout: 4000 },
    );

    // Flips to endSpread MID-VERSE while the EXACT SAME verse is still `.is-active-audio`!
    await mobilePage.waitForFunction(
      ({ v, endPage }) => {
        const active = document.querySelector(`[data-testid="verse-row-${v}"]`)?.classList.contains('is-active-audio');
        const ind = (document.querySelector('[data-testid="book-page-indicator"]')?.textContent || '').trim();
        return Boolean(active) && ind.startsWith(`第 ${endPage} /`);
      },
      { v: splitCandidate.v, endPage: splitCandidate.endSpread + 1 },
      { timeout: 5500 },
    );
    await mobilePage.click('[data-testid="audio-close-btn"]');

    // Clicking Refresh App in mobile Settings cleanly reloads and preserves the active chapter URL
    await mobilePage.click('[data-testid="settings-btn"]');
    await mobilePage.waitForSelector('[data-testid="refresh-app-btn"]');
    await Promise.all([
      mobilePage.waitForNavigation({ waitUntil: 'networkidle' }),
      mobilePage.click('[data-testid="refresh-app-btn"]'),
    ]);
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    assert.ok(
      mobilePage.url().includes('book=JHN&ch=1') || mobilePage.url().includes('/JHN/1'),
      `Expected chapter URL preserved after refresh, got ${mobilePage.url()}`,
    );

    // iPhone 18 Pro (402×815) Book-Flip regression guard: zero right-edge clipping on late pages of LUK 1
    // AND 1-tap maximize (book-immersive-btn) expands reading viewport height cleanly.
    await mobilePage.setViewportSize({ width: 402, height: 815 });
    await mobilePage.click('[data-testid="settings-btn"]');
    await mobilePage.click('[data-testid="font-1.3-btn"]');
    await mobilePage.keyboard.press('Escape');
    await mobilePage.goto(`${baseUrl}/LUK/1`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    await mobilePage.waitForTimeout(300);

    const beforeImmH = await mobilePage.evaluate(
      () => Math.round(document.querySelector('.book-viewport')?.getBoundingClientRect().height || 0),
    );
    await mobilePage.click('[data-testid="book-immersive-btn"]');
    await mobilePage.waitForTimeout(250);
    const immMetrics = await mobilePage.evaluate(() => {
      const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
      return {
        vpTop: Math.round(vp?.top || 0),
        vpH: Math.round(vp?.height || 0),
        tabBarCount: document.querySelectorAll('[data-testid="mobile-tab-bar"]').length,
        immersiveAttr: document.querySelector('[data-testid="book-flip-stage"]')?.getAttribute('data-immersive'),
      };
    });
    assert.equal(immMetrics.immersiveAttr, 'true', 'Immersive toggle must activate data-immersive="true"');
    assert.equal(immMetrics.tabBarCount, 0, 'Immersive Book-Flip must hide mobile tab bar');
    assert.ok(
      immMetrics.vpTop >= 18,
      `Immersive Book-Flip must clear iOS top status-bar shadow (>=18px), got vpTop=${immMetrics.vpTop}`,
    );
    assert.ok(
      immMetrics.vpH >= beforeImmH + 68,
      `Immersive Book-Flip must reclaim >=68px height, got before=${beforeImmH} after=${immMetrics.vpH}`,
    );
    await mobilePage.click('[data-testid="book-immersive-btn"]');
    await mobilePage.waitForSelector('[data-testid="mobile-tab-bar"]');

    // Step to Page 10 of LUK 1 and verify 0px right-edge text clipping (no cumulative sub-pixel column drift)
    for (let i = 0; i < 9; i++) {
      await mobilePage.click('[data-testid="book-next-page-btn"]');
    }
    await mobilePage.waitForTimeout(380);
    const latePageBounds = await mobilePage.evaluate(() => {
      const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
      if (!vp) return null;
      let maxOverR = -999;
      let count = 0;
      for (const el of document.querySelectorAll('.book-track .flow-verse')) {
        const range = document.createRange();
        range.selectNodeContents(el);
        for (const r of range.getClientRects()) {
          if (r.width > 1 && r.height > 1 && r.right > vp.left + 2 && r.left < vp.right - 2) {
            maxOverR = Math.max(maxOverR, r.right - vp.right);
            count++;
          }
        }
      }
      return { count, maxOverR: Number(maxOverR.toFixed(2)) };
    });
    assert.ok(
      latePageBounds && latePageBounds.count > 0 && latePageBounds.maxOverR <= 0.5,
      `Late Book-Flip page text clipped on right edge: ${JSON.stringify(latePageBounds)}`,
    );

    // Matthew 26 Book-Flip regression guard: locked 100dvh viewport (no vertical rubber-band pushing .top-bar),
    // fixed full-width .top-bar + first-child .ios-pwa-top-sentinel (prevents iOS 26/27 PWA top-edge blur),
    // AND every section heading stays atomic on 1 column (never sliced at bottom or clipped at top boundary).
    await mobilePage.goto(`${baseUrl}/MAT/26`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    await mobilePage.waitForTimeout(300);
    const mat26Audit = await mobilePage.evaluate(() => {
      const vp = document.querySelector('.book-viewport')?.getBoundingClientRect();
      const trR = document.querySelector('.book-track')?.getBoundingClientRect();
      const topBarEl = document.querySelector('.top-bar');
      const topBarR = topBarEl?.getBoundingClientRect();
      const stageR = document.querySelector('.reader-stage-flip')?.getBoundingClientRect();
      const sentinel = document.body.firstElementChild;
      const statusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content') || '';
      const docOverflowY = document.documentElement.scrollHeight - window.innerHeight;
      if (!vp || !trR || !topBarEl || !topBarR || !stageR) return null;
      const stride = Math.floor(vp.width) + 28;
      const broken = [];
      const all = Array.from(document.querySelectorAll('.book-track .section-heading-row'));
      for (const el of all) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
        const box = el.getBoundingClientRect();
        const cols = [...new Set(rects.map((r) => Math.floor((r.left - trR.left + 8) / stride)))];
        const topRel = box.top - trR.top;
        const botRel = box.bottom - trR.top;
        if (cols.length !== 1 || box.height > 90 || topRel < -1 || botRel > vp.height + 1) {
          broken.push({ text: el.textContent?.trim(), cols, h: Math.round(box.height), topRel: Math.round(topRel), botRel: Math.round(botRel) });
        }
      }
      return {
        docOverflowY,
        totalHeadings: all.length,
        broken,
        hasFirstChildSentinel: Boolean(sentinel?.classList.contains('ios-pwa-top-sentinel')),
        statusMeta,
        topBarPos: getComputedStyle(topBarEl).position,
        topBarTop: Math.round(topBarR.top),
        topBarWidthRatio: Number((topBarR.width / window.innerWidth).toFixed(2)),
        topBarHeight: Math.round(topBarR.height),
        stageClearsTopBar: Math.round(stageR.top - topBarR.bottom),
      };
    });
    assert.ok(
      mat26Audit && mat26Audit.totalHeadings >= 8 && mat26Audit.broken.length === 0,
      `Matthew 26 section headings split or clipped: ${JSON.stringify(mat26Audit)}`,
    );
    assert.ok(
      mat26Audit.docOverflowY <= 1,
      `Book-Flip document must lock to 100dvh without vertical overflow, got ${mat26Audit.docOverflowY}px`,
    );
    assert.equal(mat26Audit.hasFirstChildSentinel, true, 'body first child must be .ios-pwa-top-sentinel');
    assert.notEqual(mat26Audit.statusMeta, 'black-translucent', 'status bar meta must not be black-translucent');
    assert.equal(mat26Audit.topBarPos, 'fixed', `Book-Flip .top-bar must stay position: fixed for WebKit top-edge check, got ${mat26Audit.topBarPos}`);
    assert.ok(
      mat26Audit.topBarTop === 0 && mat26Audit.topBarWidthRatio >= 0.9 && mat26Audit.topBarHeight > 10,
      `Book-Flip .top-bar must satisfy WebKit fixed top-edge rules: ${JSON.stringify(mat26Audit)}`,
    );
    assert.ok(
      mat26Audit.stageClearsTopBar >= -1,
      `Book-Flip stage must start below fixed .top-bar without overlap, got ${mat26Audit.stageClearsTopBar}px`,
    );
    await mobilePage.close();

    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log(
      `E2E headless browser suite PASSED (Phase 4 complete: MobileTabBar [tabH=${tabBarMetrics.height}px, audioToTabGap=${mobileListenFlip.audioToTabGap}px], 2-tap BookDrawer + recent/visited, ChapterChips + InsightSheet, grouped Audio Hub + persisted speed, VerseSheet [dock=360px, mobSheetTop=${mobileSheetMetrics.top}px], Mobile 390x844 [top=${mobileReadMetrics.topBarHeight}px, audio=${mobileListenFlip.audioBarHeight}px, footerGap=${mobileListenFlip.footerToAudioGap}px, 1CO13Gap=${mobileListenFlip.headerGap}px, midVerseTurn=v${splitCandidate.v} p${splitCandidate.startSpread + 1}->p${splitCandidate.endSpread + 1} @${Math.round(splitCandidate.firstShare * 100)}%], 0 errors).`,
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
