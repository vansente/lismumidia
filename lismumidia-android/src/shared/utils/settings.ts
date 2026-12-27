import type { Settings, SettingsPatch, ThemeToken } from '../types/models';
import { isEqualizerPreset, normalizeCustomGains } from './equalizer';

/** 合法主题 token（含 UPGRADE5 新增淡蓝）；旧配置/损坏配置回退 defaults.theme */
const THEME_TOKENS: readonly ThemeToken[] = ['dark', 'midnight', 'ocean', 'forest', 'sunset', 'lightblue'];

function normalizedString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function normalizedBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * 设置默认值的统一合并逻辑：旧版本配置文件缺少新增字段时，
 * 用默认值补齐，避免渲染层读到 undefined 导致崩溃。
 * 同时纠正非法枚举值，保证主题/音效工厂永远拿到合法 token。
 * 均衡器预设校验统一走 equalizer 的 isEqualizerPreset（覆盖新增的 custom）；
 * 自定义增益统一走 normalizeCustomGains（clamp [−12,+12]、缺失回退 0）。
 */
export function mergeSettingsWithDefaults(
  defaults: Settings,
  stored: SettingsPatch | undefined,
): Settings {
  const source = stored ?? {};
  const merged: Settings = {
    ...defaults,
    ...source,
    lyric: { ...defaults.lyric, ...(source.lyric ?? {}) },
    enabledSources: { ...defaults.enabledSources, ...(source.enabledSources ?? {}) },
    shortcuts: { ...defaults.shortcuts, ...(source.shortcuts ?? {}) },
  };
  return {
    ...merged,
    theme: THEME_TOKENS.includes(merged.theme) ? merged.theme : defaults.theme,
    equalizerPreset: isEqualizerPreset(merged.equalizerPreset)
      ? merged.equalizerPreset
      : defaults.equalizerPreset,
    equalizerCustomGains: normalizeCustomGains(merged.equalizerCustomGains),
    // UPGRADE4 REQ-8：迷你窗律动开关，老配置缺省回退默认
    miniRhythmMotionEnabled: normalizedBoolean(
      merged.miniRhythmMotionEnabled,
      defaults.miniRhythmMotionEnabled ?? true,
    ),
    backgroundImagePath: normalizedString(merged.backgroundImagePath, defaults.backgroundImagePath),
    weatherEffectsEnabled: normalizedBoolean(merged.weatherEffectsEnabled, defaults.weatherEffectsEnabled),
    autoLibraryEnabled: normalizedBoolean(merged.autoLibraryEnabled, defaults.autoLibraryEnabled),
    hideBackgroundWhenEffectsOn: normalizedBoolean(
      merged.hideBackgroundWhenEffectsOn,
      defaults.hideBackgroundWhenEffectsOn,
    ),
    musicFreeIndexUrl: normalizedString(merged.musicFreeIndexUrl, defaults.musicFreeIndexUrl),
    musicFreeEnabledPlugins: Array.isArray(merged.musicFreeEnabledPlugins)
      ? merged.musicFreeEnabledPlugins.filter((item) => typeof item === 'string')
      : defaults.musicFreeEnabledPlugins,
  };
}
