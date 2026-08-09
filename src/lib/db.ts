/**
 * IndexedDB 数据层 —— 零依赖、Promise 化、批量事务
 * 表结构：
 *   folders   主键 id，索引 parentId（按父级分类检索）
 *   bookmarks 主键 id，索引 folderId / url / addDate
 *   icons     主键 key（按内容哈希去重，1598 个图标去重后体积显著下降）
 *   meta      主键 key（存储主题、视图等运行时偏好）
 */
import type { Bookmark, Folder, IconRecord } from './types';

const DB_NAME = 'cozytag';
const DB_VERSION = 1;

export const STORE = {
  folders: 'folders',
  bookmarks: 'bookmarks',
  icons: 'icons',
  meta: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE.folders)) {
        const s = db.createObjectStore(STORE.folders, { keyPath: 'id' });
        s.createIndex('parentId', 'parentId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE.bookmarks)) {
        const s = db.createObjectStore(STORE.bookmarks, { keyPath: 'id' });
        s.createIndex('folderId', 'folderId', { unique: false });
        s.createIndex('url', 'url', { unique: false });
        s.createIndex('addDate', 'addDate', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE.icons)) {
        db.createObjectStore(STORE.icons, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE.meta)) {
        db.createObjectStore(STORE.meta, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('数据库被其他标签页占用，请关闭后重试'));
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('事务已中止'));
  });
}

export async function getAll<T>(store: string): Promise<T[]> {
  const db = await openDB();
  return wrap(db.transaction(store, 'readonly').objectStore(store).getAll() as IDBRequest<T[]>);
}

export async function getOne<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDB();
  return wrap(db.transaction(store, 'readonly').objectStore(store).get(key) as IDBRequest<T | undefined>);
}

export async function putMany<T>(store: string, items: readonly T[]): Promise<void> {
  if (!items.length) return;
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const item of items) os.put(item as unknown as IDBValidKey extends never ? never : object);
  return done(tx);
}

export async function putOne<T>(store: string, item: T): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(item as unknown as object);
  return done(tx);
}

export async function deleteMany(store: string, keys: readonly IDBValidKey[]): Promise<void> {
  if (!keys.length) return;
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const k of keys) os.delete(k);
  return done(tx);
}

export async function clearStores(stores: readonly string[]): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(stores as string[], 'readwrite');
  for (const s of stores) tx.objectStore(s).clear();
  return done(tx);
}

/** 一次事务写入多表，导入大批量数据时只提交一次，避免逐条 await 的开销 */
export async function bulkWrite(payload: {
  folders?: readonly Folder[];
  bookmarks?: readonly Bookmark[];
  icons?: readonly IconRecord[];
  deleteBookmarks?: readonly string[];
  deleteFolders?: readonly string[];
}): Promise<void> {
  const stores: string[] = [];
  if (payload.folders?.length || payload.deleteFolders?.length) stores.push(STORE.folders);
  if (payload.bookmarks?.length || payload.deleteBookmarks?.length) stores.push(STORE.bookmarks);
  if (payload.icons?.length) stores.push(STORE.icons);
  if (!stores.length) return;

  const db = await openDB();
  const tx = db.transaction(stores, 'readwrite');
  if (payload.folders?.length) {
    const os = tx.objectStore(STORE.folders);
    for (const f of payload.folders) os.put(f);
  }
  if (payload.deleteFolders?.length) {
    const os = tx.objectStore(STORE.folders);
    for (const id of payload.deleteFolders) os.delete(id);
  }
  if (payload.bookmarks?.length) {
    const os = tx.objectStore(STORE.bookmarks);
    for (const b of payload.bookmarks) os.put(stripRuntime(b));
  }
  if (payload.deleteBookmarks?.length) {
    const os = tx.objectStore(STORE.bookmarks);
    for (const id of payload.deleteBookmarks) os.delete(id);
  }
  if (payload.icons?.length) {
    const os = tx.objectStore(STORE.icons);
    for (const i of payload.icons) os.put(i);
  }
  return done(tx);
}

/** 去掉内存态检索缓存字段后再持久化 */
export function stripRuntime(b: Bookmark): Bookmark {
  if (b._s === undefined) return b;
  const { _s, ...rest } = b;
  void _s;
  return rest as Bookmark;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const rec = await getOne<{ key: string; value: T }>(STORE.meta, key);
  return rec ? rec.value : fallback;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  return putOne(STORE.meta, { key, value });
}

export async function estimateUsage(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
}

/** 清空全部业务数据（保留设置） */
export async function wipeAll(): Promise<void> {
  await clearStores([STORE.folders, STORE.bookmarks, STORE.icons]);
}
