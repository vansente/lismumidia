import type { Song } from '@shared/types/models';
import { songIdentityKey } from '@shared/utils/libraryIdentity';

/** 音源插件 id → 结果列表徽标文案 */
export const SOURCE_BADGE_LABELS: Record<string, string> = {
  'public-api': 'Wikimedia',
  bilibili: 'B站',
  ccmixter: 'ccMixter',
  douyin: '抖音',
  'netease-search': '网易云',
  // UPGRADE4 REQ-1：四平台内置聚合新增 QQ / 酷狗来源徽标
  qq: 'QQ音乐',
  kugou: '酷狗音乐',
};

/** 取结果行的来源徽标文案，未知音源统一显示「网络音源」 */
export function sourceBadgeLabel(sourceId?: string): string {
  if (!sourceId) {
    return '网络音源';
  }
  return SOURCE_BADGE_LABELS[sourceId] ?? '网络音源';
}

/**
 * 渐进式搜索中追加某音源的返回：先按 song.id，再按全应用统一身份键去重。
 * 网易云搜索 song.id 是稳定身份键（netease-search:<id>），同一首歌被多个音源
 * 或多个搜索批次返回时不会重复显示；先返回的分组保持在前面。
 */
export function appendUniqueSongs(existing: Song[], incoming: Song[]): Song[] {
  const ids = new Set(existing.map((song) => song.id));
  const identities = new Set(existing.map((song) => songIdentityKey(song)));
  const added = incoming.filter((song) => {
    const identity = songIdentityKey(song);
    if (ids.has(song.id) || identities.has(identity)) {
      return false;
    }
    ids.add(song.id);
    identities.add(identity);
    return true;
  });
  return added.length > 0 ? [...existing, ...added] : existing;
}

/** UPGRADE5 REQ-4：搜索结果固定分组顺序，B站置顶；未知来源归入「其它」 */
export const SOURCE_GROUP_ORDER = ['bilibili', 'netease-search', 'qq', 'kugou'] as const;
export const OTHER_GROUP_RANK = SOURCE_GROUP_ORDER.length;

/** 聚合结果的单个来源分组 */
export interface SongGroup {
  sourceId: string;
  label: string;
  songs: Song[];
}

/**
 * 将聚合搜索结果按 sourceId 分组（纯函数，便于单测）：
 * 分组按 SOURCE_GROUP_ORDER 固定排序（B站置顶），组内与未知来源保持首次出现的稳定顺序。
 */
export function groupSongsBySource(songs: Song[]): SongGroup[] {
  const groups = new Map<string, SongGroup>();
  for (const song of songs) {
    const key = song.sourceId ?? 'unknown';
    let group = groups.get(key);
    if (!group) {
      group = { sourceId: key, label: sourceBadgeLabel(key), songs: [] };
      groups.set(key, group);
    }
    group.songs.push(song);
  }
  // Array.prototype.sort 自 ES2019 起稳定：同 rank 的未知来源保持首次出现顺序
  return Array.from(groups.values()).sort((left, right) => {
    const leftRank = (SOURCE_GROUP_ORDER as readonly string[]).indexOf(left.sourceId);
    const rightRank = (SOURCE_GROUP_ORDER as readonly string[]).indexOf(right.sourceId);
    return (leftRank < 0 ? OTHER_GROUP_RANK : leftRank) - (rightRank < 0 ? OTHER_GROUP_RANK : rightRank);
  });
}
