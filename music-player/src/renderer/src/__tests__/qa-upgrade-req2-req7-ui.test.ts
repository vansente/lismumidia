// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '@shared/types/models';
import WeatherEffects from '../components/common/WeatherEffects';
import DynamicThemeProvider from '../components/layout/DynamicThemeProvider';
import { useSettingsStore } from '../store/settingsStore';
import { defaultSettings } from '../utils/defaultSettings';
import { THEME_TOKENS } from '../themeTokens';

/** QA 补充：REQ-2 主题/背景分层与歌词窗隔离；REQ-7 天气特效渲染与降级 */

const weatherMock = vi.hoisted(() => ({ weather: null as { code: number } | null }));

vi.mock('../hooks/useWeather', () => ({
  useWeather: () => ({ weather: weatherMock.weather, city: '测试城市', loading: false }),
}));

function setSettings(patch: Partial<Settings>): void {
  useSettingsStore.setState({ settings: { ...defaultSettings(), ...patch } });
}

describe('QA 补充 REQ-2 - 动态主题与背景层', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
    document.documentElement.removeAttribute('style');
    weatherMock.weather = null;
    setSettings({});
  });

  afterEach(() => {
    cleanup();
    window.history.pushState({}, '', '/');
  });

  it('AC-2.1 切换主题 token 写入 CSS 变量，且渲染背景/遮罩分层', () => {
    setSettings({ theme: 'ocean' });
    const { container } = render(createElement(DynamicThemeProvider, null, createElement('div', { id: 'main-view' })));

    expect(document.documentElement.style.getPropertyValue('--app-bg')).toBe(THEME_TOKENS.ocean.rgb.bg);
    expect(document.documentElement.style.getPropertyValue('--app-accent')).toBe(THEME_TOKENS.ocean.rgb.accent);
    expect(container.querySelector('.app-backdrop')).toBeTruthy();
    expect(container.querySelector('.app-mask')).toBeTruthy();
    expect(container.querySelector('#main-view')).toBeTruthy();
  });

  it('AC-2.3 桌面歌词窗不跟随换肤、不渲染背景/特效层', () => {
    window.history.pushState({}, '', '/?window=lyric');
    setSettings({ theme: 'sunset' });
    const { container } = render(createElement(DynamicThemeProvider, null, createElement('div', { id: 'lyric-view' })));

    expect(document.documentElement.style.getPropertyValue('--app-bg')).toBe('');
    expect(container.querySelector('.app-backdrop')).toBeNull();
    expect(container.querySelector('.app-effects')).toBeNull();
    expect(container.querySelector('#lyric-view')).toBeTruthy();
  });

  it('迷你窗跟随主题色变量但不渲染背景/特效层', () => {
    window.history.pushState({}, '', '/?window=mini');
    setSettings({ theme: 'forest' });
    const { container } = render(createElement(DynamicThemeProvider, null, createElement('div', { id: 'mini-view' })));

    expect(document.documentElement.style.getPropertyValue('--app-bg')).toBe(THEME_TOKENS.forest.rgb.bg);
    expect(container.querySelector('.app-backdrop')).toBeNull();
    expect(container.querySelector('#mini-view')).toBeTruthy();
  });

  it('AC-2.2 合法扩展名生成 file:// 背景，缺失或非法扩展名回退纯色不崩溃', () => {
    setSettings({ backgroundImagePath: 'D:\\图片\\bg.png' });
    const first = render(createElement(DynamicThemeProvider));
    const background = first.container.querySelector('.app-background') as HTMLElement;
    expect(background.style.backgroundImage).toContain('file:///D:/');
    first.unmount();

    setSettings({ backgroundImagePath: 'D:\\图片\\损坏.txt' });
    const second = render(createElement(DynamicThemeProvider));
    const fallback = second.container.querySelector('.app-background') as HTMLElement;
    expect(fallback.style.backgroundImage).toBe('');
  });
});

describe('QA 补充 REQ-7 - 天气特效渲染与降级', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    weatherMock.weather = null;
    setSettings({ weatherEffectsEnabled: true, hideBackgroundWhenEffectsOn: false });
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
  });

  it('AC-7.1 开关关闭时不渲染任何特效节点', () => {
    weatherMock.weather = { code: 0 };
    setSettings({ weatherEffectsEnabled: false });
    const { container } = render(createElement(WeatherEffects));
    expect(container.querySelector('.weather-effect')).toBeNull();
  });

  it('AC-7.2 晴 / 雨 / 雪分别渲染对应特效节点', () => {
    weatherMock.weather = { code: 0 };
    const sunny = render(createElement(WeatherEffects));
    expect(sunny.container.querySelector('[data-weather-effect="sunny"] .weather-sun')).toBeTruthy();
    sunny.unmount();

    weatherMock.weather = { code: 63 };
    const rain = render(createElement(WeatherEffects));
    expect(rain.container.querySelectorAll('.weather-raindrop')).toHaveLength(18);
    rain.unmount();

    weatherMock.weather = { code: 75 };
    const snow = render(createElement(WeatherEffects));
    expect(snow.container.querySelectorAll('.weather-snowflake')).toHaveLength(16);
  });

  it('AC-7.2/7.3 阴天与天气获取失败（weather=null）均无特效', () => {
    weatherMock.weather = { code: 3 };
    const overcast = render(createElement(WeatherEffects));
    expect(overcast.container.querySelector('.weather-effect')).toBeNull();

    weatherMock.weather = null;
    const failed = render(createElement(WeatherEffects));
    expect(failed.container.querySelector('.weather-effect')).toBeNull();
  });

  it('AC-7.4 系统要求减少动画时不渲染特效节点', () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    weatherMock.weather = { code: 0 };

    const { container } = render(createElement(WeatherEffects));
    expect(container.querySelector('.weather-effect')).toBeNull();
  });

  it('Q-8 互斥开关开启时隐藏背景图，特效层仍在背景图之上', () => {
    weatherMock.weather = { code: 0 };
    setSettings({
      backgroundImagePath: 'D:\\bg.png',
      hideBackgroundWhenEffectsOn: true,
      weatherEffectsEnabled: true,
    });
    const { container } = render(createElement(DynamicThemeProvider));
    expect((container.querySelector('.app-background') as HTMLElement).style.backgroundImage).toBe('');
    expect(container.querySelector('.weather-effect')).toBeTruthy();
  });
});
