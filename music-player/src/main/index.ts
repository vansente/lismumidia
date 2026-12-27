import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import { IPC } from '../shared/types/ipc';
import { registerAllIpcHandlers } from './ipc';
import { MiniStateMirror } from './ipc/miniHandlers';
import { AudioCacheService } from './services/AudioCacheService';
import { DatabaseService } from './services/DatabaseService';
import { DouyinHotPoolService } from './services/DouyinHotPoolService';
import { LibraryScanner } from './services/LibraryScanner';
import { LyricService } from './services/LyricService';
import { MetadataService } from './services/MetadataService';
import { PlaylistService } from './services/PlaylistService';
import { RankingService } from './services/RankingService';
import { SettingsService } from './services/SettingsService';
import { ShortcutService } from './services/ShortcutService';
import { SourceManager } from './services/SourceManager';
import { StreamProxyService } from './services/StreamProxyService';
import { TrayService } from './services/TrayService';
import { registerBuiltInSources } from './sources';
import { createMainWindow, getMainWindow } from './windows/mainWindow';
import { closeMiniWindow } from './windows/miniWindow';
import log from './utils/logger';

// 回归修复（UPGRADE4 播放卡 00:00）：显式关闭自动播放策略，避免 AudioContext 在无用户手势时
// 进入 suspended（此时 createMediaElementSource 后的 <audio> 时长可读但时钟冻结、无声）。
// 代码层仍以「默认不 attach + 手势内 resume」为主，这里只是打包环境的额外保险。
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// 全局兜底防线：网络类瞬态错误（如 CDN 传输中途 net::ERR_CONNECTION_RESET）不应
// 升级为崩溃框退出应用。本应用无强致命依赖，任何漏网异常仅记录日志、继续运行，
// 保证用户不因单次网络抖动丢失整个应用（与 StreamProxyService 的流级降级互补）。
process.on('uncaughtException', (error: Error) => {
  if (/net::ERR_/i.test(error.message)) {
    log.warn('主进程未捕获异常（网络类瞬态错误，已忽略不退出）：', error);
    return;
  }
  log.error('主进程未捕获异常（已兜底继续运行，不退出进程）：', error);
});
process.on('unhandledRejection', (reason: unknown) => {
  log.error('主进程未处理的 Promise 拒绝（已兜底继续运行，不退出进程）：', reason);
});

// 单实例锁：避免多个进程同时写同一个曲库数据库
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  let isQuitting = false;

  app.on('second-instance', () => {
    const win = getMainWindow();
    if (win) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    // 退出时一并关闭迷你窗，避免孤儿窗口/进程残留
    closeMiniWindow();
  });

  app.whenReady().then(async () => {
    const settings = new SettingsService();
    const db = new DatabaseService(join(app.getPath('userData'), 'library.db'));
    db.init();

    const metadata = new MetadataService();
    const scanner = new LibraryScanner(metadata, db);
    const playlists = new PlaylistService(db);
    const lyricService = new LyricService(db);
    // 榜单服务纯内存缓存 30 分钟，失败按板块回退预置数据
    const ranking = new RankingService();
    const cache = new AudioCacheService(settings);
    // 缓存即入库：缓存文件落盘后按统一身份键写入曲库（与历史并库共用去重逻辑）
    cache.onCommitted = (song) => db.upsertLibraryAuto(song);
    db.setAutoLibraryEnabled(settings.get().autoLibraryEnabled);
    const proxy = new StreamProxyService(cache);
    await proxy.start();

    const sources = new SourceManager(settings, proxy);
    registerBuiltInSources(sources, settings);
    // 抖音热歌池：三平台定向检索 + TTL 30min 缓存，与既有随机播放能力隔离
    const hotPool = new DouyinHotPoolService(sources);

    const mainWindow: BrowserWindow = createMainWindow();
    const shortcuts = new ShortcutService(mainWindow);
    shortcuts.register(settings.get().shortcuts);

    const tray = new TrayService(mainWindow, {
      onControl: (action) => {
        if (action === 'quit') {
          isQuitting = true;
        }
      },
    });
    tray.create();

    registerAllIpcHandlers({
      db,
      scanner,
      playlists,
      lyricService,
      settings,
      sources,
      ranking,
      cache,
      hotPool,
      shortcuts,
      tray,
      mirror: new MiniStateMirror(),
    });

    // 恢复上次播放队列（FR-20）
    mainWindow.webContents.on('did-finish-load', () => {
      const queueIds = db.getQueue();
      if (queueIds.length > 0) {
        const songs = db.getSongsByIds(queueIds);
        if (songs.length > 0) {
          mainWindow.webContents.send(IPC.QUEUE_RESTORE, songs);
        }
      }
    });

    mainWindow.on('close', (event) => {
      if (!isQuitting && settings.get().minimizeToTray) {
        event.preventDefault();
        mainWindow.hide();
      }
    });

    app.setLoginItemSettings({ openAtLogin: settings.get().autoStart });
    log.info('lismumidia主进程已就绪');
  }).catch((error: unknown) => {
    log.error('应用启动失败', error);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('will-quit', () => {
    closeMiniWindow();
    globalShortcutCleanup();
  });
}

/** 兜底清理：避免热重载时残留全局快捷键 */
function globalShortcutCleanup(): void {
  try {
    // 动态导入以避免在 app 未 ready 时触碰 globalShortcut
    const { globalShortcut } = require('electron') as typeof import('electron');
    globalShortcut.unregisterAll();
  } catch {
    // 退出阶段忽略清理异常
  }
}
