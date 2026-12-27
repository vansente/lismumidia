import { useEffect, useMemo, type ReactNode } from 'react';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { createAppTheme } from '../../theme';
import { THEME_TOKENS, normalizeThemeToken } from '../../themeTokens';
import { useSettingsStore } from '../../store/settingsStore';
import WeatherEffects from '../common/WeatherEffects';

/** 本地绝对路径 → Chromium 可加载的 file:// URL（含中文/空格），导出便于测试 */
export function toBackgroundUrl(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '');
  return `file:///${encodeURI(normalized)}`;
}

/** 仅主窗口渲染背景图/特效/遮罩三层；迷你窗只跟随主题色，歌词窗保持独立 */
function WindowBackdrop(): JSX.Element | null {
  const path = useSettingsStore((state) => state.settings.backgroundImagePath);
  const weatherEffectsEnabled = useSettingsStore((state) => state.settings.weatherEffectsEnabled);
  const hideBackgroundWhenEffectsOn = useSettingsStore(
    (state) => state.settings.hideBackgroundWhenEffectsOn,
  );
  const hasImage = Boolean(path && /\.(png|jpe?g|webp|gif|bmp)$/i.test(path));
  const hideImage = hideBackgroundWhenEffectsOn && weatherEffectsEnabled;

  return (
    <div className="app-backdrop" aria-hidden="true">
      <div
        className="app-background"
        style={hasImage && !hideImage ? { backgroundImage: `url("${toBackgroundUrl(path)}")` } : undefined}
      />
      <div className="app-effects"><WeatherEffects /></div>
      <div className="app-mask" />
    </div>
  );
}

export interface DynamicThemeProviderProps {
  children: ReactNode;
}

/**
 * 动态主题提供者：token → MUI Theme + CSS 变量；
 * 桌面歌词窗（?window=lyric）使用静态深色主题，不注入变量、不渲染背景/特效层。
 */
export default function DynamicThemeProvider({ children }: DynamicThemeProviderProps): JSX.Element {
  const themeToken = useSettingsStore((state) => state.settings.theme);
  const windowKind = new URLSearchParams(window.location.search).get('window');
  const isLyricWindow = windowKind === 'lyric';
  const isMainWindow = !isLyricWindow && windowKind !== 'mini';
  const token = isLyricWindow ? 'dark' : normalizeThemeToken(themeToken);
  const theme = useMemo(() => createAppTheme(token), [token]);

  useEffect(() => {
    if (isLyricWindow) {
      return;
    }
    const rgb = THEME_TOKENS[token].rgb;
    const root = document.documentElement;
    root.style.setProperty('--app-bg', rgb.bg);
    root.style.setProperty('--app-panel', rgb.panel);
    root.style.setProperty('--app-elevated', rgb.elevated);
    root.style.setProperty('--app-accent', rgb.accent);
    root.style.setProperty('--app-accent-dark', rgb.accentDark);
    root.style.setProperty('--app-text', rgb.text);
    root.style.setProperty('--app-muted', rgb.muted);
    root.style.setProperty('--app-divider', rgb.divider);
    // 原生滚动条/输入控件跟随主题明暗
    root.style.colorScheme = THEME_TOKENS[token].mode;
  }, [token, isLyricWindow]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {isMainWindow ? <WindowBackdrop /> : null}
      <div className={isMainWindow ? 'app-content' : 'app-content-plain'}>{children}</div>
    </ThemeProvider>
  );
}
