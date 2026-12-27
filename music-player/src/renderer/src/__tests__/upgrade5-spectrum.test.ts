// @vitest-environment jsdom
/**
 * UPGRADE5 T02 频谱全链路 + 出声红线回归。
 *
 * 红线：本轮只把 AnalyserNode 的 fftSize 与读取函数升级为 16 段数组，
 * 绝不动 attach/resume 手势栈、9 处 resume 与 high→analyser→destination 链路。
 * 本文件用带身份的 FakeNode 证明接线仍通，并用 suspended AudioContext 证明
 * 冷启动点播在 audio.play() 前已完成 attach + resume。
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { SPECTRUM_BAND_COUNT } from '@shared/utils/audioLevel';
import { equalizerEngine } from '../hooks/useEqualizer';
import { audioController, readAnalyserSpectrum, useAudioPlayer } from '../hooks/useAudioPlayer';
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
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  frequencyBinCount = 128;
  connect = vi.fn();
  disconnect = vi.fn();
  getByteFrequencyData = vi.fn();
}

/** 模拟 suspended 上下文：resume() 在调用瞬间同步变 running */
class SuspendedContext {
  static instances: SuspendedContext[] = [];
  static sourceCalls = 0;
  state: AudioContextState = 'suspended';
  readonly filters: FakeNode[] = [];
  readonly source = new FakeNode();
  readonly analyser = new FakeNode();
  readonly destination = new FakeNode();
  createBiquadFilter = vi.fn(() => {
    const node = new FakeNode();
    this.filters.push(node);
    return node;
  });
  createMediaElementSource = vi.fn(() => {
    SuspendedContext.sourceCalls += 1;
    return this.source;
  });
  createAnalyser = vi.fn(() => this.analyser);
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
  removeAttribute = vi.fn();
}

const song: Song = {
  id: 'upgrade5-spectrum-song',
  title: '红线回归曲',
  artist: '测试歌手',
  album: '',
  duration: 200,
  source: 'local',
  filePath: 'D:\\music\\红线.mp3',
  addedAt: 1,
};

const ok = (data: unknown) => ({ code: 0, data });

