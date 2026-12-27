import type { ThemeToken } from '@shared/types/models';

/** 单套主题色板：MUI 用 hex，CSS 变量用 RGB 三元组（支持 Tailwind 透明度） */
export interface ThemePalette {
  /** UPGRADE5 REQ-6：明暗模式数据化，MUI 与 color-scheme 共用 */
  mode: 'light' | 'dark';
  primary: string;
  primaryDark: string;
  contrastText: string;
  bg: string;
  panel: string;
  elevated: string;
  text: string;
  muted: string;
  divider: string;
  /** CSS 变量 RGB 三元组，形式如 '18 18 18' */
  rgb: {
    bg: string;
    panel: string;
    elevated: string;
    accent: string;
    accentDark: string;
    text: string;
    muted: string;
    divider: string;
  };
}

function palette(config: Omit<ThemePalette, 'rgb'> & { rgb: ThemePalette['rgb'] }): ThemePalette {
  return config;
}

/** 6 套预设主题（深色 + 午夜 / 海洋 / 森林 / 晚霞 + UPGRADE5 淡蓝） */
export const THEME_TOKENS: Record<ThemeToken, ThemePalette> = {
  dark: palette({
    mode: 'dark',
    primary: '#4fd1c5', primaryDark: '#2c9c93', contrastText: '#121212',
    bg: '#121212', panel: '#1c1c1f', elevated: '#26262a',
    text: '#f3f4f6', muted: '#9ca3af', divider: 'rgba(255,255,255,0.08)',
    rgb: {
      bg: '18 18 18', panel: '28 28 31', elevated: '38 38 42',
      accent: '79 209 197', accentDark: '44 156 147',
      text: '243 244 246', muted: '156 163 175', divider: '255 255 255',
    },
  }),
  midnight: palette({
    mode: 'light',
    primary: '#4f46e5', primaryDark: '#4338ca', contrastText: '#ffffff',
    bg: '#eef1f8', panel: '#f7f8fc', elevated: '#ffffff',
    text: '#1e2235', muted: '#5a6178', divider: 'rgba(90,97,120,0.18)',
    rgb: {
      bg: '238 241 248', panel: '247 248 252', elevated: '255 255 255',
      accent: '79 70 248', accentDark: '67 56 202',
      text: '30 34 53', muted: '90 97 120', divider: '90 97 120',
    },
  }),
  ocean: palette({
    mode: 'light',
    primary: '#0284c7', primaryDark: '#0369a1', contrastText: '#ffffff',
    bg: '#e6f2fa', panel: '#f2f8fd', elevated: '#ffffff',
    text: '#103248', muted: '#4a6b82', divider: 'rgba(47,99,138,0.16)',
    rgb: {
      bg: '230 242 250', panel: '242 248 253', elevated: '255 255 255',
      accent: '2 132 199', accentDark: '3 105 161',
      text: '16 50 72', muted: '74 107 130', divider: '47 99 138',
    },
  }),
  forest: palette({
    mode: 'light',
    primary: '#16a34a', primaryDark: '#15803d', contrastText: '#ffffff',
    bg: '#e9f5ec', panel: '#f3faf5', elevated: '#ffffff',
    text: '#103522', muted: '#4a7059', divider: 'rgba(22,101,52,0.16)',
    rgb: {
      bg: '233 245 236', panel: '243 250 245', elevated: '255 255 255',
      accent: '22 163 74', accentDark: '21 128 61',
      text: '16 53 34', muted: '74 112 89', divider: '22 101 52',
    },
  }),
  sunset: palette({
    mode: 'dark',
    primary: '#fb923c', primaryDark: '#ea580c', contrastText: '#3b1405',
    bg: '#20120c', panel: '#332015', elevated: '#472d1d',
    text: '#fff7ed', muted: '#fdba74', divider: 'rgba(253,186,116,0.14)',
    rgb: {
      bg: '32 18 12', panel: '51 32 21', elevated: '71 45 29',
      accent: '251 146 60', accentDark: '234 88 12',
      text: '255 247 237', muted: '253 186 116', divider: '253 186 116',
    },
  }),
  // UPGRADE5 REQ-6：新增第 6 套淡蓝主题并设为默认；原有 5 套色板/标签/顺序零改动
  lightblue: palette({
    mode: 'light',
    primary: '#5aa9e6', primaryDark: '#2c7ab8', contrastText: '#ffffff',
    bg: '#eaf4ff', panel: '#f4f9ff', elevated: '#ffffff',
    text: '#1b3350', muted: '#5b7a99', divider: 'rgba(91,122,153,0.18)',
    rgb: {
      bg: '234 244 255', panel: '244 249 255', elevated: '255 255 255',
      accent: '90 169 230', accentDark: '44 122 184',
      text: '27 51 80', muted: '91 122 153', divider: '91 122 153',
    },
  }),
};

export const THEME_TOKEN_ORDER: readonly ThemeToken[] = [
  'dark', 'midnight', 'ocean', 'forest', 'sunset', 'lightblue',
];

export const THEME_LABELS: Record<ThemeToken, string> = {
  dark: '经典深色',
  midnight: '午夜蓝',
  ocean: '深海青',
  forest: '森林绿',
  sunset: '晚霞橙',
  lightblue: '淡蓝',
};

/** 旧配置中的非法 token 回退深色 */
export function normalizeThemeToken(value: unknown): ThemeToken {
  return typeof value === 'string' && value in THEME_TOKENS ? value as ThemeToken : 'dark';
}
