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

// LyricService 通过 ../utils/http 请求各歌词源，整体替换该模块
vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpRequest: vi.fn(),
  httpText: vi.fn(),
  httpJson: mocks.httpJson,
}));

import type { Lyric, Song } from '@shared/types/models';
import { LyricService, lyricIdentityCacheKey } from '../../../main/services/LyricService';

/** 网络歌曲（B站），title 为原始视频标题 */
function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'search-1',
    title: '用情',
    artist: '张信哲',
    album: '挚爱',
    duration: 269,
    source: 'network',
    sourceId: 'bilibili',
    addedAt: Date.now(),
    ...overrides,
  };
}

/** 会真实存储的最小 DatabaseService stub：按 songId 键存取，便于验证双写与身份键命中 */
function makeStoringDb() {
  const store = new Map<string, Lyric>();
  return {
    getLyric: vi.fn((key: string) => store.get(key) ?? null),
    saveLyric: vi.fn((lyric: Lyric) => {
      store.set(lyric.songId, lyric);
    }),
  };
}

function neteaseSearchResponse(ids: number[]): unknown {
  return {
    result: {
      songs: ids.map((id) => ({
        id,
        name: `用情${id}`,
        artists: [{ name: id === 1 ? '张信哲' : `其他歌手${id}` }],
        album: { name: '挚爱' },
        duration: 269000,
      })),
    },
  };
}

function neteaseLyricResponse(text: string): unknown {
  return { lrc: { lyric: text } };
}

describe('QA UPGRADE3 - LyricService.searchOnlineCandidates 主进程候选检索', () => {
  let db: ReturnType<typeof makeStoringDb>;
  let service: LyricService;

  beforeEach(() => {
    mocks.httpJson.mockReset();
    db = makeStoringDb();
    service = new LyricService(db as never);
  });

  it('网易云 search 用 limit=10、按 id 去重取前 5 个 id 逐个取 lrc，空歌词不计入候选', async () => {
    // 提供 7 条（含 id=2 重复、id=6 多余），应只取去重后的前 5 个 id：1..5
    mocks.httpJson
      .mockResolvedValueOnce(neteaseSearchResponse([1, 2, 3, 4, 5, 6, 2]))
      // id=1 有词 → 候选
      .mockResolvedValueOnce(neteaseLyricResponse('[00:01.00]第一句\n[00:05.00]第二句'))
      // id=2 空词 → 跳过
      .mockResolvedValueOnce(neteaseLyricResponse(''))
      // id=3..5 有词 → 候选
      .mockResolvedValueOnce(neteaseLyricResponse('[00:02.00]第三句'))
      .mockResolvedValueOnce(neteaseLyricResponse('[00:03.00]第四句'))
      .mockResolvedValueOnce(neteaseLyricResponse('[00:04.00]第五句'))
      // LRCLIB 兜底为空
      .mockResolvedValueOnce([]);

    const candidates = await service.searchOnlineCandidates(makeSong({ title: '用情' }));

    const searchUrl = mocks.httpJson.mock.calls[0][0] as string;
    expect(searchUrl.startsWith('https://music.163.com/api/search/get/web?')).toBe(true);
    expect(new URL(searchUrl).searchParams.get('limit')).toBe('10');

    // 只取前 5 个去重后的 id，id=6 与重复的 id=2 不再请求歌词
    const lyricIds = mocks.httpJson.mock.calls.slice(1, 6).map((call) => {
      const url = new URL(call[0] as string);
      return url.searchParams.get('id');
    });
    expect(lyricIds).toEqual(['1', '2', '3', '4', '5']);

    // 空歌词的 id=2 被排除，最终 4 个网易云候选
    expect(candidates).toHaveLength(4);
    expect(candidates.map((candidate) => candidate.id)).toEqual([
      'netease:1', 'netease:3', 'netease:4', 'netease:5',
    ]);
    // 完整保留元数据（歌名/歌手/专辑/时长秒）
    expect(candidates[0]).toMatchObject({
      title: '用情1',
      artist: '张信哲',
      album: '挚爱',
      duration: 269,
      source: 'netease',
    });
    expect(candidates[0].lines.map((line) => line.text)).toEqual(['第一句', '第二句']);
  });

  it('合并 LRCLIB 补充候选并按歌手匹配度排序（张信哲完全匹配优先）', async () => {
    mocks.httpJson
      .mockResolvedValueOnce(neteaseSearchResponse([1, 2]))
      .mockResolvedValueOnce(neteaseLyricResponse('[00:01.00]网易云句1'))
      .mockResolvedValueOnce(neteaseLyricResponse('[00:01.00]网易云句2'))
      .mockResolvedValueOnce([
        { trackName: '用情', artistName: '张信哲', duration: 270, syncedLyrics: '[00:01.00]LRCLIB 匹配句' },
        { trackName: '用情', artistName: '路人', duration: 500, syncedLyrics: '[00:01.00]LRCLIB 路人句' },
      ]);

    const candidates = await service.searchOnlineCandidates(makeSong({ title: '用情', artist: '张信哲' }));

    expect(candidates).toHaveLength(4);
    // 完全匹配「张信哲」的候选（网易云1 + LRCLIB 匹配句）排最前
    expect(candidates.slice(0, 2).map((candidate) => candidate.artist)).toEqual(['张信哲', '张信哲']);
    // LRCLIB 候选键按 trackName|artistName 归一化
    expect(candidates.some((candidate) => candidate.id === 'lrclib:用情|张信哲')).toBe(true);
  });
});

