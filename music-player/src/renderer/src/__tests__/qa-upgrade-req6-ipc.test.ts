import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcResult, MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';
import { IPC } from '@shared/types/ipc';
import { MiniStateMirror, registerMiniHandlers } from '../../../main/ipc/miniHandlers';

/** QA 补充：REQ-6 迷你窗 IPC 命令白名单、状态镜像 sequence、广播与生命周期 */

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  miniWindow: {
    isDestroyed: vi.fn(() => false),
    webContents: { send: vi.fn(), isDestroyed: vi.fn(() => false) },
  },
  mainWindow: {
    isDestroyed: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    isVisible: vi.fn(() => true),
    minimize: vi.fn(),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    webContents: { send: vi.fn(), isDestroyed: vi.fn(() => false) },
  },
  settingsSet: vi.fn(),
  createMiniWindow: vi.fn(),
  closeMiniWindow: vi.fn(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler);
    }),
  },
}));

vi.mock('../../../main/windows/miniWindow', () => ({
  createMiniWindow: () => mocks.createMiniWindow(),
  closeMiniWindow: () => mocks.closeMiniWindow(),
  getMiniWindow: () => mocks.miniWindow,
}));

vi.mock('../../../main/windows/mainWindow', () => ({
  getMainWindow: () => mocks.mainWindow,
}));

async function invoke<T>(channel: string, ...args: unknown[]): Promise<IpcResult<T>> {
  const handler = mocks.handlers.get(channel);
  if (!handler) {
    throw new Error(`未注册通道：${channel}`);
  }
  return await handler({}, ...args) as Promise<IpcResult<T>>;
}

function snapshot(sequence: number, overrides: Partial<PlayerStateSnapshot> = {}): PlayerStateSnapshot {
  return {
    current: null,
    playing: false,
    progress: 0,
    duration: 0,
    volume: 70,
    muted: false,
    mode: 'sequence',
    equalizerPreset: 'off',
    sequence,
    ...overrides,
  };
}

