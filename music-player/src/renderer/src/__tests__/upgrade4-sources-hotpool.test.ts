import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mocks = vi.hoisted(() => ({
  httpJson: vi.fn(),
  httpRequest: vi.fn(),
}));

vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpJson: mocks.httpJson,
  httpRequest: mocks.httpRequest,
  httpText: vi.fn(),
}));

import type { Song } from '@shared/types/models';
import type { ResolvedTrack } from '@shared/types/source';
import { SourceError } from '@shared/types/source';
import type { SettingsService } from '../../../main/services/SettingsService';
import { SourceManager } from '../../../main/services/SourceManager';
import { DouyinHotPoolService, DOUYIN_HOT_POOL_KEYWORDS, DOUYIN_HOT_POOL_SOURCE_IDS } from '../../../main/services/DouyinHotPoolService';
import { mapKugouSong, KUGOU_SOURCE_ID } from '../../../main/sources/KugouSource';
import { QQ_SEARCH_ENDPOINTS, QQ_SOURCE_ID, mapQqSong } from '../../../main/sources/QQSource';
import { appendUniqueSongs } from '../utils/searchUtils';

function makeSettings(enabledSources: Record<string, boolean> = {}): SettingsService {
  return {
    get: () => ({ enabledSources, playbackCacheEnabled: false }),
    set: vi.fn(),
  } as unknown as SettingsService;
}

function makeSong(id: string, sourceId: string): Song {
  return {
    id, title: `歌曲${id}`, artist: '歌手', album: '', duration: 100,
    source: 'network', sourceId, addedAt: 1,
  };
}

beforeEach(() => {
  mocks.httpJson.mockReset();
  mocks.httpRequest.mockReset();
});

describe('UPGRADE4 T02 - QQ 音乐源', () => {
  it('候选端点首选实测可用的 music_search_new_platform（非失效 client_search_cp）', () => {
    expect(QQ_SEARCH_ENDPOINTS[0]).toContain('music_search_new_platform');
    expect(QQ_SEARCH_ENDPOINTS.some((endpoint) => endpoint.includes('client_search_cp'))).toBe(false);
    expect(QQ_SEARCH_ENDPOINTS.some((endpoint) => endpoint.includes('v8/fcg-bin/search_cp'))).toBe(true);
  });

  it('mapQqSong 兼容 music_search_new_platform 的 f 竖线字段（songmid 索引 20）', () => {
    const f = '369474690|难却 (难却)|3544385|平生不晚|29491169|难却|0|186|0|1|1|7469122|2987764|0|0|0|38869389|4350998|4492452|0|003BgwNZ3gUjR2|00428tGZ2Bk34o|003k1UYD0Epwsu|0|4009';
    const song = mapQqSong({ fsong: '难却', fsinger: '平生不晚', f });
    expect(song).not.toBeNull();
    expect(song?.qqSongId).toBe('003BgwNZ3gUjR2');
    expect(song?.id).toBe('qq:003BgwNZ3gUjR2');
    expect(song?.title).toBe('难却');
    expect(song?.artist).toBe('平生不晚');
    expect(song?.duration).toBe(186);
    expect(song?.sourceId).toBe('qq');
  });

  it('mapQqSong 兼容 songlist[] 直接字段与 data 子结构两种形态', () => {
    const direct = mapQqSong({ songname: '难却', singer: [{ name: '平生不晚' }], songmid: '003BgwNZ3gUjR2' });
    expect(direct?.title).toBe('难却');
    const nested = mapQqSong({ data: { songname: '难却', singer: [{ name: 'Echo艾歌' }], songmid: '0006IqUe4exdjP' } });
    expect(nested?.artist).toBe('Echo艾歌');
    expect(nested?.qqSongId).toBe('0006IqUe4exdjP');
  });

  it('无合法 songmid 返回 null', () => {
    expect(mapQqSong({ songname: '无 mid' })).toBeNull();
    expect(mapQqSong({ f: 'a|b|c' })).toBeNull();
  });

  it('搜索端点逐个尝试：首个失败后改用下一个可用端点', async () => {
    mocks.httpJson
      .mockRejectedValueOnce(new Error('404'))
      .mockResolvedValueOnce({ code: 0, data: { song: { list: [{ fsong: '难却', f: '0|1|2|3|4|5|6|200|8|9|10|11|12|13|14|15|16|17|18|19|003BgwNZ3gUjR2|21|22|23|24' }] } } });
    const { createQQSource } = await import('../../../main/sources/QQSource');
    const source = createQQSource({ settings: makeSettings() });
    const songs = await source.search('难却');
    expect(songs).toHaveLength(1);
    expect(songs[0].qqSongId).toBe('003BgwNZ3gUjR2');
    expect(mocks.httpJson).toHaveBeenCalledTimes(2);
  });

  it('拿不到公开直链抛 VIP_OR_PAID 中文降级（不碰 VIP/签名）', async () => {
    mocks.httpRequest.mockRejectedValue(new Error('403'));
    const { createQQSource } = await import('../../../main/sources/QQSource');
    const source = createQQSource({ settings: makeSettings() });
    await expect(source.resolve({ ...makeSong('qq:003BgwNZ3gUjR2', 'qq'), qqSongId: '003BgwNZ3gUjR2' }))
      .rejects.toMatchObject({ code: 'VIP_OR_PAID' });
  });
});

