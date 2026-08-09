/** 应用入口：装配各视图、绑定全局事件与快捷键 */
import { on, store } from './state';
import type { BackgroundConfig } from './types';
import { $ } from './util';
import { Crumbs } from './ui/crumbs';
import { editBookmark } from './ui/dialogs';
import { openExportDialog } from './ui/exporter';
import { openImportDialog } from './ui/importer';
import { ListView } from './ui/listview';
import { isModalOpen } from './ui/modal';
import { openPalette } from './ui/palette';
import { SelBar } from './ui/selbar';
import { Sidebar } from './ui/sidebar';
import { applyAccent, applyFont, applyTheme, watchSystemTheme } from './ui/theme';
import { toast, notice } from './ui/toast';
import { Topbar } from './ui/topbar';

async function boot(): Promise<void> {
  const app = $('.app');

  try {
    await store.load();
  } catch (err) {
    console.error(err);
    toast('本地数据库打开失败，可能处于隐私模式', { kind: 'error', duration: 6000 });
  }

  applyTheme(store.settings.theme);
  applyFont(store.settings.fontFamily);
  watchSystemTheme();
  app.classList.toggle('is-collapsed', store.settings.sidebarCollapsed);
  applySidebarWidth(store.settings.sidebarWidth);
  applyEditMode(store.settings.editMode);
  applyBackground(store.background);

  new Sidebar($('#sidebar'));
  const list = new ListView($('#scroller'), $('#canvas'), $('#empty'));
  const topbar = new Topbar($('.topbar'));
  new Crumbs($('#crumbs'));
  new SelBar($('#selbar'));

  bindFooter();
  bindActions();
  bindShortcuts(list, topbar);
  bindFileDrop();
  bindSidebarResizer();
  bindTopbarAutohide();
  bindBackTop();
  bindScrollProgress();

  /* 监听背景变化 */
  on('background', () => applyBackground(store.background));

  const bootEl = document.getElementById('boot');
  if (bootEl) {
    bootEl.hidden = true;
    setTimeout(() => bootEl.remove(), 500);
  }
}

/* ------------------------------ 侧栏统计 ------------------------------ */

function bindFooter(): void {
  const foot = document.getElementById('sidebar-foot');
  if (!foot) return;
  const paint = () => {
    foot.replaceChildren();
    foot.append(
      Object.assign(document.createElement('span'), { textContent: `${store.bookmarks.size} 书签` }),
      Object.assign(document.createElement('span'), { textContent: `${store.folders.size} 分类` }),
    );
  };
  on('data', paint);
  paint();
}

/* ------------------------------ 按钮动作 ------------------------------ */

function bindActions(): void {
  document.getElementById('btn-new')?.addEventListener('click', () => editBookmark());
  document.getElementById('btn-edit')?.addEventListener('click', () => {
    void store.patchSettings({ editMode: !store.settings.editMode });
  });
  document.getElementById('btn-select')?.addEventListener('click', () => {
    if (store.selection.size >= store.visible.length && store.visible.length) store.clearSelection();
    else store.selectAllVisible();
  });
  document.querySelector('.sidebar__scrim')?.addEventListener('click', () => {
    document.querySelector('.app')?.classList.remove('is-drawer-open');
  });

  document.addEventListener('cozytag:import', () => openImportDialog());
  document.addEventListener('cozytag:export', (e) => {
    const detail = (e as CustomEvent<unknown>).detail;
    const folderId = typeof detail === 'string' && store.folders.has(detail) ? detail : undefined;
    openExportDialog(folderId);
  });
  document.addEventListener('cozytag:palette', () => openPalette());

  on('settings', () => {
    const app = document.querySelector('.app');
    app?.classList.toggle('is-collapsed', store.settings.sidebarCollapsed);
    applySidebarWidth(store.settings.sidebarWidth);
    applyEditMode(store.settings.editMode);
    applyAccent(store.settings.accent);
    applyFont(store.settings.fontFamily);
  });
}

/* ------------------------------ 快捷键 ------------------------------ */

function isTyping(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null;
  if (!node) return false;
  const tag = node.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable;
}

