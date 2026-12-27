import { ipcMain } from 'electron';
import type { Song } from '../../shared/types/models';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import type { AudioCacheService } from '../services/AudioCacheService';
import type { DatabaseService } from '../services/DatabaseService';
import type { DouyinHotPoolService } from '../services/DouyinHotPoolService';
import { resolvePlaybackUrl } from '../services/PlaybackResolver';
import type { SourceManager } from '../services/SourceManager';

export interface SourceHandlerDeps {
  sources: SourceManager;
  db: DatabaseService;
  cache: AudioCacheService;
  /** 抖音跨平台热歌池（REQ-2）；可选以兼容旧调用方 */
  hotPool?: DouyinHotPoolService;
}

/** 音源列表/搜索/解析/链接解析/开关 handler */
export function registerSourceHandlers(deps: SourceHandlerDeps): void {
  const { sources, db, cache, hotPool } = deps;

  ipcMain.handle(IPC.SOURCE_LIST, () => wrapIpc(() => sources.list()));

  ipcMain.handle(IPC.SOURCE_SEARCH, (_event, keyword: string, sourceId?: string) => wrapIpc(async () => {
    if (!keyword?.trim()) {
      return [];
    }
    return sources.search(keyword.trim(), sourceId);
  }));

  ipcMain.handle(IPC.SOURCE_RESOLVE, (_event, song: Song) => wrapIpc(async () => {
    if (!song?.id) {
      throw new Error('歌曲信息不完整，无法解析播放地址');
    }
    // 解析失败时由 resolvePlaybackUrl 统一回退到本地缓存（若开启且命中）
    return resolvePlaybackUrl(song, { sources, cache, db });
  }));

  ipcMain.handle(IPC.SOURCE_PARSE_URL, (_event, input: string) => wrapIpc(async () => {
    if (!input?.trim()) {
      return null;
    }
    return sources.parseUrl(input.trim());
  }));

  ipcMain.handle(IPC.SOURCE_TOGGLE, (_event, id: string, enabled: boolean) => wrapIpc(() => {
    sources.toggle(id, enabled);
    return undefined;
  }));

  // REQ-2：跨平台抖音热歌池（未注入服务时静默返回空池，不抛错）
  ipcMain.handle(IPC.SOURCE_DOUYIN_HOT_POOL, () => wrapIpc(async () => {
    if (!hotPool) {
      return [];
    }
    return hotPool.getHotPool();
  }));
}
