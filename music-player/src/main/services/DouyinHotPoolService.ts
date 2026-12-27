import type { Song } from '../../shared/types/models';
import { buildCrossPlatformHotPool, CROSS_PLATFORM_HOT_POOL_LIMIT } from '../../shared/utils/douyinHot';
import log from '../utils/logger';
import type { SourceManager } from './SourceManager';

/** 定向检索的三平台（不调用抖音站内搜索、不伪造签名） */
export const DOUYIN_HOT_POOL_SOURCE_IDS = ['netease-search', 'qq', 'kugou'] as const;

/** 关键词组合（Q-1：1~3 个） */
export const DOUYIN_HOT_POOL_KEYWORDS = ['抖音热歌', '抖音神曲', '抖音热门歌曲'] as const;

export const HOT_POOL_LIMIT = CROSS_PLATFORM_HOT_POOL_LIMIT;
export const HOT_POOL_TTL_MS = 30 * 60 * 1000;

interface CachedPool {
  songs: Song[];
  fetchedAt: number;
}

/**
 * 抖音热歌内容池（UPGRADE4 REQ-2，Q-1/Q-2 裁决）：
 * 主进程按关键词经 SourceManager 定向三平台（网易云/QQ/酷狗）检索 → 合并去重 →
 * 上限 30 → 进程内 TTL 30min 缓存；失败静默降级为空池、不写坏缓存。
 *
 * 与既有 RECOMMEND_DOUYIN_HOT / fetchDouyinHotPool（UPGRADE2 抖音站内随机播放）**隔离并存**，
 * 本服务不调用、不修改该既有能力。
 */
export class DouyinHotPoolService {
  private readonly cache = new Map<string, CachedPool>();
  private static readonly CACHE_KEY = 'cross-platform-hot-pool';

  constructor(
    private readonly sources: SourceManager,
    private readonly now: () => number = Date.now,
  ) {}

  /** 命中 TTL 缓存直接返回；过期/强制刷新时重新拉取，失败静默降级 */
  async getHotPool(force = false): Promise<Song[]> {
    const cached = this.cache.get(DouyinHotPoolService.CACHE_KEY);
    if (
      !force
      && cached
      && cached.songs.length > 0
      && this.now() - cached.fetchedAt < HOT_POOL_TTL_MS
    ) {
      return cached.songs;
    }
    return this.collect(cached);
  }

  /** 关键词 × 三平台定向聚合；任一源失败只跳过该组，全部失败保留旧缓存或空池 */
  private async collect(cached?: CachedPool): Promise<Song[]> {
    const collected: Song[] = [];
    try {
      for (const keyword of DOUYIN_HOT_POOL_KEYWORDS) {
        const settled = await Promise.allSettled(
          DOUYIN_HOT_POOL_SOURCE_IDS.map((sourceId) => this.sources.search(keyword, sourceId)),
        );
        for (const outcome of settled) {
          if (outcome.status === 'fulfilled' && Array.isArray(outcome.value)) {
            collected.push(...outcome.value);
          }
        }
        // 池子已足够大时提前 break，降低触发风控的概率
        if (collected.length >= HOT_POOL_LIMIT * 2) {
          break;
        }
      }
      const pool = buildCrossPlatformHotPool(collected, HOT_POOL_LIMIT);
      if (pool.length === 0) {
        throw new Error('热歌池聚合结果为空');
      }
      this.cache.set(DouyinHotPoolService.CACHE_KEY, { songs: pool, fetchedAt: this.now() });
      return pool;
    } catch (error) {
      // 失败静默降级：保留旧缓存，否则空池；不写坏缓存、不抛未捕获异常
      log.warn('抖音热歌池拉取失败，已静默降级', error);
      return cached?.songs ?? [];
    }
  }
}
