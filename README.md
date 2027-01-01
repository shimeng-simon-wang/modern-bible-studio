# 悦读圣经 · Joyful Reader (Modern Bible Studio)

A clean, heirloom-editorial bilingual Bible reading & audio study studio built to make modern Scripture effortless to read, verify, and listen to—pairing **Biblica® Open Chinese Contemporary Bible™** (`cmncbs` Simplified & `cmncbt` Traditional, CC BY-SA 4.0) side-by-side with the **Berean Standard Bible** (`BSB`, Public Domain), with **新标点和合本** (`CUV 1919`, Public Domain) always one tap away as a respectful cross-reference.

## Why Modern Bible Studio?

- **Modeless Reading + Contextual Verse Sheet:** Open straight to clean bilingual Scripture without switching modes. Tap any verse to open the responsive **Verse Sheet** (docked right panel on desktop, swipeable bottom sheet on phones) with *Play from here* (`▶ 从此朗读`), Bookmark, Highlights & Notes, merged *Compare CUV + Modern Clarity* (`对照和合本 ✦`), Berean Interlinear, Study Notes & TSK cross-references, and Bilingual Share Card. Start audio anytime via the header `🎧` button or `Space` (with live verse cursor & automatic Book-Flip page-turning), switch `双语 / 中文 / English / 三栏` without losing your place, or enable **专注阅读 (Focus Mode)** in Settings for distraction-free text.
- **Modern Chinese + Modern English Side-by-Side:** Natural contemporary Mandarin (`cmncbs` / `cmncbt`) paired with formal-equivalent modern English (`BSB`) so readers can verify accuracy at a glance—and inspect original Hebrew/Greek roots via the free **Berean Interlinear**.
- **Search in CUV, Land in Modern:** Unified CJK bigram + English FTS5 index searches `cmncbs`, `cmncbt`, `BSB`, *and* `CUV` simultaneously, plus cross-language semantic search (`gemini-embedding-2`) across all 1,189 chapters. Searching memorized CUV phrases like `必不致缺乏` jumps straight to modern **Psalm 23** with the CUV bridge highlighted.
- **Curated Bilingual Book Intros, Chapter Briefs & Modern Clarity Notes (All 66 Books / 1,189 Chapters):** Per-book Git-friendly JSON insights (`data/insights/<BOOK_ID>.json`) covering all 66 books and 1,189 chapters with bilingual introductions, chapter summaries, spoken audio briefing intros & takeaways, and respectful **CUV-vs-Modern Clarity Notes**, backed by **Tyndale Open Study Notes** and **TSK Cross-References**. Quick entry via the **Featured / 精选推荐** tab (Ruth, Luke, John, Romans, Psalms, Genesis, Matthew, Proverbs).
- **Voice & Audio Studio (`gemini-3.8-flash-lite-tts` & `gemini-3.8-flash-tts`):**
  - **Studio Musical Audio-Drama (Ruth 1–4 & Luke 1–10, `cmncbs` + `BSB`):** Reuses pre-produced multi-voice theatrical audio masters with acoustic chamber scores and original Lyria 4 sung canticles (Ruth's 4 songs, Magnificat, Benedictus, Gloria, Nunc Dimittis, Isaiah 40 Chant, Nazareth Manifesto, Beatitudes & Woes, Jesus's Song of Praise), chapter-sliced with HTTP `Range` (`206`) instant seeking and real-time verse-by-verse highlighting (`data/studio_audio_manifest.json`).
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

### Content Generation, Audio Pre-Warm & Gemini API Cost Controls

All bulk Gemini API scripts share [`scripts/cost-guard.mjs`](scripts/cost-guard.mjs) and enforce cost-safe defaults, live token (`input`, `output`, `thinking`) + cumulative USD spend logging, `--dry-run`, `--sample <N>` calibration projections, and hard `--max-usd` budget caps (default `$5.00`).

#### Cost Model Reference (Effective Jan 1, 2027)

