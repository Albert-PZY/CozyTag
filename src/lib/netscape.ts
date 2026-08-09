/**
 * Netscape Bookmark File Format（Chrome / Edge / Firefox 通用导出格式）
 * —— 手写词法扫描，不依赖 DOMParser：对残缺标签（<DT> 不闭合、<DL><p>）容错更强，
 *    且解析 1.7MB / 1695 条书签仅需数十毫秒。
 */
import type { Bookmark, Folder, IconRecord, ParsedNode, ParseResult } from './types';
import { decodeEntities, escapeHtml, hash64, hostOf, nowSec, uid } from './util';

// 标签属性扫描需「引号感知」：书签里偶有 javascript: 书签，其 HREF 值内含有 >、< 等
// 比较运算符。若用 [^>]* 会提前在第一个 > 处误判标签结束，导致该条书签被静默丢弃。
// 这里用 ((?:[^>"']|"[^"]*"|'[^']*')*)：内层为非捕获组（允许引号内的 > < 自由出现），
// 外层才是捕获组，从而整段属性被一次性捕获（避免「重复捕获组只保留最后一次迭代」的陷阱）。
// 分组序号因此保持：group1=H3 属性、group3=A 属性，不影响分支判定。
const ATTR_SCAN = `((?:[^>"']|"[^"]*"|'[^']*')*)`;
const TOKEN = new RegExp(
  `<DT>\\s*<H3${ATTR_SCAN}>([\\s\\S]*?)<\\/H3>` +
    `|<DT>\\s*<A${ATTR_SCAN}>([\\s\\S]*?)<\\/A>` +
    `|<DL[^>]*>|<\\/DL>|<DD>([^\\n\\r]*)`,
  'gi',
);

const ATTR = /([A-Za-z_][\w-]*)\s*=\s*"([^"]*)"/g;

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  ATTR.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR.exec(src))) out[m[1].toUpperCase()] = m[2];
  return out;
}

/** 1601-01-01 到 1970-01-01 之间的秒数（WebKit / Chrome 微秒时间戳基准） */
const WEBKIT_EPOCH_OFFSET_SEC = 11644473600;

function toSec(v: string | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  // Chrome 早期版本使用微秒时间戳（自 1601 年起），这里统一归一到秒。
  // 先除后减，避免出现超过 2^53 的字面量导致精度丢失。
  if (n > 1e15) return Math.floor(n / 1e6) - WEBKIT_EPOCH_OFFSET_SEC;
  if (n > 1e12) return Math.floor(n / 1000);
  return Math.floor(n);
}

/** 解析书签 HTML 为一棵可勾选的树 */
export function parseNetscape(html: string): ParseResult {
  const rootChildren: ParsedNode[] = [];
  const stack: ParsedNode[][] = [rootChildren];
  let pending: ParsedNode | null = null;
  let last: ParsedNode | null = null;
  let folderCount = 0;
  let linkCount = 0;

  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(html))) {
    const raw = m[0];
    if (m[1] !== undefined) {
      // 文件夹
      const a = parseAttrs(m[1]);
      const node: ParsedNode = {
        type: 'folder',
        id: uid(),
        title: decodeEntities(m[2]).trim() || '未命名分类',
        addDate: toSec(a.ADD_DATE),
        lastModified: toSec(a.LAST_MODIFIED),
        toolbar: a.PERSONAL_TOOLBAR_FOLDER === 'true',
        children: [],
        checked: true,
      };
      stack[stack.length - 1].push(node);
      pending = node;
      last = node;
      folderCount++;
    } else if (m[3] !== undefined) {
      // 书签
      const a = parseAttrs(m[3]);
      const url = decodeEntities(a.HREF ?? '').trim();
      if (!url) continue;
      const node: ParsedNode = {
        type: 'link',
        id: uid(),
        title: decodeEntities(m[4]).trim() || url,
        addDate: toSec(a.ADD_DATE),
        lastModified: toSec(a.LAST_MODIFIED) || toSec(a.ADD_DATE),
        url,
        icon: a.ICON || undefined,
        checked: true,
      };
      stack[stack.length - 1].push(node);
      last = node;
      linkCount++;
    } else if (raw[1] === '/') {
      // 遇到闭合标签 </DL>：弹出当前层级
      if (stack.length > 1) stack.pop();
      pending = null;
    } else if (m[5] !== undefined) {
      // <DD> 描述：挂到上一个节点上
      if (last) (last as ParsedNode & { note?: string }).note = decodeEntities(m[5]).trim();
    } else {
      // 遇到开始标签 <DL>：进入新的子层级
      stack.push(pending ? pending.children! : stack[stack.length - 1]);
      pending = null;
    }
  }

  return { roots: rootChildren, folderCount, linkCount };
}

