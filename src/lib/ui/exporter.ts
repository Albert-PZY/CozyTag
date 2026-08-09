/** 导出向导：范围选择 → 勾选 → 生成 Chrome 兼容 HTML */
import { serializeNetscape } from '../netscape';
import { store } from '../state';
import type { Bookmark, Folder } from '../types';
import { dataUrlToObjectUrl, downloadBlob, el, formatBytes } from '../util';
import { icon } from './icons';
import { openModal } from './modal';
import { toast } from './toast';
import { CheckTree, type TreeNode } from './treeview';

type Range = 'all' | 'scope' | 'selection' | 'folder';

export function openExportDialog(preselectFolderId?: string): void {
  const m = openModal({ title: '导出书签', subtitle: 'Chrome 兼容格式', width: 640 });

  let range: Range = preselectFolderId ? 'folder' : store.selection.size ? 'selection' : 'all';
  let includeIcons = true;
  let wrapInToolbar = true;

  const rangeBox = el('div');
  rangeBox.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
  const treeHost = el('div', { class: 'tree scroll' });
  const summary = el('p', { class: 'field__hint' });
  const optionBox = el('div');

  const tree = new CheckTree(treeHost, { defaultExpandDepth: 1, onChange: () => paintSummary() });

  const rangeDefs: Array<{ key: Range; label: string; hidden?: boolean }> = [
    { key: 'all', label: '全部书签' },
    { key: 'scope', label: '当前视图' },
    { key: 'selection', label: `已选中 ${store.selection.size}`, hidden: store.selection.size === 0 },
    { key: 'folder', label: '指定分类', hidden: !preselectFolderId },
  ];
  const rangeBtns = new Map<Range, HTMLElement>();
  for (const d of rangeDefs) {
    if (d.hidden) continue;
    const b = el('button', { class: 'btn btn--sm', type: 'button', text: d.label });
    b.addEventListener('click', () => {
      range = d.key;
      applyRange();
    });
    rangeBtns.set(d.key, b);
    rangeBox.appendChild(b);
  }

  const optRow = (label: string, desc: string, value: boolean, set: (v: boolean) => void) => {
    const sw = el('div', { class: `switch${value ? ' is-on' : ''}`, role: 'switch', tabindex: '0' });
    const flip = () => {
      value = !value;
      sw.classList.toggle('is-on', value);
      set(value);
      paintSummary();
    };
    sw.addEventListener('click', flip);
    sw.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        flip();
      }
    });
    return el('div', { class: 'rowline' }, [
      el('div', { class: 'rowline__main' }, [
        el('div', { class: 'rowline__title', text: label }),
        el('div', { class: 'rowline__desc', text: desc }),
      ]),
      sw,
    ]);
  };
  optionBox.append(
    optRow('包含站点图标', '文件更大', includeIcons, (v) => (includeIcons = v)),
    optRow('包裹为「书签栏」', '导入后直接落到收藏夹栏', wrapInToolbar, (v) => (wrapInToolbar = v)),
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

  m.body.append(rangeBox, toolbar, treeHost, summary, optionBox);

  const cancel = el('button', { class: 'btn', type: 'button', text: '取消' });
  cancel.addEventListener('click', () => m.close());
  const goBtn = el('button', { class: 'btn btn--primary', type: 'button', 'data-autofocus': 'true' });
  goBtn.innerHTML = icon('download');
  const goLabel = el('span', { text: '导出' });
  goBtn.appendChild(goLabel);
  m.foot.append(el('div', { class: 'spacer' }), cancel, goBtn);

  function poolOf(): Bookmark[] {
    switch (range) {
      case 'scope':
        return store.visible.map((id) => store.bookmarks.get(id)!).filter(Boolean);
      case 'selection':
        return [...store.selection].map((id) => store.bookmarks.get(id)!).filter(Boolean);
      case 'folder': {
        const ids = store.descendants(preselectFolderId!);
        return [...store.bookmarks.values()].filter((b) => b.folderId && ids.has(b.folderId));
      }
      default:
        return [...store.bookmarks.values()];
    }
  }

  function applyRange(): void {
    for (const [k, b] of rangeBtns) b.classList.toggle('btn--outline', k === range);
    const pool = poolOf();
    tree.setData(buildTree(pool, range === 'folder' ? preselectFolderId : undefined), true);
  }

  function paintSummary(): void {
    const s = tree.stats();
    const picked = collect();
    let bytes = 260;
    for (const b of picked.bookmarks) {
      bytes += b.title.length * 2 + b.url.length + 90;
      if (includeIcons && b.iconRef) bytes += store.iconData.get(b.iconRef)?.length ?? 0;
    }
    bytes += picked.folders.length * 120;
    summary.textContent = `${s.links} 条书签 · ${picked.folders.length} 个分类 · 约 ${formatBytes(bytes)}`;
    goLabel.textContent = s.links ? `导出 ${s.links} 条` : '导出';
    goBtn.disabled = s.links === 0;
  }

  /** 依据勾选态收集导出实体，并自动补齐祖先分类 */
  function collect(): { folders: Folder[]; bookmarks: Bookmark[] } {
    const bookmarks: Bookmark[] = [];
    for (const id of tree.checked) {
      const b = store.bookmarks.get(id);
      if (b) bookmarks.push(b);
    }
    const folderIds = new Set<string>();
    const addAncestors = (fid: string | null) => {
      let cur = fid;
      let guard = 0;
      while (cur && guard++ < 64) {
        if (folderIds.has(cur)) break;
        folderIds.add(cur);
        cur = store.folders.get(cur)?.parentId ?? null;
      }
    };
    for (const id of tree.checked) if (store.folders.has(id)) addAncestors(id);
    for (const b of bookmarks) addAncestors(b.folderId);
    const folders = [...folderIds].map((id) => store.folders.get(id)!).filter(Boolean);
    return { folders, bookmarks };
  }

  goBtn.addEventListener('click', () => {
    const picked = collect();
    if (!picked.bookmarks.length) return;
    goBtn.disabled = true;
    goLabel.textContent = '生成中…';
    setTimeout(() => {
      try {
        const html = serializeNetscape(
          { folders: picked.folders, bookmarks: picked.bookmarks, icons: store.iconData },
          { includeIcons, wrapInToolbar },
        );
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const d = new Date();
        downloadBlob(blob, `bookmarks_${d.getFullYear()}_${d.getMonth() + 1}_${d.getDate()}.html`);
        toast(`已导出 ${picked.bookmarks.length} 条书签 · ${formatBytes(blob.size)}`);
        m.close();
      } catch (err) {
        toast(err instanceof Error ? err.message : '导出失败', { kind: 'error' });
        goBtn.disabled = false;
        goLabel.textContent = '导出';
      }
    }, 20);
  });

  applyRange();
}

