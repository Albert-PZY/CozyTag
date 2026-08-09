/** 内联 SVG 图标集：手写路径、无外部依赖、随主题继承 currentColor */

const wrap = (body: string, fill = false): string =>
  `<svg viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  logo: wrap('<path d="M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v15.2l-6.6-3.8a1.8 1.8 0 0 0-1.8 0L4.5 20.2V5A1.5 1.5 0 0 1 6 3.5Z"/><path d="M9 9.2h6"/>'),
  search: wrap('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
  x: wrap('<path d="M18 6 6 18M6 6l12 12"/>'),
  sun: wrap('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>'),
  moon: wrap('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>'),
  monitor: wrap('<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>'),
  grid: wrap('<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>'),
  list: wrap('<path d="M8.5 6h12M8.5 12h12M8.5 18h12M3.6 6h.01M3.6 12h.01M3.6 18h.01"/>'),
  rows: wrap('<rect x="3" y="4.5" width="18" height="5.5" rx="1.6"/><rect x="3" y="14" width="18" height="5.5" rx="1.6"/>'),
  folder: wrap('<path d="M3 7.2A2 2 0 0 1 5 5.2h3.6l2 2.6H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'),
  folderPlus: wrap('<path d="M3 7.2A2 2 0 0 1 5 5.2h3.6l2 2.6H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11.6v5M9.5 14.1h5"/>'),
  star: wrap('<path d="m12 3.4 2.66 5.5 6 .88-4.34 4.24 1.02 6-5.34-2.83L6.66 20l1.02-6L3.34 9.78l6-.88Z"/>'),
  starOn: wrap('<path d="m12 3.4 2.66 5.5 6 .88-4.34 4.24 1.02 6-5.34-2.83L6.66 20l1.02-6L3.34 9.78l6-.88Z"/>', true),
  trash: wrap('<path d="M4 7h16M10 11v6M14 11v6M6.2 7l.9 12a2 2 0 0 0 2 1.9h5.8a2 2 0 0 0 2-1.9L17.8 7M9.2 7V5.2a2 2 0 0 1 2-2h1.6a2 2 0 0 1 2 2V7"/>'),
  pencil: wrap('<path d="M12.5 20.2H21"/><path d="M16.7 3.6a2.1 2.1 0 0 1 3 3L7.4 18.9 3.4 20l1.1-4Z"/>'),
  external: wrap('<path d="M18 13.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5.5"/><path d="M14.5 3H21v6.5M21 3l-9 9"/>'),
  chevronRight: wrap('<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>'),
  chevronDown: wrap('<path d="m5.5 9 6.5 6.5L18.5 9"/>'),
  check: wrap('<path d="m5 12.8 4.4 4.4L19 7.4"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
  upload: wrap('<path d="M21 15.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3.5M12 3.2v12M7.4 7.8 12 3.2l4.6 4.6"/>'),
  download: wrap('<path d="M21 15.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3.5M12 16V3.2M7.4 11.4 12 16l4.6-4.6"/>'),
  settings: wrap('<circle cx="12" cy="12" r="3.2"/><path d="M19.1 14.3a1.6 1.6 0 0 0 .32 1.77l.06.06a1.94 1.94 0 1 1-2.74 2.74l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-.97 1.47v.16a1.94 1.94 0 1 1-3.88 0v-.09a1.6 1.6 0 0 0-1.05-1.47 1.6 1.6 0 0 0-1.77.32l-.06.06A1.94 1.94 0 1 1 4.44 16.2l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-.97h-.16a1.94 1.94 0 1 1 0-3.88h.09a1.6 1.6 0 0 0 1.47-1.05 1.6 1.6 0 0 0-.32-1.77l-.06-.06A1.94 1.94 0 1 1 7.1 3.9l.06.06a1.6 1.6 0 0 0 1.77.32h.08a1.6 1.6 0 0 0 .97-1.47v-.16a1.94 1.94 0 1 1 3.88 0v.09a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.77-.32l.06-.06a1.94 1.94 0 1 1 2.74 2.74l-.06.06a1.6 1.6 0 0 0-.32 1.77v.08a1.6 1.6 0 0 0 1.47.97h.16a1.94 1.94 0 1 1 0 3.88h-.09a1.6 1.6 0 0 0-1.47.97Z"/>'),
  panel: wrap('<rect x="3" y="4" width="18" height="16" rx="2.2"/><path d="M9.6 4v16"/>'),
  bookmark: wrap('<path d="M6.5 3.5h11a1.2 1.2 0 0 1 1.2 1.2v15.8l-6.7-3.9-6.7 3.9V4.7a1.2 1.2 0 0 1 1.2-1.2Z"/>'),
  tag: wrap('<path d="M20.4 13.2 12.9 20.7a1.8 1.8 0 0 1-2.6 0L3.4 13.8a1.8 1.8 0 0 1-.5-1.3V5.1a1.8 1.8 0 0 1 1.8-1.8h7.4c.5 0 .95.2 1.3.5l7 7a1.8 1.8 0 0 1 0 2.4Z"/><circle cx="7.9" cy="7.9" r="1.15"/>'),
  clock: wrap('<circle cx="12" cy="12" r="8.6"/><path d="M12 6.9V12l3.4 2"/>'),
  copy: wrap('<rect x="8.5" y="8.5" width="12.5" height="12.5" rx="2.2"/><path d="M5.2 15.5A2.2 2.2 0 0 1 3 13.3V5.2A2.2 2.2 0 0 1 5.2 3h8.1a2.2 2.2 0 0 1 2.2 2.2"/>'),
  move: wrap('<path d="M3 7.2A2 2 0 0 1 5 5.2h3.6l2 2.6H19a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9.4 14h5.4m-2-2.2 2.2 2.2-2.2 2.2"/>'),
  more: wrap('<circle cx="5.2" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18.8" cy="12" r="1.5"/>', true),
  layers: wrap('<path d="m12 3.2 8.6 4.6L12 12.4 3.4 7.8Z"/><path d="m3.6 12.6 8.4 4.5 8.4-4.5"/>'),
  inbox: wrap('<path d="M3.2 13.4h4.6l1.7 2.6h5l1.7-2.6h4.6"/><path d="M6.2 4.6h11.6l3 8.8V18a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2v-4.6Z"/>'),
  database: wrap('<ellipse cx="12" cy="6" rx="8" ry="3.1"/><path d="M4 6v5.9c0 1.7 3.6 3.1 8 3.1s8-1.4 8-3.1V6M4 11.9V18c0 1.7 3.6 3.1 8 3.1s8-1.4 8-3.1v-6.1"/>'),
  alert: wrap('<path d="M12 9.2v4.2M12 17.1h.01"/><path d="M10.3 4.1 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4.1a2 2 0 0 0-3.4 0Z"/>'),
  info: wrap('<circle cx="12" cy="12" r="8.6"/><path d="M12 11.2v4.8M12 8.2h.01"/>'),
  sparkles: wrap('<path d="m12 3.2 1.9 4.7 4.7 1.9-4.7 1.9L12 16.4l-1.9-4.7-4.7-1.9 4.7-1.9Z"/><path d="m18.6 15 .75 1.85L21.2 17.6l-1.85.75L18.6 20.2l-.75-1.85L16 17.6l1.85-.75Z"/>'),
  link: wrap('<path d="M10.4 13.6a4.2 4.2 0 0 0 6 0l2.6-2.6a4.2 4.2 0 1 0-6-6L11.6 6.4"/><path d="M13.6 10.4a4.2 4.2 0 0 0-6 0L5 13a4.2 4.2 0 1 0 6 6l1.3-1.3"/>'),
  globe: wrap('<circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/><path d="M12 3.4a13.5 13.5 0 0 1 0 17.2 13.5 13.5 0 0 1 0-17.2Z"/>'),
  sort: wrap('<path d="M4 6.5h16M7 12h10M10 17.5h4"/>'),
  refresh: wrap('<path d="M20.4 11.4A8.6 8.6 0 1 0 18.6 17"/><path d="M20.6 5.4v6h-6"/>'),
  file: wrap('<path d="M14 3.2v5.2h5.2"/><path d="M18.8 20.8H5.2a1.2 1.2 0 0 1-1.2-1.2V4.4a1.2 1.2 0 0 1 1.2-1.2H14l6 6v10.4a1.2 1.2 0 0 1-1.2 1.2Z"/>'),
  command: wrap('<path d="M8.5 3.5a2.5 2.5 0 1 0 0 5h11a2.5 2.5 0 1 1 0 5m-11 0a2.5 2.5 0 1 0 0 5h11a2.5 2.5 0 1 1 0-5Z"/>'),
  undo: wrap('<path d="M4 9.5h10.5a5.5 5.5 0 0 1 0 11H8"/><path d="M8 5 3.6 9.5 8 14"/>'),
  github: wrap('<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6 3.6 4.9 3.9 4.9 3.9a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 3.5 10.3c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V22"/>'),
  palette: wrap('<circle cx="13.5" cy="6.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r="1.3" fill="currentColor" stroke="none"/><path d="M12 3a9 9 0 0 0 0 18c1.7 0 2.5-1.3 2-2.7-.5-1.5.5-2.3 1.8-2.3H18a3 3 0 0 0 3-3.2A9 9 0 0 0 12 3Z"/>'),
  arrowUp: wrap('<path d="M12 19V5M6 11l6-6 6 6"/>'),
} as const;

export type IconName = keyof typeof icons;

export function icon(name: IconName): string {
  return icons[name];
}
