/** 可勾选的虚拟树：导入预览与导出选择共用，支撑数千节点不掉帧 */
import { el } from '../util';
import { VirtualGrid } from '../virtual';
import { icon } from './icons';

export interface TreeNode {
  id: string;
  label: string;
  kind: 'folder' | 'link';
  children?: TreeNode[];
  meta?: string;
  iconUrl?: string;
}

interface Row {
  node: TreeNode;
  depth: number;
  expandable: boolean;
}

export interface CheckTreeOptions {
  defaultExpandDepth?: number;
  onChange?: () => void;
}

export class CheckTree {
  readonly checked = new Set<string>();
  private roots: TreeNode[] = [];
  private expanded = new Set<string>();
  private rows: Row[] = [];
  private grid: VirtualGrid<Row>;
  private canvas: HTMLElement;
  /** id → 该子树内的链接总数 / 已勾选数 */
  private agg = new Map<string, [number, number]>();
  private opts: CheckTreeOptions;

  constructor(scroller: HTMLElement, opts: CheckTreeOptions = {}) {
    this.opts = opts;
    this.canvas = el('div', { class: 'tree__canvas' });
    scroller.replaceChildren(this.canvas);
    this.grid = new VirtualGrid<Row>({
      scroller,
      canvas: this.canvas,
      metrics: () => ({ minWidth: 0, height: 28, gapX: 0, gapY: 0 }),
      keyOf: (r) => r.node.id,
      create: () => this.createRow(),
      update: (n, r) => this.updateRow(n, r),
      overscan: 6,
    });
  }

  destroy(): void {
    this.grid.destroy();
  }

  setData(roots: TreeNode[], checkAll = true): void {
    this.roots = roots;
    this.checked.clear();
    this.expanded.clear();
    const depthLimit = this.opts.defaultExpandDepth ?? 1;
    const walk = (nodes: readonly TreeNode[], depth: number) => {
      for (const n of nodes) {
        if (checkAll) this.checked.add(n.id);
        if (n.children?.length) {
          if (depth < depthLimit) this.expanded.add(n.id);
          walk(n.children, depth + 1);
        }
      }
    };
    walk(roots, 0);
    this.refresh();
  }

  setAll(value: boolean): void {
    this.checked.clear();
    if (value) {
      const walk = (nodes: readonly TreeNode[]) => {
        for (const n of nodes) {
          this.checked.add(n.id);
          if (n.children) walk(n.children);
        }
      };
      walk(this.roots);
    }
    this.refresh();
  }

  expandAll(value: boolean): void {
    this.expanded.clear();
    if (value) {
      const walk = (nodes: readonly TreeNode[]) => {
        for (const n of nodes) {
          if (n.children?.length) {
            this.expanded.add(n.id);
            walk(n.children);
          }
        }
      };
      walk(this.roots);
    }
    this.refresh();
  }

  /** 统计：勾选的分类数与链接数 */
  stats(): { folders: number; links: number } {
    let folders = 0;
    let links = 0;
    const walk = (nodes: readonly TreeNode[]) => {
      for (const n of nodes) {
        const on = this.checked.has(n.id);
        if (n.kind === 'folder') {
          if (on) folders++;
          walk(n.children ?? []);
        } else if (on) links++;
      }
    };
    walk(this.roots);
    return { folders, links };
  }

  private computeAgg(): void {
    this.agg.clear();
    const visit = (n: TreeNode): [number, number] => {
      if (n.kind === 'link') {
        const v: [number, number] = [1, this.checked.has(n.id) ? 1 : 0];
        this.agg.set(n.id, v);
        return v;
      }
      let total = 0;
      let on = 0;
      for (const c of n.children ?? []) {
        const [t, o] = visit(c);
        total += t;
        on += o;
      }
      // 空分类自身也算一个可勾选单元，避免三态失真
      if (!total) {
        total = 1;
        on = this.checked.has(n.id) ? 1 : 0;
      }
      const v: [number, number] = [total, on];
      this.agg.set(n.id, v);
      return v;
    };
    for (const r of this.roots) visit(r);
  }

