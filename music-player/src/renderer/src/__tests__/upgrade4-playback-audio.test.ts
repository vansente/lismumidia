// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { equalizerEngine } from '../hooks/useEqualizer';
import { readAnalyserLevel, setAudioSource, useAudioPlayer } from '../hooks/useAudioPlayer';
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

class FakeAudioContext {
  static lastContext: FakeAudioContext | null = null;
  createMediaElementSource = vi.fn(() => new FakeNode());
  createBiquadFilter = vi.fn(() => new FakeNode());
  createAnalyser = vi.fn(() => new FakeNode());
  destination = new FakeNode();
  sampleRate = 44100;
  close = vi.fn().mockResolvedValue(undefined);

  constructor() {
    FakeAudioContext.lastContext = this;
  }
}

/** 记录 src / crossOrigin / load 的赋值顺序，验证统一加载时序 */
class OrderAudio extends EventTarget {
  private _crossOrigin = '';
  private _src = '';
  order: string[] = [];
  preload = '';
  paused = true;
  currentTime = 0;
  duration = 100;
  error: { code: number; message: string } | null = null;
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  removeAttribute = vi.fn((name: string) => {
    if (name === 'crossorigin') {
      this._crossOrigin = '';
    }
  });
  load = vi.fn(() => this.order.push('load'));
  get crossOrigin(): string {
    return this._crossOrigin;
  }
  set crossOrigin(value: string) {
    this._crossOrigin = value;
    this.order.push('crossOrigin');
  }
  get src(): string {
    return this._src;
  }
  set src(value: string) {
    this._src = value;
    this.order.push('src');
  }
}

const neteaseSong: Song = {
  id: 'netease-search:3431668317',
  title: '难却',
  artist: '平生不晚',
  album: '难却',
  duration: 186,
  source: 'network',
  sourceId: 'netease-search',
  neteaseSearchId: '3431668317',
  addedAt: 1,
};

const ok = (data: unknown) => ({ code: 0, data });

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  FakeAudioContext.lastContext = null;
  useSettingsStore.setState({ settings: defaultSettings() });
});

afterEach(() => {
  cleanup();
  equalizerEngine.destroy();
  delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
});

describe('UPGRADE4 T03 - REQ-4 媒体加载时序与失败分类', () => {
  it('setAudioSource 严格按 crossOrigin → src → load 顺序（远程代理流匿名 CORS）', () => {
    const audio = new OrderAudio();
    setAudioSource(audio as unknown as HTMLAudioElement, 'http://127.0.0.1:1234/stream/abc');
    expect(audio.order).toEqual(['crossOrigin', 'src', 'load']);
    expect(audio.crossOrigin).toBe('anonymous');
  });

  it('本地 file:// 不设 crossOrigin，仍按 src → load', () => {
    const audio = new OrderAudio();
    setAudioSource(audio as unknown as HTMLAudioElement, 'file:///D:/cache/a.mp3');
    expect(audio.order).toEqual(['src', 'load']);
    expect(audio.crossOrigin).toBe('');
  });

  it('网易云搜索结果点击后设置本地代理 URL 并真实起播（playing=true）', async () => {
    const audio = new OrderAudio();
    vi.stubGlobal('Audio', vi.fn(() => audio));
    const proxyUrl = 'http://127.0.0.1:9987/stream/netease-3431668317';
    const bridge = {
      playlist: {
        addHistory: vi.fn().mockResolvedValue(ok(undefined)),
        saveQueue: vi.fn().mockResolvedValue(ok(undefined)),
        list: vi.fn().mockResolvedValue(ok({ playlists: [], favorites: [], recent: [] })),
      },
      lyric: { pushState: vi.fn().mockResolvedValue(ok(undefined)) },
      cache: { get: vi.fn().mockResolvedValue(ok(null)) },
      source: { resolve: vi.fn().mockResolvedValue(ok(proxyUrl)) },
      mini: { pushState: vi.fn().mockResolvedValue(ok(undefined)), pushAudioLevel: vi.fn().mockResolvedValue(ok(undefined)) },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;

    usePlayerStore.setState({
      current: neteaseSong, queue: [neteaseSong], currentIndex: 0,
      playing: false, progress: 0, duration: 186, volume: 70, muted: false, mode: 'sequence',
    });
    const { audioController } = await import('../hooks/useAudioPlayer');
    renderHook(() => useAudioPlayer());

    await vi.waitFor(() => expect(audio.src).toBe(proxyUrl));
    audioController.play();
    await vi.waitFor(() => expect(usePlayerStore.getState().playing).toBe(true));
    expect(audio.crossOrigin).toBe('anonymous');
    expect(audio.error).toBeNull();
  });

  it('readAnalyserLevel 无 analyser 时归零，跨域 taint 抛错也归零', () => {
    expect(readAnalyserLevel(null, null)).toBe(0);
    const node = new FakeNode();
    node.getByteFrequencyData.mockImplementation(() => { throw new Error('tainted'); });
    expect(readAnalyserLevel(node as unknown as AnalyserNode, new Uint8Array(128))).toBe(0);
    node.getByteFrequencyData.mockImplementation((bins: Uint8Array) => {
      bins.fill(255);
    });
    expect(readAnalyserLevel(node as unknown as AnalyserNode, new Uint8Array(128))).toBe(1);
  });
});

describe('UPGRADE4 T03 - REQ-8 律动音频图', () => {
  /** 收集某节点的 connect 目标（FakeNode.connect 是 vi.fn，记录实参） */
  const edgeTargets = (node: FakeNode | null): unknown[] => {
    if (!node) {
      return [];
    }
    const connect = node.connect as unknown as { mock: { calls: unknown[][] } };
    return connect.mock.calls.map((call) => call[0]);
  };

  it('attach 建立 source→low→mid→high→analyser→destination 活跃链路（律动有数据）', () => {
    const audio = new OrderAudio();
    equalizerEngine.attach(audio as unknown as HTMLAudioElement);
    const { source, low, mid, high, analyser } = equalizerEngine.runtime;
    const ctx = FakeAudioContext.lastContext;

    expect(ctx?.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(ctx?.createAnalyser).toHaveBeenCalled();
    expect(edgeTargets(source as unknown as FakeNode)).toContain(low);
    expect(edgeTargets(low as unknown as FakeNode)).toContain(mid);
    expect(edgeTargets(mid as unknown as FakeNode)).toContain(high);
    expect(edgeTargets(high as unknown as FakeNode)).toContain(analyser);
    expect(edgeTargets(analyser as unknown as FakeNode)).toContain(ctx?.destination);
  });

  it('切换 EQ 预设仍改低/中/高频增益，不破坏律动链路', () => {
    const audio = new OrderAudio();
    equalizerEngine.attach(audio as unknown as HTMLAudioElement);
    equalizerEngine.applyPreset('rock');
    expect(equalizerEngine.runtime.low?.gain.value).toBe(5);
    expect(equalizerEngine.runtime.high?.gain.value).toBe(4);
    expect(equalizerEngine.runtime.analyser).not.toBeNull();
    expect(equalizerEngine.runtime.source).not.toBeNull();
  });
});
