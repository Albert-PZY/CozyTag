/** 各类轻对话框：新建/编辑分类、编辑书签、选择目标分类、设置 */
import { estimateUsage } from '../db';
import { store } from '../state';
import { DEFAULT_BACKGROUND } from '../types';
import type { AccentColor, Bookmark, FontFamily } from '../types';
import { el, formatBytes, formatDate, hostOf } from '../util';
import { icon } from './icons';
import { confirmDialog, openModal } from './modal';
import { setAccent, setFont } from './theme';
import { toast } from './toast';

const EMOJI = ['', '📁', '⭐', '🧭', '🛠️', '📚', '🎨', '🧪', '💡', '🎧', '🎮', '🧠', '💼', '🌐', '🔒', '📈'];

export interface FolderDraft {
  name: string;
  emoji: string;
}

/** 新建 / 重命名分类 */
export function promptFolder(title: string, initial = '', initialEmoji = ''): Promise<FolderDraft | null> {
  return new Promise((resolve) => {
    let settled = false;
    const m = openModal({
      title,
      width: 400,
      onClose: () => {
        if (!settled) resolve(null);
      },
    });
    const input = el('input', {
      class: 'input',
      type: 'text',
      value: initial,
      placeholder: '分类名称',
      maxlength: '60',
      'data-autofocus': 'true',
    });
    let emoji = initialEmoji;
    const picker = el('div', { class: 'emoji-row' });
    picker.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px';
    for (const e of EMOJI) {
      const b = el('button', { class: 'btn btn--sm btn--icon', type: 'button', text: e || '∅', title: e || '无图标' });
      if (e === emoji) b.classList.add('btn--outline');
      b.addEventListener('click', () => {
        emoji = e;
        for (const child of picker.children) child.classList.remove('btn--outline');
        b.classList.add('btn--outline');
      });
      picker.appendChild(b);
    }
    m.body.append(
      el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '名称' }), input]),
      el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '图标（可选）' }), picker]),
    );
    const submit = () => {
      const name = input.value.trim();
      if (!name) {
        input.focus();
        return;
      }
      settled = true;
      resolve({ name, emoji });
      m.close();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    const cancel = el('button', { class: 'btn', type: 'button', text: '取消' });
    cancel.addEventListener('click', () => m.close());
    const ok = el('button', { class: 'btn btn--primary', type: 'button', text: '确定' });
    ok.addEventListener('click', submit);
    m.foot.append(el('div', { class: 'spacer' }), cancel, ok);
    setTimeout(() => input.select(), 30);
  });
}

/** 目标分类选择器（带搜索的扁平路径列表） */
export function pickFolder(title = '移动到分类'): Promise<{ folderId: string | null } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const m = openModal({
      title,
      width: 440,
      onClose: () => {
        if (!settled) resolve(null);
      },
    });
    const search = el('input', { class: 'input', type: 'search', placeholder: '搜索分类…', 'data-autofocus': 'true' });
    const list = el('div', { class: 'scroll' });
    list.style.cssText = 'max-height:46vh;overflow:auto;display:flex;flex-direction:column;gap:2px';

    type Row = { id: string | null; path: string };
    const rows: Row[] = [{ id: null, path: '未分类（根目录）' }];
    const walk = (parentId: string | null, prefix: string) => {
      for (const f of store.childFolders(parentId)) {
        const path = prefix ? `${prefix} / ${f.name}` : f.name;
        rows.push({ id: f.id, path });
        walk(f.id, path);
      }
    };
    walk(null, '');

    const paint = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren();
      const hits = q ? rows.filter((r) => r.path.toLowerCase().includes(q)) : rows;
      if (!hits.length) {
        list.appendChild(el('p', { class: 'field__hint', text: '没有匹配的分类' }));
        return;
      }
      for (const r of hits) {
        const b = el('button', { class: 'palette__item', type: 'button' });
        b.insertAdjacentHTML('beforeend', icon(r.id === null ? 'inbox' : 'folder'));
        b.appendChild(el('span', { class: 't', text: r.path }));
        b.addEventListener('click', () => {
          settled = true;
          resolve({ folderId: r.id });
          m.close();
        });
        list.appendChild(b);
      }
    };
    search.addEventListener('input', paint);
    paint();

    const create = el('button', { class: 'btn', type: 'button', html: icon('folderPlus') });
    create.appendChild(el('span', { text: '新建分类' }));
    create.addEventListener('click', async () => {
      const draft = await promptFolder('新建分类', search.value.trim());
      if (!draft) return;
      const f = await store.createFolder(draft.name, null, draft.emoji || undefined);
      settled = true;
      resolve({ folderId: f.id });
      m.close();
    });

    m.body.append(search, list);
    m.foot.append(create, el('div', { class: 'spacer' }));
  });
}

