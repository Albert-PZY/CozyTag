/** 顶栏：搜索 / 视图 / 排序 / 导入导出 / 主题 / 设置 */
import { on, store } from '../state';
import type { SortKey, ThemeMode, ViewMode } from '../types';
import { $, $$, debounce } from '../util';
import { openSettings } from './dialogs';
import { icon, type IconName } from './icons';
import { openMenu, type MenuEntry } from './menu';
import { cycleTheme, setTheme } from './theme';

const SORTS: Array<{ id: SortKey; label: string }> = [
  { id: 'added-desc', label: '添加时间 · 新 → 旧' },
  { id: 'added-asc', label: '添加时间 · 旧 → 新' },
  { id: 'title-asc', label: '标题 · A → Z' },
  { id: 'title-desc', label: '标题 · Z → A' },
  { id: 'host-asc', label: '站点域名' },
];

const THEMES: Array<{ id: ThemeMode; label: string; icon: IconName }> = [
  { id: 'light', label: '浅色', icon: 'sun' },
  { id: 'dark', label: '深色', icon: 'moon' },
  { id: 'system', label: '跟随系统', icon: 'monitor' },
];

export class Topbar {
  private readonly search: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly themeBtn: HTMLElement;

  constructor(root: HTMLElement) {
    this.search = $('.search', root);
    this.input = $<HTMLInputElement>('.search__input', root);
    this.themeBtn = $('[data-act="theme"]', root);

    /* 搜索：输入防抖 + 一键清空 */
    const apply = debounce(() => {
      store.setQuery(this.input.value);
    }, 90);
    this.input.addEventListener('input', () => {
      this.search.classList.toggle('is-filled', this.input.value.length > 0);
      apply();
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.input.value) {
        e.preventDefault();
        e.stopPropagation();
        this.clearSearch();
      }
    });
    $('.search__clear', root).addEventListener('click', () => this.clearSearch());

    /* 视图分段器 */
    for (const btn of $$<HTMLElement>('[data-view]', root)) {
      btn.addEventListener('click', () => store.setView(btn.dataset.view as ViewMode));
    }

    /* 其余动作 */
    for (const btn of $$<HTMLElement>('[data-act]', root)) {
      const act = btn.dataset.act!;
      btn.addEventListener('click', (e) => this.run(act, e.currentTarget as HTMLElement));
    }

    on('settings', () => this.sync());
    on('view', () => this.syncQuery());
    this.sync();
  }

  private run(act: string, source: HTMLElement): void {
    switch (act) {
      case 'sidebar':
        if (window.matchMedia('(max-width: 860px)').matches) {
          document.querySelector('.app')?.classList.toggle('is-drawer-open');
        } else {
          void store.patchSettings({ sidebarCollapsed: !store.settings.sidebarCollapsed });
        }
        break;
      case 'sort':
        this.sortMenu(source);
        break;
      case 'import':
        document.dispatchEvent(new CustomEvent('cozytag:import'));
        break;
      case 'export':
        document.dispatchEvent(new CustomEvent('cozytag:export'));
        break;
      case 'theme':
        cycleTheme();
        break;
      case 'palette':
        document.dispatchEvent(new CustomEvent('cozytag:palette'));
        break;
      case 'settings':
        void openSettings();
        break;
    }
  }

  private sortMenu(source: HTMLElement): void {
    const r = source.getBoundingClientRect();
    const entries: MenuEntry[] = [
      { label: '排序方式', heading: true },
      ...SORTS.map((s) => ({
        label: s.label,
        icon: (store.settings.sort === s.id ? 'check' : 'sort') as IconName,
        onClick: () => store.setSort(s.id),
      })),
      'sep',
      { label: '外观', heading: true },
      ...THEMES.map((t) => ({
        label: t.label,
        icon: (store.settings.theme === t.id ? 'check' : t.icon) as IconName,
        onClick: () => setTheme(t.id),
      })),
    ];
    openMenu(r.right, r.bottom + 6, entries, 210);
  }

  clearSearch(): void {
    if (!this.input.value) return;
    this.input.value = '';
    this.search.classList.remove('is-filled');
    store.setQuery('');
  }

  focusSearch(): void {
    this.input.focus();
    this.input.select();
  }

  private syncQuery(): void {
    if (this.input.value === store.query) return;
    this.input.value = store.query;
    this.search.classList.toggle('is-filled', store.query.length > 0);
  }

  private sync(): void {
    for (const btn of $$<HTMLElement>('[data-view]')) {
      btn.classList.toggle('is-active', btn.dataset.view === store.settings.view);
    }
    const theme = THEMES.find((t) => t.id === store.settings.theme) ?? THEMES[2];
    this.themeBtn.innerHTML = icon(theme.icon);
    this.themeBtn.title = `主题：${theme.label}（点击切换）`;
    document.querySelector('.app')?.classList.toggle('is-collapsed', store.settings.sidebarCollapsed);
  }
}
