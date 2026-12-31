import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

// Electron 28 运行时提供 webUtils，但其 d.ts 尚未声明，这里做窄范围类型补充
const webUtils = (require('electron') as unknown as {
  webUtils: { getPathForFile(file: unknown): string };
}).webUtils;
import { IPC, type ElectronAPI } from '../shared/types/ipc';

/**
 * 唯一的 IPC 暴露面：白名单方式暴露，通道全部来自 IPC 常量表。
 * 不暴露 ipcRenderer 本体，不暴露任何 Node 能力（contextIsolation 安全基线）。
 */
function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>;
}

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T): void => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const electronAPI: ElectronAPI = {
  library: {
    scan: (folders) => invoke(IPC.LIB_SCAN, folders),
    importFiles: (paths) => invoke(IPC.LIB_IMPORT, paths),
    pickFiles: () => invoke(IPC.LIB_PICK_FILES),
    pathForFile: (file) => webUtils.getPathForFile(file),
    list: (filter) => invoke(IPC.LIB_LIST, filter),
    remove: (id) => invoke(IPC.LIB_DELETE, id),
    clear: () => invoke(IPC.LIB_CLEAR),
  },
  recommend: {
    getRankings: (options) => invoke(IPC.RECOMMEND_GET_RANKINGS, options),
    getDouyinHot: () => invoke(IPC.RECOMMEND_DOUYIN_HOT),
  },
  playlist: {
    create: (name) => invoke(IPC.PLAYLIST_CREATE, name),
    rename: (id, name) => invoke(IPC.PLAYLIST_RENAME, id, name),
    remove: (id) => invoke(IPC.PLAYLIST_DELETE, id),
    addSong: (playlistId, song) => invoke(IPC.PLAYLIST_ADD_SONG, playlistId, song),
    removeSong: (playlistId, songId) => invoke(IPC.PLAYLIST_REMOVE_SONG, playlistId, songId),
    list: () => invoke(IPC.PLAYLIST_LIST),
    toggleFavorite: (song) => invoke(IPC.FAVORITE_TOGGLE, song),
    addHistory: (song) => invoke(IPC.HISTORY_ADD, song),
    historyList: () => invoke(IPC.HISTORY_LIST),
    clearHistory: () => invoke(IPC.HISTORY_CLEAR),
    removeHistoryItem: (song) => invoke(IPC.HISTORY_REMOVE_ITEM, song),
    saveQueue: (songIds) => invoke(IPC.QUEUE_SAVE, songIds),
  },
  source: {
    list: () => invoke(IPC.SOURCE_LIST),
    search: (keyword, sourceId) => invoke(IPC.SOURCE_SEARCH, keyword, sourceId),
    resolve: (song) => invoke(IPC.SOURCE_RESOLVE, song),
    parseUrl: (input) => invoke(IPC.SOURCE_PARSE_URL, input),
    toggle: (id, enabled) => invoke(IPC.SOURCE_TOGGLE, id, enabled),
    hotPool: () => invoke(IPC.SOURCE_DOUYIN_HOT_POOL),
  },
  lyric: {
    get: (song) => invoke(IPC.LYRIC_GET, song),
    search: (song) => invoke(IPC.LYRIC_SEARCH, song),
    searchCandidates: (song) => invoke(IPC.LYRIC_SEARCH_CANDIDATES, song),
    select: (song, candidateId) => invoke(IPC.LYRIC_SELECT, song, candidateId),
    pushState: (payload) => invoke(IPC.LYRIC_PUSH_STATE, payload),
    open: () => invoke(IPC.LYRIC_OPEN),
    close: () => invoke(IPC.LYRIC_CLOSE),
    dragStart: (delta) => invoke(IPC.LYRIC_DRAG_START, delta),
  },
  settings: {
    get: () => invoke(IPC.SETTINGS_GET),
    set: (patch) => invoke(IPC.SETTINGS_SET, patch),
    pickFolder: () => invoke(IPC.SETTINGS_PICK_FOLDER),
    pickImage: () => invoke(IPC.SETTINGS_PICK_IMAGE),
  },
  cache: {
    get: (song) => invoke(IPC.CACHE_GET, song),
    clear: () => invoke(IPC.CACHE_CLEAR),
    stats: () => invoke(IPC.CACHE_STATS),
  },
  window: {
    minimize: () => invoke(IPC.WINDOW_MINIMIZE),
    maximize: () => invoke(IPC.WINDOW_MAXIMIZE),
    close: () => invoke(IPC.WINDOW_CLOSE),
  },
  mini: {
    open: () => invoke(IPC.MINI_OPEN),
    close: () => invoke(IPC.MINI_CLOSE),
    command: (command) => invoke(IPC.MINI_COMMAND, command),
    getState: () => invoke(IPC.MINI_GET_STATE),
    pushState: (snapshot) => invoke(IPC.PLAYER_STATE_PUSH, snapshot),
    pushAudioLevel: (level) => invoke(IPC.PLAYER_AUDIO_LEVEL, level),
  },
  on: {
    scanProgress: (listener) => subscribe(IPC.LIB_SCAN_PROGRESS, listener),
    playerControl: (listener) => subscribe(IPC.PLAYER_CONTROL, listener),
    lyricRender: (listener) => subscribe(IPC.LYRIC_RENDER, listener),
    lyricConfig: (listener) => subscribe(IPC.LYRIC_CONFIG, listener),
    lyricClosed: (listener) => subscribe(IPC.LYRIC_CLOSED, () => listener()),
    queueRestore: (listener) => subscribe(IPC.QUEUE_RESTORE, listener),
    miniState: (listener) => subscribe(IPC.MINI_STATE, listener),
    miniClosed: (listener) => subscribe(IPC.MINI_CLOSED, () => listener()),
    playerCommand: (listener) => subscribe(IPC.PLAYER_COMMAND, listener),
    miniAudioLevel: (listener) => subscribe(IPC.MINI_AUDIO_LEVEL, listener),
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
