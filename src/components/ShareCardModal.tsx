import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import type { UiCopy, UiLocale } from '../lib/i18n';
import { buildShareUrl } from '../lib/routing';
import type { AlignedVerse, ZhScript } from '../lib/types';

export type ShareCardTheme = 'dawn' | 'walnut' | 'parchment';
export type ShareCardAspect = 'square' | 'story';

interface ShareCardModalProps {
  verse: AlignedVerse | null;
  chapterVerses: AlignedVerse[];
  bookId: string;
  bookNameZh: string;
  bookNameEn: string;
  chapter: number;
  zhScript: ZhScript;
  uiLocale: UiLocale;
  uiCopy: UiCopy;
  onClose: () => void;
}

const THEME_PALETTES: Record<
  ShareCardTheme,
  {
    bgStart: string;
    bgEnd: string;
    glowColor: string;
    border: string;
    ref: string;
    zh: string;
    en: string;
    divider: string;
    cuv: string;
    footer: string;
    urlPillBg: string;
  }
> = {
  dawn: {
    bgStart: '#4E2E19',
    bgEnd: '#1C130C',
    glowColor: 'rgba(245, 196, 118, 0.22)',
    border: 'rgba(242, 191, 116, 0.42)',
    ref: '#F5C476',
    zh: '#FFF8EE',
    en: '#E6D6C1',
    divider: 'rgba(245, 196, 118, 0.24)',
    cuv: '#C9B59C',
    footer: 'rgba(245, 196, 118, 0.85)',
    urlPillBg: 'rgba(255, 244, 224, 0.08)',
  },
  walnut: {
    bgStart: '#261C14',
    bgEnd: '#15100B',
    glowColor: 'rgba(227, 163, 101, 0.12)',
    border: 'rgba(227, 163, 101, 0.35)',
    ref: '#E3A365',
    zh: '#F8F2E7',
    en: '#D9CCBA',
    divider: 'rgba(255, 255, 255, 0.16)',
    cuv: '#B5A694',
    footer: 'rgba(227, 163, 101, 0.78)',
    urlPillBg: 'rgba(255, 255, 255, 0.06)',
  },
  parchment: {
    bgStart: '#FBF7EF',
    bgEnd: '#F2E8D6',
    glowColor: 'rgba(181, 104, 46, 0.09)',
    border: 'rgba(154, 86, 36, 0.28)',
    ref: '#9A5624',
    zh: '#241B14',
    en: '#4D3D30',
    divider: 'rgba(154, 86, 36, 0.18)',
    cuv: '#766454',
    footer: 'rgba(122, 74, 38, 0.82)',
    urlPillBg: 'rgba(154, 86, 36, 0.07)',
  },
};

