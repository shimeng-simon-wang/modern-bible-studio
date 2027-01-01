#!/usr/bin/env node
/**
 * Backward-compatible entrypoint for generating curated insights.
 * Defaults to the 5 pilot books (RUT, LUK, JHN, ROM, PSA), `gemini-3.5-flash-lite`
 * (`thinking_level="minimal"`), `--tier=flex`, and `--max-usd=5.00`.
 * Supports `--all`, `--books=GEN,EXO`, `--model`, `--thinking-level`, `--dry-run`,
 * `--sample <N>`, and `--max-usd <N>`. Delegates to scripts/generate-insights.mjs.
 */
import { runGenerateInsights } from './generate-insights.mjs';

runGenerateInsights({ defaultAll: false }).catch((err) => {
  console.error(err);
  process.exit(1);
});

