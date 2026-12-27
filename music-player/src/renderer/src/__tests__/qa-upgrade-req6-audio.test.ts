// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { audioController } from '../hooks/useAudioPlayer';
import { equalizerEngine } from '../hooks/useEqualizer';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import { usePlayerStore } from '../store/playerStore';

/** QA 补充：REQ-6 停止语义 / CORS 设置 / 状态推送 sequence / Web Audio 单例 */

class FakeParam {
  value = 0;
}

class FakeNode {
  gain = new FakeParam();
  Q = new FakeParam();
  frequency = new FakeParam();
  type = '';
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeAudioContext {
  static sourceCalls = 0;
  static lastContext: FakeAudioContext | null = null;
  createMediaElementSource = vi.fn(() => {
    FakeAudioContext.sourceCalls += 1;
    return new FakeNode();
  });
  createBiquadFilter = vi.fn(() => new FakeNode());
  destination = new FakeNode();
  close = vi.fn().mockResolvedValue(undefined);

  constructor() {
    FakeAudioContext.lastContext = this;
  }
}

class FakeAudio extends EventTarget {
  src = '';
  preload = '';
  paused = true;
  currentTime = 0;
  duration = 120;
  crossOrigin = '';
  error: { code: number; message: string } | null = null;
  play = vi.fn().mockImplementation(() => {
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => { this.paused = true; });
  load = vi.fn();
  removeAttribute = vi.fn((name: string) => {
    if (name === 'crossorigin') {
      this.crossOrigin = '';
    }
  });
}

const remoteSong: Song = {
  id: 'remote-1',
  title: '远程测试曲',
  artist: '歌手',
  album: '',
  duration: 120,
  source: 'bilibili',
  sourceId: 'bilibili',
  bvid: 'BV1xx411c7mD',
  remoteUrl: 'http://127.0.0.1:9987/stream/remote-1',
  addedAt: 1,
};

const localSong: Song = {
  id: 'local-1',
  title: '本地测试曲',
  artist: '歌手',
  album: '',
  duration: 100,
  source: 'local',
  filePath: 'D:\\music\\本地 曲.mp3',
  addedAt: 1,
};

const ok = (data: unknown) => ({ code: 0, data });

describe('QA 补充 REQ-6 - audioController 与均衡器引擎', () => {
  let fake: FakeAudio;
  let pushState: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fake = new FakeAudio();
    vi.stubGlobal('Audio', vi.fn(() => fake));
    FakeAudioContext.sourceCalls = 0;
    FakeAudioContext.lastContext = null;
    vi.stubGlobal('AudioContext', FakeAudioContext);
    pushState = vi.fn().mockResolvedValue(ok(undefined));

    const bridge = {
      playlist: {
        addHistory: vi.fn().mockResolvedValue(ok(undefined)),
        saveQueue: vi.fn().mockResolvedValue(ok(undefined)),
        list: vi.fn().mockResolvedValue(ok({ playlists: [], favorites: [], recent: [] })),
      },
      lyric: { pushState: vi.fn().mockResolvedValue(ok(undefined)) },
      cache: { get: vi.fn().mockResolvedValue(ok(null)) },
      source: { resolve: vi.fn().mockResolvedValue(ok(remoteSong.remoteUrl)) },
      mini: { pushState },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;

    usePlayerStore.setState({
      current: remoteSong,
      queue: [remoteSong, localSong],
      currentIndex: 0,
      playing: true,
      progress: 0,
      duration: 120,
      volume: 70,
      muted: false,
      mode: 'sequence',
    });
  });

  afterEach(() => {
    cleanup();
    equalizerEngine.destroy();
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  });

  it('AC-6.3 停止 = 暂停 + seek(0)，不清队列、不换曲', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));

    act(() => {
      usePlayerStore.setState({ progress: 42 });
      fake.currentTime = 42;
      audioController.stop();
    });

