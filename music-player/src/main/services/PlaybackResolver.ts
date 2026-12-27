import type { Song } from '../../shared/types/models';
import type { DatabaseService } from './DatabaseService';
import type { SourceManager } from './SourceManager';

/** 解析播放地址的依赖（窄接口，便于单测注入） */
export interface PlaybackResolveDeps {
  sources: Pick<SourceManager, 'resolve'>;
  cache: Pick<import('./AudioCacheService').AudioCacheService, 'getInfo'>;
  db?: Pick<DatabaseService, 'upsertSong'>;
}

/**
 * 统一的播放地址解析入口：
 * 1. 在线解析成功 → 写回代理地址（重启后可继续播放）；
 * 2. 在线解析失败 → 开启缓存且命中时返回本地 file:// URL，实现离线回退；
 * 3. 都没有 → 抛出原错误，由 IPC 层转成中文提示。
 *
 * 回退放在主进程而非渲染层，保证所有调用 resolve 的路径都一致受益，
 * 且不会被渲染组件的卸载/竞态打断。
 */
export async function resolvePlaybackUrl(
  song: Song,
  deps: PlaybackResolveDeps,
): Promise<string> {
  try {
    const remoteUrl = await deps.sources.resolve(song);
    deps.db?.upsertSong({ ...song, remoteUrl });
    return remoteUrl;
  } catch (error) {
    const cached = deps.cache.getInfo(song);
    if (cached?.url) {
      return cached.url;
    }
    throw error;
  }
}
