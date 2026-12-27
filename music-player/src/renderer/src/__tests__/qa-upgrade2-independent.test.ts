// @vitest-environment jsdom
/**
 * QA 独立回归补充（UPGRADE2）：
 * 1) AC-1.6 榜单曲目点击仍走单曲播放链路（搜索多结果不得塞进队列）；
 * 2) Q-3 自动歌词检索在「网易云空结果且预算有余才试 LRCLIB」偏差下，
 *    共享 AbortController 仍保证最坏 ~4s 返回，不会等满 LRCLIB 的 8s 预算。
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@shared/types/models';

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

const qa = vi.hoisted(() => ({
  getRankings: vi.fn(),
  getDouyinHot: vi.fn(),
  sourceSearch: vi.fn(),
  sourceResolve: vi.fn(),
  saveQueue: vi.fn(),
  showToast: vi.fn(),
  httpJson: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    recommend: { getRankings: qa.getRankings, getDouyinHot: qa.getDouyinHot },
    source: { search: qa.sourceSearch, resolve: qa.sourceResolve },
    playlist: { saveQueue: qa.saveQueue },
  },
}));

vi.mock('../components/common/ToastHost', () => ({ showToast: qa.showToast }));

vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpRequest: vi.fn(),
  httpText: vi.fn(),
  httpJson: qa.httpJson,
}));

import RecommendPage from '../pages/RecommendPage';
import { usePlayerStore } from '../store/playerStore';
import { LyricService } from '../../../main/services/LyricService';

function song(id: string): Song {
  return {
    id,
    title: '伞',
    artist: '江辰',
    album: '',
    duration: 100,
    source: 'network',
    sourceId: 'douyin',
    addedAt: 1,
  };
}

describe('REQ-1 AC-1.6 榜单曲目点击仍是单曲播放链路', () => {
  beforeEach(() => {
    qa.getRankings.mockReset().mockResolvedValue([{
      id: 'hot',
      title: '热门金曲榜',
      description: '测试板块',
      source: 'netease',
      tracks: [{ id: 'hot-netease-1', title: '伞', artist: '江辰' }],
    }]);
    qa.sourceSearch.mockReset().mockResolvedValue([song('s1'), song('s2'), song('s3')]);
    qa.sourceResolve.mockReset().mockResolvedValue('http://proxy/stream/test');
    qa.saveQueue.mockReset();
    qa.showToast.mockReset();
    usePlayerStore.setState({
      current: null, queue: [], currentIndex: -1,
      playing: false, progress: 0, mode: 'sequence',
    });
  });

  afterEach(() => cleanup());

  it('点击榜单曲目只把命中单曲放入队列，不塞入其余搜索结果', async () => {
    const page = render(createElement(RecommendPage));
    const cell = await screen.findByText('伞');
    fireEvent.click(cell);

    await waitFor(() => expect(usePlayerStore.getState().current?.id).toBe('s1'));
    expect(qa.sourceSearch).toHaveBeenCalledWith('伞 江辰');
    expect(qa.sourceResolve).toHaveBeenCalledTimes(1);
    // 队列只有检索命中的那一首，而不是 search 返回的 3 首
    expect(usePlayerStore.getState().queue.map((item) => item.id)).toEqual(['s1']);
    expect(usePlayerStore.getState().queue).toHaveLength(1);
    page.unmount();
  });
});

describe('REQ-3 Q-3 自动歌词检索 4s 总预算上界', () => {
  afterEach(() => {
    vi.useRealTimers();
    qa.httpJson.mockReset();
  });

  it('网易云空结果后尝试 LRCLIB，但共享预算仍让最坏耗时收敛到 ~4s', async () => {
    vi.useFakeTimers();
    qa.httpJson.mockReset().mockImplementation((url: string, options: { signal?: AbortSignal }) => {
      if (String(url).includes('music.163.com')) {
        // 搜索成功但无候选：触发「预算有余才试 LRCLIB」的偏差分支
        return Promise.resolve({ result: { songs: [] } });
      }
      // 对齐 httpRequest：signal 已中止时立即失败，否则等 abort 事件
      if (options.signal?.aborted) {
        return Promise.reject(new Error('aborted'));
      }
      return new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });
    const db = { getLyric: () => null, saveLyric: vi.fn() };
    const service = new LyricService(db as never);

    let settled = false;
    const pending = service.getForSong(song('song-1')).then((lyric) => {
      settled = true;
      return lyric;
    });

    // 4s 前：LRCLIB 请求仍挂起，结果未返回
    await vi.advanceTimersByTimeAsync(3900);
    expect(settled).toBe(false);

    // 越过 4s 总预算：AbortController 应中止全部请求并返回 none。
    // 若源码在 fetchOnline 的 try 中直接 return fetchLrclib(...)，finally 会提前
    // clearTimeout 掉总预算定时器，导致这里仍是 false（回归断言）。
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toBe(true);
    const lyric = await pending;
    expect(lyric).toMatchObject({ lines: [], source: 'none' });
    // 偏差确实发生：自动路径在网易云空结果后尝试了 LRCLIB
    expect(qa.httpJson.mock.calls.some(([url]) => String(url).includes('lrclib.net'))).toBe(true);
  });
});
