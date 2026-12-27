import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mocks = vi.hoisted(() => ({ httpText: vi.fn(), httpRequest: vi.fn(), httpJson: vi.fn() }));
vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) test',
  httpRequest: mocks.httpRequest,
  httpText: mocks.httpText,
  httpJson: mocks.httpJson,
}));

import log from 'electron-log';
import type { Settings, Song } from '@shared/types/models';
import type { MusicSource } from '@shared/types/source';
import type { SettingsService } from '../../../main/services/SettingsService';
import type { StreamProxyService } from '../../../main/services/StreamProxyService';
import { SourceManager } from '../../../main/services/SourceManager';
import { registerBuiltInSources } from '../../../main/sources';
import {
  createDouyinSource,
  douyinDurationSeconds,
  extractAudioUrl,
  extractAwemeId,
  parseDouyinHtml,
} from '../../../main/sources/DouyinSource';

const AWEME_ID = '7384938584939291172';
const MUSIC_URL = 'https://sf.example.com/audio/bgm.mp3';
const VIDEO_URL = 'https://sf.example.com/video/clip.mp4';

function makeSettings(enabled = true, cookie = ''): SettingsService {
  const settings: Settings = {
    musicFolders: [], autoStart: false, minimizeToTray: true, volume: 70, playMode: 'sequence',
    lyric: {
      enabled: false, fontSize: 24, color: '#ffffff', activeColor: '#4fd1c5',
      lineHeight: 1.6, alwaysOnTop: true, opacity: 0.85,
    },
    enabledSources: { 'public-api': true, bilibili: true, ccmixter: true, douyin: enabled },
    shortcuts: { playPause: '', next: '', prev: '', volumeUp: '', volumeDown: '' },
    bilibiliCookie: '', douyinCookie: cookie, playbackCacheEnabled: false, playbackCacheDir: '', theme: 'dark', language: 'zh-CN',
    backgroundImagePath: '', weatherEffectsEnabled: true, equalizerPreset: 'off', autoLibraryEnabled: true, hideBackgroundWhenEffectsOn: false,
  };
  return { get: () => settings } as unknown as SettingsService;
}

function makeAweme(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    aweme_id: AWEME_ID,
    desc: '测试【背景音乐】作品',
    author: { nickname: '音乐达人' },
    music: { title: '测试背景音乐', play_url: { url_list: [MUSIC_URL] } },
    video: {
      duration: 185000,
      cover: { url_list: ['https://p.example.com/cover.jpg'] },
      play_addr: { url_list: [VIDEO_URL] },
    },
    ...overrides,
  };
}

/** 模拟公开页面内嵌 JSON（含嵌套对象，验证括号配对解析） */
function makePage(awemes: unknown[]): string {
  const routerData = {
    loaderData: {
      'video_(id)/page': { videoInfoRes: { item_list: awemes } },
    },
  };
  return `<html><script>window._ROUTER_DATA = ${JSON.stringify(routerData)};</script><body>抖音</body></html>`;
}

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 's1', title: '测试作品', artist: '音乐达人', album: '抖音视频音乐', duration: 185,
    source: 'network', sourceId: 'douyin', douyinId: AWEME_ID,
    rawUrl: `https://www.douyin.com/video/${AWEME_ID}`, addedAt: Date.now(),
    ...overrides,
  };
}

/** MusicSource.parseUrl 是可选方法，测试内先断言存在再调用 */
async function callParseUrl(source: MusicSource, input: string): Promise<Song | null> {
  if (!source.parseUrl) {
    throw new Error('该音源未实现 parseUrl');
  }
  return source.parseUrl(input);
}

