import type { RecommendSection } from '../config/rankings';
import type {
  EqualizerPreset,
  Lyric,
  LyricCandidate,
  LyricStyle,
  PlayHistoryItem,
  Playlist,
  PlaylistSnapshot,
  PlayMode,
  SavedPlaybackState,
  Settings,
  SettingsPatch,
  ShortcutAction,
  Song,
  SourceDescriptor,
} from './models';

/** 所有 IPC invoke 的统一返回包，渲染层 api 层统一解包 */
export interface IpcResult<T = unknown> {
  code: number;               // 0=成功；非0=错误码
  data?: T;
  message?: string;           // 失败时的中文提示
}

export interface ScanProgress {
  scanned: number;
  total: number;
  currentFile: string;
}

export interface ScanResult {
  added: number;
  updated: number;
  removed: number;
}

export interface LyricUpdatePayload {
  songId: string;
  lines: import('./models').LyricLine[];
  currentIndex: number;
  progress: number;           // 秒
}

/** 歌词窗拖拽增量（由渲染层 pointer 事件产生，主进程直接平移窗口） */
export interface LyricDragDelta {
  dx: number;
  dy: number;
  begin?: boolean;
  /** true=歌词区域鼠标穿透到下层窗口，false=恢复拖拽条可交互 */
  passthrough?: boolean;
}

/** 命中本地播放缓存时的信息；url 为可直接交给 <audio> 的 file:// 地址 */
export interface CachedAudioInfo {
  path: string;
  url: string;
  size: number;
}

/** 缓存占用统计（用于设置页展示与清理） */
export interface AudioCacheStats {
  dir: string;
  fileCount: number;
  totalBytes: number;
}

/** 主窗口播放状态镜像快照：迷你窗只读，sequence 用于丢弃乱序旧快照 */
export interface PlayerStateSnapshot {
  current: Song | null;
  playing: boolean;
  progress: number;
  duration: number;
  volume: number;
  muted: boolean;
  mode: PlayMode;
  equalizerPreset: EqualizerPreset;
  sequence: number;
}

/** 迷你窗上行的播放控制命令 */
export type MiniCommandType =
  | 'play' | 'pause' | 'toggle' | 'stop' | 'next' | 'prev'
  | 'seek' | 'volume' | 'mute' | 'mode' | 'equalizer';

export interface MiniCommand {
  type: MiniCommandType;
  value?: number | string | boolean;
}

