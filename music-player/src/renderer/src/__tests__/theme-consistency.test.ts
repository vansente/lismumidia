import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_TOKENS, THEME_TOKEN_ORDER } from '../themeTokens';

const root = resolve(__dirname, '../../../..');
const read = (relative: string): string => readFileSync(resolve(root, relative), 'utf8');

function kebab(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

describe('主题一致性 - token / CSS 变量 / Tailwind 映射', () => {
  it('6 套主题均声明完整 rgb 调色板，且键集合一致', () => {
    const expected = Object.keys(THEME_TOKENS.dark.rgb).sort();
    expect(THEME_TOKEN_ORDER).toHaveLength(6);
    for (const token of THEME_TOKEN_ORDER) {
      expect(Object.keys(THEME_TOKENS[token].rgb).sort()).toEqual(expected);
    }
  });

  it('每个 rgb token 都由 DynamicThemeProvider 写入同名 --app-* CSS 变量', () => {
    const provider = read('src/renderer/src/components/layout/DynamicThemeProvider.tsx');
    const css = read('src/renderer/src/index.css');
    for (const key of Object.keys(THEME_TOKENS.dark.rgb)) {
      const variable = `--app-${kebab(key)}`;
      expect(provider, `${variable} 未写入`).toContain(`setProperty('${variable}'`);
      expect(css, `${variable} 缺少默认值`).toContain(`${variable}:`);
    }
  });

  it('Tailwind 色板只引用已定义的 --app-* 变量，并覆盖背景/面板/前景/强调色', () => {
    const config = read('tailwind.config.js');
    const referenced = [...config.matchAll(/var\((--app-[a-z-]+)/g)].map((match) => match[1]);
    const defined = new Set(Object.keys(THEME_TOKENS.dark.rgb).map((key) => `--app-${kebab(key)}`));
    expect(referenced.length).toBeGreaterThan(0);
    for (const variable of referenced) {
      expect(defined.has(variable), `Tailwind 引用了未定义变量 ${variable}`).toBe(true);
    }
    for (const key of ['bg', 'panel', 'elevated', 'accent', 'text', 'muted']) {
      expect(config, `--app-${kebab(key)} 未映射到 Tailwind`).toContain(`var(--app-${kebab(key)})`);
    }
  });

  it('组件与页面不再残留应跟随主题的硬编码颜色（保留语义色与歌词专用色）', () => {
    const forbidden = [
      "color: '#9ca3af'",
      "color: '#6b7280'",
      "color: '#4fd1c5'",
      "color: '#e5e7eb'",
      "color: '#f3f4f6'",
      "bgcolor: 'rgba(79,209,197,0.14)'",
      'text-[#',
      'border-white/',
      'bg-white/',
      'text-gray-',
    ];
    const walk = (dir: string): string[] => {
      const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
      return readdirSync(dir).flatMap((name: string) => {
        const path = resolve(dir, name);
        if (statSync(path).isDirectory()) {
          return name === '__tests__' ? [] : walk(path);
        }
        return /\.tsx?$/.test(name) && !['themeTokens.ts', 'defaultSettings.ts', 'theme.ts'].includes(name)
          ? [path]
          : [];
      });
    };
    const files = walk(resolve(root, 'src/renderer/src'));
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(content.includes(pattern), `${file} 仍含硬编码颜色 ${pattern}`).toBe(false);
      }
    }
  });
});
