import { BrowserWindow, screen } from 'electron';
import type { LyricStyle } from '../../shared/types/models';
import { IPC, type LyricDragDelta, type LyricUpdatePayload } from '../../shared/types/ipc';
import { getPreloadPath, getRendererUrl } from './mainWindow';
import log from '../utils/logger';

let lyricWindow: BrowserWindow | null = null;

/** 创建透明、无边框、置顶的桌面歌词窗 */
export function createLyricWindow(style: LyricStyle): BrowserWindow {
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.show();
    return lyricWindow;
  }
  const display = screen.getPrimaryDisplay().workArea;
  const width = 760;
  const height = 240;
  lyricWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(display.x + (display.width - width) / 2),
    y: Math.round(display.y + 60),
    transparent: true,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: style.alwaysOnTop,
    skipTaskbar: true,
    hasShadow: false,
    opacity: style.opacity,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  lyricWindow.loadURL(getRendererUrl('lyric'));
  lyricWindow.webContents.once('did-finish-load', () => {
    sendLyricConfig(style);
  });
  lyricWindow.on('closed', () => {
    lyricWindow = null;
  });
  return lyricWindow;
}

export function getLyricWindow(): BrowserWindow | null {
  return lyricWindow && !lyricWindow.isDestroyed() ? lyricWindow : null;
}

/** 主进程转发歌词状态到歌词窗（渲染层不直接访问其他 window） */
export function sendLyricState(payload: LyricUpdatePayload): void {
  getLyricWindow()?.webContents.send(IPC.LYRIC_RENDER, payload);
}

export function sendLyricConfig(style: LyricStyle): void {
  const win = getLyricWindow();
  if (!win) {
    return;
  }
  win.setAlwaysOnTop(style.alwaysOnTop);
  win.setOpacity(style.opacity);
  win.webContents.send(IPC.LYRIC_CONFIG, style);
}

export function closeLyricWindow(): void {
  const win = getLyricWindow();
  if (win) {
    win.close();
    lyricWindow = null;
  }
}

/** 拖拽增量平移窗口；passthrough 控制歌词区域的鼠标穿透 */
export function handleLyricDrag(delta: LyricDragDelta): void {
  const win = getLyricWindow();
  if (!win) {
    return;
  }
  if (typeof delta.passthrough === 'boolean') {
    win.setIgnoreMouseEvents(delta.passthrough, { forward: true });
    return;
  }
  const [x, y] = win.getPosition();
  win.setPosition(x + Math.round(delta.dx), y + Math.round(delta.dy));
  log.debug(`歌词窗移动：${x + Math.round(delta.dx)},${y + Math.round(delta.dy)}`);
}

/** 仅用于类型提示：确保 IPC 事件名与常量保持一致 */
export type LyricWindowChannel = typeof IPC.LYRIC_RENDER | typeof IPC.LYRIC_CONFIG;
