/** 书签主视图：虚拟网格 + 选择 / 拖拽 / 右键菜单 / 键盘导航 */
import { store, on, tokenize } from '../state';
import type { Bookmark, ViewMode } from '../types';
import { dataUrlToObjectUrl, el, escapeHtml, hueOf, relativeDate } from '../util';
import { VirtualGrid, type VirtualMetrics } from '../virtual';
import { icon } from './icons';
import { openMenu } from './menu';
import { editBookmark, pickFolder } from './dialogs';
import { confirmDialog } from './modal';
import { toast, notice } from './toast';

const METRICS: Record<ViewMode, VirtualMetrics> = {
  grid: { minWidth: 248, height: 124, gapX: 12, gapY: 12 },
  list: { minWidth: 0, height: 52, gapX: 0, gapY: 6 },
  compact: { minWidth: 330, height: 34, gapX: 8, gapY: 4 },
};

function highlight(text: string, tokens: readonly string[]): string {
  if (!tokens.length) return escapeHtml(text);
  const lower = text.toLowerCase();
  const marks: Array<[number, number]> = [];
  for (const t of tokens) {
    let from = 0;
    for (;;) {
      const i = lower.indexOf(t, from);
      if (i === -1) break;
      marks.push([i, i + t.length]);
      from = i + t.length;
      if (marks.length > 40) break;
    }
  }
  if (!marks.length) return escapeHtml(text);
  marks.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const m of marks) {
    const last = merged[merged.length - 1];
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
    else merged.push([m[0], m[1]]);
  }
  let out = '';
  let cur = 0;
  for (const [s, e] of merged) {
    out += escapeHtml(text.slice(cur, s)) + '<mark>' + escapeHtml(text.slice(s, e)) + '</mark>';
    cur = e;
  }
  return out + escapeHtml(text.slice(cur));
}

export class ListView {
  private grid: VirtualGrid<Bookmark>;
  private scroller: HTMLElement;
  private canvas: HTMLElement;
  private emptyBox: HTMLElement;
  private tokens: string[] = [];
  private cursor = -1;
  private lastAnchor: string | null = null;
  /** 缓存上次视图模式与作用域，用于区分 view 切换与 scope/query 变化 */
  private lastView: ViewMode = store.settings.view;
  private lastScopeKey = `${store.scope.kind}:${store.scope.value}`;

  constructor(scroller: HTMLElement, canvas: HTMLElement, emptyBox: HTMLElement) {
    this.scroller = scroller;
    this.canvas = canvas;
    this.emptyBox = emptyBox;

    this.grid = new VirtualGrid<Bookmark>({
      scroller,
      canvas,
      metrics: () => METRICS[store.settings.view],
      keyOf: (b) => b.id,
      create: () => this.createNode(),
      update: (node, b) => this.updateNode(node, b),
      overscan: 4,
    });

    /* 视图模式变化：复用节点重新定位，保留滚动位置（settings 的 refreshMetrics 已处理布局） */
    on('view', () => {
      const view = store.settings.view;
      const scopeKey = `${store.scope.kind}:${store.scope.value}`;
      if (view !== this.lastView) {
        this.lastView = view;
        // 仅 view 模式变化，不重置滚动、不重建节点
        return;
      }
      if (scopeKey !== this.lastScopeKey) {
        // 切换分类/作用域：回到顶部
        this.lastScopeKey = scopeKey;
        this.sync(true);
      } else {
        // 搜索 / 排序变化：保留滚动位置
        this.sync(false);
      }
    });
    on('data', () => this.sync(false));
    on('selection', () => this.grid.patch());
    on('settings', () => {
      const viewChanged = this.lastView !== store.settings.view;
      this.lastView = store.settings.view;
      this.applyViewClass();
      this.grid.refreshMetrics();
      // 视图模式变化：标签/日期等节点内容随视图不同，强制刷新已挂载节点内容
      if (viewChanged) this.grid.patch();
    });
    document.addEventListener('cozytag:relayout', () => this.grid.patch());

    this.applyViewClass();
    this.sync(true);
  }

  /** 把 view-grid / view-list / view-compact 挂到 .content 上，供 CSS 切换布局 */
  private applyViewClass(): void {
    const host = this.scroller.parentElement;
    if (!host) return;
    host.classList.remove('view-grid', 'view-list', 'view-compact');
    host.classList.add(`view-${store.settings.view}`);
  }

  private get isTrash(): boolean {
    return store.scope.kind === 'trash';
  }

  private items(): Bookmark[] {
    const out: Bookmark[] = [];
    for (const id of store.visible) {
      const b = store.getBookmark(id);
      if (b) out.push(b);
    }
    return out;
  }