function renderShareCardCanvas({
  selectedVerses,
  zhScript,
  refLabel,
  shareUrl,
  includeCuv,
  theme,
  aspect,
  logoImg,
}: {
  selectedVerses: AlignedVerse[];
  zhScript: ZhScript;
  refLabel: string;
  shareUrl: string;
  includeCuv: boolean;
  theme: ShareCardTheme;
  aspect: ShareCardAspect;
  logoImg: HTMLImageElement | null;
}): HTMLCanvasElement | null {
  if (selectedVerses.length === 0) return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = THEME_PALETTES[theme];
  const isStory = aspect === 'story';
  const W = 1080;
  const MAX_W = 904;

  const zhFont = selectedVerses.length > 2 ? '600 38px "Noto Serif SC", "Songti SC", serif' : '600 44px "Noto Serif SC", "Songti SC", serif';
  const zhLead = selectedVerses.length > 2 ? 56 : 64;
  const enFont = selectedVerses.length > 2 ? '400 28px "Source Serif 4", Georgia, serif' : '400 32px "Source Serif 4", Georgia, serif';
  const enLead = selectedVerses.length > 2 ? 40 : 46;
  const cuvFont = '400 23px "Noto Serif SC", "Songti SC", serif';
  const cuvLead = 36;

  const zhText = selectedVerses
    .map((v) => (selectedVerses.length > 1 ? `${v.verseLabel} ${zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs}` : zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs))
    .join(' ');
  const enText = selectedVerses
    .map((v) => (selectedVerses.length > 1 ? `${v.verseLabel} ${v.bsb}` : v.bsb))
    .join(' ');
  const cuvRaw = selectedVerses.map((v) => v.cuv).filter(Boolean).join(' ');

  const NO_LINE_START = /^[，。；：！？、）」』》】”’,.!?;:)\]]/;
  const wrapLines = (text: string, maxW: number, font: string) => {
    ctx.font = font;
    const lines: string[] = [];
    for (const para of text.split('\n')) {
      const tokens =
        para.match(
          /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]|[^\s\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]+\s*|\s+/gu,
        ) ?? [];
      let line = '';
      for (const tok of tokens) {
        const test = line + tok;
        // Keep closing/trailing CJK punctuation attached to previous character (kinsoku)
        if (ctx.measureText(test.trimEnd()).width > maxW && line.trim() && !NO_LINE_START.test(tok)) {
          lines.push(line.trimEnd());
          line = tok.trimStart();
        } else {
          line = test;
        }
      }
      if (line.trim()) lines.push(line.trimEnd());
    }
    return lines;
  };
  const clampLines = (lines: string[], max: number) =>
    lines.length > max ? [...lines.slice(0, max - 1), `${lines[max - 1].replace(/\s*\S$/u, '')}…`] : lines;

  const maxLinesPerBlock = isStory ? 16 : 12;
  const zhLines = clampLines(wrapLines(zhText, MAX_W, zhFont), maxLinesPerBlock);
  const enLines = clampLines(wrapLines(enText, MAX_W, enFont), maxLinesPerBlock);
  const cuvLines =
    includeCuv && cuvRaw
      ? clampLines(wrapLines(`和合本参考：${cuvRaw}`, MAX_W, cuvFont), isStory ? 7 : 5)
      : [];

  const textBlockH =
    72 +
    zhLines.length * zhLead +
    26 +
    enLines.length * enLead +
    (cuvLines.length ? 30 + cuvLines.length * cuvLead + 18 : 0);

  canvas.width = W;
  canvas.height = isStory ? Math.max(1920, textBlockH + 460) : Math.max(1080, textBlockH + 310);

  // Background gradient + warm radial morning glow
  const grad = ctx.createLinearGradient(0, 0, W, canvas.height);
  grad.addColorStop(0, palette.bgStart);
  grad.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, canvas.height);

  const radial = ctx.createRadialGradient(W * 0.5, 110, 40, W * 0.5, 220, 680);
  radial.addColorStop(0, palette.glowColor);
  radial.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, W, canvas.height);

  // Heirloom frame
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 3;
  ctx.strokeRect(44, 44, W - 88, canvas.height - 88);

  // Top brand lockup (icon + 悦读圣经 · Joyful Reader)
  const topY = isStory ? 128 : 96;
  let brandX = 88;
  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.drawImage(logoImg, brandX, topY - 34, 44, 44);
    brandX += 58;
  }
  ctx.fillStyle = palette.footer;
  ctx.font = '700 26px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText('悦读圣经 · JOYFUL READER', brandX, topY - 4, MAX_W - 60);

  // Vertically center the Scripture block in 9:16 story mode for clean phone wallpaper / Stories framing
  let y = isStory ? Math.max(topY + 110, Math.floor((canvas.height - textBlockH) / 2)) : topY + 86;

  ctx.fillStyle = palette.ref;
  ctx.font = '600 30px "Inter", system-ui, sans-serif';
  ctx.fillText(refLabel, 88, y, MAX_W);
  y += 66;

  ctx.fillStyle = palette.zh;
  ctx.font = zhFont;
  for (const l of zhLines) {
    ctx.fillText(l, 88, y);
    y += zhLead;
  }

  y += 22;
  ctx.fillStyle = palette.en;
  ctx.font = enFont;
  for (const l of enLines) {
    ctx.fillText(l, 88, y);
    y += enLead;
  }

  if (cuvLines.length) {
    y += 26;
    ctx.strokeStyle = palette.divider;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(88, y - 16);
    ctx.lineTo(992, y - 16);
    ctx.stroke();

    ctx.fillStyle = palette.cuv;
    ctx.font = cuvFont;
    for (const l of cuvLines) {
      ctx.fillText(l, 88, y + 18);
      y += cuvLead;
    }
  }

  // Footer: clickable short link pill + open license attribution
  const shortDisplayUrl = shareUrl.replace(/^https?:\/\//i, '');
  const footerBaseY = canvas.height - (isStory ? 132 : 112);

  ctx.fillStyle = palette.urlPillBg;
  ctx.fillRect(88, footerBaseY - 34, MAX_W, 44);
  ctx.fillStyle = palette.ref;
  ctx.font = '600 22px "Inter", system-ui, sans-serif';
  ctx.fillText(`🔗 ${shortDisplayUrl}`, 104, footerBaseY - 5, MAX_W - 32);

  ctx.fillStyle = palette.footer;
  ctx.font = '500 19px "Inter", system-ui, sans-serif';
  ctx.fillText(
    'Biblica Open Contemporary Bible (CC BY-SA 4.0) & BSB (Public Domain)',
    88,
    footerBaseY + 34,
    MAX_W,
  );

  return canvas;
}

