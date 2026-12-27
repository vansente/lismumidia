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

import {
  PRESET_SECTIONS,
  RANKING_CACHE_TTL_MS,
  RANKING_SOURCE_CONFIG,
} from '@shared/config/rankings';
import { RankingService } from '../../../main/services/RankingService';

const neteasePayload = {
  result: {
    tracks: [
      { id: 1, name: '伞', artists: [{ name: '江辰' }] },
      { id: 2, name: '晴天', artists: [{ name: '周杰伦' }] },
      { id: 3, name: '', artists: [{ name: '空标题' }] },
    ],
  },
};

const qqPayload = {
  songlist: [
    { data: { songid: 26, songname: '一眼万年', singer: [{ name: '林俊杰' }] } },
    { data: { songid: 27, songname: '稻香', singer: [{ name: '周杰伦' }] } },
  ],
};

type FetchCall = { url: string; options?: { headers?: Record<string, string>; timeoutMs?: number } };

function fakeFetch(handler: (url: string, call: FetchCall) => unknown): {
  fetcher: <T>(url: string, options?: FetchCall['options']) => Promise<T>;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  const fetcher = async <T>(url: string, options?: FetchCall['options']): Promise<T> => {
    calls.push({ url, options });
    return handler(url, calls[calls.length - 1]) as T;
  };
  return { fetcher, calls };
}

function payloadFor(url: string): unknown {
  if (url.includes('music.163.com')) {
    return url.includes('id=19723756') ? neteasePayload : { result: { tracks: [{ id: 9, name: '新歌', artists: [{ name: '新歌手' }] }] } };
  }
  return qqPayload;
}

