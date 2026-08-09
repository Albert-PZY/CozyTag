/** 全局状态：内存索引 + IndexedDB 持久化 + 事件广播 */
import * as db from './db';
import { STORE } from './db';
import { DEFAULT_BACKGROUND } from './types';
import type { BackgroundConfig, Bookmark, Folder, IconRecord, Scope, Settings, SortKey, ViewMode } from './types';
import { hostOf, nowSec, uid } from './util';

type Topic = 'data' | 'view' | 'selection' | 'settings' | 'busy' | 'background';
type Listener = () => void;

const listeners: Record<Topic, Set<Listener>> = {
  data: new Set(),
  view: new Set(),
  selection: new Set(),
  settings: new Set(),
  busy: new Set(),
  background: new Set(),
};

export function on(topic: Topic, fn: Listener): () => void {
  listeners[topic].add(fn);
  return () => listeners[topic].delete(fn);
}

export function emit(...topics: Topic[]): void {
  for (const t of topics) for (const fn of listeners[t]) fn();
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  view: 'grid',
  sort: 'added-desc',
  sidebarCollapsed: false,
  sidebarWidth: 0,
  showIcons: true,
  openInNewTab: true,
  density: 'cozy',
  accent: 'teal',
  customAccent: '#0d9488',
  fontFamily: 'default',
  customFontUrl: '',
  customFontName: '',
  editMode: false,
};

export interface TrashItem {
  /** 回收站条目唯一 id */
  id: string;
  /** 展示用标签，如「删除分类「工作」」 */
  label: string;
  /** 删除时间（秒） */
  deletedAt: number;
  bookmarks: Bookmark[];
  folders: Folder[];
}

class Store {
  folders = new Map<string, Folder>();
  bookmarks = new Map<string, Bookmark>();
  iconData = new Map<string, string>();
  settings: Settings = { ...DEFAULT_SETTINGS };
  /** 自定义页面背景（独立持久化，避免大体积 src 频繁重写整个 settings） */
  background: BackgroundConfig = { ...DEFAULT_BACKGROUND };

  scope: Scope = { kind: 'smart', value: 'all' };
  query = '';
  selection = new Set<string>();
  visible: string[] = [];
  busy: string | null = null;
  undoStack: string[] = [];
  /** 回收站：软删除的书签/分类，用户可恢复或彻底删除 */
  trash: TrashItem[] = [];
  /** 回收站作用域下的书签查找表（拍平自 trash），供主视图渲染 */
  trashView = new Map<string, Bookmark>();

  /* --------------------------- 初始化 --------------------------- */

  async load(): Promise<void> {
    const [folders, bookmarks, icons, settings, bg, trash] = await Promise.all([
      db.getAll<Folder>(STORE.folders),
      db.getAll<Bookmark>(STORE.bookmarks),
      db.getAll<IconRecord>(STORE.icons),
      db.getMeta<Partial<Settings>>('settings', {}),
      db.getMeta<Partial<BackgroundConfig>>('background', {}),
      db.getMeta<TrashItem[]>('trash', []),
    ]);
    this.folders = new Map(folders.map((f) => [f.id, f]));
    this.bookmarks = new Map(bookmarks.map((b) => [b.id, indexOf(b)]));
    this.iconData = new Map(icons.map((i) => [i.key, i.data]));
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.background = { ...DEFAULT_BACKGROUND, ...bg };
    this.trash = Array.isArray(trash) ? trash : [];
    this.recompute();
  }

  /* --------------------------- 背景 --------------------------- */

  async setBackground(patch: Partial<BackgroundConfig>): Promise<void> {
    this.background = { ...this.background, ...patch };
    await db.setMeta('background', this.background);
    emit('background');
  }

  /* --------------------------- 设置 --------------------------- */

  async patchSettings(patch: Partial<Settings>): Promise<void> {
    this.settings = { ...this.settings, ...patch };
    emit('settings');
    if (patch.sort || patch.view) {
      this.recompute();
      emit('view');
    }
    await db.setMeta('settings', this.settings);
  }

  setView(v: ViewMode) {
    void this.patchSettings({ view: v });
  }

