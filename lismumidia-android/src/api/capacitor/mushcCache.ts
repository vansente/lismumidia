import type { AudioCacheStats, CachedAudioInfo } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import {
  audioCacheCandidateNames,
  audioCacheExtensionFromMime,
  audioCacheKey,
  audioCacheIdentity,
  isCacheableSong,
  isCacheableRange,
} from '@shared/utils/audioCache';
import { MushcCachePlugin } from './plugins';

/**
 * mushc 缓存服务：在应用数据目录下的 mushc 容器里缓存听过的音乐。
 * - 播放链路在解析直链时把 cacheKey/扩展名/标题/歌手交给 AudioProxyPlugin，
 *   完整流旁路写入 mushc 容器（SQLite BLOB），不额外占用外部存储。
 * - 播放前先查询缓存：命中则把 BLOB 物化为 files/mushc-cache/<key>.<ext>，
 *   返回 file:// 地址直接交给 <audio>，无需再次联网解析。
 * 非原生平台（开发/Web）全部安全降级为无缓存。
 */
export class MushcCacheService {
  private async ensure(): Promise<boolean> {
    if (!MushcCachePlugin) {
      return false;
    }
    try {
      await MushcCachePlugin.ensure();
      return true;
    } catch {
      return false;
    }
  }

  /** 播放前查询缓存：命中返回可直接交给 <audio> 的 file:// 地址 */
  async get(song: Song): Promise<CachedAudioInfo | null> {
    if (!MushcCachePlugin || !isCacheableSong(song)) {
      return null;
    }
    const key = audioCacheKey(song);
    for (const candidate of audioCacheCandidateNames(song)) {
      const hitKey = candidate.replace(/\.[^.]+$/, '');
      try {
        const result = await MushcCachePlugin.materialize({ key: hitKey });
        if (result && result.url) {
          return { path: result.path, url: result.url, size: result.size };
        }
      } catch {
        // 单个候选失败尝试下一个扩展名
      }
    }
    // 兜底：直接按主键尝试
    try {
      const result = await MushcCachePlugin.materialize({ key });
      if (result && result.url) {
        return { path: result.path, url: result.url, size: result.size };
      }
    } catch {
      // 无缓存
    }
    return null;
  }

  /** 缓存文件扩展名与 MIME，供注册代理时写入容器 */
  describe(song: Song, mime: string | null): { key: string; ext: string; mime: string } {
    return {
      key: audioCacheKey(song),
      ext: audioCacheExtensionFromMime(mime),
      mime: (mime ?? '').split(';')[0],
    };
  }

  async clear(): Promise<number> {
    if (!MushcCachePlugin) {
      return 0;
    }
    try {
      const result = await MushcCachePlugin.clear();
      return typeof result?.removed === 'number' ? result.removed : 0;
    } catch {
      return 0;
    }
  }

  async stats(): Promise<AudioCacheStats> {
    if (!MushcCachePlugin) {
      return { dir: '', fileCount: 0, totalBytes: 0 };
    }
    try {
      const result = await MushcCachePlugin.stats();
      return {
        dir: result?.dir ?? '',
        fileCount: typeof result?.fileCount === 'number' ? result.fileCount : 0,
        totalBytes: typeof result?.totalBytes === 'number' ? result.totalBytes : 0,
      };
    } catch {
      return { dir: '', fileCount: 0, totalBytes: 0 };
    }
  }

  /** 本次流是否应写入缓存（只缓存完整流；拖动分片跳过） */
  shouldCacheRange(range?: string | null): boolean {
    return isCacheableRange(range);
  }

  /** 曲目身份串（调试/日志用） */
  identity(song: Song): string {
    return audioCacheIdentity(song);
  }
}

export const mushcCacheService = new MushcCacheService();
