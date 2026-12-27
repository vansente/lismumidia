/** 歌曲来源类型：本地 / 公开接口 / B站 / 网络插件 */
export type SongSourceType = 'local' | 'public' | 'bilibili' | 'network';

/** 播放模式：顺序 / 单曲循环 / 列表循环 / 随机 */
export type PlayMode = 'sequence' | 'single-loop' | 'list-loop' | 'random';

/** 预设主题色 token（深色 + 4 套彩色 + 淡蓝，UPGRADE5 起淡蓝为默认） */
export type ThemeToken = 'dark' | 'midnight' | 'ocean' | 'forest' | 'sunset' | 'lightblue';

/** 音效均衡器预设 */
export type EqualizerPreset = 'off' | 'bass' | 'surround' | 'pop' | 'rock' | 'acoustic' | 'custom';

/** 均衡器自定义增益（−12 ~ +12 dB，运行期由 mergeSettingsWithDefaults 归一化） */
export interface EqualizerCustomGains {
  low: number;
  mid: number;
  high: number;
}

/** 天气背景特效类型 */
export type WeatherEffect = 'sunny' | 'rain' | 'snow' | 'none';

/** 统一歌曲模型（本地/网络/B站共用） */
export interface Song {
  id: string;                 // crypto.randomUUID()
  title: string;
  artist: string;
  album: string;
  duration: number;           // 秒
  bitrate?: number;           // kbps
  source: SongSourceType;
  sourceId?: string;          // 音源插件 id，如 'bilibili' / 'douyin' / 'musicfree'
  filePath?: string;          // 本地绝对路径（source=local）
  coverPath?: string;         // 内嵌封面导出路径 / cover.jpg / 占位
  remoteUrl?: string;         // 代理后可播放地址（网络/B站）
  rawUrl?: string;            // 源站原始 URL
  bvid?: string;              // B站 BV 号
  douyinId?: string;          // 抖音视频 ID（aweme_id）
  /** 网易云「搜索源」歌曲 id（只读公开搜索接口获得，不涉及音源 Tab/Cookie/VIP） */
  neteaseSearchId?: string;
  /** QQ 音乐稳定 id（songmid，只读公开搜索接口获得） */
  qqSongId?: string;
  /** 酷狗音乐稳定 id（FileHash，只读公开搜索接口获得） */
  kugouFileHash?: string;
  size?: number;              // 字节
  addedAt: number;            // Unix 毫秒时间戳
  /** 曲库去重身份键（持久化辅助字段，由并库流程写入；历史快照会剔除） */
  identityKey?: string;
}

/** 歌单模型；isSystem=true 的「我喜欢/最近播放」禁止删除 */
export interface Playlist {
  id: string;
  name: string;
  songIds: string[];
  /**
   * 完整歌曲快照，与 songIds 顺序一一对应（可选，兼容旧数据）。
   * 网络/B站歌曲不在本地曲库，只存 songId 会导致「我的歌单」打开后为空，
   * 必须存快照才能还原标题/歌手/音源并重新 resolve 播放。
   */
  songs?: Song[];
  /**
   * 按 songId 索引的稀疏快照表：部分歌曲有快照时仍能逐条还原。
   * 读取时优先使用本字段；songs 仅在全部歌曲都有快照时保持同序完整数组（兼容旧数据）。
   */
  songMap?: Record<string, Song>;
  isSystem: boolean;
  createdAt: number;
  updatedAt: number;
}

/** 单行歌词 */
export interface LyricLine {
  time: number;               // 秒
  text: string;
}

/** 一首歌的完整歌词 */
export interface Lyric {
  songId: string;
  lines: LyricLine[];
  offsetMs: number;           // 时间轴偏移
  source: 'local' | 'online' | 'none';
}

/** 歌词候选：检索到多份歌词时交给用户挑选（歌名/歌手/时长/来源辅助判断匹配版本） */
export interface LyricCandidate {
  /** 稳定候选键：'netease:<id>' / 'lrclib:<trackName>|<artistName>'（小写去空白） */
  id: string;
  title: string;
  artist: string;
  album: string;
  /** 秒，缺失为 0 */
  duration: number;
  source: 'netease' | 'lrclib';
  lines: LyricLine[];
  offsetMs: number;
}

