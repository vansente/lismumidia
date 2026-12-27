import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow } from 'electron';
import { resolveAppIconPath } from '../utils/path';

let mainWindow: BrowserWindow | null = null;

/** electron-vite 在不同模块模式下输出的 preload 扩展名可能是 .cjs 或 .js */
export function getPreloadPath(): string {
  const cjs = join(__dirname, '../preload/index.cjs');
  const js = join(__dirname, '../preload/index.js');
  return existsSync(cjs) ? cjs : js;
}

/** 获取开发/生产环境的渲染入口 URL */
export function getRendererUrl(window = ''): string {
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) {
    return window ? `${devUrl}?window=${window}` : devUrl;
  }
  const html = pathToFileURL(join(__dirname, '../renderer/index.html')).href;
  return window ? `${html}?window=${window}` : html;
}

/** 创建自绘标题栏的主窗口（contextIsolation 安全基线） */
export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 620,
    frame: false,
    show: false,
    // UPGRADE5 REQ-2/REQ-6：真实 ICO 任务栏图标 + 淡蓝首帧底色，避免深色闪屏
    icon: resolveAppIconPath() ?? undefined,
    backgroundColor: '#eaf4ff',
    title: 'lismumidia',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.loadURL(getRendererUrl());
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    if (!process.env['ELECTRON_RENDERER_URL']) {
      mainWindow?.maximize();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}
