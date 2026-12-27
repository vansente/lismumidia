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

const mocks = vi.hoisted(() => ({
  httpJson: vi.fn(),
}));

// LyricService 通过 ../utils/http 请求各歌词源，这里整体替换该模块
vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpRequest: vi.fn(),
  httpText: vi.fn(),
  httpJson: mocks.httpJson,
}));

import type { Lyric, Song } from '@shared/types/models';
import {
  LyricService,
  LYRIC_SOURCE_TIMEOUTS,
  lyricIdentityCacheKey,
  pickBestLrclibResult,
} from '../../../main/services/LyricService';

/** 网络歌曲（无本地文件路径），title 为原始视频标题 */
function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: '【高清】《用情》张信哲 Live 版',
    artist: 'B站UP主',
    album: 'B站音频',
    duration: 269,
    source: 'network',
    sourceId: 'bilibili',
    addedAt: Date.now(),
    ...overrides,
  };
}

/** 最小 DatabaseService stub：LyricService 只依赖 getLyric/saveLyric */
function makeDb(): { getLyric: () => null; saveLyric: ReturnType<typeof vi.fn> } {
  return { getLyric: () => null, saveLyric: vi.fn() };
}

/** 主源（网易云）未命中：搜索无 id，直接降级到 LRCLIB */
function missNetease(): void {
  mocks.httpJson.mockResolvedValueOnce({ result: { songs: [] } });
}

describe('lyricIdentityCacheKey - 歌词身份键缓存（纯函数）', () => {
  it('同一首网络歌曲不同 song.id 得到相同缓存 key', () => {
    const a = makeSong({ id: 'search-1', bvid: 'BV1xx' });
    const b = makeSong({ id: 'search-2', bvid: 'BV1xx' });
    expect(lyricIdentityCacheKey(a)).toBe(lyricIdentityCacheKey(b));
    expect(lyricIdentityCacheKey(a).startsWith('key:')).toBe(true);
  });

  it('不同歌曲得到不同缓存 key', () => {
    expect(lyricIdentityCacheKey(makeSong({ title: '用情' })))
      .not.toBe(lyricIdentityCacheKey(makeSong({ title: '晴天' })));
  });
});

describe('pickBestLrclibResult - LRCLIB search 结果最优挑选（纯函数）', () => {
  const results = [
    { trackName: '用情', plainLyrics: 'plain far', duration: 400 },
    { trackName: '用情', plainLyrics: 'plain near', duration: 270 },
    { trackName: '用情', syncedLyrics: '[00:10.00]line', duration: 400 },
    { trackName: '用情', syncedLyrics: '[00:20.00]line', duration: 271 },
  ];

  it('优先 synced 且时长差 < 5 秒的条目', () => {
    const best = pickBestLrclibResult(results, 269);
    expect(best).toHaveProperty('syncedLyrics', '[00:20.00]line');
  });

  it('时长都差异过大时取首个 synced 条目', () => {
    const best = pickBestLrclibResult(
      [
        { trackName: '用情', syncedLyrics: '[00:01.00]a', duration: 400 },
        { trackName: '用情', syncedLyrics: '[00:02.00]b', duration: 300 },
      ],
      269,
    );
    expect(best).toHaveProperty('syncedLyrics', '[00:01.00]a');
  });

  it('无 synced 时退回 plain（同样优按时长接近）', () => {
    const best = pickBestLrclibResult(
      [
        { trackName: '用情', plainLyrics: 'far', duration: 400 },
        { trackName: '用情', plainLyrics: 'near', duration: 269 },
      ],
      269,
    );
    expect(best).toHaveProperty('plainLyrics', 'near');
  });

  it('song 无时长信息时取首个 synced 条目', () => {
    const best = pickBestLrclibResult(
      [
        { trackName: '用情', plainLyrics: 'p' },
        { trackName: '用情', syncedLyrics: '[00:01.00]a' },
      ],
      0,
    );
    expect(best).toHaveProperty('syncedLyrics', '[00:01.00]a');
  });

  it('空数组 / undefined / 全为空歌词时返回 null', () => {
    expect(pickBestLrclibResult([], 100)).toBeNull();
    expect(pickBestLrclibResult(undefined, 100)).toBeNull();
    expect(pickBestLrclibResult([{ trackName: '用情' }], 100)).toBeNull();
  });
});