/**
 * 播放历史条目。
 * song 为播放当时的完整歌曲快照（可选，兼容旧数据）：网络歌曲每次搜索 id 都会变化，
 * 只存 songId 无法在「最近播放」中还原标题/歌手/音源，必须存快照才能显示与恢复播放。
 */
export interface PlayHistoryItem {
  songId: string;
  playedAt: number;
  song?: Song;
}

/** 桌面歌词样式 */
export interface LyricStyle {
  enabled: boolean;
  fontSize: number;
  color: string;
  activeColor: string;
  lineHeight: number;
  alwaysOnTop: boolean;
  opacity: number;            // 0~1
}

/** 可自定义的全局快捷键动作 */
export type ShortcutAction =
  | 'playPause' | 'next' | 'prev' | 'volumeUp' | 'volumeDown';

/** 应用设置（由 electron-store 持久化） */
export interface Settings {
  musicFolders: string[];
  autoStart: boolean;
  minimizeToTray: boolean;
  volume: number;             // 0~100
  playMode: PlayMode;
  lyric: LyricStyle;
  enabledSources: Record<string, boolean>;  // sourceId -> 是否启用
  shortcuts: Record<ShortcutAction, string>;
  bilibiliCookie: string;     // 可选 SESSDATA
  douyinCookie: string;       // 可选抖音 Cookie（仅本机保存，不上传）
  /** MusicFree 插件仓库索引地址（默认 gitee 官方仓库） */
  musicFreeIndexUrl: string;
  /** MusicFree 已启用的插件 id 列表；空数组表示全部启用 */
  musicFreeEnabledPlugins: string[];
  /** 是否把播放过的网络歌曲缓存在本机，默认关闭（尊重用户） */
  playbackCacheEnabled: boolean;
  /** 缓存目录；空串表示使用 app.getPath('userData')/audio-cache */
  playbackCacheDir: string;
  theme: ThemeToken;
  language: 'zh-CN';
  /** 背景图片绝对路径；'' 表示无背景 */
  backgroundImagePath: string;
  /** 天气背景特效开关（Q-1：默认开启） */
  weatherEffectsEnabled: boolean;
  /** 音效均衡器预设 */
  equalizerPreset: EqualizerPreset;
  /** 自定义均衡器增益（−12 ~ +12 dB）；可选字段，老配置缺省自动回退全 0 */
  equalizerCustomGains?: EqualizerCustomGains;
  /** 迷你窗律动动画开关（默认 true，用户可关闭省资源） */
  miniRhythmMotionEnabled?: boolean;
  /** 播放/缓存歌曲是否自动并入曲库（P2 总开关，默认开启） */
  autoLibraryEnabled: boolean;
  /** 天气特效开启时是否隐藏自定义背景图（默认关闭，叠加显示） */
  hideBackgroundWhenEffectsOn: boolean;
}

/** 设置更新载荷：嵌套对象允许部分更新，由 SettingsService 负责深度合并 */
export type SettingsPatch = Partial<Omit<Settings, 'lyric' | 'enabledSources' | 'shortcuts'>> & {
  lyric?: Partial<LyricStyle>;
  enabledSources?: Record<string, boolean>;
  shortcuts?: Partial<Record<ShortcutAction, string>>;
};

/** 音源列表项（渲染层可见的插件元信息） */
export interface SourceDescriptor {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

/** 歌单相关聚合查询结果（一次 IPC 返回，减少往返） */
export interface PlaylistSnapshot {
  playlists: Playlist[];
  favorites: Song[];
  recent: PlayHistoryItem[];
}

/** 播放状态持久化条目：关 App 后重开从上次记录续播 */
export interface SavedPlaybackState {
  song: Song | null;
  queue: Song[];
  currentIndex: number;
  playing: boolean;
  progress: number;
  updatedAt: number;
}