| Workload | Recommended Model | Default Thinking / Tier | Standard Rate (per 1M tok) | Flex / Batch (50% off) | Typical Cost |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Bulk JSON insights / summaries | `gemini-3.5-flash-lite` | `minimal` · `flex` | $0.30 in / $2.50 out\* | $0.15 in / $1.25 out\* | ~$2.80 full 66 books (Flex/Batch) |
| High-craft small-set text | `gemini-helium` | **explicit `low`** · `flex` | $1.50 in / $7.50 out\* | $0.75 in / $3.75 out\* | Avoid default `high` (thinking bills at full output rate) |
| Semantic embeddings | `gemini-embedding-2` | `standard` | $0.20 in | $0.10 in (Batch) | ~$0.05–$0.10 full 1,189 chapters |
| Short audio briefings TTS | `gemini-3.8-flash-lite-tts` | `flex` or `--batch` | $1.00 text / $12.00 audio (~$1.08/hr) | $0.50 text / $6.00 audio (~$0.54/hr) | ~$0.20–$0.60 for pilot briefings |
| Expressive studio TTS | `gemini-3.8-flash-tts` | `flex` or `--batch` | $1.00 text / $18.00 audio (~$1.62/hr) | $0.50 text / $9.00 audio (~$0.81/hr) | Reserve for small hero clips |

*\*Thinking tokens (`total_thought_tokens`) are billed at the full output token rate alongside `total_output_tokens`. `gemini-helium` / `gemini-4-*` default to `thinking_level: "high"` unless explicitly constrained — `scripts/generate-insights.mjs` always passes an explicit `generation_config.thinking_level` (`minimal` on Flash-Lite, `low` on Gemini 4).*

#### Safe 3-Step Bulk Workflow (`--dry-run` → `--sample` → `--max-usd`)

```bash
# 1. Dry-run to inspect pending count and projected USD (zero API calls)
node --no-warnings scripts/generate-insights.mjs --books=GEN,EXO --dry-run

# 2. Calibrate on 3–5 real items to inspect input/output/thinking tokens & projected full-run USD
GEMINI_API_KEY="..." node --no-warnings scripts/generate-insights.mjs --books=GEN,EXO --sample 5

# 3. Run approved batch with cost-safe defaults (gemini-3.5-flash-lite, minimal thinking, Flex 50% off) and hard cap
GEMINI_API_KEY="..." npm run insights:all -- --tier=flex --max-usd 5.00

# Refresh 256-dim bilingual semantic chapter embeddings (supports --dry-run, --sample, --max-usd)
GEMINI_API_KEY="..." node --no-warnings scripts/generate-embeddings.mjs --refresh-all --dry-run
GEMINI_API_KEY="..." node --no-warnings scripts/generate-embeddings.mjs --refresh-all --max-usd 1.00
npm run db:build
```

#### Post-Jan 1, 2027 TTS Audio Policy

- **Do NOT bulk pre-warm full-Bible Scripture TTS** (~80 hrs/language = $85–$140 Standard). Rely on:
  1. Reused pre-produced Studio Musical Audio-Drama masters (Ruth 1–4 & Luke 1–10, `cmncbs` + `BSB`),
  2. Free public-domain **BSB human audio** for English, and
  3. On-demand lazy local + GCS write-through caching (`AUDIO_CACHE_GCS_BUCKET`) for full chapters as readers actually listen.
- **Briefing pre-warming** defaults to `--mode=briefing-only` (short 20–35s intro + takeaway bookends only), `gemini-3.8-flash-lite-tts`, `--tier=flex` (50% off), pilot scope, and `--max-usd 5.00`:

```bash
# Inspect plan & post-Jan 1, 2027 cost estimate first
node --no-warnings scripts/prewarm-audio.mjs --books=RUT,ROM,JHN --mode=briefing-only --dry-run

# Calibrate on 5 chunks before running full pilot briefings (Flex or --batch for 50% off)
GEMINI_API_KEY="..." npm run audio:prewarm -- --books=RUT,ROM,JHN --mode=briefing-only --tier=flex --sample 5 --max-usd 2.00
```

Optional Cloud Run / GCS persistent audio caching: set `AUDIO_CACHE_GCS_BUCKET="your-bucket"` (and optional `AUDIO_CACHE_GCS_PREFIX="audio-cache/"`).

### Full Verification Suite

```bash
bash tools/verify-all.sh
```

Runs corpus checks, JS syntax checks, TypeScript + Vite build, Node unit tests, Express API smoke tests, and headless Chromium E2E browser tests.

## Open Licenses & Attributions

Application source code is MIT-licensed. Scripture texts and datasets follow their respective open licenses—see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for full Biblica CC BY-SA 4.0, Berean Standard Bible Public Domain, CUV Public Domain, and Tyndale Open Study Notes notices.
