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
    mode: 'dark',
    primary: '#818cf8', primaryDark: '#4f46e5', contrastText: '#ffffff',
    bg: '#0b1020', panel: '#151c33', elevated: '#1f2945',
    text: '#eef2ff', muted: '#a5b4fc', divider: 'rgba(199,210,254,0.12)',
    rgb: {
      bg: '11 16 32', panel: '21 28 51', elevated: '31 41 69',
      accent: '129 140 248', accentDark: '79 70 229',
      text: '238 242 255', muted: '165 180 252', divider: '199 210 254',
    },
  }),
  ocean: palette({
    mode: 'dark',
    primary: '#38bdf8', primaryDark: '#0284c7', contrastText: '#082f49',
    bg: '#081826', panel: '#102b3c', elevated: '#194055',
    text: '#e0f2fe', muted: '#7dd3fc', divider: 'rgba(125,211,252,0.14)',
    rgb: {
      bg: '8 24 38', panel: '16 43 60', elevated: '25 64 85',
      accent: '56 189 248', accentDark: '2 132 199',
      text: '224 242 254', muted: '125 211 252', divider: '125 211 252',
    },
  }),
  forest: palette({
    mode: 'dark',
    primary: '#4ade80', primaryDark: '#16a34a', contrastText: '#052e16',
    bg: '#0b1a12', panel: '#14291c', elevated: '#1d3a28',
    text: '#e7f8ed', muted: '#86efac', divider: 'rgba(134,239,172,0.13)',
    rgb: {
      bg: '11 26 18', panel: '20 41 28', elevated: '29 58 40',
      accent: '74 222 128', accentDark: '22 163 74',
      text: '231 248 237', muted: '134 239 172', divider: '134 239 172',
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
