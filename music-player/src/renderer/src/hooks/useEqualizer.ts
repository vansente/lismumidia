import { useEffect } from 'react';
import type { EqualizerCustomGains, EqualizerPreset } from '@shared/types/models';
import { applyPresetToFilters, isEqualizerPreset, normalizeCustomGains } from '@shared/utils/equalizer';
import { SPECTRUM_FFT_SIZE } from '@shared/utils/audioLevel';
import { useSettingsStore } from '../store/settingsStore';

/** 判定是否需要 Web Audio 的最小设置切片（便于单测与调用方构造） */
export interface WebAudioSettingsSlice {
  equalizerPreset: EqualizerPreset;
  equalizerCustomGains?: EqualizerCustomGains;
  /** UPGRADE4 REQ-8 律动开关（老配置缺键视为开启，与 defaultSettings 一致） */
  miniRhythmMotionEnabled?: boolean;
}

/**
 * 显式音效（EQ）是否需要 Web Audio —— 设置开关切换时的挂载判据。
 *
 * 与「播放手势挂载判据」分开的原因：律动默认开启，若把它算进设置开关的判据，
 * 用户在设置页随手一点就会 createMediaElementSource 接管正在播放的元素；
 * 设置开关只应负责「有明确音效诉求」时的参数更新，律动所需的 AnalyserNode
 * 一律推迟到真实播放手势中再挂载（见 shouldAttachWebAudio / ensureWebAudio）。
 */
export function shouldAttachForExplicitEffects(settings: WebAudioSettingsSlice): boolean {
  return isEqualizerPreset(settings.equalizerPreset) && settings.equalizerPreset !== 'off';
}

/**
 * 播放手势中的 Web Audio 挂载判据（BUGFIX-MOTION）。
 *
 * 律动默认开启，EQ 预设非 off 也有明确音效诉求，两种情况都需要 AnalyserNode /
 * 滤波器；只有「律动关闭 + EQ off」才返回 false，音频保持直连。
 *
 * 关键约束（绝不回归 UPGRADE4 §34 的播放卡 00:00）：
 * - 本函数只回答「需不需要」，不决定「何时挂载」；
 * - 真正的 attach + resume 只允许发生在真实用户手势栈内且早于 audio.play()
 *   （见 useAudioPlayer 的 ensureWebAudio / pointerdown 解锁），模块初始化与
 *   切歌 effect 中一律不 attach，从而保证 ctx 创建即 running。
 */
export function shouldAttachWebAudio(settings: WebAudioSettingsSlice): boolean {
  if (shouldAttachForExplicitEffects(settings)) {
    return true;
  }
  return settings.miniRhythmMotionEnabled !== false;
}

interface EqualizerRuntime {
  ctx: AudioContext | null;
  source: MediaElementAudioSourceNode | null;
  low: BiquadFilterNode | null;
  mid: BiquadFilterNode | null;
  high: BiquadFilterNode | null;
  /** 频域分析节点（REQ-8 / UPGRADE5 REQ-1）：与 EQ 共用同一 AudioContext，fftSize=512 */
  analyser: AnalyserNode | null;
  levelBuffer: Uint8Array<ArrayBuffer> | null;
  attachedTo: HTMLAudioElement | null;
  preset: EqualizerPreset;
}

function emptyRuntime(preset: EqualizerPreset): EqualizerRuntime {
  return {
    ctx: null,
    source: null,
    low: null,
    mid: null,
    high: null,
    analyser: null,
    levelBuffer: null,
    attachedTo: null,
    preset,
  };
}

/**
 * Web Audio 均衡器 + 律动分析引擎（模块级单例）。
 * createMediaElementSource 绑定的是元素而非 src，因此同一元素只能 attach 一次；
 * 切歌只改 audio.src，滤波链路持续有效。off 预设保持链路连通、增益归零。
 *
 * 音频图：source → low → mid → high → analyser → destination（无 analyser 时 high 直连）。
 * AnalyserNode 处于活跃音频图，getByteFrequencyData 有数据且不改变声音。
 */
