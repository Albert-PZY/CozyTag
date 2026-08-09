/** CozyTag 领域模型定义 */

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
  addDate: number;
  lastModified: number;
  /** Chrome 的 PERSONAL_TOOLBAR_FOLDER 标记 */
  toolbar?: boolean;
  emoji?: string;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  host: string;
  folderId: string | null;
  addDate: number;
  lastModified: number;
  /** 指向 icons 表的内容哈希键 */
  iconRef: string | null;
  tags: string[];
  note: string;
  order: number;
  favorite: boolean;
  /** 小写化的检索缓存，仅内存态使用 */
  _s?: string;
}

export interface IconRecord {
  key: string;
  data: string;
}

export interface MetaRecord<T = unknown> {
  key: string;
  value: T;
}

/** 解析中间产物：一棵尚未落库的书签树 */
export interface ParsedNode {
  type: 'folder' | 'link';
  id: string;
  title: string;
  addDate: number;
  lastModified: number;
  toolbar?: boolean;
  url?: string;
  icon?: string;
  children?: ParsedNode[];
  /** 树形勾选态，导入向导使用 */
  checked?: boolean;
}

export interface ParseResult {
  roots: ParsedNode[];
  folderCount: number;
  linkCount: number;
}

export type ViewMode = 'grid' | 'list' | 'compact';
export type SortKey = 'added-desc' | 'added-asc' | 'title-asc' | 'title-desc' | 'host-asc';
export type ThemeMode = 'light' | 'dark' | 'system';

/** 主题色调调色板；custom 表示使用用户自定义的 customAccent 颜色 */
export type AccentColor = 'teal' | 'violet' | 'blue' | 'rose' | 'amber' | 'emerald' | 'orange' | 'slate' | 'custom';

/** 字体风格选择；custom 表示使用用户自加的字体库链接 */
export type FontFamily = 'default' | 'hei' | 'song' | 'kai' | 'yuan' | 'custom';

/** 侧栏虚拟分组 */
export type SmartScope = 'all' | 'recent' | 'favorite' | 'unsorted' | 'duplicates';

export interface Scope {
  kind: 'smart' | 'folder' | 'tag' | 'trash';
  value: string;
}

/** 自定义背景配置：图 / GIF / ≤10MB 视频，统一自适应覆盖 */
export interface BackgroundConfig {
  enabled: boolean;
  /** data: URL 形式的媒体源（图/GIF/视频） */
  src: string;
  /** 背景图自身不透明度 0-100（仅控制背景层） */
  opacity: number;
  /** 页面内容层不透明度 0-100（控制顶栏/侧栏/卡片等表面层，让背景透出） */
  pageOpacity: number;
  /** 覆盖模式下的展示区域偏移（百分比 0-100），拖动调整要展示图片的哪一部分 */
  posX: number;
  posY: number;
  /** 媒体 MIME，用于判断图/视频 */
  mime: string;
  /** 背景视频音量 0-100，仅视频背景生效 */
  volume: number;
}

export interface Settings {
  theme: ThemeMode;
  view: ViewMode;
  sort: SortKey;
  sidebarCollapsed: boolean;
  /** 侧栏宽度（px），用户可拖拽调整，0 表示默认 */
  sidebarWidth: number;
  showIcons: boolean;
  openInNewTab: boolean;
  density: 'cozy' | 'compact';
  /** 主题色调 */
  accent: AccentColor;
  /** 自定义主题色（十六进制，如 #ff6600），accent 为 custom 时生效 */
  customAccent: string;
  /** 字体风格 */
  fontFamily: FontFamily;
  /** 自定义字体库样式表链接（CSS @font-face 的 URL），fontFamily 为 custom 时加载 */
  customFontUrl: string;
  /** 自定义字体的 font-family 名称，fontFamily 为 custom 时应用 */
  customFontName: string;
  /** 编辑模式：开启后卡片常驻操作按钮，点击卡片为选中而非跳转 */
  editMode: boolean;
}

/** 默认背景配置 */
export const DEFAULT_BACKGROUND: BackgroundConfig = {
  enabled: false,
  src: '',
  opacity: 60,
  pageOpacity: 80,
  posX: 50,
  posY: 50,
  mime: '',
  volume: 50,
};
