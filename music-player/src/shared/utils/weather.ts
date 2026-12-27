import type { WeatherEffect } from '../types/models';

/** IP 定位解析结果（同时兼容 ipapi.co 与 ipwho.is 字段） */
export interface GeoLocation {
  city: string;
  latitude: number;
  longitude: number;
}

/** open-meteo 当前天气解析结果 */
export interface WeatherInfo {
  temperature: number;
  unit: string;
  code: number;
  description: string;
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

/** 常用 IANA 时区 → 中文城市名，仅用于 IP 定位失败时的粗略兜底 */
const TIMEZONE_CITIES: Record<string, string> = {
  'Asia/Shanghai': '上海',
  'Asia/Chongqing': '重庆',
  'Asia/Hong_Kong': '香港',
  'Asia/Macau': '澳门',
  'Asia/Taipei': '台北',
  'Asia/Tokyo': '东京',
  'Asia/Seoul': '首尔',
  'Asia/Singapore': '新加坡',
  'Asia/Bangkok': '曼谷',
  'Asia/Kolkata': '新德里',
  'Asia/Dubai': '迪拜',
  'Europe/London': '伦敦',
  'Europe/Paris': '巴黎',
  'Europe/Berlin': '柏林',
  'Europe/Moscow': '莫斯科',
  'America/New_York': '纽约',
  'America/Los_Angeles': '洛杉矶',
  'America/Chicago': '芝加哥',
  'Australia/Sydney': '悉尼',
  UTC: 'UTC',
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 24 小时制「时:分:秒」 */
export function formatClock(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return '--:--:--';
  }
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 中文日期「yyyy年M月D日」 */
export function formatChineseDate(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return '日期未知';
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 中文星期 */
export function formatWeekday(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return '星期未知';
  }
  return WEEKDAYS[date.getDay()] ?? '星期未知';
}

/** WMO weather code → 中文天气状况 */
export function describeWeatherCode(code: number): string {
  if (!Number.isFinite(code)) {
    return '未知天气';
  }
  if (code === 0) return '晴';
  if (code === 1) return '大部晴朗';
  if (code === 2) return '局部多云';
  if (code === 3) return '阴';
  if (code === 45 || code === 48) return '雾';
  if (code === 51 || code === 53 || code === 55) return '毛毛雨';
  if (code === 56 || code === 57) return '冻毛毛雨';
  if (code === 61) return '小雨';
  if (code === 63) return '中雨';
  if (code === 65) return '大雨';
  if (code === 66 || code === 67) return '冻雨';
  if (code === 71) return '小雪';
  if (code === 73) return '中雪';
  if (code === 75) return '大雪';
  if (code === 77) return '米雪';
  if (code === 80) return '阵雨';
  if (code === 81) return '强阵雨';
  if (code === 82) return '暴雨';
  if (code === 85) return '阵雪';
  if (code === 86) return '强阵雪';
  if (code === 95) return '雷阵雨';
  if (code === 96 || code === 99) return '雷暴伴冰雹';
  return '未知天气';
}

/**
 * WMO 天气码 → 背景特效类型（纯函数，供设置卡片与特效层共用）。
 * 晴 0/1/2；雨 51-57/61-67/80-82/95-99；雪 71-77/85-86；其余无特效。
 * 非法/非有限数值一律返回 none，保证天气接口异常时优雅降级。
 */
export function weatherEffectFromCode(code: number): WeatherEffect {
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    return 'none';
  }
  if (code === 0 || code === 1 || code === 2) {
    return 'sunny';
  }
  if ((code >= 51 && code <= 57)
    || (code >= 61 && code <= 67)
    || (code >= 80 && code <= 82)
    || (code >= 95 && code <= 99)) {
    return 'rain';
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return 'snow';
  }
  return 'none';
}

/** 解析 IP 定位响应；任意字段缺失或经纬度非法时返回 null */
export function parseIpLocation(raw: unknown): GeoLocation | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const data = raw as Record<string, unknown>;
  if (data.success === false || data.error != null) {
    return null;
  }
  const latitude = Number(data.latitude);
  const longitude = Number(data.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return null;
  }
  const city = typeof data.city === 'string' ? data.city.trim() : '';
  return { city, latitude, longitude };
}

/** 解析 open-meteo forecast 响应；字段缺失或数值非法时返回 null */
export function parseWeather(raw: unknown): WeatherInfo | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const data = raw as Record<string, unknown>;
  const current = data.current as Record<string, unknown> | undefined;
  if (!current || typeof current !== 'object') {
    return null;
  }
  const temperature = Number(current.temperature_2m);
  const code = Number(current.weather_code);
  if (!Number.isFinite(temperature) || !Number.isFinite(code)) {
    return null;
  }
  const units = data.current_units as Record<string, unknown> | undefined;
  const rawUnit = units?.temperature_2m;
  const unit = typeof rawUnit === 'string' && rawUnit.trim() ? rawUnit : '°C';
  return {
    temperature: Math.round(temperature),
    unit,
    code,
    description: describeWeatherCode(code),
  };
}

/** 系统时区 → 城市名；未知时区返回 null，由调用方显示占位 */
export function cityFromTimezone(timezone: string): string | null {
  if (!timezone) {
    return null;
  }
  return TIMEZONE_CITIES[timezone] ?? null;
}

/** 城市显示优先级：定位城市 → 系统时区推断 → 占位 */
export function resolveWeatherCity(location: GeoLocation | null, timezone: string): string {
  if (location?.city) {
    return location.city;
  }
  return cityFromTimezone(timezone) ?? '位置未知';
}
