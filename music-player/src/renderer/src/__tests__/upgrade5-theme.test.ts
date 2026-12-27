// @vitest-environment jsdom
/**
 * UPGRADE5 T05：淡蓝主题默认、mode 数据化、立体按钮 token 化与旧主题零回归。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ThemeToken } from '@shared/types/models';
import AppearanceSettings from '../components/settings/AppearanceSettings';
import DynamicThemeProvider from '../components/layout/DynamicThemeProvider';
import { createAppTheme } from '../theme';
import { THEME_LABELS, THEME_TOKENS, THEME_TOKEN_ORDER, normalizeThemeToken } from '../themeTokens';

const root = resolve(__dirname, '../../../..');
const read = (relative: string): string => readFileSync(resolve(root, relative), 'utf8');

describe('UPGRADE5 REQ-6：淡蓝主题与明暗模式数据化', () => {
  it('第 6 套 lightblue 色板完整、mode=light，旧 5 套 mode=dark 且色板不变', () => {
    expect(THEME_TOKEN_ORDER).toHaveLength(6);
    expect(THEME_TOKEN_ORDER[THEME_TOKEN_ORDER.length - 1]).toBe('lightblue');
    expect(THEME_LABELS.lightblue).toBe('淡蓝');
    expect(Object.keys(THEME_TOKENS.lightblue.rgb).sort()).toEqual(Object.keys(THEME_TOKENS.dark.rgb).sort());
    expect(THEME_TOKENS.lightblue.mode).toBe('light');
    expect(THEME_TOKENS.lightblue.bg).toBe('#eaf4ff');
    expect(THEME_TOKENS.lightblue.primary).toBe('#5aa9e6');
    expect(THEME_TOKENS.lightblue.text).toBe('#1b3350');
    for (const token of ['dark', 'midnight', 'ocean', 'forest', 'sunset'] as ThemeToken[]) {
      expect(THEME_TOKENS[token].mode).toBe('dark');
      expect(createAppTheme(token).palette.mode).toBe('dark');
    }
  });

  it('MUI 主题模式跟随色板，非法 token 回退 dark 但合法 lightblue 可正常创建', () => {
    expect(createAppTheme('lightblue').palette.mode).toBe('light');
    expect(createAppTheme('lightblue').palette.primary.main).toBe(THEME_TOKENS.lightblue.primary);
    expect(normalizeThemeToken('lightblue')).toBe('lightblue');
    expect(normalizeThemeToken('bogus')).toBe('dark');
  });

  it('首帧 CSS 与 DynamicThemeProvider 同步淡蓝与 color-scheme', () => {
    const css = read('src/renderer/src/index.css');
    expect(css).toContain('color-scheme: light');
    expect(css).toContain('--app-bg: 234 244 255');
    expect(css).toContain('--app-accent: 90 169 230');
    const provider = read('src/renderer/src/components/layout/DynamicThemeProvider.tsx');
    expect(provider).toContain('root.style.colorScheme = THEME_TOKENS[token].mode');
    expect(DynamicThemeProvider).toBeTypeOf('function');
  });

  it('立体按钮阴影/高光全部 token 化，不硬编码主题色', () => {
    const theme = read('src/renderer/src/theme.ts');
    expect(theme).toContain('mode: palette.mode');
    expect(theme).toContain('MuiButton');
    expect(theme).toContain('MuiIconButton');
    expect(theme).toContain('rgb(var(--app-accent-dark) / 0.55)');
    expect(theme).toContain('rgb(var(--app-accent) / 0.28)');
    expect(theme).toContain('pointerEvents: \'none\'');
    expect(theme).toContain('translateY(2px)');
    // 不得出现固定色值的阴影/高光（白色光照 rgba(255,255,255,…) 允许）
    expect(theme).not.toMatch(/boxShadow:\s*['"][^'"]*#[0-9a-fA-F]{3,8}/);
    expect(theme).not.toMatch(/background:\s*['"]rgba\(90,\s*169/);
  });

  it('外观设置色卡文字走 token，6 张色卡全部可见', () => {
    const source = read('src/renderer/src/components/settings/AppearanceSettings.tsx');
    expect(source).not.toContain('text-white');
    expect(source).toContain('color: THEME_TOKENS[token].text');
    render(createElement(AppearanceSettings));
    for (const token of THEME_TOKEN_ORDER) {
      expect(screen.getByLabelText(THEME_LABELS[token])).toBeTruthy();
    }
    cleanup();
  });
});

describe('UPGRADE5 交付回归清单', () => {
  afterEach(() => cleanup());

  it('全部 6 项升级的关键契约文件均存在', () => {
    const files = [
      'src/shared/utils/audioLevel.ts',
      'build/icon.ico',
      'src/renderer/src/components/player/PlayerBar.tsx',
      'src/renderer/src/utils/searchUtils.ts',
      'src/main/sources/QQSource.ts',
      'src/renderer/src/themeTokens.ts',
    ];
    for (const file of files) {
      expect(read(file).length, `${file} 为空`).toBeGreaterThan(0);
    }
  });
});
