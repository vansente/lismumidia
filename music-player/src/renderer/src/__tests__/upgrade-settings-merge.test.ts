import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { defaultSettings } from '../utils/defaultSettings';
import { createAppTheme } from '../theme';
import { THEME_TOKENS, THEME_TOKEN_ORDER } from '../themeTokens';

const root = process.cwd();

describe('升级 REQ-2/7 - 设置默认值与迁移', () => {
  it('新字段默认值符合最终裁决（天气特效默认开启）', () => {
    const defaults = defaultSettings();
    expect(defaults.theme).toBe('lightblue');
    expect(defaults.backgroundImagePath).toBe('');
    expect(defaults.weatherEffectsEnabled).toBe(true);
    expect(defaults.equalizerPreset).toBe('off');
    expect(defaults.autoLibraryEnabled).toBe(true);
    expect(defaults.hideBackgroundWhenEffectsOn).toBe(false);
  });

  it('旧配置缺字段时平滑迁移，显式关闭天气特效仍然生效', () => {
    const merged = mergeSettingsWithDefaults(defaultSettings(), {
      volume: 33,
      weatherEffectsEnabled: false,
      theme: 'ocean',
    } as never);
    expect(merged.volume).toBe(33);
    expect(merged.weatherEffectsEnabled).toBe(false);
    expect(merged.theme).toBe('ocean');
    expect(merged.equalizerPreset).toBe('off');
    expect(merged.autoLibraryEnabled).toBe(true);
  });

  it('非法主题/音效值回退默认值，不产生 undefined', () => {
    const merged = mergeSettingsWithDefaults(defaultSettings(), {
      theme: 'unknown',
      equalizerPreset: 'unknown',
      backgroundImagePath: 123,
    } as never);
    expect(merged.theme).toBe('lightblue');
    expect(merged.equalizerPreset).toBe('off');
    expect(merged.backgroundImagePath).toBe('');
  });

  it('主进程 SettingsService.getDefault 同步默认开启天气特效', () => {
    const source = readFileSync(resolve(root, 'src/main/services/SettingsService.ts'), 'utf8');
    expect(source).toContain('weatherEffectsEnabled: true');
    expect(source).toContain('equalizerPreset: \'off\'');
  });

  it('6 套主题 token 齐全，主题工厂产出对应 MUI 主色', () => {
    expect(THEME_TOKEN_ORDER).toEqual(['dark', 'midnight', 'ocean', 'forest', 'sunset', 'lightblue']);
    for (const token of THEME_TOKEN_ORDER) {
      expect(createAppTheme(token).palette.primary.main).toBe(THEME_TOKENS[token].primary);
    }
  });
});
