import type { PlayHistoryItem, Song } from '@shared/types/models';
import { historyDedupeKey } from '@shared/utils/history';

/** 当前播放曲目：优先用 store.current，回退到队列当前下标 */
export function getPlayingSong(current: Song | null, queue: Song[], currentIndex: number): Song | null {
  if (current) {
    return current;
  }
  if (currentIndex >= 0 && currentIndex < queue.length) {
    return queue[currentIndex];
  }
  return null;
}

/** 即将播放：队列中当前曲目之后的所有歌曲 */
export function getUpcomingSongs(queue: Song[], currentIndex: number): Song[] {
  if (currentIndex < 0) {
    return [];
  }
  return queue.slice(currentIndex + 1);
}

/**
 * 历史播放记录：优先用写入时的完整歌曲快照还原，
 * 快照缺失（旧数据）时才回退曲库按 id 查找，并按曲目身份去重。
 * 本地和网络/B站/在线歌曲都能正常显示，点击后走既有 resolve 链路播放。
 */
export function resolveHistorySongs(recent: PlayHistoryItem[], allSongs: Song[]): Song[] {
  const songById = new Map(allSongs.map((song) => [song.id, song]));
  const seen = new Set<string>();
  const result: Song[] = [];
  for (const item of recent) {
    const song = item.song ?? songById.get(item.songId);
    if (!song) {
      continue;
    }
    const key = historyDedupeKey(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(song);
  }
  return result;
}