describe('UPGRADE4 T02 - 酷狗音乐源', () => {
  it('mapKugouSong 解析 data.lists[] 字段且跳过付费曲', () => {
    const song = mapKugouSong({
      SongName: '难却 (DJ0.8X版)', SingerName: '云南权妹',
      FileHash: '9B58D3B870B4B90369FBC2E7E45ED40E', Duration: 164, AlbumName: '国庆节回家跑高速专听DJ',
    });
    expect(song?.title).toBe('难却 (DJ0.8X版)');
    expect(song?.artist).toBe('云南权妹');
    expect(song?.kugouFileHash).toBe('9B58D3B870B4B90369FBC2E7E45ED40E');
    expect(song?.id).toBe('kugou:9B58D3B870B4B90369FBC2E7E45ED40E');
    expect(mapKugouSong({ SongName: 'VIP', FileHash: 'X', PayType: 1 })).toBeNull();
  });

  it('resolve 用公开 playInfo 按 FileHash 拼直链', async () => {
    mocks.httpJson.mockResolvedValueOnce({
      status: 1, errcode: 0, pay_type: 0, privilege: 0,
      url: 'https://sharefs.kugou.com/xxx/full/song.mp3',
      backup_url: ['https://sharefs.tx.kugou.com/xxx/full/song.mp3'],
    });
    const { createKugouSource } = await import('../../../main/sources/KugouSource');
    const source = createKugouSource({ settings: makeSettings() });
    const track: ResolvedTrack = await source.resolve({
      ...makeSong('kugou:ABC', KUGOU_SOURCE_ID), kugouFileHash: 'ABC',
    });
    expect(track.url).toBe('https://sharefs.kugou.com/xxx/full/song.mp3');
    expect(track.headers?.Referer).toContain('kugou.com');
  });

  it('付费/无效曲中文降级', async () => {
    mocks.httpJson.mockResolvedValueOnce({ status: 1, errcode: 0, pay_type: 1, privilege: 0 });
    const { createKugouSource } = await import('../../../main/sources/KugouSource');
    const source = createKugouSource({ settings: makeSettings() });
    await expect(source.resolve({ ...makeSong('kugou:ABC', KUGOU_SOURCE_ID), kugouFileHash: 'ABC' }))
      .rejects.toMatchObject({ code: 'VIP_OR_PAID' });
  });
});