  sync(resetScroll: boolean): void {
    this.tokens = tokenize(store.query);
    const items = this.items();
    this.cursor = -1;
    this.grid.setItems(items, resetScroll);
    this.emptyBox.hidden = items.length > 0;
    if (!items.length) this.paintEmpty();
  }

  private paintEmpty(): void {
    if (this.isTrash) {
      const searching = store.query.trim().length > 0;
      this.emptyBox.replaceChildren(
        el('div', { class: 'empty__art', html: icon(searching ? 'search' : 'trash') }),
        el('div', { class: 'empty__title', text: searching ? '回收站里没有匹配项' : '回收站是空的' }),
        el('p', { class: 'empty__desc', text: searching ? '换个关键词试试。' : '删除的书签会先进入这里，可随时恢复或彻底清除。' }),
      );
      return;
    }
    const hasData = store.bookmarks.size > 0;
    const searching = store.query.trim().length > 0;
    const title = searching ? '没有匹配的书签' : hasData ? '这个分类还是空的' : '开始导入你的书签';
    const desc = searching
      ? '试试更短的关键词，或切换到「全部书签」再搜索。'
      : hasData
        ? '把书签卡片拖到左侧分类即可归类，或在此新增书签。'
        : '支持 Chrome / Edge / Firefox 导出的 HTML 书签文件，可整份导入，也可只勾选需要的分类。';
    this.emptyBox.replaceChildren(
      el('div', { class: 'empty__art', html: icon(searching ? 'search' : 'bookmark') }),
      el('div', { class: 'empty__title', text: title }),
      el('p', { class: 'empty__desc', text: desc }),
    );
    if (!hasData) {
      const btn = el('button', { class: 'btn btn--primary', type: 'button', html: icon('upload') });
      btn.appendChild(el('span', { text: '导入书签文件' }));
      btn.addEventListener('click', () => document.dispatchEvent(new CustomEvent('cozytag:import')));
      this.emptyBox.appendChild(btn);
    }
  }

  /* ------------------------- 节点 ------------------------- */

  private createNode(): HTMLElement {
    const node = el('article', { class: 'item', tabindex: '0', draggable: 'true' });
    node.innerHTML = `
      <label class="item__check check" title="选择">
        <input type="checkbox" tabindex="-1"><span class="check__box">${icon('check')}</span>
      </label>
      <div class="item__head">
        <span class="item__fav"></span>
        <div class="item__body">
          <div class="item__title"></div>
          <div class="item__sub"><span class="item__host"></span></div>
        </div>
      </div>
      <div class="item__foot">
        <span class="item__folder chip"></span>
        <div class="item__actions">
          <button class="item__act" data-act="star" type="button" tabindex="-1" title="星标">${icon('star')}</button>
          <button class="item__act" data-act="edit" type="button" tabindex="-1" title="编辑">${icon('pencil')}</button>
          <button class="item__act item__act--danger" data-act="del" type="button" tabindex="-1" title="删除">${icon('trash')}</button>
        </div>
      </div>`;
    this.bind(node);
    return node;
  }

