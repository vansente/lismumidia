import { describe, expect, it } from 'vitest';

import type { Song } from '@shared/types/models';
import {
  appendUniqueSongs,
  groupSongsBySource,
  sourceBadgeLabel,
} from '../utils/searchUtils';

function makeSong(id: string, sourceId: string): Song {
  return {
    id,
    title: `歌曲${id}`,
    artist: '歌手',
    album: '专辑',
    duration: 60,
    source: sourceId === 'bilibili' ? 'bilibili' : 'public',
    sourceId,
    addedAt: Date.now(),
  };
}

describe('全局搜索 - 聚合结果分组（纯函数）', () => {
  // UPGRADE5 REQ-4：分组固定排序 bilibili > ... > 其它，组内仍保持首次出现顺序
  it('按 sourceId 分组：B站置顶，组内保持首次出现顺序', () => {
    const songs = [
      makeSong('c1', 'ccmixter'),
      makeSong('b1', 'bilibili'),
      makeSong('c2', 'ccmixter'),
      makeSong('p1', 'public-api'),
      makeSong('b2', 'bilibili'),
    ];
    const groups = groupSongsBySource(songs);

    expect(groups.map((group) => group.sourceId)).toEqual(['bilibili', 'ccmixter', 'public-api']);
    expect(groups.map((group) => group.label)).toEqual(['B站', 'ccMixter', 'Wikimedia']);
    expect(groups[0].songs.map((song) => song.id)).toEqual(['b1', 'b2']);
    expect(groups[1].songs.map((song) => song.id)).toEqual(['c1', 'c2']);
    expect(groups[2].songs.map((song) => song.id)).toEqual(['p1']);
  });

  it('空结果返回空分组列表', () => {
    expect(groupSongsBySource([])).toEqual([]);
  });

  it('缺 sourceId 的歌曲归入 unknown 分组并使用兜底徽标', () => {
    const songs = [makeSong('x1', 'public-api')];
    const song: Song = { ...songs[0], sourceId: undefined };
    const groups = groupSongsBySource([song]);
    expect(groups).toHaveLength(1);
    expect(groups[0].sourceId).toBe('unknown');
    expect(groups[0].label).toBe('网络音源');
  });
});

describe('全局搜索 - 徽标文案', () => {
  it('未知音源统一显示「网络音源」', () => {
    expect(sourceBadgeLabel('bilibili')).toBe('B站');
    expect(sourceBadgeLabel('public-api')).toBe('Wikimedia');
    expect(sourceBadgeLabel('ccmixter')).toBe('ccMixter');
    expect(sourceBadgeLabel('new-source')).toBe('网络音源');
    expect(sourceBadgeLabel(undefined)).toBe('网络音源');
  });
});

describe('全局搜索 - 渐进追加', () => {
  it('appendUniqueSongs 按完成顺序追加，并按 song.id 去重', () => {
    const first = makeSong('a1', 'ccmixter');
    const duplicate = makeSong('a1', 'ccmixter');
    const second = makeSong('b1', 'bilibili');
    const merged = appendUniqueSongs([first], [duplicate, second]);
    expect(merged.map((song) => song.id)).toEqual(['a1', 'b1']);
    expect(appendUniqueSongs(merged, [duplicate])).toBe(merged);
    const groups = groupSongsBySource(merged);
    expect(groups.map((group) => group.sourceId)).toEqual(['bilibili', 'ccmixter']);
  });
});
