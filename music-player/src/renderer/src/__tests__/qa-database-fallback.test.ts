import { createRequire } from 'node:module';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Song } from '@shared/types/models';
import { DatabaseService } from '../../../main/services/DatabaseService';

/**
 * 降级路径验证：better-sqlite3 原生绑定不可用时，DatabaseService 会捕获异常并
 * 切换 electron-store(JSON) 适配器。electron-store 依赖 Electron 运行时，
 * 这里通过 Node 的 require.cache 注入内存实现，使兜底适配器可在纯 Node 下单测。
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

beforeEach(() => {
  instances.length = 0;
});

function makeSong(id: string, filePath?: string): Song {
  return {
    id,
    title: `歌曲${id}`,
    artist: '歌手',
    album: '专辑',
    duration: 100,
    source: 'local',
    filePath,
    addedAt: Date.now(),
  };
}

describe('QA - DatabaseService 降级路径 (JSON 适配器)', () => {
  it('原生模块不可用时 init 不抛错且 CRUD 正常', () => {
    const db = new DatabaseService(':memory:');
    expect(() => db.init()).not.toThrow();
    expect(instances.length).toBe(1); // 确认走了 JSON 兜底适配器

    const song = makeSong('s1', 'C:\\a.mp3');
    db.upsertSong(song);
    expect(db.listSongs()).toHaveLength(1);
    expect(db.listSongs('歌曲s1')).toHaveLength(1);
    expect(db.listSongs('不存在')).toHaveLength(0);
    db.upsertSong({ ...song, title: '改名' });
    expect(db.listSongs()).toHaveLength(1);
    expect(db.listSongs()[0].title).toBe('改名');

    const playlist = db.createPlaylist('我的歌单');
    db.addToPlaylist(playlist.id, 's1');
    expect(db.listPlaylists()[0].songIds).toEqual(['s1']);
    db.renamePlaylist(playlist.id, '新名字');
    expect(db.listPlaylists()[0].name).toBe('新名字');

    expect(db.toggleFavorite('s1')).toBe(true);
    expect(db.listFavorites()).toHaveLength(1);
    expect(db.toggleFavorite('s1')).toBe(false);
    expect(db.listFavorites()).toHaveLength(0);

    db.addHistory('s1');
    expect(db.listRecent()[0].songId).toBe('s1');

    db.saveLyric({ songId: 's1', lines: [{ time: 0, text: '词' }], offsetMs: 0, source: 'local' });
    expect(db.getLyric('s1')?.lines[0].text).toBe('词');

    db.saveQueue(['s1']);
    expect(db.getQueue()).toEqual(['s1']);

    // Q-6 语义回归：曲库删除不再级联收藏/歌单/歌词缓存/队列/历史
    expect(db.toggleFavorite('s1')).toBe(true);
    db.deleteSong('s1');
    expect(db.listSongs()).toHaveLength(0);
    expect(db.listPlaylists()[0].songIds).toEqual(['s1']);
    expect(db.listFavorites()).toHaveLength(1);
    expect(db.getLyric('s1')?.lines[0].text).toBe('词');
    expect(db.getQueue()).toEqual(['s1']);
    expect(db.listRecent()[0].songId).toBe('s1');
    db.close();
  });

  it('系统歌单不可删除', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const system = db.createPlaylist('我喜欢', true);
    expect(() => db.deletePlaylist(system.id)).toThrow('系统歌单不可删除');
    db.close();
  });

  it('网络歌曲加入歌单后保存完整快照，重新打开仍可还原（JSON 适配器）', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const playlist = db.createPlaylist('网络歌单');
    const networkSong: Song = {
      id: 'net-1',
      title: '网络歌曲',
      artist: 'UP主',
      album: '',
      duration: 200,
      source: 'bilibili',
      sourceId: 'bilibili',
      bvid: 'BV1xx411c7mD',
      rawUrl: 'https://example.com/signed',
      remoteUrl: 'http://127.0.0.1:9900/stream?token=expired',
      addedAt: Date.now(),
    };

    db.addToPlaylist(playlist.id, networkSong);
    const [stored] = db.listPlaylists();
    expect(stored.songIds).toEqual(['net-1']);
    expect(stored.songs).toHaveLength(1);
    // 过期代理地址必须被剔除，播放时由 resolve 重新换取真实流
    expect(stored.songs?.[0].title).toBe('网络歌曲');
    expect(stored.songs?.[0].remoteUrl).toBeUndefined();
    expect(stored.songs?.[0].bvid).toBe('BV1xx411c7mD');

    // 移出歌曲时快照同步移除
    db.removeFromPlaylist(playlist.id, 'net-1');
    expect(db.listPlaylists()[0].songIds).toHaveLength(0);
    expect(db.listPlaylists()[0].songs).toHaveLength(0);
    db.close();
  });
});
