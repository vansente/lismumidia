import { create } from 'zustand';
import type { PlayHistoryItem, Playlist, Song } from '@shared/types/models';
import { historyDedupeKey } from '@shared/utils/history';
import { api } from '../api';

export interface PlaylistState {
  playlists: Playlist[];
  favorites: Song[];
  recent: PlayHistoryItem[];
  currentPlaylistId: string | null;
  reload: () => Promise<void>;
  create: (name: string) => Promise<Playlist>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  addSong: (playlistId: string, song: Song | string) => Promise<void>;
  removeSong: (playlistId: string, songId: string) => Promise<void>;
  toggleFavorite: (song: Song | string) => Promise<boolean>;
  addHistory: (song: Song | string) => Promise<void>;
  /** 只清历史播放记录；其它 store 字段（收藏/歌单/当前歌单）保持不变 */
  clearHistory: () => Promise<void>;
  /** 删除单条历史；其它 store 字段（收藏/歌单/当前歌单）保持不变 */
  removeHistoryItem: (song: Song | string) => Promise<void>;
  select: (id: string | null) => void;
}

/** 歌单/收藏/历史视图状态 */
export const usePlaylistStore = create<PlaylistState>((set, get) => ({
  playlists: [],
  favorites: [],
  recent: [],
  currentPlaylistId: null,

  reload: async () => {
    const snapshot = await api.playlist.list();
    set({
      playlists: snapshot.playlists,
      favorites: snapshot.favorites,
      recent: snapshot.recent,
    });
  },

  create: async (name) => {
    const playlist = await api.playlist.create(name);
    await get().reload();
    // 新建后自动选中，避免进入「我的歌单」时停留在未选择状态
    set({ currentPlaylistId: playlist.id });
    return playlist;
  },

  rename: async (id, name) => {
    await api.playlist.rename(id, name);
    await get().reload();
  },

  remove: async (id) => {
    await api.playlist.remove(id);
    if (get().currentPlaylistId === id) {
      set({ currentPlaylistId: null });
    }
    await get().reload();
  },

  addSong: async (playlistId, song) => {
    await api.playlist.addSong(playlistId, song);
    await get().reload();
  },

  removeSong: async (playlistId, songId) => {
    await api.playlist.removeSong(playlistId, songId);
    await get().reload();
  },

  toggleFavorite: async (song) => {
    const favorite = await api.playlist.toggleFavorite(song);
    await get().reload();
    return favorite;
  },

  addHistory: async (song) => {
    await api.playlist.addHistory(song);
    await get().reload();
  },

  clearHistory: async () => {
    await api.playlist.clearHistory();
    // 只清历史镜像：不 reload，避免覆盖收藏/歌单等其它本地状态
    set({ recent: [] });
  },

  removeHistoryItem: async (song) => {
    await api.playlist.removeHistoryItem(song);
    // 只移除单条历史镜像：不 reload，避免覆盖收藏/歌单等其它本地状态
    const songId = typeof song === 'string' ? song : song.id;
    const key = historyDedupeKey(typeof song === 'string' ? songId : song);
    set({ recent: get().recent.filter((item) => historyDedupeKey(item) !== key) });
  },

  select: (currentPlaylistId) => set({ currentPlaylistId }),
}));
