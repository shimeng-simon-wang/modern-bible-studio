/**
 * Single source of user-facing names (Chinese-first, no translation codes).
 * Translation codes (cmncbs / BSB / CUV …) belong only in the attribution footer and `title` tooltips.
 */
import type { LayoutMode, ZhScript } from './types';

export const LAYOUT_LABELS: Record<LayoutMode, string> = {
  parallel: '双语',
  'zh-only': '中文',
  'en-only': 'English',
  'three-col': '三栏 · 加和合本',
};

/** Short hint shown under each option in the language menu. */
export const LAYOUT_HINTS: Record<LayoutMode, string> = {
  parallel: '中文 + 英文对照',
  'zh-only': '只读当代译本',
  'en-only': 'English only',
  'three-col': '再加一栏和合本',
};

export const LAYOUT_ORDER: LayoutMode[] = ['parallel', 'zh-only', 'en-only', 'three-col'];

export const TRANSLATION_NAMES = {
  cmncbs: '当代译本',
  cmncbt: '當代譯本',
  bsb: '英文 BSB',
  cuv: '和合本',
} as const;

export function zhTranslationName(script: ZhScript): string {
  return script === 'cmncbt' ? TRANSLATION_NAMES.cmncbt : TRANSLATION_NAMES.cmncbs;
}

/** Human description of what's on screen for a layout, e.g. "当代译本 + 英文 BSB". */
export function layoutTranslationSummary(layout: LayoutMode, script: ZhScript): string {
  const zh = zhTranslationName(script);
  if (layout === 'zh-only') return zh;
  if (layout === 'en-only') return TRANSLATION_NAMES.bsb;
  if (layout === 'three-col') return `${zh} + ${TRANSLATION_NAMES.bsb} + ${TRANSLATION_NAMES.cuv}`;
  return `${zh} + ${TRANSLATION_NAMES.bsb}`;
}

export const dayLabel = (n: number) => `第 ${n} 天`;
