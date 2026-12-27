import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song } from '@shared/types/models';
import { IPC, type IpcResult } from '@shared/types/ipc';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  apiClearHistory: vi.fn(),
  apiList: vi.fn(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler);
    }),
  },
}));

vi.mock('../api', () => ({
  api: {
    playlist: {
      clearHistory: mocks.apiClearHistory,
      list: mocks.apiList,
    },
  },
}));

import { DatabaseService } from '../../../main/services/DatabaseService';
import { PlaylistService } from '../../../main/services/PlaylistService';
import { registerPlaylistHandlers } from '../../../main/ipc/playlistHandlers';
import { usePlaylistStore } from '../store/playlistStore';

/** 沿用 JSON 适配器（原生模块缺失时的兜底），验证清空只影响 history */
class FakeStore {
  private readonly data: Record<string, unknown>;
  constructor(options: { defaults?: Record<string, unknown> } = {}) {
    this.data = { ...(options.defaults ?? {}) };
  }
  get(key: string): unknown { return this.data[key]; }
  set(keyOrObject: string | Record<string, unknown>, value?: unknown): void {
    if (typeof keyOrObject === 'string') {
      this.data[keyOrObject] = value;
    } else {
      Object.assign(this.data, keyOrObject);
    }
  }
}

const nodeRequire = createRequire(import.meta.url);
beforeAll(() => {
  const storePath = nodeRequire.resolve('electron-store');
  nodeRequire.cache[storePath] = {
    id: storePath, filename: storePath, loaded: true, exports: FakeStore,
  } as unknown as NodeModule;
});

function localSong(id = 'local-1'): Song {
  return {
    id, title: `歌曲${id}`, artist: '歌手', album: '专辑', duration: 120,
    source: 'local', filePath: `C:\\music\\${id}.mp3`, addedAt: 1,
  };
}

describe('清空历史播放记录 - 数据层只清 history', () => {
  it('清空历史后收藏/歌单/曲库/队列/歌词缓存与磁盘路径全部保留', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    db.upsertSong(localSong());
    db.toggleFavorite(localSong());
    db.createPlaylist('我的歌单');
    db.addHistory(localSong());
    db.saveQueue(['local-1', 'other']);
    db.saveLyric({ songId: 'local-1', lines: [{ time: 0, text: '歌词' }], offsetMs: 0, source: 'online' });

    expect(db.listRecent()).toHaveLength(1);
    db.clearHistory();

    expect(db.listRecent()).toEqual([]);
    expect(db.listFavorites().map((song) => song.id)).toEqual(['local-1']);
    expect(db.listPlaylists().map((playlist) => playlist.name)).toEqual(['我的歌单']);
    expect(db.listSongs().map((song) => song.id)).toEqual(['local-1']);
    expect(db.listSongs()[0].filePath).toBe('C:\\music\\local-1.mp3');
    expect(db.getQueue()).toEqual(['local-1', 'other']);
    expect(db.getLyric('local-1')?.lines[0].text).toBe('歌词');
    db.close();
  });

  it('PlaylistService.clearHistory 委托数据库，清空后仍可继续写入历史', () => {
    const db = new DatabaseService(':memory:');
    db.init();
    const service = new PlaylistService(db);
    service.addHistory(localSong());
    service.clearHistory();
    expect(service.listRecent()).toEqual([]);
    service.addHistory(localSong('local-2'));
    expect(service.listRecent()[0].songId).toBe('local-2');
    db.close();
  });
});

describe('清空历史播放记录 - IPC 全链路', () => {
  beforeEach(() => {
    mocks.handlers.clear();
    mocks.apiClearHistory.mockReset().mockResolvedValue(undefined);
    mocks.apiList.mockReset().mockResolvedValue({ playlists: [], favorites: [], recent: [] });
  });

  it('HISTORY_CLEAR 通道已注册且返回统一成功包', async () => {
    const clearHistory = vi.fn();
    registerPlaylistHandlers({ playlists: { clearHistory } as unknown as PlaylistService });
    const handler = mocks.handlers.get(IPC.HISTORY_CLEAR);
    expect(handler).toBeTypeOf('function');
    const result = await handler?.({}) as IpcResult<void>;
    expect(result).toMatchObject({ code: 0 });
    expect(clearHistory).toHaveBeenCalledTimes(1);
  });

  it('store.clearHistory 只清 recent，不动收藏/歌单/当前歌单', async () => {
    usePlaylistStore.setState({
      recent: [{ songId: 'local-1', playedAt: 1 }],
      favorites: [localSong()],
      playlists: [],
      currentPlaylistId: 'pl-1',
    });
    await usePlaylistStore.getState().clearHistory();
    expect(mocks.apiClearHistory).toHaveBeenCalledTimes(1);
    expect(usePlaylistStore.getState().recent).toEqual([]);
    expect(usePlaylistStore.getState().favorites).toHaveLength(1);
    expect(usePlaylistStore.getState().currentPlaylistId).toBe('pl-1');
  });

  it('UI 清空历史按钮带二次确认且文案声明不影响其它数据', () => {
    const page = readFileSync(resolve(__dirname, '../pages/PlaybackPage.tsx'), 'utf-8');
    expect(page).toContain('清空历史');
    expect(page).toContain('title="清空历史播放记录"');
    expect(page).toContain('播放队列与当前播放不会受影响');
    expect(page).toContain('usePlaylistStore.getState().clearHistory()');
    const preload = readFileSync(resolve(__dirname, '../../../preload/index.ts'), 'utf-8');
    expect(preload).toContain('clearHistory: () => invoke(IPC.HISTORY_CLEAR)');
    const api = readFileSync(resolve(__dirname, '../api/index.ts'), 'utf-8');
    expect(api).toContain('clearHistory: async () =>');
  });
});
