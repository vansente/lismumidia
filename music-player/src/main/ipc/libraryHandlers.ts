import { dialog, ipcMain } from 'electron';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import type { DatabaseService } from '../services/DatabaseService';
import type { LibraryScanner } from '../services/LibraryScanner';
import type { SettingsService } from '../services/SettingsService';
import { getMainWindow } from '../windows/mainWindow';
import log from '../utils/logger';

export interface LibraryHandlerDeps {
  db: DatabaseService;
  scanner: LibraryScanner;
  settings: SettingsService;
}

/** 曲库扫描/导入/查询/删除 handler */
export function registerLibraryHandlers(deps: LibraryHandlerDeps): void {
  const { db, scanner, settings } = deps;

  ipcMain.handle(IPC.LIB_SCAN, (_event, folders?: string[]) => wrapIpc(async () => {
    const targets = folders?.length ? folders : settings.get().musicFolders;
    if (targets.length === 0) {
      throw new Error('请先在设置中添加音乐文件夹');
    }
    return scanner.scan(targets, (progress) => {
      getMainWindow()?.webContents.send(IPC.LIB_SCAN_PROGRESS, progress);
    });
  }));

  ipcMain.handle(IPC.LIB_IMPORT, (_event, paths: string[]) => wrapIpc(async () => {
    if (!Array.isArray(paths) || paths.length === 0) {
      throw new Error('请选择要导入的歌曲或文件夹');
    }
    return scanner.importFiles(paths);
  }));

  ipcMain.handle(IPC.LIB_PICK_FILES, () => wrapIpc(async () => {
    const result = await dialog.showOpenDialog({
      title: '选择要导入的音频文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '音频文件', extensions: ['mp3', 'flac', 'm4a', 'wav', 'ogg'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return result.canceled ? [] : result.filePaths;
  }));

  ipcMain.handle(IPC.LIB_LIST, (_event, filter?: string) => wrapIpc(async () => {
    return db.listSongs(filter ?? '');
  }));

  ipcMain.handle(IPC.LIB_DELETE, (_event, id: string) => wrapIpc(async () => {
    db.deleteSong(id);
    log.info(`已从曲库移除歌曲：${id}（磁盘文件与收藏/歌单快照保留）`);
    return undefined;
  }));

  ipcMain.handle(IPC.LIB_CLEAR, () => wrapIpc(async () => {
    db.clearSongs();
    log.info('已清空曲库（只清 songs 表，磁盘文件与其它数据保留）');
    return undefined;
  }));
}
