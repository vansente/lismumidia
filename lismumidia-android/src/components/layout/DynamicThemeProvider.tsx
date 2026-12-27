import { useEffect, useMemo, type ReactNode } from 'react';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { createAppTheme } from '../../theme';
import { THEME_TOKENS, normalizeThemeToken } from '../../themeTokens';
import { useSettingsStore } from '../../store/settingsStore';

/** 本地绝对路径 → Chromium 可加载的 URI（安卓端 content:// / file:// 保持原样） */
export function toBackgroundUrl(path: string): string {
  if (/^(content|file|https?):\/\//i.test(path)) {
    return path;
  }
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '');
  return `file:///${encodeURI(normalized)}`;
}

/** 主题背景层；天气特效等桌面专属效果已裁剪 */
function WindowBackdrop(): JSX.Element {
  const path = useSettingsStore((state) => state.settings.backgroundImagePath);
  const hasImage = Boolean(path && /\.(png|jpe?g|webp|gif|bmp)$/i.test(path));

  return (
    <div className="app-backdrop" aria-hidden="true">
      <div
        className="app-background"
        style={hasImage ? { backgroundImage: `url("${toBackgroundUrl(path)}")` } : undefined}
      />
      <div className="app-mask" />
    </div>
  );
}

export interface DynamicThemeProviderProps {
  children: ReactNode;
}

/** 动态主题提供者：token → MUI Theme + CSS 变量 */
export default function DynamicThemeProvider({ children }: DynamicThemeProviderProps): JSX.Element {
  const themeToken = useSettingsStore((state) => state.settings.theme);
  const token = normalizeThemeToken(themeToken);
  const theme = useMemo(() => createAppTheme(token), [token]);

  useEffect(() => {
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
    root.style.colorScheme = THEME_TOKENS[token].mode;
  }, [token]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <WindowBackdrop />
      <div className="app-content">{children}</div>
    </ThemeProvider>
  );
}
