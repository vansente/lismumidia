import { useEffect, useState, type CSSProperties } from 'react';
import { weatherEffectFromCode } from '@shared/utils/weather';
import { useWeather } from '../../hooks/useWeather';
import { useSettingsStore } from '../../store/settingsStore';

const RAIN_COUNT = 18;
const SNOW_COUNT = 16;

/** 由索引生成稳定的粒子样式，避免逐帧 setState（transform/opacity 动画由 CSS 承担） */
function particleStyle(index: number, total: number): CSSProperties {
  const left = ((index * 37) % 100);
  const delay = ((index * 13) % 20) / 10;
  const duration = 1.6 + ((index % 7) / 10);
  return {
    left: `${left}%`,
    animationDelay: `${delay}s`,
    animationDuration: `${duration}s`,
    opacity: 0.35 + ((index % 5) / 10),
    '--particle-index': String(index % total),
  } as CSSProperties;
}

/**
 * 全窗口天气背景特效层：晴/雨/雪 CSS 动画，阴/雾/失败无特效。
 * 层位于背景图之上、内容之下，pointer-events:none；窗口不可见或系统要求减少动画时暂停。
 */
export default function WeatherEffects(): JSX.Element | null {
  const { weather } = useWeather();
  const enabled = useSettingsStore((state) => state.settings.weatherEffectsEnabled);
  const [visible, setVisible] = useState(() => typeof document === 'undefined'
    || document.visibilityState === 'visible');
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    const onVisibility = (): void => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (): void => setReducedMotion(query.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  const effect = weatherEffectFromCode(weather?.code ?? Number.NaN);
  if (!enabled || effect === 'none' || !visible || reducedMotion) {
    return null;
  }

  return (
    <div className="weather-effect" data-weather-effect={effect} aria-hidden="true">
      {effect === 'sunny' ? <div className="weather-sun" /> : null}
      {effect === 'rain'
        ? Array.from({ length: RAIN_COUNT }, (_, index) => (
          <span key={index} className="weather-raindrop" style={particleStyle(index, RAIN_COUNT)} />
        ))
        : null}
      {effect === 'snow'
        ? Array.from({ length: SNOW_COUNT }, (_, index) => (
          <span key={index} className="weather-snowflake" style={particleStyle(index, SNOW_COUNT)} />
        ))
        : null}
    </div>
  );
}