/** IPC 通道常量（唯一来源，主进程与 preload 均引用） */
export const IPC = {
  LIB_SCAN: 'library:scan',
  LIB_IMPORT: 'library:import',
  LIB_PICK_FILES: 'library:pick-files',     // 文件选择对话框（FR-02 手动导入）
  LIB_LIST: 'library:list',
  LIB_DELETE: 'library:delete',
  LIB_CLEAR: 'library:clear',                   // 只清 songs 表，不删磁盘文件（UPGRADE2 Q-6）
  LIB_SCAN_PROGRESS: 'library:scan-progress',   // 事件(main→renderer)

  RECOMMEND_GET_RANKINGS: 'recommend:get-rankings',  // 主进程抓取真实榜单 → RecommendSection[]
  RECOMMEND_DOUYIN_HOT: 'recommend:douyin-hot',      // 主进程关键词检索抖音公开搜索页 → Song[]

  PLAYLIST_CREATE: 'playlist:create',
  PLAYLIST_RENAME: 'playlist:rename',
  PLAYLIST_DELETE: 'playlist:delete',
  PLAYLIST_ADD_SONG: 'playlist:add-song',
  PLAYLIST_REMOVE_SONG: 'playlist:remove-song',
  PLAYLIST_LIST: 'playlist:list',
  FAVORITE_TOGGLE: 'favorite:toggle',
  HISTORY_ADD: 'history:add',
  HISTORY_LIST: 'history:list',
  HISTORY_CLEAR: 'history:clear',        // 只清历史播放记录
  QUEUE_SAVE: 'queue:save',

  SOURCE_LIST: 'source:list',
  SOURCE_SEARCH: 'source:search',
  SOURCE_RESOLVE: 'source:resolve',
  SOURCE_PARSE_URL: 'source:parse-url',
  SOURCE_TOGGLE: 'source:toggle',
  SOURCE_DOUYIN_HOT_POOL: 'source:douyin-hot-pool',  // invoke() → Song[]（跨三平台热歌池，TTL 30min）

  LYRIC_GET: 'lyric:get',
  LYRIC_SEARCH: 'lyric:search',                 // 按歌曲名联网检索歌词并缓存（忽略现有缓存）
  LYRIC_SEARCH_CANDIDATES: 'lyric:search-candidates',  // 手动检索多候选（忽略缓存）→ LyricCandidate[]
  LYRIC_SELECT: 'lyric:select',                 // 选中候选（candidateId）重建并缓存 → Lyric
  LYRIC_PUSH_STATE: 'lyric:push-state',         // 主窗口→主进程
  LYRIC_RENDER: 'lyric:render',                 // 主进程→歌词窗(事件)
  LYRIC_OPEN: 'lyric:open',
  LYRIC_CLOSE: 'lyric:close',
  LYRIC_DRAG_START: 'lyric:drag-start',
  LYRIC_CONFIG: 'lyric:config',

  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  SETTINGS_PICK_FOLDER: 'settings:pick-folder',
  SETTINGS_PICK_IMAGE: 'settings:pick-image',

  CACHE_GET: 'cache:get',                 // 查询本地缓存（回退播放）
  CACHE_CLEAR: 'cache:clear',             // 清空本服务管理的缓存文件
  CACHE_STATS: 'cache:stats',             // 缓存目录与占用统计

  PLAYER_CONTROL: 'player:control',            // 快捷键/托盘→主窗口(事件)
  PLAYER_COMMAND: 'player:command',            // 迷你窗命令→主窗口(事件)
  PLAYER_STATE_PUSH: 'player:state-push',      // 主窗口→主进程(状态镜像)
  PLAYER_AUDIO_LEVEL: 'player:audio-level',    // 主窗口→主进程(invoke)：16 段频谱 0..1（旧单值兼容），≤30fps
  MINI_OPEN: 'mini:open',                      // 打开迷你窗
  MINI_CLOSE: 'mini:close',                    // 关闭迷你窗
  MINI_COMMAND: 'mini:command',                // 迷你窗→主进程→主窗口
  MINI_GET_STATE: 'mini:get-state',            // 迷你窗挂载时拉取初始快照
  MINI_STATE: 'mini:state',                    // 主进程→迷你窗(事件)
  MINI_CLOSED: 'mini:closed',                  // 主进程→主窗口(事件)：迷你窗已关闭，同步切换按钮状态
  MINI_AUDIO_LEVEL: 'mini:audio-level',        // 主进程→迷你窗(事件)：16 段频谱 number[] 0..1，不污染 PlayerStateSnapshot

  // 以下为架构时序图 4.5 与自绘标题栏所需通道，原常量表未列出，集中在此统一管理
  LYRIC_CLOSED: 'lyric:closed',                 // 事件(main→主窗口)
  QUEUE_RESTORE: 'queue:restore',               // 事件(main→主窗口)，恢复上次播放队列
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];

/** 构造成功返回包 */
export function ok<T>(data: T): IpcResult<T> {
  return { code: 0, data };
}

/** 构造失败返回包（message 必须是可展示的简体中文） */
export function fail(message: string, code = 1): IpcResult<never> {
  return { code, message };
}

/** 将任意异常归一化为 IpcResult，禁止跨 IPC 抛出原始异常 */
export function toIpcError(error: unknown): IpcResult<never> {
  if (error instanceof Error) {
    return { code: 1, message: error.message || '操作失败，请稍后重试' };
  }
  return { code: 1, message: typeof error === 'string' ? error : '操作失败，请稍后重试' };
}

/** 统一包裹 IPC handler：任何异常都转成 IpcResult，禁止跨进程抛原始异常 */
export async function wrapIpc<T>(fn: () => Promise<T> | T): Promise<IpcResult<T>> {
  try {
    return ok(await fn());
  } catch (error) {
    return toIpcError(error);
  }
}

