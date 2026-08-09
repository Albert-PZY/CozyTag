/** 模态框：焦点陷阱 + ESC 关闭 + 出入场动画 */
import { el } from '../util';
import { icon } from './icons';

export interface ModalHandle {
  overlay: HTMLElement;
  body: HTMLElement;
  foot: HTMLElement;
  close: () => void;
  setTitle: (t: string, sub?: string) => void;
}

export interface ModalOptions {
  title: string;
  subtitle?: string;
  width?: number;
  className?: string;
  flush?: boolean;
  onClose?: () => void;
  closeOnBackdrop?: boolean;
}

const stack: ModalHandle[] = [];

export function isModalOpen(): boolean {
  return stack.length > 0;
}

export function openModal(opts: ModalOptions): ModalHandle {
  const titleEl = el('h2', { class: 'modal__title', text: opts.title });
  if (opts.subtitle) titleEl.appendChild(el('span', { class: 'modal__sub', text: opts.subtitle }));
  const closeBtn = el('button', { class: 'modal__close', type: 'button', 'aria-label': '关闭', html: icon('x') });
  const body = el('div', { class: `modal__body${opts.flush ? ' modal__body--flush' : ''}` });
  const foot = el('div', { class: 'modal__foot' });
  const modal = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, [
    el('header', { class: 'modal__head' }, [titleEl, closeBtn]),
    body,
    foot,
  ]);
  if (opts.width) modal.style.setProperty('--modal-w', `${opts.width}px`);
  const overlay = el('div', { class: `overlay${opts.className ? ' ' + opts.className : ''}` }, [modal]);

  const prevFocus = document.activeElement as HTMLElement | null;

  const handle: ModalHandle = {
    overlay,
    body,
    foot,
    close,
    setTitle(t, sub) {
      titleEl.textContent = t;
      if (sub) titleEl.appendChild(el('span', { class: 'modal__sub', text: sub }));
    },
  };

  function close(): void {
    const i = stack.indexOf(handle);
    if (i === -1) return;
    stack.splice(i, 1);
    overlay.classList.add('is-closing');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => {
      overlay.remove();
      if (!stack.length) document.body.style.removeProperty('pointer-events');
      prevFocus?.focus?.();
    }, 200);
    opts.onClose?.();
  }

  function onKey(e: KeyboardEvent): void {
    if (stack[stack.length - 1] !== handle) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      const focusables = modal.querySelectorAll<HTMLElement>(
        'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])',
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  closeBtn.addEventListener('click', close);
  if (opts.closeOnBackdrop !== false) {
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close();
    });
  }
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(overlay);
  stack.push(handle);

  requestAnimationFrame(() => {
    const auto = modal.querySelector<HTMLElement>('[data-autofocus]') ?? closeBtn;
    auto.focus();
  });

  return handle;
}

/** 确认对话框 */
export function confirmDialog(opts: {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  extra?: HTMLElement;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const m = openModal({
      title: opts.title,
      width: 420,
      onClose: () => {
        if (!settled) resolve(false);
      },
    });
    m.body.appendChild(el('p', { class: 'field__hint', text: opts.message }));
    if (opts.extra) m.body.appendChild(opts.extra);

    const cancel = el('button', { class: 'btn', type: 'button', text: opts.cancelText ?? '取消' });
    const ok = el('button', {
      class: `btn ${opts.danger ? 'btn--primary' : 'btn--primary'}`,
      type: 'button',
      text: opts.confirmText ?? '确认',
      'data-autofocus': 'true',
    });
    if (opts.danger) ok.style.background = 'var(--danger)';
    cancel.addEventListener('click', () => m.close());
    ok.addEventListener('click', () => {
      settled = true;
      resolve(true);
      m.close();
    });
    m.foot.append(el('div', { class: 'spacer' }), cancel, ok);
  });
}
