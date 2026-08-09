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
  document.documentElement.dataset.accent = store.settings.accent;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0f1012' : '#fafaf9');
  try {
    localStorage.setItem(LS_KEY, mode);
    localStorage.setItem('cozytag.accent', store.settings.accent);
  } catch {
    /* 隐私模式下 localStorage 可能不可用，忽略即可 */
  }
}

/** 单独应用主题色调（不触发主题切换动画） */
export function applyAccent(accent: AccentColor): void {
  document.documentElement.dataset.accent = accent;
}

/** 需要外部 CDN 字体文件的风格 → jsDelivr 样式表地址（国内可达，避免 Google Fonts 被墙） */
const FONT_CDN: Partial<Record<FontFamily, string>> = {
  song: 'https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc@5.2.5/chinese-simplified-400.css',
  kai: 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css',
};

const loadedFontCss = new Set<FontFamily>();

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

/** 应用字体风格到 <html>，由 _tokens.scss 中的 [data-font] 规则接管 --font-sans */
export function applyFont(font: FontFamily): void {
  ensureFontCss(font);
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
