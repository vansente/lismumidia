import type { PlayHistoryItem, Song } from '../types/models';
import { songIdentityKey } from './libraryIdentity';

/** 「最近播放」最多保留的条数，持久化层与展示层共用同一上限 */
export const HISTORY_LIMIT = 50;

/**
 * 历史去重键：本地歌曲按 id，网络歌曲按「音源 + BV号/标题 + 歌手」。
 * 网络歌曲的 id 每次搜索都会重新生成，按 songId 去重会留下大量重复条目，
 * 因此必须按可识别的曲目身份去重；旧记录（无快照）沿用 songId 兜底。
 */
export function historyDedupeKey(song: Song | PlayHistoryItem | string): string {
  return songIdentityKey(song);
}

/**
 * 构造写入历史的安全快照：去掉会过期的流代理地址；
 * B站直链的签名参数同样会过期，只保留 bvid 供 resolve 重新解析。
 */
export function toHistorySnapshot(song: Song): Song {
  const snapshot: Song = { ...song };
  delete snapshot.remoteUrl;
  // identityKey 是曲库持久化辅助字段，不进入历史/歌单/收藏快照
  delete snapshot.identityKey;
  if (snapshot.source === 'bilibili') {
    delete snapshot.rawUrl;
  }
  return snapshot;
}

/**
 * 从持久化数据恢复快照：历史为旧版本数据（无 song 字段）时返回 undefined，
 * 由展示层回退到曲库查找，保证升级后旧记录仍可见。
 */
export function parseHistorySnapshot(raw: unknown): Song | undefined {
  if (typeof raw !== 'string' || !raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Song>;
    if (parsed && typeof parsed.id === 'string' && typeof parsed.title === 'string') {
      return parsed as Song;
    }
  } catch {
    // 快照损坏不影响其他历史条目
  }
  return undefined;
}