    expect(fake.pause).toHaveBeenCalled();
    expect(fake.paused).toBe(true);
    expect(fake.currentTime).toBe(0);
    const state = usePlayerStore.getState();
    expect(state.playing).toBe(false);
    expect(state.progress).toBe(0);
    expect(state.queue.map((song) => song.id)).toEqual(['remote-1', 'local-1']);
    expect(state.current?.id).toBe('remote-1');
  });

  it('AC-6.5 远程代理流设置 crossOrigin=anonymous，本地 file:// 不设置', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));
    expect(fake.crossOrigin).toBe('anonymous');

    act(() => {
      usePlayerStore.getState().play(localSong, [localSong]);
    });
    await waitFor(() => expect(fake.src).toContain('file:///D:/music/'));
    expect(fake.removeAttribute).toHaveBeenCalledWith('crossorigin');
    expect(fake.crossOrigin).toBe('');
  });

  it('AC-6.6 默认不接管媒体元素；开启 EQ 后 createMediaElementSource 只调用一次，切歌不重建链路', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));
    // 回归修复：默认 off 时音频直连，不创建 Web Audio，避免 suspended ctx 卡住播放
    expect(FakeAudioContext.sourceCalls).toBe(0);

    act(() => { audioController.applyEqualizer('rock'); });
    expect(FakeAudioContext.sourceCalls).toBe(1);

    act(() => {
      usePlayerStore.getState().play(localSong, [localSong]);
    });
    await waitFor(() => expect(fake.src).toContain('file:///D:/music/'));
    expect(FakeAudioContext.sourceCalls).toBe(1);
  });

  it('AC-6.4 切换预设即时改变三个滤波器增益，off 归零并保持 Q 值', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));
    expect(equalizerEngine.attached).toBe(false);

    act(() => { audioController.applyEqualizer('rock'); });
    expect(equalizerEngine.attached).toBe(true);
    const context = FakeAudioContext.lastContext;
    expect(context?.createBiquadFilter).toHaveBeenCalledTimes(3);

    act(() => { audioController.applyEqualizer('off'); });
    expect(equalizerEngine.runtime.low?.gain.value).toBe(0);
    expect(equalizerEngine.runtime.mid?.gain.value).toBe(0);
    expect(equalizerEngine.runtime.high?.gain.value).toBe(0);
    expect(equalizerEngine.runtime.mid?.Q.value).toBe(0.9);
  });

  it('AC-6.2 状态推送 sequence 严格递增，均衡器变化立即推送', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(pushState).toHaveBeenCalled());
    const first = pushState.mock.calls[0][0] as { sequence: number };
    expect(first.sequence).toBeGreaterThan(0);

    act(() => { audioController.applyEqualizer('bass'); });
    await waitFor(() => expect(pushState).toHaveBeenCalledTimes(2));
    const second = pushState.mock.calls[1][0] as { sequence: number; equalizerPreset: string };
    expect(second.sequence).toBeGreaterThan(first.sequence);
    expect(second.equalizerPreset).toBe('bass');
  });

  it('AC-6.2 命令 handleCommand 覆盖停止 / 静音 / 音量 / 模式', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));

    act(() => { audioController.handleCommand({ type: 'mute', value: true }); });
    expect(usePlayerStore.getState().muted).toBe(true);
    act(() => { audioController.handleCommand({ type: 'volume', value: 33 }); });
    expect(usePlayerStore.getState().volume).toBe(33);
    act(() => { audioController.handleCommand({ type: 'mode', value: 'random' }); });
    expect(usePlayerStore.getState().mode).toBe('random');
    act(() => { audioController.handleCommand({ type: 'stop' }); });
    expect(usePlayerStore.getState().playing).toBe(false);
    expect(fake.currentTime).toBe(0);
  });

  it('上一首：进度 >3s 时先停止再真正切到上一首（不再只改进度导致点击无效）', async () => {
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));

    // 模拟播放超过 3 秒：store 进度与音频元素进度都被 timeupdate 写为 42
    act(() => {
      usePlayerStore.setState({ progress: 42 });
      fake.currentTime = 42;
    });
    act(() => { audioController.handleCommand({ type: 'prev' }); });

    // 必须切到上一首（队列 [remote, local]，index 0 回绕到 local），而不是停留原曲
    await waitFor(() => expect(fake.src).toContain('file:///D:/music/'));
    expect(usePlayerStore.getState().current?.id).toBe('local-1');
    expect(usePlayerStore.getState().progress).toBe(0);
    expect(fake.pause).toHaveBeenCalled();
  });

  it('上一首：单曲队列停止后主动从头续播，不卡在暂停态', async () => {
    act(() => {
      usePlayerStore.setState({
        current: remoteSong,
        queue: [remoteSong],
        currentIndex: 0,
        playing: true,
        progress: 42,
      });
    });
    renderHook(() => useAudioPlayer());
    await waitFor(() => expect(fake.src).toBe(remoteSong.remoteUrl));
    fake.play.mockClear();

    act(() => {
      fake.currentTime = 42;
      audioController.handleCommand({ type: 'prev' });
    });

    // 单曲 currentId 不变，切歌 effect 不触发，需主动 play 从头播放
    expect(fake.currentTime).toBe(0);
    expect(fake.play).toHaveBeenCalled();
    expect(usePlayerStore.getState().current?.id).toBe('remote-1');
    expect(usePlayerStore.getState().playing).toBe(true);
  });
});
