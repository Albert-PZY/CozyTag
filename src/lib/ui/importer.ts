/** 导入向导：解析 → 勾选预览 → 去重合并 → 批量入库 */
import { flattenSelection, parseNetscape } from '../netscape';
import { normalizeUrl, store } from '../state';
import type { Bookmark, Folder, ParsedNode, ParseResult } from '../types';
import { el, formatBytes } from '../util';
import { pickFolder } from './dialogs';
import { icon } from './icons';
import { openModal, type ModalHandle } from './modal';
import { toast } from './toast';
import { CheckTree, type TreeNode } from './treeview';

interface ImportOptions {
  unwrapToolbar: boolean;
  skipExisting: boolean;
  mergeSameName: boolean;
  keepIcons: boolean;
  targetId: string | null;
}

const defaults: ImportOptions = {
  unwrapToolbar: true,
  skipExisting: true,
  mergeSameName: true,
  keepIcons: true,
  targetId: null,
};

export function openImportDialog(initialFile?: File): void {
  const opts: ImportOptions = { ...defaults };
  const m = openModal({ title: '导入书签', subtitle: 'Chrome / Edge / Firefox 导出的 HTML', width: 660 });

  const stage = el('div', { class: 'field' });
  m.body.appendChild(stage);

  const cancel = el('button', { class: 'btn', type: 'button', text: '取消' });
  cancel.addEventListener('click', () => m.close());
  const note = el('span', { class: 'modal__note', text: '数据仅写入本机浏览器数据库' });
  m.foot.append(note, el('div', { class: 'spacer' }), cancel);

  showPicker();

  /* ---------------- 阶段一：选择文件 ---------------- */
  function showPicker(): void {
    const input = el('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true });
    const zone = el('div', { class: 'dropzone', tabindex: '0', role: 'button' });
    zone.innerHTML = `${icon('upload')}
      <div class="dropzone__title">拖入书签文件，或点击选择</div>
      <div class="dropzone__desc">浏览器导出的 .html 书签文件</div>`;
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') input.click();
    });
    for (const ev of ['dragenter', 'dragover'] as const) {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.add('is-over');
      });
    }
    for (const ev of ['dragleave', 'drop'] as const) {
      zone.addEventListener(ev, () => zone.classList.remove('is-over'));
    }
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f) void read(f);
    });
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (f) void read(f);
    });
    stage.replaceChildren(zone, input);
    if (initialFile) void read(initialFile);
  }

  async function read(file: File): Promise<void> {
    stage.replaceChildren(
      el('div', { class: 'dropzone' }, [
        el('div', { class: 'spinner' }),
        el('div', { class: 'dropzone__title', text: `正在解析 ${file.name}` }),
        el('div', { class: 'dropzone__desc', text: formatBytes(file.size) }),
      ]),
    );
    await new Promise((r) => setTimeout(r, 16));
    try {
      const text = await file.text();
      if (!/NETSCAPE-Bookmark|<DT>|<DL>/i.test(text)) throw new Error('文件内容不是书签格式');
      const t0 = performance.now();
      const parsed = parseNetscape(text);
      const cost = Math.round(performance.now() - t0);
      if (!parsed.linkCount && !parsed.folderCount) throw new Error('没有解析到任何书签');
      showPreview(file, parsed, cost);
    } catch (err) {
      console.error('[cozytag] 导入失败', err);
      toast(err instanceof Error ? err.message : '解析失败', { kind: 'error' });
      showPicker();
    }
  }

  /* ---------------- 阶段二：勾选与选项 ---------------- */
  function showPreview(file: File, parsed: ParseResult, cost: number): void {
    m.setTitle('导入书签', `${file.name} · ${parsed.linkCount} 条 · 解析耗时 ${cost}ms`);

    const treeHost = el('div', { class: 'tree scroll' });
    const summary = el('p', { class: 'field__hint' });
    const optionBox = el('div');

    // 注意：CheckTree 的 onChange 会回调 paintSummary，而后者依赖下方的 importBtn / importLabel，
    // 因此 setData 必须推迟到那些常量声明之后再调用，否则会触发 TDZ。
    const tree = new CheckTree(treeHost, { defaultExpandDepth: 2, onChange: () => paintSummary() });

    /* 选项行 */
    const optRow = (label: string, desc: string, key: keyof ImportOptions) => {
      const value = opts[key] as boolean;
      const sw = el('div', { class: `switch${value ? ' is-on' : ''}`, role: 'switch', tabindex: '0' });
      const row = el('div', { class: 'rowline' }, [
        el('div', { class: 'rowline__main' }, [
          el('div', { class: 'rowline__title', text: label }),
          el('div', { class: 'rowline__desc', text: desc }),
        ]),
        sw,
      ]);
      const flip = () => {
        (opts[key] as boolean) = !(opts[key] as boolean);
        sw.classList.toggle('is-on', opts[key] as boolean);
        paintSummary();
      };
      sw.addEventListener('click', flip);
      sw.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          flip();
        }
      });
      return row;
    };

    const targetLabel = el('div', { class: 'rowline__desc', text: '根目录' });
    const targetBtn = el('button', { class: 'btn btn--sm btn--outline', type: 'button', text: '更改' });
    targetBtn.addEventListener('click', async () => {
      const r = await pickFolder('导入到哪个分类');
      if (r) {
        opts.targetId = r.folderId;
        targetLabel.textContent = r.folderId
          ? store.folderPath(r.folderId).map((f) => f.name).join(' / ')
          : '根目录';
      }
    });

    optionBox.append(
      optRow('展开顶层容器', '书签栏 / 其他书签内的分类升为一级', 'unwrapToolbar'),
      optRow('跳过重复网址', '与已有书签去重', 'skipExisting'),
      optRow('合并同名分类', '同层同名并入，不新建', 'mergeSameName'),
      optRow('保留站点图标', '写入 favicon，占用更多存储', 'keepIcons'),
      el('div', { class: 'rowline' }, [
        el('div', { class: 'rowline__main' }, [el('div', { class: 'rowline__title', text: '导入到' }), targetLabel]),
        targetBtn,
      ]),
    );

    const toolbar = el('div');
    toolbar.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
    const mk = (text: string, fn: () => void) => {
      const b = el('button', { class: 'btn btn--sm', type: 'button', text });
      b.addEventListener('click', fn);
      return b;
    };
    toolbar.append(
      mk('全选', () => tree.setAll(true)),
      mk('全不选', () => tree.setAll(false)),
      el('span', { class: 'divider' }),
      mk('展开全部', () => tree.expandAll(true)),
      mk('折叠全部', () => tree.expandAll(false)),
    );

    stage.replaceChildren();
    m.body.replaceChildren(toolbar, treeHost, summary, optionBox);

    const importBtn = el('button', { class: 'btn btn--primary', type: 'button', 'data-autofocus': 'true' });
    importBtn.innerHTML = icon('upload');
    const importLabel = el('span', { text: '导入' });
    importBtn.appendChild(importLabel);
    m.foot.replaceChildren(note, el('div', { class: 'spacer' }), cancel, importBtn);

    function paintSummary(): void {
      const s = tree.stats();
      summary.textContent = `已选 ${s.links} 条书签 · ${s.folders} 个分类`;
      importLabel.textContent = s.links || s.folders ? `导入 ${s.links} 条` : '导入';
      importBtn.disabled = !s.links && !s.folders;
    }

    // 常量已全部就位，此时填充数据（内部会回调 paintSummary）
    tree.setData(toTreeNodes(parsed.roots), true);

    importBtn.addEventListener('click', async () => {
      importBtn.disabled = true;
      importLabel.textContent = '导入中…';
      try {
        await runImport(parsed.roots, tree.checked, opts, m);
      } catch (err) {
        toast(err instanceof Error ? err.message : '导入失败', { kind: 'error' });
        importBtn.disabled = false;
        importLabel.textContent = '导入';
      }
    });
  }
}

