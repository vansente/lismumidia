import { ipcMain } from 'electron';
import type { Song } from '../../shared/types/models';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import type { PlaylistService } from '../services/PlaylistService';

export interface PlaylistHandlerDeps {
  playlists: PlaylistService;
}

/** 歌单 CRUD、收藏、历史与播放队列 handler */
export function registerPlaylistHandlers(deps: PlaylistHandlerDeps): void {
  const { playlists } = deps;

  ipcMain.handle(IPC.PLAYLIST_CREATE, (_event, name: string) => wrapIpc(() => playlists.create(name)));

  ipcMain.handle(IPC.PLAYLIST_RENAME, (_event, id: string, name: string) => wrapIpc(() => {
    playlists.rename(id, name);
    return undefined;
  }));

  ipcMain.handle(IPC.PLAYLIST_DELETE, (_event, id: string) => wrapIpc(() => {
    playlists.remove(id);
    return undefined;
  }));

  ipcMain.handle(IPC.PLAYLIST_ADD_SONG, (_event, playlistId: string, song: Song | string) => wrapIpc(() => {
    playlists.addSong(playlistId, song);
    return undefined;
  }));

  ipcMain.handle(IPC.PLAYLIST_REMOVE_SONG, (_event, playlistId: string, songId: string) => wrapIpc(() => {
    playlists.removeSong(playlistId, songId);
    return undefined;
  }));

  ipcMain.handle(IPC.PLAYLIST_LIST, () => wrapIpc(() => ({
    playlists: playlists.list(),
    favorites: playlists.listFavorites(),
    recent: playlists.listRecent(),
  })));

  ipcMain.handle(IPC.FAVORITE_TOGGLE, (_event, song: Song | string) => wrapIpc(() => playlists.toggleFavorite(song)));

  ipcMain.handle(IPC.HISTORY_ADD, (_event, song: Song | string) => wrapIpc(() => {
    playlists.addHistory(song);
    return undefined;
  }));

  ipcMain.handle(IPC.HISTORY_LIST, () => wrapIpc(() => playlists.listRecent()));

  // 只清历史播放记录；收藏/歌单/曲库/队列/磁盘文件全部保留
  ipcMain.handle(IPC.HISTORY_CLEAR, () => wrapIpc(() => {
    playlists.clearHistory();
    return undefined;
  }));

  // 删除单条历史：按曲目身份去重键匹配，收藏/歌单/曲库/队列/磁盘文件全部保留
  ipcMain.handle(IPC.HISTORY_REMOVE_ITEM, (_event, song: Song | string) => wrapIpc(() => {
    playlists.removeHistoryItem(song);
    return undefined;
  }));

  ipcMain.handle(IPC.QUEUE_SAVE, (_event, songIds: string[]) => wrapIpc(() => {
    playlists.saveQueue(songIds);
    return undefined;
  }));
}
