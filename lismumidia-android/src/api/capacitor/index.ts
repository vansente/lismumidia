import type { ElectronAPI, IpcResult } from '@shared/types/ipc';
import type { SavedPlaybackState, Settings, SettingsPatch, Song } from '@shared/types/models';
import { wrapIpc } from '@shared/types/ipc';
import { createEmptySnapshot } from '@shared/utils/miniState';
import { compatApi, localEvents } from './compat';
import { libraryScanner } from './library';
import { lyricService } from './lyric';
import { playlistService } from './playlist';
import { preferencesStore } from './preferences';
import { sourceManager } from './source';
import { MediaSessionPlugin, MediaStorePlugin } from './plugins';

/** 注册原生 MediaSession 命令监听（通知栏播放/暂停/切歌 → JS audioController） */
export function registerMediaSessionCommands(): void {
  if (!MediaSessionPlugin) {
    return;
  }
  try {
    MediaSessionPlugin.addListener('command', (command) => {
      localEvents.emit('player:command', command);
    });
  } catch {
    // 插件未就绪时忽略，不阻断渲染
  }
}

/** 同步播放器快照到原生前台服务与媒体通知栏 */
export function syncMediaSession(snapshot: Parameters<ElectronAPI['mini']['pushState']>[0]): void {
  if (!MediaSessionPlugin) {
    return;
  }
  // 原生通知栏需要扁平化的 title/artist，Song 快照完整保留在 current 中
  const flattened = {
    ...snapshot,
    title: snapshot.current?.title ?? '',
    artist: snapshot.current?.artist ?? '',
  };
  void MediaSessionPlugin.updateState({ snapshot: flattened }).catch(() => undefined);
}

/**
 * Capacitor 后端：实现与 Electron preload 完全一致的 ElectronAPI 契约，
 * 统一返回 IpcResult<T>={code,data?,message?}，由 api/index.ts 的 unwrap 解包。
 */
export const capacitorBackend: ElectronAPI = {
  library: {
    scan: (folders: string[]) => wrapIpc(() => libraryScanner.scan(folders)),
    importFiles: (paths: string[]) => wrapIpc(() => libraryScanner.importFiles(paths)),
    pickFiles: () => wrapIpc(() => libraryScanner.pickFiles()),
    pathForFile: (file: unknown) => libraryScanner.pathForFile(file as File),
    list: (filter: string) => wrapIpc(() => libraryScanner.list(filter)),
    remove: (id: string) => wrapIpc(() => libraryScanner.remove(id)),
    clear: () => wrapIpc(() => libraryScanner.clear()),
  },
  recommend: {
    getRankings: (options?: { force?: boolean }) => wrapIpc(() => compatApi.recommend.getRankings(options)),
    getDouyinHot: () => wrapIpc(() => compatApi.recommend.getDouyinHot()),
  },
  playlist: {
    create: (name: string) => wrapIpc(() => playlistService.create(name)),
    rename: (id: string, name: string) => wrapIpc(() => playlistService.rename(id, name)),
    remove: (id: string) => wrapIpc(() => playlistService.remove(id)),
    addSong: (playlistId: string, song: Song | string) => wrapIpc(() => playlistService.addSong(playlistId, song)),
    removeSong: (playlistId: string, songId: string) => wrapIpc(() => playlistService.removeSong(playlistId, songId)),
    list: () => wrapIpc(() => playlistService.snapshot()),
    toggleFavorite: (song: Song | string) => wrapIpc(() => playlistService.toggleFavorite(song)),
    addHistory: (song: Song | string) => wrapIpc(() => playlistService.addHistory(song)),
    historyList: () => wrapIpc(() => playlistService.historyList()),
    removeHistoryItem: (song: Song | string) => wrapIpc(() => playlistService.removeHistoryItem(song)),
    clearHistory: () => wrapIpc(() => playlistService.clearHistory()),
    saveQueue: (songIds: string[]) => wrapIpc(() => playlistService.saveQueue(songIds)),
    savePlaybackState: (state: SavedPlaybackState) => wrapIpc(() => playlistService.savePlaybackState(state)),
    loadPlaybackState: () => wrapIpc(() => playlistService.loadPlaybackState()),
  },
  source: {
    list: () => wrapIpc(() => sourceManager.list()),
    search: (keyword: string, sourceId?: string) => wrapIpc(() => sourceManager.search(keyword, sourceId)),
    resolve: (song: Song) => wrapIpc(() => sourceManager.resolve(song)),
    parseUrl: (input: string) => wrapIpc(() => sourceManager.parseUrl(input)),
    toggle: (id: string, enabled: boolean) => wrapIpc(() => sourceManager.toggle(id, enabled)),
    hotPool: () => wrapIpc(() => compatApi.source.hotPool()),
  },
  lyric: {
    get: (song: Song) => wrapIpc(() => lyricService.getForSong(song)),
    search: (song: Song) => wrapIpc(() => lyricService.searchOnline(song)),
    searchCandidates: (song: Song) => wrapIpc(() => lyricService.searchOnlineCandidates(song)),
    select: (song: Song, candidateId: string) => wrapIpc(() => lyricService.selectCandidate(song, candidateId)),
    pushState: (payload) => wrapIpc(() => compatApi.lyric.pushState(payload)),
    open: () => wrapIpc(() => compatApi.lyric.open()),
    close: () => wrapIpc(() => compatApi.lyric.close()),
    dragStart: (delta) => wrapIpc(() => compatApi.lyric.dragStart(delta)),
  },
  settings: {
    get: () => wrapIpc<Settings>(() => preferencesStore.getSettings()),
    set: (patch: SettingsPatch) => wrapIpc(() => preferencesStore.setSettings(patch)),
    pickFolder: () => wrapIpc(async () => {
      if (!MediaStorePlugin) {
        return null;
      }
      try {
        const { uri } = await MediaStorePlugin.openDirectory();
        return uri;
      } catch {
        return null;
      }
    }),
    pickImage: () => wrapIpc(async () => {
      if (!MediaStorePlugin) {
        return null;
      }
      try {
        const { uris } = await MediaStorePlugin.openImages();
        return uris[0] ?? null;
      } catch {
        return null;
      }
    }),
  },
  cache: {
    get: (song: Song) => wrapIpc(() => compatApi.cache.get(song)),
    clear: () => wrapIpc(() => compatApi.cache.clear()),
    stats: () => wrapIpc(() => compatApi.cache.stats()),
  },
  window: {
    minimize: () => wrapIpc(() => { compatApi.window.minimize(); }),
    maximize: () => wrapIpc(() => { compatApi.window.maximize(); }),
    close: () => wrapIpc(() => { compatApi.window.close(); }),
  },
  mini: {
    open: () => wrapIpc(() => { compatApi.mini.open(); }),
    close: () => wrapIpc(() => { compatApi.mini.close(); }),
    command: (command) => wrapIpc(() => { compatApi.mini.command(command); }),
    getState: () => wrapIpc(() => compatApi.mini.getState() ?? createEmptySnapshot()),
    pushState: (snapshot) => wrapIpc(() => {
      compatApi.mini.pushState(snapshot);
      syncMediaSession(snapshot);
    }),
    pushAudioLevel: (levels) => wrapIpc(() => { compatApi.mini.pushAudioLevel(levels); }),
  },
  on: compatApi.on,
};

export function toResult<T>(data: T): IpcResult<T> {
  return { code: 0, data };
}
