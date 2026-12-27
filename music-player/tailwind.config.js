/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './src/renderer/src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // 与 src/renderer/src/themeTokens.ts 的 CSS 变量一一对应，换肤时现有类名零改动
        base: 'rgb(var(--app-bg) / <alpha-value>)',
        panel: 'rgb(var(--app-panel) / <alpha-value>)',
        elevated: 'rgb(var(--app-elevated) / <alpha-value>)',
        accent: 'rgb(var(--app-accent) / <alpha-value>)',
        'accent-dark': 'rgb(var(--app-accent-dark) / <alpha-value>)',
        // 前景/分割线同样跟随主题，避免 text-gray-* / border-white/* 固定色导致部分区域不换肤
        foreground: 'rgb(var(--app-text) / <alpha-value>)',
        divider: 'rgb(var(--app-divider) / <alpha-value>)',
        muted: 'rgb(var(--app-muted) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Microsoft YaHei"', '"PingFang SC"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
