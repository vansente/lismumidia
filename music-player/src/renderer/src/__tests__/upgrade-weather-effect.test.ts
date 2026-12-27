import { describe, expect, it } from 'vitest';
import { weatherEffectFromCode } from '@shared/utils/weather';

describe('升级 REQ-7 - WMO code → 天气特效', () => {
  it('晴 0/1/2 映射 sunny', () => {
    for (const code of [0, 1, 2]) {
      expect(weatherEffectFromCode(code)).toBe('sunny');
    }
  });

  it('雨（含阵雨/雷雨）映射 rain', () => {
    for (const code of [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]) {
      expect(weatherEffectFromCode(code)).toBe('rain');
    }
  });

  it('雪映射 snow', () => {
    for (const code of [71, 73, 75, 77, 85, 86]) {
      expect(weatherEffectFromCode(code)).toBe('snow');
    }
  });

  it('阴/雾/未知 code 映射 none', () => {
    for (const code of [3, 45, 48, 58, 70, 78, 87, 94, 100, -1]) {
      expect(weatherEffectFromCode(code)).toBe('none');
    }
  });

  it('非法值（NaN/Infinity/非数字/字符串）一律 none', () => {
    expect(weatherEffectFromCode(Number.NaN)).toBe('none');
    expect(weatherEffectFromCode(Number.POSITIVE_INFINITY)).toBe('none');
    expect(weatherEffectFromCode('0' as never)).toBe('none');
    expect(weatherEffectFromCode(null as never)).toBe('none');
    expect(weatherEffectFromCode(undefined as never)).toBe('none');
  });
});
