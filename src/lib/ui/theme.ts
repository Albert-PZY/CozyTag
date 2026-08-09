/** 主题：亮 / 暗 / 跟随系统 + 8 色调色板，切换走轻量 data-theming 颜色过渡 */
import { store } from '../state';
import type { AccentColor, FontFamily, ThemeMode } from '../types';

const mql = window.matchMedia('(prefers-color-scheme: dark)');

/** 与 index.astro 里的首屏内联脚本共用，避免刷新白闪 */
const LS_KEY = 'cozytag.theme';

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  return mode === 'system' ? (mql.matches ? 'dark' : 'light') : mode;
}

/** 应用主题模式 + 主题色调到 <html> */
export function applyTheme(mode: ThemeMode): void {
  const resolved = resolveTheme(mode);
  document.documentElement.dataset.theme = resolved;
  applyAccent(store.settings.accent);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0f1012' : '#fafaf9');
  try {
    localStorage.setItem(LS_KEY, mode);
    localStorage.setItem('cozytag.accent', store.settings.accent);
  } catch {
    /* 隐私模式下 localStorage 可能不可用，忽略即可 */
  }
}

/** 十六进制颜色 → HSL 三元组字符串「H S% L%」，供 --bg-tint 光晕使用 */
function hexToHslTriple(hex: string): string {
  const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(hex.trim());
  if (!m) return '173 65% 41%';
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let hue = 0;
  let sat = 0;
  const d = max - min;
  if (d) {
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) hue = ((b - r) / d + 2) / 6;
    else hue = ((r - g) / d + 4) / 6;
  }
  return `${Math.round(hue * 360)} ${Math.round(sat * 100)}% ${Math.round(l * 100)}%`;
}

/** 单独应用主题色调（不触发主题切换动画）。custom 时把自定义色写入 CSS 变量 */
export function applyAccent(accent: AccentColor): void {
  const root = document.documentElement;
  root.dataset.accent = accent;
  if (accent === 'custom') {
    const hex = store.settings.customAccent || '#0d9488';
    root.style.setProperty('--accent-base', hex);
    root.style.setProperty('--bg-tint', hexToHslTriple(hex));
  } else {
    root.style.removeProperty('--accent-base');
    root.style.removeProperty('--bg-tint');
  }
}

/** 需要外部 CDN 字体文件的风格 → jsDelivr 样式表地址（国内可达，避免 Google Fonts 被墙） */
const FONT_CDN: Partial<Record<FontFamily, string>> = {
  song: 'https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5.2.5/chinese-simplified-400.css',
  kai: 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css',
};

const loadedFontCss = new Set<FontFamily>();
const loadedCustomUrls = new Set<string>();

/** 按需注入 CDN 字体样式表，仅在首次选中时加载，避免拖慢首屏 */
function ensureFontCss(font: FontFamily): void {
  const href = FONT_CDN[font];
  if (!href || loadedFontCss.has(font)) return;
  loadedFontCss.add(font);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

/** 注入用户自定义字体库样式表（去重加载），并把字体名写入 --font-custom 供 CSS 引用 */
function ensureCustomFont(): void {
  const url = store.settings.customFontUrl.trim();
  const name = store.settings.customFontName.trim();
  if (name) {
    document.documentElement.style.setProperty('--font-custom', /[\s,]/.test(name) ? `"${name}"` : name);
  } else {
    document.documentElement.style.removeProperty('--font-custom');
  }
  if (!url || loadedCustomUrls.has(url)) return;
  loadedCustomUrls.add(url);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

/** 应用字体风格到 <html>，由 _tokens.scss 中的 [data-font] 规则接管 --font-sans */
export function applyFont(font: FontFamily): void {
  ensureFontCss(font);
  if (font === 'custom') ensureCustomFont();
  document.documentElement.dataset.font = font;
  try {
    localStorage.setItem('cozytag.font', font);
  } catch {
    /* 隐私模式忽略 */
  }
}

/** 切换字体风格 */
export function setFont(font: FontFamily): void {
  applyFont(font);
  void store.patchSettings({ fontFamily: font });
}

/**
 * 主题切换动画：放弃 View Transition（对全页含背景图/毛玻璃做快照 crossfade，
 * 合成开销大、易卡顿），改用轻量 CSS 颜色过渡。
 * 切换瞬间给 <html> 打 data-theming 标记，让所有表面层短暂启用 color/background/border 过渡，
 * 过渡结束后移除标记，避免常驻 transition 拖累交互。
 */
let themingTimer = 0;
function withColorTransition(run: () => void): void {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) {
    run();
    return;
  }
  document.documentElement.dataset.theming = '';
  run();
  clearTimeout(themingTimer);
  themingTimer = window.setTimeout(() => {
    delete document.documentElement.dataset.theming;
  }, 320);
}

export function setTheme(mode: ThemeMode): void {
  withColorTransition(() => {
    applyTheme(mode);
    void store.patchSettings({ theme: mode });
  });
}

/** 切换主题色调：与主题切换一致的轻量颜色过渡 */
export function setAccent(accent: AccentColor): void {
  withColorTransition(() => {
    applyAccent(accent);
    void store.patchSettings({ accent });
  });
}

/** 循环切换：亮 → 暗 → 跟随系统 */
export function cycleTheme(): ThemeMode {
  const order: ThemeMode[] = ['light', 'dark', 'system'];
  const next = order[(order.indexOf(store.settings.theme) + 1) % order.length];
  setTheme(next);
  return next;
}

export function watchSystemTheme(): void {
  mql.addEventListener('change', () => {
    if (store.settings.theme === 'system') applyTheme('system');
  });
}