/** 由当前库存构建导出树（只包含 pool 内的书签） */
function buildTree(pool: readonly Bookmark[], rootFolderId?: string): TreeNode[] {
  const byFolder = new Map<string | null, Bookmark[]>();
  for (const b of pool) {
    const list = byFolder.get(b.folderId);
    if (list) list.push(b);
    else byFolder.set(b.folderId, [b]);
  }

  const linkNode = (b: Bookmark): TreeNode => ({
    id: b.id,
    label: b.title,
    kind: 'link',
    meta: b.host,
    iconUrl: b.iconRef && store.iconData.has(b.iconRef) ? dataUrlToObjectUrl(b.iconRef, store.iconData.get(b.iconRef)!) : undefined,
  });

  const build = (parentId: string | null): TreeNode[] => {
    const out: TreeNode[] = [];
    for (const f of store.childFolders(parentId)) {
      const children = [...build(f.id), ...(byFolder.get(f.id) ?? []).map(linkNode)];
      if (!children.length) continue;
      out.push({ id: f.id, label: f.name, kind: 'folder', children, meta: undefined });
    }
    return out;
  };

  if (rootFolderId) {
    const f = store.folders.get(rootFolderId);
    if (f) {
      const children = [...build(f.id), ...(byFolder.get(f.id) ?? []).map(linkNode)];
      return [{ id: f.id, label: f.name, kind: 'folder', children }];
    }
  }

  const roots = build(null);
  const loose = byFolder.get(null) ?? [];
  if (loose.length) {
    roots.push({ id: '__unsorted__', label: '未分类', kind: 'folder', children: loose.map(linkNode) });
  }
  return roots;
}