/** 新增 / 编辑书签 */
export function editBookmark(bookmark?: Bookmark): void {
  const isNew = !bookmark;
  const m = openModal({ title: isNew ? '新增书签' : '编辑书签', width: 480 });

  const title = el('input', { class: 'input', type: 'text', value: bookmark?.title ?? '', placeholder: '标题' });
  const url = el('input', {
    class: 'input',
    type: 'url',
    value: bookmark?.url ?? '',
    placeholder: 'https://example.com',
    'data-autofocus': isNew ? 'true' : null,
  });
  const tags = el('input', {
    class: 'input',
    type: 'text',
    value: bookmark?.tags.join(', ') ?? '',
    placeholder: '标签，用逗号分隔',
  });
  const note = el('textarea', { class: 'textarea', placeholder: '备注' });
  note.value = bookmark?.note ?? '';

  const folderRow = el('div', { class: 'rowline' });
  let folderId: string | null = bookmark?.folderId ?? (store.scope.kind === 'folder' ? store.scope.value : null);
  const folderLabel = el('div', { class: 'rowline__desc' });
  const paintFolder = () => {
    const path = folderId ? store.folderPath(folderId).map((f) => f.name).join(' / ') : '未分类';
    folderLabel.textContent = path;
  };
  paintFolder();
  const changeFolder = el('button', { class: 'btn btn--sm btn--outline', type: 'button', text: '更改' });
  changeFolder.addEventListener('click', async () => {
    const r = await pickFolder();
    if (r) {
      folderId = r.folderId;
      paintFolder();
    }
  });
  folderRow.append(
    el('div', { class: 'rowline__main' }, [el('div', { class: 'rowline__title', text: '所属分类' }), folderLabel]),
    changeFolder,
  );

  m.body.append(
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '网址' }), url]),
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '标题' }), title]),
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '标签' }), tags]),
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '备注' }), note]),
    folderRow,
  );

  if (bookmark) {
    m.body.appendChild(
      el('p', {
        class: 'field__hint',
        text: `添加于 ${formatDate(bookmark.addDate)} · 更新于 ${formatDate(bookmark.lastModified)}`,
      }),
    );
  }

  const cancel = el('button', { class: 'btn', type: 'button', text: '取消' });
  cancel.addEventListener('click', () => m.close());
  const save = el('button', { class: 'btn btn--primary', type: 'button', text: '保存' });
  save.addEventListener('click', async () => {
    const u = url.value.trim();
    if (!u) {
      url.focus();
      toast('请输入网址', { kind: 'warn' });
      return;
    }
    const normalized = /^[a-z][\w+.-]*:/i.test(u) ? u : `https://${u}`;
    const tagList = tags.value
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (isNew) {
      await store.addBookmark({
        title: title.value.trim() || hostOf(normalized),
        url: normalized,
        folderId,
        tags: tagList,
        note: note.value.trim(),
      });
      toast('书签已添加');
    } else {
      await store.updateBookmark(bookmark!.id, {
        title: title.value.trim() || hostOf(normalized),
        url: normalized,
        folderId,
        tags: tagList,
        note: note.value.trim(),
      });
      toast('已保存');
    }
    m.close();
  });
  m.foot.append(el('div', { class: 'spacer' }), cancel, save);
}

