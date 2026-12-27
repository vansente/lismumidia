import { createRequire } from 'node:module';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Song } from '@shared/types/models';
import { DatabaseService } from '../../../main/services/DatabaseService';

/**
 * 收藏快照回归：验证网络/B站歌曲收藏后即使不在本地曲库，
 * 也能从「我喜欢」还原标题/歌手/音源，并剔除过期地址以便重新 resolve 播放。
 * 本机无 better-sqlite3 原生绑定，沿用 DatabaseService 的 JSON 适配器（注入内存 electron-store）。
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
beforeAll(() => {
  const storePath = nodeRequire.resolve('electron-store');
  nodeRequire.cache[storePath] = {
    id: storePath,
    filename: storePath,
    loaded: true,
    exports: FakeStore,
  } as unknown as NodeModule;
});

function networkSong(id: string, title = 'Waiting'): Song {
  return {
    id,
    title,
    artist: 'JeffSpeed68',
    album: 'ccMixter 开放音乐',
    duration: 214,
    source: 'network',
    sourceId: 'ccmixter',
    rawUrl: 'https://ccmixter.org/content/JeffSpeed68/Waiting.mp3',
    remoteUrl: 'http://127.0.0.1:12345/stream/expired',
    addedAt: Date.now(),
  };
}

function biliSong(id: string): Song {
  return {
    id,
    title: '用情',
    artist: '张信哲',
    album: '',
    duration: 265,
    source: 'bilibili',
    sourceId: 'bilibili',
    bvid: 'BV1hJ6H6HEHq',
    rawUrl: 'https://mcdn.bilivideo.cn/signed?token=expired',
    remoteUrl: 'http://127.0.0.1:12345/stream/expired',
    addedAt: Date.now(),
  };
}

describe('我喜欢 - 完整歌曲快照', () => {
  it('收藏网络歌曲后，即使不在曲库也能还原完整信息', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const song = networkSong('f1');
    expect(db.toggleFavorite(song)).toBe(true);
    const favorites = db.listFavorites();
    expect(favorites).toHaveLength(1);
    expect(favorites[0].title).toBe('Waiting');
    expect(favorites[0].artist).toBe('JeffSpeed68');
    expect(favorites[0].sourceId).toBe('ccmixter');
    expect(favorites[0].rawUrl).toContain('ccmixter.org');
    db.close();
  });

  it('快照剔除过期代理地址，播放时可重新 resolve', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.toggleFavorite(networkSong('f2'));
    const [song] = db.listFavorites();
    expect(song.remoteUrl).toBeUndefined();
    expect(song.rawUrl).toBeDefined();
    db.close();
  });

  it('B站歌曲快照保留 bvid、剔除签名直链与代理地址', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.toggleFavorite(biliSong('f3'));
    const [song] = db.listFavorites();
    expect(song.bvid).toBe('BV1hJ6H6HEHq');
    expect(song.rawUrl).toBeUndefined();
    expect(song.remoteUrl).toBeUndefined();
    db.close();
  });

  it('再次 toggle 取消收藏，列表清空', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    expect(db.toggleFavorite(networkSong('f4'))).toBe(true);
    expect(db.listFavorites()).toHaveLength(1);
    expect(db.toggleFavorite(networkSong('f4'))).toBe(false);
    expect(db.listFavorites()).toHaveLength(0);
    db.close();
  });

  it('兼容旧调用方：仅传 id 时从曲库补全快照', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const local: Song = {
      id: 'f5', title: '本地歌曲', artist: '歌手', album: '', duration: 200,
      source: 'local', filePath: 'D:/Music/f5.mp3', addedAt: Date.now(),
    };
    db.upsertSong(local);
    expect(db.toggleFavorite('f5')).toBe(true);
    const [song] = db.listFavorites();
    expect(song.title).toBe('本地歌曲');
    expect(song.filePath).toBe('D:/Music/f5.mp3');
    db.close();
  });

  it('收藏顺序按最近收藏优先', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.toggleFavorite(networkSong('fa', 'First'));
    db.toggleFavorite(networkSong('fb', 'Second'));
    const favorites = db.listFavorites();
    expect(favorites[0].title).toBe('Second');
    expect(favorites[1].title).toBe('First');
    db.close();
  });
});
