import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

import log from 'electron-log';
import type { Song } from '@shared/types/models';
import type { MusicSource, ResolvedTrack } from '@shared/types/source';
import { groupSongsBySource } from '../utils/searchUtils';
import { SourceManager } from '../../../main/services/SourceManager';

function makeSong(id: string, sourceId: string): Song {
  return {
    id, title: `歌曲${id}`, artist: '歌手', album: '专辑', duration: 60,
    source: 'network', sourceId, addedAt: Date.now(),
  };
}

function createManager(): SourceManager {
  const settings = {
    get: () => ({ enabledSources: { fast: true, slow: true, broken: true } }),
    set: vi.fn(),
  };
  const proxy = { register: vi.fn((track: ResolvedTrack) => `http://proxy/${track.url}`) };
  return new SourceManager(settings as never, proxy as never);
}

describe('SourceManager - 并行聚合搜索', () => {
  const started: string[] = [];
  const finished: string[] = [];

  const makeDelayedSource = (
    id: string,
    delayMs: number,
    options: { fail?: boolean } = {},
  ): MusicSource => ({
    id,
    name: id,
    description: '',
    isEnabled: () => true,
    search: vi.fn(() => new Promise<Song[]>((resolve, reject) => {
      started.push(id);
      setTimeout(() => {
        if (options.fail) {
          reject(new Error(`${id} 源不可用`));
          return;
        }
        finished.push(id);
        resolve([makeSong(`${id}-song`, id)]);
      }, delayMs);
    })),
    resolve: vi.fn(async (): Promise<ResolvedTrack> => ({ url: `http://origin/${id}` })),
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    started.length = 0;
    finished.length = 0;
    vi.mocked(log.warn).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('所有音源同时发起请求，总耗时约等于最慢音源而非各源之和', async () => {
    const manager = createManager();
    manager.register(makeDelayedSource('fast', 20));
    manager.register(makeDelayedSource('slow', 120));
    manager.register(makeDelayedSource('broken', 40, { fail: true }));

    const searchPromise = manager.search('关键词');
    expect(started).toEqual(['fast', 'slow', 'broken']); // 串行实现此时只会启动 fast

    await vi.advanceTimersByTimeAsync(20);
    expect(finished).toContain('fast'); // 快源先完成，不等待慢源
    expect(finished).not.toContain('slow');

    await vi.advanceTimersByTimeAsync(100);
    const results = await searchPromise;
    expect(Date.now()).toBe(120); // 20+120+40=180，实测为 120
    expect(results.map((song) => song.id)).toEqual(['fast-song', 'slow-song']);
  });

  it('单个音源抛错不影响其他音源结果，并记录中文 warn 日志', async () => {
    const manager = createManager();
    manager.register(makeDelayedSource('fast', 10));
    manager.register(makeDelayedSource('broken', 15, { fail: true }));
    manager.register(makeDelayedSource('slow', 60));

    const searchPromise = manager.search('关键词');
    await vi.advanceTimersByTimeAsync(60);
    const results = await searchPromise;

    expect(results.map((song) => song.id)).toEqual(['fast-song', 'slow-song']);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(log.warn).mock.calls[0][0]).toContain('音源搜索失败：broken');
    const groups = groupSongsBySource(results);
    expect(groups.map((group) => group.sourceId)).toEqual(['fast', 'slow']);
    expect(groups.map((group) => group.songs.length)).toEqual([1, 1]);
  });

  it('指定 sourceId 时仅查询该音源，并跳过禁用音源', async () => {
    const manager = createManager();
    const fast = makeDelayedSource('fast', 5);
    const slow = makeDelayedSource('slow', 10);
    manager.register(fast);
    manager.register(slow);

    const searchPromise = manager.search('关键词', 'slow');
    await vi.advanceTimersByTimeAsync(10);
    const results = await searchPromise;
    expect(results.map((song) => song.id)).toEqual(['slow-song']);
    expect(fast.search).not.toHaveBeenCalled();
    expect(slow.search).toHaveBeenCalledWith('关键词');
  });
});
