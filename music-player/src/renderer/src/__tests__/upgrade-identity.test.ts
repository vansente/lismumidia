import { createRequire } from 'node:module';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Song } from '@shared/types/models';
import { audioCacheIdentity, audioCacheKey } from '@shared/utils/audioCache';
import { historyDedupeKey, toHistorySnapshot } from '@shared/utils/history';
import { songIdentityKey } from '@shared/utils/libraryIdentity';
import { DatabaseService } from '../../../main/services/DatabaseService';

/** JSON 适配器内存替身：与既有数据库回归测试同一注入方式 */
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
beforeAll(() => {
  const storePath = nodeRequire.resolve('electron-store');
  nodeRequire.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: FakeStore,
  } as unknown as NodeModule;
});
beforeEach(() => {
  const storePath = nodeRequire.resolve('electron-store');
  delete nodeRequire.cache[storePath];
  nodeRequire.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: FakeStore,
  } as unknown as NodeModule;
});

function networkSong(id: string, title = '同一首歌', sourceId = 'ccmixter'): Song {
  return {
    id,
    title,
    artist: '歌手',
    album: '',
    duration: 123,
    source: 'network',
    sourceId,
    rawUrl: 'https://example.com/signed',
    remoteUrl: 'http://127.0.0.1:1234/stream/expired',
    addedAt: Date.now(),
  };
}

function localSong(id: string, filePath: string): Song {
  return {
    id, title: `本地${id}`, artist: '歌手', album: '', duration: 100,
    source: 'local', filePath, addedAt: Date.now(),
  };
}

describe('升级 REQ-5 - 统一身份键', () => {
  it('本地曲按 filePath（无路径按 id），网络曲优先平台稳定 id', () => {
    expect(songIdentityKey(localSong('a', 'C:\\a.mp3'))).toBe(songIdentityKey(localSong('b', 'C:\\a.mp3')));
    expect(songIdentityKey(localSong('a', ''))).toBe('local:a');
    expect(songIdentityKey('old-id')).toBe('id:old-id');
    expect(songIdentityKey({ ...networkSong('x'), bvid: 'BV1xx' })).toBe('ccmixter:bv1xx');
    expect(songIdentityKey({ ...networkSong('x'), douyinId: '123' })).toBe('ccmixter:123');
  });

  it('网络曲退化键按标题/歌手/专辑归一，大小写与空白不影响', () => {
    const first = networkSong('id-1', ' Waiting ');
    const second = networkSong('id-2', 'waiting');
    expect(songIdentityKey(first)).toBe(songIdentityKey(second));
    expect(songIdentityKey(networkSong('id-3', 'Another'))).not.toBe(songIdentityKey(first));
  });

  it('historyDedupeKey / audioCacheIdentity 委托统一身份键，缓存键同源', () => {
    const song = networkSong('delegated');
    expect(historyDedupeKey(song)).toBe(songIdentityKey(song));
    expect(audioCacheIdentity(song)).toBe(songIdentityKey(song));
    expect(audioCacheKey(networkSong('a'))).toBe(audioCacheKey(networkSong('b')));
    expect(historyDedupeKey({ songId: 'legacy', playedAt: Date.now() })).toBe('id:legacy');
  });

  it('写入快照剔除身份键与过期地址', () => {
    const snapshot = toHistorySnapshot({ ...networkSong('snap'), identityKey: 'ccmixter:snap' });
    expect(snapshot.identityKey).toBeUndefined();
    expect(snapshot.remoteUrl).toBeUndefined();
  });
});

describe('升级 REQ-5 - 播放/缓存即入库与去重', () => {
  it('同一网络曲目播放 N 次只产生一条曲库记录', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.addHistory(networkSong('first'));
    db.addHistory(networkSong('second'));
    db.addHistory(networkSong('third'));
    const songs = db.listSongs();
    expect(songs).toHaveLength(1);
    expect(songs[0].remoteUrl).toBeUndefined();
    expect(songs[0].identityKey).toBe(songIdentityKey(networkSong('first')));
    db.close();
  });

  it('历史命中与缓存命中同一身份只产生一条曲库记录', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.addHistory(networkSong('history'));
    db.upsertLibraryAuto(networkSong('cache'));
    expect(db.listSongs()).toHaveLength(1);
    db.close();
  });

  it('自动并入曲与手动导入的同一本地文件视为同一条', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.upsertSong(localSong('manual', 'D:\\music\\a.mp3'));
    db.upsertLibraryAuto(localSong('auto', 'D:\\music\\a.mp3'));
    expect(db.listSongs()).toHaveLength(1);
    expect(db.listSongs()[0].id).toBe('manual');
    db.close();
  });

  it('总开关关闭后播放不再自动并入曲库', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.setAutoLibraryEnabled(false);
    db.addHistory(networkSong('no-auto'));
    expect(db.listSongs()).toHaveLength(0);
    expect(db.listRecent()).toHaveLength(1);
    db.close();
  });
});