describe('榜单配置 - 四板块映射唯一源', () => {
  it('四个板块齐全且网易云/QQ 混合配置', () => {
    expect(Object.keys(RANKING_SOURCE_CONFIG).sort()).toEqual(['classic', 'hot', 'new', 'playlists']);
    expect(PRESET_SECTIONS.map((section) => section.id).sort()).toEqual(['classic', 'hot', 'new', 'playlists']);
    const providers = new Set(Object.values(RANKING_SOURCE_CONFIG).map((config) => config.provider));
    expect(providers.has('netease')).toBe(true);
    expect(providers.has('qq')).toBe(true);
  });

  it('hot 用实测榜单 19723756，classic/playlists 用 QQ topid=26，并带 Referer 与上限', () => {
    expect(RANKING_SOURCE_CONFIG.hot).toMatchObject({ provider: 'netease', listId: 19723756, limit: 20 });
    expect(RANKING_SOURCE_CONFIG.classic.listId).toBe(26);
    expect(RANKING_SOURCE_CONFIG.playlists.listId).toBe(26);
    for (const config of Object.values(RANKING_SOURCE_CONFIG)) {
      expect(config.referer).toMatch(/^https:\/\//);
      expect(config.limit).toBeGreaterThanOrEqual(6);
    }
    expect(RANKING_CACHE_TTL_MS).toBe(30 * 60 * 1000);
  });
});

describe('RankingService - 解析真实榜单', () => {
  let service: RankingService;

  beforeEach(() => {
    service = new RankingService();
  });

  it('网易云 playlist/detail 解析 name + artists[0].name，跳过空标题', () => {
    const tracks = service.parseNetease(neteasePayload, 'hot', 20);
    expect(tracks).toHaveLength(2);
    expect(tracks[0]).toMatchObject({ id: 'hot-netease-1', title: '伞', artist: '江辰' });
  });

  it('QQ 榜单解析 songname + singer[0].name', () => {
    const tracks = service.parseQq(qqPayload, 'classic', 20);
    expect(tracks).toHaveLength(2);
    expect(tracks[0]).toMatchObject({ id: 'classic-qq-1', title: '一眼万年', artist: '林俊杰' });
  });

  it('limit 生效，artist 缺失时回退「未知歌手」', () => {
    expect(service.parseNetease(neteasePayload, 'hot', 1)).toHaveLength(1);
    expect(service.parseQq({ songlist: [{ data: { songname: '无名' } }] }, 'new', 5)[0].artist).toBe('未知歌手');
  });
});

describe('RankingService - 缓存与按板块失败回退', () => {
  let now: number;
  let service: RankingService;

  beforeEach(() => {
    now = 1_700_000_000_000;
  });

  it('首次拉取四板块真实数据并带正确 Referer（请求在主进程完成）', async () => {
    const { fetcher, calls } = fakeFetch((url) => payloadFor(url));
    service = new RankingService(fetcher, () => now);
    const sections = await service.getRankings();

    expect(sections).toHaveLength(4);
    expect(sections.find((section) => section.id === 'hot')?.tracks[0]).toMatchObject({ title: '伞', artist: '江辰' });
    expect(sections.find((section) => section.id === 'classic')?.tracks[0]).toMatchObject({ title: '一眼万年', artist: '林俊杰' });
    expect(sections.every((section) => section.source !== 'preset')).toBe(true);
    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call.options?.headers?.Referer).toBeTruthy();
      expect(call.options?.timeoutMs).toBeGreaterThan(0);
    }
  });

  it('30 分钟内再次调用不重复请求；TTL 过期后重新拉取', async () => {
    const { fetcher, calls } = fakeFetch((url) => payloadFor(url));
    service = new RankingService(fetcher, () => now);

    await service.getRankings();
    await service.getRankings();
    expect(calls).toHaveLength(4);

    now += RANKING_CACHE_TTL_MS - 1000;
    await service.getRankings();
    expect(calls).toHaveLength(4);

    now += 2000;
    await service.getRankings();
    expect(calls).toHaveLength(8);
  });

  it('单板块失败只回退该板块预置数据，其他板块不受影响且不写失败缓存', async () => {
    const { fetcher, calls } = fakeFetch((url) => {
      if (url.includes('id=19723756')) {
        throw new Error('HTTP 503');
      }
      return payloadFor(url);
    });
    service = new RankingService(fetcher, () => now);

    const first = await service.getRankings();
    const hot = first.find((section) => section.id === 'hot');
    expect(hot?.source).toBe('preset');
    expect(hot?.tracks).toEqual(PRESET_SECTIONS[0].tracks);
    expect(first.find((section) => section.id === 'classic')?.tracks[0].title).toBe('一眼万年');

    // 失败板块没有写入缓存：下次仍会重试
    await service.getRankings();
    const failedCalls = calls.filter((call) => call.url.includes('id=19723756'));
    expect(failedCalls).toHaveLength(2);
    expect(calls.filter((call) => call.url.includes('topid=26'))).toHaveLength(2);
  });

  it('空数据视为失败并回退；有旧缓存时保留旧缓存', async () => {
    let fail = false;
    const { fetcher } = fakeFetch((url) => {
      if (fail && url.includes('id=19723756')) {
        return { result: { tracks: [] } };
      }
      return payloadFor(url);
    });
    service = new RankingService(fetcher, () => now);
    const before = await service.getRankings();
    expect(before.find((section) => section.id === 'hot')?.tracks[0].title).toBe('伞');

    fail = true;
    now += RANKING_CACHE_TTL_MS + 1;
    const after = await service.getRankings();
    expect(after.find((section) => section.id === 'hot')?.tracks[0].title).toBe('伞');
    expect(after.find((section) => section.id === 'hot')?.source).toBe('netease');
  });

  it('P2 强制刷新清缓存并立即重拉', async () => {
    const { fetcher, calls } = fakeFetch((url) => payloadFor(url));
    service = new RankingService(fetcher, () => now);
    await service.getRankings();
    expect(calls).toHaveLength(4);
    await service.refresh();
    expect(calls).toHaveLength(8);
  });
});
