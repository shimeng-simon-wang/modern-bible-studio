/**
 * Layout breakpoints shared by JS. Mirrored in app.css media queries (search for the numbers).
 *  - SHEET_DOCK_MIN: at/above this width the verse sheet docks to the right and Book-Flip
 *    single-language layouts show a two-page spread (see computeBookSpreadMetrics).
 *  - MOBILE_MAX: at/below this width the phone layout applies (tab bar, compact header).
 */
export const SHEET_DOCK_MIN = 880;
export const MOBILE_MAX = 720;
export const AUDIO_TOAST_MAX = 820;

export function matchesMedia(query: string): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

export const isMobileViewport = () => matchesMedia(`(max-width: ${MOBILE_MAX}px)`);
export const isDockViewport = () => matchesMedia(`(min-width: ${SHEET_DOCK_MIN}px)`);
