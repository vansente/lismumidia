import type { Song } from '../types/models';

/**
 * 收藏合并去重键（纯函数，不依赖 Capacitor/平台 API，便于单测与 Node 校验）。
 *
 * 去重优先级：song.id → identityKey → `${sourceId}:${bvid}` → 标题回退。
 * 同名但不同 BV 号的歌曲拥有不同的平台键，会被保留为不同歌曲。
 */

/** 平台稳定键：sourceId:bvid（小写归一）；无 bvid 时返回空串 */
export function favoritePlatformKey(song: Song): string {
  const source = (song.sourceId || song.source || '').trim().toLowerCase();
  const bvid = (song.bvid || '').trim().toLowerCase();
  return source && bvid ? `${source}:${bvid}` : '';
}

/** 标题回退键：仅用于没有平台稳定 id 的歌曲，避免同名同作者误判为不同曲目 */
export function favoriteTitleKey(song: Song): string {
  const source = (song.sourceId || song.source || '').trim().toLowerCase() || 'unknown';
  const title = (song.title || '').trim().toLowerCase();
  const artist = (song.artist || '').trim().toLowerCase();
  return `${source}:${title}:${artist}`;
}

export interface FavoriteMergeResult {
  favorites: Song[];
  added: number;
  skipped: number;
  total: number;
}

/**
 * 合并收藏：existing 原样保留在前，incoming 中未命中任一去重键的追加到末尾。
 * 不修改传入数组，也不改动其它数据（歌单/历史/队列由调用方原样写回）。
 */
export function mergeFavoriteSongs(existing: Song[], incoming: Song[]): FavoriteMergeResult {
  const favorites: Song[] = [...existing];
  const ids = new Set<string>();
  const identities = new Set<string>();
  const platforms = new Set<string>();
  const titles = new Set<string>();

  const addKeys = (song: Song): void => {
    if (song.id) {
      ids.add(song.id);
    }
    if (song.identityKey) {
      identities.add(song.identityKey.trim().toLowerCase());
    }
    const platform = favoritePlatformKey(song);
    if (platform) {
      platforms.add(platform);
    } else if (song.title) {
      titles.add(favoriteTitleKey(song));
    }
  };

  for (const song of existing) {
    addKeys(song);
  }

  let added = 0;
  let skipped = 0;
  for (const song of incoming) {
    const identity = song.identityKey ? song.identityKey.trim().toLowerCase() : '';
    const platform = favoritePlatformKey(song);
    const isDuplicate =
      (Boolean(song.id) && ids.has(song.id))
      || (Boolean(identity) && identities.has(identity))
      || (Boolean(platform) && platforms.has(platform))
      || (!platform && Boolean(song.title) && titles.has(favoriteTitleKey(song)));

    if (isDuplicate) {
      skipped += 1;
      continue;
    }
    favorites.push(song);
    addKeys(song);
    added += 1;
  }

  return { favorites, added, skipped, total: favorites.length };
}