function bindShortcuts(list: ListView, topbar: Topbar): void {
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const typing = isTyping(e.target);

    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
      return;
    }
    if (isModalOpen()) return;

    if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      topbar.focusSearch();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      void store.undo().then((label) => toast(label ? `已撤销：${label}` : '没有可撤销的操作'));
      return;
    }
    if (mod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      openImportDialog();
      return;
    }
    if (mod && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      openExportDialog();
      return;
    }

    if (e.key === 'Escape') {
      if (store.selection.size) store.clearSelection();
      else topbar.clearSearch();
      return;
    }

    if (typing) return;

    if (e.key === '/') {
      e.preventDefault();
      topbar.focusSearch();
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      store.selectAllVisible();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && store.selection.size) {
      e.preventDefault();
      const ids = [...store.selection];
      if (store.scope.kind === 'trash') {
        void store.purgeBookmarks(ids).then((n) => notice(`已彻底删除 ${n} 条书签`, { kind: 'warn' }));
        return;
      }
      void store.deleteBookmarks(ids).then(() => {
        notice(`已将 ${ids.length} 条书签移入回收站`, { kind: 'ok' });
        toast(`已删除 ${ids.length} 条书签`, { action: { label: '撤销', onClick: () => void store.undo() } });
      });
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list.moveCursor(1, true);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      list.moveCursor(-1, true);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      list.moveCursor(1, false);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      list.moveCursor(-1, false);
    }
  });
}

/* ------------------------------ 拖入文件即导入 ------------------------------ */

function bindFileDrop(): void {
  let depth = 0;
  const veil = document.getElementById('dropveil');
  const show = (visible: boolean) => veil?.classList.toggle('is-on', visible);

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    depth++;
    show(true);
  });
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) show(false);
  });
  window.addEventListener('drop', (e) => {
    depth = 0;
    show(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    if (!/\.html?$/i.test(file.name)) {
      toast('请拖入 Chrome 导出的 .html 书签文件', { kind: 'warn' });
      return;
    }
    if (isModalOpen()) return;
    openImportDialog(file);
  });
}

/* ------------------------------ 背景层与编辑模式 ------------------------------ */

/** 应用编辑模式：卡片常驻操作按钮，点击为选中而非跳转 */
function applyEditMode(on: boolean): void {
  document.querySelector('.app')?.classList.toggle('is-editing', on);
  document.getElementById('btn-edit')?.classList.toggle('is-active', on);
}

/** 应用侧栏宽度：0 表示用默认值，否则用持久化值 */
function applySidebarWidth(width: number): void {
  if (width > 0) {
    document.documentElement.style.setProperty('--sidebar-w', `${width}px`);
  } else {
    document.documentElement.style.removeProperty('--sidebar-w');
  }
}

/** 侧栏拖拽调整宽度：实时改 --sidebar-w，松手时持久化 */
function bindSidebarResizer(): void {
  const handle = document.getElementById('sidebar-resizer');
  if (!handle) return;
  const MIN = 200;
  const MAX = 380;
  let dragging = false;
  let startX = 0;
  let startW = 0;

  handle.addEventListener('pointerdown', (e) => {
    if (store.settings.sidebarCollapsed) return;
    dragging = true;
    startX = e.clientX;
    const cur = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim();
    startW = parseFloat(cur) || 232;
    handle.classList.add('is-dragging');
    document.querySelector('.app')?.classList.add('is-resizing');
    handle.setPointerCapture(e.pointerId);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const w = Math.max(MIN, Math.min(MAX, startW + (e.clientX - startX)));
    document.documentElement.style.setProperty('--sidebar-w', `${w}px`);
  });

  const finish = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('is-dragging');
    document.querySelector('.app')?.classList.remove('is-resizing');
    handle.releasePointerCapture(e.pointerId);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    const cur = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim();
    const w = parseFloat(cur) || 0;
    if (w > 0) void store.patchSettings({ sidebarWidth: w });
  };
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);
}

/**
 * 顶栏下滑自动隐藏、上滑恢复。
 * 监听主滚动容器，用 rAF 节流；累计滚动超阈值才切换，避免抖动误触。
 */
function bindTopbarAutohide(): void {
  const scroller = document.getElementById('scroller');
  const app = document.querySelector('.app');
  if (!scroller || !app) return;

  let lastY = 0;
  let acc = 0;
  let hidden = false;
  let ticking = false;
  const THRESHOLD = 48;

  const update = () => {
    ticking = false;
    const y = scroller.scrollTop;
    const dy = y - lastY;
    lastY = y;

    // 顶部附近始终显示
    if (y < 60) {
      acc = 0;
      if (hidden) {
        hidden = false;
        app.classList.remove('is-topbar-hidden');
      }
      return;
    }
    // 方向变化时重置累计
    if ((dy > 0 && acc < 0) || (dy < 0 && acc > 0)) acc = 0;
    acc += dy;

    if (acc > THRESHOLD && !hidden) {
      hidden = true;
      app.classList.add('is-topbar-hidden');
    } else if (acc < -THRESHOLD && hidden) {
      hidden = false;
      app.classList.remove('is-topbar-hidden');
    }
  };

  scroller.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
}