export function ShareCardModal({
  verse,
  chapterVerses,
  bookId,
  bookNameZh,
  bookNameEn,
  chapter,
  zhScript,
  uiLocale,
  uiCopy,
  onClose,
}: ShareCardModalProps) {
  const titleId = useId();
  const [includeCuv, setIncludeCuv] = useState(true);
  const [theme, setTheme] = useState<ShareCardTheme>('dawn');
  const [aspect, setAspect] = useState<ShareCardAspect>('square');
  const [endVerseNum, setEndVerseNum] = useState<number>(verse?.verseStart ?? 1);
  const [copiedMode, setCopiedMode] = useState<'none' | 'text' | 'link'>('none');
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [logoLoaded, setLogoLoaded] = useState(false);

  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const img = new Image();
    img.src = '/icon.svg';
    img.onload = () => {
      logoImgRef.current = img;
      setLogoLoaded(true);
    };
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const { dialogProps } = useModalDialog(verse != null, onClose, {
    onOpen: () => {
      setCopiedMode('none');
      if (verse) setEndVerseNum(verse.verseStart);
    },
  });

  useEffect(() => {
    if (verse) setEndVerseNum(verse.verseStart);
  }, [verse?.verseStart]);

  const startIdx = useMemo(() => {
    if (!verse) return -1;
    return chapterVerses.findIndex((v) => v.verseStart === verse.verseStart);
  }, [chapterVerses, verse]);

  // Allow extending up to 6 consecutive verses (e.g., Psalm 23:1-4, Ruth 1:16-17)
  const rangeCandidates = useMemo(() => {
    if (!verse || startIdx < 0) return verse ? [verse] : [];
    return chapterVerses.slice(startIdx, Math.min(chapterVerses.length, startIdx + 6));
  }, [chapterVerses, startIdx, verse]);

  const selectedVerses = useMemo(() => {
    if (!verse) return [];
    const list = rangeCandidates.filter((v) => v.verseStart <= endVerseNum);
    return list.length > 0 ? list : [verse];
  }, [endVerseNum, rangeCandidates, verse]);

  const verseRangeLabel = useMemo(() => {
    if (selectedVerses.length === 0) return '';
    if (selectedVerses.length === 1) return selectedVerses[0].verseLabel;
    return `${selectedVerses[0].verseStart}–${selectedVerses[selectedVerses.length - 1].verseEnd}`;
  }, [selectedVerses]);

  const refLabel = verse
    ? `${bookNameZh} ${chapter}:${verseRangeLabel} · ${bookNameEn} ${chapter}:${verseRangeLabel}`
    : '';

  const shareUrl = useMemo(() => {
    if (!verse || typeof window === 'undefined') return '';
    const last = selectedVerses[selectedVerses.length - 1] || verse;
    return buildShareUrl(window.location.origin, {
      bookId,
      chapter,
      verse: verse.verseStart,
      verseEnd: last.verseEnd > verse.verseStart ? last.verseEnd : null,
      lang: uiLocale === 'en' ? 'en' : uiLocale === 'zh-Hant' ? 'zh-Hant' : null,
    });
  }, [bookId, chapter, selectedVerses, uiLocale, verse]);

  const buildCanvas = useCallback(() => {
    return renderShareCardCanvas({
      selectedVerses,
      zhScript,
      refLabel,
      shareUrl,
      includeCuv,
      theme,
      aspect,
      logoImg: logoImgRef.current,
    });
  }, [aspect, includeCuv, refLabel, selectedVerses, shareUrl, theme, zhScript]);

  useEffect(() => {
    if (!verse) {
      setPreviewUrl('');
      return;
    }
    const canvas = buildCanvas();
    if (!canvas) return;
    try {
      setPreviewUrl(canvas.toDataURL('image/png'));
    } catch {
      setPreviewUrl('');
    }
  }, [buildCanvas, logoLoaded, verse]);

  const showCopiedFeedback = (mode: 'text' | 'link') => {
    setCopiedMode(mode);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedMode('none'), 2200);
  };

  const buildPlainQuoteText = () => {
    const zhJoined = selectedVerses
      .map((v) => (selectedVerses.length > 1 ? `${v.verseLabel} ${zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs}` : zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs))
      .join(' ');
    const enJoined = selectedVerses
      .map((v) => (selectedVerses.length > 1 ? `${v.verseLabel} ${v.bsb}` : v.bsb))
      .join(' ');
    const cuvJoined = selectedVerses.map((v) => v.cuv).filter(Boolean).join(' ');
    const lines = [`【${refLabel}】`, `${zhJoined}（当代译本）`, `${enJoined} (BSB)`];
    if (includeCuv && cuvJoined) {
      lines.push(`— 和合本参考：${cuvJoined}`);
    }
    if (shareUrl) {
      lines.push(`📖 ${uiCopy.brandName}：${shareUrl}`);
    }
    return lines.join('\n');
  };

  const copyPlainText = async () => {
    if (!verse) return;
    try {
      await navigator.clipboard.writeText(buildPlainQuoteText());
      showCopiedFeedback('text');
    } catch {
      // fallback ignored
    }
  };

  const copyDirectLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showCopiedFeedback('link');
    } catch {
      // fallback ignored
    }
  };

  const downloadCardPng = () => {
    if (!verse) return;
    const canvas = buildCanvas();
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${bookNameEn.replace(/\s+/g, '_')}_${chapter}_${verseRangeLabel.replace(/–/g, '-')}.png`;
    a.click();
  };

  const handleNativeShare = async () => {
    if (!verse || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      downloadCardPng();
      return;
    }
    const text = buildPlainQuoteText();
    const filename = `${bookNameEn.replace(/\s+/g, '_')}_${chapter}_${verseRangeLabel.replace(/–/g, '-')}.png`;
    try {
      const canvas = buildCanvas();
      if (canvas && typeof canvas.toBlob === 'function') {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) {
          const file = new File([blob], filename, { type: 'image/png' });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
            await navigator.share({
              title: `${refLabel} · ${uiCopy.brandName}`,
              text,
              url: shareUrl,
              files: [file],
            });
            return;
          }
        }
      }
      await navigator.share({
        title: `${refLabel} · ${uiCopy.brandName}`,
        text,
        url: shareUrl,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  const supportsWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <dialog aria-labelledby={titleId} {...dialogProps} data-testid="share-card-dialog">
      <div className="modal-header">
        <h2 id={titleId}>{uiCopy.shareCardTitle}</h2>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close share card">
            ✕
          </button>
        </form>
      </div>

      {verse && (
        <div className="modal-body share-card-body">
          {/* Controls: passage range, theme, aspect */}
          <div className="share-controls-grid">
            {rangeCandidates.length > 1 && (
              <label className="share-control-group">
                <span>{uiCopy.passageRange}</span>
                <select
                  className="share-select"
                  value={endVerseNum}
                  onChange={(e) => setEndVerseNum(Number(e.target.value))}
                  data-testid="share-range-select"
                >
                  {rangeCandidates.map((cand) => (
                    <option key={cand.verseStart} value={cand.verseStart}>
                      {cand.verseStart === verse.verseStart
                        ? `${chapter}:${verse.verseLabel}`
                        : `${chapter}:${verse.verseStart}–${cand.verseEnd}`}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="share-control-group">
              <span>{uiCopy.cardTheme}</span>
              <div className="segmented" role="group" aria-label={uiCopy.cardTheme}>
                <button
                  type="button"
                  aria-pressed={theme === 'dawn'}
                  onClick={() => setTheme('dawn')}
                  data-testid="share-theme-dawn"
                >
                  {uiCopy.themeDawn}
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'walnut'}
                  onClick={() => setTheme('walnut')}
                  data-testid="share-theme-walnut"
                >
                  {uiCopy.themeWalnut}
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'parchment'}
                  onClick={() => setTheme('parchment')}
                  data-testid="share-theme-parchment"
                >
                  {uiCopy.themeParchment}
                </button>
              </div>
            </div>

            <div className="share-control-group">
              <span>{uiCopy.cardAspect}</span>
              <div className="segmented" role="group" aria-label={uiCopy.cardAspect}>
                <button
                  type="button"
                  aria-pressed={aspect === 'square'}
                  onClick={() => setAspect('square')}
                  data-testid="share-aspect-square"
                >
                  {uiCopy.aspectSquare}
                </button>
                <button
                  type="button"
                  aria-pressed={aspect === 'story'}
                  onClick={() => setAspect('story')}
                  data-testid="share-aspect-story"
                >
                  {uiCopy.aspectStory}
                </button>
              </div>
            </div>
          </div>

          {/* Live rendered PNG <img> so WeChat / mobile users can long-press to save or forward */}
          {previewUrl ? (
            <div className={`share-image-stage ${aspect === 'story' ? 'is-story' : ''}`}>
              <img
                src={previewUrl}
                alt={`${refLabel} 经文分享卡片`}
                className="share-rendered-img"
                data-testid="share-card-preview-img"
              />
            </div>
          ) : (
            <div className="share-preview-box">
              <div style={{ fontSize: '0.82rem', color: '#E3A365', fontWeight: 600 }}>{refLabel}</div>
              <div className="share-preview-zh">
                {selectedVerses.map((v) => (zhScript === 'cmncbt' ? v.cmncbt : v.cmncbs)).join(' ')}
              </div>
              <div className="share-preview-en">{selectedVerses.map((v) => v.bsb).join(' ')}</div>
            </div>
          )}

          <p className="share-wechat-hint">{uiCopy.wechatSaveHint}</p>

          <label className="share-cuv-checkbox">
            <input
              type="checkbox"
              checked={includeCuv}
              onChange={(e) => setIncludeCuv(e.target.checked)}
              data-testid="share-include-cuv"
            />
            {uiCopy.includeCuvLabel}
          </label>

          <div className="share-action-row">
            {supportsWebShare && (
              <button
                type="button"
                className="nav-pill active-pill"
                onClick={handleNativeShare}
                data-testid="native-share-card-btn"
              >
                {uiCopy.nativeShareBtn}
              </button>
            )}
            <button
              type="button"
              className={`nav-pill ${supportsWebShare ? '' : 'active-pill'}`}
              onClick={downloadCardPng}
              data-testid="download-card-btn"
            >
              {uiCopy.downloadPngBtn}
            </button>
            <button
              type="button"
              className="nav-pill"
              onClick={copyPlainText}
              data-testid="copy-card-text-btn"
            >
              {copiedMode === 'text' ? uiCopy.copiedText : uiCopy.copyQuoteAndLink}
            </button>
            <button
              type="button"
              className="nav-pill"
              onClick={copyDirectLink}
              data-testid="copy-card-link-btn"
            >
              {copiedMode === 'link' ? uiCopy.copiedText : uiCopy.copyDirectLink}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
