import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  httpText: vi.fn(),
  httpRequest: vi.fn(),
}));

vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpJson: mocks.httpJson,
  httpText: mocks.httpText,
  httpRequest: mocks.httpRequest,
}));

import type { Song } from '@shared/types/models';
import { SourceError } from '@shared/types/source';
import { songIdentityKey } from '@shared/utils/libraryIdentity';
import {
  createNeteaseSearchSource,
  isNeteaseFreeAudioUrl,
  mapNeteaseSearchSong,
  NETEASE_SEARCH_SOURCE_ID,
} from '../../../main/sources/NeteaseSearchSource';
import { registerBuiltInSources } from '../../../main/sources';
import { SourceManager } from '../../../main/services/SourceManager';
import type { StreamProxyService } from '../../../main/services/StreamProxyService';
import { appendUniqueSongs, groupSongsBySource, sourceBadgeLabel } from '../utils/searchUtils';

const SEARCH_PAYLOAD = {
  result: {
    songs: [
      {
        id: 1887441,
        name: '难却（台上悲欢皆我独吟唱）',
        artists: [{ name: '阿YueYue' }, { name: '歌手二' }],
        album: { name: '难却', picUrl: 'https://p1.music.126.net/cover.jpg' },
        duration: 245000,
        fee: 0,
      },
      {
        id: 1887442,
        name: '难却（氛围鼓点）',
        artists: [{ name: 'DJ版' }],
        album: { name: '难却', picUrl: '' },
        duration: 198000,
        fee: 0,
      },
      { id: 9999999, name: '付费歌曲', artists: [{ name: 'VIP' }], duration: 1000, fee: 1 },
    ],
  },
};

function fakeSettings(overrides: Record<string, boolean> = {}): never {
  return {
    get: () => ({ enabledSources: overrides, playbackCacheEnabled: false }),
    set: vi.fn(),
  } as never;
}

function fakeFetch(status: number, location: string): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    status,
    headers: { get: (key: string) => (key.toLowerCase() === 'location' ? location : null) },
  }));
}

beforeEach(() => {
  mocks.httpJson.mockReset();
  mocks.httpText.mockReset().mockResolvedValue('');
  mocks.httpRequest.mockReset();
  vi.unstubAllGlobals();
});

describe('网易云搜索源 - 公开搜索结果映射', () => {
  it('映射歌名/歌手/专辑/时长/封面，并使用稳定身份键', () => {
    const song = mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[0], 12345);
    expect(song).toMatchObject({
      id: 'netease-search:1887441',
      title: '难却（台上悲欢皆我独吟唱）',
      artist: '阿YueYue / 歌手二',
      album: '难却',
      duration: 245,
      source: 'network',
      sourceId: NETEASE_SEARCH_SOURCE_ID,
      neteaseSearchId: '1887441',
      coverPath: 'https://p1.music.126.net/cover.jpg',
      rawUrl: 'https://music.163.com/song?id=1887441',
      addedAt: 12345,
    });
  });

  it('跳过 VIP/付费、无 id、空标题条目，不尝试任何绕过', () => {
    expect(mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[2])).toBeNull();
    expect(mapNeteaseSearchSong({ name: '无 id' })).toBeNull();
    expect(mapNeteaseSearchSong({ id: 1, name: '  ' })).toBeNull();
  });

  it('搜索请求只访问公开 /api/search/get/web 且参数正确', async () => {
    mocks.httpJson.mockResolvedValue(SEARCH_PAYLOAD);
    const source = createNeteaseSearchSource();
    const songs = await source.search('难却');
    const [url, options] = mocks.httpJson.mock.calls[0];
    expect(url).toContain('https://music.163.com/api/search/get/web?');
    expect(url).toContain('s=%E9%9A%BE%E5%8D%B4');
    expect(url).toContain('type=1');
    expect(url).toContain('offset=0');
    expect(url).toContain('limit=20');
    expect(options.headers.Referer).toBe('https://music.163.com/');
    expect(songs.map((song) => song.title)).toEqual([
      '难却（台上悲欢皆我独吟唱）', '难却（氛围鼓点）',
    ]);
    expect(songs.every((song) => song.sourceId === 'netease-search')).toBe(true);
  });

  it('空结果与网络异常分别返回空数组和中文 SourceError', async () => {
    const source = createNeteaseSearchSource();
    mocks.httpJson.mockResolvedValueOnce({ result: { songs: [] } });
    expect(await source.search('不存在的歌')).toEqual([]);

    mocks.httpJson.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(source.search('难却')).rejects.toMatchObject({
      code: 'NETWORK', message: '网易云搜索失败，请检查网络或稍后重试',
    });
  });
});