/**
 * 回到顶部按钮：滚动超过阈值时于左下角浮现，点击平滑回顶。
 * 复用主滚动容器的 scroll 事件，用 rAF 节流，仅在跨越阈值时切换 class，避免每帧写 DOM。
 */
/** 顶部滚动进度条：随主滚动区域更新宽度百分比 */
function bindScrollProgress(): void {
  const scroller = document.getElementById('scroller');
  const bar = document.querySelector('.scrollprog__bar') as HTMLElement | null;
  if (!scroller || !bar) return;

  let ticking = false;

  const update = () => {
    ticking = false;
    const sh = scroller.scrollHeight - scroller.clientHeight;
    const pct = sh > 0 ? (scroller.scrollTop / sh) * 100 : 0;
    bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
  };

  scroller.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
}

/** 回到顶部按钮：滚动超阈值后左下角浮现，点击平滑返顶 */
function bindBackTop(): void {
  const scroller = document.getElementById('scroller');
  const btn = document.getElementById('backtop');
  if (!scroller || !btn) return;

  const THRESHOLD = 600;
  let shown = false;
  let ticking = false;

  const update = () => {
    ticking = false;
    const next = scroller.scrollTop > THRESHOLD;
    if (next !== shown) {
      shown = next;
      btn.classList.toggle('is-shown', shown);
    }
  };

  scroller.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );

  btn.addEventListener('click', () => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  });
}

/**
 * 播放背景视频并按用户设定的音量输出声音。
 * 浏览器默认禁止带声音的视频自动播放，只有用户与页面交互后才允许。
 * 因此先尝试带声播放，被拦截时回退为静音自动播放，并在首次用户交互后自动恢复音量。
 */
function playBackgroundVideo(v: HTMLVideoElement, volume: number): void {
  const vol = Math.max(0, Math.min(1, volume / 100));
  v.volume = vol;
  const wantSound = vol > 0;
  v.muted = !wantSound;
  const tryPlay = () => v.play().catch(() => undefined);
  void v.play().catch(() => {
    if (!wantSound) return;
    v.muted = true;
    void tryPlay();
    const unmute = () => {
      v.muted = false;
      v.volume = vol;
      void tryPlay();
      window.removeEventListener('pointerdown', unmute);
      window.removeEventListener('keydown', unmute);
    };
    window.addEventListener('pointerdown', unmute, { once: true });
    window.addEventListener('keydown', unmute, { once: true });
  });
}

/** 应用自定义背景：图 / GIF / 视频到 .bg-layer，统一自适应覆盖 */
function applyBackground(bg: BackgroundConfig): void {
  const layer = document.getElementById('bg-layer');
  if (!layer) return;
  const body = document.body;
  // 背景图自身不透明度
  layer.style.setProperty('--bg-opacity', bg.enabled && bg.src ? String(bg.opacity / 100) : '0');
  // 页面内容层不透明度：让顶栏/侧栏/卡片等表面层半透明，背景透出
  const pageOpacity = bg.enabled && bg.src ? bg.pageOpacity / 100 : 1;
  document.documentElement.style.setProperty('--page-opacity', String(pageOpacity));
  // 模态框不透明度：独立于页面，保底 0.5，避免设置弹窗过透看不清
  document.documentElement.style.setProperty('--modal-opacity', String(Math.max(0.5, pageOpacity)));

  if (!bg.enabled || !bg.src) {
    body.classList.remove('has-bg');
    layer.replaceChildren();
    layer.style.backgroundImage = '';
    return;
  }
  body.classList.add('has-bg');

  if (bg.mime.startsWith('video/')) {
    // 视频用 <video> 元素 autoplay loop，音量由用户设置控制
    let v = layer.querySelector('video');
    if (!v) {
      layer.replaceChildren();
      v = document.createElement('video');
      v.autoplay = true;
      v.loop = true;
      v.setAttribute('playsinline', '');
      layer.appendChild(v);
    }
    if (v.src !== bg.src) v.src = bg.src;
    playBackgroundVideo(v, bg.volume);
    layer.style.backgroundImage = '';
  } else {
    // 图 / GIF 用 background-image，统一 cover 覆盖
    layer.replaceChildren();
    layer.style.backgroundImage = `url("${bg.src}")`;
  }
  // 统一 cover 覆盖 + 可拖动调整展示区域
  layer.style.backgroundSize = 'cover';
  layer.style.backgroundRepeat = 'no-repeat';
  layer.style.backgroundPosition = `${bg.posX}% ${bg.posY}%`;
}

void boot();
