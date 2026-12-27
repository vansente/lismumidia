import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toBackgroundUrl } from '../components/layout/DynamicThemeProvider';

const root = resolve(__dirname, '../../../..');
const read = (relative: string): string => readFileSync(resolve(root, relative), 'utf8');

describe('背景图可见性 - 主界面容器必须半透明/透明', () => {
  const mainLayout = read('src/renderer/src/components/layout/MainLayout.tsx');

  it('主界面根容器与内容区改为 bg-transparent，不遮挡背景图层', () => {
    expect(mainLayout).toContain('flex-col bg-transparent text-foreground');
    expect(mainLayout).toContain('min-w-0 flex-1 bg-transparent');
    // 不应再有整块不透明 bg-base 覆盖内容区
    expect(mainLayout).not.toMatch(/bg-base(?![/])/);
  });

  it('侧边栏/标题栏/播放条/右侧栏为半透明，背景图可透出', () => {
    expect(read('src/renderer/src/components/layout/Sidebar.tsx')).toContain('bg-panel/70');
    expect(read('src/renderer/src/components/layout/TitleBar.tsx')).toContain('bg-panel/70');
    expect(read('src/renderer/src/components/player/PlayerBar.tsx')).toContain('bg-panel/80');
    expect(mainLayout).toContain('bg-panel/80');
  });

  it('主题遮罩不透明度降低以透出壁纸（0.46 < 0.58）', () => {
    const css = read('src/renderer/src/index.css');
    expect(css).toContain('rgb(var(--app-bg) / 0.46)');
  });
});

describe('背景图路径编码', () => {
  it('含空格与中文的 Windows 路径编码为有效 file:// URL', () => {
    const url = toBackgroundUrl('D:\\Program Files (x86)\\壁纸\\壁纸3.jpg');
    expect(url).toBe('file:///D:/Program%20Files%20(x86)/%E5%A3%81%E7%BA%B8/%E5%A3%81%E7%BA%B83.jpg');
    expect(url.startsWith('file:///D:/')).toBe(true);
    expect(url).not.toContain('\\');
  });

  it('普通路径也能正确转换', () => {
    expect(toBackgroundUrl('C:\\wallpapers\\bg.png')).toBe('file:///C:/wallpapers/bg.png');
  });
});

describe('品牌名统一为 lismumidia', () => {
  const brandFiles = [
    'package.json',
    'electron-builder.yml',
    'index.html',
    'src/main/windows/mainWindow.ts',
    'src/main/windows/miniWindow.ts',
    'src/main/services/TrayService.ts',
    'src/renderer/src/components/layout/TitleBar.tsx',
    'src/renderer/src/components/mini/MiniControlBar.tsx',
    'src/main/index.ts',
  ];

  it('所有用户可见品牌位均使用 lismumidia，无旧品牌残留', () => {
    for (const file of brandFiles) {
      expect(read(file), `${file} 未使用新品牌`).toContain('lismumidia');
      expect(read(file), `${file} 仍含旧品牌`).not.toContain('无心播放器');
    }
  });

  it('保留 package.json.name 与 appId 不变以兼容老用户数据', () => {
    expect(read('package.json')).toContain('"name": "windows-music-player"');
    expect(read('electron-builder.yml')).toContain('appId: com.windows.musicplayer');
  });
});
