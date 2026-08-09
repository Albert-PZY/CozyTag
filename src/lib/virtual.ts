/**
 * 虚拟网格：绝对定位 + DOM 节点复用池。
 * 1700 条书签只保留视窗内 ≈ 40 个节点，滚动时零布局抖动。
 *
 * 性能要点：
 * 1. 节点定位用 inline transform（GPU 合成层），不触发 layout；
 * 2. render 时若某节点 index 未变，跳过 update 与 transform 重设，减少 DOM 读写；
 * 3. refreshMetrics 不清空已挂载节点，视图切换时节点复用、只重新定位，避免全量重建卡顿。
 */

export interface VirtualMetrics {
  /** 单列最小宽度；<=0 表示强制单列 */
  minWidth: number;
  height: number;
  gapX: number;
  gapY: number;
}

export interface VirtualOptions<T> {
  scroller: HTMLElement;
  canvas: HTMLElement;
  metrics: () => VirtualMetrics;
  create: () => HTMLElement;
  update: (node: HTMLElement, item: T, index: number) => void;
  keyOf: (item: T) => string;
  overscan?: number;
}

export class VirtualGrid<T> {
  private items: readonly T[] = [];
  private mounted = new Map<string, HTMLElement>();
  private pool: HTMLElement[] = [];
  private cols = 1;
  private colWidth = 0;
  private m: VirtualMetrics;
  private raf = 0;
  private ro: ResizeObserver;
  private lastRange: [number, number] = [-1, -1];
  /** 布局脏标记：列数/列宽/行高变化时置真，强制所有可见节点重新定位。
   *  仅在 measure 里置位，render 末尾清零；滚动路径不触碰它，故滚动仍享 sameIndex 复用优化。 */
  private posDirty = true;
  /** 滚动状态：用于临时降低视觉效果提升滚动帧率 */
  private scrolling = false;
  private scrollTimer = 0;

  constructor(private o: VirtualOptions<T>) {
    this.m = o.metrics();
    this.onScroll = this.onScroll.bind(this);
    o.scroller.addEventListener('scroll', this.onScroll, { passive: true });
    this.ro = new ResizeObserver(() => this.measure(true));
    this.ro.observe(o.canvas);
  }