export interface FlattenOptions {
  /** 展开 Chrome 顶层容器（书签栏 / 其他书签），让实际分类成为一级目录 */
  unwrapToolbar: boolean;
  /** 目标父级（导入到某个已有分类下） */
  parentId: string | null;
  /** 起始排序值 */
  orderBase: number;
}

export interface FlattenResult {
  folders: Folder[];
  bookmarks: Bookmark[];
  icons: IconRecord[];
}

const TOP_CONTAINER = /^(书签栏|收藏夹栏|其他书签|其他收藏夹|移动设备书签|Bookmarks\s*(bar|Toolbar)?|Other\s*bookmarks|Mobile\s*bookmarks)$/i;

/** 将勾选后的树展平为可入库的实体 */
export function flattenSelection(roots: readonly ParsedNode[], opts: FlattenOptions): FlattenResult {
  const folders: Folder[] = [];
  const bookmarks: Bookmark[] = [];
  const iconMap = new Map<string, string>();
  const ts = nowSec();

  const walk = (nodes: readonly ParsedNode[], parentId: string | null, depth: number) => {
    let order = depth === 0 ? opts.orderBase : 0;
    for (const node of nodes) {
      if (node.checked === false) continue;
      if (node.type === 'folder') {
        const kids = node.children ?? [];
        const isTop = depth === 0 && opts.unwrapToolbar && (node.toolbar || TOP_CONTAINER.test(node.title));
        if (isTop) {
          walk(kids, parentId, depth);
          continue;
        }
        const id = uid();
        folders.push({
          id,
          name: node.title,
          parentId,
          order: order++,
          addDate: node.addDate || ts,
          lastModified: node.lastModified || ts,
          toolbar: node.toolbar,
        });
        walk(kids, id, depth + 1);
      } else {
        const url = node.url!;
        let iconRef: string | null = null;
        if (node.icon) {
          iconRef = hash64(node.icon);
          if (!iconMap.has(iconRef)) iconMap.set(iconRef, node.icon);
        }
        bookmarks.push({
          id: uid(),
          title: node.title,
          url,
          host: hostOf(url),
          folderId: parentId,
          addDate: node.addDate || ts,
          lastModified: node.lastModified || node.addDate || ts,
          iconRef,
          tags: [],
          note: (node as ParsedNode & { note?: string }).note ?? '',
          order: order++,
          favorite: false,
        });
      }
    }
  };

  walk(roots, opts.parentId, 0);
  const icons: IconRecord[] = [];
  iconMap.forEach((data, key) => icons.push({ key, data }));
  return { folders, bookmarks, icons };
}

/* ------------------------------------------------------------------ */
/*                               导出                                   */
/* ------------------------------------------------------------------ */

export interface ExportTree {
  folders: readonly Folder[];
  bookmarks: readonly Bookmark[];
  icons: ReadonlyMap<string, string>;
}

export interface ExportOptions {
  /** 包裹进「书签栏」以便 Chrome 直接识别为收藏夹栏 */
  wrapInToolbar: boolean;
  /** 写入 ICON 属性（体积换保真） */
  includeIcons: boolean;
  toolbarName?: string;
}

