import type { BrowserWindow } from 'electron';
import { globalShortcut } from 'electron';
import type { ShortcutAction } from '../../shared/types/models';
import { IPC } from '../../shared/types/ipc';
import log from '../utils/logger';

/** 全局快捷键服务：注册失败只记录日志并提示，不强占用系统已有组合键 */
export class ShortcutService {
  private registered: string[] = [];

  constructor(private readonly mainWindow: BrowserWindow) {}

  /** 重新注册全部快捷键，返回每项是否注册成功 */
  register(shortcuts: Record<ShortcutAction, string>): boolean[] {
    this.unregisterAll();
    return (Object.keys(shortcuts) as ShortcutAction[]).map((action) => {
      const accelerator = shortcuts[action];
      if (!accelerator) {
        return false;
      }
      try {
        const success = globalShortcut.register(accelerator, () => {
          const win = this.mainWindow;
          if (win && !win.isDestroyed()) {
            win.webContents.send(IPC.PLAYER_CONTROL, action);
            if (win.isMinimized()) {
              win.restore();
            }
          }
        });
        if (success) {
          this.registered.push(accelerator);
        } else {
          log.warn(`快捷键已被占用，跳过注册：${accelerator}`);
        }
        return success;
      } catch (error) {
        log.warn(`快捷键注册失败：${accelerator}`, error);
        return false;
      }
    });
  }

  unregisterAll(): void {
    this.registered.forEach((accelerator) => {
      try {
        globalShortcut.unregister(accelerator);
      } catch {
        // 已失效的快捷键无需重复处理
      }
    });
    this.registered = [];
  }

  destroy(): void {
    this.unregisterAll();
  }
}
