import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { dialog, ipcMain, app } from 'electron';
import type { SettingsPatch } from '../../shared/types/models';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import type { DatabaseService } from '../services/DatabaseService';
import type { SettingsService } from '../services/SettingsService';
import type { ShortcutService } from '../services/ShortcutService';
import type { TrayService } from '../services/TrayService';
import { getMainWindow } from '../windows/mainWindow';
import { sendLyricConfig } from '../windows/lyricWindow';

export interface SettingsHandlerDeps {
  settings: SettingsService;
  shortcuts?: ShortcutService;
  tray?: TrayService;
  db?: DatabaseService;
}

/** 允许的背景图片扩展名（与渲染层选择按钮共用同一白名单） */
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];

/** 设置读写、开机自启、文件夹选择对话框 handler */
export function registerSettingsHandlers(deps: SettingsHandlerDeps): void {
  const { settings, shortcuts, tray, db } = deps;

  ipcMain.handle(IPC.SETTINGS_GET, () => wrapIpc(() => settings.get()));

  ipcMain.handle(IPC.SETTINGS_SET, (_event, patch: SettingsPatch) => wrapIpc(() => {
    const next = settings.set(patch);
    if (patch.autoStart !== undefined) {
      app.setLoginItemSettings({ openAtLogin: next.autoStart });
    }
    if (patch.shortcuts && shortcuts) {
      shortcuts.register(next.shortcuts);
    }
    if (patch.lyric) {
      sendLyricConfig(next.lyric);
    }
    if (patch.minimizeToTray !== undefined) {
      tray?.setEnabled(next.minimizeToTray);
    }
    if (patch.autoLibraryEnabled !== undefined) {
      db?.setAutoLibraryEnabled(next.autoLibraryEnabled);
    }
    return next;
  }));

  /** 背景图片选择：扩展名白名单 + 文件存在性校验，失败返回 null 由渲染层回退纯色背景 */
  ipcMain.handle(IPC.SETTINGS_PICK_IMAGE, () => wrapIpc<string | null>(async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      title: '选择背景图片',
      filters: [{ name: '图片文件', extensions: IMAGE_EXTENSIONS }],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    const path = result.filePaths[0];
    const extension = extname(path).replace(/^\./, '').toLowerCase();
    if (!IMAGE_EXTENSIONS.includes(extension) || !existsSync(path)) {
      return null;
    }
    return path;
  }));

  ipcMain.handle(IPC.SETTINGS_PICK_FOLDER, () => wrapIpc(async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: '选择音乐文件夹',
    });
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  }));

  ipcMain.handle(IPC.WINDOW_MINIMIZE, () => wrapIpc(() => {
    getMainWindow()?.minimize();
    return undefined;
  }));

  ipcMain.handle(IPC.WINDOW_MAXIMIZE, () => wrapIpc(() => {
    const win = getMainWindow();
    if (win?.isMaximized()) {
      win.unmaximize();
    } else {
      win?.maximize();
    }
    return undefined;
  }));

  ipcMain.handle(IPC.WINDOW_CLOSE, () => wrapIpc(() => {
    const win = getMainWindow();
    if (settings.get().minimizeToTray && win) {
      win.hide();
    } else {
      win?.close();
    }
    return undefined;
  }));
}
