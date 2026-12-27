import { ipcMain } from 'electron';
import type { MiniCommand, MiniCommandType, PlayerStateSnapshot } from '../../shared/types/ipc';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import { normalizeSpectrumPayload } from '../../shared/utils/audioLevel';
import type { EqualizerPreset } from '../../shared/types/models';
import { isEqualizerPreset } from '../../shared/utils/equalizer';
import {
  createEmptySnapshot,
  isNewerSnapshot,
} from '../../shared/utils/miniState';
import type { SettingsService } from '../services/SettingsService';
import { closeMiniWindow, createMiniWindow, getMiniWindow } from '../windows/miniWindow';
import { getMainWindow } from '../windows/mainWindow';

/** 合法命令白名单：迷你窗不可借 IPC 触发其他主进程行为 */
const COMMAND_TYPES: readonly MiniCommandType[] = [
  'play', 'pause', 'toggle', 'stop', 'next', 'prev', 'seek', 'volume', 'mute', 'mode', 'equalizer',
];

/**
 * 主进程中的播放状态镜像：只读转发，不持有业务真值。
 * 真值永远在主窗口 playerStore；状态推送经此镜像下发迷你窗。
 */
export class MiniStateMirror {
  private snapshot: PlayerStateSnapshot = createEmptySnapshot();

  /** 接受 sequence 严格递增的新快照，拒绝乱序/重复推送 */
  update(snapshot: PlayerStateSnapshot): boolean {
    if (!snapshot || !isNewerSnapshot(snapshot, this.snapshot)) {
      return false;
    }
    this.snapshot = { ...snapshot };
    return true;
  }

  get(): PlayerStateSnapshot {
    return { ...this.snapshot };
  }

  /** 广播给迷你窗；窗口不存在时静默跳过 */
  broadcastToMini(): void {
    const win = getMiniWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC.MINI_STATE, this.get());
    }
  }
}

export interface MiniHandlerDeps {
  settings: SettingsService;
  mirror: MiniStateMirror;
}

/**
 * 打开迷你窗时把主窗口最小化到任务栏。
 * 使用 minimize（而非 hide/close）不会触发 before-quit 或窗口关闭逻辑，
 * 迷你窗 skipTaskbar 保持 true，用户仍可从任务栏恢复主窗口。
 */
function minimizeMainWindowForMini(): void {
  const win = getMainWindow();
  if (win && !win.isDestroyed() && !win.isMinimized()) {
    win.minimize();
  }
}

/** 关闭迷你窗时恢复主窗口，形成「打开即最小化 / 关闭即恢复」闭环 */
function restoreMainWindowFromMini(): void {
  const win = getMainWindow();
  if (!win || win.isDestroyed()) {
    return;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  if (!win.isVisible()) {
    win.show();
  }
  win.focus();
}

/** 注册迷你窗 IPC：命令上行 / 状态下行，单向无回环 */
export function registerMiniHandlers(deps: MiniHandlerDeps): void {
  const { settings, mirror } = deps;

  ipcMain.handle(IPC.MINI_OPEN, () => wrapIpc(() => {
    createMiniWindow();
    minimizeMainWindowForMini();
    return undefined;
  }));

  ipcMain.handle(IPC.MINI_CLOSE, () => wrapIpc(() => {
    closeMiniWindow();
    restoreMainWindowFromMini();
    // 迷你窗也可能由其自身关闭按钮关闭，通知主窗口同步切换按钮状态
    const main = getMainWindow();
    if (main && !main.isDestroyed() && !main.webContents.isDestroyed()) {
      main.webContents.send(IPC.MINI_CLOSED);
    }
    return undefined;
  }));

  ipcMain.handle(IPC.MINI_COMMAND, (_event, command: MiniCommand) => wrapIpc(() => {
    if (!command || !COMMAND_TYPES.includes(command.type)) {
      return undefined;
    }
    const normalized: MiniCommand = { type: command.type, value: command.value };
    // 音效预设在主进程持久化，再转发给唯一的主窗口音频控制器执行
    if (normalized.type === 'equalizer' && isEqualizerPreset(normalized.value)) {
      settings.set({ equalizerPreset: normalized.value as EqualizerPreset });
    }
    const win = getMainWindow();
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(IPC.PLAYER_COMMAND, normalized);
    }
    return undefined;
  }));

  ipcMain.handle(IPC.MINI_GET_STATE, () => wrapIpc(() => mirror.get()));

  ipcMain.handle(IPC.PLAYER_STATE_PUSH, (_event, snapshot: PlayerStateSnapshot) => wrapIpc(() => {
    if (mirror.update(snapshot)) {
      mirror.broadcastToMini();
    }
    return undefined;
  }));

  // REQ-8 / UPGRADE5 REQ-1：16 段频谱上行（主窗口 30fps）→ 主进程广播到迷你窗（轻量事件，不污染快照节流）。
  // 统一经 normalizeSpectrumPayload：旧单值降级为均匀能量、异常输入全零，迷你窗不存在时静默跳过。
  ipcMain.handle(IPC.PLAYER_AUDIO_LEVEL, (_event, payload: number | number[]) => wrapIpc(() => {
    const bands = normalizeSpectrumPayload(payload);
    const win = getMiniWindow();
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(IPC.MINI_AUDIO_LEVEL, bands);
    }
    return undefined;
  }));
}
