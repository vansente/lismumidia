import type { Song } from '../types/models';
import { songIdentityKey } from './libraryIdentity';
import { shuffleSongs } from './shuffle';

/** 抖音热歌内容池关键词：只用公开搜索页，不碰被风控的热搜接口 */
export const DOUYIN_HOT_KEYWORDS = ['抖音热门歌曲', '抖音热歌'] as const;

/** 抖音随机播放池上限（Q-5） */
export const DOUYIN_HOT_LIMIT = 20;

/**
 * 抖音热歌成池：按 douyinId || id 去重 → 上限 → Fisher-Yates 洗牌。
 * 纯函数，不改入参数组；主进程成池后由渲染层 playQueue(pool, 0) 顺序播放。
 */
export function buildDouyinHotPool(songs: readonly Song[], limit: number = DOUYIN_HOT_LIMIT): Song[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : DOUYIN_HOT_LIMIT;
  const seen = new Set<string>();
  const unique: Song[] = [];
  for (const song of songs ?? []) {
    const key = String(song?.douyinId || song?.id || '').trim();
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(song);
  }
  return shuffleSongs(unique).slice(0, safeLimit);
}

/** 跨平台热歌池上限（Q-1：≤30 首） */
export const CROSS_PLATFORM_HOT_POOL_LIMIT = 30;

/**
 * UPGRADE4 REQ-2 跨平台热歌池成池（新增纯函数，**不改** buildDouyinHotPool）：
 * 按全应用统一身份键 songIdentityKey 去重 → 上限 30 → 不洗牌（保留本地过滤稳定性）。
 * 与既有抖音站内随机池 buildDouyinHotPool 隔离，互不调用、互不回归。
 */
export function buildCrossPlatformHotPool(
  songs: readonly Song[],
  limit: number = CROSS_PLATFORM_HOT_POOL_LIMIT,
): Song[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : CROSS_PLATFORM_HOT_POOL_LIMIT;
  const seen = new Set<string>();
  const unique: Song[] = [];
  for (const song of songs ?? []) {
    if (!song) {
      continue;
    }
    const identity = songIdentityKey(song);
    if (seen.has(identity)) {
      continue;
    }
    seen.add(identity);
    unique.push(song);
    if (unique.length >= safeLimit) {
      break;
    }
  }
  return unique;
}
