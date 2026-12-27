// @vitest-environment jsdom
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  apiLyricGet: vi.fn(),
  apiLyricSearch: vi.fn(),
  apiLyricPushState: vi.fn(),
  apiAddHistory: vi.fn(),
  apiSaveQueue: vi.fn(),
  apiPlaylistList: vi.fn(),
  apiResolve: vi.fn(),
  apiCacheGet: vi.fn(),
  apiMiniPushState: vi.fn(),
}));

vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpRequest: vi.fn(),
  httpText: vi.fn(),
  httpJson: mocks.httpJson,
}));

vi.mock('../api', () => ({
  api: {
    lyric: {
      get: mocks.apiLyricGet,
      search: mocks.apiLyricSearch,
      pushState: mocks.apiLyricPushState,
    },
    playlist: {
      addHistory: mocks.apiAddHistory,
      saveQueue: mocks.apiSaveQueue,
      list: mocks.apiPlaylistList,
    },
    source: { resolve: mocks.apiResolve },
    cache: { get: mocks.apiCacheGet },
    mini: { pushState: mocks.apiMiniPushState },
  },
}));

vi.mock('../pages/GlobalSearchPage', () => ({ default: () => null }));
vi.mock('../components/sources/NetworkSourceView', () => ({ default: () => null }));
vi.mock('../components/sources/BilibiliSourceView', () => ({ default: () => null }));
vi.mock('../components/sources/DouyinSourceView', () => ({ default: () => null }));

import type { Lyric, Song } from '@shared/types/models';
import {
  LYRIC_SOURCE_TIMEOUTS,
  LYRIC_TIMEOUT_PROFILES,
  LyricService,
} from '../../../main/services/LyricService';
import { findLyricIndex } from '../utils/lrcParser';
import { searchLyricOnline } from '../hooks/useLyrics';
import { audioController, useAudioPlayer } from '../hooks/useAudioPlayer';
import { useLyricStore } from '../store/lyricStore';
import { usePlayerStore } from '../store/playerStore';
import LyricView from '../components/lyric/LyricView';
import OnlineSourcesPage from '../pages/OnlineSourcesPage';

const LINES = [
  { time: 0, text: '第一句' },
  { time: 10, text: '第二句' },
  { time: 20, text: '第三句' },
];

function song(): Song {
  return {
    id: 'song-1',
    title: '测试歌曲',
    artist: '歌手',
    album: '',
    duration: 100,
    source: 'network',
    sourceId: 'bilibili',
    remoteUrl: 'http://127.0.0.1:9900/stream/test',
    addedAt: 1,
  };
}

function makeLyric(source: Lyric['source'] = 'online'): Lyric {
  return { songId: 'song-1', lines: LINES, offsetMs: 0, source };
}

/** 可控的 HTMLAudioElement 替身：时间可手动推进，不需要 jsdom 媒体实现 */
class FakeAudio {
  currentTime = 0;
  duration = 100;
  src = '';
  paused = true;
  volume = 1;
  muted = false;
  preload = '';
  crossOrigin = '';
  error = null;
  private readonly listeners = new Map<string, Array<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: () => void): void {
    const list = (this.listeners.get(type) ?? []).filter((item) => item !== listener);
    this.listeners.set(type, list);
  }

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {
    // 假实现无需解码
  }

  get currentSrc(): string {
    return this.src;
  }
}

let fakeAudio: FakeAudio;

