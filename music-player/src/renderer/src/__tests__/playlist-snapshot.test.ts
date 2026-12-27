import { createRequire } from 'node:module';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Playlist, Song } from '@shared/types/models';
import {
  buildPlaylistSongMap,
  normalizePlaylistSnapshots,
  resolvePlaylistSongs,
} from '@shared/utils/playlist';
import { parseHistorySnapshot } from '@shared/utils/history';
import { DatabaseService } from '../../../main/services/DatabaseService';

/**
 * 「我的歌单显示不完整」回归：
 * 快照按 songId 建稀疏表，部分缺失时逐条回退曲库；同时验证 JSON 兜底适配器
 * 的写入/移除路径与快照保持同步（通过 require.cache 注入内存 electron-store）。
 */
class FakeStore {
  private readonly data: Record<string, unknown>;
  constructor(options: { defaults?: Record<string, unknown> } = {}) {
    this.data = { ...(options.defaults ?? {}) };
  }
  get(key: string): unknown {
    return this.data[key];
  }
  set(keyOrObject: string | Record<string, unknown>, value?: unknown): void {
    if (typeof keyOrObject === 'string') {
      this.data[keyOrObject] = value;
    } else {
      Object.assign(this.data, keyOrObject);
    }
  }
}

const nodeRequire = createRequire(import.meta.url);
const instances: FakeStore[] = [];

beforeAll(() => {
  class TrackedFakeStore extends FakeStore {
    constructor(options: { defaults?: Record<string, unknown> } = {}) {
      super(options);
      instances.push(this);
    }
  }
  const storePath = nodeRequire.resolve('electron-store');
  nodeRequire.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: TrackedFakeStore,
  } as unknown as NodeModule;
});

beforeEach(() => { instances.length = 0; });

function makeSong(id: string, title: string, source: Song['source'] = 'network'): Song {
  return {
    id,
    title,
    artist: '歌手',
    album: '',
    duration: 180,
    source,
    sourceId: source === 'network' ? 'bilibili' : undefined,
    bvid: source === 'network' ? `BV${id}` : undefined,
    addedAt: Date.now(),
  };
}

function basePlaylist(songIds: string[]): Playlist {
  const now = Date.now();
  return { id: 'p1', name: '天下无双', songIds, isSystem: false, createdAt: now, updatedAt: now };
}

describe('歌单快照 - songId 映射', () => {
  it('部分快照缺失：仍逐条还原，数量与 songIds 一致', () => {
    const songMap = buildPlaylistSongMap(
      ['a', 'b', 'c'],
      [makeSong('a', 'A'), undefined, { ...makeSong('c', 'C'), id: 'drifted-id' }],
    );
    expect(Object.keys(songMap ?? {})).toEqual(['a', 'c']);
    expect(songMap?.c.id).toBe('c'); // id 漂移时按 songId 修正

    const playlist = { ...basePlaylist(['a', 'b', 'c']), songMap };
    const resolved = resolvePlaylistSongs(playlist, [makeSong('b', '本地B', 'local')]);
    expect(resolved.map((song) => song.id)).toEqual(['a', 'b', 'c']);
    expect(resolved).toHaveLength(playlist.songIds.length);
  });

  it('全部有快照：songs 保持与 songIds 同序同长', () => {
    const songs = [makeSong('a', 'A'), makeSong('b', 'B'), makeSong('c', 'C')];
    const songMap = buildPlaylistSongMap(['a', 'b', 'c'], songs);
    const normalized = normalizePlaylistSnapshots({ songIds: ['a', 'b', 'c'], songMap });
    expect(normalized.songs?.map((song) => song.id)).toEqual(['a', 'b', 'c']);
    expect(resolvePlaylistSongs({ ...basePlaylist(['a', 'b', 'c']), ...normalized }, []))
      .toHaveLength(3);
  });

  it('无快照：回退曲库按 id 还原', () => {
    const playlist = basePlaylist(['local-1', 'local-2']);
    const library = [makeSong('local-2', 'B', 'local'), makeSong('local-1', 'A', 'local')];
    expect(resolvePlaylistSongs(playlist, library).map((song) => song.title)).toEqual(['A', 'B']);
  });

  it('旧 songs 数组错位：按 id 匹配而非按下标', () => {
    const playlist: Playlist = {
      ...basePlaylist(['a', 'b', 'c']),
      songs: [makeSong('c', 'C'), makeSong('a', 'A')],
    };
    const normalized = normalizePlaylistSnapshots(playlist);
    expect(normalized.songs).toBeUndefined();
    expect(Object.keys(normalized.songMap ?? {}).sort()).toEqual(['a', 'c']);
    expect(resolvePlaylistSongs({ ...playlist, ...normalized }, [makeSong('b', 'B', 'local')])
      .map((song) => song.id)).toEqual(['a', 'b', 'c']);
  });

  it('快照与曲库都缺失的条目被跳过，显示数量始终等于列表长度', () => {
    const playlist: Playlist = {
      ...basePlaylist(['a', 'missing']),
      songs: [makeSong('a', 'A')],
    };
    const resolved = resolvePlaylistSongs(playlist, []);
    expect(resolved.map((song) => song.id)).toEqual(['a']);
    expect(resolved).toHaveLength(1);
  });
});

