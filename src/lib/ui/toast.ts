/** 轻量通知：支持撤销动作 */
import { el } from '../util';
import { icon, type IconName } from './icons';

let host: HTMLElement | null = null;

function getHost(): HTMLElement {
  if (!host) {
    host = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(host);
  }
  return host;
}

export interface ToastOptions {
  kind?: 'ok' | 'error' | 'warn' | 'info';
  duration?: number;
  action?: { label: string; onClick: () => void };
}

const KIND_ICON: Record<string, IconName> = {
  ok: 'check',
  error: 'alert',
  warn: 'alert',
  info: 'info',
};

export function toast(message: string, opts: ToastOptions = {}): void {
  const kind = opts.kind ?? 'ok';
  const node = el('div', { class: `toast toast--${kind}` }, [
    el('span', { class: 'toast__icon', html: icon(KIND_ICON[kind] ?? 'info') }),
    el('span', { class: 'toast__text', text: message }),
  ]);
  if (opts.action) {
    const btn = el('button', { class: 'toast__action', type: 'button', text: opts.action.label });
    btn.addEventListener('click', () => {
      opts.action!.onClick();
      dismiss();
    });
    node.appendChild(btn);
  }
  getHost().appendChild(node);

  let timer = 0;
  const dismiss = () => {
    clearTimeout(timer);
    if (!node.isConnected) return;
    node.classList.add('is-out');
    node.addEventListener('animationend', () => node.remove(), { once: true });
    setTimeout(() => node.remove(), 400);
  };
  timer = window.setTimeout(dismiss, opts.duration ?? (opts.action ? 6500 : 3200));
  node.addEventListener('mouseenter', () => clearTimeout(timer));
  node.addEventListener('mouseleave', () => {
    timer = window.setTimeout(dismiss, 1600);
  });
}

let noticeHost: HTMLElement | null = null;

function getNoticeHost(): HTMLElement {
  if (!noticeHost || !noticeHost.isConnected) {
    noticeHost =
      document.getElementById('notice-host') ??
      (() => {
        const h = el('div', { class: 'notice-host', id: 'notice-host', 'aria-live': 'polite', 'aria-atomic': 'true' });
        document.body.appendChild(h);
        return h;
      })();
  }
  return noticeHost;
}

export interface NoticeOptions {
  kind?: 'ok' | 'error' | 'warn' | 'info';
  duration?: number;
}

/** 顶部中央横幅：用于关键操作的即时反馈 */
export function notice(message: string, opts: NoticeOptions = {}): void {
  const kind = opts.kind ?? 'ok';
  const node = el('div', { class: `notice notice--${kind}` }, [
    el('span', { class: 'notice__icon', html: icon(KIND_ICON[kind] ?? 'info') }),
    el('span', { class: 'notice__text', text: message }),
  ]);
  getNoticeHost().appendChild(node);
  requestAnimationFrame(() => node.classList.add('is-in'));

  const dismiss = () => {
    if (!node.isConnected) return;
    node.classList.remove('is-in');
    setTimeout(() => node.remove(), 260);
  };
  window.setTimeout(dismiss, opts.duration ?? 2600);
}