  setSort(s: SortKey) {
    void this.patchSettings({ sort: s });
  }

  /* --------------------------- 视图 --------------------------- */

  setScope(scope: Scope): void {
    this.scope = scope;
    this.selection.clear();
    this.recompute();
    emit('view', 'selection');
  }

  setQuery(q: string): void {
    this.query = q;
    this.recompute();
    emit('view');
  }

  /** 分类的全部后代 id（含自身） */
  descendants(folderId: string): Set<string> {
    const out = new Set<string>([folderId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of this.folders.values()) {
        if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
          out.add(f.id);
          grew = true;
        }
      }
    }
    return out;
  }

  childFolders(parentId: string | null): Folder[] {
    const out: Folder[] = [];
    for (const f of this.folders.values()) if (f.parentId === parentId) out.push(f);
    return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-CN'));
  }

  folderPath(folderId: string | null): Folder[] {
    const path: Folder[] = [];
    let cur = folderId ? this.folders.get(folderId) : undefined;
    let guard = 0;
    while (cur && guard++ < 64) {
      path.unshift(cur);
      cur = cur.parentId ? this.folders.get(cur.parentId) : undefined;
    }
    return path;
  }

  /** 每个分类的直接数量与含后代总量 */
  folderCounts(): Map<string, { own: number; total: number }> {
    const map = new Map<string, { own: number; total: number }>();
    for (const f of this.folders.keys()) map.set(f, { own: 0, total: 0 });
    for (const b of this.bookmarks.values()) {
      if (!b.folderId) continue;
      const e = map.get(b.folderId);
      if (e) e.own++;
    }
    const roll = (id: string): number => {
      const e = map.get(id)!;
      let total = e.own;
      for (const f of this.folders.values()) if (f.parentId === id) total += roll(f.id);
      e.total = total;
      return total;
    };
    for (const f of this.folders.values()) if (!f.parentId) roll(f.id);
    // 兜底：脏数据（父级缺失）也能拿到计数
    for (const e of map.values()) if (e.total === 0 && e.own > 0) e.total = e.own;
    return map;
  }

  allTags(): Map<string, number> {
    const map = new Map<string, number>();
    for (const b of this.bookmarks.values()) for (const t of b.tags) map.set(t, (map.get(t) ?? 0) + 1);
    return new Map([...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')));
  }

  duplicateIds(): Set<string> {
    const seen = new Map<string, string[]>();
    for (const b of this.bookmarks.values()) {
      const key = normalizeUrl(b.url);
      const arr = seen.get(key);
      if (arr) arr.push(b.id);
      else seen.set(key, [b.id]);
    }
    const out = new Set<string>();
    for (const arr of seen.values()) if (arr.length > 1) for (const id of arr) out.add(id);
    return out;
  }

  /** 重新计算可见列表：作用域 → 搜索 → 排序 */
  recompute(): void {
    const { scope, query } = this;
    let pool: Bookmark[];

    if (scope.kind === 'trash') {
      this.trashView.clear();
      const bag: Bookmark[] = [];
      // 回收站按删除时间倒序拍平，最新删除的在前
      for (const t of this.trash) {
        for (const b of t.bookmarks) {
          const indexed = indexOf({ ...b });
          this.trashView.set(b.id, indexed);
          bag.push(indexed);
        }
      }
      const tks = tokenize(query);
      if (tks.length) {
        const scored: Array<[Bookmark, number]> = [];
        for (const b of bag) {
          const s = score(b, tks);
          if (s > 0) scored.push([b, s]);
        }
        scored.sort((a, b) => b[1] - a[1]);
        this.visible = scored.map((x) => x[0].id);
      } else {
        this.visible = bag.map((b) => b.id);
      }
      return;
    }

    this.trashView.clear();
    const all = [...this.bookmarks.values()];

    if (scope.kind === 'folder') {
      const ids = this.descendants(scope.value);
      pool = all.filter((b) => b.folderId !== null && ids.has(b.folderId));
    } else if (scope.kind === 'tag') {
      pool = all.filter((b) => b.tags.includes(scope.value));
    } else {
      switch (scope.value) {
        case 'unsorted':
          pool = all.filter((b) => !b.folderId);
          break;
        case 'favorite':
          pool = all.filter((b) => b.favorite);
          break;
        case 'recent': {
          pool = all.slice().sort((a, b) => b.addDate - a.addDate).slice(0, 200);
          break;
        }
        case 'duplicates': {
          const dup = this.duplicateIds();
          pool = all.filter((b) => dup.has(b.id));
          break;
        }
        default:
          pool = all;
      }
    }

    const tokens = tokenize(query);
    if (tokens.length) {
      const scored: Array<[Bookmark, number]> = [];
      for (const b of pool) {
        const s = score(b, tokens);
        if (s > 0) scored.push([b, s]);
      }
      scored.sort((a, b) => b[1] - a[1] || compare(a[0], b[0], this.settings.sort));
      this.visible = scored.map((x) => x[0].id);
      return;
    }

    if (scope.kind === 'smart' && scope.value === 'recent') {
      this.visible = pool.map((b) => b.id);
      return;
    }
    if (scope.kind === 'smart' && scope.value === 'duplicates') {
      pool.sort((a, b) => normalizeUrl(a.url).localeCompare(normalizeUrl(b.url)) || a.addDate - b.addDate);
      this.visible = pool.map((b) => b.id);
      return;
    }
    pool.sort((a, b) => compare(a, b, this.settings.sort));
    this.visible = pool.map((b) => b.id);
  }

  /* --------------------------- 选择 --------------------------- */

  toggleSelect(id: string, on?: boolean): void {
    const want = on ?? !this.selection.has(id);
    if (want) this.selection.add(id);
    else this.selection.delete(id);
    emit('selection');
  }

  selectRange(fromId: string, toId: string): void {
    const a = this.visible.indexOf(fromId);
    const b = this.visible.indexOf(toId);
    if (a < 0 || b < 0) return;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) this.selection.add(this.visible[i]);
    emit('selection');
  }

  selectAllVisible(): void {
    for (const id of this.visible) this.selection.add(id);
    emit('selection');
  }

  clearSelection(): void {
    if (!this.selection.size) return;
    this.selection.clear();
    emit('selection');
  }

  /* --------------------------- 变更 --------------------------- */

  async addBookmark(data: { title: string; url: string; folderId: string | null; tags?: string[]; note?: string }): Promise<Bookmark> {
    const ts = nowSec();
    const b: Bookmark = indexOf({
      id: uid(),
      title: data.title.trim() || data.url,
      url: data.url.trim(),
      host: hostOf(data.url),
      folderId: data.folderId,
      addDate: ts,
      lastModified: ts,
      iconRef: null,
      tags: data.tags ?? [],
      note: data.note ?? '',
      order: ts,
      favorite: false,
    });
    this.bookmarks.set(b.id, b);
    await db.bulkWrite({ bookmarks: [b] });
    this.recompute();
    emit('data', 'view');
    return b;
  }

  async updateBookmark(id: string, patch: Partial<Bookmark>): Promise<void> {
    const cur = this.bookmarks.get(id);
    if (!cur) return;
    const next = indexOf({ ...cur, ...patch, lastModified: nowSec() });
    if (patch.url) next.host = hostOf(patch.url);
    this.bookmarks.set(id, next);
    await db.bulkWrite({ bookmarks: [next] });
    this.recompute();
    emit('data', 'view');
  }

  async moveBookmarks(ids: readonly string[], folderId: string | null): Promise<void> {
    const changed: Bookmark[] = [];
    for (const id of ids) {
      const b = this.bookmarks.get(id);
      if (!b || b.folderId === folderId) continue;
      const next = { ...b, folderId, lastModified: nowSec() };
      this.bookmarks.set(id, next);
      changed.push(next);
    }
    if (!changed.length) return;
    await db.bulkWrite({ bookmarks: changed });
    this.recompute();
    emit('data', 'view');
  }

  async toggleFavorite(ids: readonly string[], value?: boolean): Promise<void> {
    const changed: Bookmark[] = [];
    for (const id of ids) {
      const b = this.bookmarks.get(id);
      if (!b) continue;
      const next = { ...b, favorite: value ?? !b.favorite };
      this.bookmarks.set(id, next);
      changed.push(next);
    }
    if (!changed.length) return;
    await db.bulkWrite({ bookmarks: changed });
    this.recompute();
    emit('data', 'view');
  }

  async addTags(ids: readonly string[], tags: readonly string[]): Promise<void> {
    const changed: Bookmark[] = [];
    for (const id of ids) {
      const b = this.bookmarks.get(id);
      if (!b) continue;
      const set = new Set([...b.tags, ...tags]);
      const next = indexOf({ ...b, tags: [...set], lastModified: nowSec() });
      this.bookmarks.set(id, next);
      changed.push(next);
    }
    if (!changed.length) return;
    await db.bulkWrite({ bookmarks: changed });
    this.recompute();
    emit('data', 'view');
  }

  async deleteBookmarks(ids: readonly string[], label = '删除书签'): Promise<void> {
    const removed: Bookmark[] = [];
    for (const id of ids) {
      const b = this.bookmarks.get(id);
      if (b) {
        removed.push(b);
        this.bookmarks.delete(id);
        this.selection.delete(id);
      }
    }
    if (!removed.length) return;
    const entry = this.pushTrash({ label, bookmarks: removed, folders: [] });
    this.undoStack.push(entry.id);
    await db.bulkWrite({ deleteBookmarks: removed.map((b) => b.id) });
    await this.persistTrash();
    this.recompute();
    emit('data', 'view', 'selection');
  }

  async createFolder(name: string, parentId: string | null = null, emoji?: string): Promise<Folder> {
    const ts = nowSec();
    const siblings = this.childFolders(parentId);
    const f: Folder = {
      id: uid(),
      name: name.trim() || '新分类',
      parentId,
      order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0,
      addDate: ts,
      lastModified: ts,
      emoji,
    };
    this.folders.set(f.id, f);
    await db.bulkWrite({ folders: [f] });
    emit('data');
    return f;
  }

  async updateFolder(id: string, patch: Partial<Folder>): Promise<void> {
    const cur = this.folders.get(id);
    if (!cur) return;
    if (patch.parentId !== undefined && patch.parentId !== null) {
      // 禁止把分类移动到自己的后代下
      if (this.descendants(id).has(patch.parentId)) return;
    }
    const next = { ...cur, ...patch, lastModified: nowSec() };
    this.folders.set(id, next);
    await db.bulkWrite({ folders: [next] });
    this.recompute();
    emit('data', 'view');
  }

  /** 删除分类：keepBookmarks=true 时把书签移到父级，否则连同书签一起删除 */
  async deleteFolder(id: string, keepBookmarks: boolean): Promise<void> {
    const target = this.folders.get(id);
    if (!target) return;
    const ids = this.descendants(id);
    const removedFolders: Folder[] = [];
    for (const fid of ids) {
      const f = this.folders.get(fid);
      if (f) {
        removedFolders.push(f);
        this.folders.delete(fid);
      }
    }
    const affected = [...this.bookmarks.values()].filter((b) => b.folderId && ids.has(b.folderId));
    if (keepBookmarks) {
      const moved = affected.map((b) => ({ ...b, folderId: target.parentId, lastModified: nowSec() }));
      for (const b of moved) this.bookmarks.set(b.id, b);
      const entry = this.pushTrash({ label: `删除分类「${target.name}」`, bookmarks: affected, folders: removedFolders });
      this.undoStack.push(entry.id);
      await db.bulkWrite({ bookmarks: moved, deleteFolders: [...ids] });
    } else {
      for (const b of affected) this.bookmarks.delete(b.id);
      const entry = this.pushTrash({ label: `删除分类「${target.name}」`, bookmarks: affected, folders: removedFolders });
      this.undoStack.push(entry.id);
      await db.bulkWrite({ deleteBookmarks: affected.map((b) => b.id), deleteFolders: [...ids] });
    }
    await this.persistTrash();
    if (this.scope.kind === 'folder' && ids.has(this.scope.value)) this.scope = { kind: 'smart', value: 'all' };
    this.recompute();
    emit('data', 'view');
  }

  /* --------------------------- 导入 --------------------------- */

  /** 图标体积大，单独分批写入以便展示进度 */
  async importIcons(icons: readonly IconRecord[]): Promise<void> {
    for (const i of icons) this.iconData.set(i.key, i.data);
    await db.bulkWrite({ icons });
  }

  async importEntities(payload: { folders: Folder[]; bookmarks: Bookmark[]; icons: IconRecord[] }): Promise<void> {
    for (const f of payload.folders) this.folders.set(f.id, f);
    for (const b of payload.bookmarks) this.bookmarks.set(b.id, indexOf(b));
    for (const i of payload.icons) this.iconData.set(i.key, i.data);
    await db.bulkWrite(payload);
    this.recompute();
    emit('data', 'view');
  }

  async wipe(): Promise<void> {
    this.folders.clear();
    this.bookmarks.clear();
    this.iconData.clear();
    this.selection.clear();
    this.undoStack = [];
    this.trash = [];
    this.scope = { kind: 'smart', value: 'all' };
    await db.wipeAll();
    await db.setMeta('trash', this.trash);
    this.recompute();
    emit('data', 'view', 'selection');
  }

  /* --------------------------- 回收站 / 撤销 --------------------------- */

  /** 统一取书签：回收站作用域优先取拍平表，其余取正常表 */
  getBookmark(id: string): Bookmark | undefined {
    if (this.scope.kind === 'trash') return this.trashView.get(id) ?? this.bookmarks.get(id);
    return this.bookmarks.get(id);
  }

  /** 取分类名：正常表没有则回落到回收站里被删的分类，保证原样展示 */
  folderNameOf(folderId: string | null): string | null {
    if (!folderId) return null;
    const live = this.folders.get(folderId);
    if (live) return live.name;
    for (const t of this.trash) {
      const f = t.folders.find((x) => x.id === folderId);
      if (f) return f.name;
    }
    return null;
  }

  /** 从回收站里恢复指定的若干书签（及其所需的父级分类） */
  async restoreBookmarks(ids: readonly string[]): Promise<number> {
    const idset = new Set(ids);
    const restoredBookmarks: Bookmark[] = [];
    const restoredFolders: Folder[] = [];
    const emptied: string[] = [];
    for (const t of this.trash) {
      const hit = t.bookmarks.filter((b) => idset.has(b.id));
      if (!hit.length) continue;
      // 补回这些书签所依赖、且当前缺失的分类
      for (const b of hit) {
        if (b.folderId && !this.folders.has(b.folderId)) {
          for (const f of t.folders) {
            if (f.id === b.folderId && !this.folders.has(f.id)) {
              this.folders.set(f.id, f);
              restoredFolders.push(f);
            }
          }
        }
        this.bookmarks.set(b.id, indexOf({ ...b }));
        restoredBookmarks.push(b);
      }
      t.bookmarks = t.bookmarks.filter((b) => !idset.has(b.id));
      if (!t.bookmarks.length) emptied.push(t.id);
    }
    if (!restoredBookmarks.length) return 0;
    this.trash = this.trash.filter((t) => !emptied.includes(t.id));
    this.undoStack = this.undoStack.filter((x) => !emptied.includes(x));
    await db.bulkWrite({ folders: restoredFolders, bookmarks: restoredBookmarks });
    await this.persistTrash();
    this.recompute();
    emit('data', 'view', 'selection');
    return restoredBookmarks.length;
  }

  /** 从回收站里彻底删除指定书签（不可恢复） */
  async purgeBookmarks(ids: readonly string[]): Promise<number> {
    const idset = new Set(ids);
    let removed = 0;
    const emptied: string[] = [];
    for (const t of this.trash) {
      const before = t.bookmarks.length;
      t.bookmarks = t.bookmarks.filter((b) => !idset.has(b.id));
      removed += before - t.bookmarks.length;
      if (!t.bookmarks.length) emptied.push(t.id);
    }
    if (!removed) return 0;
    this.trash = this.trash.filter((t) => !emptied.includes(t.id));
    this.undoStack = this.undoStack.filter((x) => !emptied.includes(x));
    await this.persistTrash();
    this.recompute();
    emit('data', 'view', 'selection');
    return removed;
  }

  private persistTrash(): Promise<void> {
    return db.setMeta('trash', this.trash.map((t) => ({ ...t, bookmarks: t.bookmarks.map(stripCache) })));
  }

  /** 软删除入站；保留最近 200 条，超出则丢弃最旧 */
  pushTrash(data: { label: string; bookmarks: Bookmark[]; folders: Folder[] }): TrashItem {
    const entry: TrashItem = {
      id: uid(),
      label: data.label,
      deletedAt: nowSec(),
      bookmarks: data.bookmarks,
      folders: data.folders,
    };
    this.trash.unshift(entry);
    if (this.trash.length > 200) this.trash.length = 200;
    return entry;
  }

  /** 从回收站恢复一条：写回书签/分类，缺失的父级分类一并补回 */
  async restoreTrash(id: string): Promise<string | null> {
    const idx = this.trash.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const entry = this.trash[idx];
    for (const f of entry.folders) this.folders.set(f.id, f);
    for (const b of entry.bookmarks) this.bookmarks.set(b.id, indexOf(b));
    this.trash.splice(idx, 1);
    this.undoStack = this.undoStack.filter((x) => x !== id);
    await db.bulkWrite({ folders: entry.folders, bookmarks: entry.bookmarks });
    await this.persistTrash();
    this.recompute();
    emit('data', 'view');
    return entry.label;
  }

  /** 彻底删除一条回收站记录（不可恢复） */
  async purgeTrash(id: string): Promise<void> {
    const idx = this.trash.findIndex((t) => t.id === id);
    if (idx === -1) return;
    this.trash.splice(idx, 1);
    this.undoStack = this.undoStack.filter((x) => x !== id);
    await this.persistTrash();
    emit('data');
  }

  /** 清空回收站（彻底删除全部） */
  async emptyTrash(): Promise<void> {
    if (!this.trash.length) return;
    this.trash = [];
    this.undoStack = [];
    await this.persistTrash();
    emit('data');
  }

  /** 撤销最近一次删除：等价于恢复对应的回收站记录 */
  async undo(): Promise<string | null> {
    const id = this.undoStack.pop();
    if (!id) return null;
    return this.restoreTrash(id);
  }

  setBusy(text: string | null): void {
    this.busy = text;
    emit('busy');
  }
}