describe('抖音音源 - extractAwemeId 链接解析', () => {
  it('纯视频 ID 原样返回', () => {
    expect(extractAwemeId(AWEME_ID)).toBe(AWEME_ID);
  });

  it('分享文案中的完整链接可提取视频 ID', () => {
    const text = `8.92 复制打开抖音，看看【音乐达人的作品】 https://www.douyin.com/video/${AWEME_ID}?modal_id=${AWEME_ID} 打开抖音搜索页扫一扫`;
    expect(extractAwemeId(text)).toBe(AWEME_ID);
  });

  it('note 页面与 modal_id 查询参数均可提取', () => {
    expect(extractAwemeId(`https://www.douyin.com/note/${AWEME_ID}`)).toBe(AWEME_ID);
    expect(extractAwemeId(`https://www.douyin.com/discover?modal_id=${AWEME_ID}`)).toBe(AWEME_ID);
  });

  it('短链与无关文本返回空串，交由其他音源继续解析', () => {
    expect(extractAwemeId('https://v.douyin.com/iRxxabc/')).toBe('');
    expect(extractAwemeId('这不是抖音链接')).toBe('');
    expect(extractAwemeId('')).toBe('');
  });
});

describe('抖音音源 - parseDouyinHtml 公开页面数据解析', () => {
  it('从嵌套 _ROUTER_DATA 中收集视频对象，不截断内嵌 JSON', () => {
    const awemes = parseDouyinHtml(makePage([makeAweme()]));
    expect(awemes).toHaveLength(1);
    expect(String(awemes[0].aweme_id)).toBe(AWEME_ID);
    expect(awemes[0].author?.nickname).toBe('音乐达人');
  });

  it('支持 __INITIAL_STATE__ 与 base64 RENDER_DATA，并按 ID 去重', () => {
    const state = { awemeDetail: { aweme_id: AWEME_ID, desc: '初始状态' } };
    const render = { aweme_list: [makeAweme(), makeAweme()] };
    const html = `<script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script>`
      + `<script id="RENDER_DATA" type="application/json">${Buffer.from(JSON.stringify(render)).toString('base64')}</script>`;
    const awemes = parseDouyinHtml(html);
    expect(awemes).toHaveLength(1);
    expect(awemes[0].desc).toBe('初始状态');
  });

  it('RENDER_DATA 未做 URI 编码且含字面量 % 时仍能解析', () => {
    const render = { aweme_list: [{ aweme_id: AWEME_ID, desc: '100% 音乐' }] };
    const html = `<script id="RENDER_DATA">${Buffer.from(JSON.stringify(render)).toString('base64')}</script>`;
    const awemes = parseDouyinHtml(html);
    expect(awemes).toHaveLength(1);
    expect(awemes[0].desc).toBe('100% 音乐');
  });

  it('RENDER_DATA 为 base64 + URI 编码时也能还原视频对象', () => {
    const render = { aweme_list: [{ aweme_id: AWEME_ID, desc: 'URI 编码数据' }] };
    const encoded = Buffer.from(encodeURIComponent(JSON.stringify(render))).toString('base64');
    const awemes = parseDouyinHtml(`<script id="RENDER_DATA">${encoded}</script>`);
    expect(awemes).toHaveLength(1);
    expect(String(awemes[0].aweme_id)).toBe(AWEME_ID);
    expect(awemes[0].desc).toBe('URI 编码数据');
  });

  it('无数据或损坏 JSON 返回空数组', () => {
    expect(parseDouyinHtml('<html><body>验证页面</body></html>')).toEqual([]);
    expect(parseDouyinHtml('window._ROUTER_DATA = { broken')).toEqual([]);
    expect(parseDouyinHtml('')).toEqual([]);
  });
});

describe('抖音音源 - 工具函数', () => {
  it('优先取音乐直链，缺失时回退视频音轨', () => {
    expect(extractAudioUrl({ music: { play_url: { url_list: ['ftp://bad', MUSIC_URL] } } })).toBe(MUSIC_URL);
    expect(extractAudioUrl({ video: { play_addr: { url_list: [VIDEO_URL] } } })).toBe(VIDEO_URL);
    expect(extractAudioUrl({})).toBe('');
  });

  it('时长毫秒转秒，秒值与非法值兜底', () => {
    expect(douyinDurationSeconds(185000)).toBe(185);
    expect(douyinDurationSeconds(42)).toBe(42);
    expect(douyinDurationSeconds('185000')).toBe(185);
    expect(douyinDurationSeconds(undefined)).toBe(0);
    expect(douyinDurationSeconds('abc')).toBe(0);
  });
});