  destroy(): void {
    this.o.scroller.removeEventListener('scroll', this.onScroll);
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.scrollTimer);
  }

  setItems(items: readonly T[], resetScroll = false): void {
    this.items = items;
    if (resetScroll) this.o.scroller.scrollTop = 0;
    this.lastRange = [-1, -1];
    this.measure(true);
  }

  /** 视图切换：重算 metrics 后复用已挂载节点重新定位，不清空、不重置滚动 */
  refreshMetrics(): void {
    this.m = this.o.metrics();
    this.lastRange = [-1, -1];
    this.measure(true);
  }

  /** 让某个索引滚动到可视区 */
  scrollToIndex(index: number): void {
    const row = Math.floor(index / this.cols);
    const y = row * (this.m.height + this.m.gapY);
    const { scroller } = this.o;
    const top = scroller.scrollTop;
    const bottom = top + scroller.clientHeight;
    if (y < top) scroller.scrollTo({ top: y - 8, behavior: 'smooth' });
    else if (y + this.m.height > bottom) scroller.scrollTo({ top: y + this.m.height - scroller.clientHeight + 12, behavior: 'smooth' });
  }

  private measure(force = false): void {
    const width = this.o.canvas.clientWidth;
    if (!width) {
      this.schedule();
      return;
    }
    this.m = this.o.metrics();
    const { minWidth, gapX, height, gapY } = this.m;
    const cols = minWidth <= 0 ? 1 : Math.max(1, Math.floor((width + gapX) / (minWidth + gapX)));
    const colWidth = (width - gapX * (cols - 1)) / cols;
    if (force || cols !== this.cols || Math.abs(colWidth - this.colWidth) > 0.5) {
      this.cols = cols;
      this.colWidth = colWidth;
      this.lastRange = [-1, -1];
      // 布局变化（视图切换 / 窗口缩放 / 侧栏动画）：所有已挂载节点需重新定位
      this.posDirty = true;
    }
    const rows = Math.ceil(this.items.length / cols);
    this.o.canvas.style.height = `${Math.max(0, rows * (height + gapY) - gapY)}px`;
    this.render();
  }

  private onScroll(): void {
    this.schedule();
    // 滚动中标记 .is-scrolling，CSS 临时降低 backdrop-filter 与阴影开销
    if (!this.scrolling) {
      this.scrolling = true;
      document.querySelector('.app')?.classList.add('is-scrolling');
    }
    clearTimeout(this.scrollTimer);
    this.scrollTimer = window.setTimeout(() => {
      this.scrolling = false;
      document.querySelector('.app')?.classList.remove('is-scrolling');
    }, 180);
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private render(): void {
    const { scroller, canvas, keyOf, create, update } = this.o;
    const { height, gapX, gapY } = this.m;
    const rowH = height + gapY;
    const overscan = this.o.overscan ?? 3;

    const canvasTop = canvas.offsetTop;
    const viewTop = scroller.scrollTop - canvasTop;
    const viewH = scroller.clientHeight;

    const firstRow = Math.max(0, Math.floor(viewTop / rowH) - overscan);
    const lastRow = Math.max(0, Math.ceil((viewTop + viewH) / rowH) + overscan);
    const start = firstRow * this.cols;
    const end = Math.min(this.items.length, (lastRow + 1) * this.cols);

    if (!this.posDirty && this.lastRange[0] === start && this.lastRange[1] === end) return;
    this.lastRange = [start, end];

    const needed = new Set<string>();
    for (let i = start; i < end; i++) needed.add(keyOf(this.items[i]));

    // 回收不再可见的节点到复用池
    for (const [key, node] of this.mounted) {
      if (!needed.has(key)) {
        this.mounted.delete(key);
        node.style.transform = 'translate3d(-9999px,0,0)';
        delete node.dataset.idx;
        this.pool.push(node);
      }
    }

    const frag = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const item = this.items[i];
      const key = keyOf(item);
      let node = this.mounted.get(key);
      const fresh = !node;
      if (!node) {
        node = this.pool.pop() ?? create();
        this.mounted.set(key, node);
      }
      // sameIndex：节点仍绑定同一 index（滚动复用）。内容仅在 index 变化时刷新；
      // 位置则在 posDirty（布局变化）或 index 变化时重设，避免视图切换/缩放后节点停在旧坐标。
      const sameIndex = !fresh && node.dataset.idx === String(i);
      if (!sameIndex) {
        update(node, item, i);
        node.dataset.idx = String(i);
      }
      if (this.posDirty || !sameIndex) {
        const col = i % this.cols;
        const row = Math.floor(i / this.cols);
        // 坐标取整到整数像素：合成层在小数像素位置会被位图重采样，导致卡片内文字发虚
        const x = Math.round(col * (this.colWidth + gapX));
        const y = Math.round(row * rowH);
        node.style.width = `${Math.round(this.colWidth)}px`;
        node.style.height = `${height}px`;
        node.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
      if (fresh && !node.isConnected) frag.appendChild(node);
    }
    this.posDirty = false;
    if (frag.childNodes.length) canvas.appendChild(frag);
  }

  /** 局部刷新已挂载节点（例如收藏状态变化），无需整表重绘 */
  patch(predicate?: (key: string) => boolean): void {
    const { keyOf, update } = this.o;
    const index = new Map<string, [T, number]>();
    for (let i = 0; i < this.items.length; i++) index.set(keyOf(this.items[i]), [this.items[i], i]);
    for (const [key, node] of this.mounted) {
      if (predicate && !predicate(key)) continue;
      const hit = index.get(key);
      if (hit) update(node, hit[0], hit[1]);
    }
  }
}
