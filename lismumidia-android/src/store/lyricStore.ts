import { create } from 'zustand';
import type { Lyric, LyricLine, LyricStyle } from '@shared/types/models';
import type { LyricUpdatePayload } from '@shared/types/ipc';

export interface LyricState {
  lyric: Lyric | null;
  currentIndex: number;
  desktopEnabled: boolean;
  remotePayload: LyricUpdatePayload | null;
  desktopStyle: LyricStyle | null;
  setLyric: (lyric: Lyric) => void;
  setLines: (lines: LyricLine[], source?: Lyric['source']) => void;
  setCurrentIndex: (index: number) => void;
  setDesktopEnabled: (enabled: boolean) => void;
  setRemotePayload: (payload: LyricUpdatePayload) => void;
  setDesktopStyle: (style: LyricStyle) => void;
}

/** 歌词状态：内嵌歌词与桌面歌词窗共享同一份行数据 */
export const useLyricStore = create<LyricState>((set) => ({
  lyric: null,
  currentIndex: -1,
  desktopEnabled: false,
  remotePayload: null,
  desktopStyle: null,

  setLyric: (lyric) => set({ lyric, currentIndex: -1 }),
  setLines: (lines, source = 'online') => set({
    lyric: { songId: '', lines, offsetMs: 0, source },
    currentIndex: -1,
  }),
  setCurrentIndex: (currentIndex) => set({ currentIndex }),
  setDesktopEnabled: (desktopEnabled) => set({ desktopEnabled }),
  setRemotePayload: (remotePayload) => set({ remotePayload }),
  setDesktopStyle: (desktopStyle) => set({ desktopStyle }),
}));