beforeEach(() => {
  fakeAudio = new FakeAudio();
  vi.stubGlobal('Audio', class {
    constructor() {
      return fakeAudio;
    }
  });
  mocks.httpJson.mockReset();
  mocks.apiLyricGet.mockReset().mockResolvedValue(makeLyric());
  mocks.apiLyricSearch.mockReset().mockResolvedValue(makeLyric());
  mocks.apiLyricPushState.mockReset().mockResolvedValue(undefined);
  mocks.apiAddHistory.mockReset().mockResolvedValue(undefined);
  mocks.apiSaveQueue.mockReset();
  mocks.apiPlaylistList.mockReset().mockResolvedValue({ playlists: [], favorites: [], recent: [] });
  mocks.apiResolve.mockReset().mockResolvedValue('http://127.0.0.1:9900/stream/test');
  mocks.apiCacheGet.mockReset().mockResolvedValue(null);
  mocks.apiMiniPushState.mockReset().mockResolvedValue(undefined);
  usePlayerStore.setState({ current: song(), queue: [song()], currentIndex: 0, playing: false, progress: 0, mode: 'sequence' });
  useLyricStore.setState({ lyric: makeLyric(), currentIndex: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('findLyricIndex - 唯一索引入口五类用例', () => {
  it('首行前返回 -1', () => {
    expect(findLyricIndex(LINES, -1)).toBe(-1);
  });

  it('行内返回已开始的最后一行', () => {
    expect(findLyricIndex(LINES, 5)).toBe(0);
  });

  it('行边界归入当前行', () => {
    expect(findLyricIndex(LINES, 10)).toBe(1);
    expect(findLyricIndex(LINES, 20)).toBe(2);
  });

  it('末行后返回末行', () => {
    expect(findLyricIndex(LINES, 100)).toBe(2);
  });

  it('正负 offset：正数提前、负数延后', () => {
    expect(findLyricIndex(LINES, 9, 2000)).toBe(1);
    expect(findLyricIndex(LINES, 11, -2000)).toBe(0);
  });

  it('空歌词返回 -1', () => {
    expect(findLyricIndex([], 10, 0)).toBe(-1);
  });
});

describe('歌词超时 profile', () => {
  it('自动 4s 不等 LRCLIB，手动保留 7s/8s', () => {
    expect(LYRIC_TIMEOUT_PROFILES.auto.netease).toBe(4000);
    expect(LYRIC_TIMEOUT_PROFILES.auto.totalBudgetMs).toBe(4000);
    expect(LYRIC_TIMEOUT_PROFILES.auto.allowLrclib).toBe(false);
    expect(LYRIC_TIMEOUT_PROFILES.manual.netease).toBe(7000);
    expect(LYRIC_TIMEOUT_PROFILES.manual.lrclib).toBe(8000);
    expect(LYRIC_TIMEOUT_PROFILES.manual.allowLrclib).toBe(true);
  });

  it('保留旧导出别名兼容既有测试', () => {
    expect(LYRIC_SOURCE_TIMEOUTS.netease).toBe(7000);
    expect(LYRIC_SOURCE_TIMEOUTS.lrclib).toBe(8000);
  });

  it('自动路径总预算耗尽即返回 none，不继续等待 LRCLIB', async () => {
    vi.useFakeTimers();
    mocks.httpJson.mockImplementation((_url: string, options: { signal?: AbortSignal }) => new Promise(
      (_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      },
    ));
    const db = { getLyric: () => null, saveLyric: vi.fn() };
    const service = new LyricService(db as never);

    const pending = service.getForSong(song());
    await vi.advanceTimersByTimeAsync(4000);
    const lyric = await pending;

    expect(lyric).toMatchObject({ lines: [], source: 'none' });
    expect(mocks.httpJson).toHaveBeenCalledTimes(1);
    expect(String(mocks.httpJson.mock.calls[0][0])).toContain('music.163.com');
  });

  it('网易云空结果后尝试 LRCLIB 时，总预算定时器不被提前清除', async () => {
    vi.useFakeTimers();
    mocks.httpJson.mockImplementation((url: string, options: { signal?: AbortSignal }) => {
      if (String(url).includes('music.163.com')) {
        // 搜索成功但无候选：命中「预算有余才试 LRCLIB」分支
        return Promise.resolve({ result: { songs: [] } });
      }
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
    const pending = service.getForSong(song()).then((lyric) => {
      settled = true;
      return lyric;
    });

    await vi.advanceTimersByTimeAsync(3900);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(settled).toBe(true);
    expect(await pending).toMatchObject({ lines: [], source: 'none' });
    expect(mocks.httpJson.mock.calls.some(([url]) => String(url).includes('lrclib.net'))).toBe(true);
  });

  it('手动路径保留 7s/8s 预算并可执行 LRCLIB 兜底', async () => {
    mocks.httpJson
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce({ syncedLyrics: '[00:01.00]手动检索句' });
    const db = { getLyric: () => null, saveLyric: vi.fn() };
    const service = new LyricService(db as never);

    const lyric = await service.searchOnline(song());

    expect(lyric.lines[0].text).toBe('手动检索句');
    expect(mocks.httpJson.mock.calls[0][1]).toMatchObject({ timeoutMs: 7000 });
    expect(mocks.httpJson.mock.calls[1][1]).toMatchObject({ timeoutMs: 8000 });
  });
});

describe('歌词强制重检索', () => {
  it('检索成功覆盖旧歌词与索引，失败保留旧歌词', async () => {
    const oldLyric = makeLyric('local');
    useLyricStore.setState({ lyric: oldLyric, currentIndex: 2 });
    mocks.apiLyricSearch.mockRejectedValueOnce(new Error('网络失败'));
    expect(await searchLyricOnline(song())).toBe(false);
    expect(useLyricStore.getState().lyric).toBe(oldLyric);
    expect(useLyricStore.getState().currentIndex).toBe(2);

    const nextLyric = { songId: 'song-1', lines: [{ time: 0, text: '新歌词' }], offsetMs: 0, source: 'online' as const };
    mocks.apiLyricSearch.mockResolvedValueOnce(nextLyric);
    expect(await searchLyricOnline(song())).toBe(true);
    expect(useLyricStore.getState().lyric).toEqual(nextLyric);
    expect(useLyricStore.getState().currentIndex).toBe(-1);
  });
});

describe('进度单一源与 seek 强制推送', () => {
  it('pushLyricState 基于 audio.currentTime 重算索引并写回 store', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    mocks.apiLyricPushState.mockClear();

    audioController.pushLyricState();
    expect(mocks.apiLyricPushState.mock.calls[0][0]).toMatchObject({ currentIndex: 0, progress: 0 });

    fakeAudio.currentTime = 12;
    // 节流窗口内的常规推送被抑制
    audioController.pushLyricState();
    expect(mocks.apiLyricPushState).toHaveBeenCalledTimes(1);

    // seek 强制推送：立即切到正确行，内嵌与桌面使用同一索引
    audioController.seek(12);
    expect(mocks.apiLyricPushState).toHaveBeenCalledTimes(2);
    expect(mocks.apiLyricPushState.mock.calls[1][0]).toMatchObject({
      currentIndex: findLyricIndex(LINES, 12, 0),
      progress: 12,
    });
    expect(mocks.apiLyricPushState.mock.calls[1][0].currentIndex).toBe(1);
    expect(useLyricStore.getState().currentIndex).toBe(1);
    unmount();
  });

  it('offsetMs 正负语义在推送时保持一致', () => {
    useLyricStore.setState({ lyric: { ...makeLyric(), offsetMs: 2000 }, currentIndex: 0 });
    const { unmount } = renderHook(() => useAudioPlayer());
    mocks.apiLyricPushState.mockClear();
    fakeAudio.currentTime = 9;
    audioController.seek(9);
    expect(mocks.apiLyricPushState.mock.calls[0][0].currentIndex).toBe(1);
    unmount();
  });
});

describe('检索按钮常驻与在线音乐页入口', () => {
  it('有歌词显示「重新检索歌词」，无歌词显示「联网检索歌词」', () => {
    useLyricStore.setState({ lyric: makeLyric(), currentIndex: 0 });
    const withLyric = render(createElement(LyricView));
    expect(screen.getByRole('button', { name: /重新检索歌词/ })).toBeTruthy();
    withLyric.unmount();

    useLyricStore.setState({ lyric: { songId: '', lines: [], offsetMs: 0, source: 'none' }, currentIndex: -1 });
    const withoutLyric = render(createElement(LyricView));
    expect(screen.getByRole('button', { name: /联网检索歌词/ })).toBeTruthy();
    withoutLyric.unmount();
  });

  it('桌面歌词窗形态不变，没有检索按钮', () => {
    const desktop = render(createElement(LyricView, { desktop: true, lines: LINES, currentIndex: 1 }));
    expect(desktop.container.querySelector('button')).toBeNull();
    desktop.unmount();
  });

  it('在线音乐页顶部常驻「检索当前歌词」，无当前歌曲时禁用', () => {
    usePlayerStore.setState({ current: null });
    const page = render(createElement(OnlineSourcesPage));
    const button = screen.getByRole('button', { name: /检索当前歌词/ }) as HTMLButtonElement;
    expect(button).toBeTruthy();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('title')).toContain('请先播放一首歌曲');
    page.unmount();

    usePlayerStore.setState({ current: song() });
    const enabled = render(createElement(OnlineSourcesPage));
    const second = screen.getByRole('button', { name: /检索当前歌词/ }) as HTMLButtonElement;
    expect(second.disabled).toBe(false);
    enabled.unmount();
  });
});
