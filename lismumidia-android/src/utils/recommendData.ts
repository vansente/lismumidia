/**
 * 推荐音乐预置数据入口（UPGRADE2）。
 * 类型与预置数据统一来源于 @shared/config/rankings，既有引用保持零改动；
 * 真实榜单由主进程 RankingService 抓取后经 IPC 覆盖这里的预置内容。
 */

import { PRESET_SECTIONS } from '@shared/config/rankings';
import type { RecommendTrack } from '@shared/config/rankings';

export type { RecommendTrack, RecommendSection } from '@shared/config/rankings';

/** 保留原导出名：断网/异常时的回退数据（来源标签为 preset） */
export const RECOMMEND_SECTIONS = PRESET_SECTIONS;

/** 检索关键词：歌名 + 歌手，提高聚合搜索命中率 */
export function recommendSearchQuery(item: RecommendTrack): string {
  return `${item.title} ${item.artist}`.trim();
}
