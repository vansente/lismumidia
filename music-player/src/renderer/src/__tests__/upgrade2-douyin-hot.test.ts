import { beforeEach, describe, expect, it, vi } from 'vitest';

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
import { buildDouyinHotPool, DOUYIN_HOT_KEYWORDS, DOUYIN_HOT_LIMIT } from '@shared/utils/douyinHot';
import { shuffleSongs } from '@shared/utils/shuffle';
import { fetchDouyinHotPool } from '../../../main/ipc/recommendHandlers';
import { usePlayerStore } from '../store/playerStore';
import type { SourceManager } from '../../../main/services/SourceManager';

function song(id: string, douyinId?: string): Song {
  return {
    id,
    title: `抖音热歌 ${id}`,
    artist: '抖音用户',
    album: '',
    duration: 30,
    source: 'network',
    sourceId: 'douyin',
    ...(douyinId ? { douyinId } : {}),
    addedAt: 1,
  };
}

function makeSources(options: {
  enabled?: boolean;
  results?: Song[];
  throwOnSearch?: boolean;
} = {}): { sources: SourceManager; searchCalls: string[] } {
  const enabled = options.enabled !== false;
  const searchCalls: string[] = [];
  const sources = {
    list: () => [{ id: 'douyin', name: '抖音', description: '', enabled }],
    getSource: () => ({ id: 'douyin', isEnabled: () => enabled }),
    search: async (keyword: string, sourceId?: string) => {
      searchCalls.push(`${keyword}|${sourceId ?? ''}`);
      if (options.throwOnSearch) {
        throw new Error('风控');
      }
      return options.results ?? [];
    },
  } as unknown as SourceManager;
  return { sources, searchCalls };
}

describe('Fisher-Yates 洗牌纯函数', () => {
  it('返回新数组、不改原数组，元素集合不变', () => {
    const original = [1, 2, 3, 4, 5];
    const shuffled = shuffleSongs(original);
    expect(shuffled).not.toBe(original);
    expect(original).toEqual([1, 2, 3, 4, 5]);
    expect([...shuffled].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('多次洗牌能产生不同顺序（随机性生效）', () => {
    const input = Array.from({ length: 20 }, (_, index) => index);
    const orders = new Set(Array.from({ length: 30 }, () => shuffleSongs(input).join(',')));
    expect(orders.size).toBeGreaterThan(1);
  });

  it('空数组与单元素数组安全返回', () => {
    expect(shuffleSongs([])).toEqual([]);
    expect(shuffleSongs(['only'])).toEqual(['only']);
  });
});

describe('抖音热歌成池', () => {
  it('按 douyinId || id 去重，超过 20 首时截断', () => {
    const input = [
      song('a', '111'),
      song('b', '111'),
      song('c', 'c'),
      { ...song('d', 'c') },
      ...Array.from({ length: 30 }, (_, index) => song(`n-${index}`, `n-${index}`)),
    ];
    // 先不限量验证去重结果，避免洗牌截断导致偶发漏掉某条
    const deduped = buildDouyinHotPool(input, 1000);
    const keys = deduped.map((item) => item.douyinId || item.id);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('111');
    expect(keys).toContain('c');

    const pool = buildDouyinHotPool(input);
    expect(pool.length).toBe(DOUYIN_HOT_LIMIT);
    expect(new Set(pool.map((item) => item.douyinId || item.id)).size).toBe(pool.length);
  });

  it('limit=0 返回空池，不抛错', () => {
    expect(buildDouyinHotPool([song('a')], 0)).toEqual([]);
  });

  it('关键词只走公开搜索页检索，不调用热搜接口', () => {
    expect(DOUYIN_HOT_KEYWORDS).toContain('抖音热门歌曲');
    expect(DOUYIN_HOT_KEYWORDS.join(' ')).not.toMatch(/hot\/search|sign|bogus/i);
  });
});

describe('主进程抖音热歌池 handler', () => {
  it('禁用抖音音源时抛中文提示', async () => {
    const { sources } = makeSources({ enabled: false });
    await expect(fetchDouyinHotPool(sources)).rejects.toThrow('抖音音源已禁用');
  });

  it('关键词检索结果合并成池；空结果给中文提示', async () => {
    const { sources } = makeSources({ results: [] });
    await expect(fetchDouyinHotPool(sources)).rejects.toThrow('暂未获取到抖音热门歌曲');
  });

  it('单个关键词风控失败不影响另一个关键词', async () => {
    let call = 0;
    const sources = {
      list: () => [{ id: 'douyin', name: '抖音', description: '', enabled: true }],
      getSource: () => ({ id: 'douyin', isEnabled: () => true }),
      search: async () => {
        call += 1;
        if (call === 1) {
          throw new Error('风控');
        }
        return [song('ok-1', 'ok-1'), song('ok-2', 'ok-2')];
      },
    } as unknown as SourceManager;
    const pool = await fetchDouyinHotPool(sources);
    expect(pool.map((item) => item.id).sort()).toEqual(['ok-1', 'ok-2']);
  });

  it('成池上限 20 且使用 douyin 音源定向检索', async () => {
    const results = Array.from({ length: 60 }, (_, index) => song(`s-${index}`, `d-${index}`));
    const { sources, searchCalls } = makeSources({ results });
    const pool = await fetchDouyinHotPool(sources);
    expect(pool.length).toBe(DOUYIN_HOT_LIMIT);
    expect(searchCalls[0]).toBe('抖音热门歌曲|douyin');
  });
});

describe('抖音随机播放不改播放模式', () => {
  beforeEach(() => {
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, mode: 'sequence', playing: false });
  });

  it('playQueue(pool, 0) 从队首播放且 mode 保持原值', () => {
    const pool = [song('a', 'a'), song('b', 'b'), song('c', 'c')];
    for (const mode of ['sequence', 'list-loop', 'random'] as const) {
      usePlayerStore.setState({ mode });
      usePlayerStore.getState().playQueue(pool, 0);
      expect(usePlayerStore.getState().mode).toBe(mode);
      expect(usePlayerStore.getState().current?.id).toBe(pool[0].id);
      expect(usePlayerStore.getState().queue).toEqual(pool);
    }
  });
});
