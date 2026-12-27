// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcResult } from '@shared/types/ipc';
import { IPC } from '@shared/types/ipc';
import { MiniStateMirror, registerMiniHandlers } from '../../../main/ipc/miniHandlers';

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

beforeEach(() => {
  mocks.handlers.clear();
  mocks.miniWindow.webContents.send.mockClear();
  const settings = { set: mocks.settingsSet, get: vi.fn(() => ({ equalizerPreset: 'off' })) };
  registerMiniHandlers({ settings: settings as never, mirror: new MiniStateMirror() });
});

describe('UPGRADE4 QA - REQ-8 律动能量 IPC 方向正确（UPGRADE5 载荷升级为 16 段）', () => {
  it('PLAYER_AUDIO_LEVEL 上行 → 广播 MINI_AUDIO_LEVEL 到迷你窗（旧单值降级为 16 段均匀能量）', async () => {
    const result = await invoke<void>(IPC.PLAYER_AUDIO_LEVEL, 0.75);
    expect(result.code).toBe(0);
    expect(mocks.miniWindow.webContents.send).toHaveBeenCalledWith(
      IPC.MINI_AUDIO_LEVEL,
      Array(16).fill(0.75),
    );
  });

  it('越界能量被钳制；非法值归零', async () => {
    await invoke<void>(IPC.PLAYER_AUDIO_LEVEL, 5);
    expect(mocks.miniWindow.webContents.send).toHaveBeenLastCalledWith(
      IPC.MINI_AUDIO_LEVEL,
      Array(16).fill(1),
    );
    await invoke<void>(IPC.PLAYER_AUDIO_LEVEL, Number.NaN);
    expect(mocks.miniWindow.webContents.send).toHaveBeenLastCalledWith(
      IPC.MINI_AUDIO_LEVEL,
      Array(16).fill(0),
    );
  });

  it('迷你窗不存在时静默跳过广播，不抛错', async () => {
    const original = mocks.miniWindow.isDestroyed;
    mocks.miniWindow.isDestroyed.mockReturnValueOnce(true);
    const result = await invoke<void>(IPC.PLAYER_AUDIO_LEVEL, 0.5);
    expect(result.code).toBe(0);
    expect(mocks.miniWindow.webContents.send).not.toHaveBeenCalled();
    mocks.miniWindow.isDestroyed.mockImplementation(original);
  });
});

describe('UPGRADE4 QA - 品牌', () => {
  const readSource = (relative: string): string => readFileSync(resolve(process.cwd(), relative), 'utf8');

  it('品牌固定 lismumidia，无误写', () => {
    expect(readSource('package.json')).toContain('lismumidia');
  });
});

describe('UPGRADE4 QA - IPC 通道常量齐全', () => {
  it('8 项升级涉及的新通道命名的唯一来源', () => {
    expect(IPC.SOURCE_DOUYIN_HOT_POOL).toBe('source:douyin-hot-pool');
    expect(IPC.PLAYER_AUDIO_LEVEL).toBe('player:audio-level');
    expect(IPC.MINI_AUDIO_LEVEL).toBe('mini:audio-level');
  });
});
