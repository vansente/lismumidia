import type { EqualizerCustomGains, EqualizerPreset } from '../types/models';

/** 三频段 EQ 的可序列化增益参数（单位 dB） */
export interface EqualizerGains {
  low: number;
  mid: number;
  high: number;
  midQ: number;
}

/** 自定义增益允许的范围（dB） */
export const EQUALIZER_GAIN_MIN = -12;
export const EQUALIZER_GAIN_MAX = 12;

/** 自定义增益的默认值（三个频段全 0） */
export const EQUALIZER_CUSTOM_DEFAULTS: EqualizerCustomGains = { low: 0, mid: 0, high: 0 };

/**
 * 七档预设（UPGRADE3 重设计）：off 保持链路连通但全 0，避免断链静音。
 * custom 为哨兵项（全 0 / midQ 0.9），实际增益运行时由用户滑条提供，
 * 同时让 isEqualizerPreset('custom') 经 hasOwnProperty 判定天然通过。
 */
export const EQUALIZER_PRESETS: Record<EqualizerPreset, EqualizerGains> = {
  off: { low: 0, mid: 0, high: 0, midQ: 0.9 },
  bass: { low: 8, mid: -2, high: 1, midQ: 1.0 },
  surround: { low: 2, mid: -5, high: 5, midQ: 0.6 },
  pop: { low: 3, mid: -1, high: 4, midQ: 1.0 },
  rock: { low: 5, mid: 0, high: 4, midQ: 1.1 },
  acoustic: { low: 1, mid: 3, high: 2, midQ: 0.8 },
  custom: { low: 0, mid: 0, high: 0, midQ: 0.9 },
};

/** 预设的中文展示名，设置页/迷你窗共用 */
export const EQUALIZER_LABELS: Record<EqualizerPreset, string> = {
  off: '关闭（原声）',
  bass: '重低音',
  surround: '环绕',
  pop: '流行',
  rock: '摇滚',
  acoustic: '原声',
  custom: '自定义',
};

/** BiquadFilterNode 的最小结构，便于纯函数单测不依赖浏览器 AudioContext */
export interface EqualizerGainNodeLike {
  gain: { value: number };
}

export interface EqualizerFilterNodes {
  low: EqualizerGainNodeLike;
  mid: EqualizerGainNodeLike & { Q: { value: number } };
  high: EqualizerGainNodeLike;
}

/** 是否为合法预设值（IPC/持久化数据可能损坏，必须校验） */
export function isEqualizerPreset(value: unknown): value is EqualizerPreset {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EQUALIZER_PRESETS, value);
}

/** 单个增益值钳制到 [−12, +12]；非数/缺失回退 0，结果取整（步进 1） */
export function clampGain(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }
  return Math.round(Math.max(EQUALIZER_GAIN_MIN, Math.min(EQUALIZER_GAIN_MAX, numeric)));
}

/** 归一化自定义增益：low/mid/high 各自 clamp，缺失/非法回退默认值 */
export function normalizeCustomGains(value: unknown): EqualizerCustomGains {
  const source = (value ?? {}) as Partial<EqualizerCustomGains>;
  return {
    low: clampGain(source.low),
    mid: clampGain(source.mid),
    high: clampGain(source.high),
  };
}

/**
 * 将预设参数写入滤波器节点。节点始终留在链路里，
 * 仅调整 gain.value，因此切预设不会引发断链静音。
 * custom 时用 customGains 覆盖 low/mid/high，midQ 取哨兵值；
 * 第三参可选，兼容旧的 applyPresetToFilters(filters, 'rock') 调用。
 */
export function applyPresetToFilters(
  filters: EqualizerFilterNodes,
  preset: EqualizerPreset,
  customGains?: EqualizerCustomGains,
): void {
  if (preset === 'custom') {
    const gains = normalizeCustomGains(customGains);
    filters.low.gain.value = gains.low;
    filters.mid.gain.value = gains.mid;
    filters.mid.Q.value = EQUALIZER_PRESETS.custom.midQ;
    filters.high.gain.value = gains.high;
    return;
  }
  const gains = EQUALIZER_PRESETS[preset] ?? EQUALIZER_PRESETS.off;
  filters.low.gain.value = gains.low;
  filters.mid.gain.value = gains.mid;
  filters.mid.Q.value = gains.midQ;
  filters.high.gain.value = gains.high;
}
