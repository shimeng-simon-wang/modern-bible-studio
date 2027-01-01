# 现代读经室 · Modern Bible Studio

A clean, heirloom-editorial bilingual Bible reading & audio study studio built to make modern Scripture effortless to read, verify, and listen to—pairing **Biblica® Open Chinese Contemporary Bible™** (`cmncbs` Simplified & `cmncbt` Traditional, CC BY-SA 4.0) side-by-side with the **Berean Standard Bible** (`BSB`, Public Domain), with **新标点和合本** (`CUV 1919`, Public Domain) always one tap away as a respectful cross-reference.

## Why Modern Bible Studio?

- **Modern Chinese + Modern English Side-by-Side:** Natural contemporary Mandarin (`cmncbs` / `cmncbt`) paired with formal-equivalent modern English (`BSB`) so readers can verify accuracy at a glance—and inspect original Hebrew/Greek roots via the free **Berean Interlinear**.
- **Search in CUV, Land in Modern:** Unified CJK bigram + English FTS5 index searches `cmncbs`, `cmncbt`, `BSB`, *and* `CUV` simultaneously, plus cross-language semantic search (`gemini-embedding-2`) across all 1,189 chapters. Searching memorized CUV phrases like `必不致缺乏` jumps straight to modern **Psalm 23** with the CUV bridge highlighted.
- **Curated Bilingual Book Intros, Chapter Briefs & Modern Clarity Notes (All 66 Books / 1,189 Chapters):** Per-book Git-friendly JSON insights (`data/insights/<BOOK_ID>.json`) covering all 66 books and 1,189 chapters with bilingual introductions, chapter summaries, spoken audio briefing intros & takeaways, and respectful **CUV-vs-Modern Clarity Notes**, backed by **Tyndale Open Study Notes** and **TSK Cross-References**. Quick entry via the **Featured / 精选推荐** tab (Ruth, Luke, John, Romans, Psalms, Genesis, Matthew, Proverbs).
- **Voice & Audio Studio (`gemini-3.8-flash-lite-tts` & `gemini-3.8-flash-tts`):**
  - **Studio Musical Audio-Drama (Ruth 1–4 & Luke 1–9, `cmncbs` + `BSB`):** Reuses pre-produced multi-voice theatrical audio masters with acoustic chamber scores and original Lyria 4 sung canticles (Ruth's 4 songs, Magnificat, Benedictus, Gloria, Nunc Dimittis, Isaiah 40 Chant, Nazareth Manifesto, Beatitudes & Woes), chapter-sliced with HTTP `Range` (`206`) instant seeking and real-time verse-by-verse highlighting (`data/studio_audio_manifest.json`).
  - **Voice Design Personas + Auditioning:** First-class custom Voice Design narrators (`voice_lce9ffuevaxv`, Psalms Baritone, Noble Boaz, Aged Naomi, Warm Everyday Male, English Cinematic Narrator) alongside curated prebuilt voices (`Sulafat`, `Vindemiatrix`, `Charon`, `Gacrux`, `Achernar`, `Kore`), live `/v1beta/voices` discovery, and 1-click **试听音色 / Preview Voice**.
  - **Dramatized Cast / 多声部戏剧朗读:** Verbatim multi-voice dramatic narration (`speech_config.speakers` + `speech_metadata.speaker`) separating quoted dialogue from narration with zero Scripture word changes across Ruth, Luke, John, and any narrative chapter.
  - **Zero-Gap Listening Polish:** Next-segment background prefetching across verse chunks, Bilingual Alternating (`ZH ↔ BSB`), Chapter Briefings (`Intro → Scripture → Takeaway`), and Dramatic Casts; plus **Auto-Advance to Next Chapter**, **Sleep Timer** (`15m / 30m / End of Chapter`), and **Media Session API** lock-screen / Bluetooth controls.
  - **3-Tier Audio Cache & Pre-Warm CLI:** Local 64 kbps MP3 write-through disk cache + optional **Google Cloud Storage** read/write-through (`AUDIO_CACHE_GCS_BUCKET`) + resumable `scripts/prewarm-audio.mjs` supporting standard, 50%-off **Flex**, and **Gemini Batch API** modes.
  - **Expanded TTS-Only Mandarin Pronunciation Lexicon** (`data/pronunciation_lexicon.json`): fixes Biblical names & Mandarin polyphones (e.g. `拿俄米 → 拿鹅米`, `长老 → 掌老`, `祭司长 → 祭司掌`, `撒种 → 撒肿`, `朝见 → 潮见`, `钉十字架 → 定十字架`) strictly before synthesis while keeping displayed Scripture 100% verbatim.
- **Bilingual Share Cards:** Export clean `cmncbs` + `BSB` (+ optional `CUV` comparison) PNG cards or formatted text for church fellowships and family groups.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Download open-licensed Scripture archives & build the 66-book SQLite corpus
npm run data:download
npm run db:build

# 3. Build frontend & start the personal studio server
npm run build
GEMINI_API_KEY="your-key" npm start
```

Open `http://localhost:8080`.

### Content Generation & Audio Pre-Warm Scripts

```bash
# Generate or resume curated bilingual insights for all 66 books (per-book data/insights/*.json)
GEMINI_API_KEY="..." npm run insights:all

# Refresh 256-dim bilingual semantic chapter embeddings across all 1,189 chapters
GEMINI_API_KEY="..." node --no-warnings scripts/generate-embeddings.mjs --refresh-all
npm run db:build

# Pre-warm 64 kbps MP3 audio cache (supports --books, --chapters, --mode, --tier=flex, --batch)
GEMINI_API_KEY="..." npm run audio:prewarm -- --books=RUT,ROM,JHN --chapters=PSA:1,PSA:23 --mode=zh,briefing --tier=flex
```

Optional Cloud Run / GCS persistent audio caching: set `AUDIO_CACHE_GCS_BUCKET="your-bucket"` (and optional `AUDIO_CACHE_GCS_PREFIX="audio-cache/"`).

### Full Verification Suite

```bash
bash tools/verify-all.sh
```

Runs corpus checks, JS syntax checks, TypeScript + Vite build, Node unit tests, Express API smoke tests, and headless Chromium E2E browser tests.

## Open Licenses & Attributions

Application source code is MIT-licensed. Scripture texts and datasets follow their respective open licenses—see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for full Biblica CC BY-SA 4.0, Berean Standard Bible Public Domain, CUV Public Domain, and Tyndale Open Study Notes notices.
