// @vitest-environment jsdom
/**
 * 线上回归修复：UPGRADE4 后「有时长但进度卡 00:00、无声、无错误 Toast」。
 *
 * 真因链：useAudioPlayer 挂载时无条件 createMediaElementSource → <audio> 输出被改道到
 * AudioContext；ctx 处于 suspended 时 play() resolve / loadedmetadata 触发，但媒体时钟
 * 冻结在 0 且静音。修复为「模块初始化不 attach；仅在用户播放手势中按需 attach（律动开 / EQ 开），
 * 所有 play 路径在手势内 resume」。
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { equalizerEngine, shouldAttachWebAudio } from '../hooks/useEqualizer';
import { audioController, useAudioPlayer } from '../hooks/useAudioPlayer';
import { usePlayerStore } from '../store/playerStore';
import { useSettingsStore } from '../store/settingsStore';
import { defaultSettings } from '../utils/defaultSettings';

class FakeParam {
  value = 0;
}

class FakeNode {
  gain = new FakeParam();
  Q = new FakeParam();
  frequency = new FakeParam();
  delayTime = new FakeParam();
  type = '';
  buffer: unknown = null;
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  frequencyBinCount = 128;
  connect = vi.fn();
  disconnect = vi.fn();
  getByteFrequencyData = vi.fn();
}

class SuspendedContext {
  static instances: SuspendedContext[] = [];
  static sourceCalls = 0;
  state: AudioContextState = 'suspended';
  createMediaElementSource = vi.fn(() => {
    SuspendedContext.sourceCalls += 1;
    return new FakeNode();
  });
  createBiquadFilter = vi.fn(() => new FakeNode());
  createAnalyser = vi.fn(() => new FakeNode());
  destination = new FakeNode();
  sampleRate = 44100;
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  close = vi.fn(() => Promise.resolve());

  constructor() {
    SuspendedContext.instances.push(this);
  }
}

class FakeAudio extends EventTarget {
  src = '';
  preload = '';
  paused = true;
  currentTime = 0;
  duration = 280;
  crossOrigin = '';
  error: { code: number; message: string } | null = null;
  play = vi.fn(() => {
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

const localSong: Song = {
  id: 'local-regression',
  title: '本地回归曲',
  artist: '歌手',
  album: '',
  duration: 280,
  source: 'local',
  filePath: 'D:\\music\\回归.mp3',
  addedAt: 1,
};

const remoteSong: Song = {
  id: 'remote-regression',
  title: '网络回归曲',
  artist: '歌手',
  album: '',
  duration: 280,
  source: 'network',
  sourceId: 'netease-search',
  remoteUrl: 'http://127.0.0.1:1234/stream/expired-from-previous-session',
  addedAt: 1,
};

const ok = (data: unknown) => ({ code: 0, data });

describe('UPGRADE4 播放卡 00:00 回归修复', () => {
  let fake: FakeAudio;

  beforeEach(() => {
    fake = new FakeAudio();
    vi.stubGlobal('Audio', vi.fn(() => fake));
    SuspendedContext.instances = [];
    SuspendedContext.sourceCalls = 0;
    vi.stubGlobal('AudioContext', SuspendedContext);
    useSettingsStore.setState({ settings: defaultSettings() });
    const bridge = {
      playlist: {
        addHistory: vi.fn().mockResolvedValue(ok(undefined)),
        saveQueue: vi.fn().mockResolvedValue(ok(undefined)),
        list: vi.fn().mockResolvedValue(ok({ playlists: [], favorites: [], recent: [] })),
      },
      lyric: { pushState: vi.fn().mockResolvedValue(ok(undefined)) },
      cache: { get: vi.fn().mockResolvedValue(ok(null)) },
      source: { resolve: vi.fn().mockResolvedValue(ok('http://127.0.0.1:4321/stream/fresh')) },
      mini: {
        pushState: vi.fn().mockResolvedValue(ok(undefined)),
        pushAudioLevel: vi.fn().mockResolvedValue(ok(undefined)),
      },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
    usePlayerStore.setState({
      current: localSong,
      queue: [localSong],
      currentIndex: 0,
      playing: false,
      progress: 0,
      duration: 280,
      volume: 70,
      muted: false,
      mode: 'sequence',
    });
  });

  afterEach(() => {
    cleanup();
    equalizerEngine.destroy();
    // 保留 bridge：切歌 effect 的 addHistory().then(reload) 可能在清理后才落到微任务，
    // 提前删除会触发「IPC 通道尚未就绪」未处理拒绝（与本次回归无关）。
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  });

  it('律动开关纳入 attach 决策：默认（律动开）需要 Web Audio；律动关且 EQ off 才直连', () => {
    const base = defaultSettings();
    expect(shouldAttachWebAudio({ ...base, miniRhythmMotionEnabled: true })).toBe(true);
    expect(shouldAttachWebAudio({ ...base, miniRhythmMotionEnabled: false })).toBe(false);
    // 老配置缺键视为开启，与 defaultSettings / useAudioPlayer 保持一致
    const legacy = { ...base } as Omit<typeof base, 'miniRhythmMotionEnabled'>;
    expect(shouldAttachWebAudio(legacy)).toBe(true);
    expect(shouldAttachWebAudio({ ...base, miniRhythmMotionEnabled: false, equalizerPreset: 'rock' })).toBe(true);
  });

  it('用户主动开启 EQ 才需要 Web Audio（律动关闭时）', () => {
    const base = { ...defaultSettings(), miniRhythmMotionEnabled: false };
    expect(shouldAttachWebAudio({ ...base, equalizerPreset: 'rock' })).toBe(true);
    expect(shouldAttachWebAudio({ ...base, equalizerPreset: 'custom' })).toBe(true);
    expect(shouldAttachWebAudio({ ...base, equalizerPreset: 'off' })).toBe(false);
  });

  it('挂载时创建 AudioContext / 接管媒体元素：默认不发生，音频直连输出', () => {
    renderHook(() => useAudioPlayer());
    expect(SuspendedContext.instances).toHaveLength(0);
    expect(SuspendedContext.sourceCalls).toBe(0);
    expect(equalizerEngine.attached).toBe(false);
  });

  it('默认设置点播：在手势内 attach + resume（ctx running），play() 正常起播且有 AnalyserNode', async () => {
    renderHook(() => useAudioPlayer());
    await act(async () => {
      audioController.play();
    });
    // 律动默认开 → 手势内挂载并取得 AnalyserNode；ctx 必须在 play() 前被 resume 到 running
    expect(SuspendedContext.instances).toHaveLength(1);
    expect(SuspendedContext.sourceCalls).toBe(1);
    expect(SuspendedContext.instances[0].resume).toHaveBeenCalledTimes(1);
    expect(SuspendedContext.instances[0].state).toBe('running');
    expect(equalizerEngine.getAnalyser()).not.toBeNull();
    expect(fake.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(usePlayerStore.getState().playing).toBe(true));
  });

  it('suspended ctx 已存在时，play() 在手势内同步调用 resume（再起播）', async () => {
    equalizerEngine.attach(fake as unknown as HTMLAudioElement);
    const ctx = SuspendedContext.instances[0];
    expect(ctx.state).toBe('suspended');
    renderHook(() => useAudioPlayer());

    await act(async () => {
      audioController.play();
    });

    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('running');
    expect(fake.play).toHaveBeenCalledTimes(1);
  });

  it('任意 pointerdown 手势都尝试恢复被系统挂起的 ctx', () => {
    equalizerEngine.attach(fake as unknown as HTMLAudioElement);
    const ctx = SuspendedContext.instances[0];
    renderHook(() => useAudioPlayer());
    window.dispatchEvent(new Event('pointerdown'));
    expect(ctx.resume).toHaveBeenCalledTimes(1);
  });

  it('切换 EQ 预设时按需 attach 并 resume，滤波器增益即时生效', () => {
    renderHook(() => useAudioPlayer());
    audioController.applyEqualizer('rock');
    expect(SuspendedContext.sourceCalls).toBe(1);
    expect(equalizerEngine.attached).toBe(true);
    expect(SuspendedContext.instances[0].resume).toHaveBeenCalled();
    expect(equalizerEngine.runtime.low?.gain.value).toBe(5);
    // 再次切换只复用同一链路，不重复 createMediaElementSource
    audioController.applyEqualizer('pop');
    expect(SuspendedContext.sourceCalls).toBe(1);
  });

  it('设置页关闭 EQ（off）不触发 attach；律动所需 AnalyserNode 只在播放手势中挂载', () => {
    renderHook(() => useAudioPlayer());
    // 设置开关本身不 createMediaElementSource（既不接管元素，也不创建 suspended ctx）
    act(() => { audioController.applyEqualizer('off'); });
    expect(SuspendedContext.sourceCalls).toBe(0);
    expect(equalizerEngine.getContextState()).toBe('none');
    expect(equalizerEngine.getAnalyser()).toBeNull();
    // 真正点击播放时在手势栈内挂载，律动才有数据
    act(() => { audioController.play(); });
    expect(SuspendedContext.sourceCalls).toBe(1);
    expect(equalizerEngine.getAnalyser()).not.toBeNull();
  });

  it('attach 失败（节点创建异常）时媒体元素从未被接管，音频仍可直连播放', async () => {
    class FailingContext {
      static instances: FailingContext[] = [];
      createMediaElementSource = vi.fn(() => new FakeNode());
      createBiquadFilter = vi.fn(() => { throw new Error('unsupported'); });
      destination = new FakeNode();
      close = vi.fn(() => Promise.resolve());
      constructor() { FailingContext.instances.push(this); }
    }
    vi.stubGlobal('AudioContext', FailingContext);
    renderHook(() => useAudioPlayer());
    // 默认设置不 attach：必须先由用户主动开启 EQ 才真正进入 attach 路径，
    // 否则本用例只是在验证「默认不 attach」，无法证明节点创建失败时的降级行为。
    expect(FailingContext.instances).toHaveLength(0);
    act(() => { audioController.applyEqualizer('rock'); });
    expect(FailingContext.instances.length).toBeGreaterThan(0);
    // 关键行为证明：节点创建在 createMediaElementSource 之前失败，元素从未被接管，
    // 音频输出仍直连系统（而非挂到一个已关闭的 ctx 上导致永久静音）。
    expect(FailingContext.instances[0].createMediaElementSource).not.toHaveBeenCalled();
    expect(equalizerEngine.attached).toBe(false);

    audioController.play();
    expect(fake.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(usePlayerStore.getState().playing).toBe(true));
  });

  it('历史遗留 remoteUrl（上次会话的随机端口代理地址）在立即播放/恢复队列时被清除', () => {
    usePlayerStore.getState().play(remoteSong, [remoteSong]);
    expect(usePlayerStore.getState().current?.remoteUrl).toBeUndefined();

    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1 });
    usePlayerStore.getState().restoreQueue([remoteSong]);
    expect(usePlayerStore.getState().current?.remoteUrl).toBeUndefined();
  });
});
