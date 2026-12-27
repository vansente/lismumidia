import { describe, expect, it } from 'vitest';
import {
  EQUALIZER_CUSTOM_DEFAULTS,
  EQUALIZER_GAIN_MAX,
  EQUALIZER_GAIN_MIN,
  EQUALIZER_PRESETS,
  applyPresetToFilters,
  clampGain,
  isEqualizerPreset,
  normalizeCustomGains,
  type EqualizerFilterNodes,
} from '@shared/utils/equalizer';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { defaultSettings } from '../utils/defaultSettings';

function fakeFilters(): EqualizerFilterNodes {
  return {
    low: { gain: { value: 1 } },
    mid: { gain: { value: 1 }, Q: { value: 0.9 } },
    high: { gain: { value: 1 } },
  };
}

describe('UPGRADE3 - 均衡器预设重设计与自定义增益', () => {
  it('六档预设按新参数表生效（bass/surround/pop/rock/acoustic）', () => {
    expect(EQUALIZER_PRESETS.bass).toEqual({ low: 8, mid: -2, high: 1, midQ: 1.0 });
    expect(EQUALIZER_PRESETS.surround).toEqual({ low: 2, mid: -5, high: 5, midQ: 0.6 });
    expect(EQUALIZER_PRESETS.pop).toEqual({ low: 3, mid: -1, high: 4, midQ: 1.0 });
    expect(EQUALIZER_PRESETS.rock).toEqual({ low: 5, mid: 0, high: 4, midQ: 1.1 });
    expect(EQUALIZER_PRESETS.acoustic).toEqual({ low: 1, mid: 3, high: 2, midQ: 0.8 });
    expect(EQUALIZER_PRESETS.custom).toEqual({ low: 0, mid: 0, high: 0, midQ: 0.9 });
  });

  it('isEqualizerPreset 覆盖 custom 并拒绝未知值', () => {
    expect(isEqualizerPreset('custom')).toBe(true);
    expect(isEqualizerPreset('rock')).toBe(true);
    expect(isEqualizerPreset('unknown')).toBe(false);
    expect(isEqualizerPreset(undefined)).toBe(false);
  });

  it('clampGain 越界钳制、非数回退 0、结果取整', () => {
    expect(clampGain(5)).toBe(5);
    expect(clampGain(20)).toBe(12);
    expect(clampGain(-20)).toBe(-12);
    expect(clampGain(Number.NaN)).toBe(0);
    expect(clampGain(undefined)).toBe(0);
    expect(clampGain('7')).toBe(7);
    expect(clampGain(3.4)).toBe(3);
  });

  it('normalizeCustomGains 缺失字段回退 0、越界钳制', () => {
    expect(normalizeCustomGains(undefined)).toEqual(EQUALIZER_CUSTOM_DEFAULTS);
    expect(normalizeCustomGains({ low: 20, mid: -20 })).toEqual({ low: 12, mid: -12, high: 0 });
    expect(normalizeCustomGains({ low: 3, mid: -1, high: 4 })).toEqual({ low: 3, mid: -1, high: 4 });
  });

  it('applyPresetToFilters 用 customGains 覆盖三频段增益并保持 midQ 哨兵值', () => {
    const filters = fakeFilters();
    applyPresetToFilters(filters, 'custom', { low: 5, mid: -3, high: 6 });
    expect(filters.low.gain.value).toBe(5);
    expect(filters.mid.gain.value).toBe(-3);
    expect(filters.high.gain.value).toBe(6);
    expect(filters.mid.Q.value).toBe(EQUALIZER_PRESETS.custom.midQ);
  });

  it('applyPresetToFilters 无第三参仍兼容旧调用（rock）', () => {
    const filters = fakeFilters();
    applyPresetToFilters(filters, 'rock');
    expect(filters.low.gain.value).toBe(EQUALIZER_PRESETS.rock.low);
    expect(filters.high.gain.value).toBe(EQUALIZER_PRESETS.rock.high);
  });

  it('mergeSettingsWithDefaults 归一化 custom 增益并保留 custom 预设', () => {
    const merged = mergeSettingsWithDefaults(defaultSettings(), {
      equalizerPreset: 'custom',
      equalizerCustomGains: { low: 15, mid: -99, high: 2 },
    } as never);
    expect(merged.equalizerPreset).toBe('custom');
    expect(merged.equalizerCustomGains).toEqual({ low: 12, mid: -12, high: 2 });
  });

  it('mergeSettingsWithDefaults 老配置缺 custom 增益回退全 0', () => {
    const merged = mergeSettingsWithDefaults(defaultSettings(), { volume: 50 } as never);
    expect(merged.equalizerCustomGains).toEqual(EQUALIZER_CUSTOM_DEFAULTS);
    expect(merged.equalizerPreset).toBe('off');
  });

  it('增益范围常量与默认值正确', () => {
    expect(EQUALIZER_GAIN_MIN).toBe(-12);
    expect(EQUALIZER_GAIN_MAX).toBe(12);
    expect(EQUALIZER_CUSTOM_DEFAULTS).toEqual({ low: 0, mid: 0, high: 0 });
  });
});
