import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lyric, LyricCandidate, Song } from '@shared/types/models';
import {
  decideCandidateAction,
  isDurationClose,
  mergeCandidates,
  rankLyricCandidates,
  toLrclibCandidate,
  toNeteaseCandidate,
} from '@shared/utils/lyricCandidates';

const mocks = vi.hoisted(() => ({
  searchCandidates: vi.fn(),
  select: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    lyric: {
      searchCandidates: mocks.searchCandidates,
      select: mocks.select,
    },
  },
}));

import { searchLyricCandidates, selectCandidate } from '../hooks/useLyrics';
import { useLyricStore } from '../store/lyricStore';

function makeSong(overrides: Partial<Song> = {}): Song {
  return {
    id: 'song-1',
    title: '用情',
    artist: '张信哲',
    album: '专辑',
    duration: 269,
    source: 'network',
    sourceId: 'bilibili',
    addedAt: 1,
    ...overrides,
  };
}

function makeCandidate(overrides: Partial<LyricCandidate> = {}): LyricCandidate {
  return {
    id: 'netease:1',
    title: '用情',
    artist: '张信哲',
    album: '专辑',
    duration: 269,
    source: 'netease',
    lines: [{ time: 0, text: '第一句' }],
    offsetMs: 0,
    ...overrides,
  };
}

function makeLyric(): Lyric {
  return { songId: 'song-1', lines: [{ time: 0, text: '应用句' }], offsetMs: 0, source: 'online' };
}

describe('UPGRADE3 - 候选纯函数（映射/去重/排序/三态）', () => {
  it('toNeteaseCandidate 映射完整元数据并解析 LRC', () => {
    const candidate = toNeteaseCandidate({
      id: 123,
      title: '用情',
      artist: '张信哲',
      album: '挚爱',
      durationMs: 269000,
      lrcText: '[00:01.00]第一句\n[00:05.00]第二句',
    });
    expect(candidate).not.toBeNull();
    expect(candidate?.id).toBe('netease:123');
    expect(candidate?.duration).toBe(269);
    expect(candidate?.lines.map((line) => line.text)).toEqual(['第一句', '第二句']);
  });

  it('toNeteaseCandidate 无歌词行时返回 null', () => {
    expect(toNeteaseCandidate({ id: 1, title: 'x', artist: '', album: '', durationMs: 0, lrcText: '' })).toBeNull();
  });

  it('toLrclibCandidate 归一化候选键且 plain 文本转单行 LRC', () => {
    const candidate = toLrclibCandidate({
      trackName: ' 用情 ',
      artistName: ' 张信哲 ',
      duration: 269,
      text: '纯文本歌词\n第二行',
    });
    expect(candidate).not.toBeNull();
    expect(candidate?.id).toBe('lrclib:用情|张信哲');
    expect(candidate?.duration).toBe(269);
    expect(candidate?.lines).toHaveLength(1);
    expect(candidate?.lines[0].text).toContain('纯文本歌词');
  });

  it('mergeCandidates 去重并截断到上限 8', () => {
    const netease = [makeCandidate({ id: 'netease:1' }), makeCandidate({ id: 'netease:2' })];
    const lrclib = [makeCandidate({ id: 'lrclib:a|b' }), makeCandidate({ id: 'netease:1', source: 'lrclib' })];
    const merged = mergeCandidates(netease, lrclib, 8);
    expect(merged).toHaveLength(3);
    expect(merged.map((item) => item.id)).toEqual(['netease:1', 'netease:2', 'lrclib:a|b']);

    const many = Array.from({ length: 10 }, (_, index) => makeCandidate({ id: `netease:${index}` }));
    expect(mergeCandidates(many, [], 8)).toHaveLength(8);
  });

  it('isDurationClose 阈值 5 秒且双方时长 > 0', () => {
    expect(isDurationClose(269, 270)).toBe(true);
    expect(isDurationClose(269, 274)).toBe(true);
    expect(isDurationClose(269, 275)).toBe(false);
    expect(isDurationClose(0, 270)).toBe(false);
    expect(isDurationClose(269, 0)).toBe(false);
  });

  it('rankLyricCandidates 按歌手匹配度优先、时长接近度次之排序', () => {
    const list = [
      makeCandidate({ id: 'a', artist: '其他歌手', duration: 269 }),
      makeCandidate({ id: 'b', artist: '张信哲', duration: 400 }),
      makeCandidate({ id: 'c', artist: '张信哲', duration: 270 }),
    ];
    const ranked = rankLyricCandidates(list, makeSong());
    // 歌手完全匹配的候选排最前，同歌手内时长更接近的排更前
    expect(ranked.map((item) => item.id)).toEqual(['c', 'b', 'a']);
  });

  it('decideCandidateAction 三态判定（0/1/多，含非法值）', () => {
    expect(decideCandidateAction(0)).toBe('none');
    expect(decideCandidateAction(1)).toBe('apply');
    expect(decideCandidateAction(2)).toBe('choose');
    expect(decideCandidateAction(-1)).toBe('none');
    expect(decideCandidateAction(Number.NaN)).toBe('none');
  });
});

describe('UPGRADE3 - 候选选择端到端（0/1/多三态）', () => {
  beforeEach(() => {
    mocks.searchCandidates.mockReset();
    mocks.select.mockReset();
    useLyricStore.setState({ lyric: null, currentIndex: -1 });
  });

  it('0 份候选 → action=none，不调用 select', async () => {
    mocks.searchCandidates.mockResolvedValueOnce([]);
    const result = await searchLyricCandidates(makeSong());
    expect(result.action).toBe('none');
    expect(mocks.select).not.toHaveBeenCalled();
    expect(useLyricStore.getState().lyric).toBeNull();
  });

  it('1 份候选 → 直接 select 应用并写入 store', async () => {
    const candidate = makeCandidate({ id: 'netease:9' });
    mocks.searchCandidates.mockResolvedValueOnce([candidate]);
    mocks.select.mockResolvedValueOnce(makeLyric());

    const result = await searchLyricCandidates(makeSong());

    expect(result.action).toBe('apply');
    expect(mocks.select).toHaveBeenCalledWith(expect.objectContaining({ id: 'song-1' }), 'netease:9');
    expect(useLyricStore.getState().lyric?.lines[0].text).toBe('应用句');
  });

  it('>1 份候选 → action=choose，不调用 select，等待弹窗选择', async () => {
    mocks.searchCandidates.mockResolvedValueOnce([makeCandidate({ id: 'netease:1' }), makeCandidate({ id: 'lrclib:a|b', source: 'lrclib' })]);
    const result = await searchLyricCandidates(makeSong());
    expect(result.action).toBe('choose');
    expect(result.candidates).toHaveLength(2);
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('selectCandidate 选中后写入 store 并返回 Lyric', async () => {
    mocks.select.mockResolvedValueOnce(makeLyric());
    const lyric = await selectCandidate(makeSong(), 'netease:9');
    expect(lyric.source).toBe('online');
    expect(mocks.select).toHaveBeenCalledWith(expect.any(Object), 'netease:9');
    expect(useLyricStore.getState().lyric).toEqual(lyric);
  });
});
