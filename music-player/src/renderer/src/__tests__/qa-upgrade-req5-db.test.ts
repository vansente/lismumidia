import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Song } from '@shared/types/models';
import { DatabaseService } from '../../../main/services/DatabaseService';

/** QA 补充：REQ-5 删除后重新入库、旧数据兜底去重、迁移不破坏收藏/歌单/历史 */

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
function installFakeStore(overrides: Record<string, unknown> = {}): void {
  const defaults: Record<string, unknown> = {
    songs: [],
    playlists: [],
    favorites: [],
    favoriteSnapshots: {},
    history: [],
    lyricCache: {},
    queue: [],
    ...overrides,
  };
  const storePath = nodeRequire.resolve('electron-store');
  const module = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: class extends FakeStore {
      constructor() {
        super({ defaults });
      }
    },
  } as unknown as NodeModule;
  delete nodeRequire.cache[storePath];
  nodeRequire.cache[storePath] = module;
}

function localSong(id: string, filePath: string): Song {
  return {
    id,
    title: `本地-${id}`,
    artist: '歌手',
    album: '',
    duration: 100,
    source: 'local',
    filePath,
    addedAt: 1,
  };
}

function networkSong(id: string, title = '同一首歌'): Song {
  return {
    id,
    title,
    artist: '歌手',
    album: '专辑',
    duration: 120,
    source: 'network',
    sourceId: 'ccmixter',
    remoteUrl: 'http://127.0.0.1:1234/stream/expired',
    addedAt: 1,
  };
}

describe('QA 补充 REQ-5 - 曲库并库边界', () => {
  beforeEach(() => {
    installFakeStore();
  });

  it('AC-5.6 删除自动并入的歌曲后再次播放会重新加入', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const song = networkSong('del-1');

    db.addHistory(song);
    expect(db.listSongs()).toHaveLength(1);
    const storedId = db.listSongs()[0].id;

    db.deleteSong(storedId);
    expect(db.listSongs()).toHaveLength(0);

    db.addHistory(networkSong('del-2'));
    expect(db.listSongs()).toHaveLength(1);
    expect(db.listSongs()[0].remoteUrl).toBeUndefined();
  });

  it('AC-5.5 升级前无 identityKey 的旧记录按身份键在读取端兜底去重', () => {
    const legacy1: Song = { ...networkSong('legacy-1', ' Waiting '), identityKey: undefined };
    const legacy2: Song = { ...networkSong('legacy-2', 'waiting'), identityKey: undefined };
    installFakeStore({ songs: [legacy1, legacy2] });

    const db = new DatabaseService(':memory:');
    db.init();
    expect(db.listSongs()).toHaveLength(1);
  });

  it('增量迁移不影响既有收藏 / 歌单 / 历史数据', () => {
    installFakeStore({
      favorites: ['legacy-fav'],
      playlists: [{ id: 'pl-1', name: '我的歌单', isSystem: false, createdAt: 1, updatedAt: 1, songIds: ['legacy-fav'] }],
      history: [{ songId: 'legacy-fav', playedAt: 1 }],
    });
    const db = new DatabaseService(':memory:');
    db.init();

    db.addHistory(localSong('new-song', 'D:\\music\\new.mp3'));

    expect(db.listSongs()).toHaveLength(1);
    expect(db.listRecent().some((item) => item.songId === 'legacy-fav')).toBe(true);
    const playlists = db.listPlaylists();
    expect(playlists.some((playlist) => playlist.id === 'pl-1')).toBe(true);
    // 旧收藏仍在集合中：再次 toggle 会返回 false（取消收藏）
    expect(db.toggleFavorite('legacy-fav')).toBe(false);
  });

  it('总开关关闭时缓存命中路径同样不入库，但历史记录仍写入', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.setAutoLibraryEnabled(false);

    db.upsertLibraryAuto(networkSong('cache-off'));
    db.addHistory(networkSong('history-off'));

    expect(db.listSongs()).toHaveLength(0);
    expect(db.listRecent()).toHaveLength(1);
  });

  it('总开关重新开启后恢复播放即入库', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.setAutoLibraryEnabled(false);
    db.addHistory(networkSong('off-again'));
    expect(db.listSongs()).toHaveLength(0);

    db.setAutoLibraryEnabled(true);
    db.addHistory(networkSong('on-again'));
    expect(db.listSongs()).toHaveLength(1);
  });
});