describe('UPGRADE4 T02 - 四平台 fail-soft 与去重', () => {
  it('单源失败不影响其余源（Promise.allSettled）', async () => {
    const settings = { get: () => ({ enabledSources: {} }), set: vi.fn() };
    const manager = new SourceManager(settings as never, { register: vi.fn() } as never);
    manager.register({
      id: 'netease-search', name: '', description: '', isEnabled: () => true,
      search: async () => [makeSong('netease:1', 'netease-search')],
      resolve: async () => ({ url: '' }),
    });
    manager.register({
      id: 'qq', name: '', description: '', isEnabled: () => true,
      search: async () => { throw new SourceError('NETWORK', 'QQ 暂不可用'); },
      resolve: async () => ({ url: '' }),
    });
    manager.register({
      id: 'kugou', name: '', description: '', isEnabled: () => true,
      search: async () => [makeSong('kugou:1', 'kugou')],
      resolve: async () => ({ url: '' }),
    });
    const results = await manager.search('难却');
    expect(results.map((song) => song.sourceId)).toEqual(['netease-search', 'kugou']);
  });

  it('聚合结果按统一身份键去重（QQ/酷狗纳入）', () => {
    const first = makeSong('qq:a', 'qq');
    first.qqSongId = 'SAME';
    const second = makeSong('qq:b', 'qq');
    second.qqSongId = 'same';
    expect(appendUniqueSongs([first], [second])).toHaveLength(1);
  });

  it('老配置缺 qq/kugou 键时按 !== false 视为启用', () => {
    const settings = { get: () => ({ enabledSources: { 'netease-search': true } }), set: vi.fn() };
    const manager = new SourceManager(settings as never, { register: vi.fn() } as never);
    manager.register({
      id: 'qq', name: '', description: '', isEnabled: () => true,
      search: async () => [makeSong('qq:1', 'qq')], resolve: async () => ({ url: '' }),
    });
    expect(manager.list()[0].enabled).toBe(true);
  });
});

describe('UPGRADE4 T02 - 抖音热歌池服务', () => {
  it('关键词定向三平台，去重后上限 30', async () => {
    const search = vi.fn(async (keyword: string, sourceId?: string) => {
      const results: Song[] = [];
      for (let index = 0; index < 12; index += 1) {
        const song = makeSong(`${sourceId}:${keyword}:${index}`, sourceId ?? '');
        if (sourceId === 'qq') {
          song.qqSongId = `${keyword}-${index}`;
        } else if (sourceId === 'kugou') {
          song.kugouFileHash = `${keyword}-${index}`;
        } else {
          song.neteaseSearchId = `${keyword}-${index}`;
        }
        results.push(song);
      }
      return results;
    });
    const sources = { search } as unknown as SourceManager;
    const service = new DouyinHotPoolService(sources, () => 1000);
    const pool = await service.getHotPool();
    expect(pool.length).toBeLessThanOrEqual(30);
    expect(pool.length).toBeGreaterThan(0);
    expect(new Set(pool.map((song) => song.id)).size).toBe(pool.length);
    expect(search).toHaveBeenCalledWith(DOUYIN_HOT_POOL_KEYWORDS[0], DOUYIN_HOT_POOL_SOURCE_IDS[0]);
  });

  it('TTL 30min 内命中缓存不重复拉取', async () => {
    let now = 1000;
    const search = vi.fn(async (_keyword: string, sourceId?: string) => [makeSong(`${sourceId}:1`, sourceId ?? '')]);
    const sources = { search } as unknown as SourceManager;
    const service = new DouyinHotPoolService(sources, () => now);
    await service.getHotPool();
    const callsAfterFirst = search.mock.calls.length;
    now += 1000;
    await service.getHotPool();
    expect(search.mock.calls.length).toBe(callsAfterFirst);
    now += 31 * 60 * 1000;
    await service.getHotPool();
    expect(search.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('全部源失败静默降级为空池，无未捕获异常', async () => {
    const sources = { search: vi.fn(async () => { throw new Error('风控'); }) } as unknown as SourceManager;
    const service = new DouyinHotPoolService(sources);
    await expect(service.getHotPool()).resolves.toEqual([]);
  });
});