/* ------------------------------------------------------------------ */

export function indexOf(b: Bookmark): Bookmark {
  b._s = `${b.title}\n${b.url}\n${b.tags.join(' ')}`.toLowerCase();
  return b;
}

/** 去掉内存态检索缓存字段，用于持久化回收站 */
function stripCache(b: Bookmark): Bookmark {
  if (b._s === undefined) return b;
  const { _s, ...rest } = b;
  void _s;
  return rest as Bookmark;
}

export function tokenize(q: string): string[] {
  return q
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
}

export function score(b: Bookmark, tokens: readonly string[]): number {
  const hay = b._s ?? '';
  const title = b.title.toLowerCase();
  let total = 0;
  for (const t of tokens) {
    const idx = hay.indexOf(t);
    if (idx === -1) return 0;
    const ti = title.indexOf(t);
    if (ti === 0) total += 100;
    else if (ti > 0) total += 60;
    else if (b.host.toLowerCase().includes(t)) total += 40;
    else total += 15;
  }
  return total + Math.max(0, 20 - b.title.length / 8);
}

export function normalizeUrl(url: string): string {
  return url.replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
}

function compare(a: Bookmark, b: Bookmark, sort: SortKey): number {
  switch (sort) {
    case 'added-asc':
      return a.addDate - b.addDate;
    case 'title-asc':
      return a.title.localeCompare(b.title, 'zh-CN');
    case 'title-desc':
      return b.title.localeCompare(a.title, 'zh-CN');
    case 'host-asc':
      return a.host.localeCompare(b.host) || a.title.localeCompare(b.title, 'zh-CN');
    default:
      return b.addDate - a.addDate;
  }
}

export const store = new Store();