describe('网易云搜索源 - resolve 仅免费公开直链', () => {
  it('缺少身份字段返回 PARSE 中文错误', async () => {
    const source = createNeteaseSearchSource();
    const song = { ...mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[0]) as Song, neteaseSearchId: undefined, id: 'random' };
    await expect(source.resolve(song)).rejects.toMatchObject({ code: 'PARSE' });
  });

  it('公开 outer/url 重定向到免费 CDN 时返回直链与 Referer', async () => {
    const cdn = 'https://m10.music.126.net/20261221/abc/def.mp3';
    expect(isNeteaseFreeAudioUrl(cdn)).toBe(true);
    fakeFetch(302, cdn);
    const source = createNeteaseSearchSource();
    const track = await source.resolve(mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[0]) as Song);
    expect(track).toMatchObject({ url: cdn, headers: { Referer: 'https://music.163.com/' } });
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('/song/media/outer/url?id=1887441.mp3');
  });

  it('非免费 CDN（VIP/错误页）返回中文降级，不碰 VIP 与签名', async () => {
    expect(isNeteaseFreeAudioUrl('https://music.163.com/')).toBe(false);
    fakeFetch(302, 'https://music.163.com/');
    const source = createNeteaseSearchSource();
    await expect(source.resolve(mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[0]) as Song))
      .rejects.toMatchObject({ code: 'VIP_OR_PAID', message: '该歌曲暂无法免费播放，请更换其他歌曲或音源' });
  });

  it('网络失败归一化为 NETWORK 中文错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const source = createNeteaseSearchSource();
    await expect(source.resolve(mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[1]) as Song))
      .rejects.toMatchObject({ code: 'NETWORK', message: '网易云播放地址解析失败，请检查网络或稍后重试' });
  });
});

describe('网易云搜索源 - 注册、聚合、去重与合规', () => {
  it('默认注册在内置音源末尾且默认启用，不恢复音源 Tab 或 Cookie 设置', () => {
    const settings = fakeSettings();
    const manager = new SourceManager(settings, {} as StreamProxyService);
    registerBuiltInSources(manager, settings);
    const ids = manager.list().map((source) => source.id);
    // UPGRADE4 REQ-1：四平台内置聚合新增 qq/kugou（注册在网易云之后）
    expect(ids).toEqual(['public-api', 'bilibili', 'ccmixter', 'douyin', 'netease-search', 'qq', 'kugou']);
    expect(manager.list().find((source) => source.id === 'netease-search')?.name).toBe('网易云搜索');
    expect(manager.list().find((source) => source.id === 'netease-search')?.enabled).toBe(true);
    expect(createNeteaseSearchSource().isEnabled()).toBe(true);
  });

  it('聚合搜索自动包含网易云中文结果', async () => {
    mocks.httpJson.mockImplementation(async (url: string) => (
      url.includes('music.163.com') ? SEARCH_PAYLOAD : []
    ));
    const settings = fakeSettings();
    const manager = new SourceManager(settings, {} as StreamProxyService);
    registerBuiltInSources(manager, settings);
    const songs = await manager.search('难却');
    expect(songs.map((song) => song.sourceId)).toContain('netease-search');
    expect(songs.some((song) => song.title.includes('难却'))).toBe(true);
  });

  it('身份键去重避免同一首歌重复，来源徽标显示网易云', () => {
    const first = mapNeteaseSearchSong(SEARCH_PAYLOAD.result.songs[0]) as Song;
    const duplicate = { ...first, id: 'another-uuid' };
    const merged = appendUniqueSongs([first], [duplicate]);
    expect(merged).toHaveLength(1);
    expect(songIdentityKey(first)).toBe('netease-search:1887441');
    expect(sourceBadgeLabel('netease-search')).toBe('网易云');
    expect(groupSongsBySource(merged)[0].label).toBe('网易云');
  });

  it('源码全项目确认没有重新引入 neteaseCookie 设置或网易云音源 Tab', () => {
    const files = [
      'src/main/sources/NeteaseSearchSource.ts',
      'src/main/sources/index.ts',
      'src/main/services/SettingsService.ts',
      'src/renderer/src/utils/defaultSettings.ts',
      'src/renderer/src/components/settings/SourceSettings.tsx',
      'src/renderer/src/pages/OnlineSourcesPage.tsx',
    ];
    files.forEach((file) => {
      const text = readFileSync(resolve(__dirname, '../../../..', file), 'utf-8');
      expect(text.toLowerCase()).not.toContain('neteasecookie');
      expect(text).not.toContain('网易云音源');
    });
    const source = readFileSync(resolve(__dirname, '../../../main/sources/NeteaseSearchSource.ts'), 'utf-8');
    expect(source).toContain('/api/search/get/web');
    expect(source).toContain('VIP_OR_PAID');
    // 不调用任何登录/签名/VIP 接口
    expect(source).not.toContain('cookie');
    expect(source).not.toMatch(/weapi|asrsea|csrf/);
    expect(SourceError).toBeTypeOf('function');
  });
});
