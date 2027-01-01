/**
 * Curated Chinese & English Scripture reading typefaces with lazy off-critical-path
 * Google Fonts loading so default startup remains zero-extra-bytes while SiYuanHeiTi
 * (Noto Sans SC/TC), Roboto, and Literata stream immediately when selected.
 */

export type ZhFontId = 'serif' | 'sans' | 'kai';
export type EnFontId = 'serif' | 'literata' | 'roboto' | 'inter';

export const VALID_ZH_FONTS = new Set<ZhFontId>(['serif', 'sans', 'kai']);
export const VALID_EN_FONTS = new Set<EnFontId>(['serif', 'literata', 'roboto', 'inter']);

export interface FontStylesheetSpec {
  id: string;
  href: string;
}

const FONT_STYLESHEETS: Record<string, FontStylesheetSpec> = {
  'zh:sans': {
    id: 'mbs-font-zh-sans',
    // Noto Sans SC / TC is the official Google Fonts distribution of SiYuanHeiTi (思源黑体 / Source Han Sans)
    href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700&family=Noto+Sans+TC:wght@400;500;700&display=swap',
  },
  'en:literata': {
    id: 'mbs-font-en-literata',
    href: 'https://fonts.googleapis.com/css2?family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;0,7..72,700;1,7..72,400&display=swap',
  },
  'en:roboto': {
    id: 'mbs-font-en-roboto',
    href: 'https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,400;0,500;0,700;1,400&display=swap',
  },
};

export function getOptionalFontStylesheets(zhFont: ZhFontId, enFont: EnFontId): FontStylesheetSpec[] {
  const specs: FontStylesheetSpec[] = [];
  const zhSpec = FONT_STYLESHEETS[`zh:${zhFont}`];
  if (zhSpec) specs.push(zhSpec);
  const enSpec = FONT_STYLESHEETS[`en:${enFont}`];
  if (enSpec) specs.push(enSpec);
  return specs;
}

/**
 * Lazily appends Google Fonts stylesheets for non-default reading fonts (SiYuanHeiTi / Roboto / Literata)
 * without blocking render or repeating already-mounted <link> elements.
 */
export function ensureReadingFontsLoaded(zhFont: ZhFontId, enFont: EnFontId): void {
  if (typeof document === 'undefined' || !document.head) return;
  for (const spec of getOptionalFontStylesheets(zhFont, enFont)) {
    if (document.getElementById(spec.id)) continue;
    const link = document.createElement('link');
    link.id = spec.id;
    link.rel = 'stylesheet';
    link.href = spec.href;
    link.media = 'print';
    link.addEventListener('load', () => {
      link.media = 'all';
    });
    document.head.appendChild(link);
  }
}
