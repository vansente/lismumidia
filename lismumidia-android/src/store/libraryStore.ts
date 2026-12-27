import { create } from 'zustand';
import type { Song } from '@shared/types/models';
import type { ScanProgress } from '@shared/types/ipc';
import { api } from '../api';

export interface LibraryState {
  songs: Song[];
  filter: string;
  scanProgress: ScanProgress | null;
  loading: boolean;
  reload: (filter?: string) => Promise<void>;
  setFilter: (filter: string) => void;
  setScanProgress: (progress: ScanProgress | null) => void;
  setSongs: (songs: Song[]) => void;
  addSongs: (songs: Song[]) => void;
  removeSong: (id: string) => Promise<void>;
  /** 清空曲库：只清本地列表与 songs 表，不触碰播放器队列/当前播放 */
  clearAll: () => Promise<void>;
}

/** 曲库视图状态：数据以 SQLite 为准，store 仅缓存渲染所需列表 */
export const useLibraryStore = create<LibraryState>((set, get) => ({
  songs: [],
  filter: '',
  scanProgress: null,
  loading: false,

  reload: async (filter = get().filter) => {
    set({ loading: true });
    try {
      const songs = await api.library.list(filter);
      set({ songs, filter });
    } finally {
      set({ loading: false });
    }
  },

  setFilter: (filter) => {
    set({ filter });
    void get().reload(filter);
  },

  setScanProgress: (scanProgress) => set({ scanProgress }),
  setSongs: (songs) => set({ songs }),
  addSongs: (songs) => set((state) => ({ songs: [...songs, ...state.songs] })),

  removeSong: async (id) => {
    await api.library.remove(id);
    set((state) => ({ songs: state.songs.filter((song) => song.id !== id) }));
  },

  clearAll: async () => {
    await api.library.clear();
    // 不调用 playerStore.clearQueue()：当前播放与队列是独立快照，不受曲库清空影响
    set({ songs: [] });
  },
}));
