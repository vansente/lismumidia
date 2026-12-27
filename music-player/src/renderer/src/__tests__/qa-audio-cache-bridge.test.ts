// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { api, isBridgeAvailable } from '../api';
import GeneralSettings from '../components/settings/GeneralSettings';
import { useToastStore } from '../components/common/ToastHost';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import { useSettingsStore } from '../store/settingsStore';
import { defaultSettings } from '../utils/defaultSettings';

function makeSong(id: string, overrides: Partial<Song> = {}): Song {
  return {
    id,
    title: '测试歌曲',
    artist: '测试歌手',
    album: '测试专辑',
    duration: 120,
    source: 'bilibili',
    sourceId: 'bilibili',
    bvid: 'BV1xx411c7mD',
    addedAt: 1,
    ...overrides,
  };
}

const ok = (data: unknown) => ({ code: 0, data });

function installBridge(overrides: Partial<ElectronAPI> = {}): void {
  const base = {
    cache: {
      get: vi.fn().mockResolvedValue(ok(null)),
      clear: vi.fn().mockResolvedValue(ok(0)),
      stats: vi.fn().mockResolvedValue(ok({ dir: '', fileCount: 0, totalBytes: 0 })),
    },
    settings: {
      get: vi.fn().mockResolvedValue(ok(defaultSettings())),
      set: vi.fn().mockImplementation(async (patch: object) => ok({ ...useSettingsStore.getState().settings, ...patch })),
      pickFolder: vi.fn().mockResolvedValue(ok(null)),
    },
    playlist: {
      addHistory: vi.fn().mockResolvedValue(ok(undefined)),
      saveQueue: vi.fn().mockResolvedValue(ok(undefined)),
      list: vi.fn().mockResolvedValue(ok({ playlists: [], favorites: [], recent: [] })),
    },
    lyric: { pushState: vi.fn().mockResolvedValue(ok(undefined)) },
    source: { resolve: vi.fn().mockResolvedValue(ok('http://127.0.0.1:1/stream/x')) },
  };
  (window as unknown as { electronAPI: ElectronAPI }).electronAPI = {
    ...base,
    ...overrides,
  } as unknown as ElectronAPI;
}

class FakeAudio extends EventTarget {
  src = '';
  preload = '';
  paused = true;
  currentTime = 0;
  duration = Number.NaN;
  error: { code: number; message: string } | null = null;
  play = vi.fn().mockImplementation(() => {
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => { this.paused = true; });
  load = vi.fn();
}

describe('QA - 无 IPC 桥时的缓存静默降级', () => {
  afterEach(() => {
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    vi.unstubAllGlobals();
  });

  it('api.cache 三方法在无桥时返回安全空值，不抛异常', async () => {
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    expect(isBridgeAvailable()).toBe(false);
    await expect(api.cache.get(makeSong('no-bridge'))).resolves.toBeNull();
    await expect(api.cache.clear()).resolves.toBe(0);
    await expect(api.cache.stats()).resolves.toEqual({ dir: '', fileCount: 0, totalBytes: 0 });
  });
});

describe('QA - 播放失败缓存回退与死循环防护', () => {
  let fake: FakeAudio;

  beforeEach(() => {
    fake = new FakeAudio();
    vi.stubGlobal('Audio', vi.fn(() => fake));
    installBridge();
    usePlayerStore.setState({
      current: makeSong('fallback-hook', { remoteUrl: 'http://127.0.0.1:1234/stream/x' }),
      queue: [makeSong('fallback-hook', { remoteUrl: 'http://127.0.0.1:1234/stream/x' })],
      currentIndex: 0,
      playing: true,
      progress: 0,
      duration: 0,
      muted: false,
      volume: 70,
    });
    useToastStore.setState({ current: null });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  });

  it('解析/播放失败回退 file://；file:// 再次失败时不重复查缓存，避免死循环', async () => {
    const bridge = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    const cacheGet = bridge.cache.get as unknown as ReturnType<typeof vi.fn>;
    cacheGet.mockResolvedValue(ok({
      path: 'D:/cache/a.m4a',
      url: 'file:///D:/cache/a.m4a',
      size: 10,
    }));

    const { unmount } = renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe('http://127.0.0.1:1234/stream/x'));

    act(() => { fake.dispatchEvent(new Event('error')); });
    await waitFor(() => expect(fake.src).toBe('file:///D:/cache/a.m4a'));
    expect(cacheGet).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().current?.message).toBe('音源失效，已使用本地缓存播放');

    // 缓存文件本身损坏 → 第二次 error：守卫应阻止再次写回同一个 file://
    act(() => { fake.dispatchEvent(new Event('error')); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(cacheGet).toHaveBeenCalledTimes(1);
    expect(fake.src).toBe('file:///D:/cache/a.m4a');
    expect(useToastStore.getState().current?.message).toContain('无法');
    expect(usePlayerStore.getState().playing).toBe(false);

    unmount();
  });
});

describe('QA - 设置页缓存控件交互', () => {
  beforeEach(() => {
    installBridge();
    useSettingsStore.setState({
      settings: { ...defaultSettings(), playbackCacheEnabled: true, playbackCacheDir: '' },
      ready: true,
    });
    useToastStore.setState({ current: null });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    vi.restoreAllMocks();
  });

  it('目录输入框失焦后提交新目录', async () => {
    const bridge = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    const setSettings = bridge.settings.set as unknown as ReturnType<typeof vi.fn>;
    render(createElement(GeneralSettings));

    const input = screen.getByLabelText('缓存目录（留空使用默认目录）');
    fireEvent.change(input, { target: { value: 'D:\\my-cache' } });
    fireEvent.blur(input);

    await waitFor(() => expect(setSettings).toHaveBeenCalledWith({ playbackCacheDir: 'D:\\my-cache' }));
  });

  it('清空缓存必须二次确认，取消不执行、确认才执行', async () => {
    const bridge = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    const clear = bridge.cache.clear as unknown as ReturnType<typeof vi.fn>;
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(createElement(GeneralSettings));

    fireEvent.click(screen.getByText('清空缓存'));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(clear).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByText('清空缓存'));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(useToastStore.getState().current?.message).toContain('缓存');
  });
});

describe('QA - 缓存合规与只读桥面', () => {
  it('ElectronAPI 仅暴露 cache.get/clear/stats，无上传/分享/导出能力', () => {
    installBridge();
    const bridge = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    expect(Object.keys(bridge.cache).sort()).toEqual(['clear', 'get', 'stats']);
    expect(Object.keys(bridge).sort()).toEqual(['cache', 'lyric', 'playlist', 'settings', 'source']);
  });
});