describe('QA 补充 REQ-6 - 迷你窗 IPC 全链路', () => {
  beforeEach(() => {
    mocks.handlers.clear();
    mocks.miniWindow.webContents.send.mockClear();
    mocks.mainWindow.webContents.send.mockClear();
    mocks.settingsSet.mockClear();
    mocks.createMiniWindow.mockClear();
    mocks.closeMiniWindow.mockClear();
    mocks.mainWindow.minimize.mockClear();
    mocks.mainWindow.restore.mockClear();
    mocks.mainWindow.show.mockClear();
    mocks.mainWindow.focus.mockClear();
    mocks.mainWindow.isMinimized.mockReset();
    mocks.mainWindow.isMinimized.mockReturnValue(false);
    mocks.mainWindow.isVisible.mockReset();
    mocks.mainWindow.isVisible.mockReturnValue(true);
    registerMiniHandlers({
      settings: { set: mocks.settingsSet } as never,
      mirror: new MiniStateMirror(),
    });
  });

  it('迷你窗相关 invoke 通道全部注册（命令上行 / 状态下行 / 窗口生命周期）', () => {
    for (const channel of [
      IPC.MINI_OPEN, IPC.MINI_CLOSE, IPC.MINI_COMMAND, IPC.MINI_GET_STATE,
      IPC.PLAYER_STATE_PUSH,
    ]) {
      expect(mocks.handlers.has(channel)).toBe(true);
    }
    expect(IPC.MINI_STATE).toBe('mini:state');
    expect(IPC.MINI_CLOSED).toBe('mini:closed');
    expect(IPC.PLAYER_COMMAND).toBe('player:command');
  });

  it('命令白名单：非法 type 不转发到主窗口', async () => {
    await invoke(IPC.MINI_COMMAND, { type: 'bogus' } as unknown as MiniCommand);
    expect(mocks.mainWindow.webContents.send).not.toHaveBeenCalled();
  });

  it('合法命令原样转发到主窗口 PLAYER_COMMAND', async () => {
    await invoke(IPC.MINI_COMMAND, { type: 'toggle' });
    expect(mocks.mainWindow.webContents.send).toHaveBeenCalledTimes(1);
    expect(mocks.mainWindow.webContents.send).toHaveBeenCalledWith(IPC.PLAYER_COMMAND, {
      type: 'toggle',
      value: undefined,
    });
  });

  it('均衡器命令持久化合法预设，非法值拒绝持久化但仍转发', async () => {
    await invoke(IPC.MINI_COMMAND, { type: 'equalizer', value: 'bass' });
    expect(mocks.settingsSet).toHaveBeenCalledWith({ equalizerPreset: 'bass' });

    mocks.settingsSet.mockClear();
    await invoke(IPC.MINI_COMMAND, { type: 'equalizer', value: '__proto__' });
    expect(mocks.settingsSet).not.toHaveBeenCalled();
    expect(mocks.mainWindow.webContents.send).toHaveBeenCalledTimes(2);
  });

  it('状态镜像拒绝乱序 / 重复快照，只广播严格递增的状态', async () => {
    const first = snapshot(1, { playing: true, volume: 55 });
    await invoke(IPC.PLAYER_STATE_PUSH, first);
    expect(mocks.miniWindow.webContents.send).toHaveBeenCalledWith(IPC.MINI_STATE, first);

    await invoke(IPC.PLAYER_STATE_PUSH, first);
    await invoke(IPC.PLAYER_STATE_PUSH, snapshot(0, { playing: false }));
    expect(mocks.miniWindow.webContents.send).toHaveBeenCalledTimes(1);

    const newer = snapshot(2, { playing: false, equalizerPreset: 'rock' });
    await invoke(IPC.PLAYER_STATE_PUSH, newer);
    expect(mocks.miniWindow.webContents.send).toHaveBeenCalledTimes(2);
    expect(mocks.miniWindow.webContents.send).toHaveBeenLastCalledWith(IPC.MINI_STATE, newer);

    const state = await invoke<PlayerStateSnapshot>(IPC.MINI_GET_STATE);
    expect(state.data?.sequence).toBe(2);
  });

  it('迷你窗不存在时状态下行静默跳过，不抛异常', async () => {
    const original = mocks.miniWindow.isDestroyed;
    mocks.miniWindow.isDestroyed.mockReturnValueOnce(true);
    const result = await invoke(IPC.PLAYER_STATE_PUSH, snapshot(1));
    expect(result.code).toBe(0);
    expect(mocks.miniWindow.webContents.send).not.toHaveBeenCalled();
    mocks.miniWindow.isDestroyed.mockReset();
    mocks.miniWindow.isDestroyed.mockImplementation(original.getMockImplementation() ?? (() => false));
  });

  it('MINI_OPEN / MINI_CLOSE 通过窗口管理器创建与关闭', async () => {
    await invoke(IPC.MINI_OPEN);
    await invoke(IPC.MINI_CLOSE);
    expect(mocks.createMiniWindow).toHaveBeenCalledTimes(1);
    expect(mocks.closeMiniWindow).toHaveBeenCalledTimes(1);
  });

  it('打开迷你窗时主窗口最小化到任务栏，不触发窗口关闭/退出逻辑', async () => {
    const result = await invoke(IPC.MINI_OPEN);
    expect(result.code).toBe(0);
    expect(mocks.createMiniWindow).toHaveBeenCalledTimes(1);
    expect(mocks.mainWindow.minimize).toHaveBeenCalledTimes(1);
    expect(mocks.mainWindow.focus).not.toHaveBeenCalled();
    // 最小化不调用 close/hide，避免 before-quit 或托盘隐藏语义被误触发
    expect(mocks.mainWindow.show).not.toHaveBeenCalled();
  });

  it('主窗口已最小化时打开迷你窗不重复调用 minimize', async () => {
    mocks.mainWindow.isMinimized.mockReturnValueOnce(true);
    await invoke(IPC.MINI_OPEN);
    expect(mocks.mainWindow.minimize).not.toHaveBeenCalled();
  });

  it('关闭迷你窗时恢复主窗口：restore + show + focus 闭环', async () => {
    mocks.mainWindow.isMinimized.mockReturnValueOnce(true);
    mocks.mainWindow.isVisible.mockReturnValueOnce(false);
    const result = await invoke(IPC.MINI_CLOSE);
    expect(result.code).toBe(0);
    expect(mocks.closeMiniWindow).toHaveBeenCalledTimes(1);
    expect(mocks.mainWindow.restore).toHaveBeenCalledTimes(1);
    expect(mocks.mainWindow.show).toHaveBeenCalledTimes(1);
    expect(mocks.mainWindow.focus).toHaveBeenCalledTimes(1);
    // 广播关闭事件，让主窗口的迷你窗切换按钮回到「打开」态
    expect(mocks.mainWindow.webContents.send).toHaveBeenCalledWith(IPC.MINI_CLOSED);
  });

  it('主窗口正常可见时关闭迷你窗只 focus，不重复 restore/show', async () => {
    await invoke(IPC.MINI_CLOSE);
    expect(mocks.mainWindow.restore).not.toHaveBeenCalled();
    expect(mocks.mainWindow.show).not.toHaveBeenCalled();
    expect(mocks.mainWindow.focus).toHaveBeenCalledTimes(1);
  });
});
