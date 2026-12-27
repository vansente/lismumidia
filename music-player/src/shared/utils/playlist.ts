import type { Playlist, Song } from '../types/models';

/** 歌单快照相关字段：适配器与展示层共享，避免重复实现匹配逻辑 */
export type PlaylistSnapshotFields = Pick<Playlist, 'songIds' | 'songs' | 'songMap'>;

function hasOwn(target: Record<string, Song>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/**
 * 按 songId 建立稀疏快照表：只收录 songIds 中存在的条目，
 * 且强制把快照 id 修正为对应 songId，避免旧数据 id 漂移导致前端匹配失败。
 * 快照与 songIds 按「索引」对应，因为 SQLite 每行 snapshot 与 songId 同行存储。
 */
export function buildPlaylistSongMap(
  songIds: string[],
  snapshots: Array<Song | null | undefined>,
): Record<string, Song> | undefined {
  const map: Record<string, Song> = {};
  songIds.forEach((songId, index) => {
    const snapshot = snapshots[index];
    if (!songId || !snapshot || !snapshot.id) {
      return;
    }
    map[songId] = snapshot.id === songId ? snapshot : { ...snapshot, id: songId };
  });
  return Object.keys(map).length > 0 ? map : undefined;
}

/**
 * 归一化歌单快照状态：以 songId 为唯一键，旧 songs 数组按 id 匹配（绝不按下标）。
 * - 全部 songIds 都有快照：songs 为与 songIds 同序同长的完整数组（兼容旧调用方）
 * - 部分/无快照：songs 置空，快照只放在 songMap 中，避免整体丢弃或顺序错位
 */
export function normalizePlaylistSnapshots(playlist: PlaylistSnapshotFields): Pick<Playlist, 'songs' | 'songMap'> {
  const ids = playlist.songIds ?? [];
  const idSet = new Set(ids);
  const map: Record<string, Song> = {};

  // songMap 是显式的 songId -> 快照映射，优先级最高
  for (const [songId, snapshot] of Object.entries(playlist.songMap ?? {})) {
    if (!idSet.has(songId) || !snapshot || !snapshot.id) {
      continue;
    }
    map[songId] = snapshot.id === songId ? snapshot : { ...snapshot, id: songId };
  }
  // 兼容旧数据：songs 数组按歌曲 id 匹配，不再依赖数组顺序
  for (const snapshot of playlist.songs ?? []) {
    if (!snapshot || !snapshot.id || !idSet.has(snapshot.id) || hasOwn(map, snapshot.id)) {
      continue;
    }
    map[snapshot.id] = snapshot;
  }

  if (ids.length === 0) {
    return { songs: [], songMap: undefined };
  }
  const complete = ids.every((songId) => hasOwn(map, songId));
  const songMap = Object.keys(map).length > 0 ? map : undefined;
  return {
    songs: complete ? ids.map((songId) => map[songId]) : undefined,
    songMap,
  };
}

/**
 * 还原歌单歌曲：快照优先（网络/B站歌曲不在曲库），缺失时按 id 回退曲库，
 * 输出顺序严格与 songIds 一致，无法还原的条目直接跳过。
 */
export function resolvePlaylistSongs(playlist: PlaylistSnapshotFields, librarySongs: Song[]): Song[] {
  const ids = playlist.songIds ?? [];
  const snapshotMap = normalizePlaylistSnapshots(playlist).songMap ?? {};
  const libraryById = new Map(librarySongs.map((song) => [song.id, song]));
  return ids
    .map((songId) => (hasOwn(snapshotMap, songId) ? snapshotMap[songId] : libraryById.get(songId)))
    .filter((song): song is Song => Boolean(song));
}
