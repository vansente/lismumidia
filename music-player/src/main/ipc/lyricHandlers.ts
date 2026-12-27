import { ipcMain } from 'electron';
import type { Song } from '../../shared/types/models';
import { IPC, wrapIpc, type LyricDragDelta, type LyricUpdatePayload } from '../../shared/types/ipc';
import type { LyricService } from '../services/LyricService';
import type { SettingsService } from '../services/SettingsService';
import {
  closeLyricWindow,
  createLyricWindow,
  handleLyricDrag,
  sendLyricConfig,
  sendLyricState,
} from '../windows/lyricWindow';
import { getMainWindow } from '../windows/mainWindow';

export interface LyricHandlerDeps {
  lyricService: LyricService;
  settings: SettingsService;
}

/** 歌词获取、桌面歌词窗生命周期、状态转发与拖拽 handler */
export function registerLyricHandlers(deps: LyricHandlerDeps): void {
  const { lyricService, settings } = deps;

  ipcMain.handle(IPC.LYRIC_GET, (_event, song: Song) => wrapIpc(async () => {
    if (!song?.id) {
      throw new Error('歌曲信息不完整，无法获取歌词');
    }
    return lyricService.getForSong(song);
  }));

  ipcMain.handle(IPC.LYRIC_SEARCH, (_event, song: Song) => wrapIpc(async () => {
    if (!song?.id || !song.title) {
      throw new Error('歌曲信息不完整，无法检索歌词');
    }
    return lyricService.searchOnline(song);
  }));

  ipcMain.handle(IPC.LYRIC_SEARCH_CANDIDATES, (_event, song: Song) => wrapIpc(async () => {
    if (!song?.id || !song.title) {
      throw new Error('歌曲信息不完整，无法检索歌词');
    }
    return lyricService.searchOnlineCandidates(song);
  }));

  ipcMain.handle(IPC.LYRIC_SELECT, (_event, song: Song, candidateId: string) => wrapIpc(async () => {
    if (!song?.id) {
      throw new Error('歌曲信息不完整，无法应用歌词');
    }
    if (typeof candidateId !== 'string' || !candidateId) {
      throw new Error('候选歌词标识无效，请重新检索');
    }
    return lyricService.selectCandidate(song, candidateId);
  }));

  ipcMain.handle(IPC.LYRIC_PUSH_STATE, (_event, payload: LyricUpdatePayload) => wrapIpc(() => {
    sendLyricState(payload);
    return undefined;
  }));

  ipcMain.handle(IPC.LYRIC_OPEN, () => wrapIpc(() => {
    const style = settings.get().lyric;
    createLyricWindow(style);
    style.enabled = true;
    settings.set({ lyric: { enabled: true } });
    return undefined;
  }));

  ipcMain.handle(IPC.LYRIC_CLOSE, () => wrapIpc(() => {
    closeLyricWindow();
    settings.set({ lyric: { enabled: false } });
    getMainWindow()?.webContents.send(IPC.LYRIC_CLOSED);
    return undefined;
  }));

  ipcMain.handle(IPC.LYRIC_DRAG_START, (_event, delta: LyricDragDelta) => wrapIpc(() => {
    handleLyricDrag(delta);
    return undefined;
  }));

  ipcMain.on(IPC.LYRIC_CONFIG, () => {
    sendLyricConfig(settings.get().lyric);
  });
}
