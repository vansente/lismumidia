import type { AudioCacheService } from '../services/AudioCacheService';
import type { DatabaseService } from '../services/DatabaseService';
import type { DouyinHotPoolService } from '../services/DouyinHotPoolService';
import type { LibraryScanner } from '../services/LibraryScanner';
import type { LyricService } from '../services/LyricService';
import type { PlaylistService } from '../services/PlaylistService';
import type { RankingService } from '../services/RankingService';
import type { SettingsService } from '../services/SettingsService';
import type { ShortcutService } from '../services/ShortcutService';
import type { SourceManager } from '../services/SourceManager';
import type { TrayService } from '../services/TrayService';
import { registerCacheHandlers } from './cacheHandlers';
import { registerLibraryHandlers } from './libraryHandlers';
import { registerMiniHandlers, type MiniStateMirror } from './miniHandlers';
import { registerPlaylistHandlers } from './playlistHandlers';
import { registerRecommendHandlers } from './recommendHandlers';
import { registerSourceHandlers } from './sourceHandlers';
import { registerLyricHandlers } from './lyricHandlers';
import { registerSettingsHandlers } from './settingsHandlers';

export interface IpcDeps {
  db: DatabaseService;
  scanner: LibraryScanner;
  playlists: PlaylistService;
  lyricService: LyricService;
  settings: SettingsService;
  sources: SourceManager;
  /** 真实榜单服务（主进程抓取，规避渲染层跨域） */
  ranking: RankingService;
  /** 播放缓存服务 */
  cache: AudioCacheService;
  /** 抖音跨平台热歌池服务（REQ-2） */
  hotPool: DouyinHotPoolService;
  shortcuts?: ShortcutService;
  tray?: TrayService;
  /** 迷你窗播放状态镜像 */
  mirror: MiniStateMirror;
}

/** 在 app ready 后一次性注册全部 IPC handler */
export function registerAllIpcHandlers(deps: IpcDeps): void {
  registerLibraryHandlers(deps);
  registerPlaylistHandlers(deps);
  registerSourceHandlers(deps);
  registerRecommendHandlers({ ranking: deps.ranking, sources: deps.sources });
  registerLyricHandlers(deps);
  registerSettingsHandlers(deps);
  registerCacheHandlers({ cache: deps.cache, db: deps.db });
  registerMiniHandlers({ settings: deps.settings, mirror: deps.mirror });
}