/* ------------------------------------------------------------------ */

function toTreeNodes(nodes: readonly ParsedNode[]): TreeNode[] {
  return nodes.map((n) => ({
    id: n.id,
    label: n.title,
    kind: n.type === 'folder' ? 'folder' : 'link',
    children: n.children ? toTreeNodes(n.children) : undefined,
    meta: n.type === 'link' ? hostLabel(n.url ?? '') : undefined,
  }));
}

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** 把勾选态回写到解析树 */
function applyChecked(nodes: readonly ParsedNode[], checked: ReadonlySet<string>): void {
  for (const n of nodes) {
    n.checked = checked.has(n.id);
    if (n.children) applyChecked(n.children, checked);
  }
}

async function runImport(
  roots: readonly ParsedNode[],
  checked: ReadonlySet<string>,
  opts: ImportOptions,
  m: ModalHandle,
): Promise<void> {
  applyChecked(roots, checked);
  const raw = flattenSelection(roots, {
    unwrapToolbar: opts.unwrapToolbar,
    parentId: opts.targetId,
    orderBase: store.bookmarks.size,
  });

  /* 1. 合并同名分类 */
  const idMap = new Map<string, string>();
  const keptFolders: Folder[] = [];
  const lookup = new Map<string, string>();
  if (opts.mergeSameName) {
    for (const f of store.folders.values()) lookup.set(`${f.parentId ?? ''}\u0000${f.name}`, f.id);
  }
  for (const f of raw.folders) {
    const parent = f.parentId ? (idMap.get(f.parentId) ?? f.parentId) : opts.targetId;
    const key = `${parent ?? ''}\u0000${f.name}`;
    const hit = opts.mergeSameName ? lookup.get(key) : undefined;
    if (hit) {
      idMap.set(f.id, hit);
    } else {
      idMap.set(f.id, f.id);
      keptFolders.push({ ...f, parentId: parent });
      lookup.set(key, f.id);
    }
  }

  /* 2. 去重 */
  const existing = new Set<string>();
  if (opts.skipExisting) for (const b of store.bookmarks.values()) existing.add(normalizeUrl(b.url));

  const bookmarks: Bookmark[] = [];
  const originalPerFolder = new Map<string, number>();
  let skipped = 0;
  for (const b of raw.bookmarks) {
    const folderId = b.folderId ? (idMap.get(b.folderId) ?? null) : opts.targetId;
    if (folderId) originalPerFolder.set(folderId, (originalPerFolder.get(folderId) ?? 0) + 1);
    if (opts.skipExisting) {
      const key = normalizeUrl(b.url);
      if (existing.has(key)) {
        skipped++;
        continue;
      }
      existing.add(key);
    }
    bookmarks.push({ ...b, folderId, iconRef: opts.keepIcons ? b.iconRef : null });
  }

  /* 3. 清理因去重而变空的新建分类 */
  const liveCount = new Map<string, number>();
  for (const b of bookmarks) if (b.folderId) liveCount.set(b.folderId, (liveCount.get(b.folderId) ?? 0) + 1);
  const keepSet = new Set<string>();
  const childrenOf = new Map<string | null, Folder[]>();
  for (const f of keptFolders) {
    const list = childrenOf.get(f.parentId);
    if (list) list.push(f);
    else childrenOf.set(f.parentId, [f]);
  }
  const subtreeAlive = (f: Folder): boolean => {
    const kids = childrenOf.get(f.id) ?? [];
    let alive = (liveCount.get(f.id) ?? 0) > 0;
    for (const c of kids) if (subtreeAlive(c)) alive = true;
    // 源文件里本来就是空分类 → 尊重用户勾选，保留
    if (!alive && !kids.length && (originalPerFolder.get(f.id) ?? 0) === 0) alive = true;
    if (alive) keepSet.add(f.id);
    return alive;
  };
  for (const f of keptFolders) if (!keptFolders.some((p) => p.id === f.parentId)) subtreeAlive(f);
  const folders = keptFolders.filter((f) => keepSet.has(f.id));
  const validFolder = new Set(folders.map((f) => f.id));
  for (const b of bookmarks) if (b.folderId && !validFolder.has(b.folderId) && !store.folders.has(b.folderId)) b.folderId = opts.targetId;

  /* 4. 图标：只保留仍被引用的 */
  const used = new Set(bookmarks.map((b) => b.iconRef).filter(Boolean) as string[]);
  const icons = opts.keepIcons ? raw.icons.filter((i) => used.has(i.key) && !store.iconData.has(i.key)) : [];

  /* 5. 写库（图标分批，避免单事务过大） */
  const bar = el('div', { class: 'progress' }, [el('div', { class: 'progress__bar' })]);
  const barInner = bar.firstElementChild as HTMLElement;
  const status = el('p', { class: 'field__hint', text: '正在写入本地数据库…' });
  m.body.replaceChildren(
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '导入进度' }), bar, status]),
  );
  barInner.style.width = '12%';
  await new Promise((r) => setTimeout(r, 16));

  await store.importEntities({ folders, bookmarks, icons: [] });
  barInner.style.width = '45%';

  const CHUNK = 220;
  for (let i = 0; i < icons.length; i += CHUNK) {
    await store.importIcons(icons.slice(i, i + CHUNK));
    barInner.style.width = `${45 + Math.round(((i + CHUNK) / Math.max(1, icons.length)) * 53)}%`;
    status.textContent = `正在写入站点图标 ${Math.min(icons.length, i + CHUNK)}/${icons.length}…`;
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
  barInner.style.width = '100%';

  m.close();
  const parts = [`导入 ${bookmarks.length} 条书签`, `${folders.length} 个分类`];
  if (skipped) parts.push(`跳过 ${skipped} 条重复`);
  toast(parts.join(' · '));
  if (folders.length) store.setScope({ kind: 'smart', value: 'all' });
}
