/**
 * Shared Gemini API cost-control, thinking-level guardrail, token accounting,
 * calibration projection, and hard --max-usd budget cap utilities for bulk CLI scripts.
 *
 * Pricing reflects official Gemini Developer API rates effective Jan 1, 2027
 * (USD per 1,000,000 tokens; Flex and Batch tiers are 50% of Standard).
 *
 * Key billing rule (Gemini Thinking docs):
 *   Billed output tokens = total_output_tokens + total_thought_tokens.
 */

export const DEFAULT_BULK_TEXT_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_BULK_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const DEFAULT_MAX_USD = 5.0;
export const AUDIO_TOKENS_PER_SEC = 25;

export const VALID_THINKING_LEVELS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh']);

const MINIMAL_THINKING_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
]);

/**
 * Standard-tier USD per 1M tokens (effective Jan 1, 2027).
 * Flex and Batch tiers apply a 0.5x multiplier.
 */
export const MODEL_PRICING_PER_1M = {
  // Text / multimodal models (output rate covers both visible output + thinking tokens)
  'gemini-3.5-flash-lite': { input: 0.30, output: 2.50, kind: 'text' },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.50, kind: 'text' },
  'gemini-3.6-flash': { input: 1.50, output: 7.50, kind: 'text' },
  'gemini-helium': { input: 1.50, output: 7.50, kind: 'text' },
  'gemini-4-hydrogen': { input: 1.50, output: 7.50, kind: 'text' },
  'gemini-4-neon': { input: 2.00, output: 12.00, kind: 'text' },
  'gemini-4-carbon': { input: 2.50, output: 15.00, kind: 'text' },
  // TTS models (post-Jan 1, 2027 standard rates; 25 audio tokens/sec)
  'gemini-3.8-flash-lite-tts': { input: 1.00, output: 12.00, kind: 'tts' },
  'gemini-3.8-flash-tts': { input: 1.00, output: 18.00, kind: 'tts' },
  // Embedding models
  'gemini-embedding-2': { input: 0.20, output: 0.0, kind: 'embedding' },
  'gemini-embedding-001': { input: 0.15, output: 0.0, kind: 'embedding' },
};

const FALLBACK_PRICING = { input: 1.50, output: 7.50, kind: 'text' };

/**
 * Reads a CLI flag supporting both `--name=value` and `--name value` syntax.
 */
export function readFlagValue(argv, flagName) {
  const prefix = `${flagName}=`;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
    if (arg === flagName && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      return argv[i + 1];
    }
  }
  return null;
}

export function parsePositiveIntFlag(argv, flagName, fallback = null) {
  const raw = readFlagValue(argv, flagName);
  if (raw == null || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid ${flagName} value: "${raw}" (must be a positive integer)`);
  }
  return n;
}

export function parsePositiveFloatFlag(argv, flagName, fallback = null) {
  const raw = readFlagValue(argv, flagName);
  if (raw == null || raw === '') return fallback;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Invalid ${flagName} value: "${raw}" (must be a positive number)`);
  }
  return n;
}

/**
 * Resolves a cost-safe thinking_level for the given model.
 * - Flash-Lite / 3.6-flash models default to "minimal".
 * - Gemini 4 / Helium models default to "low" (never "high") and normalize "minimal" -> "low"
 *   because Gemini 4 models reject "minimal" with HTTP 400.
 */
export function resolveSafeThinkingLevel(model, requestedLevel = null) {
  const supportsMinimal = MINIMAL_THINKING_MODELS.has(model);
  if (!requestedLevel) {
    return {
      level: supportsMinimal ? 'minimal' : 'low',
      warning: null,
    };
  }
  const normalized = String(requestedLevel).trim().toLowerCase();
  if (!VALID_THINKING_LEVELS.has(normalized)) {
    throw new Error(
      `Invalid --thinking-level "${requestedLevel}". Allowed: minimal, low, medium, high, xhigh.`,
    );
  }
  if (normalized === 'minimal' && !supportsMinimal) {
    return {
      level: 'low',
      warning: `Model "${model}" does not support thinking_level="minimal"; normalized to "low".`,
    };
  }
  if (normalized === 'high' || normalized === 'xhigh') {
    return {
      level: normalized,
      warning: `High-cost warning: thinking_level="${normalized}" on "${model}" bills reasoning tokens at the full output token rate!`,
    };
  }
  return { level: normalized, warning: null };
}

