/** 通用工具：零依赖、可摇树 */

const ID_ALPHABET = 'useandom26T198340PX75pxJACKVERYMINDBUSHWOLFGQZbfghjklqvwyzrict';

/** 短、快、无碰撞风险足够低的 ID */
export function uid(size = 12): string {
  let out = '';
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  for (let i = 0; i < size; i++) out += ID_ALPHABET[bytes[i] & 63];
  return out;
}

/** FNV-1a 双种子 → 64bit 十六进制，用于图标内容去重 */
export function hash64(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  const a = (h1 >>> 0).toString(16).padStart(8, '0');
  const b = (h2 >>> 0).toString(16).padStart(8, '0');
  return a + b;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  '#39': "'",
};

/** 轻量 HTML 实体解码（覆盖书签文件里出现的全部形态） */
export function decodeEntities(str: string): string {
  if (str.indexOf('&') === -1) return str;
  return str.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    const lower = code.toLowerCase();
    if (lower[0] === '#') {
      const num = lower[1] === 'x' ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
      return Number.isFinite(num) ? String.fromCodePoint(num) : m;
    }
    return ENTITY_MAP[lower] ?? m;
  });
}

export function escapeHtml(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    out += c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : c;
  }
  return out;
}

export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '');
  } catch {
    const m = /^[a-z-]+:\/\/([^/?#]+)/i.exec(url);
    return m ? m[1].replace(/^www\./, '') : '';
  }
}

export function debounce<F extends (...a: never[]) => void>(fn: F, ms: number) {
  let t = 0;
  return (...args: Parameters<F>) => {
    clearTimeout(t);
    t = window.setTimeout(() => fn(...args), ms);
  };
}

export function rafThrottle<F extends (...a: never[]) => void>(fn: F) {
  let queued = false;
  let lastArgs: Parameters<F>;
  return (...args: Parameters<F>) => {
    lastArgs = args;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn(...lastArgs);
    });
  };
}

/** 给滚动容器绑定 rAF 节流的 scroll 监听，update 无参 */
export function onScrollRAF(target: HTMLElement, update: () => void): void {
  target.addEventListener('scroll', rafThrottle(update), { passive: true });
}

/** 用户是否偏好减少动效 */
export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 是否窄屏（移动端断点） */
export function isMobile(): boolean {
  return window.matchMedia('(max-width: 860px)').matches;
}

/** 打开书签链接：新标签页带安全 rel，否则当前页跳转 */
export function openUrl(url: string, newTab: boolean): void {
  if (newTab) window.open(url, '_blank', 'noopener,noreferrer');
  else window.location.href = url;
}

/** localStorage 安全写入：隐私模式不可用时静默忽略 */
export function safeLocalSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 忽略 */
  }
}

/** 统一日期格式为 YYYY-MM-DD（连字符），避免各地区 locale 的斜杠差异 */
export function formatDate(sec: number): string {
  if (!sec) return '—';
  const d = new Date(sec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function relativeDate(sec: number): string {
  if (!sec) return '—';
  const diff = Date.now() / 1000 - sec;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return formatDate(sec);
}

/** 稳定的域名配色（用于无图标时的字母头像） */
export function hueOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

/** data:URL → ObjectURL，避免虚拟列表反复解码 base64 */
const objectUrlCache = new Map<string, string>();

export function dataUrlToObjectUrl(key: string, dataUrl: string): string {
  const cached = objectUrlCache.get(key);
  if (cached) return cached;
  let url = dataUrl;
  try {
    const comma = dataUrl.indexOf(',');
    const meta = dataUrl.slice(5, comma);
    const isB64 = meta.endsWith(';base64');
    const mime = isB64 ? meta.slice(0, -7) : meta;
    const payload = dataUrl.slice(comma + 1);
    if (isB64) {
      const bin = atob(payload);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      url = URL.createObjectURL(new Blob([bytes], { type: mime || 'image/png' }));
    } else {
      url = URL.createObjectURL(new Blob([decodeURIComponent(payload)], { type: mime || 'image/svg+xml' }));
    }
  } catch {
    url = dataUrl;
  }
  objectUrlCache.set(key, url);
  return url;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

/** 极简 DOM 构建器 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number | boolean | null | undefined>,
  children?: (Node | string)[] | string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = String(v);
      else if (k === 'html') node.innerHTML = String(v);
      else if (k === 'text') node.textContent = String(v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  if (typeof children === 'string') node.textContent = children;
  else if (children) node.append(...children);
  return node;
}

export function $<T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(sel);
  if (!found) throw new Error(`元素未找到: ${sel}`);
  return found;
}

export function $$<T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] {
  return Array.from(root.querySelectorAll<T>(sel));
}
