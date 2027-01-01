#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/6] Checking open Bible corpus database ==="
if [ ! -f data/bible.db ]; then
  echo "data/bible.db not found — downloading open archives and building SQLite corpus..."
  node scripts/download-raw.mjs
  node --no-warnings scripts/ingest.mjs
fi

echo "=== [2/6] Checking server & script JS syntax ==="
node --check \
  server/index.mjs \
  server/db.mjs \
  server/tts.mjs \
  server/dramatic.mjs \
  server/studio-audio.mjs \
  server/gcs-cache.mjs \
  server/pronunciation.mjs \
  server/ref-parser.mjs \
  scripts/download-raw.mjs \
  scripts/usfm-parser.mjs \
  scripts/cjk-tokenizer.mjs \
  scripts/insights-loader.mjs \
  scripts/cost-guard.mjs \
  scripts/ingest.mjs \
  scripts/generate-insights.mjs \
  scripts/generate-pilot-insights.mjs \
  scripts/generate-embeddings.mjs \
  scripts/prewarm-audio.mjs

echo "=== [3/6] Type-checking & building frontend (Vite) ==="
npm run build

echo "=== [4/6] Running unit tests ==="
npm run test:unit

echo "=== [5/6] Running API smoke tests ==="
npm run test:smoke

echo "=== [6/6] Running headless browser E2E tests ==="
npm run test:e2e

echo "=== ALL VERIFICATION CHECKS PASSED ==="
