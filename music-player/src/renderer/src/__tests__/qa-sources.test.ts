import { beforeEach, describe, expect, it, vi } from 'vitest';

// 主进程 logger 依赖 electron-log，单测环境以轻量 mock 替代
vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    transports: { file: {}, console: {} },
    initialize: vi.fn(),
  };
  return { default: log };
});

import type { Song } from '@shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack } from '@shared/types/source';
import { extractBv } from '../../../main/sources/BilibiliSource';
import { SourceManager } from '../../../main/services/SourceManager';

function makeSong(id: string): Song {
  return {
    id,
    title: `歌曲${id}`,
    artist: '歌手',
    album: '专辑',
    duration: 60,
    source: 'public',
    sourceId: id,
    addedAt: Date.now(),
  };
}

function makeSource(id: string, overrides: Partial<MusicSource> = {}): MusicSource {
  return {
    id,
    name: id,
    description: '',
    isEnabled: () => true,
    search: vi.fn(async () => [makeSong(`${id}-song`)]),
    resolve: vi.fn(async (): Promise<ResolvedTrack> => ({ url: `http://origin/${id}` })),
    ...overrides,
  };
}

/** QA 独立补充：B站 BV/av 号解析（含业界已知 av↔BV 对照） */
describe('QA - extractBv 链接解析', () => {
  it('直接 BV 号原样返回', () => {
    expect(extractBv('BV17x411w7KC')).toBe('BV17x411w7KC');
  });

  it('完整 B站链接中提取 BV 号', () => {
    expect(extractBv('https://www.bilibili.com/video/BV1xx411c7mD/?p=1')).toBe('BV1xx411c7mD');
  });

  it('短链接中的 BV 号可提取', () => {
    expect(extractBv('https://b23.tv/BV17x411w7KC')).toBe('BV17x411w7KC');
  });

  it('av 号转换为正确的 BV 号（对照社区标准算法）', () => {
    // 业界公认对照：av2 = BV1xx411c7mD，av170001 = BV17x411w7KC
    expect(extractBv('av170001')).toBe('BV17x411w7KC');
    expect(extractBv('https://www.bilibili.com/video/av2')).toBe('BV1xx411c7mD');
  });

  it('非法输入返回空串', () => {
    expect(extractBv('这不是链接')).toBe('');
    expect(extractBv('av0')).toBe('');
    expect(extractBv('')).toBe('');
  });
});

/** QA 独立补充：SourceManager 注册/启用/搜索/解析契约 */
describe('QA - SourceManager 契约', () => {
  let settingsMap: Record<string, boolean>;
  let settings: { get: () => { enabledSources: Record<string, boolean> }; set: (patch: { enabledSources: Record<string, boolean> }) => void };
  let proxy: { register: (track: ResolvedTrack) => string };
  let manager: SourceManager;

  beforeEach(() => {
    settingsMap = { a: true, b: true, c: false };
    settings = {
      get: () => ({ enabledSources: settingsMap }),
      set: vi.fn((patch: { enabledSources: Record<string, boolean> }) => {
        settingsMap = { ...settingsMap, ...patch.enabledSources };
      }),
    };
    proxy = { register: vi.fn((track: ResolvedTrack) => `http://127.0.0.1:9999/stream/${track.url}`) };
    manager = new SourceManager(
      settings as never,
      proxy as never,
    );
  });

  it('重复 id 注册被忽略', () => {
    manager.register(makeSource('a'));
    manager.register(makeSource('a', { name: '重复' }));
    expect(manager.list()).toHaveLength(1);
    expect(manager.list()[0].name).toBe('a');
  });

  it('list 正确反映启用开关', () => {
    manager.register(makeSource('a'));
    manager.register(makeSource('c'));
    const list = manager.list();
    expect(list.find((s) => s.id === 'a')?.enabled).toBe(true);
    expect(list.find((s) => s.id === 'c')?.enabled).toBe(false);
  });

  it('search 聚合多个启用音源并跳过禁用与失败音源', async () => {
    manager.register(makeSource('a'));
    manager.register(makeSource('b', { search: vi.fn(async () => { throw new Error('boom'); }) }));
    manager.register(makeSource('c')); // 禁用
    const results = await manager.search('关键词');
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('a-song');
  });

  it('search 指定 sourceId 时仅查询该音源', async () => {
    const a = makeSource('a');
    const b = makeSource('b');
    manager.register(a);
    manager.register(b);
    await manager.search('x', 'b');
    expect(a.search).not.toHaveBeenCalled();
    expect(b.search).toHaveBeenCalledWith('x');
  });

  it('parseUrl 返回首个非 null 结果并跳过禁用音源', async () => {
    const first = makeSource('a', { parseUrl: vi.fn(async () => null) });
    const disabled = makeSource('c', { parseUrl: vi.fn(async () => makeSong('should-not')) });
    const hit = makeSource('b', { parseUrl: vi.fn(async () => makeSong('hit')) });
    manager.register(first);
    manager.register(disabled);
    manager.register(hit);
    const song = await manager.parseUrl('some-url');
    expect(song?.id).toBe('hit');
    expect(disabled.parseUrl).not.toHaveBeenCalled();
  });

  it('resolve 未知音源抛 NOT_FOUND', async () => {
    const song = makeSong('unknown');
    await expect(manager.resolve(song)).rejects.toMatchObject({ code: 'NOT_FOUND', name: 'SourceError' });
  });

  it('resolve 已禁用音源抛 DISABLED', async () => {
    manager.register(makeSource('c'));
    await expect(manager.resolve(makeSong('c'))).rejects.toMatchObject({ code: 'DISABLED' });
  });

  it('resolve 普通异常归一化为 NETWORK，SourceError 原样透传', async () => {
    manager.register(makeSource('a', { resolve: vi.fn(async () => { throw new Error('network down'); }) }));
    await expect(manager.resolve(makeSong('a'))).rejects.toMatchObject({ code: 'NETWORK' });

    const b = makeSource('b', {
      resolve: vi.fn(async () => { throw new SourceError('RISK_CONTROL', '受限'); }),
    });
    manager.register(b);
    await expect(manager.resolve(makeSong('b'))).rejects.toMatchObject({ code: 'RISK_CONTROL', message: '受限' });
  });

  it('resolve 成功后向代理注册并返回代理地址', async () => {
    manager.register(makeSource('a'));
    const url = await manager.resolve(makeSong('a'));
    expect(proxy.register).toHaveBeenCalledWith(expect.objectContaining({ url: 'http://origin/a' }));
    expect(url).toContain('http://127.0.0.1:9999/stream/');
  });

  it('toggle 写入正确的启用状态', () => {
    manager.register(makeSource('a'));
    manager.toggle('a', false);
    expect(settingsMap.a).toBe(false);
    expect(manager.list()[0].enabled).toBe(false);
    expect(() => manager.toggle('missing', true)).toThrow('音源不存在');
  });
});
