// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lyric, Song } from '@shared/types/models';

const mocks = vi.hoisted(() => ({
  apiLyricGet: vi.fn(),
  apiLyricSearch: vi.fn(),
  apiLyricPushState: vi.fn(),
  apiAddHistory: vi.fn(),
  apiPlaylistList: vi.fn(),
  apiResolve: vi.fn(),
  apiCacheGet: vi.fn(),
  apiMiniPushState: vi.fn(),
  apiSettingsGet: vi.fn(),
  apiSettingsSet: vi.fn(),
}));

vi.mock('../api', () => ({
  isBridgeAvailable: () => true,
  api: {
    lyric: {
      get: mocks.apiLyricGet,
      search: mocks.apiLyricSearch,
      pushState: mocks.apiLyricPushState,
    },
    playlist: {
      addHistory: mocks.apiAddHistory,
      saveQueue: vi.fn(),
      list: mocks.apiPlaylistList,
    },
    source: { resolve: mocks.apiResolve },
    cache: { get: mocks.apiCacheGet },
    mini: { pushState: mocks.apiMiniPushState },
    settings: { get: mocks.apiSettingsGet, set: mocks.apiSettingsSet },
  },
}));

vi.mock('../pages/GlobalSearchPage', () => ({ default: () => null }));
vi.mock('../components/sources/NetworkSourceView', () => ({ default: () => null }));
vi.mock('../components/sources/BilibiliSourceView', () => ({ default: () => null }));
vi.mock('../components/sources/DouyinSourceView', () => ({ default: () => null }));

import { audioController, useAudioPlayer } from '../hooks/useAudioPlayer';
import { useLyricStore } from '../store/lyricStore';
import { usePlayerStore } from '../store/playerStore';
import { useSettingsStore } from '../store/settingsStore';
import { defaultSettings } from '../utils/defaultSettings';
import { findLyricIndex } from '../utils/lrcParser';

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

function makeLyric(): Lyric {
  return { songId: 'song-1', lines: LINES, offsetMs: 0, source: 'online' };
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
  mocks.apiLyricGet.mockReset().mockResolvedValue(makeLyric());
  mocks.apiLyricSearch.mockReset().mockResolvedValue(makeLyric());
  mocks.apiLyricPushState.mockReset().mockResolvedValue(undefined);
  mocks.apiAddHistory.mockReset().mockResolvedValue(undefined);
  mocks.apiPlaylistList.mockReset().mockResolvedValue({ playlists: [], favorites: [], recent: [] });
  mocks.apiResolve.mockReset().mockResolvedValue('http://127.0.0.1:9900/stream/test');
  mocks.apiCacheGet.mockReset().mockResolvedValue(null);
  mocks.apiMiniPushState.mockReset().mockResolvedValue(undefined);
  mocks.apiSettingsSet.mockReset().mockImplementation(async (patch: unknown) => ({
    ...defaultSettings(),
    ...(patch as object),
  }));
  usePlayerStore.setState({ current: song(), queue: [song()], currentIndex: 0, playing: false, progress: 0, mode: 'sequence' });
  useLyricStore.setState({ lyric: makeLyric(), currentIndex: 0 });
  useSettingsStore.setState({ settings: defaultSettings() });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('UPGRADE3 - 候选选择后歌词同步（REQ-2 回归）', () => {
  it('候选选中写入 lyricStore → pushLyricState(true) 按当前进度立即重算高亮', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    fakeAudio.currentTime = 12;
    mocks.apiLyricPushState.mockClear();

    // 模拟候选选择：写入一份新的歌词对象，触发 useAudioPlayer 的 lyric 订阅
    useLyricStore.getState().setLyric(makeLyric());

    const expectedIndex = findLyricIndex(LINES, 12, 0);
    expect(expectedIndex).toBe(1);
    expect(mocks.apiLyricPushState).toHaveBeenCalled();
    const last = mocks.apiLyricPushState.mock.calls[mocks.apiLyricPushState.mock.calls.length - 1][0];
    expect(last).toMatchObject({ currentIndex: expectedIndex, progress: 12 });
    expect(useLyricStore.getState().currentIndex).toBe(expectedIndex);
    unmount();
  });

  it('seek force 推送绕过节流，高亮立即切换（≤300ms）', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    mocks.apiLyricPushState.mockClear();
    audioController.seek(12);
    expect(mocks.apiLyricPushState).toHaveBeenCalledTimes(1);
    expect(mocks.apiLyricPushState.mock.calls[0][0]).toMatchObject({
      currentIndex: 1,
      progress: 12,
    });
    unmount();
  });
});

describe('UPGRADE3 - 自定义增益持久化（REQ-4 回归）', () => {
  it('拖动滑条 patch 自定义增益并切 custom，主进程持久化被调用', async () => {
    await useSettingsStore.getState().patch({
      equalizerPreset: 'custom',
      equalizerCustomGains: { low: 5, mid: -3, high: 2 },
    });
    expect(mocks.apiSettingsSet).toHaveBeenCalledWith({
      equalizerPreset: 'custom',
      equalizerCustomGains: { low: 5, mid: -3, high: 2 },
    });
    expect(useSettingsStore.getState().settings.equalizerPreset).toBe('custom');
    expect(useSettingsStore.getState().settings.equalizerCustomGains).toEqual({ low: 5, mid: -3, high: 2 });
  });
});
