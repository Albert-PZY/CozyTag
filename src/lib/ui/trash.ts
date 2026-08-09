/** 回收站：软删除的书签/分类清单，支持二次确认彻底删除或恢复 */
import { store } from '../state';
import type { TrashItem } from '../state';
import { el, formatDate } from '../util';
import { icon } from './icons';
import { openModal, confirmDialog, type ModalHandle } from './modal';
import { notice, toast } from './toast';

function summarize(t: TrashItem): string {
  const parts: string[] = [];
  if (t.folders.length) parts.push(`${t.folders.length} 个分类`);
  if (t.bookmarks.length) parts.push(`${t.bookmarks.length} 条书签`);
  return parts.join(' · ') || '空条目';
}

function renderList(host: HTMLElement, handle: ModalHandle): void {
  host.replaceChildren();

  if (!store.trash.length) {
    host.appendChild(
      el('div', { class: 'trash-empty' }, [
        el('span', { class: 'trash-empty__icon', html: icon('trash') }),
        el('p', { class: 'trash-empty__title', text: '回收站是空的' }),
        el('p', { class: 'field__hint', text: '删除的标签页或分类会先移到这里，可随时恢复或彻底清除。' }),
      ]),
    );
    return;
  }

  const list = el('div', { class: 'trash-list' });
  for (const t of store.trash) {
    const row = el('div', { class: 'trash-row' }, [
      el('span', { class: 'trash-row__icon', html: icon(t.folders.length ? 'folder' : 'bookmark') }),
      el('div', { class: 'trash-row__main' }, [
        el('span', { class: 'trash-row__label', text: t.label }),
        el('span', { class: 'trash-row__meta', text: `${summarize(t)} · ${formatDate(t.deletedAt)}` }),
      ]),
    ]);

    const restore = el('button', { class: 'btn btn--sm', type: 'button', title: '恢复' }, [
      el('span', { class: 'btn__icon', html: icon('refresh') }),
      el('span', { text: '恢复' }),
    ]);
    restore.addEventListener('click', async () => {
      const label = await store.restoreTrash(t.id);
      notice(label ? `已恢复：${label}` : '已恢复', { kind: 'ok' });
      renderList(host, handle);
    });

    const purge = el('button', { class: 'btn btn--sm btn--outline trash-row__purge', type: 'button', title: '彻底删除' }, [
      el('span', { class: 'btn__icon', html: icon('trash') }),
    ]);
    purge.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '彻底删除',
        message: `「${t.label}」将被永久删除，此操作不可恢复。`,
        confirmText: '彻底删除',
        danger: true,
      });
      if (!ok) return;
      await store.purgeTrash(t.id);
      notice('已彻底删除', { kind: 'warn' });
      renderList(host, handle);
    });

    row.append(el('div', { class: 'trash-row__acts' }, [restore, purge]));
    list.appendChild(row);
  }
  host.appendChild(list);
}

export function openTrashDialog(): void {
  const handle = openModal({ title: '回收站', subtitle: '删除的内容会先暂存于此', width: 540 });
  const host = el('div', { class: 'trash-host' });
  handle.body.appendChild(host);
  renderList(host, handle);

  const empty = el('button', { class: 'btn btn--outline', type: 'button', text: '清空回收站' });
  empty.addEventListener('click', async () => {
    if (!store.trash.length) {
      toast('回收站已经是空的', { kind: 'warn' });
      return;
    }
    const ok = await confirmDialog({
      title: '清空回收站',
      message: `将永久删除全部 ${store.trash.length} 条记录，此操作不可恢复。`,
      confirmText: '全部清空',
      danger: true,
    });
    if (!ok) return;
    await store.emptyTrash();
    notice('回收站已清空', { kind: 'warn' });
    renderList(host, handle);
  });

  const close = el('button', { class: 'btn btn--primary', type: 'button', text: '完成' });
  close.addEventListener('click', () => handle.close());
  handle.foot.append(empty, el('div', { class: 'spacer' }), close);
}
