import { createRequire } from 'node:module';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PlayHistoryItem, Song } from '@shared/types/models';
import { HISTORY_LIMIT, historyDedupeKey, toHistorySnapshot } from '@shared/utils/history';
import { DatabaseService } from '../../../main/services/DatabaseService';

/**
 * 历史快照回归：本机 better-sqlite3 无原生产物，沿用 DatabaseService 的 JSON 适配器
 * （通过 require.cache 注入内存 electron-store），验证快照持久化/去重/上限与旧数据兼容。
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

function networkSong(id: string, title = 'Waiting', sourceId = 'ccmixter'): Song {
  return {
    id,
    title,
    artist: 'JeffSpeed68',
    album: 'ccMixter 开放音乐',
    duration: 214,
    source: 'network',
    sourceId,
    rawUrl: 'https://ccmixter.org/content/JeffSpeed68/Waiting.mp3',
    remoteUrl: 'http://127.0.0.1:12345/stream/expired',
    addedAt: Date.now(),
  };
}

describe('最近播放 - 完整歌曲快照', () => {
  it('addHistory 持久化完整 Song 快照，并剔除会过期的代理地址', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.addHistory(networkSong('n1'));
    const [item] = db.listRecent();
    expect(item.songId).toBe('n1');
    expect(item.song?.title).toBe('Waiting');
    expect(item.song?.sourceId).toBe('ccmixter');
    expect(item.song?.rawUrl).toContain('ccmixter.org');
    expect(item.song?.remoteUrl).toBeUndefined();
    db.close();
  });

  it('B站快照保留 bvid 供重新 resolve，剔除会过期的 rawUrl 与代理地址', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.addHistory({
      ...networkSong('b1', '测试视频', 'bilibili'),
      source: 'bilibili',
      bvid: 'BV17x411w7KC',
    });
    expect(db.listRecent()[0].song?.bvid).toBe('BV17x411w7KC');
    expect(db.listRecent()[0].song?.rawUrl).toBeUndefined();
    expect(db.listRecent()[0].song?.remoteUrl).toBeUndefined();
    db.close();
  });

  it('同一网络曲目按 sourceId+标题+歌手去重，只保留最新一次播放', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.addHistory(networkSong('id-first'));
    db.addHistory(networkSong('id-second', 'Waiting (Remix)')); // 新标题视为不同曲目
    db.addHistory(networkSong('id-third', 'Waiting'));
    const recent = db.listRecent();
    expect(recent).toHaveLength(2);
    expect(recent[0].song?.title).toBe('Waiting');
    expect(recent[0].song?.id).toBe('id-third');
    db.close();
  });

  it('历史上限为 50 条', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    for (let index = 0; index < HISTORY_LIMIT + 10; index += 1) {
      db.addHistory({ ...networkSong(`song-${index}`, `歌曲${index}`), sourceId: 'ccmixter-test' });
    }
    expect(db.listRecent()).toHaveLength(HISTORY_LIMIT);
    expect(db.listRecent()[0].song?.id).toBe(`song-${HISTORY_LIMIT + 9}`);
    db.close();
  });

  it('旧调用方只传 id：从曲库补全快照；曲库中不存在时保留无快照旧记录', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const local: Song = {
      id: 'local-1', title: '本地歌曲', artist: '歌手', album: '',
      duration: 100, source: 'local', filePath: 'C:\\music\\a.mp3', addedAt: Date.now(),
    };
    db.upsertSong(local);
    db.addHistory('local-1');
    db.addHistory('missing-id');
    const recent = db.listRecent();
    expect(recent.find((item) => item.songId === 'local-1')?.song?.title).toBe('本地歌曲');
    expect(recent.find((item) => item.songId === 'missing-id')?.song).toBeUndefined();
    db.close();
  });
});

describe('最近播放 - 快照工具函数', () => {
  it('historyDedupeKey：本地按 id，网络按来源/标题/歌手，旧记录按 songId', () => {
    expect(historyDedupeKey('s1')).toBe('id:s1');
    expect(historyDedupeKey(networkSong('a'))).toBe(historyDedupeKey(networkSong('b')));
    expect(historyDedupeKey(networkSong('c', 'Another Song', 'ccmixter'))).not.toBe(historyDedupeKey(networkSong('a')));
    const legacy: PlayHistoryItem = { songId: 'old-1', playedAt: Date.now() };
    expect(historyDedupeKey(legacy)).toBe('id:old-1');
  });

  it('toHistorySnapshot 不修改原 Song 对象', () => {
    const original = networkSong('keep');
    const snapshot = toHistorySnapshot(original);
    expect(original.remoteUrl).toBe('http://127.0.0.1:12345/stream/expired');
    expect(snapshot.remoteUrl).toBeUndefined();
    expect(snapshot.title).toBe(original.title);
  });
});
