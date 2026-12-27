import { useEffect } from 'react';
import {
  parseIpLocation,
  parseWeather,
  resolveWeatherCity,
  type GeoLocation,
} from '@shared/utils/weather';
import {
  readTimezone,
  readWeatherCache,
  useWeatherStore,
  WEATHER_REFRESH_MS,
  writeWeatherCache,
} from '../store/weatherStore';

const REQUEST_TIMEOUT_MS = 6000;

/** 共享请求生命周期：多个订阅者只启动一次轮询，最后一个卸载时彻底清理 */
let subscribers = 0;
let stopSync: (() => void) | null = null;

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return await response.json() as unknown;
}

/**
 * 启动天气同步：30 分钟缓存 → IP 定位（两个免费来源）→ open-meteo。
 * 任何失败都静默降级为「天气暂不可用」，不弹错、不阻塞界面。
 */
function startWeatherSync(): () => void {
  let cancelled = false;
  const controllers = new Set<AbortController>();
  const store = useWeatherStore;

  const timedFetch = async (url: string): Promise<unknown> => {
    const controller = new AbortController();
    controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetchJson(url, controller.signal);
    } finally {
      clearTimeout(timer);
      controllers.delete(controller);
    }
  };

  const load = async (): Promise<void> => {
    store.getState().setLoading(true);
    const cached = readWeatherCache();
    if (cached) {
      if (!cancelled) {
        store.getState().setCity(cached.city || resolveWeatherCity(null, readTimezone()));
        store.getState().setWeather(cached.weather);
        store.getState().setLoading(false);
      }
      return;
    }

    const timezone = readTimezone();
    let location: GeoLocation | null = null;
    try {
      location = parseIpLocation(await timedFetch('https://ipapi.co/json/'));
    } catch {
      // 免费服务限流或断网时静默切换下一个来源
    }
    if (!location && !cancelled) {
      try {
        location = parseIpLocation(await timedFetch('https://ipwho.is/'));
      } catch {
        // 继续走系统时区兜底
      }
    }

    const displayCity = resolveWeatherCity(location, timezone);
    if (cancelled) {
      return;
    }
    store.getState().setCity(displayCity);
    if (!location) {
      store.getState().setWeather(null);
      store.getState().setLoading(false);
      return;
    }

    try {
      const latitude = encodeURIComponent(String(location.latitude));
      const longitude = encodeURIComponent(String(location.longitude));
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}`
        + '&current=temperature_2m,weather_code&timezone=auto';
      const parsed = parseWeather(await timedFetch(url));
      if (!cancelled) {
        store.getState().setWeather(parsed);
        if (parsed) {
          writeWeatherCache({ savedAt: Date.now(), city: displayCity, weather: parsed });
        }
      }
    } catch {
      if (!cancelled) {
        store.getState().setWeather(null);
      }
    } finally {
      if (!cancelled) {
        store.getState().setLoading(false);
      }
    }
  };

  void load();
  const refreshTimer = setInterval(() => { void load(); }, WEATHER_REFRESH_MS);

  return () => {
    cancelled = true;
    clearInterval(refreshTimer);
    controllers.forEach((controller) => controller.abort());
    controllers.clear();
    store.getState().reset();
  };
}

/** 订阅共享天气状态：首次挂载启动请求，最后一处卸载停止轮询并清理定时器 */
export function useWeather(): {
  weather: ReturnType<typeof useWeatherStore.getState>['weather'];
  city: string;
  loading: boolean;
} {
  const weather = useWeatherStore((state) => state.weather);
  const city = useWeatherStore((state) => state.city);
  const loading = useWeatherStore((state) => state.loading);

  useEffect(() => {
    subscribers += 1;
    if (subscribers === 1) {
      stopSync = startWeatherSync();
    }
    return () => {
      subscribers -= 1;
      if (subscribers === 0 && stopSync) {
        stopSync();
        stopSync = null;
      }
    };
  }, []);

  return { weather, city, loading };
}
