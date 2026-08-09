/** 上下文菜单：自动翻转避免溢出视口 */
import { el } from '../util';
import { icon, type IconName } from './icons';

export interface MenuItem {
  label: string;
  icon?: IconName;
  kbd?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  children?: MenuItem[];
}

export type MenuEntry = MenuItem | 'sep' | { label: string; heading: true };

let current: HTMLElement | null = null;

export function closeMenu(): void {
  current?.remove();
  current = null;
}

export function openMenu(x: number, y: number, entries: readonly MenuEntry[], minWidth = 176): void {
  closeMenu();
  const menu = el('div', { class: 'menu', role: 'menu' });
  menu.style.minWidth = `${minWidth}px`;

  for (const entry of entries) {
    if (entry === 'sep') {
      menu.appendChild(el('div', { class: 'menu__sep' }));
      continue;
    }
    if ('heading' in entry) {
      menu.appendChild(el('div', { class: 'menu__label', text: entry.label }));
      continue;
    }
    const btn = el('button', {
      class: `menu__item${entry.danger ? ' menu__item--danger' : ''}`,
      type: 'button',
      role: 'menuitem',
      disabled: entry.disabled ?? false,
    });
    if (entry.icon) btn.insertAdjacentHTML('beforeend', icon(entry.icon));
    btn.appendChild(el('span', { text: entry.label }));
    if (entry.kbd) btn.appendChild(el('kbd', { text: entry.kbd }));
    if (!entry.disabled) {
      btn.addEventListener('click', () => {
        closeMenu();
        entry.onClick?.();
      });
    }
    menu.appendChild(btn);
  }

  menu.style.visibility = 'hidden';
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const px = Math.min(x, window.innerWidth - rect.width - 8);
  const py = y + rect.height > window.innerHeight - 8 ? Math.max(8, y - rect.height) : y;
  menu.style.left = `${Math.max(8, px)}px`;
  menu.style.top = `${py}px`;
  menu.style.visibility = '';
  current = menu;

  const dismiss = (e: Event) => {
    if (e instanceof MouseEvent && menu.contains(e.target as Node)) return;
    closeMenu();
    off();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeMenu();
      off();
    }
  };
  const off = () => {
    document.removeEventListener('mousedown', dismiss, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', dismiss);
    window.removeEventListener('blur', dismiss);
  };
  setTimeout(() => {
    document.addEventListener('mousedown', dismiss, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
  }, 0);
}
