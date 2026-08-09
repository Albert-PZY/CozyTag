/** 批量操作条：选中书签后从底部浮出 */
import { on, store } from '../state';
import { el } from '../util';
import { pickFolder } from './dialogs';
import { icon, type IconName } from './icons';
import { toast, notice } from './toast';

export class SelBar {
  private readonly count: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.count = el('span', { class: 'selbar__count' });
    root.append(this.count, ...this.buttons());
    on('selection', () => this.sync());
    on('view', () => this.sync());
    this.sync();
  }

  private buttons(): HTMLElement[] {
    const make = (name: IconName, label: string, run: () => void, danger = false) => {
      const b = el('button', { class: `btn btn--sm${danger ? ' btn--danger' : ''}`, type: 'button', html: icon(name) });
      b.appendChild(el('span', { text: label }));
      b.addEventListener('click', run);
      return b;
    };
    return [
      make('move', '移动到', async () => {
        const ids = [...store.selection];
        const r = await pickFolder(`移动 ${ids.length} 条书签`);
        if (!r) return;
        await store.moveBookmarks(ids, r.folderId);
        store.clearSelection();
        toast(`已移动 ${ids.length} 条书签`);
      }),
      make('star', '加星标', async () => {
        const ids = [...store.selection];
        await store.toggleFavorite(ids, true);
        toast(`已为 ${ids.length} 条书签加星标`);
      }),
      make('download', '导出所选', () => {
        document.dispatchEvent(new CustomEvent('cozytag:export'));
      }),
      make(
        'trash',
        '删除',
        async () => {
          const ids = [...store.selection];
          await store.deleteBookmarks(ids);
          notice(`已将 ${ids.length} 条书签移入回收站`, { kind: 'ok' });
          toast(`已删除 ${ids.length} 条书签`, { action: { label: '撤销', onClick: () => void store.undo() } });
        },
        true,
      ),
      make('x', '取消', () => store.clearSelection()),
    ];
  }

  private sync(): void {
    const n = store.selection.size;
    this.root.classList.toggle('is-open', n > 0);
    document.querySelector('.app')?.classList.toggle('is-selecting', n > 0);
    if (n) this.count.innerHTML = `已选中 <b>${n}</b> 条`;
  }
}
