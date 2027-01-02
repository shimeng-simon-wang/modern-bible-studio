#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/6] Checking open Bible, Calvin commentary, & Institutes databases ==="
if [ ! -f data/bible.db ] || [ ! -f data/calvin.db ] || [ ! -f data/institutes.db ]; then
  echo "SQLite database(s) not found — downloading open archives and building corpus..."
  node scripts/download-raw.mjs
  if [ ! -f data/bible.db ]; then
    node --no-warnings scripts/ingest.mjs
  fi
  if [ ! -f data/calvin.db ]; then
    node --no-warnings scripts/build-calvin-db.mjs
  fi
  if [ ! -f data/institutes.db ]; then
    node --no-warnings scripts/build-institutes-db.mjs
  fi
fi

echo "=== [2/6] Checking server & script JS syntax ==="
for f in server/*.mjs \
  scripts/download-raw.mjs \
  scripts/build-calvin-db.mjs \
  scripts/build-institutes-db.mjs \
  scripts/usfm-parser.mjs \
  scripts/cjk-tokenizer.mjs \
  scripts/insights-loader.mjs \
  scripts/cost-guard.mjs \
  scripts/ingest.mjs \
  scripts/generate-insights.mjs \
  scripts/generate-pilot-insights.mjs \
  scripts/generate-embeddings.mjs \
  scripts/prewarm-audio.mjs; do
  # node --check only inspects its first file argument, so check each file.
  node --check "$f"
done

echo "=== [3/6] Type-checking & building frontend (Vite) ==="
npm run build

echo "=== [4/6] Running unit tests ==="
npm run test:unit

echo "=== [5/6] Running API smoke tests ==="
npm run test:smoke

echo "=== [6/6] Running headless browser E2E tests ==="
npm run test:e2e

echo "=== ALL VERIFICATION CHECKS PASSED ==="