describe('UPGRADE5 频谱读取：16 段、taint 降级、接线不变', () => {
  afterEach(() => {
    equalizerEngine.destroy();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('readAnalyserSpectrum 产出独立 16 段，跨域 taint 抛错时全零', () => {
    const bins = new Uint8Array(256);
    bins.fill(0);
    bins[1] = 255;
    bins[220] = 180;
    const analyser = new FakeNode();
    analyser.getByteFrequencyData.mockImplementation((buffer: Uint8Array) => buffer.set(bins));
    const bands = readAnalyserSpectrum(analyser as unknown as AnalyserNode, bins);
    expect(bands).toHaveLength(SPECTRUM_BAND_COUNT);
    expect(bands[0]).toBeGreaterThan(0);
    expect(bands[15]).toBeGreaterThan(0);
    expect(bands[8]).toBe(0);

    analyser.getByteFrequencyData.mockImplementation(() => { throw new Error('tainted'); });
    expect(readAnalyserSpectrum(analyser as unknown as AnalyserNode, bins)).toEqual(Array(16).fill(0));
    expect(readAnalyserSpectrum(null, bins)).toEqual(Array(16).fill(0));
    expect(readAnalyserSpectrum(analyser as unknown as AnalyserNode, null)).toEqual(Array(16).fill(0));
  });

  it('fftSize=512 且 source→low→mid→high→analyser→destination 五条边齐全', () => {
    const ctor = vi.fn(function AudioContextCtor() { return ctx; });
    interface FakeCtx {
      filters: FakeNode[];
      source: FakeNode;
      destination: FakeNode;
      analyser: FakeNode;
      createBiquadFilter: Mock<[], FakeNode>;
      createAnalyser: Mock<[], FakeNode>;
      createMediaElementSource: Mock<[], FakeNode>;
      resume: Mock<[], Promise<void>>;
      close: Mock<[], Promise<void>>;
      sampleRate: number;
    }
    const ctx: FakeCtx = {
      filters: [] as FakeNode[],
      source: new FakeNode(),
      destination: new FakeNode(),
      analyser: new FakeNode(),
      createBiquadFilter: vi.fn(() => {
        const node = new FakeNode();
        ctx.filters.push(node);
        return node;
      }),
      createAnalyser: vi.fn(() => ctx.analyser),
      createMediaElementSource: vi.fn(() => ctx.source),
      resume: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
      sampleRate: 44100,
    };
    ctx.analyser.frequencyBinCount = 256;
    vi.stubGlobal('AudioContext', ctor as unknown as typeof AudioContext);
    equalizerEngine.attach({} as HTMLAudioElement);

    const [low, mid, high] = ctx.filters;
    expect(ctx.source.connect).toHaveBeenCalledWith(low);
    expect(low.connect).toHaveBeenCalledWith(mid);
    expect(mid.connect).toHaveBeenCalledWith(high);
    expect(high.connect).toHaveBeenCalledWith(ctx.analyser);
    expect(ctx.analyser.connect).toHaveBeenCalledWith(ctx.destination);
    expect(high.connect).not.toHaveBeenCalledWith(ctx.destination);
    expect(ctx.analyser.fftSize).toBe(512);
    expect(ctx.analyser.smoothingTimeConstant).toBe(0.75);
    expect(equalizerEngine.runtime.levelBuffer).toHaveLength(256);
  });
});

describe('UPGRADE5 采样节流与降级', () => {
  let fake: FakeAudio;
  let pushAudioLevel: ReturnType<typeof vi.fn>;
  let frames: FrameRequestCallback[];
  let miniClosedListener: (() => void) | null;

  beforeEach(() => {
    fake = new FakeAudio();
    frames = [];
    miniClosedListener = null;
    vi.stubGlobal('Audio', vi.fn(() => fake));
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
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
      mini: { pushState: vi.fn().mockResolvedValue(ok(undefined)), pushAudioLevel },
      on: {
        miniClosed: (listener: () => void) => {
          miniClosedListener = listener;
          return () => { miniClosedListener = null; };
        },
        miniState: () => () => undefined,
      },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
    usePlayerStore.setState({
      current: song, queue: [song], currentIndex: 0, playing: true,
      progress: 0, duration: 200, volume: 70, muted: false, mode: 'sequence',
    });
  });

  afterEach(() => {
    cleanup();
    equalizerEngine.destroy();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  });

  it('30fps 节流：20ms 内只推一次，载荷恒为 16 段数组', () => {
    renderHook(() => useAudioPlayer());
    pushAudioLevel.mockClear();
    frames[0](1000);
    frames[frames.length - 1](1020);
    frames[frames.length - 1](1040);
    expect(pushAudioLevel).toHaveBeenCalledTimes(2);
    for (const call of pushAudioLevel.mock.calls) {
      expect(call[0]).toHaveLength(16);
    }
  });

  it('MINI_CLOSED 推 16 段全零并停止 rAF', () => {
    renderHook(() => useAudioPlayer());
    expect(typeof miniClosedListener).toBe('function');
    const before = frames.length;
    (miniClosedListener as () => void)();
    expect(pushAudioLevel).toHaveBeenLastCalledWith(Array(16).fill(0));
    const lastCallCount = pushAudioLevel.mock.calls.length;
    frames[frames.length - 1](2000);
    expect(frames.length).toBe(before);
    expect(pushAudioLevel).toHaveBeenCalledTimes(lastCallCount);
  });

  it('出声红线：冷启动点播在 audio.play() 前完成 attach + resume，不重建音频图', async () => {
    vi.stubGlobal('AudioContext', SuspendedContext);
    SuspendedContext.instances = [];
    SuspendedContext.sourceCalls = 0;
    usePlayerStore.setState({ ...usePlayerStore.getState(), playing: false });
    let ctxStateAtPlay = 'none';
    fake.play.mockImplementation(() => {
      ctxStateAtPlay = SuspendedContext.instances[0]?.state ?? 'none';
      fake.paused = false;
      return Promise.resolve();
    });

    renderHook(() => useAudioPlayer());
    expect(SuspendedContext.sourceCalls).toBe(0);
    await act(async () => { audioController.play(); });

    expect(fake.play).toHaveBeenCalledTimes(1);
    expect(ctxStateAtPlay).toBe('running');
    expect(SuspendedContext.sourceCalls).toBe(1);
    expect(SuspendedContext.instances).toHaveLength(1);
    expect(equalizerEngine.getAnalyser()).not.toBeNull();
    await act(async () => { audioController.play(); });
    expect(SuspendedContext.sourceCalls).toBe(1); // 重播不重复 attach
  });
});
