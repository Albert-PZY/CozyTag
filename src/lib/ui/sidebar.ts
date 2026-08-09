/** 侧栏：智能视图 + 分类树 + 标签云；同时是拖拽归类的落点 */
import { store, on } from '../state';
import type { Folder, Scope } from '../types';
import { el } from '../util';
import { icon, type IconName } from './icons';
import { openMenu } from './menu';
import { confirmDialog } from './modal';
import { promptFolder } from './dialogs';
import { toast, notice } from './toast';
import { openTrashDialog } from './trash';

const SMART: Array<{ id: string; label: string; icon: IconName }> = [
  { id: 'all', label: '全部书签', icon: 'bookmark' },
  { id: 'recent', label: '最近添加', icon: 'clock' },
  { id: 'favorite', label: '星标', icon: 'star' },
  { id: 'unsorted', label: '未分类', icon: 'inbox' },
  { id: 'duplicates', label: '重复项', icon: 'layers' },
];

const OPEN_KEY = 'cozytag.open-folders';

export class Sidebar {
  private root: HTMLElement;
  private openIds = new Set<string>();

  constructor(root: HTMLElement) {
    this.root = root;
    try {
      const raw = localStorage.getItem(OPEN_KEY);
      if (raw) this.openIds = new Set(JSON.parse(raw) as string[]);
    } catch {
      /* 忽略损坏的本地状态 */
    }
    on('data', () => this.render());
    on('view', () => this.markActive());
    this.render();
  }

