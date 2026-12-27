import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mocks = vi.hoisted(() => ({ httpJson: vi.fn() }));
vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) test',
  httpRequest: vi.fn(),
  httpText: vi.fn(),
  httpJson: mocks.httpJson,
}));

import log from 'electron-log';
import type { Settings, Song } from '@shared/types/models';
import type { SettingsService } from '../../../main/services/SettingsService';
import {
  createCcmixterSource,
  parseCcmixterDuration,
} from '../../../main/sources/CcmixterSource';

function makeSettings(enabled = true): SettingsService {
  const settings: Settings = {
    musicFolders: [], autoStart: false, minimizeToTray: true, volume: 70, playMode: 'sequence',
    lyric: {
      enabled: false, fontSize: 24, color: '#ffffff', activeColor: '#4fd1c5',
      lineHeight: 1.6, alwaysOnTop: true, opacity: 0.85,
    },
    enabledSources: { 'public-api': true, bilibili: true, ccmixter: enabled },
    shortcuts: { playPause: '', next: '', prev: '', volumeUp: '', volumeDown: '' },
    bilibiliCookie: '', douyinCookie: '', playbackCacheEnabled: false, playbackCacheDir: '', theme: 'dark', language: 'zh-CN',
    backgroundImagePath: '', weatherEffectsEnabled: true, equalizerPreset: 'off', autoLibraryEnabled: true, hideBackgroundWhenEffectsOn: false,
  };
  return { get: () => settings } as unknown as SettingsService;
}

/** 实测响应结构样例（flac 在前、mp3 在后，用于验证优先选 mp3） */
function searchPayload(): unknown[] {
  return [
    {
      upload_id: 71592,
      upload_name: 'Waiting',
      user_name: 'JeffSpeed68',
      user_real_name: 'Stefan Kartenberg',
      license_name: 'Attribution Noncommercial (3.0)',
      file_page_url: 'https://ccmixter.org/files/JeffSpeed68/71592',
      files: [
        {
          file_name: 'JeffSpeed68_-_Waiting_1.flac',
          download_url: 'https://ccmixter.org/content/JeffSpeed68/Waiting.flac',
          file_format_info: { 'media-type': 'audio', ps: '3:34' },
        },
        {
          file_name: 'JeffSpeed68_-_Waiting_1.mp3',
          download_url: 'https://ccmixter.org/content/JeffSpeed68/JeffSpeed68_-_Waiting_1.mp3',
          file_rawsize: '3436224',
          file_format_info: { 'media-type': 'audio', ps: '3:34' },
        },
      ],
    },
    {
      upload_id: 71589,
      user_name: 'matthew_c_wright',
      files: [{
        file_name: 'Slow_Piano.ogg',
        download_url: 'https://ccmixter.org/content/matthew_c_wright/Slow_Piano.ogg',
        file_format_info: { 'media-type': 'audio' },
      }],
    },
    { upload_id: 1, upload_name: '没有音频文件', files: [] },
  ];
}

