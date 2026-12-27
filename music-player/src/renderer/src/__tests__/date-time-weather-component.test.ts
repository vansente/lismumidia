// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import DateTimeWeather from '../components/common/DateTimeWeather';

/**
 * DateTimeWeather 组件级回归：验证 30 分钟缓存的读取/失效、外部接口异常时的
 * 静默降级（不弹窗、不抛未捕获异常）以及卸载时的定时器/请求清理。
 */
const CACHE_KEY = 'datetime-weather-cache-v1';

function jsonResponse(payload: unknown): Response {
  return { ok: true, status: 200, json: async () => payload } as unknown as Response;
}

function nonJsonResponse(): Response {
  return {
    ok: true,
    status: 200,
    json: async () => { throw new SyntaxError('Unexpected token <'); },
  } as unknown as Response;
}

const geo = { city: '广州', latitude: 23.13, longitude: 113.26 };
const forecast = {
  current: { time: '2026-01-02T09:00', temperature_2m: 26.4, weather_code: 1 },
  current_units: { temperature_2m: '°C' },
};

function routeFetch(url: string): Response {
  if (url.includes('ipapi.co') || url.includes('ipwho.is')) return jsonResponse(geo);
  if (url.includes('open-meteo')) return jsonResponse(forecast);
  return jsonResponse({});
}

describe('DateTimeWeather - 组件级缓存与降级', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('有效缓存：直接显示缓存天气与城市，不发起网络请求', () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      savedAt: Date.now(),
      city: '深圳',
      weather: { temperature: 25, unit: '°C', code: 0, description: '晴' },
    }));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(createElement(DateTimeWeather));

    expect(screen.getByText('25°C')).toBeTruthy();
    expect(screen.getByText('晴')).toBeTruthy();
    expect(screen.getByText('深圳')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('缓存损坏：静默重新请求，接口全失败仍显示占位不抛异常', async () => {
    localStorage.setItem(CACHE_KEY, '{broken-json');
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);

    render(createElement(DateTimeWeather));

    // ipapi.co 失败后切换 ipwho.is，两者都失败后停止
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText('天气暂不可用')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2); // 未继续请求 open-meteo
  });

  it('缓存过期：重新定位并回填缓存', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      savedAt: Date.now() - (31 * 60 * 1000),
      city: '过期城市',
      weather: { temperature: 1, unit: '°C', code: 3, description: '阴' },
    }));
    const fetchMock = vi.fn(async (url: string) => routeFetch(url));
    vi.stubGlobal('fetch', fetchMock);

    render(createElement(DateTimeWeather));

    expect(await screen.findByText('26°C')).toBeTruthy();
    expect(screen.getByText('广州')).toBeTruthy();
    await waitFor(() => {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as { city: string };
      expect(cached.city).toBe('广州');
    });
  });

  it('IP 定位返回非 JSON：两个来源都静默降级', async () => {
    const fetchMock = vi.fn(async () => nonJsonResponse());
    vi.stubGlobal('fetch', fetchMock);

    render(createElement(DateTimeWeather));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText('天气暂不可用')).toBeTruthy();
  });

  it('open-meteo 返回空 data：不显示温度，但仍保留定位城市', async () => {
    const fetchMock = vi.fn(async (url: string) => (
      url.includes('ipapi.co')
        ? jsonResponse({ ...geo, city: '杭州' })
        : jsonResponse({ data: [] })
    ));
    vi.stubGlobal('fetch', fetchMock);

    render(createElement(DateTimeWeather));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText('杭州')).toBeTruthy();
    expect(screen.getByText('天气暂不可用')).toBeTruthy();
  });

  it('卸载时清理两个定时器并中止未完成的请求', async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
    // 模拟挂在空中的请求：收到 abort 后才 reject，避免残留 6 秒超时定时器
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));
    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = render(createElement(DateTimeWeather));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    unmount();

    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThanOrEqual(2); // 时钟 + 天气刷新
    expect(abortSpy).toHaveBeenCalled();
  });
});