export const equalizerEngine = {
  runtime: emptyRuntime('off'),

  get attached(): boolean {
    return this.runtime.source !== null && this.runtime.attachedTo !== null;
  },

  attach(audio: HTMLAudioElement): void {
    if (this.runtime.attachedTo === audio && this.runtime.source) {
      return;
    }
    if (this.runtime.source) {
      this.destroy();
    }
    const AudioContextCtor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) {
      return;
    }
    try {
      const ctx = new AudioContextCtor();
      // 降级保播放：先建全部节点，**最后**才 createMediaElementSource 接管元素。
      // 任一节点创建失败时元素从未被接管，仍可直连输出；顺序颠倒会导致 ctx 关闭后静音卡死。
      const low = ctx.createBiquadFilter();
      const mid = ctx.createBiquadFilter();
      const high = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 200;
      mid.type = 'peaking';
      mid.frequency.value = 1000;
      mid.Q.value = 0.9;
      high.type = 'highshelf';
      high.frequency.value = 4000;

      // AnalyserNode：UPGRADE5 REQ-1 将 fftSize 提到 512（frequencyBinCount=256），
      // 16 段对数分桶在保留低/中/高频分辨率的同时不增加音频图节点。
      // smoothingTimeConstant 与 source→low→mid→high→analyser→destination 链路保持不变。
      let analyser: AnalyserNode | null = null;
      let levelBuffer: Uint8Array<ArrayBuffer> | null = null;
      if (typeof ctx.createAnalyser === 'function') {
        analyser = ctx.createAnalyser();
        analyser.fftSize = SPECTRUM_FFT_SIZE;
        analyser.smoothingTimeConstant = 0.75;
        levelBuffer = new Uint8Array(
          (analyser as AnalyserNode).frequencyBinCount || SPECTRUM_FFT_SIZE / 2,
        );
      }

      // 所有节点就绪后才接管媒体元素；此后音频输出必须经过本 ctx。
      const source = ctx.createMediaElementSource(audio);

      // 常驻链路：source → low → mid → high → (analyser) → destination
      // 关键：analyser 必须串接在 high 之后而不是旁路，否则 getByteFrequencyData 恒为 0（律动静止）
      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      if (analyser) {
        high.connect(analyser);
        analyser.connect(ctx.destination);
      } else {
        high.connect(ctx.destination);
      }

      this.runtime = {
        ctx,
        source,
        low,
        mid,
        high,
        analyser,
        levelBuffer,
        attachedTo: audio,
        preset: 'off',
      };
    } catch {
      // 不支持 Web Audio / 已 attach 过元素时静默降级为原声播放
      this.destroy();
      return;
    }
    // 音效参数不属于「接管媒体元素」的关键路径：即使这里出错也保留已连通的原声链路，
    // 绝不因 applyPreset 的异常销毁 ctx 造成无声。
    try {
      equalizerEngine.applyPreset(this.runtime.preset);
    } catch {
      // 静默降级：滤波参数失效不影响基础播放
    }
  },

  /**
   * 回归修复：仅在用户确实开启音效时按需 attach，避免启动即创建 suspended AudioContext。
   * 返回是否处于已挂载状态（attach 失败时返回 false，音频保持直连）。
   */
  ensureAttached(audio: HTMLAudioElement, settings: WebAudioSettingsSlice): boolean {
    if (!shouldAttachWebAudio(settings)) {
      return false;
    }
    if (this.runtime.attachedTo === audio && this.runtime.source) {
      return true;
    }
    this.attach(audio);
    if (!this.attached) {
      return false;
    }
    this.applyPreset((settings.equalizerPreset ?? 'off') as EqualizerPreset, settings.equalizerCustomGains);
    return true;
  },

  /**
   * 在用户手势中恢复挂起的 AudioContext。suspended 时 play() 会 resolve、时长可读，
   * 但媒体时钟不推进且无声，必须显式 resume()。非 suspended / 无 ctx 时为 no-op。
   */
  resume(): Promise<void> {
    const ctx = this.runtime.ctx;
    if (!ctx || ctx.state !== 'suspended' || typeof ctx.resume !== 'function') {
      return Promise.resolve();
    }
    try {
      return Promise.resolve(ctx.resume()).then(() => undefined, () => undefined);
    } catch {
      return Promise.resolve();
    }
  },

  /** 诊断用：返回当前 AudioContext 状态（无 ctx 时 'none'） */
  getContextState(): string {
    return this.runtime.ctx?.state ?? 'none';
  },

  applyPreset(preset: EqualizerPreset, customGains?: EqualizerCustomGains): void {
    const next = isEqualizerPreset(preset) ? preset : 'off';
    this.runtime.preset = next;
    const { low, mid, high } = this.runtime;
    if (!low || !mid || !high) {
      return;
    }
    // custom 时读取 settings 里的自定义增益（调用方显式传入优先，否则取持久化值）
    const gains = next === 'custom'
      ? normalizeCustomGains(customGains ?? useSettingsStore.getState().settings.equalizerCustomGains)
      : undefined;
    applyPresetToFilters({ low, mid, high }, next, gains);
  },

  /** 供 useAudioPlayer 采样：返回 AnalyserNode 引用（无 Web Audio 时 null） */
  getAnalyser(): AnalyserNode | null {
    return this.runtime.analyser;
  },

  destroy(): void {
    const runtime = this.runtime;
    try {
      runtime.source?.disconnect();
      runtime.low?.disconnect();
      runtime.mid?.disconnect();
      runtime.high?.disconnect();
      runtime.analyser?.disconnect();
      void runtime.ctx?.close();
    } catch {
      // 退出/热重载阶段忽略 AudioContext 清理异常
    }
    this.runtime = emptyRuntime(runtime.preset);
  },
};

/** 供主窗口挂载：负责在卸载时销毁引擎，避免热重载残留 AudioContext */
export function useEqualizer(): {
  attach: (audio: HTMLAudioElement) => void;
  ensureAttached: (audio: HTMLAudioElement, settings: WebAudioSettingsSlice) => boolean;
  resume: () => Promise<void>;
  applyPreset: (preset: EqualizerPreset, customGains?: EqualizerCustomGains) => void;
  destroy: () => void;
} {
  useEffect(() => () => equalizerEngine.destroy(), []);
  return {
    attach: (audio) => equalizerEngine.attach(audio),
    ensureAttached: (audio, settings) => equalizerEngine.ensureAttached(audio, settings),
    resume: () => equalizerEngine.resume(),
    applyPreset: (preset, customGains) => equalizerEngine.applyPreset(preset, customGains),
    destroy: () => equalizerEngine.destroy(),
  };
}