describe('ccMixter 音源 - search 映射与降级', () => {
  beforeEach(() => {
    mocks.httpJson.mockReset();
    vi.mocked(log.warn).mockClear();
  });

  it('调用实测端点 q= 并映射为 Song（mp3 优先、时长解析、完整来源信息）', async () => {
    mocks.httpJson.mockResolvedValue(searchPayload());
    const source = createCcmixterSource({ settings: makeSettings() });
    const songs = await source.search('ambient music');

    expect(mocks.httpJson).toHaveBeenCalledWith(
      'https://ccmixter.org/api/query?f=json&limit=20&q=ambient%20music',
      { timeoutMs: 8000 },
    );
    expect(songs).toHaveLength(2);
    const first = songs[0];
    expect(first.title).toBe('Waiting');
    expect(first.artist).toBe('Stefan Kartenberg');
    expect(first.album).toBe('ccMixter 开放音乐');
    expect(first.duration).toBe(214);
    expect(first.source).toBe('network');
    expect(first.sourceId).toBe('ccmixter');
    expect(first.rawUrl).toBe('https://ccmixter.org/content/JeffSpeed68/JeffSpeed68_-_Waiting_1.mp3');
    expect(first.size).toBe(3436224);
    expect(first.addedAt).toBeGreaterThan(0);
  });

  it('字段容错：缺 user_real_name 用 user_name，缺 upload_name 用文件名，缺时长回退 0', async () => {
    mocks.httpJson.mockResolvedValue(searchPayload());
    const source = createCcmixterSource({ settings: makeSettings() });
    const songs = await source.search('piano');

    expect(songs[1].artist).toBe('matthew_c_wright');
    expect(songs[1].title).toBe('Slow_Piano');
    expect(songs[1].duration).toBe(0);
    expect(songs[1].rawUrl).toContain('Slow_Piano.ogg');
  });

  it('自定义 pageSize 受上限约束；非数组响应返回空数组', async () => {
    mocks.httpJson.mockResolvedValue(searchPayload());
    const source = createCcmixterSource({ settings: makeSettings() });
    await source.search('x', { pageSize: 999 });
    expect(mocks.httpJson.mock.calls[0][0]).toContain('limit=50');

    mocks.httpJson.mockResolvedValue({ unexpected: true });
    expect(await source.search('x')).toEqual([]);
  });

  it('搜索失败时 log.warn 并降级为空结果，不抛错', async () => {
    mocks.httpJson.mockRejectedValue(new Error('network down'));
    const source = createCcmixterSource({ settings: makeSettings() });
    expect(await source.search('anything')).toEqual([]);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(log.warn).mock.calls[0][0]).toContain('ccMixter 搜索失败');
  });

  it('空白关键词直接短路，不发请求', async () => {
    const source = createCcmixterSource({ settings: makeSettings() });
    expect(await source.search('   ')).toEqual([]);
    expect(mocks.httpJson).not.toHaveBeenCalled();
  });

  it('isEnabled 跟随 enabledSources 开关', () => {
    expect(createCcmixterSource({ settings: makeSettings(true) }).isEnabled()).toBe(true);
    expect(createCcmixterSource({ settings: makeSettings(false) }).isEnabled()).toBe(false);
  });
});

describe('ccMixter 音源 - resolve 契约', () => {
  beforeEach(() => { mocks.httpJson.mockReset(); });

  it('返回音频直链并注入实测必需的 Referer/UA，由流代理负责鉴权头', async () => {
    const source = createCcmixterSource({ settings: makeSettings() });
    const song: Song = {
      id: 's1', title: 'Waiting', artist: 'JeffSpeed68', album: 'ccMixter 开放音乐',
      duration: 214, source: 'network', sourceId: 'ccmixter',
      rawUrl: 'https://ccmixter.org/content/JeffSpeed68/JeffSpeed68_-_Waiting_1.mp3',
      addedAt: Date.now(),
    };
    const track = await source.resolve(song);
    expect(track.url).toBe(song.rawUrl);
    expect(track.headers?.Referer).toBe('https://ccmixter.org/');
    expect(track.headers?.['User-Agent']).toContain('Mozilla/5.0');
    expect(track.expiresAt).toBeUndefined();
    expect(mocks.httpJson).not.toHaveBeenCalled();
  });

  it('rawUrl 缺失时抛出 NOT_FOUND 中文 SourceError', async () => {
    const source = createCcmixterSource({ settings: makeSettings() });
    await expect(source.resolve({
      id: 's2', title: 'Broken', artist: 'x', album: 'x', duration: 0,
      source: 'network', sourceId: 'ccmixter', addedAt: Date.now(),
    })).rejects.toMatchObject({ code: 'NOT_FOUND', name: 'SourceError', message: expect.stringContaining('ccMixter') });
  });
});

describe('parseCcmixterDuration - 时长字段解析', () => {
  it('支持 mm:ss、纯秒、数字，非法值回退 0', () => {
    expect(parseCcmixterDuration('3:34')).toBe(214);
    expect(parseCcmixterDuration('214.6')).toBe(215);
    expect(parseCcmixterDuration(214)).toBe(214);
    expect(parseCcmixterDuration('')).toBe(0);
    expect(parseCcmixterDuration(undefined)).toBe(0);
    expect(parseCcmixterDuration('abc')).toBe(0);
  });
});
