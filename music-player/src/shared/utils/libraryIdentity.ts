import type { PlayHistoryItem, Song } from '../types/models';

/**
 * 全应用唯一的歌曲身份键：播放历史、播放缓存、曲库并库共用同一套规则，
 * 杜绝「同一首歌三处去重规则漂移」。
 *
 * - 字符串：旧记录按 songId 兜底 → `id:<id>`
 * - PlayHistoryItem：有快照时按快照算，旧记录按 songId
 * - 本地曲：优先 filePath，无路径时用 id
 * - 网络曲：优先平台稳定 id（bvid / douyinId / neteaseSearchId / qqSongId / kugouFileHash），
 *   否则退化为「音源 + 标题 + 歌手 + 专辑」（大小写/空白归一）
 */
export function songIdentityKey(input: Song | PlayHistoryItem | string): string {
  if (typeof input === 'string') {
    return `id:${input}`;
  }
  if ('playedAt' in input && !('title' in input)) {
    return input.song ? songIdentityKey(input.song) : `id:${input.songId}`;
  }

  const song = input as Song;
  if (song.source === 'local') {
    return `local:${normalize(song.filePath) || normalize(song.id)}`;
  }

  const source = normalize(song.sourceId) || normalize(song.source) || 'unknown';
  // UPGRADE4 REQ-1：QQ/酷狗稳定 id 纳入同一身份键，不新增第五套去重规则
  const platformId = normalize(song.bvid)
    || normalize(song.douyinId)
    || normalize(song.neteaseSearchId)
    || normalize(song.qqSongId)
    || normalize(song.kugouFileHash);
  if (platformId) {
    return `${source}:${platformId}`;
  }
  return `${source}:${normalize(song.title)}:${normalize(song.artist)}:${normalize(song.album)}`;
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}
