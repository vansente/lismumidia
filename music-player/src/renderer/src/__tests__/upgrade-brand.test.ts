import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (relative: string): string => readFileSync(resolve(root, relative), 'utf8');

describe('升级 REQ-3 - 品牌改名「lismumidia」', () => {
  it('安装包名称、快捷方式与窗口标题均已改名', () => {
    const pkg = JSON.parse(read('package.json')) as { name: string; description: string };
    expect(pkg.description).toContain('lismumidia');
    expect(read('electron-builder.yml')).toContain('productName: lismumidia');
    expect(read('electron-builder.yml')).toContain('shortcutName: lismumidia');
    expect(read('index.html')).toContain('<title>lismumidia</title>');
    expect(read('src/main/windows/mainWindow.ts')).toContain("title: 'lismumidia'");
  });

  it('标题栏、托盘与启动日志使用新品牌文案', () => {
    expect(read('src/renderer/src/components/layout/TitleBar.tsx')).toContain('lismumidia');
    expect(read('src/main/services/TrayService.ts')).toContain('lismumidia');
    expect(read('src/main/index.ts')).toContain('lismumidia主进程已就绪');
  });

  it('保留 package.json.name 与 appId，确保老用户配置/缓存兼容', () => {
    const pkg = JSON.parse(read('package.json')) as { name: string };
    expect(pkg.name).toBe('windows-music-player');
    expect(read('electron-builder.yml')).toContain('appId: com.windows.musicplayer');
  });
});
