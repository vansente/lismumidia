// @vitest-environment jsdom
/**
 * BUGFIX-MOTION 回归：
 * 1) 播放无声（createMediaElementSource 在手势外接管 / ctx suspended）；
 * 2) 迷你窗律动静止（默认不 attach → 没有 AnalyserNode）。
 *
 * 修复核心：attach + resume 只在真实播放手势栈内、且早于 audio.play() 完成；
 * 律动开关纳入「是否 attach」决策；设置开关不再接管正在播放的元素。
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { equalizerEngine, shouldAttachWebAudio } from '../hooks/useEqualizer';
import { audioController, readAnalyserLevel, useAudioPlayer } from '../hooks/useAudioPlayer';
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

/** 模拟自动播放策略下创建的 suspended AudioContext：resume 后同步变 running */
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
  duration = 200;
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
  id: 'bugfix-local',
  title: '回归曲',
  artist: '歌手',
  album: '',
  duration: 200,
  source: 'local',
  filePath: 'D:\\music\\回归.mp3',
  addedAt: 1,
};

const ok = (data: unknown) => ({ code: 0, data });

describe('BUGFIX-MOTION-PLAYBACK', () => {
  let fake: FakeAudio;
  let pushAudioLevel: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fake = new FakeAudio();
    vi.stubGlobal('Audio', vi.fn(() => fake));
    SuspendedContext.instances = [];
    SuspendedContext.sourceCalls = 0;
    vi.stubGlobal('AudioContext', SuspendedContext);
    pushAudioLevel = vi.fn().mockResolvedValue(ok(undefined));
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
        pushAudioLevel,
      },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
    usePlayerStore.setState({
      current: localSong,
      queue: [localSong],
      currentIndex: 0,
      playing: false,
      progress: 0,
      duration: 200,
      volume: 70,
      muted: false,
      mode: 'sequence',
    });
  });

  afterEach(() => {
    cleanup();
    equalizerEngine.destroy();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  });

  it('默认设置点播：手势内 attach + running，AnalyserNode 有可读数据（律动恢复）', async () => {
    const settings = useSettingsStore.getState().settings;
    expect(shouldAttachWebAudio(settings)).toBe(true);
    renderHook(() => useAudioPlayer());
    await act(async () => { audioController.play(); });

    expect(SuspendedContext.sourceCalls).toBe(1);
    expect(SuspendedContext.instances[0].state).toBe('running');
    expect(fake.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(usePlayerStore.getState().playing).toBe(true));

    // 律动读取链路：AnalyserNode 存在且低频能量可归一
    const analyser = equalizerEngine.getAnalyser();
    const buffer = equalizerEngine.runtime.levelBuffer;
    expect(analyser).not.toBeNull();
    expect(buffer).not.toBeNull();
    const fakeAnalyser = analyser as unknown as FakeNode;
    fakeAnalyser.getByteFrequencyData.mockImplementation((bins: Uint8Array) => bins.fill(255));
    expect(readAnalyserLevel(analyser, buffer)).toBe(1);
  });

  it('点歌曲列表（不经 play()）：pointerdown 先于 click 在手势内 attach+resume，切歌 effect 起播时 ctx 已 running（上一轮遗漏路径）', async () => {
    renderHook(() => useAudioPlayer());
    expect(SuspendedContext.sourceCalls).toBe(0);
    expect(fake.play).not.toHaveBeenCalled();

    // 记录 audio.play() 被调用瞬间的 AudioContext 状态：证明 attach+resume 早于起播
    let ctxStateAtPlay = 'none';
    fake.play.mockImplementation(() => {
      ctxStateAtPlay = SuspendedContext.instances[0]?.state ?? 'none';
      fake.paused = false;
      return Promise.resolve();
    });

    // 1) 用户按下鼠标：pointerdown 先于 click 命中 window 手势解锁
    await act(async () => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    expect(SuspendedContext.sourceCalls).toBe(1);
    const ctx = SuspendedContext.instances[0];
    expect(ctx.state).toBe('running');
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(fake.play).not.toHaveBeenCalled();

    // 2) click 落到歌曲行 → store.play → currentId 变化 → 切歌 effect 直接 audio.play()（不经 audioController.play）
    const nextSong: Song = { ...localSong, id: 'bugfix-list-next', title: '列表第二首' };
    await act(async () => {
      usePlayerStore.getState().play(nextSong, [localSong, nextSong]);
    });
    await waitFor(() => expect(fake.play).toHaveBeenCalledTimes(1));

    // 3) 行为证明：起播瞬间 ctx 已 running、未重复接管媒体元素、AnalyserNode 在链、store 正常进入播放态
    expect(ctxStateAtPlay).toBe('running');
    expect(SuspendedContext.sourceCalls).toBe(1);
    expect(SuspendedContext.instances).toHaveLength(1);
    expect(equalizerEngine.getAnalyser()).not.toBeNull();
    expect(usePlayerStore.getState().playing).toBe(true);
  });

  it('关闭律动且 EQ off：点播保持直连，不创建 ctx，播放正常', async () => {
    const current = useSettingsStore.getState().settings;
    useSettingsStore.setState({
      settings: { ...current, miniRhythmMotionEnabled: false, equalizerPreset: 'off' },
    });
    expect(shouldAttachWebAudio(useSettingsStore.getState().settings)).toBe(false);
    renderHook(() => useAudioPlayer());
    await act(async () => { audioController.play(); });

    expect(SuspendedContext.sourceCalls).toBe(0);
    expect(SuspendedContext.instances).toHaveLength(0);
    expect(equalizerEngine.getAnalyser()).toBeNull();
    expect(fake.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(usePlayerStore.getState().playing).toBe(true));
  });

  it('reduced-motion：律动采样降级但播放与挂载不受影响', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia);
    renderHook(() => useAudioPlayer());
    await act(async () => { audioController.play(); });

    expect(fake.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(usePlayerStore.getState().playing).toBe(true));
    expect(SuspendedContext.instances[0].state).toBe('running');
    // UPGRADE5 REQ-1 动画降级：16 段频谱全零（装饰层停基线），但音频链路完好。
    // 先断言采样确实推送过，避免 calls 为空时 for 循环平凡成立（防假绿）。
    expect(pushAudioLevel).toHaveBeenCalled();
    for (const call of pushAudioLevel.mock.calls) {
      expect(call[0]).toEqual(Array(16).fill(0));
    }
  });
});