describe('抖音音源 - search 映射与降级', () => {
  beforeEach(() => {
    mocks.httpText.mockReset();
    mocks.httpRequest.mockReset();
    vi.mocked(log.warn).mockClear();
  });

  it('请求公开搜索页并映射为 network/douyin 歌曲（封面、时长、作者齐全）', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const source = createDouyinSource({ settings: makeSettings() });
    const songs = await source.search('背景音乐');

    expect(mocks.httpText).toHaveBeenCalledWith(
      'https://www.douyin.com/search/%E8%83%8C%E6%99%AF%E9%9F%B3%E4%B9%90?type=video',
      expect.objectContaining({ timeoutMs: 10000 }),
    );
    expect(songs).toHaveLength(1);
    expect(songs[0]).toMatchObject({
      title: '测试【背景音乐】作品',
      artist: '音乐达人',
      album: '抖音视频音乐',
      duration: 185,
      source: 'network',
      sourceId: 'douyin',
      douyinId: AWEME_ID,
      coverPath: 'https://p.example.com/cover.jpg',
    });
    expect(songs[0].id).toBeTruthy();
    expect(songs[0].addedAt).toBeGreaterThan(0);
  });

  it('遵守 pageSize 上限，过滤无效条目；失败时降级为空且不抛错', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme(), makeAweme({ aweme_id: 'x' })]));
    const source = createDouyinSource({ settings: makeSettings() });
    expect(await source.search('x', { pageSize: 999 })).toHaveLength(1);

    mocks.httpText.mockRejectedValue(new Error('network down'));
    expect(await source.search('x')).toEqual([]);
    expect(log.warn).toHaveBeenCalled();
    expect(String(vi.mocked(log.warn).mock.calls[0][0])).toContain('抖音搜索失败');
  });

  it('风控页与结构变更均降级为空结果，不抛错阻塞聚合搜索', async () => {
    const source = createDouyinSource({ settings: makeSettings() });
    mocks.httpText.mockResolvedValue('<html><body>请完成滑块验证后继续访问</body></html>');
    expect(await source.search('背景音乐')).toEqual([]);
    mocks.httpText.mockResolvedValue('<html><body>页面结构已调整，无内嵌数据</body></html>');
    expect(await source.search('背景音乐')).toEqual([]);
  });

  it('空白关键词短路且 isEnabled 跟随开关', async () => {
    const source = createDouyinSource({ settings: makeSettings(false) });
    expect(await source.search('   ')).toEqual([]);
    expect(mocks.httpText).not.toHaveBeenCalled();
    expect(source.isEnabled()).toBe(false);
    expect(createDouyinSource({ settings: makeSettings(true) }).isEnabled()).toBe(true);
  });
});

