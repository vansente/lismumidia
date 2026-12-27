import { createTheme, type Theme } from '@mui/material/styles';
import type { ThemeToken } from '@shared/types/models';
import { THEME_TOKENS, normalizeThemeToken } from './themeTokens';

/**
 * 主题工厂：6 套 token → MUI Theme。
 * CSS 变量由 DynamicThemeProvider 同步写入，Tailwind 色板引用同名变量。
 * UPGRADE5 REQ-6：明暗模式取 palette.mode；立体按钮阴影/高光一律走
 * rgb(var(--app-*)) token，随主题切换自动适配，组件源码无硬编码主题色。
 */
export function createAppTheme(token: ThemeToken): Theme {
  const safeToken = normalizeThemeToken(token);
  const palette = THEME_TOKENS[safeToken];
  return createTheme({
    palette: {
      mode: palette.mode,
      primary: {
        main: palette.primary,
        dark: palette.primaryDark,
        contrastText: palette.contrastText,
      },
      background: { default: palette.bg, paper: palette.panel },
      text: { primary: palette.text, secondary: palette.muted },
      divider: palette.divider,
    },
    typography: {
      fontFamily: '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
      button: { textTransform: 'none' },
    },
    shape: { borderRadius: 8 },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: { backgroundColor: palette.bg, overflow: 'hidden' },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            position: 'relative',
            overflow: 'hidden',
            transition: 'transform 120ms ease, box-shadow 120ms ease',
            // 顶部高光：白色光照效果（非主题色），始终跟随按钮圆角且不拦截点击
            '&::before': {
              content: '""',
              position: 'absolute',
              inset: 0,
              borderRadius: 'inherit',
              pointerEvents: 'none',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 55%)',
            },
          },
          contained: {
            boxShadow: '0 2px 0 rgb(var(--app-accent-dark) / 0.55), 0 5px 14px rgb(var(--app-accent) / 0.28)',
            '&:active': {
              transform: 'translateY(2px)',
              boxShadow: '0 0 0 rgb(var(--app-accent-dark) / 0.45), 0 2px 6px rgb(var(--app-accent) / 0.22)',
            },
          },
          outlined: {
            boxShadow: '0 1px 0 rgb(var(--app-divider) / 0.45), 0 3px 8px rgb(var(--app-accent) / 0.10)',
            '&:active': {
              transform: 'translateY(1px)',
              boxShadow: '0 1px 2px rgb(var(--app-divider) / 0.35)',
            },
          },
          text: {
            boxShadow: '0 1px 4px rgb(var(--app-accent) / 0.08)',
            '&:active': { transform: 'translateY(1px)' },
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            position: 'relative',
            overflow: 'hidden',
            boxShadow: '0 1px 2px rgb(var(--app-divider) / 0.35)',
            transition: 'transform 120ms ease, box-shadow 120ms ease',
            '&::before': {
              content: '""',
              position: 'absolute',
              inset: 0,
              borderRadius: 'inherit',
              pointerEvents: 'none',
              background: 'linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 60%)',
            },
            '&:active': {
              transform: 'translateY(2px)',
              boxShadow: '0 0 0 rgb(var(--app-divider) / 0.25)',
            },
          },
          colorPrimary: {
            boxShadow: '0 2px 0 rgb(var(--app-accent-dark) / 0.55), 0 4px 12px rgb(var(--app-accent) / 0.28)',
            '&:active': {
              boxShadow: '0 0 0 rgb(var(--app-accent-dark) / 0.45), 0 2px 6px rgb(var(--app-accent) / 0.22)',
            },
          },
        },
      },
      MuiTooltip: { defaultProps: { arrow: true } },
      MuiSlider: {
        styleOverrides: { root: { color: palette.primary } },
      },
      MuiDialog: {
        styleOverrides: {
          paper: { backgroundColor: palette.panel, backgroundImage: 'none' },
        },
      },
    },
  });
}

/** 默认导出保持兼容：主题由 DynamicThemeProvider 按用户设置动态创建 */
const theme = createAppTheme('lightblue');
export default theme;