describe('歌单快照 - 持久化适配器', () => {
  it('部分快照缺失的旧数据仍可完整还原（JSON 适配器）', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    expect(instances.length).toBe(1);

    const local = makeSong('local-1', '本地歌曲', 'local');
    db.upsertSong(local);
    const playlist = db.createPlaylist('天下无双');
    db.addToPlaylist(playlist.id, makeSong('net-1', 'B站视频'));
    db.addToPlaylist(playlist.id, 'local-1');

    // 模拟旧数据：local-1 的快照丢失，但 songIds 仍保留
    const store = instances[instances.length - 1];
    const stored = store.get('playlists') as Playlist[];
    const songMap = { ...(stored[0].songMap ?? {}) };
    delete songMap['local-1'];
    store.set('playlists', [{ ...stored[0], songMap, songs: undefined }]);

    const restored = db.listPlaylists()[0];
    expect(restored.songIds).toEqual(['net-1', 'local-1']);
    expect(restored.songs).toBeUndefined();
    expect(Object.keys(restored.songMap ?? {})).toEqual(['net-1']);
    expect(resolvePlaylistSongs(restored, db.listSongs()).map((song) => song.id))
      .toEqual(['net-1', 'local-1']);
    db.close();
  });

  it('移出歌曲后 songIds、songs 与 songMap 同步移除', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const playlist = db.createPlaylist('测试歌单');
    db.addToPlaylist(playlist.id, makeSong('n1', '歌曲1'));
    db.addToPlaylist(playlist.id, makeSong('n2', '歌曲2'));
    expect(db.listPlaylists()[0].songs?.map((song) => song.id)).toEqual(['n1', 'n2']);

    db.removeFromPlaylist(playlist.id, 'n1');
    const after = db.listPlaylists()[0];
    expect(after.songIds).toEqual(['n2']);
    expect(after.songs?.map((song) => song.id)).toEqual(['n2']);
    expect(Object.keys(after.songMap ?? {})).toEqual(['n2']);
    db.close();
  });

  it('无有效 id 的歌曲不会写入歌单，避免快照匹配失败', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const playlist = db.createPlaylist('测试歌单');
    expect(() => db.addToPlaylist(playlist.id, { ...makeSong('', '无ID') }))
      .toThrow('歌曲缺少有效 id');
    expect(db.listPlaylists()[0].songIds).toEqual([]);
    db.close();
  });
});

describe('歌单快照 - 原 Bug 场景与边界补充', () => {
  it('3 首歌仅 1 首有快照、其余不在曲库：计数与列表同为 1 首', () => {
    // 复现用户截图：歌单声明 3 首，但只有 1 首网络歌曲留有快照，另 2 首已不在曲库
    const playlist: Playlist = {
      ...basePlaylist(['net-1', 'lost-1', 'lost-2']),
      songs: [makeSong('net-1', '仅存的网络歌曲')],
    };
    const library = [makeSong('unrelated', '曲库里不相干的歌', 'local')];

    // 模拟 PlaylistPanel：左侧计数与右侧列表各自调用同一个还原函数
    const leftCount = resolvePlaylistSongs(playlist, library).length;
    const rightList = resolvePlaylistSongs(playlist, library);

    expect(rightList.map((song) => song.id)).toEqual(['net-1']);
    expect(rightList).toHaveLength(1);
    expect(leftCount).toBe(rightList.length); // 不再出现「计数 3、列表 1」
  });

  it('空歌单：还原结果为空，不产生空快照', () => {
    const playlist = basePlaylist([]);
    expect(resolvePlaylistSongs(playlist, [makeSong('x', 'X', 'local')])).toEqual([]);
    expect(normalizePlaylistSnapshots(playlist)).toEqual({ songs: [], songMap: undefined });
  });

  it('songMap 中快照 id 漂移会被强制修正，且非 songIds 的条目被丢弃', () => {
    const playlist: Playlist = {
      ...basePlaylist(['a', 'b']),
      songMap: {
        a: { ...makeSong('stale-a', 'A'), id: 'stale-a' },
        b: { ...makeSong('b', 'B') },
        ghost: makeSong('ghost', '幽灵歌曲'),
      },
    };
    const normalized = normalizePlaylistSnapshots(playlist);
    expect(normalized.songs?.map((song) => song.id)).toEqual(['a', 'b']);
    expect(normalized.songMap?.a.id).toBe('a');
    expect(normalized.songMap?.ghost).toBeUndefined();
    expect(Object.keys(normalized.songMap ?? {}).sort()).toEqual(['a', 'b']);
  });

  it('重复 songId 不崩溃且快照按 id 唯一，输出顺序仍与 songIds 一致', () => {
    const playlist: Playlist = {
      ...basePlaylist(['a', 'a', 'b']),
      songMap: { a: makeSong('a', 'A'), b: makeSong('b', 'B') },
    };
    expect(() => resolvePlaylistSongs(playlist, [])).not.toThrow();
    expect(normalizePlaylistSnapshots(playlist).songs?.map((song) => song.id)).toEqual(['a', 'a', 'b']);
    // 曲库回退同样按 id，不会因重复项错位
    expect(resolvePlaylistSongs(basePlaylist(['a', 'a']), [makeSong('a', 'A', 'local')])
      .map((song) => song.id)).toEqual(['a', 'a']);
  });

  it('损坏 JSON 快照逐条跳过，不影响同歌单其它歌曲', () => {
    // 模拟 SQLite 行快照：一行损坏、一行合法，逐条 parseHistorySnapshot 后再建表
    const validSong = makeSong('b', 'B');
    const parsed = [
      parseHistorySnapshot('{not-json'),
      parseHistorySnapshot(JSON.stringify(validSong)),
      parseHistorySnapshot(JSON.stringify({ title: '没有 id 的快照' })),
    ];
    const songMap = buildPlaylistSongMap(['a', 'b', 'c'], parsed);
    expect(Object.keys(songMap ?? {})).toEqual(['b']);
    expect(resolvePlaylistSongs({ ...basePlaylist(['a', 'b', 'c']), songMap }, []))
      .toEqual([validSong]);
  });
});
