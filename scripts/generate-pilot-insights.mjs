#!/usr/bin/env node
/**
 * Backward-compatible entrypoint for generating curated insights.
 * Defaults to the 5 pilot books (RUT, LUK, JHN, ROM, PSA), or pass `--all` for all 66 books
 * or `--books=GEN,EXO` for specific books. Delegates to scripts/generate-insights.mjs.
 */
import { runGenerateInsights } from './generate-insights.mjs';

runGenerateInsights({ defaultAll: false }).catch((err) => {
  console.error(err);
  process.exit(1);
});
