import { ipcMain } from 'electron';
import type { AudioCacheStats, CachedAudioInfo } from '../../shared/types/ipc';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import type { Song } from '../../shared/types/models';
import type { AudioCacheService } from '../services/AudioCacheService';
import type { DatabaseService } from '../services/DatabaseService';

export interface CacheHandlerDeps {
  cache: AudioCacheService;
  db: DatabaseService;
}

/** 播放缓存查询/清理/统计 handler；所有失败都经 wrapIpc 转成中文 IpcResult */
export function registerCacheHandlers(deps: CacheHandlerDeps): void {
  const { cache, db } = deps;

  ipcMain.handle(IPC.CACHE_GET, (_event, song: Song) => wrapIpc<CachedAudioInfo | null>(() => {
    if (!song?.id) {
      return null;
    }
    const info = cache.getInfo(song);
    // 缓存命中也算「拥有」这首歌：同步并入曲库（与历史命中共享身份键去重）
    if (info) {
      db.upsertLibraryAuto(song);
    }
    return info;
  }));

  ipcMain.handle(IPC.CACHE_CLEAR, () => wrapIpc<number>(() => cache.clear()));

  ipcMain.handle(IPC.CACHE_STATS, () => wrapIpc<AudioCacheStats>(() => cache.stats()));
}
