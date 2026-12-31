import type { Song } from '@shared/types/models';
import type { IpcResult, MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';
import { MINI_RESUME_EVENT } from '@shared/utils/audioLevel';
import { PRESET_SECTIONS, type RecommendSection } from '@shared/config/rankings';
import { IS_ANDROID } from '../platform';
import { capacitorBackend, registerMediaSessionCommands } from './capacitor';

/** 判断后端是否可用（桌面走 electronAPI，安卓走 Capacitor 后端；单测环境安全降级） */
export function isBridgeAvailable(): boolean {
  return IS_ANDROID || (typeof window !== 'undefined' && Boolean(window.electronAPI));
}

function bridge(): import('@shared/types/ipc').ElectronAPI {
  if (IS_ANDROID) {
    return capacitorBackend;
  }
  if (isBridgeAvailable()) {
    return window.electronAPI;
  }
  throw new Error('IPC 通道尚未就绪，请稍后重试');
}

if (IS_ANDROID) {
  registerMediaSessionCommands();
}

/** 统一解包 IpcResult：非 0 抛出中文错误，由 ToastHost 展示 */
export async function unwrap<T>(request: Promise<IpcResult<T>>): Promise<T> {
  const result = await request;
  if (result.code !== 0) {
    throw new Error(result.message || '操作失败，请稍后重试');
  }
  return result.data as T;
}

/** 静默持久化：桥不可用时忽略，保证纯前端单测可运行 */
function persistQueue(songIds: string[]): void {
  if (isBridgeAvailable()) {
    void bridge().playlist.saveQueue(songIds).catch(() => undefined);
  }
}

/** 统一 api 契约：方法签名与桌面版逐项一致，内部委托 Capacitor 后端 */
export const api = {
  library: {
    scan: (folders: string[]) => unwrap(bridge().library.scan(folders)),
    importFiles: (paths: string[]) => unwrap(bridge().library.importFiles(paths)),
    pickFiles: () => unwrap(bridge().library.pickFiles()),
    pathForFile: (file: File) => (isBridgeAvailable() ? bridge().library.pathForFile(file) : ''),
    list: (filter = '') => unwrap(bridge().library.list(filter)),
    remove: (id: string) => unwrap(bridge().library.remove(id)),
    clear: async () => {
      if (isBridgeAvailable()) {
        await unwrap(bridge().library.clear());
      }
    },
  },
  recommend: {
    getRankings: async (options?: { force?: boolean }): Promise<RecommendSection[]> => {
      if (!isBridgeAvailable()) {
        return PRESET_SECTIONS;
      }
      return unwrap(bridge().recommend.getRankings(options));
    },
    getDouyinHot: async (): Promise<Song[]> => {
      if (!isBridgeAvailable()) {
        return [];
      }
      return unwrap(bridge().recommend.getDouyinHot());
    },
  },
  playlist: {
    create: (name: string) => unwrap(bridge().playlist.create(name)),
    rename: (id: string, name: string) => unwrap(bridge().playlist.rename(id, name)),
    remove: (id: string) => unwrap(bridge().playlist.remove(id)),
    addSong: (playlistId: string, song: Song | string) => unwrap(bridge().playlist.addSong(playlistId, song)),
    removeSong: (playlistId: string, songId: string) => unwrap(bridge().playlist.removeSong(playlistId, songId)),
    list: () => unwrap(bridge().playlist.list()),
    toggleFavorite: (song: Song | string) => unwrap(bridge().playlist.toggleFavorite(song)),
    addHistory: (song: Song | string) => unwrap(bridge().playlist.addHistory(song)),
    historyList: () => unwrap(bridge().playlist.historyList()),
    removeHistoryItem: (song: Song | string) => unwrap(bridge().playlist.removeHistoryItem(song)),
    clearHistory: async () => {
      if (isBridgeAvailable()) {
        await unwrap(bridge().playlist.clearHistory());
      }
    },
    saveQueue: (songIds: string[]) => persistQueue(songIds),
    savePlaybackState: (state: import('@shared/types/models').SavedPlaybackState) =>
      unwrap(bridge().playlist.savePlaybackState(state)),
    loadPlaybackState: async () => {
      if (!isBridgeAvailable()) {
        return null;
      }
      return unwrap(bridge().playlist.loadPlaybackState());
    },
  },
  source: {
    list: () => unwrap(bridge().source.list()),
    search: (keyword: string, sourceId?: string) => unwrap(bridge().source.search(keyword, sourceId)),
    resolve: (song: unknown) => unwrap(bridge().source.resolve(song as never)),
    parseUrl: (input: string) => unwrap(bridge().source.parseUrl(input)),
    toggle: (id: string, enabled: boolean) => unwrap(bridge().source.toggle(id, enabled)),
    hotPool: async (): Promise<Song[]> => {
      if (!isBridgeAvailable() || !bridge().source?.hotPool) {
        return [];
      }
      try {
        return await unwrap(bridge().source.hotPool());
      } catch {
        return [];
      }
    },
  },
  lyric: {
    get: (song: unknown) => unwrap(bridge().lyric.get(song as never)),
    search: (song: unknown) => unwrap(bridge().lyric.search(song as never)),
    searchCandidates: (song: unknown) => unwrap(bridge().lyric.searchCandidates(song as never)),
    select: (song: unknown, candidateId: string) => unwrap(bridge().lyric.select(song as never, candidateId)),
    pushState: async (payload: Parameters<ReturnType<typeof bridge>['lyric']['pushState']>[0]): Promise<void> => {
      if (isBridgeAvailable()) {
        await bridge().lyric.pushState(payload).catch(() => undefined);
      }
    },
    open: () => unwrap(bridge().lyric.open()),
    close: () => unwrap(bridge().lyric.close()),
    dragStart: async (delta: Parameters<ReturnType<typeof bridge>['lyric']['dragStart']>[0]): Promise<void> => {
      if (isBridgeAvailable()) {
        await bridge().lyric.dragStart(delta).catch(() => undefined);
      }
    },
  },
  settings: {
    get: () => unwrap(bridge().settings.get()),
    set: (patch: import('@shared/types/models').SettingsPatch) => unwrap(bridge().settings.set(patch)),
    pickFolder: () => unwrap(bridge().settings.pickFolder()),
    pickImage: () => unwrap(bridge().settings.pickImage()),
  },
  cache: {
    get: async (song: Song) => {
      if (!isBridgeAvailable()) {
        return null;
      }
      return unwrap(bridge().cache.get(song));
    },
    clear: async () => {
      if (!isBridgeAvailable()) {
        return 0;
      }
      return unwrap(bridge().cache.clear());
    },
    stats: async () => {
      if (!isBridgeAvailable()) {
        return { dir: '', fileCount: 0, totalBytes: 0 };
      }
      return unwrap(bridge().cache.stats());
    },
  },
  mini: {
    open: async () => {
      if (isBridgeAvailable()) {
        await bridge().mini?.open?.().catch(() => undefined);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(MINI_RESUME_EVENT));
      }
    },
    close: async () => {
      if (isBridgeAvailable()) {
        await bridge().mini?.close?.().catch(() => undefined);
      }
    },
    command: async (command: MiniCommand) => {
      if (isBridgeAvailable()) {
        await bridge().mini?.command?.(command).catch(() => undefined);
      }
    },
    getState: async (): Promise<PlayerStateSnapshot | null> => {
      if (!isBridgeAvailable() || !bridge().mini?.getState) {
        return null;
      }
      try {
        return await unwrap(bridge().mini.getState());
      } catch {
        return null;
      }
    },
    pushState: async (snapshot: PlayerStateSnapshot) => {
      if (isBridgeAvailable()) {
        await bridge().mini?.pushState?.(snapshot).catch(() => undefined);
      }
    },
    pushAudioLevel: async (levels: number | number[]) => {
      if (isBridgeAvailable() && typeof bridge().mini?.pushAudioLevel === 'function') {
        await bridge().mini.pushAudioLevel(levels).catch(() => undefined);
      }
    },
  },
  window: {
    minimize: () => {
      if (isBridgeAvailable()) {
        void bridge().window.minimize().catch(() => undefined);
      }
    },
    maximize: () => {
      if (isBridgeAvailable()) {
        void bridge().window.maximize().catch(() => undefined);
      }
    },
    close: () => {
      if (isBridgeAvailable()) {
        void bridge().window.close().catch(() => undefined);
      }
    },
  },
  on: {
    scanProgress: (listener: Parameters<ReturnType<typeof bridge>['on']['scanProgress']>[0]) =>
      (isBridgeAvailable() ? bridge().on.scanProgress(listener) : () => undefined),
    playerControl: (listener: Parameters<ReturnType<typeof bridge>['on']['playerControl']>[0]) =>
      (isBridgeAvailable() ? bridge().on.playerControl(listener) : () => undefined),
    lyricRender: (listener: Parameters<ReturnType<typeof bridge>['on']['lyricRender']>[0]) =>
      (isBridgeAvailable() ? bridge().on.lyricRender(listener) : () => undefined),
    lyricConfig: (listener: Parameters<ReturnType<typeof bridge>['on']['lyricConfig']>[0]) =>
      (isBridgeAvailable() ? bridge().on.lyricConfig(listener) : () => undefined),
    lyricClosed: (listener: () => void) =>
      (isBridgeAvailable() ? bridge().on.lyricClosed(listener) : () => undefined),
    queueRestore: (listener: Parameters<ReturnType<typeof bridge>['on']['queueRestore']>[0]) =>
      (isBridgeAvailable() ? bridge().on.queueRestore(listener) : () => undefined),
    miniState: (listener: (snapshot: PlayerStateSnapshot) => void) =>
      (isBridgeAvailable() && bridge().on?.miniState ? bridge().on.miniState(listener) : () => undefined),
    miniClosed: (listener: () => void) =>
      (isBridgeAvailable() && bridge().on?.miniClosed ? bridge().on.miniClosed(listener) : () => undefined),
    playerCommand: (listener: (command: MiniCommand) => void) =>
      (isBridgeAvailable() && bridge().on?.playerCommand ? bridge().on.playerCommand(listener) : () => undefined),
    miniAudioLevel: (listener: (levels: number[]) => void) =>
      (isBridgeAvailable() && typeof bridge().on?.miniAudioLevel === 'function'
        ? bridge().on.miniAudioLevel(listener)
        : () => undefined),
  },
};