  private updateNode(node: HTMLElement, b: Bookmark): void {
    node.dataset.id = b.id;
    node.classList.toggle('is-selected', store.selection.has(b.id));
    node.title = `${b.title}\n${b.url}`;

    const fav = node.querySelector<HTMLElement>('.item__fav')!;
    const showIcon = store.settings.showIcons && b.iconRef && store.iconData.has(b.iconRef);
    if (showIcon) {
      const src = dataUrlToObjectUrl(b.iconRef!, store.iconData.get(b.iconRef!)!);
      let img = fav.firstElementChild as HTMLImageElement | null;
      if (!img || img.tagName !== 'IMG') {
        img = document.createElement('img');
        img.decoding = 'async';
        img.alt = '';
        fav.replaceChildren(img);
      }
      if (img.src !== src) img.src = src;
      fav.style.removeProperty('background');
    } else {
      const letter = (b.title.trim()[0] ?? b.host[0] ?? '#').toUpperCase();
      const hue = hueOf(b.host || b.title);
      let span = fav.firstElementChild as HTMLElement | null;
      if (!span || span.tagName !== 'SPAN') {
        span = document.createElement('span');
        span.className = 'item__letter';
        fav.replaceChildren(span);
      }
      span.textContent = letter;
      span.style.background = `linear-gradient(140deg, hsl(${hue} 46% 52%), hsl(${(hue + 32) % 360} 46% 44%))`;
      fav.style.background = 'transparent';
    }

    const title = node.querySelector<HTMLElement>('.item__title')!;
    title.innerHTML = highlight(b.title, this.tokens);

    const host = node.querySelector<HTMLElement>('.item__host')!;
    host.innerHTML = highlight(b.host || b.url, this.tokens);

    const sub = node.querySelector<HTMLElement>('.item__sub')!;
    while (sub.childNodes.length > 1) sub.removeChild(sub.lastChild!);
    if (store.settings.view !== 'compact') {
      sub.appendChild(el('span', { class: 'item__dot' }));
      sub.appendChild(el('span', { class: 'item__date', text: relativeDate(b.addDate) }));
    }
    if (b.tags.length && store.settings.view === 'grid') {
      const tags = el('span', { class: 'item__tags' });
      for (const t of b.tags.slice(0, 2)) tags.appendChild(el('span', { class: 'chip chip--accent', text: t }));
      sub.appendChild(tags);
    }

    const folder = node.querySelector<HTMLElement>('.item__folder')!;
    const path = store.folderNameOf(b.folderId);
    folder.textContent = path ?? '未分类';
    folder.classList.toggle('chip--accent', !path);

    const actions = node.querySelector<HTMLElement>('.item__actions')!;
    const trash = this.isTrash;
    if (actions.dataset.mode !== (trash ? 'trash' : 'normal')) {
      actions.dataset.mode = trash ? 'trash' : 'normal';
      actions.innerHTML = trash
        ? `<button class="item__act" data-act="restore" type="button" tabindex="-1" title="恢复">${icon('undo')}</button>
           <button class="item__act item__act--danger" data-act="purge" type="button" tabindex="-1" title="彻底删除">${icon('trash')}</button>`
        : `<button class="item__act" data-act="star" type="button" tabindex="-1" title="星标">${icon('star')}</button>
           <button class="item__act" data-act="edit" type="button" tabindex="-1" title="编辑">${icon('pencil')}</button>
           <button class="item__act item__act--danger" data-act="del" type="button" tabindex="-1" title="删除">${icon('trash')}</button>`;
    }
    if (!trash) {
      const star = actions.querySelector<HTMLElement>('[data-act="star"]')!;
      star.classList.toggle('is-on', b.favorite);
      star.innerHTML = icon(b.favorite ? 'starOn' : 'star');
    }

    const cb = node.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    cb.checked = store.selection.has(b.id);
  }

  /* ------------------------- 交互 ------------------------- */

  private idOf(node: HTMLElement): string {
    return node.dataset.id ?? '';
  }

