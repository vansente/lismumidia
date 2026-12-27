// @vitest-environment jsdom
/**
 * QA 独立行为证明（防「假绿」）：BUGFIX-MOTION 律动真根因。
 *
 * 前几轮只把 getByteFrequencyData mock 成非 0 就宣称律动有效；但真实根因是
 * attach 里把 analyser 当 lastNode 直连 destination，却从未执行 high.connect(analyser)，
 * 导致 AnalyserNode 无输入、频谱恒 0，律动永远静止。仅 mock 数据无法发现这条断边。
 *
 * 本文件用「带身份的 FakeNode 记录 connect 目标引用」逐一断言音频图的每条边：
 * source→low→mid→high→analyser→destination，并验证无 analyser 时 high 直连 destination
 * 的降级分支。这样一旦断边回归（哪怕数据 mock 得再漂亮）测试必然失败。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { equalizerEngine } from '../hooks/useEqualizer';
import { readAnalyserLevel } from '../hooks/useAudioPlayer';

class FakeParam {
  value = 0;
}

/** 带标签的节点：connect 记录「目标节点引用」，用于对具体节点断言具体边 */
class TrackedNode {
  gain = new FakeParam();
  Q = new FakeParam();
  frequency = new FakeParam();
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  frequencyBinCount = 128;
  connect = vi.fn();
  disconnect = vi.fn();
  getByteFrequencyData = vi.fn();
  constructor(readonly label: string) {}
}

/** 可控 AudioContext：保留每个工厂返回的真实节点引用，便于验证 connect 目标 */
class TrackedContext {
  readonly filters: TrackedNode[] = [];
  readonly source = new TrackedNode('source');
  readonly destination = new TrackedNode('destination');
  readonly analyser: TrackedNode | null;
  state: AudioContextState = 'running';
  createBiquadFilter = vi.fn(() => {
    const node = new TrackedNode(`filter#${this.filters.length}`);
    this.filters.push(node);
    return node;
  });
  createMediaElementSource = vi.fn(() => this.source);
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => Promise.resolve());
  sampleRate = 44100;

  constructor(withAnalyser = true) {
    this.analyser = withAnalyser ? new TrackedNode('analyser') : null;
    // 无 analyser 环境：createAnalyser 非函数，走 high 直连 destination 降级分支
    if (withAnalyser) {
      const analyser = this.analyser as TrackedNode;
      this.createAnalyser = vi.fn(() => analyser);
    }
  }

  // 条件赋值，保持 typeof ctx.createAnalyser === 'function' 判据的真实语义
  createAnalyser?: () => TrackedNode;
}

function installContext(ctx: TrackedContext): void {
  const ctor = vi.fn(function AudioContextCtor() { return ctx; });
  vi.stubGlobal('AudioContext', ctor as unknown as typeof AudioContext);
}

/** 用最小替身元素：attach 只把它交给 createMediaElementSource 并记入 attachedTo */
const fakeAudio = {} as HTMLAudioElement;

describe('QA 律动真根因：音频图接线行为证明（防 mock 假绿）', () => {
  afterEach(() => {
    equalizerEngine.destroy();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('默认链路五条边齐全且无旁路：source→low→mid→high→analyser→destination', () => {
    const ctx = new TrackedContext(true);
    installContext(ctx);

    equalizerEngine.attach(fakeAudio);

    const [low, mid, high] = ctx.filters;
    const analyser = ctx.analyser!;
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    // 逐一断言每条边确实调用过 connect，且目标就是真实的下一个节点引用
    expect(ctx.source.connect).toHaveBeenCalledWith(low);
    expect(low.connect).toHaveBeenCalledWith(mid);
    expect(mid.connect).toHaveBeenCalledWith(high);
    expect(high.connect).toHaveBeenCalledWith(analyser);
    expect(analyser.connect).toHaveBeenCalledWith(ctx.destination);
    // 关键回归点：high 不得绕过 analyser 直连 destination（否则 analyser 无输入、频谱恒 0）
    expect(high.connect).not.toHaveBeenCalledWith(ctx.destination);
    // analyser 确实被引擎持有，且有可用的采样缓冲
    expect(equalizerEngine.getAnalyser()).toBe(analyser);
    expect(equalizerEngine.runtime.levelBuffer).not.toBeNull();
    // UPGRADE5 REQ-1：fftSize 512（256 bins），16 段对数分桶需要更细的低频分辨率
    expect(analyser.fftSize).toBe(512);
  });

  it('串接的 AnalyserNode 拿到非 0 频谱数据时 readAnalyserLevel > 0', () => {
    const ctx = new TrackedContext(true);
    installContext(ctx);
    equalizerEngine.attach(fakeAudio);

    // 证明「在链」节点的数据确实能被采样链路读到（非纯 mock 自证）
    const analyser = ctx.analyser!;
    const buffer = equalizerEngine.runtime.levelBuffer!;
    analyser.getByteFrequencyData.mockImplementation((bins: Uint8Array) => bins.fill(200));
    expect(equalizerEngine.getAnalyser()).toBe(analyser);
    expect(readAnalyserLevel(equalizerEngine.getAnalyser(), buffer)).toBeGreaterThan(0);
  });

  it('无 createAnalyser 时降级：high 直连 destination，仍接管元素保证有声', () => {
    const ctx = new TrackedContext(false);
    installContext(ctx);

    equalizerEngine.attach(fakeAudio);

    const high = ctx.filters[2];
    expect(ctx.createAnalyser).toBeUndefined();
    expect(high.connect).toHaveBeenCalledWith(ctx.destination);
    expect(equalizerEngine.getAnalyser()).toBeNull();
    // 降级不静音：媒体元素仍被接管，上游链路贯通
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(ctx.source.connect).toHaveBeenCalledWith(ctx.filters[0]);
  });
});