describe('抖音音源 - parseUrl 分享链接解析', () => {
  beforeEach(() => {
    mocks.httpText.mockReset();
    mocks.httpRequest.mockReset();
  });

  it('解析分享文案并返回可播放歌曲快照', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const source = createDouyinSource({ settings: makeSettings() });
    const song = await callParseUrl(source, `看看这个视频 https://www.douyin.com/video/${AWEME_ID}`);

    expect(song).toMatchObject({
      title: '测试【背景音乐】作品', artist: '音乐达人', source: 'network',
      sourceId: 'douyin', douyinId: AWEME_ID,
      rawUrl: `https://www.douyin.com/video/${AWEME_ID}`,
    });
    expect(mocks.httpText).toHaveBeenCalledWith(
      `https://www.douyin.com/video/${AWEME_ID}`,
      expect.anything(),
    );
  });

  it('短链仅跟随公开跳转提取最终 URL，不请求签名接口', async () => {
    mocks.httpRequest.mockResolvedValue({ url: `https://www.douyin.com/video/${AWEME_ID}?from=share` });
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const source = createDouyinSource({ settings: makeSettings() });
    const song = await callParseUrl(source, 'https://v.douyin.com/iRxxabc/');
    expect(song?.douyinId).toBe(AWEME_ID);
    expect(mocks.httpRequest).toHaveBeenCalledTimes(1);
  });

  it('短链被重定向到外部站点时不认领，交由其他音源处理', async () => {
    mocks.httpRequest.mockResolvedValue({ url: `https://evil.example.com/video/${AWEME_ID}` });
    const source = createDouyinSource({ settings: makeSettings() });
    expect(await callParseUrl(source, 'https://v.douyin.com/iRxxabc/')).toBeNull();
    expect(mocks.httpText).not.toHaveBeenCalled();
  });

  it('旧版 iesdouyin.com/share/video 分享链接仍可解析', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const source = createDouyinSource({ settings: makeSettings() });
    const song = await callParseUrl(source, `https://www.iesdouyin.com/share/video/${AWEME_ID}/`);
    expect(song?.douyinId).toBe(AWEME_ID);
    expect(mocks.httpRequest).not.toHaveBeenCalled();
  });

  it('页面无匹配视频时 parseUrl 返回 null，不误用相关推荐', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme({ aweme_id: '9999999999999999999' })]));
    const source = createDouyinSource({ settings: makeSettings() });
    expect(await callParseUrl(source, AWEME_ID)).toBeNull();
  });

  it('非抖音输入返回 null，不发起网络请求', async () => {
    const source = createDouyinSource({ settings: makeSettings() });
    expect(await callParseUrl(source, 'BV17x411w7KC')).toBeNull();
    expect(await callParseUrl(source, '这不是抖音链接')).toBeNull();
    expect(mocks.httpText).not.toHaveBeenCalled();
  });

  it('其他域名链接即便含 19 位数字也不应被抖音误认领', async () => {
    const source = createDouyinSource({ settings: makeSettings() });
    expect(extractAwemeId(`https://www.bilibili.com/video/${AWEME_ID}`)).toBe('');
    expect(await callParseUrl(source, `https://www.bilibili.com/video/${AWEME_ID}`)).toBeNull();
    expect(mocks.httpText).not.toHaveBeenCalled();
  });

  it('触发安全验证时抛出中文 RISK_CONTROL 错误', async () => {
    mocks.httpText.mockResolvedValue('<html><body>请完成滑块验证后继续访问</body></html>');
    const source = createDouyinSource({ settings: makeSettings() });
    await expect(callParseUrl(source, AWEME_ID)).rejects.toMatchObject({
      code: 'RISK_CONTROL', name: 'SourceError', message: expect.stringContaining('安全验证'),
    });
  });
});

