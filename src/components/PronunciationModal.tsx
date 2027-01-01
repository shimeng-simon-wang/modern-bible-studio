import { useEffect, useId, useRef, useState } from 'react';
import { fetchLexicon, removeLexiconEntry, saveLexiconEntry } from '../lib/api';
import type { LexiconEntry } from '../lib/types';

interface PronunciationModalProps {
  open: boolean;
  onClose: () => void;
}

export function PronunciationModal({ open, onClose }: PronunciationModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<LexiconEntry[]>([]);
  const [source, setSource] = useState('');
  const [spoken, setSpoken] = useState('');
  const [lang, setLang] = useState('zh');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setMessage(null);
      fetchLexicon()
        .then((res) => setEntries(res.entries || []))
        .catch(() => {});
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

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

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!source.trim() || !spoken.trim()) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await saveLexiconEntry({ source, spoken, lang, notes });
      setEntries(res.lexicon.entries);
      setSource('');
      setSpoken('');
      setNotes('');
      setMessage('已保存！下次朗读包含该词的经节时会自动按新发音重新合成，页面显示经文保持 100% 原文不变。');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await removeLexiconEntry(id);
      setEntries(res.lexicon.entries);
      setMessage(null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '删除失败 · Delete failed');
    }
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
      data-testid="lexicon-dialog"
    >
      <div className="modal-header">
        <h2 id={titleId}>朗读正音词典 · TTS Pronunciation Lexicon</h2>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="Close pronunciation lexicon">
            ✕
          </button>
        </form>
      </div>

      <div className="modal-body">
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
          仅在语音合成前静默替换同音字/多音字（例如 <code>拿俄米 → 拿鹅米</code>、<code>长老 → 掌老</code>），
          <strong>屏幕上的圣经经文绝不改动任何一字</strong>。更新词条后，受影响的经节会自动生成新的缓存键并按正确读音朗读。
        </p>

        <form className="lexicon-form" onSubmit={handleAdd}>
          <input
            type="text"
            className="search-input"
            aria-label="Original Scripture term"
            placeholder="经文原词（如：拿俄米）"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            required
            data-testid="lexicon-source-input"
          />
          <input
            type="text"
            className="search-input"
            aria-label="Spoken TTS homophone override"
            placeholder="朗读替音（如：拿鹅米）"
            value={spoken}
            onChange={(e) => setSpoken(e.target.value)}
            required
            data-testid="lexicon-spoken-input"
          />
          <select
            className="search-input"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Language scope"
          >
            <option value="zh">简体中文 (zh)</option>
            <option value="zh-Hant">繁體中文 (zh-Hant)</option>
            <option value="en">English (en)</option>
          </select>
          <input
            type="text"
            className="search-input"
            aria-label="Optional pronunciation note"
            placeholder="备注（可选，如多音字说明）"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button type="submit" className="nav-pill active-pill" disabled={saving} data-testid="lexicon-save-btn">
            {saving ? '保存中…' : '+ 添加 / 更新规则'}
          </button>
        </form>

        {message && (
          <div role="status" aria-live="polite" style={{ fontSize: '0.84rem', color: 'var(--clarity-ink)', padding: '0.4rem 0.6rem', background: 'var(--bg-clarity)', borderRadius: '8px' }}>
            {message}
          </div>
        )}

        <div className="lexicon-list">
          {entries.map((entry) => (
            <div key={entry.id} className="lexicon-row" data-testid={`lexicon-entry-${entry.source}`}>
              <div>
                <strong>{entry.source}</strong> → <span style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>{entry.spoken}</span>{' '}
                <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>({entry.lang})</span>
                {entry.notes && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: '0.15rem' }}>
                    {entry.notes}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="micro-btn"
                onClick={() => handleDelete(entry.id)}
                aria-label={`Remove ${entry.source}`}
              >
                删除
              </button>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
