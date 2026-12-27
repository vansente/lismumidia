import { useEffect } from 'react';
import type { LyricStyle } from '@shared/types/models';
import { api } from '../api';
import { useLibraryStore } from '../store/libraryStore';
import { usePlayerStore } from '../store/playerStore';
import { useLyricStore } from '../store/lyricStore';
import { audioController } from './useAudioPlayer';

export interface UseIpcEventsOptions {
  /** 'main'=主窗口；'lyric'=桌面歌词窗 */
  mode?: 'main' | 'lyric';
}

/** 订阅主进程推送：扫描进度、快捷键/托盘控制、歌词窗状态与队列恢复 */
export function useIpcEvents(options: UseIpcEventsOptions = {}): void {
  const mode = options.mode ?? 'main';

  useEffect(() => {
    const unsubscribers: Array<() => void> = [];

    if (mode === 'lyric') {
      const applyStyle = (style: LyricStyle): void => {
        useLyricStore.getState().setDesktopStyle(style);
        document.documentElement.style.setProperty('--lyric-font-size', `${style.fontSize}px`);
        document.documentElement.style.setProperty('--lyric-color', style.color);
        document.documentElement.style.setProperty('--lyric-active-color', style.activeColor);
        document.documentElement.style.setProperty('--lyric-line-height', String(style.lineHeight));
      };
      unsubscribers.push(api.on.lyricConfig(applyStyle));
      unsubscribers.push(api.on.lyricRender((payload) => {
        useLyricStore.getState().setRemotePayload(payload);
      }));
    } else {
      unsubscribers.push(api.on.scanProgress((progress) => {
        useLibraryStore.getState().setScanProgress(progress);
      }));
      unsubscribers.push(api.on.playerControl((action) => {
        audioController.handleAction(action);
      }));
      // 迷你窗命令上行终点：真值仍在主窗口 store，命令只驱动 audioController
      unsubscribers.push(api.on.playerCommand((command) => {
        audioController.handleCommand(command);
      }));
      unsubscribers.push(api.on.lyricClosed(() => {
        useLyricStore.getState().setDesktopEnabled(false);
      }));
      unsubscribers.push(api.on.queueRestore((songs) => {
        const state = usePlayerStore.getState();
        if (!state.current && songs.length > 0) {
          state.restoreQueue(songs);
        }
      }));
    }

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [mode]);
}