  private bind(node: HTMLElement): void {
    node.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const id = this.idOf(node);
      if (target.closest('.item__check')) return;
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act) {
        e.preventDefault();
        e.stopPropagation();
        void this.runAction(act, id);
        return;
      }
      if (e.shiftKey && this.lastAnchor) {
        e.preventDefault();
        store.selectRange(this.lastAnchor, id);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        store.toggleSelect(id);
        this.lastAnchor = id;
        return;
      }
      // 编辑模式下点击卡片本体：选中而非跳转，避免误触打开链接
      if (store.settings.editMode) {
        store.toggleSelect(id);
        this.lastAnchor = id;
        return;
      }
      this.open(id);
    });

    node.querySelector('input[type=checkbox]')!.addEventListener('change', (e) => {
      const id = this.idOf(node);
      store.toggleSelect(id, (e.target as HTMLInputElement).checked);
      this.lastAnchor = id;
    });

    node.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const id = this.idOf(node);
      if (!store.selection.has(id)) store.clearSelection();
      this.itemMenu(id, e.clientX, e.clientY);
    });

    node.addEventListener('dragstart', (e) => {
      // 回收站里的书签不参与归类拖拽
      if (this.isTrash) {
        e.preventDefault();
        return;
      }
      const id = this.idOf(node);
      const ids = store.selection.has(id) ? [...store.selection] : [id];
      e.dataTransfer?.setData('application/x-cozytag', JSON.stringify(ids));
      const b = store.bookmarks.get(id);
      if (b) e.dataTransfer?.setData('text/uri-list', b.url);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      node.classList.add('is-dragging');
    });
    node.addEventListener('dragend', () => node.classList.remove('is-dragging'));

    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.open(this.idOf(node));
      } else if (e.key === ' ') {
        e.preventDefault();
        store.toggleSelect(this.idOf(node));
      }
    });
  }

  private open(id: string): void {
    const b = store.getBookmark(id);
    if (!b) return;
    if (store.settings.openInNewTab) window.open(b.url, '_blank', 'noopener,noreferrer');
    else location.href = b.url;
  }

  private async runAction(act: string, id: string): Promise<void> {
    const b = store.getBookmark(id);
    if (!b) return;
    switch (act) {
      case 'star':
        await store.toggleFavorite([id]);
        break;
      case 'edit':
        editBookmark(b);
        break;
      case 'del':
        await store.deleteBookmarks([id]);
        notice('已移入回收站', { kind: 'ok' });
        toast('已删除 1 条书签', { action: { label: '撤销', onClick: () => void store.undo() } });
        break;
      case 'restore':
        await store.restoreBookmarks([id]);
        notice('已恢复', { kind: 'ok' });
        toast('已恢复 1 条书签');
        break;
      case 'purge': {
        const ok = await confirmDialog({
          title: '彻底删除',
          message: '该书签将被永久删除，无法恢复。',
          confirmText: '彻底删除',
          danger: true,
        });
        if (ok) {
          await store.purgeBookmarks([id]);
          notice('已彻底删除', { kind: 'warn' });
        }
        break;
      }
    }
  }

  private itemMenu(id: string, x: number, y: number): void {
    const b = store.getBookmark(id);
    if (!b) return;
    const ids = store.selection.size && store.selection.has(id) ? [...store.selection] : [id];
    const many = ids.length > 1;
    if (this.isTrash) {
      openMenu(x, y, [
        { label: many ? `打开 ${ids.length} 个标签页` : '打开', icon: 'external', onClick: () => ids.slice(0, 20).forEach((i) => this.open(i)) },
        { label: '复制链接', icon: 'copy', onClick: () => void navigator.clipboard.writeText(ids.map((i) => store.getBookmark(i)?.url ?? '').join('\n')).then(() => toast('链接已复制')) },
        'sep',
        {
          label: many ? `恢复 ${ids.length} 条` : '恢复',
          icon: 'undo',
          onClick: async () => {
            const n = await store.restoreBookmarks(ids);
            notice(`已恢复 ${n} 条书签`, { kind: 'ok' });
            toast(`已恢复 ${n} 条书签`);
          },
        },
        {
          label: many ? `彻底删除 ${ids.length} 条` : '彻底删除',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            const ok = await confirmDialog({
              title: many ? `彻底删除 ${ids.length} 条书签` : '彻底删除',
              message: '选中的书签将被永久删除，无法恢复。',
              confirmText: '彻底删除',
              danger: true,
            });
            if (ok) {
              const n = await store.purgeBookmarks(ids);
              notice(`已彻底删除 ${n} 条书签`, { kind: 'warn' });
            }
          },
        },
      ]);
      return;
    }
    openMenu(x, y, [
      { label: many ? `打开 ${ids.length} 个标签页` : '打开', icon: 'external', onClick: () => ids.slice(0, 20).forEach((i) => this.open(i)) },
      { label: '复制链接', icon: 'copy', onClick: () => void navigator.clipboard.writeText(ids.map((i) => store.bookmarks.get(i)?.url ?? '').join('\n')).then(() => toast('链接已复制')) },
      'sep',
      {
        label: '移动到…',
        icon: 'move',
        onClick: async () => {
          const r = await pickFolder(`移动 ${ids.length} 条书签`);
          if (r) {
            await store.moveBookmarks(ids, r.folderId);
            toast(`已移动 ${ids.length} 条`);
          }
        },
      },
      { label: b.favorite && !many ? '取消星标' : '加星标', icon: 'star', onClick: () => void store.toggleFavorite(ids, many ? true : !b.favorite) },
      { label: '编辑…', icon: 'pencil', disabled: many, onClick: () => editBookmark(b) },
      'sep',
      {
        label: many ? `删除 ${ids.length} 条` : '删除',
        icon: 'trash',
        danger: true,
        onClick: async () => {
          await store.deleteBookmarks(ids);
          notice(`已将 ${ids.length} 条书签移入回收站`, { kind: 'ok' });
          toast(`已删除 ${ids.length} 条书签`, { action: { label: '撤销', onClick: () => void store.undo() } });
        },
      },
    ]);
  }

  /* 方向键导航 */
  moveCursor(delta: number, byRow: boolean): void {
    const total = store.visible.length;
    if (!total) return;
    const cols = byRow ? this.columns() : 1;
    const next = Math.max(0, Math.min(total - 1, (this.cursor < 0 ? 0 : this.cursor) + delta * cols));
    this.cursor = next;
    this.grid.scrollToIndex(next);
    requestAnimationFrame(() => {
      const id = store.visible[next];
      this.canvas.querySelector<HTMLElement>(`.item[data-id="${id}"]`)?.focus({ preventScroll: true });
    });
  }

  private columns(): number {
    const m = METRICS[store.settings.view];
    if (m.minWidth <= 0) return 1;
    return Math.max(1, Math.floor((this.canvas.clientWidth + m.gapX) / (m.minWidth + m.gapX)));
  }
}