const HEADER = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
`;

/** 生成与 Chrome 完全同构的书签 HTML */
export function serializeNetscape(tree: ExportTree, opts: ExportOptions): string {
  const childFolders = new Map<string | null, Folder[]>();
  for (const f of tree.folders) {
    const list = childFolders.get(f.parentId);
    if (list) list.push(f);
    else childFolders.set(f.parentId, [f]);
  }
  const childLinks = new Map<string | null, Bookmark[]>();
  for (const b of tree.bookmarks) {
    const list = childLinks.get(b.folderId);
    if (list) list.push(b);
    else childLinks.set(b.folderId, [b]);
  }
  for (const list of childFolders.values()) list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  for (const list of childLinks.values()) list.sort((a, b) => a.order - b.order || a.addDate - b.addDate);

  const out: string[] = [HEADER];
  const pad = (n: number) => '    '.repeat(n);
  const ts = nowSec();

  const writeLevel = (parentId: string | null, depth: number) => {
    for (const f of childFolders.get(parentId) ?? []) {
      const attrs = [`ADD_DATE="${f.addDate || ts}"`, `LAST_MODIFIED="${f.lastModified || ts}"`];
      if (f.toolbar) attrs.push('PERSONAL_TOOLBAR_FOLDER="true"');
      out.push(`${pad(depth)}<DT><H3 ${attrs.join(' ')}>${escapeHtml(f.name)}</H3>\n`);
      out.push(`${pad(depth)}<DL><p>\n`);
      writeLevel(f.id, depth + 1);
      out.push(`${pad(depth)}</DL><p>\n`);
    }
    for (const b of childLinks.get(parentId) ?? []) {
      const attrs = [`HREF="${escapeHtml(b.url)}"`, `ADD_DATE="${b.addDate || ts}"`];
      if (b.lastModified && b.lastModified !== b.addDate) attrs.push(`LAST_MODIFIED="${b.lastModified}"`);
      if (opts.includeIcons && b.iconRef) {
        const icon = tree.icons.get(b.iconRef);
        if (icon) attrs.push(`ICON="${escapeHtml(icon)}"`);
      }
      if (b.tags.length) attrs.push(`TAGS="${escapeHtml(b.tags.join(','))}"`);
      out.push(`${pad(depth)}<DT><A ${attrs.join(' ')}>${escapeHtml(b.title)}</A>\n`);
      if (b.note) out.push(`${pad(depth)}<DD>${escapeHtml(b.note)}\n`);
    }
  };

  if (opts.wrapInToolbar) {
    out.push('<DL><p>\n');
    out.push(`    <DT><H3 ADD_DATE="${ts}" LAST_MODIFIED="${ts}" PERSONAL_TOOLBAR_FOLDER="true">${escapeHtml(opts.toolbarName ?? '书签栏')}</H3>\n`);
    out.push('    <DL><p>\n');
    writeLevel(null, 2);
    out.push('    </DL><p>\n');
    out.push('</DL><p>\n');
  } else {
    out.push('<DL><p>\n');
    writeLevel(null, 1);
    out.push('</DL><p>\n');
  }
  return out.join('');
}

/** 统计一棵解析树里被勾选的数量 */
export function countChecked(nodes: readonly ParsedNode[]): { folders: number; links: number } {
  let folders = 0;
  let links = 0;
  const walk = (list: readonly ParsedNode[]) => {
    for (const n of list) {
      if (n.checked === false) continue;
      if (n.type === 'folder') {
        folders++;
        walk(n.children ?? []);
      } else links++;
    }
  };
  walk(nodes);
  return { folders, links };
}

export function setCheckedDeep(node: ParsedNode, checked: boolean): void {
  node.checked = checked;
  if (node.children) for (const c of node.children) setCheckedDeep(c, checked);
}