describe('LyricService - 多源降级链路（网易云公开歌词 → LRCLIB 兜底）', () => {
  let service: LyricService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(() => {
    mocks.httpJson.mockReset();
    db = makeDb();
    service = new LyricService(db as never);
  });

  it('主源网易云命中：搜索拿 id → 取 lrc → parseLrc，不再请求 LRCLIB', async () => {
    mocks.httpJson
      .mockResolvedValueOnce({ result: { songs: [{ id: 74715426 }] } })
      .mockResolvedValueOnce({ lrc: { lyric: '[00:01.00]第一句\n[00:05.00]第二句' } });

    const lyric = await service.getForSong(makeSong({ title: '用情' }));

    expect(mocks.httpJson).toHaveBeenCalledTimes(2);
    const searchUrl = mocks.httpJson.mock.calls[0][0] as string;
    const lyricUrl = mocks.httpJson.mock.calls[1][0] as string;
    expect(searchUrl.startsWith('https://music.163.com/api/search/get/web?')).toBe(true);
    expect(searchUrl).toContain('s=');
    expect(new URL(searchUrl).searchParams.get('type')).toBe('1');
    expect(lyricUrl).toContain('https://music.163.com/api/song/lyric?id=74715426');
    expect(lyric.source).toBe('online');
    expect(lyric.lines.map((line) => line.text)).toEqual(['第一句', '第二句']);
    // 按 songId + 曲目身份键双写缓存
    expect(db.saveLyric).toHaveBeenCalledTimes(2);
    expect(db.saveLyric.mock.calls[1][0].songId).toContain('key:');
  });

  it('国内源超时设置 7 秒，请求带 Referer，只读取公开歌词数据', async () => {
    mocks.httpJson
      .mockResolvedValueOnce({ result: { songs: [{ id: 1 }] } })
      .mockResolvedValueOnce({ lrc: { lyric: '[00:02.00]句' } });
    await service.getForSong(makeSong({ title: '用情' }));

    for (const [, options] of mocks.httpJson.mock.calls) {
      expect(options.timeoutMs).toBeGreaterThan(0);
      expect(options.timeoutMs).toBeLessThanOrEqual(LYRIC_SOURCE_TIMEOUTS.netease);
      expect(options.headers.Referer).toBe('https://music.163.com/');
    }
    expect(LYRIC_SOURCE_TIMEOUTS.netease).toBeLessThanOrEqual(8000);
  });

  it('首个候选 lrc.lyric 为空时换下一个候选（热门歌曲同名条目场景）', async () => {
    mocks.httpJson
      .mockResolvedValueOnce({ result: { songs: [{ id: 74715426 }, { id: 1330348068 }, { id: 1475596788 }] } })
      .mockResolvedValueOnce({ lrc: { lyric: '' } })
      .mockResolvedValueOnce({ lrc: { lyric: '[00:05.00]起风了候选句' } });

    const lyric = await service.getForSong(makeSong({ title: '起风了' }));

    expect(mocks.httpJson).toHaveBeenCalledTimes(3);
    expect(mocks.httpJson.mock.calls[2][0]).toContain('id=1330348068');
    expect(lyric.source).toBe('online');
    expect(lyric.lines[0].text).toBe('起风了候选句');
  });

  it('国内源 LRC 解析：offset 元数据生效，ar/ti 元数据包被忽略', async () => {
    mocks.httpJson
      .mockResolvedValueOnce({ result: { songs: [{ id: 2 }] } })
      .mockResolvedValueOnce({
        lrc: { lyric: '[ar:歌手]\n[ti:歌名]\n[offset:500]\n[00:10.00]第一句\n[00:15.00]第二句' },
      });

    const lyric = await service.getForSong(makeSong({ title: '用情' }));
    expect(lyric.offsetMs).toBe(500);
    expect(lyric.lines).toHaveLength(2);
    expect(lyric.lines[0].text).toBe('第一句');
  });

  it('主源搜索抛错 → 静默降级 LRCLIB /api/get 命中', async () => {
    mocks.httpJson
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce({ syncedLyrics: '[00:01.00]LRCLIB 句' });

    const lyric = await service.getForSong(makeSong({ title: '用情' }));

    expect(mocks.httpJson).toHaveBeenCalledTimes(2);
    const fallbackUrl = mocks.httpJson.mock.calls[1][0] as string;
    expect(fallbackUrl).toContain('https://lrclib.net/api/get');
    expect(fallbackUrl).toContain('artist_name=');
    expect(mocks.httpJson.mock.calls[1][1]).toMatchObject({ timeoutMs: LYRIC_SOURCE_TIMEOUTS.lrclib });
    expect(lyric.source).toBe('online');
    expect(lyric.lines[0].text).toBe('LRCLIB 句');
  });

  it('主源 lrc.lyric 为空（冷门歌曲未收录）→ 降级 LRCLIB 搜索兜底', async () => {
    mocks.httpJson
      .mockResolvedValueOnce({ result: { songs: [{ id: 3 }] } })
      .mockResolvedValueOnce({ lrc: { lyric: '' } })
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValueOnce([
        { trackName: '用情', syncedLyrics: '[00:10.00]近时长句', duration: 270 },
        { trackName: '用情', syncedLyrics: '[00:20.00]远时长句', duration: 500 },
      ]);

    const lyric = await service.getForSong(makeSong());

    expect(mocks.httpJson).toHaveBeenCalledTimes(5);
    expect(lyric.source).toBe('online');
    expect(lyric.lines[0].text).toBe('近时长句');
  });

  it('LRCLIB 域名正确且只返回 plainLyrics 时转单行 LRC', async () => {
    missNetease();
    mocks.httpJson
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValueOnce([{ trackName: '用情', plainLyrics: '第一行\n第二行', duration: 269 }]);

    const lyric = await service.getForSong(makeSong({ title: '用情' }));
    const url = mocks.httpJson.mock.calls[1][0] as string;
    expect(url.startsWith('https://lrclib.net/')).toBe(true);
    expect(url).not.toContain('api.lrclib.net');
    expect(lyric.source).toBe('online');
    expect(lyric.lines.length).toBeGreaterThan(0);
  });

  it('全链路失败（主源 + LRCLIB×3 均异常）→ source=none，不抛错也不写缓存', async () => {
    mocks.httpJson.mockRejectedValue(new Error('ECONNRESET'));
    const lyric = await service.getForSong(makeSong());

    expect(mocks.httpJson).toHaveBeenCalledTimes(4);
    expect(lyric).toMatchObject({ songId: 'song-1', lines: [], offsetMs: 0, source: 'none' });
    expect(db.saveLyric).not.toHaveBeenCalled();
  });

  it('缓存命中时直接返回缓存，不发起网络请求', async () => {
    const cachedDb = {
      getLyric: vi.fn(() => ({ songId: 'song-1', lines: [{ time: 0, text: '缓存句' }], offsetMs: 0, source: 'local' as const })),
      saveLyric: vi.fn(),
    };
    const cachedService = new LyricService(cachedDb as never);
    const lyric: Lyric = await cachedService.getForSong(makeSong());

    expect(mocks.httpJson).not.toHaveBeenCalled();
    expect(lyric.lines[0].text).toBe('缓存句');
    expect(cachedDb.saveLyric).not.toHaveBeenCalled();
  });

  it('网络歌曲 song.id 变化后按曲目身份键命中缓存，不重复联网', async () => {
    const identityDb = {
      getLyric: vi.fn((key: string) => key.startsWith('key:')
        ? { songId: key, lines: [{ time: 0, text: '身份缓存句' }], offsetMs: 0, source: 'online' as const }
        : null),
      saveLyric: vi.fn(),
    };
    const identityService = new LyricService(identityDb as never);
    const lyric: Lyric = await identityService.getForSong(makeSong({ id: 'new-search-id' }));

    expect(mocks.httpJson).not.toHaveBeenCalled();
    expect(lyric.lines[0].text).toBe('身份缓存句');
    expect(lyric.songId).toBe('new-search-id');
  });

  it('联网检索 searchOnline 忽略现有缓存直接请求并双写', async () => {
    mocks.httpJson
      .mockResolvedValueOnce({ result: { songs: [{ id: 9 }] } })
      .mockResolvedValueOnce({ lrc: { lyric: '[00:02.00]新检索句' } });
    const lyric = await service.searchOnline(makeSong({ title: '用情' }));

    expect(mocks.httpJson).toHaveBeenCalledTimes(2);
    expect(lyric.lines[0].text).toBe('新检索句');
    expect(db.saveLyric).toHaveBeenCalledTimes(2);
  });
});
