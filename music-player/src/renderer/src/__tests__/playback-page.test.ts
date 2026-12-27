import { describe, expect, it } from 'vitest';
import type { PlayHistoryItem, Song } from '@shared/types/models';
import { getPlayingSong, getUpcomingSongs, resolveHistorySongs } from '../utils/playback';

function song(id: string, title: string, extra: Partial<Song> = {}): Song {
  return {
    id,
    title,
    artist: '歌手',
    album: '专辑',
    duration: 200,
    source: 'local',
    addedAt: 1,
    ...extra,
  };
}

describe('播放列表 - 当前播放', () => {
  it('优先使用 store.current', () => {
    const current = song('cur', '正在播放');
    const queue = [song('a', 'a'), song('b', 'b')];
    expect(getPlayingSong(current, queue, 0)).toBe(current);
  });

  it('current 为空时回退队列当前下标', () => {
    const queue = [song('a', 'a'), song('b', 'b')];
    expect(getPlayingSong(null, queue, 1)).toBe(queue[1]);
  });

  it('无当前曲目且下标越界时返回 null', () => {
    expect(getPlayingSong(null, [], -1)).toBeNull();
    expect(getPlayingSong(null, [song('a', 'a')], 5)).toBeNull();
  });
});

describe('播放列表 - 即将播放', () => {
  it('返回当前下标之后的所有歌曲', () => {
    const queue = [song('a', 'a'), song('b', 'b'), song('c', 'c'), song('d', 'd')];
    expect(getUpcomingSongs(queue, 1).map((item) => item.id)).toEqual(['c', 'd']);
  });

  it('当前为最后一曲时返回空', () => {
    const queue = [song('a', 'a'), song('b', 'b')];
    expect(getUpcomingSongs(queue, 1)).toEqual([]);
  });

  it('尚未开始播放（下标为 -1）时返回空', () => {
    expect(getUpcomingSongs([song('a', 'a')], -1)).toEqual([]);
  });
});

describe('播放列表 - 历史播放记录', () => {
  it('优先用歌曲快照还原，网络歌曲也能显示', () => {
    const net = song('net-1', '网络歌曲', { source: 'network', sourceId: 'douyin' });
    const recent: PlayHistoryItem[] = [{ songId: 'net-1', playedAt: 1, song: net }];
    expect(resolveHistorySongs(recent, []).map((item) => item.title)).toEqual(['网络歌曲']);
  });

  it('快照缺失时回退曲库按 id 查找', () => {
    const local = song('local-1', '本地歌曲');
    const recent: PlayHistoryItem[] = [
      { songId: 'local-1', playedAt: 2 },
      { songId: 'missing', playedAt: 1 },
    ];
    expect(resolveHistorySongs(recent, [local]).map((item) => item.id)).toEqual(['local-1']);
  });

  it('按曲目身份去重，网络歌曲重复 id 不产生多条', () => {
    const a = song('id-a', 'Waiting', { source: 'network', sourceId: 'douyin', artist: '歌手' });
    const b = song('id-b', 'Waiting', { source: 'network', sourceId: 'douyin', artist: '歌手' });
    const recent: PlayHistoryItem[] = [
      { songId: 'id-a', playedAt: 2, song: a },
      { songId: 'id-b', playedAt: 1, song: b },
    ];
    expect(resolveHistorySongs(recent, [])).toHaveLength(1);
  });
});
