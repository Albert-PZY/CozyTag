/** 面包屑：显示当前作用域路径与结果数量 */
import { on, store } from '../state';
import { el } from '../util';

const SMART_LABEL: Record<string, string> = {
  all: '全部书签',
  recent: '最近添加',
  favorite: '星标',
  unsorted: '未分类',
  duplicates: '重复项',
};

export class Crumbs {
  constructor(private readonly root: HTMLElement) {
    on('view', () => this.render());
    on('data', () => this.render());
    this.render();
  }

  private render(): void {
    const { scope } = store;
    const frag = document.createDocumentFragment();

    if (scope.kind === 'folder') {
      const path = store.folderPath(scope.value);
      for (let i = 0; i < path.length - 1; i++) {
        const f = path[i];
        const link = el('button', { class: 'crumbs__parent', type: 'button', text: f.name });
        link.addEventListener('click', () => store.setScope({ kind: 'folder', value: f.id }));
        frag.append(link, el('span', { class: 'crumbs__sep', text: '/' }));
      }
      const last = path[path.length - 1];
      frag.appendChild(el('h1', { class: 'crumbs__title', text: last ? last.name : '分类' }));
    } else if (scope.kind === 'tag') {
      frag.appendChild(el('h1', { class: 'crumbs__title', text: `# ${scope.value}` }));
    } else if (scope.kind === 'trash') {
      frag.appendChild(el('h1', { class: 'crumbs__title', text: '回收站' }));
    } else {
      frag.appendChild(el('h1', { class: 'crumbs__title', text: SMART_LABEL[scope.value] ?? '全部书签' }));
    }

    const n = store.visible.length;
    const total = scope.kind === 'trash' ? store.trashView.size : store.bookmarks.size;
    const text = store.query.trim() ? `${n} / ${total}` : String(n);
    frag.appendChild(el('span', { class: 'crumbs__count', text }));

    this.root.replaceChildren(frag);
  }
}