describe('抖音音源 - resolve 契约与请求头', () => {
  beforeEach(() => {
    mocks.httpText.mockReset();
    mocks.httpRequest.mockReset();
  });

  it('返回音乐直链并注入 Referer/UA（无 Cookie 时不带 Cookie 头）', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const source = createDouyinSource({ settings: makeSettings() });
    const track = await source.resolve(makeSong());

    expect(track.url).toBe(MUSIC_URL);
    expect(track.headers?.Referer).toBe('https://www.douyin.com/');
    expect(track.headers?.['User-Agent']).toContain('Mozilla/5.0');
    expect(track.headers?.Cookie).toBeUndefined();
    expect(track.expiresAt).toBeGreaterThan(Date.now());
  });

  it('配置了 Cookie 时随 headers 交给 StreamProxy，不上传到其他服务', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const source = createDouyinSource({ settings: makeSettings(true, 'sessionid=abc') });
    const track = await source.resolve(makeSong());
    expect(track.headers?.Cookie).toBe('sessionid=abc');

    const requestHeaders = mocks.httpText.mock.calls[0][1]?.headers as Record<string, string>;
    expect(requestHeaders.Cookie).toBe('sessionid=abc');
    expect(requestHeaders.Referer).toBe('https://www.douyin.com/');
  });

  it('音乐轨缺失时回退视频音轨', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme({ music: {} })]));
    const source = createDouyinSource({ settings: makeSettings() });
    expect((await source.resolve(makeSong())).url).toBe(VIDEO_URL);
  });

  it('缺少视频 ID 抛 PARSE；无音频地址抛 NOT_FOUND', async () => {
    const source = createDouyinSource({ settings: makeSettings() });
    await expect(source.resolve(makeSong({ douyinId: undefined, rawUrl: '' }))).rejects.toMatchObject({ code: 'PARSE' });

    mocks.httpText.mockResolvedValue(makePage([makeAweme({ music: {}, video: { play_addr: { url_list: [] } } })]));
    await expect(source.resolve(makeSong())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('页面无数据或触发风控时给出清晰中文提示', async () => {
    mocks.httpText.mockResolvedValue('<html><body>验证页面</body></html>');
    const source = createDouyinSource({ settings: makeSettings() });
    await expect(source.resolve(makeSong())).rejects.toMatchObject({
      code: 'RISK_CONTROL', message: expect.stringContaining('Cookie'),
    });
  });

  it('页面只有其他视频数据时不得把无关音频当作目标结果', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme({ aweme_id: '9999999999999999999' })]));
    const source = createDouyinSource({ settings: makeSettings() });
    await expect(source.resolve(makeSong())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('抖音音源 - 注册与定向搜索集成', () => {
  beforeEach(() => {
    mocks.httpText.mockReset();
    mocks.httpRequest.mockReset();
    mocks.httpJson.mockReset();
  });

  it('注册后既有音源不变，抖音追加在末尾且默认启用', () => {
    const settings = makeSettings();
    const manager = new SourceManager(settings, {} as StreamProxyService);
    registerBuiltInSources(manager, settings);
    expect(manager.list().map((source) => source.id)).toEqual([
      'public-api', 'bilibili', 'ccmixter', 'douyin', 'netease-search', 'qq', 'kugou',
    ]);
    expect(manager.list().find((source) => source.id === 'douyin')?.enabled).toBe(true);
    expect(manager.list().find((source) => source.id === 'netease-search')?.enabled).toBe(true);
  });

  it('按 sourceId=douyin 定向搜索只请求抖音，不影响其他音源', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    const settings = makeSettings();
    const manager = new SourceManager(settings, {} as StreamProxyService);
    registerBuiltInSources(manager, settings);

    const songs = await manager.search('背景音乐', 'douyin');
    expect(songs).toHaveLength(1);
    expect(songs[0].sourceId).toBe('douyin');
    expect(mocks.httpText).toHaveBeenCalledTimes(1);
    expect(mocks.httpJson).not.toHaveBeenCalled();
  });

  it('聚合搜索同时包含抖音与既有音源，互不抢占结果', async () => {
    mocks.httpText.mockResolvedValue(makePage([makeAweme()]));
    mocks.httpJson.mockImplementation(async (url: string) => {
      if (url.includes('commons.wikimedia.org')) {
        return {
          query: {
            pages: {
              p1: {
                title: 'File:Commons Audio.ogg',
                imageinfo: [{ url: 'https://commons.example.com/audio.ogg' }],
              },
            },
          },
        };
      }
      return [];
    });
    const settings = makeSettings();
    const manager = new SourceManager(settings, {} as StreamProxyService);
    registerBuiltInSources(manager, settings);

    const songs = await manager.search('背景音乐');
    expect(songs.map((song) => song.sourceId)).toContain('douyin');
    expect(songs.map((song) => song.sourceId)).toContain('public-api');
    expect(songs.find((song) => song.sourceId === 'douyin')?.douyinId).toBe(AWEME_ID);
    expect(mocks.httpText).toHaveBeenCalledTimes(1);
    expect(mocks.httpJson).toHaveBeenCalled();
  });
});
