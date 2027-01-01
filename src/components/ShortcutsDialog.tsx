import { useId } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<[keys: string[], label: string]> = [
  [['Space'], '朗读 / 暂停'],
  [['F'], '翻页 / 滚动'],
  [['['], '上一章'],
  [[']'], '下一章'],
  [['←', '→'], '翻页（翻页模式）'],
  [['/', '⌘K'], '搜索经文'],
  [['B'], '经卷目录'],
  [['P'], '读经计划'],
  [['N'], '我的笔记'],
  [['1', '2', '3'], '纯读 / 听经 / 研经'],
  [['Esc'], '关闭面板'],
  [['?'], '显示本帮助'],
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const titleId = useId();
  const { dialogProps } = useModalDialog(open, onClose);

  return (
    <dialog aria-labelledby={titleId} className="shortcuts-dialog" {...dialogProps} data-testid="shortcuts-dialog">
      <div className="modal-header">
        <h2 id={titleId}>键盘快捷键</h2>
        <form method="dialog">
          <button type="submit" className="icon-btn" aria-label="关闭快捷键帮助">
            ✕
          </button>
        </form>
      </div>
      <div className="modal-body">
        <dl className="shortcuts-list">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={label} className="shortcuts-row">
              <dt>
                {keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  );
}