/** preload 暴露给渲染层的完整 API 类型；api/index.ts 在其上统一解包 */
export interface ElectronAPI {
  library: {
    scan: (folders: string[]) => Promise<IpcResult<ScanResult>>;
    importFiles: (paths: string[]) => Promise<IpcResult<Song[]>>;
    pickFiles: () => Promise<IpcResult<string[]>>;
    pathForFile: (file: unknown) => string;
    list: (filter: string) => Promise<IpcResult<Song[]>>;
    remove: (id: string) => Promise<IpcResult<void>>;
    clear: () => Promise<IpcResult<void>>;
  };
  playlist: {
    create: (name: string) => Promise<IpcResult<Playlist>>;
    rename: (id: string, name: string) => Promise<IpcResult<void>>;
    remove: (id: string) => Promise<IpcResult<void>>;
    addSong: (playlistId: string, song: Song | string) => Promise<IpcResult<void>>;
    removeSong: (playlistId: string, songId: string) => Promise<IpcResult<void>>;
    list: () => Promise<IpcResult<PlaylistSnapshot>>;
    toggleFavorite: (song: Song | string) => Promise<IpcResult<boolean>>;
    addHistory: (song: Song | string) => Promise<IpcResult<void>>;
    historyList: () => Promise<IpcResult<PlayHistoryItem[]>>;
    removeHistoryItem: (song: Song | string) => Promise<IpcResult<void>>;
    clearHistory: () => Promise<IpcResult<void>>;
    saveQueue: (songIds: string[]) => Promise<IpcResult<void>>;
    /** 保存/读取上次播放状态（曲目/队列/进度），重启后从上次记录续播 */
    savePlaybackState: (state: SavedPlaybackState) => Promise<IpcResult<void>>;
    loadPlaybackState: () => Promise<IpcResult<SavedPlaybackState | null>>;
  };
  /** 推荐页：真实榜单 + 抖音热歌池，均在主进程抓取后回传 */
  recommend: {
    getRankings: (options?: { force?: boolean }) => Promise<IpcResult<RecommendSection[]>>;
    getDouyinHot: () => Promise<IpcResult<Song[]>>;
  };
  source: {
    list: () => Promise<IpcResult<SourceDescriptor[]>>;
    search: (keyword: string, sourceId?: string) => Promise<IpcResult<Song[]>>;
    resolve: (song: Song) => Promise<IpcResult<string>>;
    parseUrl: (input: string) => Promise<IpcResult<Song | null>>;
    toggle: (id: string, enabled: boolean) => Promise<IpcResult<void>>;
    /** 抖音热歌内容池：跨网易云/QQ/酷狗定向检索，进程内缓存 30min */
    hotPool: () => Promise<IpcResult<Song[]>>;
  };
  lyric: {
    get: (song: Song) => Promise<IpcResult<Lyric>>;
    search: (song: Song) => Promise<IpcResult<Lyric>>;
    searchCandidates: (song: Song) => Promise<IpcResult<LyricCandidate[]>>;
    select: (song: Song, candidateId: string) => Promise<IpcResult<Lyric>>;
    pushState: (payload: LyricUpdatePayload) => Promise<IpcResult<void>>;
    open: () => Promise<IpcResult<void>>;
    close: () => Promise<IpcResult<void>>;
    dragStart: (delta: LyricDragDelta) => Promise<IpcResult<void>>;
  };
  settings: {
    get: () => Promise<IpcResult<Settings>>;
    set: (patch: SettingsPatch) => Promise<IpcResult<Settings>>;
    pickFolder: () => Promise<IpcResult<string | null>>;
    pickImage: () => Promise<IpcResult<string | null>>;
  };
  cache: {
    get: (song: Song) => Promise<IpcResult<CachedAudioInfo | null>>;
    clear: () => Promise<IpcResult<number>>;
    stats: () => Promise<IpcResult<AudioCacheStats>>;
  };
  window: {
    minimize: () => Promise<IpcResult<void>>;
    maximize: () => Promise<IpcResult<void>>;
    close: () => Promise<IpcResult<void>>;
  };
  /** 迷你窗控制与状态镜像（命令上行 / 状态下行） */
  mini: {
    open: () => Promise<IpcResult<void>>;
    close: () => Promise<IpcResult<void>>;
    command: (command: MiniCommand) => Promise<IpcResult<void>>;
    getState: () => Promise<IpcResult<PlayerStateSnapshot>>;
    pushState: (snapshot: PlayerStateSnapshot) => Promise<IpcResult<void>>;
    /** 上行 16 段频谱（0..1）；旧单值调用方兼容，主进程广播给迷你窗；桥不可用时静默忽略 */
    pushAudioLevel: (levels: number | number[]) => Promise<IpcResult<void>>;
  };
  on: {
    scanProgress: (listener: (payload: ScanProgress) => void) => () => void;
    playerControl: (listener: (action: ShortcutAction) => void) => () => void;
    lyricRender: (listener: (payload: LyricUpdatePayload) => void) => () => void;
    lyricConfig: (listener: (style: LyricStyle) => void) => () => void;
    lyricClosed: (listener: () => void) => () => void;
    queueRestore: (listener: (songs: Song[]) => void) => () => void;
    miniState: (listener: (snapshot: PlayerStateSnapshot) => void) => () => void;
    miniClosed: (listener: () => void) => () => void;
    playerCommand: (listener: (command: MiniCommand) => void) => () => void;
    /** 下行 16 段频谱（0..1），仅迷你窗订阅 */
    miniAudioLevel: (listener: (levels: number[]) => void) => () => void;
  };
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
