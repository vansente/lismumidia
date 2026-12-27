import { describe, expect, it } from 'vitest';
import {
  cityFromTimezone,
  describeWeatherCode,
  formatChineseDate,
  formatClock,
  formatWeekday,
  parseIpLocation,
  parseWeather,
  resolveWeatherCity,
} from '@shared/utils/weather';

describe('时间与天气 - 时间格式化', () => {
  it('输出中文日期、星期与 24 小时制时分秒', () => {
    const date = new Date(2026, 0, 2, 9, 5, 7);
    expect(formatClock(date)).toBe('09:05:07');
    expect(formatChineseDate(date)).toBe('2026年1月2日');
    expect(formatWeekday(date)).toBe('星期五');
  });

  it('午夜补齐前导零', () => {
    expect(formatClock(new Date(2026, 5, 1, 0, 0, 0))).toBe('00:00:00');
  });

  it('无效日期显示占位而不是抛错', () => {
    const invalid = new Date('invalid');
    expect(formatClock(invalid)).toBe('--:--:--');
    expect(formatChineseDate(invalid)).toBe('日期未知');
    expect(formatWeekday(invalid)).toBe('星期未知');
  });
});

describe('时间与天气 - IP 定位解析', () => {
  it('解析 ipapi.co / ipwho.is 的经纬度与城市', () => {
    expect(parseIpLocation({ city: '深圳', latitude: 22.5431, longitude: 114.0579 }))
      .toEqual({ city: '深圳', latitude: 22.5431, longitude: 114.0579 });
    expect(parseIpLocation({ success: true, city: '广州', latitude: '23.13', longitude: '113.26' }))
      .toEqual({ city: '广州', latitude: 23.13, longitude: 113.26 });
  });

  it('失败响应、缺失字段与非法经纬度均返回 null', () => {
    expect(parseIpLocation(null)).toBeNull();
    expect(parseIpLocation('error')).toBeNull();
    expect(parseIpLocation({ success: false, message: 'rate limited' })).toBeNull();
    expect(parseIpLocation({ error: true })).toBeNull();
    expect(parseIpLocation({ city: 'X', latitude: 'abc', longitude: 1 })).toBeNull();
    expect(parseIpLocation({ city: 'X', latitude: 91, longitude: 1 })).toBeNull();
    expect(parseIpLocation({ city: 'X', latitude: 1, longitude: 181 })).toBeNull();
  });

  it('城市字段缺失时保留空字符串，由时区兜底', () => {
    expect(parseIpLocation({ latitude: 39.9, longitude: 116.4 }))
      .toEqual({ city: '', latitude: 39.9, longitude: 116.4 });
  });
});

describe('时间与天气 - open-meteo 天气解析', () => {
  it('正常响应：温度取整、单位与中文天气状况', () => {
    const raw = {
      current: { time: '2026-01-02T09:00', temperature_2m: 21.7, weather_code: 2 },
      current_units: { temperature_2m: '°C' },
    };
    expect(parseWeather(raw)).toEqual({
      temperature: 22,
      unit: '°C',
      code: 2,
      description: '局部多云',
    });
  });

  it('缺少单位时默认摄氏度，未提供 current_units 也可解析', () => {
    const parsed = parseWeather({ current: { temperature_2m: 5, weather_code: 71 } });
    expect(parsed?.unit).toBe('°C');
    expect(parsed?.description).toBe('小雪');
  });

  it('失败响应与字段缺失返回 null', () => {
    expect(parseWeather(null)).toBeNull();
    expect(parseWeather({})).toBeNull();
    expect(parseWeather({ current: null })).toBeNull();
    expect(parseWeather({ current: {} })).toBeNull();
    expect(parseWeather({ current: { temperature_2m: 'N/A', weather_code: 0 } })).toBeNull();
    expect(parseWeather({ current: { temperature_2m: 20, weather_code: undefined } })).toBeNull();
  });

  it('未知天气码有兜底描述', () => {
    expect(describeWeatherCode(0)).toBe('晴');
    expect(describeWeatherCode(95)).toBe('雷阵雨');
    expect(describeWeatherCode(999)).toBe('未知天气');
    expect(describeWeatherCode(Number.NaN)).toBe('未知天气');
    expect(describeWeatherCode(Number.POSITIVE_INFINITY)).toBe('未知天气');
  });

  it('WMO 边界码映射正确', () => {
    expect(describeWeatherCode(48)).toBe('雾');
    expect(describeWeatherCode(56)).toBe('冻毛毛雨');
    expect(describeWeatherCode(67)).toBe('冻雨');
    expect(describeWeatherCode(86)).toBe('强阵雪');
    expect(describeWeatherCode(99)).toBe('雷暴伴冰雹');
    expect(describeWeatherCode(-1)).toBe('未知天气');
  });

  it('current 非对象或城市空白时安全降级', () => {
    expect(parseWeather({ current: 'x' })).toBeNull();
    expect(parseIpLocation({ city: '   ', latitude: 1, longitude: 2 })?.city).toBe('');
  });
});

describe('时间与天气 - 降级逻辑', () => {
  it('系统时区推断常见城市，未知时区返回 null', () => {
    expect(cityFromTimezone('Asia/Shanghai')).toBe('上海');
    expect(cityFromTimezone('America/New_York')).toBe('纽约');
    expect(cityFromTimezone('Unknown/Zone')).toBeNull();
    expect(cityFromTimezone('')).toBeNull();
  });

  it('城市优先级：定位城市 → 时区城市 → 占位', () => {
    const location = { city: '广州', latitude: 23.13, longitude: 113.26 };
    expect(resolveWeatherCity(location, 'Asia/Shanghai')).toBe('广州');
    expect(resolveWeatherCity({ ...location, city: '' }, 'Asia/Shanghai')).toBe('上海');
    expect(resolveWeatherCity(null, 'Asia/Tokyo')).toBe('东京');
    expect(resolveWeatherCity(null, 'Unknown/Zone')).toBe('位置未知');
  });
});
