/** 命令面板：Ctrl/⌘ + K —— 命令、分类跳转与书签直达三合一 */
import { score, store, tokenize } from '../state';
import type { Bookmark } from '../types';
import { el } from '../util';
import { editBookmark, openSettings } from './dialogs';
import { icon, type IconName } from './icons';
import { isModalOpen, openModal } from './modal';
import { cycleTheme } from './theme';

interface Row {
  icon: IconName;
  title: string;
  hint?: string;
  run: () => void;
}

function commands(close: () => void): Row[] {
  const go = (fn: () => void) => () => {
    close();
    fn();
  };
  return [
    { icon: 'upload', title: '导入书签文件…', hint: '命令', run: go(() => document.dispatchEvent(new CustomEvent('cozytag:import'))) },
    { icon: 'download', title: '导出书签…', hint: '命令', run: go(() => document.dispatchEvent(new CustomEvent('cozytag:export'))) },
    { icon: 'plus', title: '新增书签', hint: '命令', run: go(() => editBookmark()) },
    { icon: 'sun', title: '切换主题', hint: '命令', run: go(() => cycleTheme()) },
    { icon: 'grid', title: '切换到卡片视图', hint: '视图', run: go(() => store.setView('grid')) },
    { icon: 'rows', title: '切换到列表视图', hint: '视图', run: go(() => store.setView('list')) },
    { icon: 'list', title: '切换到紧凑视图', hint: '视图', run: go(() => store.setView('compact')) },
    { icon: 'star', title: '只看星标', hint: '视图', run: go(() => store.setScope({ kind: 'smart', value: 'favorite' })) },
    { icon: 'clock', title: '最近添加', hint: '视图', run: go(() => store.setScope({ kind: 'smart', value: 'recent' })) },
    { icon: 'inbox', title: '未分类', hint: '视图', run: go(() => store.setScope({ kind: 'smart', value: 'unsorted' })) },
    { icon: 'bookmark', title: '全部书签', hint: '视图', run: go(() => store.setScope({ kind: 'smart', value: 'all' })) },
    { icon: 'settings', title: '打开设置', hint: '命令', run: go(() => void openSettings()) },
  ];
}

export function openPalette(): void {
  if (isModalOpen()) return;

  const m = openModal({ title: '快速跳转', subtitle: '命令 · 分类 · 书签', width: 560, className: 'palette', flush: true });
  m.foot.remove();

  const input = el('input', {
    class: 'palette__input',
    type: 'text',
    placeholder: '输入关键词，回车执行…',
    'data-autofocus': 'true',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const list = el('div', { class: 'palette__list scroll' });
  m.body.append(input, list);

  const cmds = commands(() => m.close());
  let rows: Row[] = [];
  let active = 0;

  const folderRows = (q: string): Row[] => {
    const out: Row[] = [];
    const walk = (parentId: string | null, prefix: string) => {
      for (const f of store.childFolders(parentId)) {
        const path = prefix ? `${prefix} / ${f.name}` : f.name;
        if (!q || path.toLowerCase().includes(q)) {
          out.push({
            icon: 'folder',
            title: path,
            hint: '分类',
            run: () => {
              m.close();
              store.setScope({ kind: 'folder', value: f.id });
            },
          });
        }
        walk(f.id, path);
      }
    };
    walk(null, '');
    return out.slice(0, 6);
  };

  const bookmarkRows = (q: string): Row[] => {
    if (!q) return [];
    const tokens = tokenize(q);
    const hits: Array<[Bookmark, number]> = [];
    for (const b of store.bookmarks.values()) {
      const s = score(b, tokens);
      if (s > 0) hits.push([b, s]);
    }
    hits.sort((a, b) => b[1] - a[1]);
    return hits.slice(0, 8).map(([b]) => ({
      icon: 'link' as IconName,
      title: b.title,
      hint: b.host,
      run: () => {
        m.close();
        if (store.settings.openInNewTab) window.open(b.url, '_blank', 'noopener,noreferrer');
        else location.href = b.url;
      },
    }));
  };

  const paint = (): void => {
    const q = input.value.trim().toLowerCase();
    rows = [
      ...cmds.filter((c) => !q || c.title.toLowerCase().includes(q)).slice(0, q ? 4 : 12),
      ...folderRows(q),
      ...bookmarkRows(q),
    ];
    active = 0;
    list.replaceChildren();
    if (!rows.length) {
      list.appendChild(el('p', { class: 'field__hint', style: 'padding:14px 16px', text: '没有匹配项' }));
      return;
    }
    const frag = document.createDocumentFragment();
    rows.forEach((r, i) => {
      const b = el('button', { class: `palette__item${i === 0 ? ' is-active' : ''}`, type: 'button' });
      b.insertAdjacentHTML('beforeend', icon(r.icon));
      b.appendChild(el('span', { class: 't', text: r.title }));
      if (r.hint) b.appendChild(el('span', { class: 's', text: r.hint }));
      b.addEventListener('click', () => r.run());
      b.addEventListener('mousemove', () => setActive(i));
      frag.appendChild(b);
    });
    list.appendChild(frag);
  };

  const setActive = (i: number): void => {
    if (i === active || !rows.length) return;
    list.children[active]?.classList.remove('is-active');
    active = (i + rows.length) % rows.length;
    const node = list.children[active] as HTMLElement | undefined;
    node?.classList.add('is-active');
    node?.scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('input', paint);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(active - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      rows[active]?.run();
    }
  });

  paint();
}