describe('QA UPGRADE3 - LyricService.selectCandidate 候选选择与双写缓存（Q-4）', () => {
  let db: ReturnType<typeof makeStoringDb>;
  let service: LyricService;

  beforeEach(() => {
    mocks.httpJson.mockReset();
    db = makeStoringDb();
    service = new LyricService(db as never);
  });

  async function seedCandidates(): Promise<void> {
    mocks.httpJson
      .mockResolvedValueOnce(neteaseSearchResponse([1]))
      .mockResolvedValueOnce(neteaseLyricResponse('[offset:300]\n[00:01.00]选中句\n[00:05.00]第二句'))
      .mockResolvedValueOnce([]);
    await service.searchOnlineCandidates(makeSong());
  }

  it('selectCandidate 从会话缓存重建 Lyric 并双写（songId + 身份键）', async () => {
    await seedCandidates();
    db.saveLyric.mockClear();

    const song = makeSong();
    const lyric = await service.selectCandidate(song, 'netease:1');

    expect(lyric).toMatchObject({
      songId: song.id,
      source: 'online',
      offsetMs: 300,
    });
    expect(lyric.lines.map((line) => line.text)).toEqual(['选中句', '第二句']);

    // 双写：songId 键 + 身份键
    expect(db.saveLyric).toHaveBeenCalledTimes(2);
    expect(db.saveLyric.mock.calls[0][0].songId).toBe(song.id);
    const identityKey = lyricIdentityCacheKey(song);
    expect(db.saveLyric.mock.calls[1][0].songId).toBe(identityKey);
  });

  it('selectCandidate 命中身份键缓存后，getForSong 换 song.id 不再联网直接返回所选歌词（Q-4）', async () => {
    await seedCandidates();
    const song = makeSong({ id: 'search-1' });
    await service.selectCandidate(song, 'netease:1');

    mocks.httpJson.mockClear();
    // 同身份不同 id 的「下一次搜索」播放
    const replay = makeSong({ id: 'search-2' });
    const lyric = await service.getForSong(replay);

    expect(mocks.httpJson).not.toHaveBeenCalled();
    expect(lyric.songId).toBe('search-2');
    expect(lyric.lines.map((line) => line.text)).toEqual(['选中句', '第二句']);
  });

  it('selectCandidate 会话失效（candidateId 不在当次检索结果）抛中文错误', async () => {
    await seedCandidates();
    await expect(service.selectCandidate(makeSong(), 'netease:999')).rejects.toThrow('候选歌词已失效');
  });

  it('searchOnlineCandidates 每次检索重置会话缓存，旧 candidateId 不再可用', async () => {
    await seedCandidates();

    // 第二次检索返回全新候选（旧 id 不在其中），内部 candidateById 被重置
    mocks.httpJson
      .mockResolvedValueOnce(neteaseSearchResponse([8]))
      .mockResolvedValueOnce(neteaseLyricResponse('[00:01.00]新候选句'))
      .mockResolvedValueOnce([]);
    const fresh = await service.searchOnlineCandidates(makeSong());
    expect(fresh.map((candidate) => candidate.id)).toEqual(['netease:8']);

    await expect(service.selectCandidate(makeSong(), 'netease:1')).rejects.toThrow('候选歌词已失效');
  });
});
