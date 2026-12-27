import type { BrowserWindow } from 'electron';
import { Menu, Tray, app, nativeImage } from 'electron';
import type { ShortcutAction } from '../../shared/types/models';
import { IPC } from '../../shared/types/ipc';
import { resolveAppIconPath } from '../utils/path';

// 16x16 主题色图标（ICO 缺失/空图时回退，保证异常环境托盘仍可创建）
export const TRAY_ICON_DATA =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR42mP8z8AARMAIgBgDGRgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgQAGf8BCeH2ZQAAAABJRU5ErkJggg==';

export interface TrayServiceDeps {
  onControl: (action: ShortcutAction | 'quit') => void;
}

/** 系统托盘服务：提供显示/播放控制/退出菜单，支持最小化到托盘 */
export class TrayService {
  private tray: Tray | null = null;
  private enabled = true;

  constructor(
    private readonly mainWindow: BrowserWindow,
    private readonly deps: TrayServiceDeps,
  ) {}

  create(): void {
    if (this.tray && !this.tray.isDestroyed()) {
      return;
    }
    const iconPath = resolveAppIconPath();
    const image = iconPath ? nativeImage.createFromPath(iconPath) : null;
    // 文件缺失或读出的空图回退内嵌 base64，托盘在任何环境都能创建
    this.tray = new Tray(image && !image.isEmpty() ? image : nativeImage.createFromDataURL(TRAY_ICON_DATA));
    this.tray.setToolTip('lismumidia');
    this.refreshMenu();
    this.tray.on('double-click', () => {
      this.showWindow();
    });
  }

  /** 设置是否允许「关闭窗口时最小化到托盘」 */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.refreshMenu();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }

  private showWindow(): void {
    if (this.mainWindow.isDestroyed()) {
      return;
    }
    this.mainWindow.show();
    if (this.mainWindow.isMinimized()) {
      this.mainWindow.restore();
    }
    this.mainWindow.focus();
  }

  private control(action: ShortcutAction): void {
    this.showWindow();
    if (!this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IPC.PLAYER_CONTROL, action);
    }
    this.deps.onControl(action);
  }

  private refreshMenu(): void {
    if (!this.tray) {
      return;
    }
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示lismumidia', click: () => this.showWindow() },
      { type: 'separator' },
      { label: '播放 / 暂停', click: () => this.control('playPause') },
      { label: '上一曲', click: () => this.control('prev') },
      { label: '下一曲', click: () => this.control('next') },
      { type: 'separator' },
      {
        label: this.enabled ? '最小化到托盘：开' : '最小化到托盘：关',
        enabled: false,
      },
      {
        label: '退出',
        click: () => {
          this.deps.onControl('quit');
          app.quit();
        },
      },
    ]));
  }
}
