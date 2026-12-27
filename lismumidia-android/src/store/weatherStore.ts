import { create } from 'zustand';
import { resolveWeatherCity, type WeatherInfo } from '@shared/utils/weather';

export const WEATHER_CACHE_KEY = 'datetime-weather-cache-v1';
export const WEATHER_REFRESH_MS = 30 * 60 * 1000;

export interface WeatherCache {
  savedAt: number;
  city: string;
  weather: WeatherInfo;
}

/** 系统时区（失败返回空串） */
export function readTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    return '';
  }
}

/** 读取 30 分钟内的天气缓存；损坏/过期返回 null */
export function readWeatherCache(): WeatherCache | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<WeatherCache>;
    const weather = parsed.weather;
    const now = Date.now();
    if (
      !weather
      || typeof weather.temperature !== 'number'
      || typeof weather.code !== 'number'
      || typeof weather.unit !== 'string'
      || typeof weather.description !== 'string'
      || typeof parsed.savedAt !== 'number'
      || parsed.savedAt > now
      || now - parsed.savedAt > WEATHER_REFRESH_MS
    ) {
      return null;
    }
    return {
      savedAt: parsed.savedAt,
      city: typeof parsed.city === 'string' ? parsed.city : '',
      weather,
    };
  } catch {
    return null;
  }
}

/** 写入天气缓存；隐私模式/配额不足时静默忽略 */
export function writeWeatherCache(cache: WeatherCache): void {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // 不影响展示
  }
}

export interface WeatherState {
  weather: WeatherInfo | null;
  city: string;
  loading: boolean;
  setWeather: (weather: WeatherInfo | null) => void;
  setCity: (city: string) => void;
  setLoading: (loading: boolean) => void;
  reset: () => void;
}

/** 天气共享 store：时间卡片与背景特效订阅同一份数据，只发一次网络请求 */
export const useWeatherStore = create<WeatherState>((set) => ({
  weather: null,
  city: resolveWeatherCity(null, readTimezone()),
  loading: false,
  setWeather: (weather) => set({ weather }),
  setCity: (city) => set({ city }),
  setLoading: (loading) => set({ loading }),
  reset: () => set({
    weather: null,
    city: resolveWeatherCity(null, readTimezone()),
    loading: false,
  }),
}));
