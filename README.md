# 现代读经室 · Modern Bible Studio

A clean, heirloom-editorial bilingual Bible reading & audio study studio built to make modern Scripture effortless to read, verify, and listen to—pairing **Biblica® Open Chinese Contemporary Bible™** (`cmncbs` Simplified & `cmncbt` Traditional, CC BY-SA 4.0) side-by-side with the **Berean Standard Bible** (`BSB`, Public Domain), with **新标点和合本** (`CUV 1919`, Public Domain) always one tap away as a respectful cross-reference.

## Why Modern Bible Studio?

- **Modern Chinese + Modern English Side-by-Side:** Natural contemporary Mandarin (`cmncbs` / `cmncbt`) paired with formal-equivalent modern English (`BSB`) so readers can verify accuracy at a glance—and inspect original Hebrew/Greek roots via the free **Berean Interlinear**.
- **Search in CUV, Land in Modern:** Unified CJK bigram + English FTS5 index searches `cmncbs`, `cmncbt`, `BSB`, *and* `CUV` simultaneously, plus cross-language semantic search (`gemini-embedding-2`). Searching memorized CUV phrases like `必不致缺乏` jumps straight to modern **Psalm 23** with the CUV bridge highlighted.
- **Curated Book Intros, Chapter Briefs & Modern Clarity Notes (5 Pilot Books):** Deep bilingual introductions, chapter summaries, spoken audio briefing scripts, and respectful **CUV-vs-Modern Clarity Notes** for **Ruth (`RUT`)**, **Luke (`LUK`)**, **John (`JHN`)**, **Romans (`ROM`)**, and **Psalms (`PSA`)**, backed by **Tyndale Open Study Notes** and **TSK Cross-References** across all 66 books.
- **Real-Time Streaming + Cached Audio Studio (`gemini-3.8-flash-lite-tts` & `gemini-3.8-flash-tts`):**
  - Low-latency 24 kHz PCM streaming via Web Audio API with automatic write-through MP3/WAV disk caching.
  - Supports **Modern Mandarin (`cmncbs`/`cmncbt`)**, **Bilingual Alternating (`ZH ↔ BSB`)**, **5-Minute Chapter Audio Briefing** (Intro → Verbatim Scripture → Takeaway), **BSB AI**, and **BSB Public-Domain Human Narrators** (Bob Souer, Barry Hays, David).
  - **TTS-Only Mandarin Pronunciation Lexicon** (`data/pronunciation_lexicon.json`): fixes Biblical homophones & polyphones (e.g. `拿俄米 → 拿鹅米`, `长老 → 掌老`) exclusively in speech synthesis while keeping displayed Scripture 100% verbatim.
- **Bilingual Share Cards:** Export clean `cmncbs` + `BSB` (+ optional `CUV` comparison) PNG cards or formatted text for church fellowships and family groups.

## Quick Start

```bash
# 1. Install dependencies
bun install # or: npm install

# 2. Download open-licensed Scripture archives & build the 66-book SQLite corpus
npm run data:download
npm run db:build

# 3. Build frontend & start the personal studio server
npm run build
GEMINI_API_KEY="your-key" npm start
```

Open `http://localhost:8080`.

### Optional Content Generation Scripts

```bash
# Re-generate or extend bilingual Book Intros, Chapter Briefs & Clarity Notes (resumable)
GEMINI_API_KEY="..." npm run insights:pilot

# Generate 256-dim bilingual semantic chapter embeddings across all 1,189 chapters
GEMINI_API_KEY="..." npm run embeddings:build
npm run db:build
```

### Full Verification Suite

```bash
bash tools/verify-all.sh
```

Runs corpus checks, JS syntax checks, TypeScript + Vite build, Node unit tests, Express API smoke tests, and headless Chromium E2E browser tests.

## Open Licenses & Attributions

Application source code is MIT-licensed. Scripture texts and datasets follow their respective open licenses—see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for full Biblica CC BY-SA 4.0, Berean Standard Bible Public Domain, CUV Public Domain, and Tyndale Open Study Notes notices.
