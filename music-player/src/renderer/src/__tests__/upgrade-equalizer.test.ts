import { describe, expect, it } from 'vitest';
import {
  EQUALIZER_LABELS,
  EQUALIZER_PRESETS,
  applyPresetToFilters,
  isEqualizerPreset,
  type EqualizerFilterNodes,
} from '@shared/utils/equalizer';

function fakeFilters(): EqualizerFilterNodes {
  return {
    low: { gain: { value: 1 } },
    mid: { gain: { value: 1 }, Q: { value: 0.9 } },
    high: { gain: { value: 1 } },
  };
}

describe('升级 REQ-6 - 均衡器预设', () => {
  it('七档预设齐全（含 custom）且 off 全零', () => {
    expect(Object.keys(EQUALIZER_PRESETS)).toEqual(['off', 'bass', 'surround', 'pop', 'rock', 'acoustic', 'custom']);
    expect(EQUALIZER_PRESETS.off).toEqual({ low: 0, mid: 0, high: 0, midQ: 0.9 });
    expect(Object.keys(EQUALIZER_LABELS)).toEqual(Object.keys(EQUALIZER_PRESETS));
  });

  it('rock 预设按 UPGRADE3 重设计值改变低/中/高频增益', () => {
    const filters = fakeFilters();
    applyPresetToFilters(filters, 'rock');
    expect(filters.low.gain.value).toBe(5);
    expect(filters.mid.gain.value).toBe(0);
    expect(filters.high.gain.value).toBe(4);
    expect(filters.mid.Q.value).toBe(1.1);
  });

  it('off 预设恢复原声且不破坏链路参数', () => {
    const filters = fakeFilters();
    applyPresetToFilters(filters, 'bass');
    applyPresetToFilters(filters, 'off');
    expect(filters.low.gain.value).toBe(0);
    expect(filters.mid.gain.value).toBe(0);
    expect(filters.high.gain.value).toBe(0);
  });

  it('非法预设值被拒绝或回退 off', () => {
    expect(isEqualizerPreset('rock')).toBe(true);
    expect(isEqualizerPreset('unknown')).toBe(false);
    expect(isEqualizerPreset(undefined)).toBe(false);
    const filters = fakeFilters();
    applyPresetToFilters(filters, 'unknown' as never);
    expect(filters.low.gain.value).toBe(0);
  });
});