  private flatten(): void {
    const rows: Row[] = [];
    const walk = (nodes: readonly TreeNode[], depth: number) => {
      for (const n of nodes) {
        const expandable = !!n.children?.length;
        rows.push({ node: n, depth, expandable });
        if (expandable && this.expanded.has(n.id)) walk(n.children!, depth + 1);
      }
    };
    walk(this.roots, 0);
    this.rows = rows;
  }

  refresh(): void {
    this.computeAgg();
    this.flatten();
    this.grid.setItems(this.rows);
    this.opts.onChange?.();
  }

  /** 只刷新已挂载的行，勾选时避免整树重排 */
  private repaint(): void {
    this.computeAgg();
    this.grid.patch();
    this.opts.onChange?.();
  }

  private setDeep(node: TreeNode, value: boolean): void {
    if (value) this.checked.add(node.id);
    else this.checked.delete(node.id);
    for (const c of node.children ?? []) this.setDeep(c, value);
  }

  private createRow(): HTMLElement {
    const row = el('div', { class: 'tree__row' });
    row.innerHTML = `
      <span class="tree__caret" role="button"></span>
      <label class="check"><input type="checkbox" tabindex="-1"><span class="check__box">${icon('check')}</span></label>
      <span class="tree__icon"></span>
      <span class="tree__label"></span>
      <span class="tree__meta"></span>`;

    const caret = row.querySelector<HTMLElement>('.tree__caret')!;
    caret.innerHTML = icon('chevronRight');
    caret.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = row.dataset.id!;
      if (this.expanded.has(id)) this.expanded.delete(id);
      else this.expanded.add(id);
      this.flatten();
      this.grid.setItems(this.rows);
    });

    const input = row.querySelector<HTMLInputElement>('input')!;
    input.addEventListener('change', () => {
      const id = row.dataset.id!;
      const node = this.find(id);
      if (!node) return;
      this.setDeep(node, input.checked);
      this.repaint();
    });
    return row;
  }

  private nodeIndex = new Map<string, TreeNode>();

  private find(id: string): TreeNode | undefined {
    if (!this.nodeIndex.size || !this.nodeIndex.has(id)) {
      this.nodeIndex.clear();
      const walk = (nodes: readonly TreeNode[]) => {
        for (const n of nodes) {
          this.nodeIndex.set(n.id, n);
          if (n.children) walk(n.children);
        }
      };
      walk(this.roots);
    }
    return this.nodeIndex.get(id);
  }

  private updateRow(row: HTMLElement, r: Row): void {
    const { node, depth, expandable } = r;
    row.dataset.id = node.id;
    row.style.paddingLeft = `${6 + depth * 15}px`;

    const caret = row.querySelector<HTMLElement>('.tree__caret')!;
    caret.classList.toggle('is-leaf', !expandable);
    caret.classList.toggle('is-open', this.expanded.has(node.id));

    const input = row.querySelector<HTMLInputElement>('input')!;
    const [total, on] = this.agg.get(node.id) ?? [1, this.checked.has(node.id) ? 1 : 0];
    input.checked = on > 0 && on === total;
    input.indeterminate = on > 0 && on < total;

    const iconBox = row.querySelector<HTMLElement>('.tree__icon')!;
    if (node.kind === 'folder') {
      if (iconBox.dataset.k !== 'f') {
        iconBox.innerHTML = icon('folder');
        iconBox.dataset.k = 'f';
      }
    } else if (node.iconUrl) {
      let img = iconBox.firstElementChild as HTMLImageElement | null;
      if (!img || img.tagName !== 'IMG') {
        img = document.createElement('img');
        img.decoding = 'async';
        img.alt = '';
        iconBox.replaceChildren(img);
      }
      if (img.src !== node.iconUrl) img.src = node.iconUrl;
      iconBox.dataset.k = 'i';
    } else {
      if (iconBox.dataset.k !== 'l') {
        iconBox.innerHTML = icon('globe');
        iconBox.dataset.k = 'l';
      }
    }

    const label = row.querySelector<HTMLElement>('.tree__label')!;
    label.textContent = node.label;
    label.title = node.label;

    const meta = row.querySelector<HTMLElement>('.tree__meta')!;
    meta.textContent = node.kind === 'folder' ? (node.meta ?? `${total}`) : (node.meta ?? '');
  }
}
