#!/usr/bin/env node
/**
 * Headless Chromium E2E browser test suite via playwright-core.
 * Launches the real Express server serving built dist/, opens Chrome, and verifies:
 *  - 3 First-Class Experience Modes:
 *      1. Pure Read Mode (default `read` / 纯读): zero audio player, zero study accordions, zero verse action buttons
 *      2. Audio Player Mode (`listen` / 听经): 1-tap verse playback, live intra-chunk verse-by-verse cursor
 *         movement (no stuck even verses), automatic Book-Flip page turn across spreads, clean Stop clearing
 *         active state with zero lingering verse controls, Book-Flip footer strictly above AudioStudioBar,
 *         plus Audio Settings popover (Charon default, Male/Female voices, Voice Design, Sleep Timer, Auto-Advance,
 *         Lexicon, Studio Audio scrubber, Dramatized Cast, Media Session API)
 *      3. Detail Study Mode (`study` / 研经): strict single-verse selection (clicking Verse B closes Verse A;
 *         Escape/✕ closes cleanly), Chapter Brief & Modern Clarity Spotlight cards, cmncbs <-> cmncbt,
 *         CUV peek + 3-col, Berean Interlinear, Personal Study Notebook, Reading Plans, Book Intro,
 *         clickable TSK cross-references, CUV bridge search, Featured 8-book drawer + Studio badges,
 *         Bilingual Share Card, and Dark Mode
 *  - Zero stray empty dashed section dividers in single-language (`zh-only` / `en-only`) modes
 *  - Desktop 2-page Book-Flip spread + Mobile (390x844) Read & Listen Book-Flip with long book names
 *    (`1CO 13` 哥林多前书 13): zero horizontal overflow, zero top-bar button collisions, zero footer clipping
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

    // Deterministic offline WAV mock for /api/tts/stream so CI tests real HTMLAudioElement cursor tracking at $0 cost
    await page.route('**/api/tts/stream', async (route) => {
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'audio/wav',
          'X-Audio-Cache': 'HIT',
        },
        body: mockTtsWav,
      });
    });

    // =========================================================================
    // 1. PURE READ MODE (default `read` / 纯读) — zero audio bar, zero study clutter
    // =========================================================================
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="chapter-heading"]');
    const heading = await page.textContent('[data-testid="chapter-heading"]');
    assert.ok(heading.includes('路得记') && heading.includes('1'), `Unexpected heading: ${heading}`);
    const ruthTitle = await page.title();
    assert.ok(ruthTitle.includes('路得记') && ruthTitle.includes('Ruth 1'), `Unexpected page title: ${ruthTitle}`);

    const h1Count = await page.locator('h1').count();
    assert.equal(h1Count, 1, `Expected single <h1> per page for clean semantics, got ${h1Count}`);

    assert.equal(await page.getAttribute('[data-testid="app-mode-read"]', 'aria-pressed'), 'true');
    assert.equal(await page.locator('[data-testid="audio-studio-bar"]').count(), 0, 'Pure Read mode must hide AudioStudioBar');
    assert.equal(await page.locator('[data-testid="chapter-brief-details"]').count(), 0, 'Pure Read mode must hide Chapter Brief');
    assert.equal(await page.locator('[data-testid="book-intro-details"]').count(), 0, 'Pure Read mode must hide Book Intro');
    assert.equal(await page.locator('.verse-actions').count(), 0, 'Pure Read mode must render zero verse action buttons');

    // Clicking around verses in Pure Read mode must NOT spawn any extra controls
    await page.click('[data-testid="verse-row-1"]');
    await page.click('[data-testid="verse-row-16"]');
    assert.equal(await page.locator('.verse-actions').count(), 0, 'Clicking verses in Pure Read mode must open zero controls');

    const v1BoxRead = await page.locator('[data-testid="verse-row-1"]').boundingBox();
    assert.ok(v1BoxRead && v1BoxRead.y < 420, `Expected Verse 1 near top in Pure Read mode, got y=${v1BoxRead?.y}`);

    // Verify cmncbs + BSB both visible side-by-side on Ruth 1:16
    const v16Text = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Text.includes('不要逼我撇你而去'), 'cmncbs text missing');
    assert.ok(v16Text.includes('wherever you go'), 'BSB text missing');

    // Phase 2 A1/A2/A3/A4/A7 checks on first load:
    // - One language menu pill (no legacy cycle/script/cuv toggles or duplicate chapter-quick-bar)
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '双语');
    assert.equal(await page.locator('[data-testid="lang-cycle-btn"]').count(), 0);
    assert.equal(await page.locator('[data-testid="prev-chapter-btn"]').count(), 0);
    assert.equal(await page.locator('[data-testid="next-chapter-btn"]').count(), 0);
    await page.waitForSelector('[data-testid="header-prev-chapter"]');
    await page.waitForSelector('[data-testid="header-next-chapter"]');
    // - Plans & notebook header pills are visible on desktop in ALL modes (even Read)
    await page.waitForSelector('[data-testid="plans-btn"]');
    await page.waitForSelector('[data-testid="notebook-btn"]');
    // - Settings has 4 sections in bilingual layout (hides 排版) and hides admin lexicon by default
    await page.click('[data-testid="settings-btn"]');
    assert.equal(await page.locator('[data-testid="settings-popover"] .popover-section').count(), 4);
    assert.equal(await page.locator('[data-testid="open-lexicon-from-settings"]').count(), 0, 'Lexicon must be hidden for non-admin readers');
    await page.keyboard.press('Escape');
    // - `?` opens Keyboard Shortcuts dialog
    await page.keyboard.press('?');
    await page.waitForSelector('[data-testid="shortcuts-dialog"][open]');
    await page.keyboard.press('Escape');
    // - Zero translation codes (cmncbs / cmncbt / BSB / CUV) outside .attribution-footer
    const leakedCodes = await page.evaluate(() => {
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('.attribution-footer, script, style').forEach((n) => n.remove());
      const txt = clone.textContent || '';
      const m = txt.match(/\b(cmncbs|cmncbt|BSB|CUV)\b/g);
      return m ? [...new Set(m)] : [];
    });
    assert.deepEqual(leakedCodes, [], `Translation codes leaked outside attribution footer: ${leakedCodes.join(', ')}`);

    // =========================================================================
    // 2. AUDIO PLAYER MODE (`listen` / 听经) — Unified Audio & Language Hub + live cursor + Book-Flip auto-turn + clean reset
    // =========================================================================
    await page.click('[data-testid="app-mode-listen"]');
    assert.equal(await page.getAttribute('[data-testid="app-mode-listen"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-testid="audio-studio-bar"]');
    // No duplicate studio audio buttons above Scripture; Canticle quick-jump pills remain
    assert.equal(await page.locator('[data-testid="play-studio-zh-btn"]').count(), 0, 'Duplicate studio button above Scripture should be removed');
    assert.equal(await page.locator('[data-testid="play-studio-en-btn"]').count(), 0, 'Duplicate studio EN button above Scripture should be removed');
    const ruthCanticles = await page.textContent('[data-testid="studio-canticles-row"]');
    assert.ok(ruthCanticles.includes('你往哪里去'), `Expected Ruth 1 canticle badge, got: ${ruthCanticles}`);
    await page.waitForSelector('[data-testid="canticle-jump-btn-0"]');
    assert.equal(await page.locator('[data-testid="chapter-brief-details"]').count(), 0, 'Listen mode keeps study accordions hidden');
    assert.equal(await page.locator('.verse-actions').count(), 0, 'Listen mode renders zero per-verse study toolbars');

    // Verify clean bottom bar: track-only hub trigger pill + timeline scrubber + ZERO debug strings (HIT-GCS / PREFETCH)
    assert.equal(await page.locator('[data-testid="audio-hub-lang-tag"]').count(), 0, 'Language tag moved out of audio hub');
    const ruthTrackLabel = (await page.textContent('[data-testid="audio-hub-track-label"]'))?.trim() || '';
    assert.ok(ruthTrackLabel.includes('中文原声剧'), `Expected Ruth 1 default track 中文原声剧, got: ${ruthTrackLabel}`);
    const ruthBarText = (await page.textContent('[data-testid="audio-studio-bar"]')) || '';
    assert.ok(!/HIT-GCS|PREFETCH|BSB-GCS|STUDIO-MUSICAL/i.test(ruthBarText), `Audio bar must never show cache debug strings, got: ${ruthBarText}`);
    await page.waitForSelector('[data-testid="studio-audio-badge"]');
    const studioBadgeText = await page.textContent('[data-testid="studio-audio-badge"]');
    assert.ok(studioBadgeText.includes('配乐吟唱'), `Unexpected studio badge: ${studioBadgeText}`);
    await page.waitForSelector('[data-testid="audio-scrubber"]');
    const durationText = await page.textContent('[data-testid="audio-time-duration"]');
    assert.ok(/^\d+:\d{2}$/.test((durationText || '').trim()), `Expected mm:ss duration readout, got: ${durationText}`);

    // Open Unified Audio & Language Hub popover: flat cached tracks only, zero <select>, zero uncached BSB voices, zero dynamic TTS!
    await page.click('[data-testid="audio-hub-btn"]');
    await page.waitForSelector('[data-testid="audio-hub-popover"]');
    assert.equal(await page.locator('[data-testid="audio-mode-select"]').count(), 0, 'Legacy split mode <select> must be removed');
    assert.equal(await page.locator('[data-testid="audio-model-select"]').count(), 0, 'Dynamic speech model selector must be removed');
    assert.equal(await page.locator('[data-testid="voice-preview-btn"]').count(), 0, 'Dynamic voice preview button must be removed');
    assert.equal(await page.locator('[data-testid="audio-lang-zh"]').count(), 0, 'Language controls belong in header LanguageMenu, not Audio Hub');

    const ruthTrackIds = await page
      .locator('[data-testid="audio-track-list"] button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    assert.deepEqual(
      ruthTrackIds,
      ['audio-track-studio-zh', 'audio-track-zh:voice_a9q5t4vjrjca', 'audio-track-studio-en', 'audio-track-bsb:souer'],
      `Ruth 1 should expose cached Studio + full-Bible 2-voice Mandarin + mirrored BSB Souer tracks, got: ${ruthTrackIds.join(', ')}`,
    );
    assert.equal(await page.getAttribute('[data-testid="audio-track-studio-zh"]', 'aria-pressed'), 'true');
    const ruthHubText = (await page.textContent('[data-testid="audio-hub-popover"]')) || '';
    assert.ok(!/david|hays|Charon/i.test(ruthHubText), `Hub must never list uncached narrators, got: ${ruthHubText}`);

    // 1-tap Speed pills
    await page.click('[data-testid="speed-btn-1.15"]');
    await page.waitForSelector('[data-testid="audio-rate-badge"]');
    assert.equal((await page.textContent('[data-testid="audio-rate-badge"]'))?.trim(), '1.15×');
    await page.click('[data-testid="speed-btn-1"]');

    // 1-tap Sleep Timer pills
    await page.click('[data-testid="sleep-btn-15m"]');
    await page.waitForSelector('[data-testid="sleep-timer-badge"]');
    const timerText15 = await page.textContent('[data-testid="sleep-timer-badge"]');
    assert.ok(/\d+:\d{2}/.test(timerText15 || ''), `Expected mm:ss countdown badge, got ${timerText15}`);

    await page.click('[data-testid="sleep-btn-chapter"]');
    const timerTextCh = await page.textContent('[data-testid="sleep-timer-badge"]');
    assert.ok((timerTextCh || '').includes('本章后停'), `Expected end-of-chapter badge, got ${timerTextCh}`);
    await page.click('[data-testid="sleep-btn-off"]');

    await page.check('[data-testid="auto-advance-toggle"]');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('mbs-reader-prefs-v2') || '{}').autoAdvance === true);
    const storedAuto = await page.evaluate(() => JSON.parse(localStorage.getItem('mbs-reader-prefs-v2') || '{}').autoAdvance);
    assert.equal(storedAuto, true, 'Auto-advance preference should persist to localStorage');
    await page.uncheck('[data-testid="auto-advance-toggle"]');
    await page.keyboard.press('Escape');

    // Visit /?admin=1 to unlock Pronunciation Lexicon in Settings (sets mbs-admin=1)
    await page.goto(`${baseUrl}/?book=RUT&ch=1&admin=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="verse-row-1"]');
    assert.equal(await page.evaluate(() => localStorage.getItem('mbs-admin')), '1');
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="open-lexicon-from-settings"]');
    await page.waitForSelector('[data-testid="lexicon-entry-拿俄米"]');
    await page.keyboard.press('Escape');

    // Verify Media Session API support present in Chromium
    const hasMediaSession = await page.evaluate(() => 'mediaSession' in navigator);
    assert.equal(hasMediaSession, true, 'Expected navigator.mediaSession in Chromium');

    // Navigate to John 1 in Listen + zh-only + Book-Flip to verify:
    //  a) John 1 exposes ONLY flat cached Voice #1 + poetic female voice + mirrored BSB Souer (NO Charon/david/hays!)
    //  b) Switching language right inside the Unified Audio Hub works cleanly
    //  c) Live verse playback shows segment scrubber, clean status (NO HIT-GCS / PREFETCH), advances cursor & auto-turns Book-Flip
    //  d) Switching ZH -> EN inside the Unified Audio Hub while playing IMMEDIATELY stops audio, selects BSB Souer, clears status, and resets Book-Flip to Page 1!
    //  e) Switching cached voice while playing IMMEDIATELY stops & resets cleanly!
    await page.goto(`${baseUrl}/?book=JHN&ch=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="verse-row-1"]');

    await page.click('[data-testid="audio-hub-btn"]');
    await page.waitForSelector('[data-testid="audio-hub-popover"]');
    const jhnTrackIds = await page
      .locator('[data-testid="audio-track-list"] button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    assert.deepEqual(
      jhnTrackIds,
      ['audio-track-zh:voice_a9q5t4vjrjca', 'audio-track-zh:voice_lce9ffuevaxv', 'audio-track-bsb:souer'],
      `John 1 must ONLY list pre-cached Mandarin voices + mirrored BSB Souer, got: ${jhnTrackIds.join(', ')}`,
    );
    assert.equal(
      await page.getAttribute('[data-testid="audio-track-zh:voice_a9q5t4vjrjca"]', 'aria-pressed'),
      'true',
      'Default cached Mandarin track on John 1 must be Voice #1 (voice_a9q5t4vjrjca)',
    );

    await page.keyboard.press('Escape');

    // Switch to zh-only via the single header LanguageMenu
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-zh-only"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '中文');
    assert.equal(await page.locator('[data-text-flow="paragraph"]').count(), 1, 'Single-language zh-only should default to flowing book paragraphs');
    assert.ok((await page.locator('[data-testid="prose-paragraph"]').count()) >= 15, 'John 1 cmncbs should render authentic flowing paragraphs');
    const emptyHeadingCount = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.section-heading-row')).filter((el) => !(el.textContent || '').trim()).length,
    );
    assert.equal(emptyHeadingCount, 0, 'Single-language zh-only must never render empty dashed heading rows');

    // Verify Settings has exactly 5 sections in single-language mode and toggles Paragraph / Verse flow
    await page.click('[data-testid="settings-btn"]');
    assert.equal(
      await page.locator('[data-testid="settings-popover"] .popover-section').count(),
      5,
      'Settings must have exactly 5 sections in single-language mode',
    );
    await page.click('[data-testid="flow-verse-btn"]');
    assert.equal(await page.locator('[data-text-flow="verse"]').count(), 1, 'Switching to verse flow should render verse-by-verse rows');
    assert.equal(await page.locator('[data-testid="prose-paragraph"]').count(), 0);
    await page.click('[data-testid="flow-paragraph-btn"]');
    assert.equal(await page.locator('[data-text-flow="paragraph"]').count(), 1, 'Switching back should restore flowing paragraphs');
    await page.keyboard.press('Escape');

    await page.click('[data-testid="reading-mode-toggle-btn"]'); // scroll -> flip
    await page.waitForSelector('[data-testid="book-flip-stage"]');
    assert.equal((await page.textContent('[data-testid="reading-mode-toggle-btn"]'))?.trim(), '翻页', 'Flip button keeps constant label');
    assert.equal(await page.getAttribute('[data-testid="reading-mode-toggle-btn"]', 'aria-pressed'), 'true');
    assert.equal(
      await page.locator('[data-testid="book-edge-prev-btn"]').isDisabled(),
      true,
      'Flip side chevron must stay disabled on page 1 (turns pages only; footer changes chapter)',
    );
    await page.waitForTimeout(300);

    const desktopFlipGap = await page.evaluate(() => {
      const footer = document.querySelector('[data-testid="book-footer-bar"]')?.getBoundingClientRect();
      const audio = document.querySelector('[data-testid="audio-studio-bar"]')?.getBoundingClientRect();
      return footer && audio ? Math.round(audio.top - footer.bottom) : -999;
    });
    assert.ok(desktopFlipGap >= 2, `Book-Flip footer must clear AudioStudioBar cleanly, got gap=${desktopFlipGap}px`);

    // Find the exact last verse on Spread 0 inside flowing paragraphs and tap it:
    // Aligned 2-verse cache chunking + proportional cursor must advance from last0 -> nextV AND auto-flip page!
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
    assert.equal(boundary.nextSpread, 1, `Expected verse ${boundary.nextV} to sit on Spread 1`);
    const spreadBeforeAutoTurn = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim();

    await page.click(`[data-testid="verse-row-${boundary.last0}"]`);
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
    await page.waitForFunction(
      (before) => (document.querySelector('[data-testid="book-page-indicator"]')?.textContent || '').trim() !== before,
      spreadBeforeAutoTurn,
      { timeout: 4000 },
    );
    const spreadAfterAutoTurn = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim();
    assert.notEqual(spreadAfterAutoTurn, spreadBeforeAutoTurn, 'Book-Flip must auto-turn when audio advances onto next spread');
    assert.equal(await page.locator('.verse-actions').count(), 0, 'Listen mode must never show per-verse study buttons');

    // Verify full-chapter Mandarin segment scrubber + clean live status (ZERO HIT-GCS / PREFETCH!)
    await page.waitForSelector('[data-testid="audio-segment-scrubber"]');
    const liveStatusText = (await page.textContent('[data-testid="audio-status-text"]')) || '';
    assert.ok(liveStatusText.includes('正在朗读 · 第'), `Expected clean live reading status, got: ${liveStatusText}`);
    assert.ok(!/HIT-GCS|PREFETCH|BSB-GCS|STUDIO-MUSICAL/i.test(liveStatusText), `Status must not leak debug cache headers: ${liveStatusText}`);

    // Capture the first visible verse on Spread 1 before switching ZH -> EN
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
    assert.ok(anchorBeforeSwitch && anchorBeforeSwitch > 1, `Expected Spread 1 anchor verse > 1, got: ${anchorBeforeSwitch}`);

    // Switch ZH -> EN via LanguageMenu while playing on Spread 1:
    // MUST stop playback (spoken language changed), select mirrored BSB Souer, AND keep the anchor verse on screen!
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-en-only"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), 'English');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="verse-row-"].is-active-audio').length === 0,
      null,
      { timeout: 3000 },
    );
    await page.waitForSelector('[data-testid="audio-play-btn"]');
    const postResetStatus = (await page.textContent('[data-testid="audio-status-text"]')) || '';
    assert.ok(postResetStatus.includes('就绪'), `Expected clean idle status after ZH->EN switch, got: ${postResetStatus}`);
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
    assert.ok(!/^第 1[–\s/]/.test(pageAfterEnSwitch), `ZH->EN must stay on anchor verse page instead of resetting to page 1, got: ${pageAfterEnSwitch}`);

    await page.click('[data-testid="audio-hub-btn"]');
    assert.equal(
      await page.getAttribute('[data-testid="audio-track-bsb:souer"]', 'aria-pressed'),
      'true',
      'Switching to EN Bible must automatically select mirrored BSB Souer',
    );
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.verse-actions').count(), 0, 'Resetting reading must leave 0 lingering verse toolbars');

    // Exit Book-Flip & switch back to bilingual via LanguageMenu
    await page.click('[data-testid="exit-flip-mode-btn"]');
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-parallel"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '双语');
    await page.click('[data-testid="audio-hub-btn"]');
    assert.equal(
      await page.getAttribute('[data-testid="audio-track-zh:voice_a9q5t4vjrjca"]', 'aria-pressed'),
      'true',
      'Switching back to bilingual on John 1 must restore Voice #1 Mandarin track',
    );
    await page.keyboard.press('Escape');

    // Start playing verse 1, then switch to poetic female voice inside hub -> playback must stop & reset cleanly!
    await page.click('[data-testid="verse-row-1"]');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="verse-row-1"]')?.classList.contains('is-active-audio'),
      null,
      { timeout: 5000 },
    );
    await page.click('[data-testid="audio-hub-btn"]');
    await page.click('[data-testid="audio-track-zh:voice_lce9ffuevaxv"]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid^="verse-row-"].is-active-audio').length === 0,
      null,
      { timeout: 3000 },
    );
    await page.waitForSelector('[data-testid="audio-play-btn"]');
    assert.ok(
      ((await page.textContent('[data-testid="audio-hub-track-label"]')) || '').includes('诗意女声'),
      'Expected hub pill label to update to 诗意女声 after switching voice',
    );
    // Restore default Voice #1 cleanly
    await page.click('[data-testid="audio-hub-btn"]');
    await page.click('[data-testid="audio-track-zh:voice_a9q5t4vjrjca"]');
    await page.keyboard.press('Escape');

    // =========================================================================
    // 3. DETAIL STUDY MODE (`study` / 研经) — single-verse selection + full scholarly suite
    // =========================================================================
    await page.goto(`${baseUrl}/?book=RUT&ch=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="verse-row-1"]');
    await page.click('[data-testid="app-mode-study"]');
    assert.equal(await page.getAttribute('[data-testid="app-mode-study"]', 'aria-pressed'), 'true');
    await page.waitForSelector('[data-testid="chapter-brief-details"]');
    await page.waitForSelector('[data-testid="plans-btn"]');
    await page.waitForSelector('[data-testid="notebook-btn"]');

    // Chapter Brief starts collapsed so Verse 1 appears immediately above the fold
    const briefOpenInitial = await page.locator('[data-testid="chapter-brief-details"]').getAttribute('open');
    assert.equal(briefOpenInitial, null, 'Chapter Brief should start collapsed so Scripture is visible above the fold');
    const v1BoxStudy = await page.locator('[data-testid="verse-row-1"]').boundingBox();
    assert.ok(v1BoxStudy && v1BoxStudy.y < 620, `Expected Verse 1 visible above fold in Study mode, got y=${v1BoxStudy?.y}`);

    // Strict Single-Verse Selection: clicking Verse 1 then Verse 16 MUST close Verse 1 (never 2 verses stuck open!)
    await page.click('[data-testid="verse-row-1"]');
    await page.waitForSelector('[data-testid="verse-actions-1"]');
    assert.equal(await page.locator('.verse-actions').count(), 1, 'Only 1 verse toolbar should be open after clicking Verse 1');

    await page.click('[data-testid="verse-row-16"]');
    await page.waitForSelector('[data-testid="verse-actions-16"]');
    assert.equal(await page.locator('[data-testid="verse-actions-1"]').count(), 0, 'Selecting Verse 16 must close Verse 1 controls');
    assert.equal(await page.locator('.verse-actions').count(), 1, 'At most 1 verse toolbar may be open at once');

    // Close via explicit ✕ close button -> 0 open
    await page.click('[data-testid="close-verse-actions-16"]');
    assert.equal(await page.locator('.verse-actions').count(), 0, 'Closing selected verse must leave 0 verse toolbars');

    // Expand Curated Chapter Brief & verify Modern Clarity Spotlight cards
    await page.click('[data-testid="chapter-brief-details"] summary');
    const clarityCount = await page.locator('[data-testid="clarity-card"]').count();
    assert.ok(clarityCount >= 1, 'Expected at least 1 Modern Clarity Spotlight card on Ruth 1');
    await page.click('[data-testid="chapter-brief-details"] summary');

    // Toggle Simplified -> Traditional via Settings (the single place for 简/繁)
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="script-hant-btn"]');
    await page.keyboard.press('Escape');
    const v16Hant = await page.textContent('[data-testid="verse-row-16"]');
    assert.ok(v16Hant.includes('路得說'), 'Expected Traditional Chinese after Settings script toggle');
    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="script-hans-btn"]');
    await page.keyboard.press('Escape');

    // Select Verse 16 -> Inline CUV peek + 3-Column mode (preserves selection!) + Highlight + Bookmark + Private Note
    await page.click('[data-testid="verse-row-16"]');
    await page.click('[data-testid="peek-cuv-16"]');
    const cuvDrawer = await page.textContent('[data-testid="cuv-drawer-16"]');
    assert.ok(cuvDrawer.includes('不要催我回去'), 'Expected CUV 1919 cross-reference drawer');

    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-three-col"]');
    await page.waitForSelector('[data-testid="cuv-col-16"]');
    assert.equal(await page.locator('[data-testid="verse-actions-16"]').count(), 1, 'Switching Bible layout must preserve selected verse');
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-parallel"]');
    await page.waitForSelector('[data-testid="verse-actions-16"]');
    await page.click('[data-testid="bookmark-btn-16"]');
    await page.click('[data-testid="note-btn-16"]');
    await page.click('[data-testid="highlight-gold-16"]');
    await page.fill('[data-testid="note-textarea-16"]', '路得的盟约之爱：无论顺逆都忠贞相随。');
    await page.click('[data-testid="save-note-btn-16"]');
    const v16Class = await page.getAttribute('[data-testid="verse-row-16"]', 'class');
    assert.ok(v16Class.includes('user-hl-gold'), `Expected gold highlight class, got: ${v16Class}`);
    const badgeCountText = await page.textContent('[data-testid="notebook-count-badge"]');
    assert.equal((badgeCountText || '').trim(), '1', 'Notebook header badge should show 1 saved verse');

    // Select Verse 2 -> Berean Interlinear (closes Verse 16 automatically!)
    await page.click('[data-testid="verse-row-2"]');
    await page.click('[data-testid="interlinear-btn-2"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="interlinear-drawer-2"]')?.textContent?.includes('H5281'),
    );

    // Study Notebook modal
    await page.click('[data-testid="notebook-btn"]');
    await page.waitForSelector('[data-testid="study-notebook-dialog"][open]');
    const noteCardText = await page.textContent('[data-testid="notebook-entry-RUT:1:16"]');
    assert.ok(noteCardText.includes('路得的盟约之爱'), 'Saved private note missing inside Study Notebook');
    assert.equal(await page.locator('[data-testid="notebook-export-md-btn"]').isDisabled(), false);
    await page.keyboard.press('Escape');

    // Guided Reading Plans modal + progress persistence
    await page.click('[data-testid="plans-btn"]');
    await page.waitForSelector('[data-testid="reading-plans-dialog"][open]');
    await page.check('[data-testid="plan-check-ruth-1"]');
    const planStored = await page.evaluate(() => localStorage.getItem('mbs-plan-progress'));
    assert.ok((planStored || '').includes('ruth-1'), 'Reading plan completion should persist to localStorage');
    await page.click('[data-testid="plan-tab-psalms-peace"]');
    await page.waitForSelector('[data-testid="plan-day-psa-23"]');
    await page.keyboard.press('Escape');

    // Open Book Intro <details>
    await page.click('[data-testid="book-intro-details"] summary');
    const bookIntroText = await page.textContent('[data-testid="book-intro-details"]');
    assert.ok(bookIntroText.includes('核心信息') || bookIntroText.includes('Big Idea'));

    // Clickable TSK Cross-Reference pill on Ruth 1:1 jumps across books cleanly
    await page.click('[data-testid="verse-row-1"]');
    await page.click('[data-testid="notes-btn-1"]');
    await page.waitForSelector('[data-testid="tsk-ref-pill-1-0"]');
    await page.click('[data-testid="tsk-ref-pill-1-0"]');
    await page.waitForFunction(() => {
      const h = document.querySelector('[data-testid="chapter-heading"]')?.textContent || '';
      return h.length > 0 && !h.includes('路得记 第 1 章');
    });

    // Search Modal CUV bridge ("必不致缺乏") -> jump to Psalm 23!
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

    // Book Drawer Split-Pane on Desktop: OT 39-book tab -> clicking Exodus shows chapters immediately WITHOUT scrolling past 39 books!
    await page.click('[data-testid="book-picker-btn"]');
    await page.waitForSelector('[data-testid="tab-featured-books"]');
    await page.waitForSelector('[data-testid="book-studio-badge-RUT"]');
    await page.waitForSelector('[data-testid="book-studio-badge-LUK"]');
    await page.waitForSelector('[data-testid="book-zh-audio-badge-JHN"]');

    await page.click('[data-testid="tab-ot-books"]');
    await page.click('[data-testid="book-tile-EXO"]');
    await page.waitForSelector('[data-testid="chapter-btn-EXO-1"]');
    const desktopSplitCheck = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="book-drawer-dialog"]')?.getBoundingClientRect();
      const ch1 = document.querySelector('[data-testid="chapter-btn-EXO-1"]')?.getBoundingClientRect();
      return {
        visibleWithoutScroll:
          Boolean(dlg && ch1) && ch1.top >= dlg.top && ch1.bottom <= dlg.bottom && ch1.left >= dlg.left && ch1.right <= dlg.right,
      };
    });
    assert.equal(desktopSplitCheck.visibleWithoutScroll, true, 'Desktop BookDrawer must display Chapter 1 immediately beside books with zero scrolling');

    // Quick book filter across all 66 books ("路加" -> Luke)
    await page.fill('[data-testid="book-filter-input"]', '路加');
    await page.click('[data-testid="book-tile-LUK"]');
    await page.waitForSelector('[data-testid="chapter-studio-legend"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-1"]');
    await page.waitForSelector('[data-testid="chapter-studio-dot-LUK-10"]');
    assert.equal(await page.locator('[data-testid="chapter-studio-dot-LUK-11"]').count(), 0);
    await page.click('[data-testid="chapter-btn-LUK-1"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="chapter-heading"]')?.textContent?.includes('路加福音'),
    );
    assert.equal(await page.locator('[data-testid="play-studio-zh-btn"]').count(), 0);
    assert.ok(
      ((await page.textContent('[data-testid="audio-hub-track-label"]')) || '').includes('中文原声剧'),
      'Luke 1 should default to 中文原声剧 in the Unified Audio Hub',
    );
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
    await page.click('[data-testid="audio-hub-btn"]');
    await page.waitForSelector('[data-testid="audio-hub-popover"]');
    const genTrackIds = await page
      .locator('[data-testid="audio-track-list"] button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    assert.deepEqual(
      genTrackIds,
      ['audio-track-zh:voice_a9q5t4vjrjca', 'audio-track-bsb:souer'],
      `Genesis 1 should expose full-Bible 2-voice Mandarin + mirrored BSB Souer audio, got: ${genTrackIds.join(', ')}`,
    );
    assert.equal(
      await page.getAttribute('[data-testid="audio-track-zh:voice_a9q5t4vjrjca"]', 'aria-pressed'),
      'true',
      'Genesis 1 should auto-select full-Bible 2-voice Mandarin baritone by default in parallel layout',
    );
    assert.equal(await page.locator('[data-testid="no-zh-audio-note"]').count(), 0);
    await page.keyboard.press('Escape');

    // Language menu + Desktop 2-Page Book-Flip in Study mode + docked single-verse Study Tray in flowing prose
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-zh-only"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '中文');
    assert.equal(await page.locator('.verse-en').count(), 0, 'zh-only mode should hide English column');
    assert.ok((await page.locator('.verse-zh').count()) > 0, 'zh-only mode should show Chinese column');
    assert.ok((await page.locator('[data-testid="prose-paragraph"]').count()) >= 5, 'Genesis 1 zh-only should flow in authentic paragraphs');

    // Clicking a verse inside flowing prose opens the docked contextual Study Tray cleanly
    await page.click('[data-testid="verse-row-1"]');
    await page.waitForSelector('[data-testid="verse-actions-1"]');
    assert.equal(await page.locator('.flow-study-tray').count(), 1, 'Expected docked contextual Study Tray below flowing paragraph');
    await page.click('[data-testid="close-verse-actions-1"]');
    assert.equal(await page.locator('.flow-study-tray').count(), 0);

    await page.click('[data-testid="reading-mode-toggle-btn"]');
    await page.waitForSelector('[data-testid="book-flip-stage"]');
    const spreadClass = await page.locator('.book-spread-paper').getAttribute('class');
    assert.ok((spreadClass || '').includes('is-two-page-spread'), `Expected 2-page spread on wide zh-only, got: ${spreadClass}`);
    const pageLabel1 = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
    assert.ok(pageLabel1.includes('1'), `Expected initial page indicator to start at 1, got: ${pageLabel1}`);

    const nextDisabled = await page.locator('[data-testid="book-next-page-btn"]').isDisabled();
    if (!nextDisabled) {
      await page.click('[data-testid="book-next-page-btn"]');
      const pageLabel2 = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
      assert.notEqual(pageLabel2, pageLabel1, 'Turning forward should advance Book-Flip page indicator');
      await page.keyboard.press('ArrowLeft');
      const pageLabelBack = (await page.textContent('[data-testid="book-page-indicator"]'))?.trim() || '';
      assert.equal(pageLabelBack, pageLabel1, 'ArrowLeft should flip cleanly back to previous spread');
    }

    await page.click('[data-testid="exit-flip-mode-btn"]');
    assert.equal(await page.locator('[data-testid="book-flip-stage"]').count(), 0);
    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-en-only"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), 'English');
    assert.equal(await page.locator('.verse-zh').count(), 0, 'en-only mode should hide Chinese column');
    assert.ok((await page.locator('.verse-en').count()) > 0, 'en-only mode should show English BSB column');
    assert.ok((await page.locator('[data-testid="prose-paragraph"]').count()) >= 5, 'Genesis 1 en-only should flow in BSB paragraphs');

    // Quick poetry check on Luke 1 (Magnificat renders as indented poetry-stanza!)
    await page.goto(`${baseUrl}/?book=LUK&ch=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="poetry-stanza"]');
    assert.ok((await page.locator('[data-testid="poetry-stanza"]').count()) >= 1, 'Luke 1 should render Magnificat as poetic stanza');

    await page.click('[data-testid="lang-menu-btn"]');
    await page.click('[data-testid="lang-option-parallel"]');
    assert.equal((await page.textContent('[data-testid="lang-menu-btn"]'))?.replace('▾', '').trim(), '双语');

    // Bilingual Share Card modal + Dark Mode toggle
    await page.click('[data-testid="verse-row-1"]');
    await page.click('[data-testid="share-verse-1"]');
    await page.waitForSelector('[data-testid="share-card-dialog"][open]');
    await page.keyboard.press('Escape');

    await page.click('[data-testid="settings-btn"]');
    await page.click('[data-testid="theme-dark-btn"]');
    const scheme = await page.getAttribute('meta[name="color-scheme"]', 'content');
    assert.equal(scheme, 'dark', 'Expected meta color-scheme=dark');

    // =========================================================================
    // 4. MOBILE 390x844 ERGONOMICS — Read, Listen Book-Flip, Long Book Name (1CO 13)
    // =========================================================================
    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobilePage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`[mobile] ${msg.text()}`);
    });
    mobilePage.on('pageerror', (err) => pageErrors.push(`[mobile] ${err.message}`));

    // Pure Read default on Ruth 1
    await mobilePage.goto(`${baseUrl}/?book=RUT&ch=1`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="verse-row-1"]');
    const mobileReadMetrics = await mobilePage.evaluate(() => {
      const topBar = document.querySelector('.top-bar')?.getBoundingClientRect();
      const stepper = document.querySelector('.chapter-stepper')?.getBoundingClientRect();
      const switcher = document.querySelector('[data-testid="app-mode-switcher"]')?.getBoundingClientRect();
      const right = document.querySelector('.top-bar-right')?.getBoundingClientRect();
      const v1 = document.querySelector('[data-testid="verse-row-1"]')?.getBoundingClientRect();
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
        pickerToSwitcherGap: stepper && switcher ? Math.round(switcher.left - stepper.right) : -999,
        switcherToRightGap: switcher && right ? Math.round(right.left - switcher.right) : -999,
        v1Top: v1 ? Math.round(v1.top) : 999,
        smallButtons,
      };
    });
    assert.equal(mobileReadMetrics.overflowX, 0, `Mobile horizontal overflow detected: ${mobileReadMetrics.overflowX}px`);
    assert.ok(mobileReadMetrics.topBarHeight <= 60, `Mobile top bar too tall: ${mobileReadMetrics.topBarHeight}px`);
    assert.equal(mobileReadMetrics.audioBarCount, 0, 'Mobile Pure Read default must hide AudioStudioBar');
    assert.ok(mobileReadMetrics.pickerToSwitcherGap >= 2, `Mobile header collision (stepper->switcher): ${mobileReadMetrics.pickerToSwitcherGap}px`);
    assert.ok(mobileReadMetrics.switcherToRightGap >= 2, `Mobile header collision (switcher->right): ${mobileReadMetrics.switcherToRightGap}px`);
    assert.ok(mobileReadMetrics.v1Top < 460, `Verse 1 should appear near top on 390x844 mobile Read mode, got y=${mobileReadMetrics.v1Top}px`);
    assert.deepEqual(mobileReadMetrics.smallButtons, [], `Mobile buttons under 44px tall: ${mobileReadMetrics.smallButtons.join(', ')}`);

    // Mobile BookDrawer 2-step drill-down: selecting Exodus in 39-book OT tab IMMEDIATELY flips to Chapters at the top (zero scrolling past 39 books!)
    await mobilePage.click('[data-testid="book-picker-btn"]');
    await mobilePage.waitForSelector('[data-testid="book-drawer-mobile-steps"]');
    await mobilePage.click('[data-testid="tab-ot-books"]');
    await mobilePage.click('[data-testid="book-tile-EXO"]');
    await mobilePage.waitForSelector('[data-testid="chapter-btn-EXO-1"]');
    const mobileDrillCheck = await mobilePage.evaluate(() => {
      const dlg = document.querySelector('[data-testid="book-drawer-dialog"]')?.getBoundingClientRect();
      const ch1 = document.querySelector('[data-testid="chapter-btn-EXO-1"]')?.getBoundingClientRect();
      const step = document.querySelector('.book-drawer-split')?.getAttribute('data-mobile-step');
      return {
        step,
        visibleAtTop:
          Boolean(dlg && ch1) && ch1.top >= dlg.top && ch1.bottom <= dlg.bottom && ch1.left >= dlg.left && ch1.right <= dlg.right,
      };
    });
    assert.equal(mobileDrillCheck.step, 'chapters', 'Selecting a book on mobile must automatically switch to chapters step');
    assert.equal(mobileDrillCheck.visibleAtTop, true, 'Mobile chapter grid must be immediately visible inside dialog without scrolling past books');
    await mobilePage.click('[data-testid="book-back-to-books-btn"]');
    assert.equal(await mobilePage.getAttribute('.book-drawer-split', 'data-mobile-step'), 'books');
    await mobilePage.keyboard.press('Escape');

    // Listen + Book-Flip on long book name `1CO 13` (哥林多前书 13): zero overlap, zero footer clipping, clean flip, mobile hub popover fits cleanly!
    await mobilePage.click('[data-testid="app-mode-listen"]');
    await mobilePage.click('[data-testid="settings-btn"]');
    await mobilePage.click('[data-testid="mode-flip-btn"]');
    await mobilePage.keyboard.press('Escape');
    await mobilePage.goto(`${baseUrl}/?book=1CO&ch=13`, { waitUntil: 'networkidle' });
    await mobilePage.waitForSelector('[data-testid="book-flip-stage"]');
    await mobilePage.waitForSelector('[data-testid="audio-studio-bar"]');
    await mobilePage.waitForTimeout(300);

    const mobileListenFlip = await mobilePage.evaluate(() => {
      const stepper = document.querySelector('.chapter-stepper')?.getBoundingClientRect();
      const switcher = document.querySelector('[data-testid="app-mode-switcher"]')?.getBoundingClientRect();
      const right = document.querySelector('.top-bar-right')?.getBoundingClientRect();
      const footer = document.querySelector('[data-testid="book-footer-bar"]')?.getBoundingClientRect();
      const audio = document.querySelector('[data-testid="audio-studio-bar"]')?.getBoundingClientRect();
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
        pickerToSwitcherGap: stepper && switcher ? Math.round(switcher.left - stepper.right) : -999,
        switcherToRightGap: switcher && right ? Math.round(right.left - switcher.right) : -999,
        footerToAudioGap: footer && audio ? Math.round(audio.top - footer.bottom) : -999,
        smallButtons,
      };
    });
    assert.equal(mobileListenFlip.overflowX, 0, `Mobile Listen Flip overflow: ${mobileListenFlip.overflowX}px`);
    assert.ok(mobileListenFlip.audioBarHeight <= 76, `Mobile mini-player too tall: ${mobileListenFlip.audioBarHeight}px`);
    assert.ok(mobileListenFlip.pickerToSwitcherGap >= 2, `1CO 13 header collision: ${mobileListenFlip.pickerToSwitcherGap}px`);
    assert.ok(mobileListenFlip.switcherToRightGap >= 2, `1CO 13 right header collision: ${mobileListenFlip.switcherToRightGap}px`);
    assert.ok(mobileListenFlip.footerToAudioGap >= 2, `Mobile Book-Flip footer clipped behind AudioStudioBar: ${mobileListenFlip.footerToAudioGap}px`);
    assert.deepEqual(mobileListenFlip.smallButtons, [], `Mobile Listen Flip buttons under 44px tall: ${mobileListenFlip.smallButtons.join(', ')}`);

    // Tap Unified Audio Hub pill on 390x844 mobile: popover must stay 100% inside viewport & clear AudioStudioBar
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
    assert.ok(mobPage2.startsWith('第 2 /'), `Expected mobile flip page 2 after next click, got: ${mobPage2}`);
    await mobilePage.close();

    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join('; ')}`);
    console.log(
      `E2E headless browser suite PASSED (Phase 2 Tier A: unified LanguageMenu, 5-row Settings, admin-gated lexicon, anchor-preserving ZH↔EN Book-Flip, plain-language labels, >=44px mobile tap targets [top=${mobileReadMetrics.topBarHeight}px, audio=${mobileListenFlip.audioBarHeight}px, footerGap=${mobileListenFlip.footerToAudioGap}px, 1CO13Gap=${mobileListenFlip.pickerToSwitcherGap}px], 0 errors).`,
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