/** 设置面板：统计 / 偏好 / 主题色调 / 自定义背景 / 存储 / 危险区 */
const ACCENTS: Array<{ id: AccentColor; label: string; color: string }> = [
  { id: 'teal', label: '玉青', color: '#0d9488' },
  { id: 'violet', label: '紫', color: '#7c3aed' },
  { id: 'blue', label: '蓝', color: '#2563eb' },
  { id: 'rose', label: '玫瑰', color: '#e11d68' },
  { id: 'amber', label: '琥珀', color: '#d97706' },
  { id: 'emerald', label: '翠绿', color: '#059669' },
  { id: 'orange', label: '橙', color: '#ea580c' },
  { id: 'slate', label: '石板', color: '#475569' },
];

export async function openSettings(): Promise<void> {
  const m = openModal({ title: '设置', width: 520 });

  const stats = el('div', { class: 'statgrid' });
  const hosts = new Set<string>();
  for (const b of store.bookmarks.values()) if (b.host) hosts.add(b.host);
  const items: Array<[string, string]> = [
    [String(store.bookmarks.size), '书签'],
    [String(store.folders.size), '分类'],
    [String(hosts.size), '站点'],
    [String(store.iconData.size), '图标'],
  ];
  for (const [n, label] of items) {
    stats.appendChild(el('div', { class: 'stat' }, [el('div', { class: 'stat__num', text: n }), el('div', { class: 'stat__label', text: label })]));
  }
  m.body.appendChild(stats);

  /* 偏好开关工厂 */
  const toggle = (label: string, desc: string, value: boolean, onChange: (v: boolean) => void) => {
    const sw = el('div', { class: `switch${value ? ' is-on' : ''}`, role: 'switch', tabindex: '0', 'aria-checked': String(value) });
    const main = el('div', { class: 'rowline__main' }, [
      el('div', { class: 'rowline__title', text: label }),
    ]);
    if (desc) main.appendChild(el('div', { class: 'rowline__desc', text: desc }));
    const row = el('div', { class: 'rowline' }, [main, sw]);
    let cur = value;
    const flip = () => {
      cur = !cur;
      sw.classList.toggle('is-on', cur);
      sw.setAttribute('aria-checked', String(cur));
      onChange(cur);
    };
    sw.addEventListener('click', flip);
    sw.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        flip();
      }
    });
    return row;
  };

  /* 偏好：编辑模式 / 打开方式 / 图标 */
  const prefBox = el('div');
  prefBox.append(
    toggle('编辑模式', '卡片常驻操作按钮，点击为选中', store.settings.editMode, (v) => void store.patchSettings({ editMode: v })),
    toggle('在新标签页打开', '', store.settings.openInNewTab, (v) => void store.patchSettings({ openInNewTab: v })),
    toggle('显示站点图标', '关闭则用字母头像', store.settings.showIcons, (v) => {
      void store.patchSettings({ showIcons: v });
      document.dispatchEvent(new CustomEvent('cozytag:relayout'));
    }),
  );
  m.body.appendChild(prefBox);

  /* 主题色调调色板 */
  const swatchField = el('div', { class: 'field' });
  swatchField.appendChild(el('label', { class: 'field__label', text: '主题色调' }));
  const grid = el('div', { class: 'swatch-grid' });

  /* 自定义取色按钮：内嵌原生取色器，选中即用作主题色 */
  const customSwatch = el('button', {
    class: `swatch swatch--custom${store.settings.accent === 'custom' ? ' is-active' : ''}`,
    type: 'button',
    title: '自定义颜色',
  });
  const colorInput = el('input', { class: 'swatch__picker', type: 'color', value: store.settings.customAccent || '#0d9488' });
  customSwatch.style.setProperty('--swatch-color', store.settings.customAccent || '#0d9488');
  customSwatch.appendChild(colorInput);

  const markActive = (active: HTMLElement) => {
    for (const c of grid.children) c.classList.remove('is-active');
    active.classList.add('is-active');
  };

  for (const a of ACCENTS) {
    const s = el('button', { class: `swatch${store.settings.accent === a.id ? ' is-active' : ''}`, type: 'button', title: a.label });
    s.style.setProperty('--swatch-color', a.color);
    s.addEventListener('click', () => {
      setAccent(a.id);
      markActive(s);
    });
    grid.appendChild(s);
  }
  /* 点击自定义块唤起取色器；选色时实时预览并持久化 */
  customSwatch.addEventListener('click', () => colorInput.click());
  colorInput.addEventListener('click', (e) => e.stopPropagation());
  colorInput.addEventListener('input', () => {
    const hex = colorInput.value;
    customSwatch.style.setProperty('--swatch-color', hex);
    void store.patchSettings({ customAccent: hex });
    setAccent('custom');
    markActive(customSwatch);
  });
  grid.appendChild(customSwatch);
  swatchField.appendChild(grid);
  m.body.appendChild(swatchField);

  /* 字体风格选择 */
  const fontField = el('div', { class: 'field' });
  fontField.appendChild(el('label', { class: 'field__label', text: '字体风格' }));
  const fontOpts: Array<{ id: FontFamily; label: string }> = [
    { id: 'default', label: '默认' },
    { id: 'hei', label: '黑体' },
    { id: 'song', label: '宋体' },
    { id: 'kai', label: '楷体' },
    { id: 'yuan', label: '圆体' },
    { id: 'custom', label: '自定义' },
  ];

  /* 自定义字体输入区：填写字体族名与样式表链接，仅在选中「自定义」时展开 */
  const customFontBox = el('div', { class: 'custom-font' });
  const fontNameInput = el('input', {
    class: 'input',
    type: 'text',
    value: store.settings.customFontName,
    placeholder: '字体名称，如 LXGW WenKai',
  });
  const fontUrlInput = el('input', {
    class: 'input',
    type: 'url',
    value: store.settings.customFontUrl,
    placeholder: 'https://cdn.jsdelivr.net/npm/…/style.css',
  });
  const applyCustomFont = () => {
    void store.patchSettings({
      customFontName: fontNameInput.value.trim(),
      customFontUrl: fontUrlInput.value.trim(),
    });
    setFont('custom');
  };
  fontNameInput.addEventListener('change', applyCustomFont);
  fontUrlInput.addEventListener('change', applyCustomFont);
  customFontBox.append(
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '字体名称' }), fontNameInput]),
    el('div', { class: 'field' }, [el('label', { class: 'field__label', text: '字体库链接' }), fontUrlInput]),
    el('p', {
      class: 'field__hint',
      html:
        '支持 CSS 样式表链接（内含 @font-face），推荐 jsDelivr / unpkg 等 CDN，例如：<br>' +
        '· <code>https://cdn.jsdelivr.net/npm/@fontsource/inter/index.css</code><br>' +
        '· <code>https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css</code><br>' +
        '填好链接后，「字体名称」需与该字体库定义的 font-family 一致。',
    }),
  );
  const syncCustomBox = () => {
    customFontBox.classList.toggle('is-open', store.settings.fontFamily === 'custom');
  };

  const fontSeg = el('div', { class: 'segment' });
  for (const f of fontOpts) {
    const btn = el('button', { class: `segment__btn${store.settings.fontFamily === f.id ? ' is-active' : ''}`, type: 'button', text: f.label });
    btn.addEventListener('click', () => {
      void store.patchSettings({ fontFamily: f.id });
      setFont(f.id);
      for (const c of fontSeg.children) c.classList.remove('is-active');
      btn.classList.add('is-active');
      syncCustomBox();
    });
    fontSeg.appendChild(btn);
  }
  fontField.appendChild(fontSeg);
  fontField.appendChild(el('p', { class: 'field__hint', text: '宋体、楷体由 CDN 加载' }));
  fontField.appendChild(customFontBox);
  syncCustomBox();
  m.body.appendChild(fontField);

  /* 自定义页面背景 */
  const bgField = el('div', { class: 'field' });
  bgField.appendChild(el('label', { class: 'field__label', text: '自定义页面背景' }));

  const bgPreview = el('div', { class: 'bg-preview' });
  const bgMedia = el('div', { class: 'bg-preview__media' });
  const bgHint = el('div', { class: 'bg-preview__hint' });
  bgPreview.append(bgMedia, bgHint);

  /* 背景图不透明度：仅控制背景层 */
  const bgOpacityLabel = el('div', { class: 'field__hint', text: `背景不透明度 ${store.background.opacity}%` });
  const bgOpacityRange = el('input', { class: 'range', type: 'range', min: '0', max: '100', value: String(store.background.opacity) });
  bgOpacityRange.addEventListener('input', () => {
    const v = Number(bgOpacityRange.value);
    bgOpacityLabel.textContent = `背景不透明度 ${v}%`;
    void store.setBackground({ opacity: v });
  });
  const bgOpacityWrap = el('div', { style: 'flex:1;min-width:160px;display:flex;flex-direction:column;gap:6px' });
  bgOpacityWrap.append(bgOpacityLabel, bgOpacityRange);

  /* 页面内容层不透明度：让顶栏/侧栏/卡片半透明，背景透出 */
  const pageOpacityLabel = el('div', { class: 'field__hint', text: `页面不透明度 ${store.background.pageOpacity}%` });
  const pageOpacityRange = el('input', { class: 'range', type: 'range', min: '0', max: '100', value: String(store.background.pageOpacity) });
  pageOpacityRange.addEventListener('input', () => {
    const v = Number(pageOpacityRange.value);
    pageOpacityLabel.textContent = `页面不透明度 ${v}%`;
    void store.setBackground({ pageOpacity: v });
  });
  const pageOpacityWrap = el('div', { style: 'flex:1;min-width:160px;display:flex;flex-direction:column;gap:6px' });
  pageOpacityWrap.append(pageOpacityLabel, pageOpacityRange);

  /* 视频音量：仅当背景为视频时显示 */
  const volumeLabel = el('div', { class: 'field__hint', text: `视频音量 ${store.background.volume}%` });
  const volumeRange = el('input', { class: 'range', type: 'range', min: '0', max: '100', value: String(store.background.volume) });
  volumeRange.addEventListener('input', () => {
    const v = Number(volumeRange.value);
    volumeLabel.textContent = `视频音量 ${v}%`;
    void store.setBackground({ volume: v });
  });
  const volumeWrap = el('div', { style: 'flex:1;min-width:160px;display:flex;flex-direction:column;gap:6px' });
  volumeWrap.append(volumeLabel, volumeRange);

  const enToggle = toggle('启用背景', '', store.background.enabled, (v) => { void store.setBackground({ enabled: v }); });

  const fileInput = el('input', { type: 'file', accept: 'image/*,video/*' });
  fileInput.style.display = 'none';
  const uploadBtn = el('button', { class: 'btn btn--outline btn--sm', type: 'button', html: icon('upload') });
  uploadBtn.appendChild(el('span', { text: '上传图/GIF/视频' }));
  uploadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    if (f.size > 100 * 1024 * 1024) {
      toast('文件不能超过 100MB', { kind: 'warn' });
      return;
    }
    if (!/^image\/|^video\//.test(f.type)) {
      toast('仅支持图片或视频', { kind: 'warn' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      void store.setBackground({ enabled: true, src: String(reader.result), mime: f.type });
      toast('背景已设置');
      paintBg();
    };
    reader.onerror = () => toast('读取失败', { kind: 'error' });
    reader.readAsDataURL(f);
  });

  const clearBtn = el('button', { class: 'btn btn--sm btn--danger', type: 'button', text: '清除' });
  clearBtn.addEventListener('click', () => {
    void store.setBackground({ ...DEFAULT_BACKGROUND, posX: store.background.posX, posY: store.background.posY });
    paintBg();
  });

  // 拖拽调整展示区域（统一覆盖模式，无需切换）
  let dragging = false;
  const updatePos = (clientX: number, clientY: number) => {
    const r = bgPreview.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100));
    bgMedia.style.backgroundPosition = `${x}% ${y}%`;
    void store.setBackground({ posX: x, posY: y });
  };
  bgPreview.addEventListener('pointerdown', (e) => {
    if (!store.background.enabled || !store.background.src) return;
    dragging = true;
    bgPreview.setPointerCapture(e.pointerId);
    updatePos(e.clientX, e.clientY);
  });
  bgPreview.addEventListener('pointermove', (e) => {
    if (dragging) updatePos(e.clientX, e.clientY);
  });
  bgPreview.addEventListener('pointerup', () => { dragging = false; });
  bgPreview.addEventListener('pointercancel', () => { dragging = false; });

  const bgControls = el('div', { style: 'display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-top:10px' });
  bgControls.append(bgOpacityWrap, pageOpacityWrap, volumeWrap);
  const bgActions = el('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px' });
  bgActions.append(enToggle, uploadBtn, clearBtn);
  bgField.append(bgPreview, bgControls, bgActions, fileInput);
  bgField.appendChild(el('p', { class: 'field__hint', text: '图片 / GIF / 视频 ≤100MB，拖动预览可调位置' }));
  m.body.appendChild(bgField);

  // 背景预览重绘
  const paintBg = () => {
    const bg = store.background;
    bgMedia.style.backgroundImage = bg.src ? `url("${bg.src}")` : '';
    bgMedia.style.backgroundPosition = `${bg.posX}% ${bg.posY}%`;
    bgHint.textContent = bg.enabled ? (bg.src ? '拖动调整展示区域' : '请先上传图片') : '未启用';
    enToggle.querySelector('.switch')?.classList.toggle('is-on', bg.enabled);
    bgOpacityRange.value = String(bg.opacity);
    bgOpacityLabel.textContent = `背景不透明度 ${bg.opacity}%`;
    pageOpacityRange.value = String(bg.pageOpacity);
    pageOpacityLabel.textContent = `页面不透明度 ${bg.pageOpacity}%`;
    volumeRange.value = String(bg.volume);
    volumeLabel.textContent = `视频音量 ${bg.volume}%`;
    volumeWrap.style.display = bg.mime.startsWith('video/') ? '' : 'none';
  };
  paintBg();

  /* 本地存储占用 */
  const usage = await estimateUsage();
  if (usage) {
    const pct = usage.quota ? Math.min(100, (usage.usage / usage.quota) * 100) : 0;
    const bar = el('div', { class: 'progress' }, [el('div', { class: 'progress__bar' })]);
    (bar.firstElementChild as HTMLElement).style.width = `${Math.max(1.5, pct)}%`;
    m.body.append(
      el('div', { class: 'field' }, [
        el('label', { class: 'field__label', text: '存储占用' }),
        bar,
        el('p', {
          class: 'field__hint',
          text: `已用 ${formatBytes(usage.usage)} / ${formatBytes(usage.quota)}`,
        }),
      ]),
    );
  }

  /* 危险区 */
  const wipe = el('button', { class: 'btn btn--danger', type: 'button', html: icon('trash') });
  wipe.appendChild(el('span', { text: '清空全部数据' }));
  wipe.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '清空全部数据',
      message: '将删除所有书签与分类，不可撤销。建议先导出备份。',
      confirmText: '我已备份，清空',
      danger: true,
    });
    if (ok) {
      await store.wipe();
      toast('数据已清空', { kind: 'warn' });
      m.close();
    }
  });
  m.body.append(
    el('div', { class: 'field' }, [
      el('label', { class: 'field__label', text: '危险区域' }),
      wipe,
      el('p', { class: 'field__hint', text: '数据仅存于本地浏览器，不会上传' }),
    ]),
  );

  const close = el('button', { class: 'btn btn--primary', type: 'button', text: '完成' });
  close.addEventListener('click', () => m.close());
  m.foot.append(el('div', { class: 'spacer' }), close);
}
