import { BrowserWindow } from 'electron';
import { resolveAppIconPath } from '../utils/path';
import { getPreloadPath, getRendererUrl } from './mainWindow';

let miniWindow: BrowserWindow | null = null;

/**
 * 独立悬浮迷你播放器：始终置顶、无边框、可拖动。
 * 主窗口最小化/隐藏时不受影响；应用退出时由主进程显式关闭，杜绝孤儿窗。
 */
export function createMiniWindow(): BrowserWindow {
  if (miniWindow && !miniWindow.isDestroyed()) {
    return miniWindow;
  }
  miniWindow = new BrowserWindow({
    width: 340,
    height: 168,
    minWidth: 340,
    minHeight: 168,
    maxWidth: 460,
    maxHeight: 240,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    transparent: false,
    backgroundColor: '#eaf4ff',
    // UPGRADE5 REQ-2：与主窗口共用同一真实 ICO
    icon: resolveAppIconPath() ?? undefined,
    title: 'lismumidia - 迷你窗',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  miniWindow.loadURL(getRendererUrl('mini'));
  miniWindow.on('closed', () => {
    miniWindow = null;
  });
  return miniWindow;
}

export function getMiniWindow(): BrowserWindow | null {
  return miniWindow && !miniWindow.isDestroyed() ? miniWindow : null;
}

/** 关闭迷你窗；重复调用安全 */
export function closeMiniWindow(): void {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.close();
  }
  miniWindow = null;
}
