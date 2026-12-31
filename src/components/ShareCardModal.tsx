import { useEffect, useId, useRef, useState } from 'react';
import type { AlignedVerse, ZhScript } from '../lib/types';

interface ShareCardModalProps {
  verse: AlignedVerse | null;
  bookNameZh: string;
  bookNameEn: string;
  chapter: number;
  zhScript: ZhScript;
  onClose: () => void;
}

export function ShareCardModal({
  verse,
  bookNameZh,
  bookNameEn,
  chapter,
  zhScript,
  onClose,
}: ShareCardModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [includeCuv, setIncludeCuv] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (verse && !dialog.open) {
      setCopied(false);
      dialog.showModal();
    } else if (!verse && dialog.open) {
      dialog.close();
    }
  }, [verse]);

  // Safari fallback for closedby="any"
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const zhText = verse ? (zhScript === 'cmncbt' ? verse.cmncbt : verse.cmncbs) : '';
  const refLabel = verse ? `${bookNameZh} ${chapter}:${verse.verseLabel} · ${bookNameEn} ${chapter}:${verse.verseLabel}` : '';

  const copyPlainText = async () => {
    if (!verse) return;
    const lines = [
      `【${refLabel}】`,
      `${zhText}（当代译本 ${zhScript}）`,
      `${verse.bsb} (BSB)`,
    ];
    if (includeCuv && verse.cuv) {
      lines.push(`— 和合本参考：${verse.cuv}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback ignored
    }
  };

  const downloadCardPng = () => {
    if (!verse) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = includeCuv ? 1080 : 900;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Warm heirloom dark walnut background
    const grad = ctx.createLinearGradient(0, 0, 1080, canvas.height);
    grad.addColorStop(0, '#261C14');
    grad.addColorStop(1, '#15100B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = 'rgba(227, 163, 101, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, canvas.width - 84, canvas.height - 84);

    const wrapLines = (text: string, maxW: number, font: string) => {
      ctx.font = font;
      const lines: string[] = [];
      let line = '';
      for (const ch of text) {
        if (ch === '\n') {
          lines.push(line);
          line = '';
          continue;
        }
        const test = line + ch;
        if (ctx.measureText(test).width > maxW && line.length > 0) {
          lines.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      return lines;
    };

    let y = 128;
    ctx.fillStyle = '#E3A365';
    ctx.font = '600 30px "Inter", sans-serif';
    ctx.fillText(refLabel, 88, y);
    y += 72;

    const zhLines = wrapLines(zhText, 904, '600 44px "Noto Serif SC", serif');
    ctx.fillStyle = '#F8F2E7';
    ctx.font = '600 44px "Noto Serif SC", serif';
    for (const l of zhLines.slice(0, 6)) {
      ctx.fillText(l, 88, y);
      y += 64;
    }

    y += 24;
    const enLines = wrapLines(verse.bsb, 904, '400 32px "Source Serif 4", Georgia, serif');
    ctx.fillStyle = '#D9CCBA';
    ctx.font = '400 32px "Source Serif 4", Georgia, serif';
    for (const l of enLines.slice(0, 6)) {
      ctx.fillText(l, 88, y);
      y += 46;
    }

    if (includeCuv && verse.cuv) {
      y += 28;
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(88, y - 16);
      ctx.lineTo(992, y - 16);
      ctx.stroke();

      ctx.fillStyle = '#B5A694';
      ctx.font = '400 24px "Noto Serif SC", serif';
      const cuvLines = wrapLines(`和合本参考：${verse.cuv}`, 904, '400 24px "Noto Serif SC", serif');
      for (const l of cuvLines.slice(0, 4)) {
        ctx.fillText(l, 88, y + 18);
        y += 38;
      }
    }

    ctx.fillStyle = 'rgba(227, 163, 101, 0.72)';
    ctx.font = '500 22px "Inter", sans-serif';
    ctx.fillText('现代读经室 · Biblica Open Contemporary Bible (CC BY-SA 4.0) & BSB (Public Domain)', 88, canvas.height - 76);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${bookNameEn.replace(/\s+/g, '_')}_${chapter}_${verse.verseLabel}.png`;
    a.click();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      data-testid="share-card-dialog"
    >
      <div className="modal-header">
        <h1 id={titleId}>分享双语经文卡 · Bilingual Share Card</h1>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close share card">
            ✕
          </button>
        </form>
      </div>

      {verse && (
        <div className="modal-body">
          <div className="share-preview-box">
            <div style={{ fontSize: '0.82rem', color: '#E3A365', fontWeight: 600 }}>{refLabel}</div>
            <div className="share-preview-zh">{zhText}</div>
            <div className="share-preview-en">{verse.bsb}</div>
            {includeCuv && verse.cuv && (
              <div className="share-preview-cuv">和合本参考：{verse.cuv}</div>
            )}
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.88rem' }}>
            <input
              type="checkbox"
              checked={includeCuv}
              onChange={(e) => setIncludeCuv(e.target.checked)}
            />
            附带和合本参考对照（方便微信/小组对比阅读）
          </label>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <button type="button" className="nav-pill active-pill" onClick={downloadCardPng} data-testid="download-card-btn">
              ⬇ 下载精美图片卡 (PNG)
            </button>
            <button type="button" className="nav-pill" onClick={copyPlainText} data-testid="copy-card-text-btn">
              {copied ? '✓ 已复制文本' : '📋 复制双语经文'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
