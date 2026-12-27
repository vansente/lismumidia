// @vitest-environment jsdom
/**
 * UPGRADE5 T03：真实 ico 图标路径解析 / Tray 回退 / 双击恢复 / 窗口与打包配置引用。
 * 用 vi.mock('electron') 隔离原生模块，纯逻辑验证，不依赖真正托盘与窗口。
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, nativeImage } from 'electron';
import { resolveAppIconPath } from '../../../main/utils/path';
import { TrayService } from '../../../main/services/TrayService';

const root = resolve(__dirname, '../../../..');
const emptyDir = mkdtempSync(join(tmpdir(), 'lismumidia-no-icon-'));

const mocks = vi.hoisted(() => ({
  trayInstances: [] as Array<{
    image: unknown;
    on: ReturnType<typeof vi.fn>;
    setToolTip: ReturnType<typeof vi.fn>;
    setContextMenu: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    isDestroyed: ReturnType<typeof vi.fn>;
  }>,
  createFromPath: vi.fn(),
  createFromDataURL: vi.fn(),
  getAppPath: vi.fn(() => process.cwd()),
}));

vi.mock('electron', () => ({
  app: { getAppPath: () => mocks.getAppPath() },
  Menu: { buildFromTemplate: vi.fn((template: unknown[]) => template) },
  nativeImage: {
    createFromPath: (path: string) => mocks.createFromPath(path),
    createFromDataURL: (data: string) => mocks.createFromDataURL(data),
  },
  Tray: class {
    image: unknown;
    on = vi.fn();
    setToolTip = vi.fn();
    setContextMenu = vi.fn();
    destroy = vi.fn();
    isDestroyed = vi.fn(() => false);
    constructor(image: unknown) {
      this.image = image;
      mocks.trayInstances.push(this as never);
    }
  },
}));

const mainWindow = {
  isDestroyed: vi.fn(() => false),
  isMinimized: vi.fn(() => false),
  show: vi.fn(),
  restore: vi.fn(),
  focus: vi.fn(),
  webContents: { send: vi.fn() },
};

describe('UPGRADE5 托盘图标：路径解析与回退', () => {
  beforeEach(() => {
    mocks.trayInstances.length = 0;
    mocks.createFromPath.mockReset();
    mocks.createFromDataURL.mockReset();
    mocks.getAppPath.mockReturnValue(process.cwd());
    mocks.createFromPath.mockImplementation((path: string) => ({
      isEmpty: () => false,
      path,
    }));
    mocks.createFromDataURL.mockImplementation((data: string) => ({ isEmpty: () => false, data }));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    Object.defineProperty(process, 'resourcesPath', { value: emptyDir, configurable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dev 环境命中 build/icon.ico', () => {
    const path = resolveAppIconPath();
    expect(path).toBe(join(root, 'build', 'icon.ico'));
    expect(readFileSync(path!)[0]).toBe(0);
  });

  it('三级路径全失败时返回 null', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(emptyDir);
    mocks.getAppPath.mockReturnValue(emptyDir);
    expect(resolveAppIconPath()).toBeNull();
  });

  it('Tray 用真实 ico；双击托盘恢复并聚焦主窗口', () => {
    const service = new TrayService(mainWindow as never, { onControl: vi.fn() });
    service.create();
    expect(mocks.createFromPath).toHaveBeenCalledWith(join(root, 'build', 'icon.ico'));
    const tray = mocks.trayInstances[0];
    expect((tray.image as { path: string }).path).toBe(join(root, 'build', 'icon.ico'));
    expect((tray.image as { isEmpty: () => boolean }).isEmpty()).toBe(false);
    expect(tray.setToolTip).toHaveBeenCalledWith('lismumidia');
    const doubleClick = tray.on.mock.calls.find((call) => call[0] === 'double-click')?.[1] as () => void;
    expect(typeof doubleClick).toBe('function');
    doubleClick();
    expect(mainWindow.show).toHaveBeenCalled();
    expect(mainWindow.focus).toHaveBeenCalled();
  });

  it('ico 缺失或空图时回退内嵌 base64，托盘仍可创建', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(emptyDir);
    mocks.getAppPath.mockReturnValue(emptyDir);
    const service = new TrayService(mainWindow as never, { onControl: vi.fn() });
    service.create();
    expect(mocks.createFromPath).not.toHaveBeenCalled();
    expect(mocks.createFromDataURL).toHaveBeenCalled();
    expect(mocks.trayInstances).toHaveLength(1);

    mocks.trayInstances.length = 0;
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    mocks.createFromPath.mockReturnValue({ isEmpty: () => true });
    new TrayService(mainWindow as never, { onControl: vi.fn() }).create();
    expect(mocks.createFromDataURL).toHaveBeenCalled();
  });

  it('app 对象不可用时也不抛错（单测替身）', () => {
    expect(() => resolveAppIconPath()).not.toThrow();
    expect(typeof app.getAppPath).toBe('function');
    expect(typeof nativeImage.createFromPath).toBe('function');
  });
});

describe('UPGRADE5 托盘图标：窗口与 builder 配置引用', () => {
  it('主窗口与迷你窗均引用 resolveAppIconPath，主窗口首帧淡蓝', () => {
    const main = readFileSync(resolve(root, 'src/main/windows/mainWindow.ts'), 'utf8');
    const mini = readFileSync(resolve(root, 'src/main/windows/miniWindow.ts'), 'utf8');
    expect(main).toContain('icon: resolveAppIconPath() ?? undefined');
    expect(main).toContain("backgroundColor: '#eaf4ff'");
    expect(mini).toContain('icon: resolveAppIconPath() ?? undefined');
  });

  it('electron-builder 配置 win.icon 与 extraResources 并存', () => {
    const builder = readFileSync(resolve(root, 'electron-builder.yml'), 'utf8');
    expect(builder).toContain('icon: build/icon.ico');
    expect(builder).toContain('extraResources:');
    expect(builder).toContain('from: build/icon.ico');
    expect(builder).toContain('to: icon.ico');
  });
});