export function getModelRates(model, tier = 'standard') {
  const base = MODEL_PRICING_PER_1M[model] || FALLBACK_PRICING;
  const isHalfOff = tier === 'flex' || tier === 'batch';
  const mult = isHalfOff ? 0.5 : 1.0;
  return {
    inputPer1M: base.input * mult,
    outputPer1M: base.output * mult,
    kind: base.kind,
    tier: isHalfOff ? tier : 'standard',
  };
}

/**
 * Computes USD cost from token counts.
 * Thinking tokens are billed at the full output token rate alongside visible output tokens.
 */
export function computeUsdCost({
  model,
  tier = 'standard',
  inputTokens = 0,
  outputTokens = 0,
  thinkingTokens = 0,
}) {
  const rates = getModelRates(model, tier);
  const billedOutput = Math.max(0, outputTokens) + Math.max(0, thinkingTokens);
  const inputUsd = (Math.max(0, inputTokens) / 1_000_000) * rates.inputPer1M;
  const outputUsd = (billedOutput / 1_000_000) * rates.outputPer1M;
  return inputUsd + outputUsd;
}

/**
 * Estimates post-Jan 1, 2027 TTS USD cost from character count & spoken duration.
 * Empirical Mandarin rate: ~4.0 chars/sec; English: ~14.5 chars/sec; 25 audio tokens/sec.
 */
export function estimateTtsCost({
  model = DEFAULT_BULK_TTS_MODEL,
  tier = 'flex',
  chars = 0,
  lang = 'zh',
  audioSeconds = null,
}) {
  const charsPerSec = lang === 'en' ? 14.5 : 4.0;
  const estSec = audioSeconds != null ? audioSeconds : chars / charsPerSec;
  const estInputTokens = Math.ceil(chars * (lang === 'en' ? 0.35 : 1.1));
  const estAudioTokens = Math.ceil(estSec * AUDIO_TOKENS_PER_SEC);
  const estUsd = computeUsdCost({
    model,
    tier,
    inputTokens: estInputTokens,
    outputTokens: estAudioTokens,
    thinkingTokens: 0,
  });
  return {
    estSec: Math.round(estSec),
    estInputTokens,
    estAudioTokens,
    estUsd: Number(estUsd.toFixed(4)),
  };
}

/**
 * Extracts real usage token counts from an Interactions API or generateContent response.
 */
export function extractUsageTokens(response, fallback = {}) {
  const u = response?.usage || response?.usageMetadata || null;
  const inputTokens =
    u?.total_input_tokens ??
    u?.initial_input_tokens ??
    u?.promptTokenCount ??
    fallback.inputTokens ??
    0;
  const outputTokens =
    u?.total_output_tokens ??
    u?.candidatesTokenCount ??
    fallback.outputTokens ??
    0;
  const thinkingTokens =
    u?.total_thought_tokens ??
    u?.thoughtsTokenCount ??
    fallback.thinkingTokens ??
    0;
  return {
    inputTokens: Number(inputTokens) || 0,
    outputTokens: Number(outputTokens) || 0,
    thinkingTokens: Number(thinkingTokens) || 0,
    fromApi: Boolean(u),
  };
}

/**
 * Measures duration in seconds from a raw PCM or RIFF/WAV buffer returned by Gemini TTS.
 */
export function estimateAudioSecondsFromBuffer(buf, { isWav = false, sampleRate = 24000 } = {}) {
  if (!buf || !buf.length) return 0;
  const dataBytes = isWav ? Math.max(0, buf.length - 44) : buf.length;
  // 16-bit mono PCM -> 2 bytes/sample
  return dataBytes / (sampleRate * 2);
}

/**
 * Tracks cumulative API tokens & USD spend with hard --max-usd budget cap enforcement
 * and calibration projection reporting.
 */
