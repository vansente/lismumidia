/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        base: 'rgb(var(--app-bg) / <alpha-value>)',
        panel: 'rgb(var(--app-panel) / <alpha-value>)',
        elevated: 'rgb(var(--app-elevated) / <alpha-value>)',
        accent: 'rgb(var(--app-accent) / <alpha-value>)',
        'accent-dark': 'rgb(var(--app-accent-dark) / <alpha-value>)',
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