  private persistOpen(): void {
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...this.openIds]));
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  private isActive(scope: Scope): boolean {
    return store.scope.kind === scope.kind && store.scope.value === scope.value;
  }

  private markActive(): void {
    for (const node of this.root.querySelectorAll<HTMLElement>('.nav-item')) {
      const kind = node.dataset.kind as Scope['kind'];
      const value = node.dataset.value ?? '';
      node.classList.toggle('is-active', store.scope.kind === kind && store.scope.value === value);
    }
  }

  render(): void {
    const counts = store.folderCounts();
    const total = store.bookmarks.size;
    const dup = store.duplicateIds().size;
    const frag = document.createDocumentFragment();

    /* ---- 智能视图 ---- */
    const g1 = el('div', { class: 'navgroup' });
    g1.appendChild(el('div', { class: 'navgroup__title' }, [el('span', { text: '视图' })]));
    for (const s of SMART) {
      const count =
        s.id === 'all'
          ? total
          : s.id === 'unsorted'
            ? [...store.bookmarks.values()].filter((b) => !b.folderId).length
            : s.id === 'favorite'
              ? [...store.bookmarks.values()].filter((b) => b.favorite).length
              : s.id === 'duplicates'
                ? dup
                : Math.min(200, total);
      if (s.id === 'duplicates' && dup === 0) continue;
      g1.appendChild(this.navItem({ kind: 'smart', value: s.id }, s.label, s.icon, count, 0));
    }
    frag.appendChild(g1);

    /* ---- 分类树 ---- */
    const g2 = el('div', { class: 'navgroup' });
    const addBtn = el('button', { type: 'button', title: '新建分类', html: icon('plus') });
    addBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const draft = await promptFolder('新建分类');
      if (draft) {
        const f = await store.createFolder(draft.name, null, draft.emoji || undefined);
        store.setScope({ kind: 'folder', value: f.id });
        toast(`已创建分类「${f.name}」`);
      }
    });
    g2.appendChild(el('div', { class: 'navgroup__title' }, [el('span', { text: '分类' }), addBtn]));

    const tree = el('div', { class: 'nav-tree' });
    const build = (parentId: string | null, depth: number, host: HTMLElement) => {
      for (const f of store.childFolders(parentId)) {
        const kids = store.childFolders(f.id);
        const c = counts.get(f.id);
        const row = this.navItem(
          { kind: 'folder', value: f.id },
          f.name,
          'folder',
          c ? c.total : 0,
          depth,
          kids.length > 0,
          f,
        );
        host.appendChild(row);
        if (kids.length) {
          const box = el('div', { class: `nav-children${this.openIds.has(f.id) ? '' : ' is-collapsed'}` });
          build(f.id, depth + 1, box);
          host.appendChild(box);
        }
      }
    };
    build(null, 0, tree);
    if (!tree.childNodes.length) {
      tree.appendChild(
        el('p', { class: 'field__hint', style: 'padding:6px 9px', text: '还没有分类，导入书签后自动生成。' }),
      );
    }
    g2.appendChild(tree);
    frag.appendChild(g2);

    /* ---- 标签 ---- */
    const tags = store.allTags();
    if (tags.size) {
      const g3 = el('div', { class: 'navgroup' });
      g3.appendChild(el('div', { class: 'navgroup__title' }, [el('span', { text: '标签' })]));
      let i = 0;
      for (const [tag, n] of tags) {
        if (i++ >= 30) break;
        g3.appendChild(this.navItem({ kind: 'tag', value: tag }, tag, 'tag', n, 0));
      }
      frag.appendChild(g3);
    }

    /* ---- 回收站 ---- */
    const g4 = el('div', { class: 'navgroup' });
    const trashBtn = el('button', { class: 'nav-item nav-item--trash', type: 'button', title: '回收站' });
    trashBtn.style.paddingLeft = '8px';
    trashBtn.appendChild(el('span', { class: 'nav-item__caret is-leaf', html: icon('chevronRight') }));
    trashBtn.appendChild(el('span', { class: 'nav-item__icon', html: icon('trash') }));
    trashBtn.appendChild(el('span', { class: 'nav-item__label', text: '回收站' }));
    trashBtn.appendChild(el('span', { class: 'nav-item__count', text: store.trash.length ? String(store.trash.length) : '' }));
    trashBtn.addEventListener('click', () => {
      openTrashDialog();
      if (window.matchMedia('(max-width: 860px)').matches) {
        document.querySelector('.app')?.classList.remove('is-drawer-open');
      }
    });
    g4.appendChild(trashBtn);
    frag.appendChild(g4);

    this.root.replaceChildren(frag);
    this.markActive();
  }

  private navItem(
    scope: Scope,
    label: string,
    iconName: IconName,
    count: number,
    depth: number,
    expandable = false,
    folder?: Folder,
  ): HTMLElement {
    const btn = el('button', {
      class: `nav-item${this.isActive(scope) ? ' is-active' : ''}`,
      type: 'button',
      'data-kind': scope.kind,
      'data-value': scope.value,
      title: label,
    });
    btn.style.paddingLeft = `${8 + depth * 13}px`;

    const caret = el('span', {
      class: `nav-item__caret${expandable ? '' : ' is-leaf'}${this.openIds.has(scope.value) ? ' is-open' : ''}`,
      html: icon('chevronRight'),
    });
    if (expandable) {
      caret.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = scope.value;
        const open = !this.openIds.has(id);
        if (open) this.openIds.add(id);
        else this.openIds.delete(id);
        this.persistOpen();
        // 就地切换展开态，触发 max-height 过渡；子分类结构不变时无需整树重建，动画更顺滑
        const box = btn.nextElementSibling;
        if (box?.classList.contains('nav-children')) {
          caret.classList.toggle('is-open', open);
          box.classList.toggle('is-collapsed', !open);
        } else {
          this.render();
        }
      });
    }
    btn.appendChild(caret);
    btn.appendChild(
      el('span', {
        class: 'nav-item__icon',
        html: folder?.emoji ? '' : icon(iconName),
        text: folder?.emoji ?? '',
      }),
    );
    btn.appendChild(el('span', { class: 'nav-item__label', text: label }));

    if (folder) {
      const more = el('span', { class: 'nav-item__more', html: icon('more'), role: 'button', title: '更多' });
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        this.folderMenu(folder, r.left, r.bottom + 4);
      });
      btn.appendChild(more);
    }
    btn.appendChild(el('span', { class: 'nav-item__count', text: count ? String(count) : '' }));

    btn.addEventListener('click', () => {
      store.setScope(scope);
      if (window.matchMedia('(max-width: 860px)').matches) {
        document.querySelector('.app')?.classList.remove('is-drawer-open');
      }
    });

    if (folder) {
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.folderMenu(folder, e.clientX, e.clientY);
      });
    }

    /* 拖拽落点：把书签拖到分类上即可归类 */
    if (scope.kind === 'folder' || (scope.kind === 'smart' && scope.value === 'unsorted')) {
      const targetId = scope.kind === 'folder' ? scope.value : null;
      btn.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types.includes('application/x-cozytag')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        btn.classList.add('is-drop');
      });
      btn.addEventListener('dragleave', () => btn.classList.remove('is-drop'));
      btn.addEventListener('drop', async (e) => {
        btn.classList.remove('is-drop');
        const raw = e.dataTransfer?.getData('application/x-cozytag');
        if (!raw) return;
        e.preventDefault();
        const ids = JSON.parse(raw) as string[];
        await store.moveBookmarks(ids, targetId);
        toast(`已移动 ${ids.length} 条到「${targetId ? store.folders.get(targetId)?.name : '未分类'}」`);
      });
    }
    return btn;
  }

  private folderMenu(folder: Folder, x: number, y: number): void {
    openMenu(x, y, [
      {
        label: '重命名',
        icon: 'pencil',
        onClick: async () => {
          const draft = await promptFolder('重命名分类', folder.name, folder.emoji ?? '');
          if (draft) await store.updateFolder(folder.id, { name: draft.name, emoji: draft.emoji || undefined });
        },
      },
      {
        label: '新建子分类',
        icon: 'folderPlus',
        onClick: async () => {
          const draft = await promptFolder('新建子分类');
          if (draft) {
            const f = await store.createFolder(draft.name, folder.id, draft.emoji || undefined);
            this.openIds.add(folder.id);
            this.persistOpen();
            store.setScope({ kind: 'folder', value: f.id });
          }
        },
      },
      {
        label: '移动到根目录',
        icon: 'move',
        disabled: folder.parentId === null,
        onClick: () => void store.updateFolder(folder.id, { parentId: null }),
      },
      'sep',
      {
        label: '导出此分类',
        icon: 'download',
        onClick: () => document.dispatchEvent(new CustomEvent('cozytag:export', { detail: folder.id })),
      },
      'sep',
      {
        label: '删除分类（保留书签）',
        icon: 'trash',
        onClick: async () => {
          const ok = await confirmDialog({
            title: `删除分类「${folder.name}」`,
            message: '分类内的书签会被移动到上一级，不会丢失。',
            confirmText: '删除分类',
          });
          if (ok) {
            await store.deleteFolder(folder.id, true);
            notice('分类已移入回收站，书签已保留', { kind: 'ok' });
            toast('分类已删除，书签已保留', { action: { label: '撤销', onClick: () => void store.undo() } });
          }
        },
      },
      {
        label: '删除分类及书签',
        icon: 'trash',
        danger: true,
        onClick: async () => {
          const n = store.folderCounts().get(folder.id)?.total ?? 0;
          const ok = await confirmDialog({
            title: `删除「${folder.name}」及其内容`,
            message: `将同时删除该分类下的 ${n} 条书签，可通过撤销恢复。`,
            confirmText: '一并删除',
            danger: true,
          });
          if (ok) {
            await store.deleteFolder(folder.id, false);
            notice('分类及书签已移入回收站', { kind: 'warn' });
            toast('已删除', { action: { label: '撤销', onClick: () => void store.undo() } });
          }
        },
      },
    ]);
  }
}