export class CostTracker {
  constructor({ model, tier = 'flex', maxUsd = DEFAULT_MAX_USD, thinkingLevel = null }) {
    this.model = model;
    this.tier = tier;
    this.maxUsd = maxUsd;
    this.thinkingLevel = thinkingLevel;
    this.calls = 0;
    this.inputTokens = 0;
    this.outputTokens = 0;
    this.thinkingTokens = 0;
    this.audioSeconds = 0;
    this.totalUsd = 0;
    this.budgetExceeded = false;
  }

  record({
    inputTokens = 0,
    outputTokens = 0,
    thinkingTokens = 0,
    audioSeconds = 0,
    tier = this.tier,
  }) {
    this.calls += 1;
    this.inputTokens += inputTokens;
    this.outputTokens += outputTokens;
    this.thinkingTokens += thinkingTokens;
    this.audioSeconds += audioSeconds;
    const callUsd = computeUsdCost({
      model: this.model,
      tier,
      inputTokens,
      outputTokens,
      thinkingTokens,
    });
    this.totalUsd += callUsd;
    if (this.totalUsd >= this.maxUsd) {
      this.budgetExceeded = true;
    }
    return callUsd;
  }

  isOverBudget() {
    return this.budgetExceeded || this.totalUsd >= this.maxUsd;
  }

  projectTotalUsd(totalPlannedItems) {
    if (this.calls <= 0 || totalPlannedItems <= 0) return 0;
    return (this.totalUsd / this.calls) * totalPlannedItems;
  }

  formatLiveStats() {
    const billedOut = this.outputTokens + this.thinkingTokens;
    const thinkPct = billedOut > 0 ? Math.round((this.thinkingTokens / billedOut) * 100) : 0;
    const parts = [
      `in=${this.inputTokens.toLocaleString()}`,
      `out=${this.outputTokens.toLocaleString()}`,
      `think=${this.thinkingTokens.toLocaleString()}${billedOut > 0 ? ` (${thinkPct}%)` : ''}`,
    ];
    if (this.audioSeconds > 0) {
      parts.push(`audio=${(this.audioSeconds / 60).toFixed(1)}m`);
    }
    parts.push(`spend=$${this.totalUsd.toFixed(4)}/$${this.maxUsd.toFixed(2)}`);
    return parts.join(' | ');
  }

  formatCalibrationReport(totalPlannedItems) {
    const projectedUsd = this.projectTotalUsd(totalPlannedItems);
    const avgIn = this.calls ? Math.round(this.inputTokens / this.calls) : 0;
    const avgOut = this.calls ? Math.round(this.outputTokens / this.calls) : 0;
    const avgThink = this.calls ? Math.round(this.thinkingTokens / this.calls) : 0;
    const billedOut = this.outputTokens + this.thinkingTokens;
    const thinkPct = billedOut > 0 ? Math.round((this.thinkingTokens / billedOut) * 100) : 0;
    const lines = [
      '=== Calibration Cost Report ===',
      `Model: ${this.model} | Tier: ${this.tier}${this.thinkingLevel ? ` | Thinking: ${this.thinkingLevel}` : ''}`,
      `Sampled calls: ${this.calls} / ${totalPlannedItems} total pending`,
      `Observed totals: input=${this.inputTokens.toLocaleString()}, output=${this.outputTokens.toLocaleString()}, thinking=${this.thinkingTokens.toLocaleString()} (${thinkPct}% of billed output)`,
      `Avg per call: input=${avgIn.toLocaleString()}, output=${avgOut.toLocaleString()}, thinking=${avgThink.toLocaleString()}`,
      `Sample spend: $${this.totalUsd.toFixed(4)} USD`,
      `Projected full run (${totalPlannedItems} calls): ~$${projectedUsd.toFixed(2)} USD`,
    ];
    if (totalPlannedItems > 20 || projectedUsd > 2.0) {
      lines.push(
        `Cost gate: Full run exceeds 20 items or $2.00 — review projection and re-run without --sample (setting --max-usd=${Math.max(this.maxUsd, Math.ceil(projectedUsd * 1.25)).toFixed(2)}) once approved.`,
      );
    }
    return lines.join('\n');
  }
}
