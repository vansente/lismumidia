import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@shared/types/models';
import { DatabaseService } from '../../../main/services/DatabaseService';
import { api } from '../api';
import { useLibraryStore } from '../store/libraryStore';
import { usePlayerStore } from '../store/playerStore';

function song(id: string, filePath?: string): Song {
  return {
    id,
    title: `歌曲-${id}`,
    artist: '歌手',
    album: '专辑',
    duration: 100,
    source: 'local',
    ...(filePath ? { filePath } : {}),
    addedAt: 1,
  };
}

/** 记录所有 SQL 的 SQLite 假实现：只验证「删了什么」，不依赖原生模块 */
class FakeSqlite {
  readonly calls: Array<{ sql: string; kind: string }> = [];

  exec(sql: string): void {
    this.calls.push({ sql, kind: 'exec' });
  }

  prepare(sql: string): unknown {
    this.calls.push({ sql, kind: 'prepare' });
    return {
      all: (): unknown[] => (/PRAGMA table_info/.test(sql)
        ? [{ name: 'id' }, { name: 'identityKey' }, { name: 'name' }, { name: 'song' }, { name: 'dedupeKey' }]
        : []),
      get: (): unknown => undefined,
      run: (): void => undefined,
    };
  }

  transaction<T>(fn: () => T): () => T {
    return fn;
  }

  close(): void {
    // 假实现无需释放资源
  }
}

/** electron-store 内存假实现，用于覆盖 JSON 适配器 */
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

describe('DatabaseService - SQLite 适配器只动 songs 表', () => {
  const sqlitePath = nodeRequire.resolve('better-sqlite3');
  const originalEntry = nodeRequire.cache[sqlitePath];
  let fake: FakeSqlite;

  beforeEach(() => {
    fake = new FakeSqlite();
    nodeRequire.cache[sqlitePath] = {
      id: sqlitePath,
      filename: sqlitePath,
      loaded: true,
      exports: class {
        constructor() {
          return fake;
        }
      },
    } as unknown as NodeModule;
  });

  afterEach(() => {
    if (originalEntry) {
      nodeRequire.cache[sqlitePath] = originalEntry;
    } else {
      delete nodeRequire.cache[sqlitePath];
    }
  });

  it('clearSongs 只执行 DELETE FROM songs，不碰收藏/歌单/歌词/队列/历史', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.clearSongs();

    const deleteStatements = fake.calls.filter((call) => /^DELETE FROM /i.test(call.sql)).map((call) => call.sql);
    expect(deleteStatements).toEqual(['DELETE FROM songs']);
    expect(deleteStatements.some((sql) => /favorites|playlist_songs|lyric_cache|queue_state|history/.test(sql))).toBe(false);
  });

  it('deleteSong 收敛为只删 songs 表记录（无级联）', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.deleteSong('s1');

    const deleteStatements = fake.calls.filter((call) => /^DELETE FROM /i.test(call.sql)).map((call) => call.sql);
    expect(deleteStatements).toEqual(['DELETE FROM songs WHERE id = ?']);
  });
});

describe('DatabaseService - JSON 适配器只动 songs 数据', () => {
  const storePath = nodeRequire.resolve('electron-store');
  const originalEntry = nodeRequire.cache[storePath];

  beforeEach(() => {
    nodeRequire.cache[storePath] = {
      id: storePath,
      filename: storePath,
      loaded: true,
      exports: class extends FakeStore {},
    } as unknown as NodeModule;
  });

  afterEach(() => {
    if (originalEntry) {
      nodeRequire.cache[storePath] = originalEntry;
    } else {
      delete nodeRequire.cache[storePath];
    }
  });

  it('clearSongs 清空 songs 但保留收藏/歌单/歌词缓存/队列/历史', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.upsertSong(song('s1'));
    db.upsertSong(song('s2'));
    const playlist = db.createPlaylist('我的歌单');
    db.addToPlaylist(playlist.id, 's1');
    db.toggleFavorite('s1');
    db.saveLyric({ songId: 's1', lines: [{ time: 0, text: '词' }], offsetMs: 0, source: 'local' });
    db.saveQueue(['s1', 's2']);
    db.addHistory('s1');

    db.clearSongs();

    expect(db.listSongs()).toEqual([]);
    expect(db.listPlaylists()[0].songIds).toEqual(['s1']);
    expect(db.listFavorites().map((item) => item.id)).toEqual(['s1']);
    expect(db.getLyric('s1')?.lines[0].text).toBe('词');
    expect(db.getQueue()).toEqual(['s1', 's2']);
    expect(db.listRecent()[0].songId).toBe('s1');
  });

  it('removeSong 只移除曲库记录，歌单快照与收藏不受影响', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.upsertSong(song('s1'));
    db.upsertSong(song('s2'));
    const playlist = db.createPlaylist('我的歌单');
    db.addToPlaylist(playlist.id, 's1');
    db.toggleFavorite('s1');
    db.saveLyric({ songId: 's1', lines: [{ time: 0, text: '词' }], offsetMs: 0, source: 'local' });

    db.deleteSong('s1');

    expect(db.listSongs().map((item) => item.id)).toEqual(['s2']);
    expect(db.listPlaylists()[0].songIds).toEqual(['s1']);
    expect(db.listFavorites().map((item) => item.id)).toEqual(['s1']);
    expect(db.getLyric('s1')?.lines[0].text).toBe('词');
  });
});

describe('libraryStore.clearAll - UI 状态与播放器互不干扰', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  });

  it('调用 LIB_CLEAR 后只清空曲库列表，当前播放与队列保持原样', async () => {
    const clearSpy = vi.spyOn(api.library, 'clear').mockResolvedValue(undefined);
    const current = song('playing');
    useLibraryStore.setState({ songs: [song('a'), song('b')] });
    usePlayerStore.setState({ current, queue: [current], currentIndex: 0, playing: true });

    await useLibraryStore.getState().clearAll();

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(useLibraryStore.getState().songs).toEqual([]);
    expect(usePlayerStore.getState().current).toBe(current);
    expect(usePlayerStore.getState().queue).toEqual([current]);
    expect(usePlayerStore.getState().playing).toBe(true);
  });
});
