"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
const node_path = require("node:path");
const electron = require("electron");
const node_fs = require("node:fs");
const node_url = require("node:url");
const log = require("electron-log");
const node_crypto = require("node:crypto");
const promises = require("node:fs/promises");
const fg = require("fast-glob");
const require$$1 = require("tty");
const require$$1$1 = require("util");
const require$$0 = require("os");
const fs = require("fs");
const Store = require("electron-store");
const node_http = require("node:http");
function _interopNamespaceDefault(e) {
  const n = Object.create(null, { [Symbol.toStringTag]: { value: "Module" } });
  if (e) {
    for (const k in e) {
      if (k !== "default") {
        const d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: () => e[k]
        });
      }
    }
  }
  n.default = e;
  return Object.freeze(n);
}
const fs__namespace = /* @__PURE__ */ _interopNamespaceDefault(fs);
const IPC = {
  LIB_SCAN: "library:scan",
  LIB_IMPORT: "library:import",
  LIB_PICK_FILES: "library:pick-files",
  // 文件选择对话框（FR-02 手动导入）
  LIB_LIST: "library:list",
  LIB_DELETE: "library:delete",
  LIB_SCAN_PROGRESS: "library:scan-progress",
  // 事件(main→renderer)
  PLAYLIST_CREATE: "playlist:create",
  PLAYLIST_RENAME: "playlist:rename",
  PLAYLIST_DELETE: "playlist:delete",
  PLAYLIST_ADD_SONG: "playlist:add-song",
  PLAYLIST_REMOVE_SONG: "playlist:remove-song",
  PLAYLIST_LIST: "playlist:list",
  FAVORITE_TOGGLE: "favorite:toggle",
  HISTORY_ADD: "history:add",
  HISTORY_LIST: "history:list",
  QUEUE_SAVE: "queue:save",
  SOURCE_LIST: "source:list",
  SOURCE_SEARCH: "source:search",
  SOURCE_RESOLVE: "source:resolve",
  SOURCE_PARSE_URL: "source:parse-url",
  SOURCE_TOGGLE: "source:toggle",
  LYRIC_GET: "lyric:get",
  LYRIC_PUSH_STATE: "lyric:push-state",
  // 主窗口→主进程
  LYRIC_RENDER: "lyric:render",
  // 主进程→歌词窗(事件)
  LYRIC_OPEN: "lyric:open",
  LYRIC_CLOSE: "lyric:close",
  LYRIC_DRAG_START: "lyric:drag-start",
  LYRIC_CONFIG: "lyric:config",
  SETTINGS_GET: "settings:get",
  SETTINGS_SET: "settings:set",
  SETTINGS_PICK_FOLDER: "settings:pick-folder",
  PLAYER_CONTROL: "player:control",
  // 快捷键/托盘→主窗口(事件)
  // 以下为架构时序图 4.5 与自绘标题栏所需通道，原常量表未列出，集中在此统一管理
  LYRIC_CLOSED: "lyric:closed",
  // 事件(main→主窗口)
  QUEUE_RESTORE: "queue:restore",
  // 事件(main→主窗口)，恢复上次播放队列
  WINDOW_MINIMIZE: "window:minimize",
  WINDOW_MAXIMIZE: "window:maximize",
  WINDOW_CLOSE: "window:close"
};
function ok(data) {
  return { code: 0, data };
}
function toIpcError(error) {
  if (error instanceof Error) {
    return { code: 1, message: error.message || "操作失败，请稍后重试" };
  }
  return { code: 1, message: typeof error === "string" ? error : "操作失败，请稍后重试" };
}
async function wrapIpc(fn) {
  try {
    return ok(await fn());
  } catch (error) {
    return toIpcError(error);
  }
}
let mainWindow = null;
function getPreloadPath() {
  const cjs = node_path.join(__dirname, "../preload/index.cjs");
  const js = node_path.join(__dirname, "../preload/index.js");
  return node_fs.existsSync(cjs) ? cjs : js;
}
function getRendererUrl(window2 = "") {
  const devUrl = process.env["ELECTRON_RENDERER_URL"];
  if (devUrl) {
    return window2 ? `${devUrl}?window=${window2}` : devUrl;
  }
  const html = node_url.pathToFileURL(node_path.join(__dirname, "../renderer/index.html")).href;
  return window2 ? `${html}?window=${window2}` : html;
}
function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  mainWindow = new electron.BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 620,
    frame: false,
    show: false,
    backgroundColor: "#121212",
    title: "音乐播放器",
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: false
    }
  });
  mainWindow.loadURL(getRendererUrl());
  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
    if (!process.env["ELECTRON_RENDERER_URL"]) {
      mainWindow?.maximize();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  return mainWindow;
}
function getMainWindow() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}
log.transports.file.level = "info";
log.transports.console.level = "debug";
log.transports.file.maxSize = 5 * 1024 * 1024;
log.initialize?.();
function registerLibraryHandlers(deps) {
  const { db, scanner, settings } = deps;
  electron.ipcMain.handle(IPC.LIB_SCAN, (_event, folders) => wrapIpc(async () => {
    const targets = folders?.length ? folders : settings.get().musicFolders;
    if (targets.length === 0) {
      throw new Error("请先在设置中添加音乐文件夹");
    }
    return scanner.scan(targets, (progress) => {
      getMainWindow()?.webContents.send(IPC.LIB_SCAN_PROGRESS, progress);
    });
  }));
  electron.ipcMain.handle(IPC.LIB_IMPORT, (_event, paths) => wrapIpc(async () => {
    if (!Array.isArray(paths) || paths.length === 0) {
      throw new Error("请选择要导入的歌曲或文件夹");
    }
    return scanner.importFiles(paths);
  }));
  electron.ipcMain.handle(IPC.LIB_PICK_FILES, () => wrapIpc(async () => {
    const result = await electron.dialog.showOpenDialog({
      title: "选择要导入的音频文件",
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "音频文件", extensions: ["mp3", "flac", "m4a", "wav", "ogg"] },
        { name: "所有文件", extensions: ["*"] }
      ]
    });
    return result.canceled ? [] : result.filePaths;
  }));
  electron.ipcMain.handle(IPC.LIB_LIST, (_event, filter) => wrapIpc(async () => {
    return db.listSongs(filter ?? "");
  }));
  electron.ipcMain.handle(IPC.LIB_DELETE, (_event, id) => wrapIpc(async () => {
    db.deleteSong(id);
    log.info(`已从曲库移除歌曲：${id}`);
    return void 0;
  }));
}
function registerPlaylistHandlers(deps) {
  const { playlists } = deps;
  electron.ipcMain.handle(IPC.PLAYLIST_CREATE, (_event, name) => wrapIpc(() => playlists.create(name)));
  electron.ipcMain.handle(IPC.PLAYLIST_RENAME, (_event, id, name) => wrapIpc(() => {
    playlists.rename(id, name);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.PLAYLIST_DELETE, (_event, id) => wrapIpc(() => {
    playlists.remove(id);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.PLAYLIST_ADD_SONG, (_event, playlistId, song) => wrapIpc(() => {
    playlists.addSong(playlistId, song);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.PLAYLIST_REMOVE_SONG, (_event, playlistId, songId) => wrapIpc(() => {
    playlists.removeSong(playlistId, songId);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.PLAYLIST_LIST, () => wrapIpc(() => ({
    playlists: playlists.list(),
    favorites: playlists.listFavorites(),
    recent: playlists.listRecent()
  })));
  electron.ipcMain.handle(IPC.FAVORITE_TOGGLE, (_event, song) => wrapIpc(() => playlists.toggleFavorite(song)));
  electron.ipcMain.handle(IPC.HISTORY_ADD, (_event, song) => wrapIpc(() => {
    playlists.addHistory(song);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.HISTORY_LIST, () => wrapIpc(() => playlists.listRecent()));
  electron.ipcMain.handle(IPC.QUEUE_SAVE, (_event, songIds) => wrapIpc(() => {
    playlists.saveQueue(songIds);
    return void 0;
  }));
}
function registerSourceHandlers(deps) {
  const { sources, db } = deps;
  electron.ipcMain.handle(IPC.SOURCE_LIST, () => wrapIpc(() => sources.list()));
  electron.ipcMain.handle(IPC.SOURCE_SEARCH, (_event, keyword, sourceId) => wrapIpc(async () => {
    if (!keyword?.trim()) {
      return [];
    }
    return sources.search(keyword.trim(), sourceId);
  }));
  electron.ipcMain.handle(IPC.SOURCE_RESOLVE, (_event, song) => wrapIpc(async () => {
    if (!song?.id) {
      throw new Error("歌曲信息不完整，无法解析播放地址");
    }
    const remoteUrl = await sources.resolve(song);
    db.upsertSong({ ...song, remoteUrl });
    return remoteUrl;
  }));
  electron.ipcMain.handle(IPC.SOURCE_PARSE_URL, (_event, input) => wrapIpc(async () => {
    if (!input?.trim()) {
      return null;
    }
    return sources.parseUrl(input.trim());
  }));
  electron.ipcMain.handle(IPC.SOURCE_TOGGLE, (_event, id, enabled) => wrapIpc(() => {
    sources.toggle(id, enabled);
    return void 0;
  }));
}
let lyricWindow = null;
function createLyricWindow(style) {
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.show();
    return lyricWindow;
  }
  const display = electron.screen.getPrimaryDisplay().workArea;
  const width = 760;
  const height = 240;
  lyricWindow = new electron.BrowserWindow({
    width,
    height,
    x: Math.round(display.x + (display.width - width) / 2),
    y: Math.round(display.y + 60),
    transparent: true,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: style.alwaysOnTop,
    skipTaskbar: true,
    hasShadow: false,
    opacity: style.opacity,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  lyricWindow.loadURL(getRendererUrl("lyric"));
  lyricWindow.webContents.once("did-finish-load", () => {
    sendLyricConfig(style);
  });
  lyricWindow.on("closed", () => {
    lyricWindow = null;
  });
  return lyricWindow;
}
function getLyricWindow() {
  return lyricWindow && !lyricWindow.isDestroyed() ? lyricWindow : null;
}
function sendLyricState(payload) {
  getLyricWindow()?.webContents.send(IPC.LYRIC_RENDER, payload);
}
function sendLyricConfig(style) {
  const win = getLyricWindow();
  if (!win) {
    return;
  }
  win.setAlwaysOnTop(style.alwaysOnTop);
  win.setOpacity(style.opacity);
  win.webContents.send(IPC.LYRIC_CONFIG, style);
}
function closeLyricWindow() {
  const win = getLyricWindow();
  if (win) {
    win.close();
    lyricWindow = null;
  }
}
function handleLyricDrag(delta) {
  const win = getLyricWindow();
  if (!win) {
    return;
  }
  if (typeof delta.passthrough === "boolean") {
    win.setIgnoreMouseEvents(delta.passthrough, { forward: true });
    return;
  }
  const [x, y] = win.getPosition();
  win.setPosition(x + Math.round(delta.dx), y + Math.round(delta.dy));
  log.debug(`歌词窗移动：${x + Math.round(delta.dx)},${y + Math.round(delta.dy)}`);
}
function registerLyricHandlers(deps) {
  const { lyricService, settings } = deps;
  electron.ipcMain.handle(IPC.LYRIC_GET, (_event, song) => wrapIpc(async () => {
    if (!song?.id) {
      throw new Error("歌曲信息不完整，无法获取歌词");
    }
    return lyricService.getForSong(song);
  }));
  electron.ipcMain.handle(IPC.LYRIC_PUSH_STATE, (_event, payload) => wrapIpc(() => {
    sendLyricState(payload);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.LYRIC_OPEN, () => wrapIpc(() => {
    const style = settings.get().lyric;
    createLyricWindow(style);
    style.enabled = true;
    settings.set({ lyric: { enabled: true } });
    return void 0;
  }));
  electron.ipcMain.handle(IPC.LYRIC_CLOSE, () => wrapIpc(() => {
    closeLyricWindow();
    settings.set({ lyric: { enabled: false } });
    getMainWindow()?.webContents.send(IPC.LYRIC_CLOSED);
    return void 0;
  }));
  electron.ipcMain.handle(IPC.LYRIC_DRAG_START, (_event, delta) => wrapIpc(() => {
    handleLyricDrag(delta);
    return void 0;
  }));
  electron.ipcMain.on(IPC.LYRIC_CONFIG, () => {
    sendLyricConfig(settings.get().lyric);
  });
}
function registerSettingsHandlers(deps) {
  const { settings, shortcuts, tray } = deps;
  electron.ipcMain.handle(IPC.SETTINGS_GET, () => wrapIpc(() => settings.get()));
  electron.ipcMain.handle(IPC.SETTINGS_SET, (_event, patch) => wrapIpc(() => {
    const next = settings.set(patch);
    if (patch.autoStart !== void 0) {
      electron.app.setLoginItemSettings({ openAtLogin: next.autoStart });
    }
    if (patch.shortcuts && shortcuts) {
      shortcuts.register(next.shortcuts);
    }
    if (patch.lyric) {
      sendLyricConfig(next.lyric);
    }
    if (patch.minimizeToTray !== void 0) {
      tray?.setEnabled(next.minimizeToTray);
    }
    return next;
  }));
  electron.ipcMain.handle(IPC.SETTINGS_PICK_FOLDER, () => wrapIpc(async () => {
    const result = await electron.dialog.showOpenDialog({
      properties: ["openDirectory"],
      title: "选择音乐文件夹"
    });
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  }));
  electron.ipcMain.handle(IPC.WINDOW_MINIMIZE, () => wrapIpc(() => {
    getMainWindow()?.minimize();
    return void 0;
  }));
  electron.ipcMain.handle(IPC.WINDOW_MAXIMIZE, () => wrapIpc(() => {
    const win = getMainWindow();
    if (win?.isMaximized()) {
      win.unmaximize();
    } else {
      win?.maximize();
    }
    return void 0;
  }));
  electron.ipcMain.handle(IPC.WINDOW_CLOSE, () => wrapIpc(() => {
    const win = getMainWindow();
    if (settings.get().minimizeToTray && win) {
      win.hide();
    } else {
      win?.close();
    }
    return void 0;
  }));
}
function registerAllIpcHandlers(deps) {
  registerLibraryHandlers(deps);
  registerPlaylistHandlers(deps);
  registerSourceHandlers(deps);
  registerLyricHandlers(deps);
  registerSettingsHandlers(deps);
}
const HISTORY_LIMIT = 50;
function historyDedupeKey(song) {
  if (typeof song === "string") {
    return `id:${song}`;
  }
  if ("playedAt" in song && !("title" in song)) {
    return song.song ? historyDedupeKey(song.song) : `id:${song.songId}`;
  }
  const item = song;
  const artist = (item.artist ?? "").trim().toLowerCase();
  if (item.source === "local" || !item.sourceId) {
    return `id:${item.id}`;
  }
  const identity = (item.bvid || item.title || "").trim().toLowerCase();
  return `source:${item.sourceId}:${identity}:${artist}`;
}
function toHistorySnapshot(song) {
  const snapshot = { ...song };
  delete snapshot.remoteUrl;
  if (snapshot.source === "bilibili") {
    delete snapshot.rawUrl;
  }
  return snapshot;
}
function parseHistorySnapshot(raw) {
  if (typeof raw !== "string" || !raw) {
    return void 0;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === "string" && typeof parsed.title === "string") {
      return parsed;
    }
  } catch {
  }
  return void 0;
}
function openSqliteDatabase(file) {
  const SqliteCtor = require("better-sqlite3");
  return new SqliteCtor(file);
}
function rowToSong(row) {
  return {
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    album: String(row.album),
    duration: Number(row.duration) || 0,
    bitrate: row.bitrate == null ? void 0 : Number(row.bitrate),
    source: row.source || "local",
    sourceId: row.sourceId == null ? void 0 : String(row.sourceId),
    filePath: row.filePath == null ? void 0 : String(row.filePath),
    coverPath: row.coverPath == null ? void 0 : String(row.coverPath),
    remoteUrl: row.remoteUrl == null ? void 0 : String(row.remoteUrl),
    rawUrl: row.rawUrl == null ? void 0 : String(row.rawUrl),
    bvid: row.bvid == null ? void 0 : String(row.bvid),
    size: row.size == null ? void 0 : Number(row.size),
    addedAt: Number(row.addedAt) || Date.now()
  };
}
class SqliteAdapter {
  constructor(file) {
    this.db = openSqliteDatabase(file);
    this.initSchema();
  }
  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS songs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT '',
        album TEXT NOT NULL DEFAULT '',
        duration REAL NOT NULL DEFAULT 0,
        bitrate INTEGER,
        source TEXT NOT NULL DEFAULT 'local',
        sourceId TEXT,
        filePath TEXT UNIQUE,
        coverPath TEXT,
        remoteUrl TEXT,
        rawUrl TEXT,
        bvid TEXT,
        size INTEGER,
        addedAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
      CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
      CREATE TABLE IF NOT EXISTS playlists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        isSystem INTEGER NOT NULL DEFAULT 0,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS playlist_songs (
        playlistId TEXT NOT NULL,
        songId TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        song TEXT,
        PRIMARY KEY (playlistId, songId)
      );
      -- 旧版本歌单表只有 id/位置，增量升级补 song 列，不丢既有歌曲
      ${this.playlistSongColumns().includes("song") ? "" : "ALTER TABLE playlist_songs ADD COLUMN song TEXT;"}
      CREATE TABLE IF NOT EXISTS favorites (
        songId TEXT PRIMARY KEY,
        createdAt INTEGER NOT NULL,
        song TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_favorites_time ON favorites(createdAt DESC);
      -- 旧版本收藏表只有 songId/createdAt，增量升级补 song 列，不丢既有收藏
      ${this.favoriteColumns().includes("song") ? "" : "ALTER TABLE favorites ADD COLUMN song TEXT;"}
      CREATE TABLE IF NOT EXISTS history (
        songId TEXT NOT NULL,
        playedAt INTEGER NOT NULL,
        PRIMARY KEY (songId, playedAt)
      );
      CREATE INDEX IF NOT EXISTS idx_history_time ON history(playedAt DESC);
      -- 旧版本历史表只有 songId/playedAt，增量升级时补列，不丢既有记录
      ${this.historyColumns().includes("song") ? "" : "ALTER TABLE history ADD COLUMN song TEXT;"}
      ${this.historyColumns().includes("dedupeKey") ? "" : "ALTER TABLE history ADD COLUMN dedupeKey TEXT;"}
      CREATE INDEX IF NOT EXISTS idx_history_dedupe ON history(dedupeKey);
      CREATE TABLE IF NOT EXISTS lyric_cache (
        songId TEXT PRIMARY KEY,
        lines TEXT NOT NULL,
        offsetMs INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'none',
        updatedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS queue_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        songIds TEXT NOT NULL,
        updatedAt INTEGER NOT NULL
      );
    `);
  }
  /** 读取 history 现有列，供增量迁移判断是否需要 ADD COLUMN */
  historyColumns() {
    return this.db.prepare("PRAGMA table_info(history)").all().map((row) => row.name);
  }
  /** 读取 playlist_songs 现有列，供增量迁移判断是否需要 ADD COLUMN */
  playlistSongColumns() {
    return this.db.prepare("PRAGMA table_info(playlist_songs)").all().map((row) => row.name);
  }
  /** 读取 favorites 现有列，供增量迁移判断是否需要 ADD COLUMN */
  favoriteColumns() {
    return this.db.prepare("PRAGMA table_info(favorites)").all().map((row) => row.name);
  }
  getSongs() {
    const rows = this.db.prepare("SELECT * FROM songs ORDER BY addedAt DESC").all();
    return rows.map((row) => rowToSong(row));
  }
  upsertSong(song) {
    const existing = song.filePath ? this.db.prepare("SELECT id FROM songs WHERE filePath = ?").get(song.filePath) : void 0;
    const id = existing?.id ?? song.id;
    this.db.prepare(`
      INSERT INTO songs (id,title,artist,album,duration,bitrate,source,sourceId,filePath,coverPath,remoteUrl,rawUrl,bvid,size,addedAt)
      VALUES (@id,@title,@artist,@album,@duration,@bitrate,@source,@sourceId,@filePath,@coverPath,@remoteUrl,@rawUrl,@bvid,@size,@addedAt)
      ON CONFLICT(id) DO UPDATE SET
        title=excluded.title, artist=excluded.artist, album=excluded.album,
        duration=excluded.duration, bitrate=excluded.bitrate, source=excluded.source,
        sourceId=excluded.sourceId, coverPath=excluded.coverPath,
        remoteUrl=excluded.remoteUrl, rawUrl=excluded.rawUrl, bvid=excluded.bvid,
        size=excluded.size, addedAt=excluded.addedAt
    `).run({
      id,
      title: song.title,
      artist: song.artist,
      album: song.album,
      duration: song.duration,
      bitrate: song.bitrate ?? null,
      source: song.source,
      sourceId: song.sourceId ?? null,
      filePath: song.filePath ?? null,
      coverPath: song.coverPath ?? null,
      remoteUrl: song.remoteUrl ?? null,
      rawUrl: song.rawUrl ?? null,
      bvid: song.bvid ?? null,
      size: song.size ?? null,
      addedAt: song.addedAt
    });
  }
  removeSong(id) {
    this.db.prepare("DELETE FROM songs WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM playlist_songs WHERE songId = ?").run(id);
    this.db.prepare("DELETE FROM favorites WHERE songId = ?").run(id);
    this.db.prepare("DELETE FROM lyric_cache WHERE songId = ?").run(id);
  }
  getPlaylists() {
    const rows = this.db.prepare("SELECT * FROM playlists ORDER BY createdAt ASC").all();
    return rows.map((row) => {
      const entries = this.db.prepare("SELECT songId, song FROM playlist_songs WHERE playlistId = ? ORDER BY position ASC").all(row.id);
      const snapshots = [];
      for (const entry of entries) {
        const snapshot = parseHistorySnapshot(entry.song);
        if (snapshot) {
          snapshots.push(snapshot);
        }
      }
      return {
        id: String(row.id),
        name: String(row.name),
        isSystem: Number(row.isSystem) === 1,
        songIds: entries.map((item) => item.songId),
        // 全部歌曲都有快照时才带上 songs，避免「部分有快照」导致顺序错位
        songs: snapshots.length === entries.length ? snapshots : void 0,
        createdAt: Number(row.createdAt),
        updatedAt: Number(row.updatedAt)
      };
    });
  }
  putPlaylist(playlist) {
    this.db.prepare(`
      INSERT INTO playlists (id,name,isSystem,createdAt,updatedAt)
      VALUES (@id,@name,@isSystem,@createdAt,@updatedAt)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, updatedAt=excluded.updatedAt
    `).run({
      id: playlist.id,
      name: playlist.name,
      isSystem: playlist.isSystem ? 1 : 0,
      createdAt: playlist.createdAt,
      updatedAt: playlist.updatedAt
    });
  }
  removePlaylist(id) {
    this.db.prepare("DELETE FROM playlists WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM playlist_songs WHERE playlistId = ?").run(id);
  }
  putPlaylistSong(playlistId, songId, position, snapshot) {
    this.db.prepare(`
      INSERT OR IGNORE INTO playlist_songs (playlistId,songId,position,song) VALUES (?,?,?,?)
    `).run(playlistId, songId, position, snapshot ? JSON.stringify(snapshot) : null);
  }
  removePlaylistSong(playlistId, songId) {
    this.db.prepare("DELETE FROM playlist_songs WHERE playlistId = ? AND songId = ?").run(playlistId, songId);
  }
  getFavorites() {
    const rows = this.db.prepare("SELECT songId FROM favorites ORDER BY createdAt DESC").all();
    return rows.map((row) => row.songId);
  }
  getFavoriteSnapshots() {
    const rows = this.db.prepare("SELECT songId, song FROM favorites WHERE song IS NOT NULL").all();
    const result = {};
    for (const row of rows) {
      const snapshot = parseHistorySnapshot(row.song);
      if (snapshot) {
        result[row.songId] = snapshot;
      }
    }
    return result;
  }
  setFavorite(songId, favorite, snapshot) {
    if (favorite) {
      this.db.prepare(`
        INSERT INTO favorites (songId, createdAt, song) VALUES (?,?,?)
        ON CONFLICT(songId) DO UPDATE SET createdAt=excluded.createdAt, song=excluded.song
      `).run(songId, Date.now(), snapshot ? JSON.stringify(snapshot) : null);
    } else {
      this.db.prepare("DELETE FROM favorites WHERE songId = ?").run(songId);
    }
  }
  getHistory() {
    const rows = this.db.prepare("SELECT songId,playedAt,song FROM history ORDER BY playedAt DESC LIMIT ?").all(HISTORY_LIMIT);
    return rows.map((row) => {
      const data = row;
      const snapshot = parseHistorySnapshot(data.song);
      return {
        songId: String(data.songId),
        playedAt: Number(data.playedAt),
        ...snapshot ? { song: snapshot } : {}
      };
    });
  }
  putHistory(item) {
    const key = historyDedupeKey(item);
    this.db.prepare("DELETE FROM history WHERE dedupeKey = ? OR (dedupeKey IS NULL AND songId = ?)").run(key, item.songId);
    this.db.prepare(`
      INSERT OR REPLACE INTO history (songId,playedAt,song,dedupeKey) VALUES (@songId,@playedAt,@song,@dedupeKey)
    `).run({
      songId: item.songId,
      playedAt: item.playedAt,
      song: item.song ? JSON.stringify(item.song) : null,
      dedupeKey: key
    });
    this.db.prepare(`DELETE FROM history WHERE playedAt NOT IN (
      SELECT playedAt FROM history ORDER BY playedAt DESC LIMIT ?
    )`).run(HISTORY_LIMIT);
  }
  getLyric(songId) {
    const row = this.db.prepare("SELECT * FROM lyric_cache WHERE songId = ?").get(songId);
    if (!row) {
      return null;
    }
    try {
      return {
        songId: String(row.songId),
        lines: JSON.parse(String(row.lines)),
        offsetMs: Number(row.offsetMs) || 0,
        source: row.source || "none"
      };
    } catch {
      return null;
    }
  }
  putLyric(lyric) {
    this.db.prepare(`
      INSERT INTO lyric_cache (songId,lines,offsetMs,source,updatedAt)
      VALUES (@songId,@lines,@offsetMs,@source,@updatedAt)
      ON CONFLICT(songId) DO UPDATE SET
        lines=excluded.lines, offsetMs=excluded.offsetMs,
        source=excluded.source, updatedAt=excluded.updatedAt
    `).run({
      songId: lyric.songId,
      lines: JSON.stringify(lyric.lines),
      offsetMs: lyric.offsetMs,
      source: lyric.source,
      updatedAt: Date.now()
    });
  }
  getQueue() {
    const row = this.db.prepare("SELECT songIds FROM queue_state WHERE id = 1").get();
    if (!row) {
      return [];
    }
    try {
      return JSON.parse(row.songIds);
    } catch {
      return [];
    }
  }
  putQueue(songIds) {
    this.db.prepare(`
      INSERT INTO queue_state (id,songIds,updatedAt) VALUES (1,?,?)
      ON CONFLICT(id) DO UPDATE SET songIds=excluded.songIds, updatedAt=excluded.updatedAt
    `).run(JSON.stringify(songIds), Date.now());
  }
  transaction(fn) {
    return this.db.transaction(fn)();
  }
  close() {
    this.db.close();
  }
}
class JsonAdapter {
  constructor() {
    const StoreCtor = require("electron-store");
    this.store = new StoreCtor({
      name: "library-fallback",
      defaults: {
        songs: [],
        playlists: [],
        favorites: [],
        favoriteSnapshots: {},
        history: [],
        lyricCache: {},
        queue: []
      }
    });
  }
  mutate(fn) {
    const data = {
      songs: this.store.get("songs"),
      playlists: this.store.get("playlists"),
      favorites: this.store.get("favorites"),
      favoriteSnapshots: this.store.get("favoriteSnapshots") ?? {},
      history: this.store.get("history"),
      lyricCache: this.store.get("lyricCache"),
      queue: this.store.get("queue")
    };
    fn(data);
    this.store.set(data);
  }
  getSongs() {
    return [...this.store.get("songs")];
  }
  upsertSong(song) {
    this.mutate((data) => {
      const index = data.songs.findIndex((item) => item.id === song.id || song.filePath && item.filePath === song.filePath);
      if (index >= 0) {
        data.songs[index] = { ...data.songs[index], ...song, id: data.songs[index].id };
      } else {
        data.songs.push(song);
      }
    });
  }
  removeSong(id) {
    this.mutate((data) => {
      data.songs = data.songs.filter((song) => song.id !== id);
      data.playlists.forEach((playlist) => {
        playlist.songIds = playlist.songIds.filter((songId) => songId !== id);
        if (playlist.songs) {
          playlist.songs = playlist.songs.filter((song) => song.id !== id);
        }
      });
      data.favorites = data.favorites.filter((songId) => songId !== id);
      const nextSnapshots = { ...data.favoriteSnapshots };
      delete nextSnapshots[id];
      data.favoriteSnapshots = nextSnapshots;
      delete data.lyricCache[id];
    });
  }
  getPlaylists() {
    return this.store.get("playlists").map((playlist) => ({
      ...playlist,
      songIds: [...playlist.songIds],
      ...playlist.songs ? { songs: [...playlist.songs] } : {}
    }));
  }
  putPlaylist(playlist) {
    this.mutate((data) => {
      const index = data.playlists.findIndex((item) => item.id === playlist.id);
      if (index >= 0) {
        data.playlists[index] = { ...data.playlists[index], ...playlist };
      } else {
        data.playlists.push({ ...playlist, songIds: [...playlist.songIds] });
      }
    });
  }
  removePlaylist(id) {
    this.mutate((data) => {
      data.playlists = data.playlists.filter((playlist) => playlist.id !== id);
    });
  }
  putPlaylistSong(playlistId, songId, _position, snapshot) {
    this.mutate((data) => {
      const playlist = data.playlists.find((item) => item.id === playlistId);
      if (playlist && !playlist.songIds.includes(songId)) {
        playlist.songIds.push(songId);
        if (snapshot) {
          playlist.songs = [...playlist.songs ?? [], snapshot];
        }
        playlist.updatedAt = Date.now();
      }
    });
  }
  removePlaylistSong(playlistId, songId) {
    this.mutate((data) => {
      const playlist = data.playlists.find((item) => item.id === playlistId);
      if (playlist) {
        playlist.songIds = playlist.songIds.filter((id) => id !== songId);
        if (playlist.songs) {
          playlist.songs = playlist.songs.filter((song) => song.id !== songId);
        }
        playlist.updatedAt = Date.now();
      }
    });
  }
  getFavorites() {
    return [...this.store.get("favorites")];
  }
  getFavoriteSnapshots() {
    return { ...this.store.get("favoriteSnapshots") ?? {} };
  }
  setFavorite(songId, favorite, snapshot) {
    this.mutate((data) => {
      data.favorites = favorite ? Array.from(/* @__PURE__ */ new Set([songId, ...data.favorites])) : data.favorites.filter((id) => id !== songId);
      if (favorite && snapshot) {
        data.favoriteSnapshots = { ...data.favoriteSnapshots, [songId]: snapshot };
      } else if (!favorite) {
        const next = { ...data.favoriteSnapshots };
        delete next[songId];
        data.favoriteSnapshots = next;
      }
    });
  }
  getHistory() {
    const seen = /* @__PURE__ */ new Set();
    return this.store.get("history").filter((entry) => {
      const key = historyDedupeKey(entry);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    }).slice(0, HISTORY_LIMIT);
  }
  putHistory(item) {
    const key = historyDedupeKey(item);
    this.mutate((data) => {
      data.history = [item, ...data.history.filter((entry) => historyDedupeKey(entry) !== key)].sort((a, b) => b.playedAt - a.playedAt).slice(0, HISTORY_LIMIT);
    });
  }
  getLyric(songId) {
    return this.store.get("lyricCache")[songId] ?? null;
  }
  putLyric(lyric) {
    this.mutate((data) => {
      data.lyricCache[lyric.songId] = lyric;
    });
  }
  getQueue() {
    return [...this.store.get("queue")];
  }
  putQueue(songIds) {
    this.mutate((data) => {
      data.queue = [...songIds];
    });
  }
  transaction(fn) {
    return fn();
  }
  close() {
  }
}
class DatabaseService {
  constructor(dbFile) {
    this.adapter = null;
    this.dbFile = dbFile;
  }
  init() {
    if (this.adapter) {
      return;
    }
    try {
      this.adapter = new SqliteAdapter(this.dbFile);
    } catch {
      this.adapter = new JsonAdapter();
    }
  }
  getAdapter() {
    if (!this.adapter) {
      this.init();
    }
    return this.adapter;
  }
  upsertSong(song) {
    this.getAdapter().upsertSong(song);
  }
  listSongs(filter = "") {
    const keyword = filter.trim().toLowerCase();
    const songs = this.getAdapter().getSongs();
    if (!keyword) {
      return songs;
    }
    return songs.filter(
      (song) => [song.title, song.artist, song.album].some((field) => field.toLowerCase().includes(keyword))
    );
  }
  deleteSong(id) {
    this.getAdapter().removeSong(id);
  }
  createPlaylist(name, isSystem = false) {
    const now = Date.now();
    const playlist = {
      id: node_crypto.randomUUID(),
      name,
      songIds: [],
      isSystem,
      createdAt: now,
      updatedAt: now
    };
    this.getAdapter().putPlaylist(playlist);
    return playlist;
  }
  renamePlaylist(id, name) {
    const playlist = this.getAdapter().getPlaylists().find((item) => item.id === id);
    if (!playlist) {
      throw new Error("歌单不存在，可能已被删除");
    }
    this.getAdapter().putPlaylist({ ...playlist, name, updatedAt: Date.now() });
  }
  deletePlaylist(id) {
    const playlist = this.getAdapter().getPlaylists().find((item) => item.id === id);
    if (playlist?.isSystem) {
      throw new Error("系统歌单不可删除");
    }
    this.getAdapter().removePlaylist(id);
  }
  /**
   * 加入歌单：优先持久化完整 Song 快照。网络/B站歌曲不在本地曲库，
   * 只存 songId 会导致「我的歌单」打开后无法还原歌曲而显示为空。
   * 仅传 id 的旧调用方从曲库补全快照，保持向后兼容。
   */
  addToPlaylist(playlistId, song) {
    const adapter = this.getAdapter();
    const playlist = adapter.getPlaylists().find((item) => item.id === playlistId);
    if (!playlist) {
      throw new Error("歌单不存在，可能已被删除");
    }
    const songId = typeof song === "string" ? song : song.id;
    const snapshot = typeof song === "string" ? this.getSongsByIds([song])[0] : song;
    adapter.putPlaylistSong(
      playlistId,
      songId,
      playlist.songIds.length,
      snapshot ? toHistorySnapshot(snapshot) : void 0
    );
    const refreshed = adapter.getPlaylists().find((item) => item.id === playlistId);
    if (refreshed) {
      adapter.putPlaylist({ ...refreshed, updatedAt: Date.now() });
    }
  }
  removeFromPlaylist(playlistId, songId) {
    this.getAdapter().removePlaylistSong(playlistId, songId);
  }
  listPlaylists() {
    return this.getAdapter().getPlaylists();
  }
  /**
   * 切换收藏：优先持久化完整 Song 快照，网络/B站歌曲不在本地曲库，
   * 必须存快照才能在「我喜欢」中还原标题/歌手/音源并重新 resolve 播放。
   * 仅传 id 的旧调用方从曲库补全快照，保持向后兼容。
   */
  toggleFavorite(song) {
    const adapter = this.getAdapter();
    const songId = typeof song === "string" ? song : song.id;
    const currentlyFavorite = adapter.getFavorites().includes(songId);
    if (currentlyFavorite) {
      adapter.setFavorite(songId, false);
      return false;
    }
    const snapshot = typeof song === "string" ? this.getSongsByIds([song])[0] : song;
    adapter.setFavorite(songId, true, snapshot ? toHistorySnapshot(snapshot) : void 0);
    return true;
  }
  listFavorites() {
    const adapter = this.getAdapter();
    const favoriteIds = adapter.getFavorites();
    const snapshots = adapter.getFavoriteSnapshots();
    const songsById = new Map(adapter.getSongs().map((song) => [song.id, song]));
    return favoriteIds.map((id) => snapshots[id] ?? songsById.get(id)).filter((song) => Boolean(song));
  }
  /**
   * 写入历史：优先持久化完整 Song 快照；仅传 id 的旧调用方仍可用，
   * 此时从曲库补全快照，本地/网络歌曲都可在「最近播放」正确显示。
   */
  addHistory(song) {
    const songId = typeof song === "string" ? song : song.id;
    const snapshot = typeof song === "string" ? this.getSongsByIds([song])[0] : song;
    this.getAdapter().putHistory({
      songId,
      playedAt: Date.now(),
      ...snapshot ? { song: toHistorySnapshot(snapshot) } : {}
    });
  }
  listRecent() {
    return this.getAdapter().getHistory();
  }
  saveLyric(lyric) {
    this.getAdapter().putLyric(lyric);
  }
  getLyric(songId) {
    return this.getAdapter().getLyric(songId);
  }
  saveQueue(songIds) {
    this.getAdapter().putQueue(songIds);
  }
  getQueue() {
    return this.getAdapter().getQueue();
  }
  getSongsByIds(ids) {
    const map = new Map(this.getAdapter().getSongs().map((song) => [song.id, song]));
    return ids.map((id) => map.get(id)).filter((song) => Boolean(song));
  }
  /** 批量写入走事务，万首曲库扫描时显著减少磁盘提交次数 */
  transaction(fn) {
    return this.getAdapter().transaction(fn);
  }
  close() {
    this.adapter?.close();
    this.adapter = null;
  }
  /** 供 IPC handler 复用：返回统一的失败提示文本 */
  static describeError(error) {
    return error instanceof Error ? error.message : String(error);
  }
}
const AUDIO_EXTENSIONS = ["mp3", "flac", "m4a", "wav", "ogg"];
const AUDIO_GLOB_PATTERN = `**/*.{${AUDIO_EXTENSIONS.join(",")}}`;
function normalizePath(input) {
  return node_path.resolve(input.replace(/\//g, "\\"));
}
function isAudioFile(filePath) {
  const ext = node_path.extname(filePath).replace(".", "").toLowerCase();
  return AUDIO_EXTENSIONS.includes(ext);
}
function displayNameFromPath(filePath) {
  const name = node_path.basename(filePath, node_path.extname(filePath));
  return name.replace(/^\s*\d{1,3}[\s._-]+/, "").trim() || "未知歌曲";
}
function safeFileName(input) {
  return input.replace(/[<>:"|?*\\/\x00-\x1f]/g, "_").slice(0, 120) || "cover";
}
class LibraryScanner {
  constructor(meta, db) {
    this.meta = meta;
    this.db = db;
  }
  /** 扫描配置的音乐文件夹，每 50 首提交一次事务并回报进度 */
  async scan(folders, onProgress) {
    const files = [];
    for (const folder of folders) {
      if (!folder) {
        continue;
      }
      const base = folder.replace(/\\/g, "/").replace(/\/+$/, "");
      try {
        const matches = await fg(`${base}/${AUDIO_GLOB_PATTERN}`, {
          onlyFiles: true,
          followSymbolicLinks: false
        });
        files.push(...matches.map((file) => normalizePath(file)));
      } catch (error) {
        log.warn(`扫描文件夹失败：${folder}`, error);
      }
    }
    const uniqueFiles = Array.from(new Set(files)).filter(isAudioFile);
    const existing = /* @__PURE__ */ new Map();
    this.db.listSongs().forEach((song) => {
      if (song.filePath) {
        existing.set(song.filePath, song);
      }
    });
    onProgress({ scanned: 0, total: uniqueFiles.length, currentFile: "" });
    let added = 0;
    let updated = 0;
    for (let offset = 0; offset < uniqueFiles.length; offset += 50) {
      const batch = uniqueFiles.slice(offset, offset + 50);
      const prepared = [];
      for (const filePath of batch) {
        const previous = existing.get(filePath);
        prepared.push(await this.buildSong(filePath, previous));
      }
      this.db.transaction(() => {
        prepared.forEach((song) => this.db.upsertSong(song));
      });
      prepared.forEach((song) => {
        if (song.filePath && existing.has(song.filePath)) {
          updated += 1;
        } else {
          added += 1;
        }
      });
      onProgress({
        scanned: Math.min(offset + batch.length, uniqueFiles.length),
        total: uniqueFiles.length,
        currentFile: batch[batch.length - 1] ?? ""
      });
    }
    const present = new Set(uniqueFiles);
    let removed = 0;
    const stale = Array.from(existing.keys()).filter((filePath) => !present.has(filePath));
    this.db.transaction(() => {
      stale.forEach((filePath) => {
        const song = existing.get(filePath);
        if (song) {
          this.db.deleteSong(song.id);
          removed += 1;
        }
      });
    });
    return { added, updated, removed };
  }
  /** 手动导入单曲或文件夹 */
  async importFiles(paths) {
    const files = [];
    for (const input of paths) {
      const normalized = normalizePath(input);
      try {
        const info = await promises.stat(normalized);
        if (info.isDirectory()) {
          const base = normalized.replace(/\\/g, "/");
          const matches = await fg(`${base}/${AUDIO_GLOB_PATTERN}`, {
            onlyFiles: true
          });
          files.push(...matches.map((file) => normalizePath(file)));
        } else if (isAudioFile(normalized)) {
          files.push(normalized);
        }
      } catch (error) {
        log.warn(`导入路径不可用：${normalized}`, error);
      }
    }
    const existing = /* @__PURE__ */ new Map();
    this.db.listSongs().forEach((song) => {
      if (song.filePath) {
        existing.set(song.filePath, song);
      }
    });
    const imported = [];
    for (const filePath of Array.from(new Set(files))) {
      const song = await this.buildSong(filePath, existing.get(filePath));
      this.db.upsertSong(song);
      imported.push(song);
    }
    return imported;
  }
  /** 构造歌曲记录：元数据优先，保留已有 id 与 addedAt 避免重复与历史断裂 */
  async buildSong(filePath, previous) {
    const tags = await this.meta.readTags(filePath);
    const coverPath = previous?.coverPath || await this.meta.extractCover(filePath);
    return {
      id: previous?.id ?? node_crypto.randomUUID(),
      title: tags.title || displayName(filePath),
      artist: tags.artist ?? "",
      album: tags.album ?? "",
      duration: tags.duration ?? 0,
      bitrate: tags.bitrate,
      source: "local",
      sourceId: void 0,
      filePath,
      coverPath: coverPath || void 0,
      remoteUrl: void 0,
      rawUrl: void 0,
      bvid: void 0,
      size: void 0,
      addedAt: previous?.addedAt ?? Date.now()
    };
  }
}
function displayName(filePath) {
  const name = filePath.split(/[\\/]/).pop() ?? filePath;
  return name.replace(/\.[^.]+$/, "").replace(/^\s*\d{1,3}[\s._-]+/, "").trim() || "未知歌曲";
}
function parseLrc(source) {
  const lines = [];
  let offsetMs = 0;
  const timeTag = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  source.split(/\r?\n/).forEach((rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      return;
    }
    const offsetMatch = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(trimmed);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]);
      return;
    }
    if (/^\[(ar|ti|al|by|tool|length|re|ve):/i.test(trimmed)) {
      return;
    }
    timeTag.lastIndex = 0;
    const stamps = [];
    let match = null;
    while ((match = timeTag.exec(trimmed)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fractionText = match[3] ?? "0";
      const fraction = Number(fractionText) / Math.pow(10, fractionText.length);
      stamps.push(minutes * 60 + seconds + fraction);
    }
    if (stamps.length === 0) {
      return;
    }
    const text = trimmed.replace(timeTag, "").trim();
    stamps.forEach((time) => {
      lines.push({ time, text });
    });
  });
  lines.sort((a, b) => a.time - b.time);
  const merged = [];
  lines.forEach((line) => {
    const previous = merged[merged.length - 1];
    if (previous && Math.abs(previous.time - line.time) < 1e-3) {
      if (!previous.text) {
        previous.text = line.text;
      }
      return;
    }
    merged.push({ ...line });
  });
  return { lines: merged, offsetMs, source: merged.length > 0 ? "online" : "none" };
}
const NOISE_KEYWORDS = [
  "高清",
  "标清",
  "超清",
  "蓝光",
  "无损",
  "Hi-Res",
  "HiRes",
  "无损音质",
  "高音质",
  "完整版",
  "完整",
  "纯享",
  "纯音乐",
  "字幕",
  "歌词版",
  "歌词",
  "现场版",
  "MV",
  "LIVE",
  "Live",
  "翻唱",
  "Cover",
  "翻自",
  "原唱",
  "伴奏",
  "Karaoke",
  "Official",
  "Audio",
  "Video",
  "Visualizer",
  "Lyrics",
  "MV版",
  "4K",
  "8K",
  "1080P",
  "720P",
  "480P",
  "360P"
];
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function cleanTitleForLyricSearch(raw) {
  const original = (raw ?? "").toString();
  let text = original;
  text = text.replace(/《([^》]*)》/g, " $1 ");
  text = text.replace(/【[^【】]*】/g, " ");
  text = text.replace(/〔[^〔〕]*〕/g, " ");
  text = text.replace(/（[^（]*）/g, " ");
  text = text.replace(/\([^)]*\)/g, " ");
  text = text.replace(/\[[^\]]*\]/g, " ");
  text = text.replace(/\s*(?:feat\.?|ft\.?|featuring)\s*[^\s].*$/i, " ");
  const sortedKeywords = [...NOISE_KEYWORDS].sort((a, b) => b.length - a.length);
  for (const keyword of sortedKeywords) {
    text = text.replace(new RegExp(`${escapeRegExp(keyword)}\\s*版?`, "gi"), " ");
  }
  text = text.replace(/(^|\s)(版|版本)(?=\s|$)/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) {
    return original.trim();
  }
  return text;
}
class SourceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "SourceError";
    Object.setPrototypeOf(this, SourceError.prototype);
  }
}
const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
async function httpRequest(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 12e3);
  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        Accept: "application/json, text/plain, */*",
        ...options.headers ?? {}
      },
      body: options.body,
      signal: controller.signal
    });
    if (!response.ok) {
      throw new SourceError("NETWORK", `网络请求失败（HTTP ${response.status}），请稍后重试`);
    }
    return response;
  } catch (error) {
    if (error instanceof SourceError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new SourceError("NETWORK", "网络请求超时，请检查网络连接后重试");
    }
    throw new SourceError("NETWORK", "无法连接网络服务，请检查网络连接后重试");
  } finally {
    clearTimeout(timeout);
  }
}
async function httpJson(url, options = {}) {
  const response = await httpRequest(url, options);
  try {
    return await response.json();
  } catch {
    throw new SourceError("PARSE", "网络服务返回的数据格式异常，请稍后重试");
  }
}
async function httpText(url, options = {}) {
  const response = await httpRequest(url, options);
  return response.text();
}
const LRCLIB_BASE = "https://lrclib.net";
const DURATION_MATCH_TOLERANCE_SECONDS = 5;
function pickBestLrclibResult(results, durationSeconds) {
  const list = (results ?? []).filter(
    (item) => Boolean(item.syncedLyrics?.trim()) || Boolean(item.plainLyrics?.trim())
  );
  if (list.length === 0) {
    return null;
  }
  const withSynced = list.filter((item) => Boolean(item.syncedLyrics?.trim()));
  const withPlain = list.filter((item) => !item.syncedLyrics?.trim() && Boolean(item.plainLyrics?.trim()));
  const pick = (pool) => {
    if (pool.length === 0) {
      return null;
    }
    if (durationSeconds > 0) {
      const near = pool.find(
        (item) => Math.abs((item.duration ?? 0) - durationSeconds) < DURATION_MATCH_TOLERANCE_SECONDS
      );
      if (near) {
        return near;
      }
    }
    return pool[0];
  };
  return pick(withSynced) ?? pick(withPlain);
}
class LyricService {
  constructor(db) {
    this.db = db;
  }
  async getForSong(song) {
    const cached = this.db.getLyric(song.id);
    if (cached) {
      return cached;
    }
    const local = await this.readLocalLrc(song);
    if (local && local.lines.length > 0) {
      this.db.saveLyric(local);
      return local;
    }
    const online = await this.fetchOnline(song);
    if (online && online.lines.length > 0) {
      this.db.saveLyric(online);
      return online;
    }
    return { songId: song.id, lines: [], offsetMs: 0, source: "none" };
  }
  /** 读取同目录同名 .lrc 文件 */
  async readLocalLrc(song) {
    if (!song.filePath) {
      return null;
    }
    const lrcPath = node_path.join(
      node_path.dirname(song.filePath),
      `${node_path.basename(song.filePath, node_path.extname(song.filePath))}.lrc`
    );
    try {
      const text = await promises.readFile(lrcPath, "utf-8");
      const parsed = parseLrc(text);
      return {
        songId: song.id,
        lines: parsed.lines,
        offsetMs: parsed.offsetMs,
        source: parsed.lines.length > 0 ? "local" : "none"
      };
    } catch {
      return null;
    }
  }
  /** LRCLIB 公开歌词接口（免鉴权）：多策略请求 + 全链路降级，任何失败返回 null 不阻塞播放 */
  async fetchOnline(song) {
    if (!song.title) {
      return null;
    }
    const trackName = cleanTitleForLyricSearch(song.title);
    const artistName = song.artist?.trim() ?? "";
    const albumName = song.album?.trim() ?? "";
    const lyricFromPayload = (payload) => {
      let text = payload.syncedLyrics ?? "";
      if (!text && payload.plainLyrics) {
        text = `[00:00.00]${payload.plainLyrics.replace(/\n/g, " ")}`;
      }
      if (!text) {
        return null;
      }
      const parsed = parseLrc(text);
      if (parsed.lines.length === 0) {
        return null;
      }
      return {
        songId: song.id,
        lines: parsed.lines,
        offsetMs: parsed.offsetMs,
        source: "online"
      };
    };
    const getAttempts = [
      {
        track_name: trackName,
        ...artistName ? { artist_name: artistName } : {},
        ...albumName ? { album_name: albumName } : {}
      },
      { track_name: trackName }
    ];
    for (const params of getAttempts) {
      try {
        const payload = await httpJson(
          `${LRCLIB_BASE}/api/get?${new URLSearchParams(params).toString()}`
        );
        const lyric = lyricFromPayload(payload);
        if (lyric) {
          return lyric;
        }
        log.warn(`LRCLIB 精确匹配无歌词（track=${trackName}），尝试下一策略`);
      } catch (error) {
        log.warn(`LRCLIB /api/get 请求失败（track=${trackName}），尝试下一策略`, error);
      }
    }
    try {
      const query = new URLSearchParams({ track_name: trackName });
      const results = await httpJson(
        `${LRCLIB_BASE}/api/search?${query.toString()}`
      );
      const best = pickBestLrclibResult(results, song.duration);
      const lyric = best ? lyricFromPayload(best) : null;
      if (lyric) {
        return lyric;
      }
      log.warn(`LRCLIB 模糊搜索无可用歌词（track=${trackName}）`);
    } catch (error) {
      log.warn(`LRCLIB /api/search 模糊搜索失败（track=${trackName}）`, error);
    }
    return null;
  }
  static {
    this.textFetcher = httpText;
  }
}
const defaultMessages = "End-Of-Stream";
class EndOfStreamError extends Error {
  constructor() {
    super(defaultMessages);
  }
}
class AbstractStreamReader {
  constructor() {
    this.maxStreamReadSize = 1 * 1024 * 1024;
    this.endOfStream = false;
    this.peekQueue = [];
  }
  async peek(uint8Array, offset, length) {
    const bytesRead = await this.read(uint8Array, offset, length);
    this.peekQueue.push(uint8Array.subarray(offset, offset + bytesRead));
    return bytesRead;
  }
  async read(buffer, offset, length) {
    if (length === 0) {
      return 0;
    }
    let bytesRead = this.readFromPeekBuffer(buffer, offset, length);
    bytesRead += await this.readRemainderFromStream(buffer, offset + bytesRead, length - bytesRead);
    if (bytesRead === 0) {
      throw new EndOfStreamError();
    }
    return bytesRead;
  }
  /**
   * Read chunk from stream
   * @param buffer - Target Uint8Array (or Buffer) to store data read from stream in
   * @param offset - Offset target
   * @param length - Number of bytes to read
   * @returns Number of bytes read
   */
  readFromPeekBuffer(buffer, offset, length) {
    let remaining = length;
    let bytesRead = 0;
    while (this.peekQueue.length > 0 && remaining > 0) {
      const peekData = this.peekQueue.pop();
      if (!peekData)
        throw new Error("peekData should be defined");
      const lenCopy = Math.min(peekData.length, remaining);
      buffer.set(peekData.subarray(0, lenCopy), offset + bytesRead);
      bytesRead += lenCopy;
      remaining -= lenCopy;
      if (lenCopy < peekData.length) {
        this.peekQueue.push(peekData.subarray(lenCopy));
      }
    }
    return bytesRead;
  }
  async readRemainderFromStream(buffer, offset, initialRemaining) {
    let remaining = initialRemaining;
    let bytesRead = 0;
    while (remaining > 0 && !this.endOfStream) {
      const reqLen = Math.min(remaining, this.maxStreamReadSize);
      const chunkLen = await this.readFromStream(buffer, offset + bytesRead, reqLen);
      if (chunkLen === 0)
        break;
      bytesRead += chunkLen;
      remaining -= chunkLen;
    }
    return bytesRead;
  }
}
class WebStreamReader extends AbstractStreamReader {
  constructor(stream) {
    super();
    this.reader = stream.getReader({ mode: "byob" });
  }
  async readFromStream(buffer, offset, length) {
    if (this.endOfStream) {
      throw new EndOfStreamError();
    }
    const result = await this.reader.read(new Uint8Array(length));
    if (result.done) {
      this.endOfStream = result.done;
    }
    if (result.value) {
      buffer.set(result.value, offset);
      return result.value.byteLength;
    }
    return 0;
  }
  abort() {
    return this.reader.cancel();
  }
  async close() {
    await this.abort();
    this.reader.releaseLock();
  }
}
let AbstractTokenizer$1 = class AbstractTokenizer {
  /**
   * Constructor
   * @param options Tokenizer options
   * @protected
   */
  constructor(options) {
    this.position = 0;
    this.numBuffer = new Uint8Array(8);
    this.fileInfo = options?.fileInfo ?? {};
    this.onClose = options?.onClose;
  }
  /**
   * Read a token from the tokenizer-stream
   * @param token - The token to read
   * @param position - If provided, the desired position in the tokenizer-stream
   * @returns Promise with token data
   */
  async readToken(token, position = this.position) {
    const uint8Array = new Uint8Array(token.len);
    const len = await this.readBuffer(uint8Array, { position });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(uint8Array, 0);
  }
  /**
   * Peek a token from the tokenizer-stream.
   * @param token - Token to peek from the tokenizer-stream.
   * @param position - Offset where to begin reading within the file. If position is null, data will be read from the current file position.
   * @returns Promise with token data
   */
  async peekToken(token, position = this.position) {
    const uint8Array = new Uint8Array(token.len);
    const len = await this.peekBuffer(uint8Array, { position });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(uint8Array, 0);
  }
  /**
   * Read a numeric token from the stream
   * @param token - Numeric token
   * @returns Promise with number
   */
  async readNumber(token) {
    const len = await this.readBuffer(this.numBuffer, { length: token.len });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(this.numBuffer, 0);
  }
  /**
   * Read a numeric token from the stream
   * @param token - Numeric token
   * @returns Promise with number
   */
  async peekNumber(token) {
    const len = await this.peekBuffer(this.numBuffer, { length: token.len });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(this.numBuffer, 0);
  }
  /**
   * Ignore number of bytes, advances the pointer in under tokenizer-stream.
   * @param length - Number of bytes to ignore
   * @return resolves the number of bytes ignored, equals length if this available, otherwise the number of bytes available
   */
  async ignore(length) {
    if (this.fileInfo.size !== void 0) {
      const bytesLeft = this.fileInfo.size - this.position;
      if (length > bytesLeft) {
        this.position += bytesLeft;
        return bytesLeft;
      }
    }
    this.position += length;
    return length;
  }
  async close() {
    await this.onClose?.();
  }
  normalizeOptions(uint8Array, options) {
    if (options && options.position !== void 0 && options.position < this.position) {
      throw new Error("`options.position` must be equal or greater than `tokenizer.position`");
    }
    if (options) {
      return {
        mayBeLess: options.mayBeLess === true,
        offset: options.offset ? options.offset : 0,
        length: options.length ? options.length : uint8Array.length - (options.offset ? options.offset : 0),
        position: options.position ? options.position : this.position
      };
    }
    return {
      mayBeLess: false,
      offset: 0,
      length: uint8Array.length,
      position: this.position
    };
  }
};
let BufferTokenizer$1 = class BufferTokenizer extends AbstractTokenizer$1 {
  /**
   * Construct BufferTokenizer
   * @param uint8Array - Uint8Array to tokenize
   * @param options Tokenizer options
   */
  constructor(uint8Array, options) {
    super(options);
    this.uint8Array = uint8Array;
    this.fileInfo.size = this.fileInfo.size ? this.fileInfo.size : uint8Array.length;
  }
  /**
   * Read buffer from tokenizer
   * @param uint8Array - Uint8Array to tokenize
   * @param options - Read behaviour options
   * @returns {Promise<number>}
   */
  async readBuffer(uint8Array, options) {
    if (options?.position) {
      if (options.position < this.position) {
        throw new Error("`options.position` must be equal or greater than `tokenizer.position`");
      }
      this.position = options.position;
    }
    const bytesRead = await this.peekBuffer(uint8Array, options);
    this.position += bytesRead;
    return bytesRead;
  }
  /**
   * Peek (read ahead) buffer from tokenizer
   * @param uint8Array
   * @param options - Read behaviour options
   * @returns {Promise<number>}
   */
  async peekBuffer(uint8Array, options) {
    const normOptions = this.normalizeOptions(uint8Array, options);
    const bytes2read = Math.min(this.uint8Array.length - normOptions.position, normOptions.length);
    if (!normOptions.mayBeLess && bytes2read < normOptions.length) {
      throw new EndOfStreamError();
    }
    uint8Array.set(this.uint8Array.subarray(normOptions.position, normOptions.position + bytes2read), normOptions.offset);
    return bytes2read;
  }
  close() {
    return super.close();
  }
};
function fromBuffer$1(uint8Array, options) {
  return new BufferTokenizer$1(uint8Array, options);
}
class FileTokenizer extends AbstractTokenizer$1 {
  constructor(fileHandle, options) {
    super(options);
    this.fileHandle = fileHandle;
  }
  /**
   * Read buffer from file
   * @param uint8Array - Uint8Array to write result to
   * @param options - Read behaviour options
   * @returns Promise number of bytes read
   */
  async readBuffer(uint8Array, options) {
    const normOptions = this.normalizeOptions(uint8Array, options);
    this.position = normOptions.position;
    if (normOptions.length === 0)
      return 0;
    const res = await this.fileHandle.read(uint8Array, normOptions.offset, normOptions.length, normOptions.position);
    this.position += res.bytesRead;
    if (res.bytesRead < normOptions.length && (!options || !options.mayBeLess)) {
      throw new EndOfStreamError();
    }
    return res.bytesRead;
  }
  /**
   * Peek buffer from file
   * @param uint8Array - Uint8Array (or Buffer) to write data to
   * @param options - Read behaviour options
   * @returns Promise number of bytes read
   */
  async peekBuffer(uint8Array, options) {
    const normOptions = this.normalizeOptions(uint8Array, options);
    const res = await this.fileHandle.read(uint8Array, normOptions.offset, normOptions.length, normOptions.position);
    if (!normOptions.mayBeLess && res.bytesRead < normOptions.length) {
      throw new EndOfStreamError();
    }
    return res.bytesRead;
  }
  async close() {
    await this.fileHandle.close();
    return super.close();
  }
}
async function fromFile(sourceFilePath) {
  const fileHandle = await promises.open(sourceFilePath, "r");
  const stat = await fileHandle.stat();
  return new FileTokenizer(fileHandle, { fileInfo: { path: sourceFilePath, size: stat.size } });
}
function getDefaultExportFromCjs(x) {
  return x && x.__esModule && Object.prototype.hasOwnProperty.call(x, "default") ? x["default"] : x;
}
var src = { exports: {} };
var browser = { exports: {} };
var ms;
var hasRequiredMs;
function requireMs() {
  if (hasRequiredMs) return ms;
  hasRequiredMs = 1;
  var s = 1e3;
  var m = s * 60;
  var h = m * 60;
  var d = h * 24;
  var w = d * 7;
  var y = d * 365.25;
  ms = function(val, options) {
    options = options || {};
    var type = typeof val;
    if (type === "string" && val.length > 0) {
      return parse2(val);
    } else if (type === "number" && isFinite(val)) {
      return options.long ? fmtLong(val) : fmtShort(val);
    }
    throw new Error(
      "val is not a non-empty string or a valid number. val=" + JSON.stringify(val)
    );
  };
  function parse2(str) {
    str = String(str);
    if (str.length > 100) {
      return;
    }
    var match = /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i.exec(
      str
    );
    if (!match) {
      return;
    }
    var n = parseFloat(match[1]);
    var type = (match[2] || "ms").toLowerCase();
    switch (type) {
      case "years":
      case "year":
      case "yrs":
      case "yr":
      case "y":
        return n * y;
      case "weeks":
      case "week":
      case "w":
        return n * w;
      case "days":
      case "day":
      case "d":
        return n * d;
      case "hours":
      case "hour":
      case "hrs":
      case "hr":
      case "h":
        return n * h;
      case "minutes":
      case "minute":
      case "mins":
      case "min":
      case "m":
        return n * m;
      case "seconds":
      case "second":
      case "secs":
      case "sec":
      case "s":
        return n * s;
      case "milliseconds":
      case "millisecond":
      case "msecs":
      case "msec":
      case "ms":
        return n;
      default:
        return void 0;
    }
  }
  function fmtShort(ms2) {
    var msAbs = Math.abs(ms2);
    if (msAbs >= d) {
      return Math.round(ms2 / d) + "d";
    }
    if (msAbs >= h) {
      return Math.round(ms2 / h) + "h";
    }
    if (msAbs >= m) {
      return Math.round(ms2 / m) + "m";
    }
    if (msAbs >= s) {
      return Math.round(ms2 / s) + "s";
    }
    return ms2 + "ms";
  }
  function fmtLong(ms2) {
    var msAbs = Math.abs(ms2);
    if (msAbs >= d) {
      return plural(ms2, msAbs, d, "day");
    }
    if (msAbs >= h) {
      return plural(ms2, msAbs, h, "hour");
    }
    if (msAbs >= m) {
      return plural(ms2, msAbs, m, "minute");
    }
    if (msAbs >= s) {
      return plural(ms2, msAbs, s, "second");
    }
    return ms2 + " ms";
  }
  function plural(ms2, msAbs, n, name) {
    var isPlural = msAbs >= n * 1.5;
    return Math.round(ms2 / n) + " " + name + (isPlural ? "s" : "");
  }
  return ms;
}
var common;
var hasRequiredCommon;
function requireCommon() {
  if (hasRequiredCommon) return common;
  hasRequiredCommon = 1;
  function setup(env) {
    createDebug.debug = createDebug;
    createDebug.default = createDebug;
    createDebug.coerce = coerce;
    createDebug.disable = disable;
    createDebug.enable = enable;
    createDebug.enabled = enabled;
    createDebug.humanize = requireMs();
    createDebug.destroy = destroy;
    Object.keys(env).forEach((key) => {
      createDebug[key] = env[key];
    });
    createDebug.names = [];
    createDebug.skips = [];
    createDebug.formatters = {};
    function selectColor(namespace) {
      let hash = 0;
      for (let i = 0; i < namespace.length; i++) {
        hash = (hash << 5) - hash + namespace.charCodeAt(i);
        hash |= 0;
      }
      return createDebug.colors[Math.abs(hash) % createDebug.colors.length];
    }
    createDebug.selectColor = selectColor;
    function createDebug(namespace) {
      let prevTime;
      let enableOverride = null;
      let namespacesCache;
      let enabledCache;
      function debug2(...args) {
        if (!debug2.enabled) {
          return;
        }
        const self = debug2;
        const curr = Number(/* @__PURE__ */ new Date());
        const ms2 = curr - (prevTime || curr);
        self.diff = ms2;
        self.prev = prevTime;
        self.curr = curr;
        prevTime = curr;
        args[0] = createDebug.coerce(args[0]);
        if (typeof args[0] !== "string") {
          args.unshift("%O");
        }
        let index = 0;
        args[0] = args[0].replace(/%([a-zA-Z%])/g, (match, format2) => {
          if (match === "%%") {
            return "%";
          }
          index++;
          const formatter = createDebug.formatters[format2];
          if (typeof formatter === "function") {
            const val = args[index];
            match = formatter.call(self, val);
            args.splice(index, 1);
            index--;
          }
          return match;
        });
        createDebug.formatArgs.call(self, args);
        const logFn = self.log || createDebug.log;
        logFn.apply(self, args);
      }
      debug2.namespace = namespace;
      debug2.useColors = createDebug.useColors();
      debug2.color = createDebug.selectColor(namespace);
      debug2.extend = extend;
      debug2.destroy = createDebug.destroy;
      Object.defineProperty(debug2, "enabled", {
        enumerable: true,
        configurable: false,
        get: () => {
          if (enableOverride !== null) {
            return enableOverride;
          }
          if (namespacesCache !== createDebug.namespaces) {
            namespacesCache = createDebug.namespaces;
            enabledCache = createDebug.enabled(namespace);
          }
          return enabledCache;
        },
        set: (v) => {
          enableOverride = v;
        }
      });
      if (typeof createDebug.init === "function") {
        createDebug.init(debug2);
      }
      return debug2;
    }
    function extend(namespace, delimiter) {
      const newDebug = createDebug(this.namespace + (typeof delimiter === "undefined" ? ":" : delimiter) + namespace);
      newDebug.log = this.log;
      return newDebug;
    }
    function enable(namespaces) {
      createDebug.save(namespaces);
      createDebug.namespaces = namespaces;
      createDebug.names = [];
      createDebug.skips = [];
      const split = (typeof namespaces === "string" ? namespaces : "").trim().replace(/\s+/g, ",").split(",").filter(Boolean);
      for (const ns of split) {
        if (ns[0] === "-") {
          createDebug.skips.push(ns.slice(1));
        } else {
          createDebug.names.push(ns);
        }
      }
    }
    function matchesTemplate(search, template) {
      let searchIndex = 0;
      let templateIndex = 0;
      let starIndex = -1;
      let matchIndex = 0;
      while (searchIndex < search.length) {
        if (templateIndex < template.length && (template[templateIndex] === search[searchIndex] || template[templateIndex] === "*")) {
          if (template[templateIndex] === "*") {
            starIndex = templateIndex;
            matchIndex = searchIndex;
            templateIndex++;
          } else {
            searchIndex++;
            templateIndex++;
          }
        } else if (starIndex !== -1) {
          templateIndex = starIndex + 1;
          matchIndex++;
          searchIndex = matchIndex;
        } else {
          return false;
        }
      }
      while (templateIndex < template.length && template[templateIndex] === "*") {
        templateIndex++;
      }
      return templateIndex === template.length;
    }
    function disable() {
      const namespaces = [
        ...createDebug.names,
        ...createDebug.skips.map((namespace) => "-" + namespace)
      ].join(",");
      createDebug.enable("");
      return namespaces;
    }
    function enabled(name) {
      for (const skip of createDebug.skips) {
        if (matchesTemplate(name, skip)) {
          return false;
        }
      }
      for (const ns of createDebug.names) {
        if (matchesTemplate(name, ns)) {
          return true;
        }
      }
      return false;
    }
    function coerce(val) {
      if (val instanceof Error) {
        return val.stack || val.message;
      }
      return val;
    }
    function destroy() {
      console.warn("Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`.");
    }
    createDebug.enable(createDebug.load());
    return createDebug;
  }
  common = setup;
  return common;
}
var hasRequiredBrowser;
function requireBrowser() {
  if (hasRequiredBrowser) return browser.exports;
  hasRequiredBrowser = 1;
  (function(module2, exports) {
    exports.formatArgs = formatArgs;
    exports.save = save;
    exports.load = load;
    exports.useColors = useColors;
    exports.storage = localstorage();
    exports.destroy = /* @__PURE__ */ (() => {
      let warned = false;
      return () => {
        if (!warned) {
          warned = true;
          console.warn("Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`.");
        }
      };
    })();
    exports.colors = [
      "#0000CC",
      "#0000FF",
      "#0033CC",
      "#0033FF",
      "#0066CC",
      "#0066FF",
      "#0099CC",
      "#0099FF",
      "#00CC00",
      "#00CC33",
      "#00CC66",
      "#00CC99",
      "#00CCCC",
      "#00CCFF",
      "#3300CC",
      "#3300FF",
      "#3333CC",
      "#3333FF",
      "#3366CC",
      "#3366FF",
      "#3399CC",
      "#3399FF",
      "#33CC00",
      "#33CC33",
      "#33CC66",
      "#33CC99",
      "#33CCCC",
      "#33CCFF",
      "#6600CC",
      "#6600FF",
      "#6633CC",
      "#6633FF",
      "#66CC00",
      "#66CC33",
      "#9900CC",
      "#9900FF",
      "#9933CC",
      "#9933FF",
      "#99CC00",
      "#99CC33",
      "#CC0000",
      "#CC0033",
      "#CC0066",
      "#CC0099",
      "#CC00CC",
      "#CC00FF",
      "#CC3300",
      "#CC3333",
      "#CC3366",
      "#CC3399",
      "#CC33CC",
      "#CC33FF",
      "#CC6600",
      "#CC6633",
      "#CC9900",
      "#CC9933",
      "#CCCC00",
      "#CCCC33",
      "#FF0000",
      "#FF0033",
      "#FF0066",
      "#FF0099",
      "#FF00CC",
      "#FF00FF",
      "#FF3300",
      "#FF3333",
      "#FF3366",
      "#FF3399",
      "#FF33CC",
      "#FF33FF",
      "#FF6600",
      "#FF6633",
      "#FF9900",
      "#FF9933",
      "#FFCC00",
      "#FFCC33"
    ];
    function useColors() {
      if (typeof window !== "undefined" && window.process && (window.process.type === "renderer" || window.process.__nwjs)) {
        return true;
      }
      if (typeof navigator !== "undefined" && navigator.userAgent && navigator.userAgent.toLowerCase().match(/(edge|trident)\/(\d+)/)) {
        return false;
      }
      let m;
      return typeof document !== "undefined" && document.documentElement && document.documentElement.style && document.documentElement.style.WebkitAppearance || // Is firebug? http://stackoverflow.com/a/398120/376773
      typeof window !== "undefined" && window.console && (window.console.firebug || window.console.exception && window.console.table) || // Is firefox >= v31?
      // https://developer.mozilla.org/en-US/docs/Tools/Web_Console#Styling_messages
      typeof navigator !== "undefined" && navigator.userAgent && (m = navigator.userAgent.toLowerCase().match(/firefox\/(\d+)/)) && parseInt(m[1], 10) >= 31 || // Double check webkit in userAgent just in case we are in a worker
      typeof navigator !== "undefined" && navigator.userAgent && navigator.userAgent.toLowerCase().match(/applewebkit\/(\d+)/);
    }
    function formatArgs(args) {
      args[0] = (this.useColors ? "%c" : "") + this.namespace + (this.useColors ? " %c" : " ") + args[0] + (this.useColors ? "%c " : " ") + "+" + module2.exports.humanize(this.diff);
      if (!this.useColors) {
        return;
      }
      const c = "color: " + this.color;
      args.splice(1, 0, c, "color: inherit");
      let index = 0;
      let lastC = 0;
      args[0].replace(/%[a-zA-Z%]/g, (match) => {
        if (match === "%%") {
          return;
        }
        index++;
        if (match === "%c") {
          lastC = index;
        }
      });
      args.splice(lastC, 0, c);
    }
    exports.log = console.debug || console.log || (() => {
    });
    function save(namespaces) {
      try {
        if (namespaces) {
          exports.storage.setItem("debug", namespaces);
        } else {
          exports.storage.removeItem("debug");
        }
      } catch (error) {
      }
    }
    function load() {
      let r;
      try {
        r = exports.storage.getItem("debug") || exports.storage.getItem("DEBUG");
      } catch (error) {
      }
      if (!r && typeof process !== "undefined" && "env" in process) {
        r = process.env.DEBUG;
      }
      return r;
    }
    function localstorage() {
      try {
        return localStorage;
      } catch (error) {
      }
    }
    module2.exports = requireCommon()(exports);
    const { formatters } = module2.exports;
    formatters.j = function(v) {
      try {
        return JSON.stringify(v);
      } catch (error) {
        return "[UnexpectedJSONParseError]: " + error.message;
      }
    };
  })(browser, browser.exports);
  return browser.exports;
}
var node = { exports: {} };
var hasFlag;
var hasRequiredHasFlag;
function requireHasFlag() {
  if (hasRequiredHasFlag) return hasFlag;
  hasRequiredHasFlag = 1;
  hasFlag = (flag, argv = process.argv) => {
    const prefix = flag.startsWith("-") ? "" : flag.length === 1 ? "-" : "--";
    const position = argv.indexOf(prefix + flag);
    const terminatorPosition = argv.indexOf("--");
    return position !== -1 && (terminatorPosition === -1 || position < terminatorPosition);
  };
  return hasFlag;
}
var supportsColor_1;
var hasRequiredSupportsColor;
function requireSupportsColor() {
  if (hasRequiredSupportsColor) return supportsColor_1;
  hasRequiredSupportsColor = 1;
  const os = require$$0;
  const tty = require$$1;
  const hasFlag2 = requireHasFlag();
  const { env } = process;
  let forceColor;
  if (hasFlag2("no-color") || hasFlag2("no-colors") || hasFlag2("color=false") || hasFlag2("color=never")) {
    forceColor = 0;
  } else if (hasFlag2("color") || hasFlag2("colors") || hasFlag2("color=true") || hasFlag2("color=always")) {
    forceColor = 1;
  }
  if ("FORCE_COLOR" in env) {
    if (env.FORCE_COLOR === "true") {
      forceColor = 1;
    } else if (env.FORCE_COLOR === "false") {
      forceColor = 0;
    } else {
      forceColor = env.FORCE_COLOR.length === 0 ? 1 : Math.min(parseInt(env.FORCE_COLOR, 10), 3);
    }
  }
  function translateLevel(level) {
    if (level === 0) {
      return false;
    }
    return {
      level,
      hasBasic: true,
      has256: level >= 2,
      has16m: level >= 3
    };
  }
  function supportsColor(haveStream, streamIsTTY) {
    if (forceColor === 0) {
      return 0;
    }
    if (hasFlag2("color=16m") || hasFlag2("color=full") || hasFlag2("color=truecolor")) {
      return 3;
    }
    if (hasFlag2("color=256")) {
      return 2;
    }
    if (haveStream && !streamIsTTY && forceColor === void 0) {
      return 0;
    }
    const min = forceColor || 0;
    if (env.TERM === "dumb") {
      return min;
    }
    if (process.platform === "win32") {
      const osRelease = os.release().split(".");
      if (Number(osRelease[0]) >= 10 && Number(osRelease[2]) >= 10586) {
        return Number(osRelease[2]) >= 14931 ? 3 : 2;
      }
      return 1;
    }
    if ("CI" in env) {
      if (["TRAVIS", "CIRCLECI", "APPVEYOR", "GITLAB_CI", "GITHUB_ACTIONS", "BUILDKITE"].some((sign) => sign in env) || env.CI_NAME === "codeship") {
        return 1;
      }
      return min;
    }
    if ("TEAMCITY_VERSION" in env) {
      return /^(9\.(0*[1-9]\d*)\.|\d{2,}\.)/.test(env.TEAMCITY_VERSION) ? 1 : 0;
    }
    if (env.COLORTERM === "truecolor") {
      return 3;
    }
    if ("TERM_PROGRAM" in env) {
      const version = parseInt((env.TERM_PROGRAM_VERSION || "").split(".")[0], 10);
      switch (env.TERM_PROGRAM) {
        case "iTerm.app":
          return version >= 3 ? 3 : 2;
        case "Apple_Terminal":
          return 2;
      }
    }
    if (/-256(color)?$/i.test(env.TERM)) {
      return 2;
    }
    if (/^screen|^xterm|^vt100|^vt220|^rxvt|color|ansi|cygwin|linux/i.test(env.TERM)) {
      return 1;
    }
    if ("COLORTERM" in env) {
      return 1;
    }
    return min;
  }
  function getSupportLevel(stream) {
    const level = supportsColor(stream, stream && stream.isTTY);
    return translateLevel(level);
  }
  supportsColor_1 = {
    supportsColor: getSupportLevel,
    stdout: translateLevel(supportsColor(true, tty.isatty(1))),
    stderr: translateLevel(supportsColor(true, tty.isatty(2)))
  };
  return supportsColor_1;
}
var hasRequiredNode;
function requireNode() {
  if (hasRequiredNode) return node.exports;
  hasRequiredNode = 1;
  (function(module2, exports) {
    const tty = require$$1;
    const util = require$$1$1;
    exports.init = init;
    exports.log = log2;
    exports.formatArgs = formatArgs;
    exports.save = save;
    exports.load = load;
    exports.useColors = useColors;
    exports.destroy = util.deprecate(
      () => {
      },
      "Instance method `debug.destroy()` is deprecated and no longer does anything. It will be removed in the next major version of `debug`."
    );
    exports.colors = [6, 2, 3, 4, 5, 1];
    try {
      const supportsColor = requireSupportsColor();
      if (supportsColor && (supportsColor.stderr || supportsColor).level >= 2) {
        exports.colors = [
          20,
          21,
          26,
          27,
          32,
          33,
          38,
          39,
          40,
          41,
          42,
          43,
          44,
          45,
          56,
          57,
          62,
          63,
          68,
          69,
          74,
          75,
          76,
          77,
          78,
          79,
          80,
          81,
          92,
          93,
          98,
          99,
          112,
          113,
          128,
          129,
          134,
          135,
          148,
          149,
          160,
          161,
          162,
          163,
          164,
          165,
          166,
          167,
          168,
          169,
          170,
          171,
          172,
          173,
          178,
          179,
          184,
          185,
          196,
          197,
          198,
          199,
          200,
          201,
          202,
          203,
          204,
          205,
          206,
          207,
          208,
          209,
          214,
          215,
          220,
          221
        ];
      }
    } catch (error) {
    }
    exports.inspectOpts = Object.keys(process.env).filter((key) => {
      return /^debug_/i.test(key);
    }).reduce((obj, key) => {
      const prop = key.substring(6).toLowerCase().replace(/_([a-z])/g, (_, k) => {
        return k.toUpperCase();
      });
      let val = process.env[key];
      if (/^(yes|on|true|enabled)$/i.test(val)) {
        val = true;
      } else if (/^(no|off|false|disabled)$/i.test(val)) {
        val = false;
      } else if (val === "null") {
        val = null;
      } else {
        val = Number(val);
      }
      obj[prop] = val;
      return obj;
    }, {});
    function useColors() {
      return "colors" in exports.inspectOpts ? Boolean(exports.inspectOpts.colors) : tty.isatty(process.stderr.fd);
    }
    function formatArgs(args) {
      const { namespace: name, useColors: useColors2 } = this;
      if (useColors2) {
        const c = this.color;
        const colorCode = "\x1B[3" + (c < 8 ? c : "8;5;" + c);
        const prefix = `  ${colorCode};1m${name} \x1B[0m`;
        args[0] = prefix + args[0].split("\n").join("\n" + prefix);
        args.push(colorCode + "m+" + module2.exports.humanize(this.diff) + "\x1B[0m");
      } else {
        args[0] = getDate() + name + " " + args[0];
      }
    }
    function getDate() {
      if (exports.inspectOpts.hideDate) {
        return "";
      }
      return (/* @__PURE__ */ new Date()).toISOString() + " ";
    }
    function log2(...args) {
      return process.stderr.write(util.formatWithOptions(exports.inspectOpts, ...args) + "\n");
    }
    function save(namespaces) {
      if (namespaces) {
        process.env.DEBUG = namespaces;
      } else {
        delete process.env.DEBUG;
      }
    }
    function load() {
      return process.env.DEBUG;
    }
    function init(debug2) {
      debug2.inspectOpts = {};
      const keys = Object.keys(exports.inspectOpts);
      for (let i = 0; i < keys.length; i++) {
        debug2.inspectOpts[keys[i]] = exports.inspectOpts[keys[i]];
      }
    }
    module2.exports = requireCommon()(exports);
    const { formatters } = module2.exports;
    formatters.o = function(v) {
      this.inspectOpts.colors = this.useColors;
      return util.inspect(v, this.inspectOpts).split("\n").map((str) => str.trim()).join(" ");
    };
    formatters.O = function(v) {
      this.inspectOpts.colors = this.useColors;
      return util.inspect(v, this.inspectOpts);
    };
  })(node, node.exports);
  return node.exports;
}
if (typeof process === "undefined" || process.type === "renderer" || process.browser === true || process.__nwjs) {
  src.exports = requireBrowser();
} else {
  src.exports = requireNode();
}
var srcExports = src.exports;
const initDebug = /* @__PURE__ */ getDefaultExportFromCjs(srcExports);
class AbstractTokenizer2 {
  /**
   * Constructor
   * @param options Tokenizer options
   * @protected
   */
  constructor(options) {
    this.numBuffer = new Uint8Array(8);
    this.position = 0;
    this.onClose = options?.onClose;
    if (options?.abortSignal) {
      options.abortSignal.addEventListener("abort", () => {
        this.abort();
      });
    }
  }
  /**
   * Read a token from the tokenizer-stream
   * @param token - The token to read
   * @param position - If provided, the desired position in the tokenizer-stream
   * @returns Promise with token data
   */
  async readToken(token, position = this.position) {
    const uint8Array = new Uint8Array(token.len);
    const len = await this.readBuffer(uint8Array, { position });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(uint8Array, 0);
  }
  /**
   * Peek a token from the tokenizer-stream.
   * @param token - Token to peek from the tokenizer-stream.
   * @param position - Offset where to begin reading within the file. If position is null, data will be read from the current file position.
   * @returns Promise with token data
   */
  async peekToken(token, position = this.position) {
    const uint8Array = new Uint8Array(token.len);
    const len = await this.peekBuffer(uint8Array, { position });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(uint8Array, 0);
  }
  /**
   * Read a numeric token from the stream
   * @param token - Numeric token
   * @returns Promise with number
   */
  async readNumber(token) {
    const len = await this.readBuffer(this.numBuffer, { length: token.len });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(this.numBuffer, 0);
  }
  /**
   * Read a numeric token from the stream
   * @param token - Numeric token
   * @returns Promise with number
   */
  async peekNumber(token) {
    const len = await this.peekBuffer(this.numBuffer, { length: token.len });
    if (len < token.len)
      throw new EndOfStreamError();
    return token.get(this.numBuffer, 0);
  }
  /**
   * Ignore number of bytes, advances the pointer in under tokenizer-stream.
   * @param length - Number of bytes to ignore
   * @return resolves the number of bytes ignored, equals length if this available, otherwise the number of bytes available
   */
  async ignore(length) {
    if (this.fileInfo.size !== void 0) {
      const bytesLeft = this.fileInfo.size - this.position;
      if (length > bytesLeft) {
        this.position += bytesLeft;
        return bytesLeft;
      }
    }
    this.position += length;
    return length;
  }
  async close() {
    await this.abort();
    await this.onClose?.();
  }
  normalizeOptions(uint8Array, options) {
    if (options && options.position !== void 0 && options.position < this.position) {
      throw new Error("`options.position` must be equal or greater than `tokenizer.position`");
    }
    if (options) {
      return {
        mayBeLess: options.mayBeLess === true,
        offset: options.offset ? options.offset : 0,
        length: options.length ? options.length : uint8Array.length - (options.offset ? options.offset : 0),
        position: options.position ? options.position : this.position
      };
    }
    return {
      mayBeLess: false,
      offset: 0,
      length: uint8Array.length,
      position: this.position
    };
  }
  abort() {
    return Promise.resolve();
  }
}
const maxBufferSize = 256e3;
class ReadStreamTokenizer extends AbstractTokenizer2 {
  /**
   * Constructor
   * @param streamReader stream-reader to read from
   * @param options Tokenizer options
   */
  constructor(streamReader, options) {
    super(options);
    this.streamReader = streamReader;
    this.fileInfo = options?.fileInfo ?? {};
  }
  /**
   * Read buffer from tokenizer
   * @param uint8Array - Target Uint8Array to fill with data read from the tokenizer-stream
   * @param options - Read behaviour options
   * @returns Promise with number of bytes read
   */
  async readBuffer(uint8Array, options) {
    const normOptions = this.normalizeOptions(uint8Array, options);
    const skipBytes = normOptions.position - this.position;
    if (skipBytes > 0) {
      await this.ignore(skipBytes);
      return this.readBuffer(uint8Array, options);
    }
    if (skipBytes < 0) {
      throw new Error("`options.position` must be equal or greater than `tokenizer.position`");
    }
    if (normOptions.length === 0) {
      return 0;
    }
    const bytesRead = await this.streamReader.read(uint8Array, normOptions.offset, normOptions.length);
    this.position += bytesRead;
    if ((!options || !options.mayBeLess) && bytesRead < normOptions.length) {
      throw new EndOfStreamError();
    }
    return bytesRead;
  }
  /**
   * Peek (read ahead) buffer from tokenizer
   * @param uint8Array - Uint8Array (or Buffer) to write data to
   * @param options - Read behaviour options
   * @returns Promise with number of bytes peeked
   */
  async peekBuffer(uint8Array, options) {
    const normOptions = this.normalizeOptions(uint8Array, options);
    let bytesRead = 0;
    if (normOptions.position) {
      const skipBytes = normOptions.position - this.position;
      if (skipBytes > 0) {
        const skipBuffer = new Uint8Array(normOptions.length + skipBytes);
        bytesRead = await this.peekBuffer(skipBuffer, { mayBeLess: normOptions.mayBeLess });
        uint8Array.set(skipBuffer.subarray(skipBytes), normOptions.offset);
        return bytesRead - skipBytes;
      }
      if (skipBytes < 0) {
        throw new Error("Cannot peek from a negative offset in a stream");
      }
    }
    if (normOptions.length > 0) {
      try {
        bytesRead = await this.streamReader.peek(uint8Array, normOptions.offset, normOptions.length);
      } catch (err) {
        if (options?.mayBeLess && err instanceof EndOfStreamError) {
          return 0;
        }
        throw err;
      }
      if (!normOptions.mayBeLess && bytesRead < normOptions.length) {
        throw new EndOfStreamError();
      }
    }
    return bytesRead;
  }
  async ignore(length) {
    const bufSize = Math.min(maxBufferSize, length);
    const buf = new Uint8Array(bufSize);
    let totBytesRead = 0;
    while (totBytesRead < length) {
      const remaining = length - totBytesRead;
      const bytesRead = await this.readBuffer(buf, { length: Math.min(bufSize, remaining) });
      if (bytesRead < 0) {
        return bytesRead;
      }
      totBytesRead += bytesRead;
    }
    return totBytesRead;
  }
  abort() {
    return this.streamReader.abort();
  }
  supportsRandomAccess() {
    return false;
  }
}
class BufferTokenizer2 extends AbstractTokenizer2 {
  /**
   * Construct BufferTokenizer
   * @param uint8Array - Uint8Array to tokenize
   * @param options Tokenizer options
   */
  constructor(uint8Array, options) {
    super(options);
    this.uint8Array = uint8Array;
    this.fileInfo = { ...options?.fileInfo ?? {}, ...{ size: uint8Array.length } };
  }
  /**
   * Read buffer from tokenizer
   * @param uint8Array - Uint8Array to tokenize
   * @param options - Read behaviour options
   * @returns {Promise<number>}
   */
  async readBuffer(uint8Array, options) {
    if (options?.position) {
      if (options.position < this.position) {
        throw new Error("`options.position` must be equal or greater than `tokenizer.position`");
      }
      this.position = options.position;
    }
    const bytesRead = await this.peekBuffer(uint8Array, options);
    this.position += bytesRead;
    return bytesRead;
  }
  /**
   * Peek (read ahead) buffer from tokenizer
   * @param uint8Array
   * @param options - Read behaviour options
   * @returns {Promise<number>}
   */
  async peekBuffer(uint8Array, options) {
    const normOptions = this.normalizeOptions(uint8Array, options);
    const bytes2read = Math.min(this.uint8Array.length - normOptions.position, normOptions.length);
    if (!normOptions.mayBeLess && bytes2read < normOptions.length) {
      throw new EndOfStreamError();
    }
    uint8Array.set(this.uint8Array.subarray(normOptions.position, normOptions.position + bytes2read), normOptions.offset);
    return bytes2read;
  }
  close() {
    return super.close();
  }
  supportsRandomAccess() {
    return true;
  }
  setPosition(position) {
    this.position = position;
  }
}
function fromWebStream(webStream, options) {
  return new ReadStreamTokenizer(new WebStreamReader(webStream), options);
}
function fromBuffer(uint8Array, options) {
  return new BufferTokenizer2(uint8Array, options);
}
const WINDOWS_1252_EXTRA = {
  128: "€",
  130: "‚",
  131: "ƒ",
  132: "„",
  133: "…",
  134: "†",
  135: "‡",
  136: "ˆ",
  137: "‰",
  138: "Š",
  139: "‹",
  140: "Œ",
  142: "Ž",
  145: "‘",
  146: "’",
  147: "“",
  148: "”",
  149: "•",
  150: "–",
  151: "—",
  152: "˜",
  153: "™",
  154: "š",
  155: "›",
  156: "œ",
  158: "ž",
  159: "Ÿ"
};
const WINDOWS_1252_REVERSE = {};
for (const [code, char] of Object.entries(WINDOWS_1252_EXTRA)) {
  WINDOWS_1252_REVERSE[char] = Number.parseInt(code, 10);
}
let _utf8Decoder;
let _utf8Encoder;
function utf8Decoder() {
  if (_utf8Decoder === void 0) {
    try {
      _utf8Decoder = typeof globalThis.TextDecoder === "undefined" ? null : new globalThis.TextDecoder("utf-8");
    } catch {
      _utf8Decoder = null;
    }
  }
  return _utf8Decoder !== null && _utf8Decoder !== void 0 ? _utf8Decoder : void 0;
}
function utf8Encoder() {
  if (_utf8Encoder === void 0) {
    try {
      _utf8Encoder = typeof globalThis.TextEncoder === "undefined" ? null : new globalThis.TextEncoder();
    } catch {
      _utf8Encoder = null;
    }
  }
  return _utf8Encoder !== null && _utf8Encoder !== void 0 ? _utf8Encoder : void 0;
}
const CHUNK = 32 * 1024;
const REPLACEMENT = 65533;
function textDecode(bytes, encoding = "utf-8") {
  switch (encoding.toLowerCase()) {
    case "utf-8":
    case "utf8": {
      const dec = utf8Decoder();
      return dec ? dec.decode(bytes) : decodeUTF8(bytes);
    }
    case "utf-16le":
      return decodeUTF16LE(bytes);
    case "us-ascii":
    case "ascii":
      return decodeASCII(bytes);
    case "latin1":
    case "iso-8859-1":
      return decodeLatin1(bytes);
    case "windows-1252":
      return decodeWindows1252(bytes);
    default:
      throw new RangeError(`Encoding '${encoding}' not supported`);
  }
}
function textEncode(input = "", encoding = "utf-8") {
  switch (encoding.toLowerCase()) {
    case "utf-8":
    case "utf8": {
      const enc = utf8Encoder();
      return enc ? enc.encode(input) : encodeUTF8(input);
    }
    case "utf-16le":
      return encodeUTF16LE(input);
    case "us-ascii":
    case "ascii":
      return encodeASCII(input);
    case "latin1":
    case "iso-8859-1":
      return encodeLatin1(input);
    case "windows-1252":
      return encodeWindows1252(input);
    default:
      throw new RangeError(`Encoding '${encoding}' not supported`);
  }
}
function flushChunk(parts, chunk) {
  if (chunk.length === 0) {
    return;
  }
  parts.push(String.fromCharCode.apply(null, chunk));
  chunk.length = 0;
}
function pushCodeUnit(parts, chunk, codeUnit) {
  chunk.push(codeUnit);
  if (chunk.length >= CHUNK) {
    flushChunk(parts, chunk);
  }
}
function pushCodePoint(parts, chunk, cp) {
  if (cp <= 65535) {
    pushCodeUnit(parts, chunk, cp);
    return;
  }
  cp -= 65536;
  pushCodeUnit(parts, chunk, 55296 + (cp >> 10));
  pushCodeUnit(parts, chunk, 56320 + (cp & 1023));
}
function decodeUTF8(bytes) {
  const parts = [];
  const chunk = [];
  let i = 0;
  if (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) {
    i = 3;
  }
  while (i < bytes.length) {
    const b1 = bytes[i];
    if (b1 <= 127) {
      pushCodeUnit(parts, chunk, b1);
      i++;
      continue;
    }
    if (b1 < 194 || b1 > 244) {
      pushCodeUnit(parts, chunk, REPLACEMENT);
      i++;
      continue;
    }
    const length = b1 <= 223 ? 2 : b1 <= 239 ? 3 : 4;
    let cp = b1 & 127 >> length;
    let lower = b1 === 224 ? 160 : b1 === 240 ? 144 : 128;
    let upper = b1 === 237 ? 159 : b1 === 244 ? 143 : 191;
    let consumed = 1;
    i++;
    while (consumed < length && i < bytes.length) {
      const next = bytes[i];
      if (next < lower || next > upper) {
        break;
      }
      cp = cp << 6 | next & 63;
      consumed++;
      i++;
      lower = 128;
      upper = 191;
    }
    pushCodePoint(parts, chunk, consumed === length ? cp : REPLACEMENT);
  }
  flushChunk(parts, chunk);
  return parts.join("");
}
function decodeUTF16LE(bytes) {
  const parts = [];
  const chunk = [];
  const len = bytes.length;
  let i = 0;
  if (len >= 2 && bytes[0] === 255 && bytes[1] === 254) {
    i = 2;
  }
  while (i + 1 < len) {
    const u1 = bytes[i] | bytes[i + 1] << 8;
    i += 2;
    if (u1 >= 55296 && u1 <= 56319) {
      if (i + 1 < len) {
        const u2 = bytes[i] | bytes[i + 1] << 8;
        if (u2 >= 56320 && u2 <= 57343) {
          pushCodeUnit(parts, chunk, u1);
          pushCodeUnit(parts, chunk, u2);
          i += 2;
        } else {
          pushCodeUnit(parts, chunk, REPLACEMENT);
        }
      } else {
        pushCodeUnit(parts, chunk, REPLACEMENT);
      }
      continue;
    }
    if (u1 >= 56320 && u1 <= 57343) {
      pushCodeUnit(parts, chunk, REPLACEMENT);
      continue;
    }
    pushCodeUnit(parts, chunk, u1);
  }
  if (i < len) {
    pushCodeUnit(parts, chunk, REPLACEMENT);
  }
  flushChunk(parts, chunk);
  return parts.join("");
}
function decodeASCII(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const end = Math.min(bytes.length, i + CHUNK);
    const codes = new Array(end - i);
    for (let j = i, k = 0; j < end; j++, k++) {
      codes[k] = bytes[j] & 127;
    }
    parts.push(String.fromCharCode.apply(null, codes));
  }
  return parts.join("");
}
function decodeLatin1(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const end = Math.min(bytes.length, i + CHUNK);
    const codes = new Array(end - i);
    for (let j = i, k = 0; j < end; j++, k++) {
      codes[k] = bytes[j];
    }
    parts.push(String.fromCharCode.apply(null, codes));
  }
  return parts.join("");
}
function decodeWindows1252(bytes) {
  const parts = [];
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    const extra = b >= 128 && b <= 159 ? WINDOWS_1252_EXTRA[b] : void 0;
    out += extra !== null && extra !== void 0 ? extra : String.fromCharCode(b);
    if (out.length >= CHUNK) {
      parts.push(out);
      out = "";
    }
  }
  if (out) {
    parts.push(out);
  }
  return parts.join("");
}
function encodeUTF8(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 55296 && cp <= 56319) {
      if (i + 1 < str.length) {
        const lo = str.charCodeAt(i + 1);
        if (lo >= 56320 && lo <= 57343) {
          cp = 65536 + (cp - 55296 << 10) + (lo - 56320);
          i++;
        } else {
          cp = REPLACEMENT;
        }
      } else {
        cp = REPLACEMENT;
      }
    } else if (cp >= 56320 && cp <= 57343) {
      cp = REPLACEMENT;
    }
    if (cp < 128) {
      out.push(cp);
    } else if (cp < 2048) {
      out.push(192 | cp >> 6, 128 | cp & 63);
    } else if (cp < 65536) {
      out.push(224 | cp >> 12, 128 | cp >> 6 & 63, 128 | cp & 63);
    } else {
      out.push(240 | cp >> 18, 128 | cp >> 12 & 63, 128 | cp >> 6 & 63, 128 | cp & 63);
    }
  }
  return new Uint8Array(out);
}
function encodeUTF16LE(str) {
  const units = [];
  for (let i = 0; i < str.length; i++) {
    const u = str.charCodeAt(i);
    if (u >= 55296 && u <= 56319) {
      if (i + 1 < str.length) {
        const lo = str.charCodeAt(i + 1);
        if (lo >= 56320 && lo <= 57343) {
          units.push(u, lo);
          i++;
        } else {
          units.push(REPLACEMENT);
        }
      } else {
        units.push(REPLACEMENT);
      }
      continue;
    }
    if (u >= 56320 && u <= 57343) {
      units.push(REPLACEMENT);
      continue;
    }
    units.push(u);
  }
  const out = new Uint8Array(units.length * 2);
  for (let i = 0; i < units.length; i++) {
    const code = units[i];
    const o = i * 2;
    out[o] = code & 255;
    out[o + 1] = code >>> 8;
  }
  return out;
}
function encodeASCII(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 127;
  }
  return out;
}
function encodeLatin1(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 255;
  }
  return out;
}
function encodeWindows1252(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const code = ch.charCodeAt(0);
    if (WINDOWS_1252_REVERSE[ch] !== void 0) {
      out[i] = WINDOWS_1252_REVERSE[ch];
      continue;
    }
    if (code >= 0 && code <= 127 || code >= 160 && code <= 255) {
      out[i] = code;
      continue;
    }
    out[i] = 63;
  }
  return out;
}
/*! ieee754. BSD-3-Clause License. Feross Aboukhadijeh <https://feross.org/opensource> */
var read = function(buffer, offset, isLE, mLen, nBytes) {
  var e, m;
  var eLen = nBytes * 8 - mLen - 1;
  var eMax = (1 << eLen) - 1;
  var eBias = eMax >> 1;
  var nBits = -7;
  var i = isLE ? nBytes - 1 : 0;
  var d = isLE ? -1 : 1;
  var s = buffer[offset + i];
  i += d;
  e = s & (1 << -nBits) - 1;
  s >>= -nBits;
  nBits += eLen;
  for (; nBits > 0; e = e * 256 + buffer[offset + i], i += d, nBits -= 8) {
  }
  m = e & (1 << -nBits) - 1;
  e >>= -nBits;
  nBits += mLen;
  for (; nBits > 0; m = m * 256 + buffer[offset + i], i += d, nBits -= 8) {
  }
  if (e === 0) {
    e = 1 - eBias;
  } else if (e === eMax) {
    return m ? NaN : (s ? -1 : 1) * Infinity;
  } else {
    m = m + Math.pow(2, mLen);
    e = e - eBias;
  }
  return (s ? -1 : 1) * m * Math.pow(2, e - mLen);
};
function dv(array) {
  return new DataView(array.buffer, array.byteOffset, array.byteLength);
}
const f64View = new DataView(new ArrayBuffer(8));
function roundToEven(x) {
  const fl = Math.floor(x);
  const frac = x - fl;
  if (frac > 0.5) {
    return fl + 1;
  }
  if (frac < 0.5) {
    return fl;
  }
  return fl % 2 === 0 ? fl : fl + 1;
}
function shiftRightRoundToEven(value, shift) {
  if (shift > 64) {
    return BigInt(0);
  }
  const shiftBig = BigInt(shift);
  const quotient = value >> shiftBig;
  const remainder = value & (BigInt(1) << shiftBig) - BigInt(1);
  const halfway = BigInt(1) << shiftBig - BigInt(1);
  if (remainder > halfway || remainder === halfway && (quotient & BigInt(1)) === BigInt(1)) {
    return quotient + BigInt(1);
  }
  return quotient;
}
function decomposeFloat64(value) {
  f64View.setFloat64(0, value);
  const high = f64View.getUint32(0);
  const low = f64View.getUint32(4);
  const expBits = high >>> 20 & 2047;
  const fraction = (high & 1048575) * 2 ** 32 + low;
  if (expBits !== 0) {
    return { significand: 2 ** 52 + fraction, exponent: expBits - 1075 };
  }
  let significand = fraction;
  let exponent = -1074;
  while (significand < 2 ** 52) {
    significand *= 2;
    exponent--;
  }
  return { significand, exponent };
}
function readBigInt80(array, offset, isLE) {
  const view = dv(array);
  return isLE ? view.getBigUint64(offset, true) | BigInt(view.getUint16(offset + 8, true)) << BigInt(64) : BigInt(view.getUint16(offset)) << BigInt(64) | view.getBigUint64(offset + 2);
}
function writeBigInt80(array, offset, bits, isLE) {
  const view = dv(array);
  const low = bits & (BigInt(1) << BigInt(64)) - BigInt(1);
  const high = Number(bits >> BigInt(64));
  if (isLE) {
    view.setBigUint64(offset, low, true);
    view.setUint16(offset + 8, high, true);
  } else {
    view.setUint16(offset, high);
    view.setBigUint64(offset + 2, low);
  }
}
function readFloat80(array, offset, isLE) {
  const bits = readBigInt80(array, offset, isLE);
  const negative = (bits >> BigInt(79) & BigInt(1)) === BigInt(1);
  const exponent = Number(bits >> BigInt(64) & BigInt(32767));
  const significand = bits & (BigInt(1) << BigInt(64)) - BigInt(1);
  if (exponent === 32767) {
    if (significand === BigInt(1) << BigInt(63)) {
      return negative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
    }
    return Number.NaN;
  }
  const unbiasedExponent = exponent === 0 ? -16382 : exponent - 16383;
  let magnitude;
  if (unbiasedExponent < -1022) {
    const shift = -unbiasedExponent - 1011;
    magnitude = Number(shiftRightRoundToEven(significand, shift)) * Number.MIN_VALUE;
  } else {
    magnitude = Number(significand) / 2 ** 63 * 2 ** unbiasedExponent;
  }
  return negative ? -magnitude : magnitude;
}
function writeFloat80(array, offset, value, isLE) {
  const negative = value < 0 || Object.is(value, -0);
  const signBit = (negative ? BigInt(1) : BigInt(0)) << BigInt(79);
  let bits;
  if (Number.isNaN(value)) {
    bits = signBit | BigInt(32767) << BigInt(64) | BigInt(1) << BigInt(63) | BigInt(1) << BigInt(62);
  } else if (!Number.isFinite(value)) {
    bits = signBit | BigInt(32767) << BigInt(64) | BigInt(1) << BigInt(63);
  } else if (value === 0) {
    bits = signBit;
  } else {
    const { significand, exponent } = decomposeFloat64(Math.abs(value));
    bits = signBit | BigInt(exponent + 16435) << BigInt(64) | BigInt(significand) << BigInt(11);
  }
  writeBigInt80(array, offset, bits, isLE);
  return offset + 10;
}
function writeFloat16(array, offset, value, isLE) {
  const negative = value < 0 || Object.is(value, -0);
  const sign = negative ? 32768 : 0;
  const absValue = Math.abs(value);
  let bits;
  if (Number.isNaN(value)) {
    bits = sign | 32256;
  } else if (!Number.isFinite(value)) {
    bits = sign | 31744;
  } else if (absValue === 0) {
    bits = sign;
  } else {
    const { significand, exponent } = decomposeFloat64(absValue);
    const exp = exponent + 52;
    if (exp < -14) {
      bits = sign | roundToEven(absValue * 2 ** 24);
    } else {
      let e = exp + 15;
      let m = roundToEven(significand / 2 ** 42);
      if (m === 2048) {
        m = 1024;
        e++;
      }
      bits = e >= 31 ? sign | 31744 : sign | e << 10 | m - 1024;
    }
  }
  dv(array).setUint16(offset, bits, isLE);
  return offset + 2;
}
const UINT8 = {
  len: 1,
  get(array, offset) {
    return dv(array).getUint8(offset);
  },
  put(array, offset, value) {
    dv(array).setUint8(offset, value);
    return offset + 1;
  }
};
const UINT16_LE = {
  len: 2,
  get(array, offset) {
    return dv(array).getUint16(offset, true);
  },
  put(array, offset, value) {
    dv(array).setUint16(offset, value, true);
    return offset + 2;
  }
};
const UINT16_BE = {
  len: 2,
  get(array, offset) {
    return dv(array).getUint16(offset);
  },
  put(array, offset, value) {
    dv(array).setUint16(offset, value);
    return offset + 2;
  }
};
const UINT24_LE = {
  len: 3,
  get(array, offset) {
    const dataView = dv(array);
    return dataView.getUint8(offset) + (dataView.getUint16(offset + 1, true) << 8);
  },
  put(array, offset, value) {
    const dataView = dv(array);
    dataView.setUint8(offset, value & 255);
    dataView.setUint16(offset + 1, value >> 8, true);
    return offset + 3;
  }
};
const UINT24_BE = {
  len: 3,
  get(array, offset) {
    const dataView = dv(array);
    return (dataView.getUint16(offset) << 8) + dataView.getUint8(offset + 2);
  },
  put(array, offset, value) {
    const dataView = dv(array);
    dataView.setUint16(offset, value >> 8);
    dataView.setUint8(offset + 2, value & 255);
    return offset + 3;
  }
};
const UINT32_LE = {
  len: 4,
  get(array, offset) {
    return dv(array).getUint32(offset, true);
  },
  put(array, offset, value) {
    dv(array).setUint32(offset, value, true);
    return offset + 4;
  }
};
const UINT32_BE = {
  len: 4,
  get(array, offset) {
    return dv(array).getUint32(offset);
  },
  put(array, offset, value) {
    dv(array).setUint32(offset, value);
    return offset + 4;
  }
};
const INT8 = {
  len: 1,
  get(array, offset) {
    return dv(array).getInt8(offset);
  },
  put(array, offset, value) {
    dv(array).setInt8(offset, value);
    return offset + 1;
  }
};
const INT16_BE = {
  len: 2,
  get(array, offset) {
    return dv(array).getInt16(offset);
  },
  put(array, offset, value) {
    dv(array).setInt16(offset, value);
    return offset + 2;
  }
};
const INT16_LE = {
  len: 2,
  get(array, offset) {
    return dv(array).getInt16(offset, true);
  },
  put(array, offset, value) {
    dv(array).setInt16(offset, value, true);
    return offset + 2;
  }
};
const INT24_LE = {
  len: 3,
  get(array, offset) {
    const unsigned = UINT24_LE.get(array, offset);
    return unsigned > 8388607 ? unsigned - 16777216 : unsigned;
  },
  put(array, offset, value) {
    const dataView = dv(array);
    dataView.setUint8(offset, value & 255);
    dataView.setUint16(offset + 1, value >> 8, true);
    return offset + 3;
  }
};
const INT24_BE = {
  len: 3,
  get(array, offset) {
    const unsigned = UINT24_BE.get(array, offset);
    return unsigned > 8388607 ? unsigned - 16777216 : unsigned;
  },
  put(array, offset, value) {
    const dataView = dv(array);
    dataView.setUint16(offset, value >> 8);
    dataView.setUint8(offset + 2, value & 255);
    return offset + 3;
  }
};
const INT32_BE = {
  len: 4,
  get(array, offset) {
    return dv(array).getInt32(offset);
  },
  put(array, offset, value) {
    dv(array).setInt32(offset, value);
    return offset + 4;
  }
};
const INT32_LE = {
  len: 4,
  get(array, offset) {
    return dv(array).getInt32(offset, true);
  },
  put(array, offset, value) {
    dv(array).setInt32(offset, value, true);
    return offset + 4;
  }
};
const UINT64_LE = {
  len: 8,
  get(array, offset) {
    return dv(array).getBigUint64(offset, true);
  },
  put(array, offset, value) {
    dv(array).setBigUint64(offset, value, true);
    return offset + 8;
  }
};
const INT64_LE = {
  len: 8,
  get(array, offset) {
    return dv(array).getBigInt64(offset, true);
  },
  put(array, offset, value) {
    dv(array).setBigInt64(offset, value, true);
    return offset + 8;
  }
};
const UINT64_BE = {
  len: 8,
  get(array, offset) {
    return dv(array).getBigUint64(offset);
  },
  put(array, offset, value) {
    dv(array).setBigUint64(offset, value);
    return offset + 8;
  }
};
const INT64_BE = {
  len: 8,
  get(array, offset) {
    return dv(array).getBigInt64(offset);
  },
  put(array, offset, value) {
    dv(array).setBigInt64(offset, value);
    return offset + 8;
  }
};
const Float16_BE = {
  len: 2,
  get(dataView, offset) {
    return read(dataView, offset, false, 10, this.len);
  },
  put(dataView, offset, value) {
    return writeFloat16(dataView, offset, value, false);
  }
};
const Float16_LE = {
  len: 2,
  get(array, offset) {
    return read(array, offset, true, 10, this.len);
  },
  put(array, offset, value) {
    return writeFloat16(array, offset, value, true);
  }
};
const Float32_BE = {
  len: 4,
  get(array, offset) {
    return dv(array).getFloat32(offset);
  },
  put(array, offset, value) {
    dv(array).setFloat32(offset, value);
    return offset + 4;
  }
};
const Float32_LE = {
  len: 4,
  get(array, offset) {
    return dv(array).getFloat32(offset, true);
  },
  put(array, offset, value) {
    dv(array).setFloat32(offset, value, true);
    return offset + 4;
  }
};
const Float64_BE = {
  len: 8,
  get(array, offset) {
    return dv(array).getFloat64(offset);
  },
  put(array, offset, value) {
    dv(array).setFloat64(offset, value);
    return offset + 8;
  }
};
const Float64_LE = {
  len: 8,
  get(array, offset) {
    return dv(array).getFloat64(offset, true);
  },
  put(array, offset, value) {
    dv(array).setFloat64(offset, value, true);
    return offset + 8;
  }
};
const Float80_BE = {
  len: 10,
  get(array, offset) {
    return readFloat80(array, offset, false);
  },
  put(array, offset, value) {
    return writeFloat80(array, offset, value, false);
  }
};
const Float80_LE = {
  len: 10,
  get(array, offset) {
    return readFloat80(array, offset, true);
  },
  put(array, offset, value) {
    return writeFloat80(array, offset, value, true);
  }
};
class IgnoreType {
  /**
   * @param len number of bytes to ignore
   */
  constructor(len) {
    this.len = len;
  }
  get(_array, _off) {
  }
}
class Uint8ArrayType {
  constructor(len) {
    this.len = len;
  }
  get(array, offset) {
    return array.subarray(offset, offset + this.len);
  }
  put(array, offset, value) {
    if (value.length !== this.len) {
      throw new RangeError(`Expected a value of ${this.len} byte(s), got ${value.length}`);
    }
    array.set(value, offset);
    return offset + this.len;
  }
}
class StringType {
  constructor(len, encoding) {
    this.len = len;
    this.encoding = encoding;
  }
  get(data, offset = 0) {
    const bytes = data.subarray(offset, offset + this.len);
    return textDecode(bytes, this.encoding);
  }
  put(array, offset, value) {
    const bytes = textEncode(value, this.encoding);
    if (bytes.length !== this.len) {
      throw new RangeError(`Expected an encoded value of ${this.len} byte(s), got ${bytes.length}`);
    }
    array.set(bytes, offset);
    return offset + this.len;
  }
}
class AnsiStringType extends StringType {
  constructor(len) {
    super(len, "windows-1252");
  }
}
const Token = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  AnsiStringType,
  Float16_BE,
  Float16_LE,
  Float32_BE,
  Float32_LE,
  Float64_BE,
  Float64_LE,
  Float80_BE,
  Float80_LE,
  INT16_BE,
  INT16_LE,
  INT24_BE,
  INT24_LE,
  INT32_BE,
  INT32_LE,
  INT64_BE,
  INT64_LE,
  INT8,
  IgnoreType,
  StringType,
  UINT16_BE,
  UINT16_LE,
  UINT24_BE,
  UINT24_LE,
  UINT32_BE,
  UINT32_LE,
  UINT64_BE,
  UINT64_LE,
  UINT8,
  Uint8ArrayType
}, Symbol.toStringTag, { value: "Module" }));
const objectToString = Object.prototype.toString;
const uint8ArrayStringified = "[object Uint8Array]";
const arrayBufferStringified = "[object ArrayBuffer]";
function isType(value, typeConstructor, typeStringified) {
  if (!value) {
    return false;
  }
  if (value.constructor === typeConstructor) {
    return true;
  }
  return objectToString.call(value) === typeStringified;
}
function isUint8Array(value) {
  return isType(value, Uint8Array, uint8ArrayStringified);
}
function isArrayBuffer(value) {
  return isType(value, ArrayBuffer, arrayBufferStringified);
}
function isUint8ArrayOrArrayBuffer(value) {
  return isUint8Array(value) || isArrayBuffer(value);
}
function toUint8ArrayIfArrayBuffer(value) {
  return isArrayBuffer(value) ? new Uint8Array(value) : value;
}
function assertUint8ArrayOrArrayBuffer(value) {
  if (!isUint8ArrayOrArrayBuffer(value)) {
    throw new TypeError(`Expected \`Uint8Array\` or \`ArrayBuffer\`, got \`${typeof value}\``);
  }
}
const cachedDecoders = {
  utf8: new globalThis.TextDecoder("utf8")
};
function uint8ArrayToString(array, encoding = "utf8") {
  assertUint8ArrayOrArrayBuffer(array);
  cachedDecoders[encoding] ??= new globalThis.TextDecoder(encoding);
  return cachedDecoders[encoding].decode(array);
}
function assertString(value) {
  if (typeof value !== "string") {
    throw new TypeError(`Expected \`string\`, got \`${typeof value}\``);
  }
}
const cachedEncoder = new globalThis.TextEncoder();
function stringToUint8Array(string) {
  assertString(string);
  return cachedEncoder.encode(string);
}
function base64UrlToBase64(base64url) {
  const base64 = base64url.replaceAll("-", "+").replaceAll("_", "/");
  const padding = (4 - base64.length % 4) % 4;
  return base64 + "=".repeat(padding);
}
function base64ToUint8Array(base64String) {
  assertString(base64String);
  return Uint8Array.from(globalThis.atob(base64UrlToBase64(base64String)), (x) => x.codePointAt(0));
}
const byteToHexLookupTable = Array.from({ length: 256 }, (_, index) => index.toString(16).padStart(2, "0"));
function uint8ArrayToHex(array) {
  assertUint8ArrayOrArrayBuffer(array);
  array = toUint8ArrayIfArrayBuffer(array);
  let hexString = "";
  for (let index = 0; index < array.length; index++) {
    hexString += byteToHexLookupTable[array[index]];
  }
  return hexString;
}
const hexToDecimalLookupTable = {
  0: 0,
  1: 1,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
  8: 8,
  9: 9,
  a: 10,
  b: 11,
  c: 12,
  d: 13,
  e: 14,
  f: 15,
  A: 10,
  B: 11,
  C: 12,
  D: 13,
  E: 14,
  F: 15
};
function hexToUint8Array(hexString) {
  assertString(hexString);
  if (hexString.length % 2 !== 0) {
    throw new Error("Invalid Hex string length.");
  }
  const resultLength = hexString.length / 2;
  const bytes = new Uint8Array(resultLength);
  for (let index = 0; index < resultLength; index++) {
    const highNibble = hexToDecimalLookupTable[hexString[index * 2]];
    const lowNibble = hexToDecimalLookupTable[hexString[index * 2 + 1]];
    if (highNibble === void 0 || lowNibble === void 0) {
      throw new Error(`Invalid Hex character encountered at position ${index * 2}`);
    }
    bytes[index] = highNibble << 4 | lowNibble;
  }
  return bytes;
}
function getUintBE(view) {
  const { byteLength } = view;
  if (byteLength === 6) {
    return view.getUint16(0) * 2 ** 32 + view.getUint32(2);
  }
  if (byteLength === 5) {
    return view.getUint8(0) * 2 ** 32 + view.getUint32(1);
  }
  if (byteLength === 4) {
    return view.getUint32(0);
  }
  if (byteLength === 3) {
    return view.getUint8(0) * 2 ** 16 + view.getUint16(1);
  }
  if (byteLength === 2) {
    return view.getUint16(0);
  }
  if (byteLength === 1) {
    return view.getUint8(0);
  }
}
function indexOf(array, value) {
  array = toUint8ArrayIfArrayBuffer(array);
  value = toUint8ArrayIfArrayBuffer(value);
  const arrayLength = array.length;
  const valueLength = value.length;
  if (valueLength === 0) {
    return -1;
  }
  if (valueLength > arrayLength) {
    return -1;
  }
  const validOffsetLength = arrayLength - valueLength;
  for (let index = 0; index <= validOffsetLength; index++) {
    let isMatch = true;
    for (let index2 = 0; index2 < valueLength; index2++) {
      if (array[index + index2] !== value[index2]) {
        isMatch = false;
        break;
      }
    }
    if (isMatch) {
      return index;
    }
  }
  return -1;
}
function includes(array, value) {
  return indexOf(array, value) !== -1;
}
function stringToBytes(string) {
  return [...string].map((character) => character.charCodeAt(0));
}
function tarHeaderChecksumMatches(arrayBuffer, offset = 0) {
  const readSum = Number.parseInt(new StringType(6).get(arrayBuffer, 148).replace(/\0.*$/, "").trim(), 8);
  if (Number.isNaN(readSum)) {
    return false;
  }
  let sum = 8 * 32;
  for (let index = offset; index < offset + 148; index++) {
    sum += arrayBuffer[index];
  }
  for (let index = offset + 156; index < offset + 512; index++) {
    sum += arrayBuffer[index];
  }
  return readSum === sum;
}
const uint32SyncSafeToken = {
  get: (buffer, offset) => buffer[offset + 3] & 127 | buffer[offset + 2] << 7 | buffer[offset + 1] << 14 | buffer[offset] << 21,
  len: 4
};
const extensions = [
  "jpg",
  "png",
  "apng",
  "gif",
  "webp",
  "flif",
  "xcf",
  "cr2",
  "cr3",
  "orf",
  "arw",
  "dng",
  "nef",
  "rw2",
  "raf",
  "tif",
  "bmp",
  "icns",
  "jxr",
  "psd",
  "indd",
  "zip",
  "tar",
  "rar",
  "gz",
  "bz2",
  "7z",
  "dmg",
  "mp4",
  "mid",
  "mkv",
  "webm",
  "mov",
  "avi",
  "mpg",
  "mp2",
  "mp3",
  "m4a",
  "oga",
  "ogg",
  "ogv",
  "opus",
  "flac",
  "wav",
  "spx",
  "amr",
  "pdf",
  "epub",
  "elf",
  "macho",
  "exe",
  "swf",
  "rtf",
  "wasm",
  "woff",
  "woff2",
  "eot",
  "ttf",
  "otf",
  "ico",
  "flv",
  "ps",
  "xz",
  "sqlite",
  "nes",
  "crx",
  "xpi",
  "cab",
  "deb",
  "ar",
  "rpm",
  "Z",
  "lz",
  "cfb",
  "mxf",
  "mts",
  "blend",
  "bpg",
  "docx",
  "pptx",
  "xlsx",
  "3gp",
  "3g2",
  "j2c",
  "jp2",
  "jpm",
  "jpx",
  "mj2",
  "aif",
  "qcp",
  "odt",
  "ods",
  "odp",
  "xml",
  "mobi",
  "heic",
  "cur",
  "ktx",
  "ape",
  "wv",
  "dcm",
  "ics",
  "glb",
  "pcap",
  "dsf",
  "lnk",
  "alias",
  "voc",
  "ac3",
  "m4v",
  "m4p",
  "m4b",
  "f4v",
  "f4p",
  "f4b",
  "f4a",
  "mie",
  "asf",
  "ogm",
  "ogx",
  "mpc",
  "arrow",
  "shp",
  "aac",
  "mp1",
  "it",
  "s3m",
  "xm",
  "ai",
  "skp",
  "avif",
  "eps",
  "lzh",
  "pgp",
  "asar",
  "stl",
  "chm",
  "3mf",
  "zst",
  "jxl",
  "vcf",
  "jls",
  "pst",
  "dwg",
  "parquet",
  "class",
  "arj",
  "cpio",
  "ace",
  "avro",
  "icc",
  "fbx",
  "vsdx",
  "vtt",
  "apk"
];
const mimeTypes = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/flif",
  "image/x-xcf",
  "image/x-canon-cr2",
  "image/x-canon-cr3",
  "image/tiff",
  "image/bmp",
  "image/vnd.ms-photo",
  "image/vnd.adobe.photoshop",
  "application/x-indesign",
  "application/epub+zip",
  "application/x-xpinstall",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
  "application/x-tar",
  "application/x-rar-compressed",
  "application/gzip",
  "application/x-bzip2",
  "application/x-7z-compressed",
  "application/x-apple-diskimage",
  "application/x-apache-arrow",
  "video/mp4",
  "audio/midi",
  "video/x-matroska",
  "video/webm",
  "video/quicktime",
  "video/vnd.avi",
  "audio/wav",
  "audio/qcelp",
  "audio/x-ms-asf",
  "video/x-ms-asf",
  "application/vnd.ms-asf",
  "video/mpeg",
  "video/3gpp",
  "audio/mpeg",
  "audio/mp4",
  // RFC 4337
  "video/ogg",
  "audio/ogg",
  "audio/ogg; codecs=opus",
  "application/ogg",
  "audio/x-flac",
  "audio/ape",
  "audio/wavpack",
  "audio/amr",
  "application/pdf",
  "application/x-elf",
  "application/x-mach-binary",
  "application/x-msdownload",
  "application/x-shockwave-flash",
  "application/rtf",
  "application/wasm",
  "font/woff",
  "font/woff2",
  "application/vnd.ms-fontobject",
  "font/ttf",
  "font/otf",
  "image/x-icon",
  "video/x-flv",
  "application/postscript",
  "application/eps",
  "application/x-xz",
  "application/x-sqlite3",
  "application/x-nintendo-nes-rom",
  "application/x-google-chrome-extension",
  "application/vnd.ms-cab-compressed",
  "application/x-deb",
  "application/x-unix-archive",
  "application/x-rpm",
  "application/x-compress",
  "application/x-lzip",
  "application/x-cfb",
  "application/x-mie",
  "application/mxf",
  "video/mp2t",
  "application/x-blender",
  "image/bpg",
  "image/j2c",
  "image/jp2",
  "image/jpx",
  "image/jpm",
  "image/mj2",
  "audio/aiff",
  "application/xml",
  "application/x-mobipocket-ebook",
  "image/heif",
  "image/heif-sequence",
  "image/heic",
  "image/heic-sequence",
  "image/icns",
  "image/ktx",
  "application/dicom",
  "audio/x-musepack",
  "text/calendar",
  "text/vcard",
  "text/vtt",
  "model/gltf-binary",
  "application/vnd.tcpdump.pcap",
  "audio/x-dsf",
  // Non-standard
  "application/x.ms.shortcut",
  // Invented by us
  "application/x.apple.alias",
  // Invented by us
  "audio/x-voc",
  "audio/vnd.dolby.dd-raw",
  "audio/x-m4a",
  "image/apng",
  "image/x-olympus-orf",
  "image/x-sony-arw",
  "image/x-adobe-dng",
  "image/x-nikon-nef",
  "image/x-panasonic-rw2",
  "image/x-fujifilm-raf",
  "video/x-m4v",
  "video/3gpp2",
  "application/x-esri-shape",
  "audio/aac",
  "audio/x-it",
  "audio/x-s3m",
  "audio/x-xm",
  "video/MP1S",
  "video/MP2P",
  "application/vnd.sketchup.skp",
  "image/avif",
  "application/x-lzh-compressed",
  "application/pgp-encrypted",
  "application/x-asar",
  "model/stl",
  "application/vnd.ms-htmlhelp",
  "model/3mf",
  "image/jxl",
  "application/zstd",
  "image/jls",
  "application/vnd.ms-outlook",
  "image/vnd.dwg",
  "application/x-parquet",
  "application/java-vm",
  "application/x-arj",
  "application/x-cpio",
  "application/x-ace-compressed",
  "application/avro",
  "application/vnd.iccprofile",
  "application/x.autodesk.fbx",
  // Invented by us
  "application/vnd.visio",
  "application/vnd.android.package-archive"
];
const reasonableDetectionSizeInBytes = 4100;
async function fileTypeFromBuffer(input) {
  return new FileTypeParser().fromBuffer(input);
}
function _check(buffer, headers, options) {
  options = {
    offset: 0,
    ...options
  };
  for (const [index, header] of headers.entries()) {
    if (options.mask) {
      if (header !== (options.mask[index] & buffer[index + options.offset])) {
        return false;
      }
    } else if (header !== buffer[index + options.offset]) {
      return false;
    }
  }
  return true;
}
class FileTypeParser {
  constructor(options) {
    this.detectors = options?.customDetectors;
    this.tokenizerOptions = {
      abortSignal: options?.signal
    };
    this.fromTokenizer = this.fromTokenizer.bind(this);
    this.fromBuffer = this.fromBuffer.bind(this);
    this.parse = this.parse.bind(this);
  }
  async fromTokenizer(tokenizer) {
    const initialPosition = tokenizer.position;
    for (const detector of this.detectors || []) {
      const fileType = await detector(tokenizer);
      if (fileType) {
        return fileType;
      }
      if (initialPosition !== tokenizer.position) {
        return void 0;
      }
    }
    return this.parse(tokenizer);
  }
  async fromBuffer(input) {
    if (!(input instanceof Uint8Array || input instanceof ArrayBuffer)) {
      throw new TypeError(`Expected the \`input\` argument to be of type \`Uint8Array\` or \`ArrayBuffer\`, got \`${typeof input}\``);
    }
    const buffer = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (!(buffer?.length > 1)) {
      return;
    }
    return this.fromTokenizer(fromBuffer(buffer, this.tokenizerOptions));
  }
  async fromBlob(blob) {
    return this.fromStream(blob.stream());
  }
  async fromStream(stream) {
    const tokenizer = await fromWebStream(stream, this.tokenizerOptions);
    try {
      return await this.fromTokenizer(tokenizer);
    } finally {
      await tokenizer.close();
    }
  }
  async toDetectionStream(stream, options) {
    const { sampleSize = reasonableDetectionSizeInBytes } = options;
    let detectedFileType;
    let firstChunk;
    const reader = stream.getReader({ mode: "byob" });
    try {
      const { value: chunk, done } = await reader.read(new Uint8Array(sampleSize));
      firstChunk = chunk;
      if (!done && chunk) {
        try {
          detectedFileType = await this.fromBuffer(chunk.slice(0, sampleSize));
        } catch (error) {
          if (!(error instanceof EndOfStreamError)) {
            throw error;
          }
          detectedFileType = void 0;
        }
      }
      firstChunk = chunk;
    } finally {
      reader.releaseLock();
    }
    const transformStream = new TransformStream({
      async start(controller) {
        controller.enqueue(firstChunk);
      },
      transform(chunk, controller) {
        controller.enqueue(chunk);
      }
    });
    const newStream = stream.pipeThrough(transformStream);
    newStream.fileType = detectedFileType;
    return newStream;
  }
  check(header, options) {
    return _check(this.buffer, header, options);
  }
  checkString(header, options) {
    return this.check(stringToBytes(header), options);
  }
  async parse(tokenizer) {
    this.buffer = new Uint8Array(reasonableDetectionSizeInBytes);
    if (tokenizer.fileInfo.size === void 0) {
      tokenizer.fileInfo.size = Number.MAX_SAFE_INTEGER;
    }
    this.tokenizer = tokenizer;
    await tokenizer.peekBuffer(this.buffer, { length: 12, mayBeLess: true });
    if (this.check([66, 77])) {
      return {
        ext: "bmp",
        mime: "image/bmp"
      };
    }
    if (this.check([11, 119])) {
      return {
        ext: "ac3",
        mime: "audio/vnd.dolby.dd-raw"
      };
    }
    if (this.check([120, 1])) {
      return {
        ext: "dmg",
        mime: "application/x-apple-diskimage"
      };
    }
    if (this.check([77, 90])) {
      return {
        ext: "exe",
        mime: "application/x-msdownload"
      };
    }
    if (this.check([37, 33])) {
      await tokenizer.peekBuffer(this.buffer, { length: 24, mayBeLess: true });
      if (this.checkString("PS-Adobe-", { offset: 2 }) && this.checkString(" EPSF-", { offset: 14 })) {
        return {
          ext: "eps",
          mime: "application/eps"
        };
      }
      return {
        ext: "ps",
        mime: "application/postscript"
      };
    }
    if (this.check([31, 160]) || this.check([31, 157])) {
      return {
        ext: "Z",
        mime: "application/x-compress"
      };
    }
    if (this.check([199, 113])) {
      return {
        ext: "cpio",
        mime: "application/x-cpio"
      };
    }
    if (this.check([96, 234])) {
      return {
        ext: "arj",
        mime: "application/x-arj"
      };
    }
    if (this.check([239, 187, 191])) {
      this.tokenizer.ignore(3);
      return this.parse(tokenizer);
    }
    if (this.check([71, 73, 70])) {
      return {
        ext: "gif",
        mime: "image/gif"
      };
    }
    if (this.check([73, 73, 188])) {
      return {
        ext: "jxr",
        mime: "image/vnd.ms-photo"
      };
    }
    if (this.check([31, 139, 8])) {
      return {
        ext: "gz",
        mime: "application/gzip"
      };
    }
    if (this.check([66, 90, 104])) {
      return {
        ext: "bz2",
        mime: "application/x-bzip2"
      };
    }
    if (this.checkString("ID3")) {
      await tokenizer.ignore(6);
      const id3HeaderLength = await tokenizer.readToken(uint32SyncSafeToken);
      if (tokenizer.position + id3HeaderLength > tokenizer.fileInfo.size) {
        return {
          ext: "mp3",
          mime: "audio/mpeg"
        };
      }
      await tokenizer.ignore(id3HeaderLength);
      return this.fromTokenizer(tokenizer);
    }
    if (this.checkString("MP+")) {
      return {
        ext: "mpc",
        mime: "audio/x-musepack"
      };
    }
    if ((this.buffer[0] === 67 || this.buffer[0] === 70) && this.check([87, 83], { offset: 1 })) {
      return {
        ext: "swf",
        mime: "application/x-shockwave-flash"
      };
    }
    if (this.check([255, 216, 255])) {
      if (this.check([247], { offset: 3 })) {
        return {
          ext: "jls",
          mime: "image/jls"
        };
      }
      return {
        ext: "jpg",
        mime: "image/jpeg"
      };
    }
    if (this.check([79, 98, 106, 1])) {
      return {
        ext: "avro",
        mime: "application/avro"
      };
    }
    if (this.checkString("FLIF")) {
      return {
        ext: "flif",
        mime: "image/flif"
      };
    }
    if (this.checkString("8BPS")) {
      return {
        ext: "psd",
        mime: "image/vnd.adobe.photoshop"
      };
    }
    if (this.checkString("WEBP", { offset: 8 })) {
      return {
        ext: "webp",
        mime: "image/webp"
      };
    }
    if (this.checkString("MPCK")) {
      return {
        ext: "mpc",
        mime: "audio/x-musepack"
      };
    }
    if (this.checkString("FORM")) {
      return {
        ext: "aif",
        mime: "audio/aiff"
      };
    }
    if (this.checkString("icns", { offset: 0 })) {
      return {
        ext: "icns",
        mime: "image/icns"
      };
    }
    if (this.check([80, 75, 3, 4])) {
      try {
        while (tokenizer.position + 30 < tokenizer.fileInfo.size) {
          await tokenizer.readBuffer(this.buffer, { length: 30 });
          const view = new DataView(this.buffer.buffer);
          const zipHeader = {
            compressedSize: view.getUint32(18, true),
            uncompressedSize: view.getUint32(22, true),
            filenameLength: view.getUint16(26, true),
            extraFieldLength: view.getUint16(28, true)
          };
          zipHeader.filename = await tokenizer.readToken(new StringType(zipHeader.filenameLength, "utf-8"));
          await tokenizer.ignore(zipHeader.extraFieldLength);
          if (/classes\d*\.dex/.test(zipHeader.filename)) {
            return {
              ext: "apk",
              mime: "application/vnd.android.package-archive"
            };
          }
          if (zipHeader.filename === "META-INF/mozilla.rsa") {
            return {
              ext: "xpi",
              mime: "application/x-xpinstall"
            };
          }
          if (zipHeader.filename.endsWith(".rels") || zipHeader.filename.endsWith(".xml")) {
            const type = zipHeader.filename.split("/")[0];
            switch (type) {
              case "_rels":
                break;
              case "word":
                return {
                  ext: "docx",
                  mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                };
              case "ppt":
                return {
                  ext: "pptx",
                  mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                };
              case "xl":
                return {
                  ext: "xlsx",
                  mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                };
              case "visio":
                return {
                  ext: "vsdx",
                  mime: "application/vnd.visio"
                };
              default:
                break;
            }
          }
          if (zipHeader.filename.startsWith("xl/")) {
            return {
              ext: "xlsx",
              mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            };
          }
          if (zipHeader.filename.startsWith("3D/") && zipHeader.filename.endsWith(".model")) {
            return {
              ext: "3mf",
              mime: "model/3mf"
            };
          }
          if (zipHeader.filename === "mimetype" && zipHeader.compressedSize === zipHeader.uncompressedSize) {
            let mimeType = await tokenizer.readToken(new StringType(zipHeader.compressedSize, "utf-8"));
            mimeType = mimeType.trim();
            switch (mimeType) {
              case "application/epub+zip":
                return {
                  ext: "epub",
                  mime: "application/epub+zip"
                };
              case "application/vnd.oasis.opendocument.text":
                return {
                  ext: "odt",
                  mime: "application/vnd.oasis.opendocument.text"
                };
              case "application/vnd.oasis.opendocument.spreadsheet":
                return {
                  ext: "ods",
                  mime: "application/vnd.oasis.opendocument.spreadsheet"
                };
              case "application/vnd.oasis.opendocument.presentation":
                return {
                  ext: "odp",
                  mime: "application/vnd.oasis.opendocument.presentation"
                };
              default:
            }
          }
          if (zipHeader.compressedSize === 0) {
            let nextHeaderIndex = -1;
            while (nextHeaderIndex < 0 && tokenizer.position < tokenizer.fileInfo.size) {
              await tokenizer.peekBuffer(this.buffer, { mayBeLess: true });
              nextHeaderIndex = indexOf(this.buffer, new Uint8Array([80, 75, 3, 4]));
              await tokenizer.ignore(nextHeaderIndex >= 0 ? nextHeaderIndex : this.buffer.length);
            }
          } else {
            await tokenizer.ignore(zipHeader.compressedSize);
          }
        }
      } catch (error) {
        if (!(error instanceof EndOfStreamError)) {
          throw error;
        }
      }
      return {
        ext: "zip",
        mime: "application/zip"
      };
    }
    if (this.checkString("OggS")) {
      await tokenizer.ignore(28);
      const type = new Uint8Array(8);
      await tokenizer.readBuffer(type);
      if (_check(type, [79, 112, 117, 115, 72, 101, 97, 100])) {
        return {
          ext: "opus",
          mime: "audio/ogg; codecs=opus"
        };
      }
      if (_check(type, [128, 116, 104, 101, 111, 114, 97])) {
        return {
          ext: "ogv",
          mime: "video/ogg"
        };
      }
      if (_check(type, [1, 118, 105, 100, 101, 111, 0])) {
        return {
          ext: "ogm",
          mime: "video/ogg"
        };
      }
      if (_check(type, [127, 70, 76, 65, 67])) {
        return {
          ext: "oga",
          mime: "audio/ogg"
        };
      }
      if (_check(type, [83, 112, 101, 101, 120, 32, 32])) {
        return {
          ext: "spx",
          mime: "audio/ogg"
        };
      }
      if (_check(type, [1, 118, 111, 114, 98, 105, 115])) {
        return {
          ext: "ogg",
          mime: "audio/ogg"
        };
      }
      return {
        ext: "ogx",
        mime: "application/ogg"
      };
    }
    if (this.check([80, 75]) && (this.buffer[2] === 3 || this.buffer[2] === 5 || this.buffer[2] === 7) && (this.buffer[3] === 4 || this.buffer[3] === 6 || this.buffer[3] === 8)) {
      return {
        ext: "zip",
        mime: "application/zip"
      };
    }
    if (this.checkString("ftyp", { offset: 4 }) && (this.buffer[8] & 96) !== 0) {
      const brandMajor = new StringType(4, "latin1").get(this.buffer, 8).replace("\0", " ").trim();
      switch (brandMajor) {
        case "avif":
        case "avis":
          return { ext: "avif", mime: "image/avif" };
        case "mif1":
          return { ext: "heic", mime: "image/heif" };
        case "msf1":
          return { ext: "heic", mime: "image/heif-sequence" };
        case "heic":
        case "heix":
          return { ext: "heic", mime: "image/heic" };
        case "hevc":
        case "hevx":
          return { ext: "heic", mime: "image/heic-sequence" };
        case "qt":
          return { ext: "mov", mime: "video/quicktime" };
        case "M4V":
        case "M4VH":
        case "M4VP":
          return { ext: "m4v", mime: "video/x-m4v" };
        case "M4P":
          return { ext: "m4p", mime: "video/mp4" };
        case "M4B":
          return { ext: "m4b", mime: "audio/mp4" };
        case "M4A":
          return { ext: "m4a", mime: "audio/x-m4a" };
        case "F4V":
          return { ext: "f4v", mime: "video/mp4" };
        case "F4P":
          return { ext: "f4p", mime: "video/mp4" };
        case "F4A":
          return { ext: "f4a", mime: "audio/mp4" };
        case "F4B":
          return { ext: "f4b", mime: "audio/mp4" };
        case "crx":
          return { ext: "cr3", mime: "image/x-canon-cr3" };
        default:
          if (brandMajor.startsWith("3g")) {
            if (brandMajor.startsWith("3g2")) {
              return { ext: "3g2", mime: "video/3gpp2" };
            }
            return { ext: "3gp", mime: "video/3gpp" };
          }
          return { ext: "mp4", mime: "video/mp4" };
      }
    }
    if (this.checkString("MThd")) {
      return {
        ext: "mid",
        mime: "audio/midi"
      };
    }
    if (this.checkString("wOFF") && (this.check([0, 1, 0, 0], { offset: 4 }) || this.checkString("OTTO", { offset: 4 }))) {
      return {
        ext: "woff",
        mime: "font/woff"
      };
    }
    if (this.checkString("wOF2") && (this.check([0, 1, 0, 0], { offset: 4 }) || this.checkString("OTTO", { offset: 4 }))) {
      return {
        ext: "woff2",
        mime: "font/woff2"
      };
    }
    if (this.check([212, 195, 178, 161]) || this.check([161, 178, 195, 212])) {
      return {
        ext: "pcap",
        mime: "application/vnd.tcpdump.pcap"
      };
    }
    if (this.checkString("DSD ")) {
      return {
        ext: "dsf",
        mime: "audio/x-dsf"
        // Non-standard
      };
    }
    if (this.checkString("LZIP")) {
      return {
        ext: "lz",
        mime: "application/x-lzip"
      };
    }
    if (this.checkString("fLaC")) {
      return {
        ext: "flac",
        mime: "audio/x-flac"
      };
    }
    if (this.check([66, 80, 71, 251])) {
      return {
        ext: "bpg",
        mime: "image/bpg"
      };
    }
    if (this.checkString("wvpk")) {
      return {
        ext: "wv",
        mime: "audio/wavpack"
      };
    }
    if (this.checkString("%PDF")) {
      try {
        await tokenizer.ignore(1350);
        const maxBufferSize2 = 10 * 1024 * 1024;
        const buffer = new Uint8Array(Math.min(maxBufferSize2, tokenizer.fileInfo.size));
        await tokenizer.readBuffer(buffer, { mayBeLess: true });
        if (includes(buffer, new TextEncoder().encode("AIPrivateData"))) {
          return {
            ext: "ai",
            mime: "application/postscript"
          };
        }
      } catch (error) {
        if (!(error instanceof EndOfStreamError)) {
          throw error;
        }
      }
      return {
        ext: "pdf",
        mime: "application/pdf"
      };
    }
    if (this.check([0, 97, 115, 109])) {
      return {
        ext: "wasm",
        mime: "application/wasm"
      };
    }
    if (this.check([73, 73])) {
      const fileType = await this.readTiffHeader(false);
      if (fileType) {
        return fileType;
      }
    }
    if (this.check([77, 77])) {
      const fileType = await this.readTiffHeader(true);
      if (fileType) {
        return fileType;
      }
    }
    if (this.checkString("MAC ")) {
      return {
        ext: "ape",
        mime: "audio/ape"
      };
    }
    if (this.check([26, 69, 223, 163])) {
      async function readField() {
        const msb = await tokenizer.peekNumber(UINT8);
        let mask = 128;
        let ic = 0;
        while ((msb & mask) === 0 && mask !== 0) {
          ++ic;
          mask >>= 1;
        }
        const id = new Uint8Array(ic + 1);
        await tokenizer.readBuffer(id);
        return id;
      }
      async function readElement() {
        const idField = await readField();
        const lengthField = await readField();
        lengthField[0] ^= 128 >> lengthField.length - 1;
        const nrLength = Math.min(6, lengthField.length);
        const idView = new DataView(idField.buffer);
        const lengthView = new DataView(lengthField.buffer, lengthField.length - nrLength, nrLength);
        return {
          id: getUintBE(idView),
          len: getUintBE(lengthView)
        };
      }
      async function readChildren(children) {
        while (children > 0) {
          const element = await readElement();
          if (element.id === 17026) {
            const rawValue = await tokenizer.readToken(new StringType(element.len));
            return rawValue.replaceAll(/\00.*$/g, "");
          }
          await tokenizer.ignore(element.len);
          --children;
        }
      }
      const re = await readElement();
      const docType = await readChildren(re.len);
      switch (docType) {
        case "webm":
          return {
            ext: "webm",
            mime: "video/webm"
          };
        case "matroska":
          return {
            ext: "mkv",
            mime: "video/x-matroska"
          };
        default:
          return;
      }
    }
    if (this.check([82, 73, 70, 70])) {
      if (this.check([65, 86, 73], { offset: 8 })) {
        return {
          ext: "avi",
          mime: "video/vnd.avi"
        };
      }
      if (this.check([87, 65, 86, 69], { offset: 8 })) {
        return {
          ext: "wav",
          mime: "audio/wav"
        };
      }
      if (this.check([81, 76, 67, 77], { offset: 8 })) {
        return {
          ext: "qcp",
          mime: "audio/qcelp"
        };
      }
    }
    if (this.checkString("SQLi")) {
      return {
        ext: "sqlite",
        mime: "application/x-sqlite3"
      };
    }
    if (this.check([78, 69, 83, 26])) {
      return {
        ext: "nes",
        mime: "application/x-nintendo-nes-rom"
      };
    }
    if (this.checkString("Cr24")) {
      return {
        ext: "crx",
        mime: "application/x-google-chrome-extension"
      };
    }
    if (this.checkString("MSCF") || this.checkString("ISc(")) {
      return {
        ext: "cab",
        mime: "application/vnd.ms-cab-compressed"
      };
    }
    if (this.check([237, 171, 238, 219])) {
      return {
        ext: "rpm",
        mime: "application/x-rpm"
      };
    }
    if (this.check([197, 208, 211, 198])) {
      return {
        ext: "eps",
        mime: "application/eps"
      };
    }
    if (this.check([40, 181, 47, 253])) {
      return {
        ext: "zst",
        mime: "application/zstd"
      };
    }
    if (this.check([127, 69, 76, 70])) {
      return {
        ext: "elf",
        mime: "application/x-elf"
      };
    }
    if (this.check([33, 66, 68, 78])) {
      return {
        ext: "pst",
        mime: "application/vnd.ms-outlook"
      };
    }
    if (this.checkString("PAR1")) {
      return {
        ext: "parquet",
        mime: "application/x-parquet"
      };
    }
    if (this.check([207, 250, 237, 254])) {
      return {
        ext: "macho",
        mime: "application/x-mach-binary"
      };
    }
    if (this.check([79, 84, 84, 79, 0])) {
      return {
        ext: "otf",
        mime: "font/otf"
      };
    }
    if (this.checkString("#!AMR")) {
      return {
        ext: "amr",
        mime: "audio/amr"
      };
    }
    if (this.checkString("{\\rtf")) {
      return {
        ext: "rtf",
        mime: "application/rtf"
      };
    }
    if (this.check([70, 76, 86, 1])) {
      return {
        ext: "flv",
        mime: "video/x-flv"
      };
    }
    if (this.checkString("IMPM")) {
      return {
        ext: "it",
        mime: "audio/x-it"
      };
    }
    if (this.checkString("-lh0-", { offset: 2 }) || this.checkString("-lh1-", { offset: 2 }) || this.checkString("-lh2-", { offset: 2 }) || this.checkString("-lh3-", { offset: 2 }) || this.checkString("-lh4-", { offset: 2 }) || this.checkString("-lh5-", { offset: 2 }) || this.checkString("-lh6-", { offset: 2 }) || this.checkString("-lh7-", { offset: 2 }) || this.checkString("-lzs-", { offset: 2 }) || this.checkString("-lz4-", { offset: 2 }) || this.checkString("-lz5-", { offset: 2 }) || this.checkString("-lhd-", { offset: 2 })) {
      return {
        ext: "lzh",
        mime: "application/x-lzh-compressed"
      };
    }
    if (this.check([0, 0, 1, 186])) {
      if (this.check([33], { offset: 4, mask: [241] })) {
        return {
          ext: "mpg",
          // May also be .ps, .mpeg
          mime: "video/MP1S"
        };
      }
      if (this.check([68], { offset: 4, mask: [196] })) {
        return {
          ext: "mpg",
          // May also be .mpg, .m2p, .vob or .sub
          mime: "video/MP2P"
        };
      }
    }
    if (this.checkString("ITSF")) {
      return {
        ext: "chm",
        mime: "application/vnd.ms-htmlhelp"
      };
    }
    if (this.check([202, 254, 186, 190])) {
      return {
        ext: "class",
        mime: "application/java-vm"
      };
    }
    if (this.check([253, 55, 122, 88, 90, 0])) {
      return {
        ext: "xz",
        mime: "application/x-xz"
      };
    }
    if (this.checkString("<?xml ")) {
      return {
        ext: "xml",
        mime: "application/xml"
      };
    }
    if (this.check([55, 122, 188, 175, 39, 28])) {
      return {
        ext: "7z",
        mime: "application/x-7z-compressed"
      };
    }
    if (this.check([82, 97, 114, 33, 26, 7]) && (this.buffer[6] === 0 || this.buffer[6] === 1)) {
      return {
        ext: "rar",
        mime: "application/x-rar-compressed"
      };
    }
    if (this.checkString("solid ")) {
      return {
        ext: "stl",
        mime: "model/stl"
      };
    }
    if (this.checkString("AC")) {
      const version = new StringType(4, "latin1").get(this.buffer, 2);
      if (version.match("^d*") && version >= 1e3 && version <= 1050) {
        return {
          ext: "dwg",
          mime: "image/vnd.dwg"
        };
      }
    }
    if (this.checkString("070707")) {
      return {
        ext: "cpio",
        mime: "application/x-cpio"
      };
    }
    if (this.checkString("BLENDER")) {
      return {
        ext: "blend",
        mime: "application/x-blender"
      };
    }
    if (this.checkString("!<arch>")) {
      await tokenizer.ignore(8);
      const string = await tokenizer.readToken(new StringType(13, "ascii"));
      if (string === "debian-binary") {
        return {
          ext: "deb",
          mime: "application/x-deb"
        };
      }
      return {
        ext: "ar",
        mime: "application/x-unix-archive"
      };
    }
    if (this.checkString("WEBVTT") && // One of LF, CR, tab, space, or end of file must follow "WEBVTT" per the spec (see `fixture/fixture-vtt-*.vtt` for examples). Note that `\0` is technically the null character (there is no such thing as an EOF character). However, checking for `\0` gives us the same result as checking for the end of the stream.
    ["\n", "\r", "	", " ", "\0"].some((char7) => this.checkString(char7, { offset: 6 }))) {
      return {
        ext: "vtt",
        mime: "text/vtt"
      };
    }
    if (this.check([137, 80, 78, 71, 13, 10, 26, 10])) {
      await tokenizer.ignore(8);
      async function readChunkHeader() {
        return {
          length: await tokenizer.readToken(INT32_BE),
          type: await tokenizer.readToken(new StringType(4, "latin1"))
        };
      }
      do {
        const chunk = await readChunkHeader();
        if (chunk.length < 0) {
          return;
        }
        switch (chunk.type) {
          case "IDAT":
            return {
              ext: "png",
              mime: "image/png"
            };
          case "acTL":
            return {
              ext: "apng",
              mime: "image/apng"
            };
          default:
            await tokenizer.ignore(chunk.length + 4);
        }
      } while (tokenizer.position + 8 < tokenizer.fileInfo.size);
      return {
        ext: "png",
        mime: "image/png"
      };
    }
    if (this.check([65, 82, 82, 79, 87, 49, 0, 0])) {
      return {
        ext: "arrow",
        mime: "application/x-apache-arrow"
      };
    }
    if (this.check([103, 108, 84, 70, 2, 0, 0, 0])) {
      return {
        ext: "glb",
        mime: "model/gltf-binary"
      };
    }
    if (this.check([102, 114, 101, 101], { offset: 4 }) || this.check([109, 100, 97, 116], { offset: 4 }) || this.check([109, 111, 111, 118], { offset: 4 }) || this.check([119, 105, 100, 101], { offset: 4 })) {
      return {
        ext: "mov",
        mime: "video/quicktime"
      };
    }
    if (this.check([73, 73, 82, 79, 8, 0, 0, 0, 24])) {
      return {
        ext: "orf",
        mime: "image/x-olympus-orf"
      };
    }
    if (this.checkString("gimp xcf ")) {
      return {
        ext: "xcf",
        mime: "image/x-xcf"
      };
    }
    if (this.check([73, 73, 85, 0, 24, 0, 0, 0, 136, 231, 116, 216])) {
      return {
        ext: "rw2",
        mime: "image/x-panasonic-rw2"
      };
    }
    if (this.check([48, 38, 178, 117, 142, 102, 207, 17, 166, 217])) {
      async function readHeader() {
        const guid = new Uint8Array(16);
        await tokenizer.readBuffer(guid);
        return {
          id: guid,
          size: Number(await tokenizer.readToken(UINT64_LE))
        };
      }
      await tokenizer.ignore(30);
      while (tokenizer.position + 24 < tokenizer.fileInfo.size) {
        const header = await readHeader();
        let payload = header.size - 24;
        if (_check(header.id, [145, 7, 220, 183, 183, 169, 207, 17, 142, 230, 0, 192, 12, 32, 83, 101])) {
          const typeId = new Uint8Array(16);
          payload -= await tokenizer.readBuffer(typeId);
          if (_check(typeId, [64, 158, 105, 248, 77, 91, 207, 17, 168, 253, 0, 128, 95, 92, 68, 43])) {
            return {
              ext: "asf",
              mime: "audio/x-ms-asf"
            };
          }
          if (_check(typeId, [192, 239, 25, 188, 77, 91, 207, 17, 168, 253, 0, 128, 95, 92, 68, 43])) {
            return {
              ext: "asf",
              mime: "video/x-ms-asf"
            };
          }
          break;
        }
        await tokenizer.ignore(payload);
      }
      return {
        ext: "asf",
        mime: "application/vnd.ms-asf"
      };
    }
    if (this.check([171, 75, 84, 88, 32, 49, 49, 187, 13, 10, 26, 10])) {
      return {
        ext: "ktx",
        mime: "image/ktx"
      };
    }
    if ((this.check([126, 16, 4]) || this.check([126, 24, 4])) && this.check([48, 77, 73, 69], { offset: 4 })) {
      return {
        ext: "mie",
        mime: "application/x-mie"
      };
    }
    if (this.check([39, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { offset: 2 })) {
      return {
        ext: "shp",
        mime: "application/x-esri-shape"
      };
    }
    if (this.check([255, 79, 255, 81])) {
      return {
        ext: "j2c",
        mime: "image/j2c"
      };
    }
    if (this.check([0, 0, 0, 12, 106, 80, 32, 32, 13, 10, 135, 10])) {
      await tokenizer.ignore(20);
      const type = await tokenizer.readToken(new StringType(4, "ascii"));
      switch (type) {
        case "jp2 ":
          return {
            ext: "jp2",
            mime: "image/jp2"
          };
        case "jpx ":
          return {
            ext: "jpx",
            mime: "image/jpx"
          };
        case "jpm ":
          return {
            ext: "jpm",
            mime: "image/jpm"
          };
        case "mjp2":
          return {
            ext: "mj2",
            mime: "image/mj2"
          };
        default:
          return;
      }
    }
    if (this.check([255, 10]) || this.check([0, 0, 0, 12, 74, 88, 76, 32, 13, 10, 135, 10])) {
      return {
        ext: "jxl",
        mime: "image/jxl"
      };
    }
    if (this.check([254, 255])) {
      if (this.check([0, 60, 0, 63, 0, 120, 0, 109, 0, 108], { offset: 2 })) {
        return {
          ext: "xml",
          mime: "application/xml"
        };
      }
      return void 0;
    }
    if (this.check([0, 0, 1, 186]) || this.check([0, 0, 1, 179])) {
      return {
        ext: "mpg",
        mime: "video/mpeg"
      };
    }
    if (this.check([0, 1, 0, 0, 0])) {
      return {
        ext: "ttf",
        mime: "font/ttf"
      };
    }
    if (this.check([0, 0, 1, 0])) {
      return {
        ext: "ico",
        mime: "image/x-icon"
      };
    }
    if (this.check([0, 0, 2, 0])) {
      return {
        ext: "cur",
        mime: "image/x-icon"
      };
    }
    if (this.check([208, 207, 17, 224, 161, 177, 26, 225])) {
      return {
        ext: "cfb",
        mime: "application/x-cfb"
      };
    }
    await tokenizer.peekBuffer(this.buffer, { length: Math.min(256, tokenizer.fileInfo.size), mayBeLess: true });
    if (this.check([97, 99, 115, 112], { offset: 36 })) {
      return {
        ext: "icc",
        mime: "application/vnd.iccprofile"
      };
    }
    if (this.checkString("**ACE", { offset: 7 }) && this.checkString("**", { offset: 12 })) {
      return {
        ext: "ace",
        mime: "application/x-ace-compressed"
      };
    }
    if (this.checkString("BEGIN:")) {
      if (this.checkString("VCARD", { offset: 6 })) {
        return {
          ext: "vcf",
          mime: "text/vcard"
        };
      }
      if (this.checkString("VCALENDAR", { offset: 6 })) {
        return {
          ext: "ics",
          mime: "text/calendar"
        };
      }
    }
    if (this.checkString("FUJIFILMCCD-RAW")) {
      return {
        ext: "raf",
        mime: "image/x-fujifilm-raf"
      };
    }
    if (this.checkString("Extended Module:")) {
      return {
        ext: "xm",
        mime: "audio/x-xm"
      };
    }
    if (this.checkString("Creative Voice File")) {
      return {
        ext: "voc",
        mime: "audio/x-voc"
      };
    }
    if (this.check([4, 0, 0, 0]) && this.buffer.length >= 16) {
      const jsonSize = new DataView(this.buffer.buffer).getUint32(12, true);
      if (jsonSize > 12 && this.buffer.length >= jsonSize + 16) {
        try {
          const header = new TextDecoder().decode(this.buffer.slice(16, jsonSize + 16));
          const json = JSON.parse(header);
          if (json.files) {
            return {
              ext: "asar",
              mime: "application/x-asar"
            };
          }
        } catch {
        }
      }
    }
    if (this.check([6, 14, 43, 52, 2, 5, 1, 1, 13, 1, 2, 1, 1, 2])) {
      return {
        ext: "mxf",
        mime: "application/mxf"
      };
    }
    if (this.checkString("SCRM", { offset: 44 })) {
      return {
        ext: "s3m",
        mime: "audio/x-s3m"
      };
    }
    if (this.check([71]) && this.check([71], { offset: 188 })) {
      return {
        ext: "mts",
        mime: "video/mp2t"
      };
    }
    if (this.check([71], { offset: 4 }) && this.check([71], { offset: 196 })) {
      return {
        ext: "mts",
        mime: "video/mp2t"
      };
    }
    if (this.check([66, 79, 79, 75, 77, 79, 66, 73], { offset: 60 })) {
      return {
        ext: "mobi",
        mime: "application/x-mobipocket-ebook"
      };
    }
    if (this.check([68, 73, 67, 77], { offset: 128 })) {
      return {
        ext: "dcm",
        mime: "application/dicom"
      };
    }
    if (this.check([76, 0, 0, 0, 1, 20, 2, 0, 0, 0, 0, 0, 192, 0, 0, 0, 0, 0, 0, 70])) {
      return {
        ext: "lnk",
        mime: "application/x.ms.shortcut"
        // Invented by us
      };
    }
    if (this.check([98, 111, 111, 107, 0, 0, 0, 0, 109, 97, 114, 107, 0, 0, 0, 0])) {
      return {
        ext: "alias",
        mime: "application/x.apple.alias"
        // Invented by us
      };
    }
    if (this.checkString("Kaydara FBX Binary  \0")) {
      return {
        ext: "fbx",
        mime: "application/x.autodesk.fbx"
        // Invented by us
      };
    }
    if (this.check([76, 80], { offset: 34 }) && (this.check([0, 0, 1], { offset: 8 }) || this.check([1, 0, 2], { offset: 8 }) || this.check([2, 0, 2], { offset: 8 }))) {
      return {
        ext: "eot",
        mime: "application/vnd.ms-fontobject"
      };
    }
    if (this.check([6, 6, 237, 245, 216, 29, 70, 229, 189, 49, 239, 231, 254, 116, 183, 29])) {
      return {
        ext: "indd",
        mime: "application/x-indesign"
      };
    }
    await tokenizer.peekBuffer(this.buffer, { length: Math.min(512, tokenizer.fileInfo.size), mayBeLess: true });
    if (tarHeaderChecksumMatches(this.buffer)) {
      return {
        ext: "tar",
        mime: "application/x-tar"
      };
    }
    if (this.check([255, 254])) {
      if (this.check([60, 0, 63, 0, 120, 0, 109, 0, 108, 0], { offset: 2 })) {
        return {
          ext: "xml",
          mime: "application/xml"
        };
      }
      if (this.check([255, 14, 83, 0, 107, 0, 101, 0, 116, 0, 99, 0, 104, 0, 85, 0, 112, 0, 32, 0, 77, 0, 111, 0, 100, 0, 101, 0, 108, 0], { offset: 2 })) {
        return {
          ext: "skp",
          mime: "application/vnd.sketchup.skp"
        };
      }
      return void 0;
    }
    if (this.checkString("-----BEGIN PGP MESSAGE-----")) {
      return {
        ext: "pgp",
        mime: "application/pgp-encrypted"
      };
    }
    if (this.buffer.length >= 2 && this.check([255, 224], { offset: 0, mask: [255, 224] })) {
      if (this.check([16], { offset: 1, mask: [22] })) {
        if (this.check([8], { offset: 1, mask: [8] })) {
          return {
            ext: "aac",
            mime: "audio/aac"
          };
        }
        return {
          ext: "aac",
          mime: "audio/aac"
        };
      }
      if (this.check([2], { offset: 1, mask: [6] })) {
        return {
          ext: "mp3",
          mime: "audio/mpeg"
        };
      }
      if (this.check([4], { offset: 1, mask: [6] })) {
        return {
          ext: "mp2",
          mime: "audio/mpeg"
        };
      }
      if (this.check([6], { offset: 1, mask: [6] })) {
        return {
          ext: "mp1",
          mime: "audio/mpeg"
        };
      }
    }
  }
  async readTiffTag(bigEndian) {
    const tagId = await this.tokenizer.readToken(bigEndian ? UINT16_BE : UINT16_LE);
    this.tokenizer.ignore(10);
    switch (tagId) {
      case 50341:
        return {
          ext: "arw",
          mime: "image/x-sony-arw"
        };
      case 50706:
        return {
          ext: "dng",
          mime: "image/x-adobe-dng"
        };
    }
  }
  async readTiffIFD(bigEndian) {
    const numberOfTags = await this.tokenizer.readToken(bigEndian ? UINT16_BE : UINT16_LE);
    for (let n = 0; n < numberOfTags; ++n) {
      const fileType = await this.readTiffTag(bigEndian);
      if (fileType) {
        return fileType;
      }
    }
  }
  async readTiffHeader(bigEndian) {
    const version = (bigEndian ? UINT16_BE : UINT16_LE).get(this.buffer, 2);
    const ifdOffset = (bigEndian ? UINT32_BE : UINT32_LE).get(this.buffer, 4);
    if (version === 42) {
      if (ifdOffset >= 6) {
        if (this.checkString("CR", { offset: 8 })) {
          return {
            ext: "cr2",
            mime: "image/x-canon-cr2"
          };
        }
        if (ifdOffset >= 8 && (this.check([28, 0, 254, 0], { offset: 8 }) || this.check([31, 0, 11, 0], { offset: 8 }))) {
          return {
            ext: "nef",
            mime: "image/x-nikon-nef"
          };
        }
      }
      await this.tokenizer.ignore(ifdOffset);
      const fileType = await this.readTiffIFD(bigEndian);
      return fileType ?? {
        ext: "tif",
        mime: "image/tiff"
      };
    }
    if (version === 43) {
      return {
        ext: "tif",
        mime: "image/tiff"
      };
    }
  }
}
new Set(extensions);
new Set(mimeTypes);
var contentType = {};
/*!
 * content-type
 * Copyright(c) 2015 Douglas Christopher Wilson
 * MIT Licensed
 */
var PARAM_REGEXP = /; *([!#$%&'*+.^_`|~0-9A-Za-z-]+) *= *("(?:[\u000b\u0020\u0021\u0023-\u005b\u005d-\u007e\u0080-\u00ff]|\\[\u000b\u0020-\u00ff])*"|[!#$%&'*+.^_`|~0-9A-Za-z-]+) */g;
var TEXT_REGEXP = /^[\u000b\u0020-\u007e\u0080-\u00ff]+$/;
var TOKEN_REGEXP = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
var QESC_REGEXP = /\\([\u000b\u0020-\u00ff])/g;
var QUOTE_REGEXP = /([\\"])/g;
var TYPE_REGEXP$1 = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+\/[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
contentType.format = format$1;
contentType.parse = parse$2;
function format$1(obj) {
  if (!obj || typeof obj !== "object") {
    throw new TypeError("argument obj is required");
  }
  var parameters = obj.parameters;
  var type = obj.type;
  if (!type || !TYPE_REGEXP$1.test(type)) {
    throw new TypeError("invalid type");
  }
  var string = type;
  if (parameters && typeof parameters === "object") {
    var param;
    var params = Object.keys(parameters).sort();
    for (var i = 0; i < params.length; i++) {
      param = params[i];
      if (!TOKEN_REGEXP.test(param)) {
        throw new TypeError("invalid parameter name");
      }
      string += "; " + param + "=" + qstring(parameters[param]);
    }
  }
  return string;
}
function parse$2(string) {
  if (!string) {
    throw new TypeError("argument string is required");
  }
  var header = typeof string === "object" ? getcontenttype(string) : string;
  if (typeof header !== "string") {
    throw new TypeError("argument string is required to be a string");
  }
  var index = header.indexOf(";");
  var type = index !== -1 ? header.slice(0, index).trim() : header.trim();
  if (!TYPE_REGEXP$1.test(type)) {
    throw new TypeError("invalid media type");
  }
  var obj = new ContentType(type.toLowerCase());
  if (index !== -1) {
    var key;
    var match;
    var value;
    PARAM_REGEXP.lastIndex = index;
    while (match = PARAM_REGEXP.exec(header)) {
      if (match.index !== index) {
        throw new TypeError("invalid parameter format");
      }
      index += match[0].length;
      key = match[1].toLowerCase();
      value = match[2];
      if (value.charCodeAt(0) === 34) {
        value = value.slice(1, -1);
        if (value.indexOf("\\") !== -1) {
          value = value.replace(QESC_REGEXP, "$1");
        }
      }
      obj.parameters[key] = value;
    }
    if (index !== header.length) {
      throw new TypeError("invalid parameter format");
    }
  }
  return obj;
}
function getcontenttype(obj) {
  var header;
  if (typeof obj.getHeader === "function") {
    header = obj.getHeader("content-type");
  } else if (typeof obj.headers === "object") {
    header = obj.headers && obj.headers["content-type"];
  }
  if (typeof header !== "string") {
    throw new TypeError("content-type header is missing from object");
  }
  return header;
}
function qstring(val) {
  var str = String(val);
  if (TOKEN_REGEXP.test(str)) {
    return str;
  }
  if (str.length > 0 && !TEXT_REGEXP.test(str)) {
    throw new TypeError("invalid parameter value");
  }
  return '"' + str.replace(QUOTE_REGEXP, "\\$1") + '"';
}
function ContentType(type) {
  this.parameters = /* @__PURE__ */ Object.create(null);
  this.type = type;
}
var mediaTyper = {};
/*!
 * media-typer
 * Copyright(c) 2014-2017 Douglas Christopher Wilson
 * MIT Licensed
 */
var SUBTYPE_NAME_REGEXP = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.-]{0,126}$/;
var TYPE_NAME_REGEXP = /^[A-Za-z0-9][A-Za-z0-9!#$&^_-]{0,126}$/;
var TYPE_REGEXP = /^ *([A-Za-z0-9][A-Za-z0-9!#$&^_-]{0,126})\/([A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}) *$/;
mediaTyper.format = format;
mediaTyper.parse = parse$1;
mediaTyper.test = test;
function format(obj) {
  if (!obj || typeof obj !== "object") {
    throw new TypeError("argument obj is required");
  }
  var subtype = obj.subtype;
  var suffix = obj.suffix;
  var type = obj.type;
  if (!type || !TYPE_NAME_REGEXP.test(type)) {
    throw new TypeError("invalid type");
  }
  if (!subtype || !SUBTYPE_NAME_REGEXP.test(subtype)) {
    throw new TypeError("invalid subtype");
  }
  var string = type + "/" + subtype;
  if (suffix) {
    if (!TYPE_NAME_REGEXP.test(suffix)) {
      throw new TypeError("invalid suffix");
    }
    string += "+" + suffix;
  }
  return string;
}
function test(string) {
  if (typeof string !== "string") {
    throw new TypeError("argument string is required to be a string");
  }
  return TYPE_REGEXP.test(string.toLowerCase());
}
function parse$1(string) {
  if (typeof string !== "string") {
    throw new TypeError("argument string is required to be a string");
  }
  var match = TYPE_REGEXP.exec(string.toLowerCase());
  if (!match) {
    throw new TypeError("invalid media type");
  }
  var type = match[1];
  var subtype = match[2];
  var suffix;
  var index = subtype.lastIndexOf("+");
  if (index !== -1) {
    suffix = subtype.substr(index + 1);
    subtype = subtype.substr(0, index);
  }
  return new MediaType(type, subtype, suffix);
}
function MediaType(type, subtype, suffix) {
  this.type = type;
  this.subtype = subtype;
  this.suffix = suffix;
}
var DataType$2;
(function(DataType2) {
  DataType2[DataType2["string"] = 0] = "string";
  DataType2[DataType2["uint"] = 1] = "uint";
  DataType2[DataType2["uid"] = 2] = "uid";
  DataType2[DataType2["bool"] = 3] = "bool";
  DataType2[DataType2["binary"] = 4] = "binary";
  DataType2[DataType2["float"] = 5] = "float";
})(DataType$2 || (DataType$2 = {}));
var TargetType;
(function(TargetType2) {
  TargetType2[TargetType2["shot"] = 10] = "shot";
  TargetType2[TargetType2["scene"] = 20] = "scene";
  TargetType2[TargetType2["track"] = 30] = "track";
  TargetType2[TargetType2["part"] = 40] = "part";
  TargetType2[TargetType2["album"] = 50] = "album";
  TargetType2[TargetType2["edition"] = 60] = "edition";
  TargetType2[TargetType2["collection"] = 70] = "collection";
})(TargetType || (TargetType = {}));
var TrackType;
(function(TrackType2) {
  TrackType2[TrackType2["video"] = 1] = "video";
  TrackType2[TrackType2["audio"] = 2] = "audio";
  TrackType2[TrackType2["complex"] = 3] = "complex";
  TrackType2[TrackType2["logo"] = 4] = "logo";
  TrackType2[TrackType2["subtitle"] = 17] = "subtitle";
  TrackType2[TrackType2["button"] = 18] = "button";
  TrackType2[TrackType2["control"] = 32] = "control";
})(TrackType || (TrackType = {}));
const commonTags = {
  year: { multiple: false },
  track: { multiple: false },
  disk: { multiple: false },
  title: { multiple: false },
  artist: { multiple: false },
  artists: { multiple: true, unique: true },
  albumartist: { multiple: false },
  album: { multiple: false },
  date: { multiple: false },
  originaldate: { multiple: false },
  originalyear: { multiple: false },
  releasedate: { multiple: false },
  comment: { multiple: true, unique: false },
  genre: { multiple: true, unique: true },
  picture: { multiple: true, unique: true },
  composer: { multiple: true, unique: true },
  lyrics: { multiple: true, unique: false },
  albumsort: { multiple: false, unique: true },
  titlesort: { multiple: false, unique: true },
  work: { multiple: false, unique: true },
  artistsort: { multiple: false, unique: true },
  albumartistsort: { multiple: false, unique: true },
  composersort: { multiple: false, unique: true },
  lyricist: { multiple: true, unique: true },
  writer: { multiple: true, unique: true },
  conductor: { multiple: true, unique: true },
  remixer: { multiple: true, unique: true },
  arranger: { multiple: true, unique: true },
  engineer: { multiple: true, unique: true },
  producer: { multiple: true, unique: true },
  technician: { multiple: true, unique: true },
  djmixer: { multiple: true, unique: true },
  mixer: { multiple: true, unique: true },
  label: { multiple: true, unique: true },
  grouping: { multiple: false },
  subtitle: { multiple: true },
  discsubtitle: { multiple: false },
  totaltracks: { multiple: false },
  totaldiscs: { multiple: false },
  compilation: { multiple: false },
  rating: { multiple: true },
  bpm: { multiple: false },
  mood: { multiple: false },
  media: { multiple: false },
  catalognumber: { multiple: true, unique: true },
  tvShow: { multiple: false },
  tvShowSort: { multiple: false },
  tvSeason: { multiple: false },
  tvEpisode: { multiple: false },
  tvEpisodeId: { multiple: false },
  tvNetwork: { multiple: false },
  podcast: { multiple: false },
  podcasturl: { multiple: false },
  releasestatus: { multiple: false },
  releasetype: { multiple: true },
  releasecountry: { multiple: false },
  script: { multiple: false },
  language: { multiple: false },
  copyright: { multiple: false },
  license: { multiple: false },
  encodedby: { multiple: false },
  encodersettings: { multiple: false },
  gapless: { multiple: false },
  barcode: { multiple: false },
  isrc: { multiple: true },
  asin: { multiple: false },
  musicbrainz_recordingid: { multiple: false },
  musicbrainz_trackid: { multiple: false },
  musicbrainz_albumid: { multiple: false },
  musicbrainz_artistid: { multiple: true },
  musicbrainz_albumartistid: { multiple: true },
  musicbrainz_releasegroupid: { multiple: false },
  musicbrainz_workid: { multiple: false },
  musicbrainz_trmid: { multiple: false },
  musicbrainz_discid: { multiple: false },
  acoustid_id: { multiple: false },
  acoustid_fingerprint: { multiple: false },
  musicip_puid: { multiple: false },
  musicip_fingerprint: { multiple: false },
  website: { multiple: false },
  "performer:instrument": { multiple: true, unique: true },
  averageLevel: { multiple: false },
  peakLevel: { multiple: false },
  notes: { multiple: true, unique: false },
  key: { multiple: false },
  originalalbum: { multiple: false },
  originalartist: { multiple: false },
  discogs_artist_id: { multiple: true, unique: true },
  discogs_release_id: { multiple: false },
  discogs_label_id: { multiple: false },
  discogs_master_release_id: { multiple: false },
  discogs_votes: { multiple: false },
  discogs_rating: { multiple: false },
  replaygain_track_peak: { multiple: false },
  replaygain_track_gain: { multiple: false },
  replaygain_album_peak: { multiple: false },
  replaygain_album_gain: { multiple: false },
  replaygain_track_minmax: { multiple: false },
  replaygain_album_minmax: { multiple: false },
  replaygain_undo: { multiple: false },
  description: { multiple: true },
  longDescription: { multiple: false },
  category: { multiple: true },
  hdVideo: { multiple: false },
  keywords: { multiple: true },
  movement: { multiple: false },
  movementIndex: { multiple: false },
  movementTotal: { multiple: false },
  podcastId: { multiple: false },
  showMovement: { multiple: false },
  stik: { multiple: false }
};
function isSingleton(alias) {
  return commonTags.hasOwnProperty(alias) && !commonTags[alias].multiple;
}
function isUnique(alias) {
  return !commonTags[alias].multiple || commonTags[alias].unique;
}
class CommonTagMapper {
  static toIntOrNull(str) {
    const cleaned = parseInt(str, 10);
    return isNaN(cleaned) ? null : cleaned;
  }
  // TODO: a string of 1of1 would fail to be converted
  // converts 1/10 to no : 1, of : 10
  // or 1 to no : 1, of : 0
  static normalizeTrack(origVal) {
    const split = origVal.toString().split("/");
    return {
      no: parseInt(split[0], 10) || null,
      of: parseInt(split[1], 10) || null
    };
  }
  constructor(tagTypes, tagMap2) {
    this.tagTypes = tagTypes;
    this.tagMap = tagMap2;
  }
  /**
   * Process and set common tags
   * write common tags to
   * @param tag Native tag
   * @param warnings Register warnings
   * @return common name
   */
  mapGenericTag(tag, warnings) {
    tag = { id: tag.id, value: tag.value };
    this.postMap(tag, warnings);
    const id = this.getCommonName(tag.id);
    return id ? { id, value: tag.value } : null;
  }
  /**
   * Convert native tag key to common tag key
   * @param tag Native header tag
   * @return common tag name (alias)
   */
  getCommonName(tag) {
    return this.tagMap[tag];
  }
  /**
   * Handle post mapping exceptions / correction
   * @param tag Tag e.g. {"©alb", "Buena Vista Social Club")
   * @param warnings Used to register warnings
   */
  postMap(tag, warnings) {
    return;
  }
}
CommonTagMapper.maxRatingScore = 1;
const id3v1TagMap = {
  title: "title",
  artist: "artist",
  album: "album",
  year: "year",
  comment: "comment",
  track: "track",
  genre: "genre"
};
class ID3v1TagMapper extends CommonTagMapper {
  constructor() {
    super(["ID3v1"], id3v1TagMap);
  }
}
class CaseInsensitiveTagMap extends CommonTagMapper {
  constructor(tagTypes, tagMap2) {
    const upperCaseMap = {};
    for (const tag of Object.keys(tagMap2)) {
      upperCaseMap[tag.toUpperCase()] = tagMap2[tag];
    }
    super(tagTypes, upperCaseMap);
  }
  /**
   * @tag  Native header tag
   * @return common tag name (alias)
   */
  getCommonName(tag) {
    return this.tagMap[tag.toUpperCase()];
  }
}
function getBit(buf, off, bit) {
  return (buf[off] & 1 << bit) !== 0;
}
function findZero(uint8Array, start, end, encoding) {
  let i = start;
  if (encoding === "utf-16le") {
    while (uint8Array[i] !== 0 || uint8Array[i + 1] !== 0) {
      if (i >= end)
        return end;
      i += 2;
    }
    return i;
  } else {
    while (uint8Array[i] !== 0) {
      if (i >= end)
        return end;
      i++;
    }
    return i;
  }
}
function trimRightNull(x) {
  const pos0 = x.indexOf("\0");
  return pos0 === -1 ? x : x.substr(0, pos0);
}
function swapBytes(uint8Array) {
  const l = uint8Array.length;
  if ((l & 1) !== 0)
    throw new Error("Buffer length must be even");
  for (let i = 0; i < l; i += 2) {
    const a = uint8Array[i];
    uint8Array[i] = uint8Array[i + 1];
    uint8Array[i + 1] = a;
  }
  return uint8Array;
}
function decodeString(uint8Array, encoding) {
  if (uint8Array[0] === 255 && uint8Array[1] === 254) {
    return decodeString(uint8Array.subarray(2), encoding);
  } else if (encoding === "utf-16le" && uint8Array[0] === 254 && uint8Array[1] === 255) {
    if ((uint8Array.length & 1) !== 0)
      throw new Error("Expected even number of octets for 16-bit unicode string");
    return decodeString(swapBytes(uint8Array), encoding);
  }
  return new StringType(uint8Array.length, encoding).get(uint8Array, 0);
}
function stripNulls(str) {
  str = str.replace(/^\x00+/g, "");
  str = str.replace(/\x00+$/g, "");
  return str;
}
function getBitAllignedNumber(source, byteOffset, bitOffset, len) {
  const byteOff = byteOffset + ~~(bitOffset / 8);
  const bitOff = bitOffset % 8;
  let value = source[byteOff];
  value &= 255 >> bitOff;
  const bitsRead = 8 - bitOff;
  const bitsLeft = len - bitsRead;
  if (bitsLeft < 0) {
    value >>= 8 - bitOff - len;
  } else if (bitsLeft > 0) {
    value <<= bitsLeft;
    value |= getBitAllignedNumber(source, byteOffset, bitOffset + bitsRead, bitsLeft);
  }
  return value;
}
function isBitSet$1(source, byteOffset, bitOffset) {
  return getBitAllignedNumber(source, byteOffset, bitOffset, 1) === 1;
}
function a2hex(str) {
  const arr = [];
  for (let i = 0, l = str.length; i < l; i++) {
    const hex = Number(str.charCodeAt(i)).toString(16);
    arr.push(hex.length === 1 ? "0" + hex : hex);
  }
  return arr.join(" ");
}
function ratioToDb(ratio) {
  return 10 * Math.log10(ratio);
}
function dbToRatio(dB) {
  return Math.pow(10, dB / 10);
}
function toRatio(value) {
  const ps = value.split(" ").map((p) => p.trim().toLowerCase());
  if (ps.length >= 1) {
    const v = parseFloat(ps[0]);
    return ps.length === 2 && ps[1] === "db" ? {
      dB: v,
      ratio: dbToRatio(v)
    } : {
      dB: ratioToDb(v),
      ratio: v
    };
  }
}
const id3v24TagMap = {
  // id3v2.3
  TIT2: "title",
  TPE1: "artist",
  "TXXX:Artists": "artists",
  TPE2: "albumartist",
  TALB: "album",
  TDRV: "date",
  // [ 'date', 'year' ] ToDo: improve 'year' mapping
  /**
   * Original release year
   */
  TORY: "originalyear",
  TPOS: "disk",
  TCON: "genre",
  APIC: "picture",
  TCOM: "composer",
  USLT: "lyrics",
  TSOA: "albumsort",
  TSOT: "titlesort",
  TOAL: "originalalbum",
  TSOP: "artistsort",
  TSO2: "albumartistsort",
  TSOC: "composersort",
  TEXT: "lyricist",
  "TXXX:Writer": "writer",
  TPE3: "conductor",
  // 'IPLS:instrument': 'performer:instrument', // ToDo
  TPE4: "remixer",
  "IPLS:arranger": "arranger",
  "IPLS:engineer": "engineer",
  "IPLS:producer": "producer",
  "IPLS:DJ-mix": "djmixer",
  "IPLS:mix": "mixer",
  TPUB: "label",
  TIT1: "grouping",
  TIT3: "subtitle",
  TRCK: "track",
  TCMP: "compilation",
  POPM: "rating",
  TBPM: "bpm",
  TMED: "media",
  "TXXX:CATALOGNUMBER": "catalognumber",
  "TXXX:MusicBrainz Album Status": "releasestatus",
  "TXXX:MusicBrainz Album Type": "releasetype",
  /**
   * Release country as documented: https://picard.musicbrainz.org/docs/mappings/#cite_note-0
   */
  "TXXX:MusicBrainz Album Release Country": "releasecountry",
  /**
   * Release country as implemented // ToDo: report
   */
  "TXXX:RELEASECOUNTRY": "releasecountry",
  "TXXX:SCRIPT": "script",
  TLAN: "language",
  TCOP: "copyright",
  WCOP: "license",
  TENC: "encodedby",
  TSSE: "encodersettings",
  "TXXX:BARCODE": "barcode",
  "TXXX:ISRC": "isrc",
  TSRC: "isrc",
  "TXXX:ASIN": "asin",
  "TXXX:originalyear": "originalyear",
  "UFID:http://musicbrainz.org": "musicbrainz_recordingid",
  "TXXX:MusicBrainz Release Track Id": "musicbrainz_trackid",
  "TXXX:MusicBrainz Album Id": "musicbrainz_albumid",
  "TXXX:MusicBrainz Artist Id": "musicbrainz_artistid",
  "TXXX:MusicBrainz Album Artist Id": "musicbrainz_albumartistid",
  "TXXX:MusicBrainz Release Group Id": "musicbrainz_releasegroupid",
  "TXXX:MusicBrainz Work Id": "musicbrainz_workid",
  "TXXX:MusicBrainz TRM Id": "musicbrainz_trmid",
  "TXXX:MusicBrainz Disc Id": "musicbrainz_discid",
  "TXXX:ACOUSTID_ID": "acoustid_id",
  "TXXX:Acoustid Id": "acoustid_id",
  "TXXX:Acoustid Fingerprint": "acoustid_fingerprint",
  "TXXX:MusicIP PUID": "musicip_puid",
  "TXXX:MusicMagic Fingerprint": "musicip_fingerprint",
  WOAR: "website",
  // id3v2.4
  // ToDo: In same sequence as defined at http://id3.org/id3v2.4.0-frames
  TDRC: "date",
  // date YYYY-MM-DD
  TYER: "year",
  TDOR: "originaldate",
  // 'TMCL:instrument': 'performer:instrument',
  "TIPL:arranger": "arranger",
  "TIPL:engineer": "engineer",
  "TIPL:producer": "producer",
  "TIPL:DJ-mix": "djmixer",
  "TIPL:mix": "mixer",
  TMOO: "mood",
  // additional mappings:
  SYLT: "lyrics",
  TSST: "discsubtitle",
  TKEY: "key",
  COMM: "comment",
  TOPE: "originalartist",
  // Windows Media Player
  "PRIV:AverageLevel": "averageLevel",
  "PRIV:PeakLevel": "peakLevel",
  // Discogs
  "TXXX:DISCOGS_ARTIST_ID": "discogs_artist_id",
  "TXXX:DISCOGS_ARTISTS": "artists",
  "TXXX:DISCOGS_ARTIST_NAME": "artists",
  "TXXX:DISCOGS_ALBUM_ARTISTS": "albumartist",
  "TXXX:DISCOGS_CATALOG": "catalognumber",
  "TXXX:DISCOGS_COUNTRY": "releasecountry",
  "TXXX:DISCOGS_DATE": "originaldate",
  "TXXX:DISCOGS_LABEL": "label",
  "TXXX:DISCOGS_LABEL_ID": "discogs_label_id",
  "TXXX:DISCOGS_MASTER_RELEASE_ID": "discogs_master_release_id",
  "TXXX:DISCOGS_RATING": "discogs_rating",
  "TXXX:DISCOGS_RELEASED": "date",
  "TXXX:DISCOGS_RELEASE_ID": "discogs_release_id",
  "TXXX:DISCOGS_VOTES": "discogs_votes",
  "TXXX:CATALOGID": "catalognumber",
  "TXXX:STYLE": "genre",
  "TXXX:REPLAYGAIN_TRACK_PEAK": "replaygain_track_peak",
  "TXXX:REPLAYGAIN_TRACK_GAIN": "replaygain_track_gain",
  "TXXX:REPLAYGAIN_ALBUM_PEAK": "replaygain_album_peak",
  "TXXX:REPLAYGAIN_ALBUM_GAIN": "replaygain_album_gain",
  "TXXX:MP3GAIN_MINMAX": "replaygain_track_minmax",
  "TXXX:MP3GAIN_ALBUM_MINMAX": "replaygain_album_minmax",
  "TXXX:MP3GAIN_UNDO": "replaygain_undo",
  MVNM: "movement",
  MVIN: "movementIndex",
  PCST: "podcast",
  TCAT: "category",
  TDES: "description",
  TDRL: "releasedate",
  TGID: "podcastId",
  TKWD: "keywords",
  WFED: "podcasturl",
  GRP1: "grouping"
};
class ID3v24TagMapper extends CaseInsensitiveTagMap {
  static toRating(popm) {
    return {
      source: popm.email,
      rating: popm.rating > 0 ? (popm.rating - 1) / 254 * CommonTagMapper.maxRatingScore : void 0
    };
  }
  constructor() {
    super(["ID3v2.3", "ID3v2.4"], id3v24TagMap);
  }
  /**
   * Handle post mapping exceptions / correction
   * @param tag to post map
   * @param warnings Wil be used to register (collect) warnings
   */
  postMap(tag, warnings) {
    var _a, _b;
    switch (tag.id) {
      case "UFID":
        if (tag.value.owner_identifier === "http://musicbrainz.org") {
          tag.id += ":" + tag.value.owner_identifier;
          tag.value = decodeString(tag.value.identifier, "latin1");
        }
        break;
      case "PRIV":
        switch (tag.value.owner_identifier) {
          case "AverageLevel":
          case "PeakValue":
            tag.id += ":" + tag.value.owner_identifier;
            tag.value = tag.value.data.length === 4 ? UINT32_LE.get(tag.value.data, 0) : null;
            if (tag.value === null) {
              warnings.addWarning(`Failed to parse PRIV:PeakValue`);
            }
            break;
          default:
            warnings.addWarning(`Unknown PRIV owner-identifier: ${tag.value.owner_identifier}`);
        }
        break;
      case "COMM":
        tag.value = (_a = tag.value) === null || _a === void 0 ? void 0 : _a.text;
        break;
      case "POPM":
        tag.value = ID3v24TagMapper.toRating(tag.value);
        break;
      case "USLT":
        tag.value = (_b = tag.value) === null || _b === void 0 ? void 0 : _b.text;
        break;
    }
  }
}
const asfTagMap = {
  Title: "title",
  Author: "artist",
  "WM/AlbumArtist": "albumartist",
  "WM/AlbumTitle": "album",
  "WM/Year": "date",
  // changed to 'year' to 'date' based on Picard mappings; ToDo: check me
  "WM/OriginalReleaseTime": "originaldate",
  "WM/OriginalReleaseYear": "originalyear",
  Description: "comment",
  "WM/TrackNumber": "track",
  "WM/PartOfSet": "disk",
  "WM/Genre": "genre",
  "WM/Composer": "composer",
  "WM/Lyrics": "lyrics",
  "WM/AlbumSortOrder": "albumsort",
  "WM/TitleSortOrder": "titlesort",
  "WM/ArtistSortOrder": "artistsort",
  "WM/AlbumArtistSortOrder": "albumartistsort",
  "WM/ComposerSortOrder": "composersort",
  "WM/Writer": "lyricist",
  "WM/Conductor": "conductor",
  "WM/ModifiedBy": "remixer",
  "WM/Engineer": "engineer",
  "WM/Producer": "producer",
  "WM/DJMixer": "djmixer",
  "WM/Mixer": "mixer",
  "WM/Publisher": "label",
  "WM/ContentGroupDescription": "grouping",
  "WM/SubTitle": "subtitle",
  "WM/SetSubTitle": "discsubtitle",
  // 'WM/PartOfSet': 'totaldiscs',
  "WM/IsCompilation": "compilation",
  "WM/SharedUserRating": "rating",
  "WM/BeatsPerMinute": "bpm",
  "WM/Mood": "mood",
  "WM/Media": "media",
  "WM/CatalogNo": "catalognumber",
  "MusicBrainz/Album Status": "releasestatus",
  "MusicBrainz/Album Type": "releasetype",
  "MusicBrainz/Album Release Country": "releasecountry",
  "WM/Script": "script",
  "WM/Language": "language",
  Copyright: "copyright",
  LICENSE: "license",
  "WM/EncodedBy": "encodedby",
  "WM/EncodingSettings": "encodersettings",
  "WM/Barcode": "barcode",
  "WM/ISRC": "isrc",
  "MusicBrainz/Track Id": "musicbrainz_recordingid",
  "MusicBrainz/Release Track Id": "musicbrainz_trackid",
  "MusicBrainz/Album Id": "musicbrainz_albumid",
  "MusicBrainz/Artist Id": "musicbrainz_artistid",
  "MusicBrainz/Album Artist Id": "musicbrainz_albumartistid",
  "MusicBrainz/Release Group Id": "musicbrainz_releasegroupid",
  "MusicBrainz/Work Id": "musicbrainz_workid",
  "MusicBrainz/TRM Id": "musicbrainz_trmid",
  "MusicBrainz/Disc Id": "musicbrainz_discid",
  "Acoustid/Id": "acoustid_id",
  "Acoustid/Fingerprint": "acoustid_fingerprint",
  "MusicIP/PUID": "musicip_puid",
  "WM/ARTISTS": "artists",
  "WM/InitialKey": "key",
  ASIN: "asin",
  "WM/Work": "work",
  "WM/AuthorURL": "website",
  "WM/Picture": "picture"
};
class AsfTagMapper extends CommonTagMapper {
  static toRating(rating) {
    return {
      rating: parseFloat(rating + 1) / 5
    };
  }
  constructor() {
    super(["asf"], asfTagMap);
  }
  postMap(tag) {
    switch (tag.id) {
      case "WM/SharedUserRating":
        const keys = tag.id.split(":");
        tag.value = AsfTagMapper.toRating(tag.value);
        tag.id = keys[0];
        break;
    }
  }
}
const id3v22TagMap = {
  TT2: "title",
  TP1: "artist",
  TP2: "albumartist",
  TAL: "album",
  TYE: "year",
  COM: "comment",
  TRK: "track",
  TPA: "disk",
  TCO: "genre",
  PIC: "picture",
  TCM: "composer",
  TOR: "originaldate",
  TOT: "originalalbum",
  TXT: "lyricist",
  TP3: "conductor",
  TPB: "label",
  TT1: "grouping",
  TT3: "subtitle",
  TLA: "language",
  TCR: "copyright",
  WCP: "license",
  TEN: "encodedby",
  TSS: "encodersettings",
  WAR: "website",
  "COM:iTunPGAP": "gapless",
  PCS: "podcast",
  TCP: "compilation",
  TDR: "date",
  TS2: "albumartistsort",
  TSA: "albumsort",
  TSC: "composersort",
  TSP: "artistsort",
  TST: "titlesort",
  WFD: "podcasturl",
  TBP: "bpm"
};
class ID3v22TagMapper extends CaseInsensitiveTagMap {
  constructor() {
    super(["ID3v2.2"], id3v22TagMap);
  }
}
const apev2TagMap = {
  Title: "title",
  Artist: "artist",
  Artists: "artists",
  "Album Artist": "albumartist",
  Album: "album",
  Year: "date",
  Originalyear: "originalyear",
  Originaldate: "originaldate",
  Releasedate: "releasedate",
  Comment: "comment",
  Track: "track",
  Disc: "disk",
  DISCNUMBER: "disk",
  // ToDo: backwards compatibility', valid tag?
  Genre: "genre",
  "Cover Art (Front)": "picture",
  "Cover Art (Back)": "picture",
  Composer: "composer",
  Lyrics: "lyrics",
  ALBUMSORT: "albumsort",
  TITLESORT: "titlesort",
  WORK: "work",
  ARTISTSORT: "artistsort",
  ALBUMARTISTSORT: "albumartistsort",
  COMPOSERSORT: "composersort",
  Lyricist: "lyricist",
  Writer: "writer",
  Conductor: "conductor",
  // 'Performer=artist (instrument)': 'performer:instrument',
  MixArtist: "remixer",
  Arranger: "arranger",
  Engineer: "engineer",
  Producer: "producer",
  DJMixer: "djmixer",
  Mixer: "mixer",
  Label: "label",
  Grouping: "grouping",
  Subtitle: "subtitle",
  DiscSubtitle: "discsubtitle",
  Compilation: "compilation",
  BPM: "bpm",
  Mood: "mood",
  Media: "media",
  CatalogNumber: "catalognumber",
  MUSICBRAINZ_ALBUMSTATUS: "releasestatus",
  MUSICBRAINZ_ALBUMTYPE: "releasetype",
  RELEASECOUNTRY: "releasecountry",
  Script: "script",
  Language: "language",
  Copyright: "copyright",
  LICENSE: "license",
  EncodedBy: "encodedby",
  EncoderSettings: "encodersettings",
  Barcode: "barcode",
  ISRC: "isrc",
  ASIN: "asin",
  musicbrainz_trackid: "musicbrainz_recordingid",
  musicbrainz_releasetrackid: "musicbrainz_trackid",
  MUSICBRAINZ_ALBUMID: "musicbrainz_albumid",
  MUSICBRAINZ_ARTISTID: "musicbrainz_artistid",
  MUSICBRAINZ_ALBUMARTISTID: "musicbrainz_albumartistid",
  MUSICBRAINZ_RELEASEGROUPID: "musicbrainz_releasegroupid",
  MUSICBRAINZ_WORKID: "musicbrainz_workid",
  MUSICBRAINZ_TRMID: "musicbrainz_trmid",
  MUSICBRAINZ_DISCID: "musicbrainz_discid",
  Acoustid_Id: "acoustid_id",
  ACOUSTID_FINGERPRINT: "acoustid_fingerprint",
  MUSICIP_PUID: "musicip_puid",
  Weblink: "website",
  REPLAYGAIN_TRACK_GAIN: "replaygain_track_gain",
  REPLAYGAIN_TRACK_PEAK: "replaygain_track_peak",
  MP3GAIN_MINMAX: "replaygain_track_minmax",
  MP3GAIN_UNDO: "replaygain_undo"
};
class APEv2TagMapper extends CaseInsensitiveTagMap {
  constructor() {
    super(["APEv2"], apev2TagMap);
  }
}
const mp4TagMap = {
  "©nam": "title",
  "©ART": "artist",
  aART: "albumartist",
  /**
   * ToDo: Album artist seems to be stored here while Picard documentation says: aART
   */
  "----:com.apple.iTunes:Band": "albumartist",
  "©alb": "album",
  "©day": "date",
  "©cmt": "comment",
  "©com": "comment",
  trkn: "track",
  disk: "disk",
  "©gen": "genre",
  covr: "picture",
  "©wrt": "composer",
  "©lyr": "lyrics",
  soal: "albumsort",
  sonm: "titlesort",
  soar: "artistsort",
  soaa: "albumartistsort",
  soco: "composersort",
  "----:com.apple.iTunes:LYRICIST": "lyricist",
  "----:com.apple.iTunes:CONDUCTOR": "conductor",
  "----:com.apple.iTunes:REMIXER": "remixer",
  "----:com.apple.iTunes:ENGINEER": "engineer",
  "----:com.apple.iTunes:PRODUCER": "producer",
  "----:com.apple.iTunes:DJMIXER": "djmixer",
  "----:com.apple.iTunes:MIXER": "mixer",
  "----:com.apple.iTunes:LABEL": "label",
  "©grp": "grouping",
  "----:com.apple.iTunes:SUBTITLE": "subtitle",
  "----:com.apple.iTunes:DISCSUBTITLE": "discsubtitle",
  cpil: "compilation",
  tmpo: "bpm",
  "----:com.apple.iTunes:MOOD": "mood",
  "----:com.apple.iTunes:MEDIA": "media",
  "----:com.apple.iTunes:CATALOGNUMBER": "catalognumber",
  tvsh: "tvShow",
  tvsn: "tvSeason",
  tves: "tvEpisode",
  sosn: "tvShowSort",
  tven: "tvEpisodeId",
  tvnn: "tvNetwork",
  pcst: "podcast",
  purl: "podcasturl",
  "----:com.apple.iTunes:MusicBrainz Album Status": "releasestatus",
  "----:com.apple.iTunes:MusicBrainz Album Type": "releasetype",
  "----:com.apple.iTunes:MusicBrainz Album Release Country": "releasecountry",
  "----:com.apple.iTunes:SCRIPT": "script",
  "----:com.apple.iTunes:LANGUAGE": "language",
  cprt: "copyright",
  "©cpy": "copyright",
  "----:com.apple.iTunes:LICENSE": "license",
  "©too": "encodedby",
  pgap: "gapless",
  "----:com.apple.iTunes:BARCODE": "barcode",
  "----:com.apple.iTunes:ISRC": "isrc",
  "----:com.apple.iTunes:ASIN": "asin",
  "----:com.apple.iTunes:NOTES": "comment",
  "----:com.apple.iTunes:MusicBrainz Track Id": "musicbrainz_recordingid",
  "----:com.apple.iTunes:MusicBrainz Release Track Id": "musicbrainz_trackid",
  "----:com.apple.iTunes:MusicBrainz Album Id": "musicbrainz_albumid",
  "----:com.apple.iTunes:MusicBrainz Artist Id": "musicbrainz_artistid",
  "----:com.apple.iTunes:MusicBrainz Album Artist Id": "musicbrainz_albumartistid",
  "----:com.apple.iTunes:MusicBrainz Release Group Id": "musicbrainz_releasegroupid",
  "----:com.apple.iTunes:MusicBrainz Work Id": "musicbrainz_workid",
  "----:com.apple.iTunes:MusicBrainz TRM Id": "musicbrainz_trmid",
  "----:com.apple.iTunes:MusicBrainz Disc Id": "musicbrainz_discid",
  "----:com.apple.iTunes:Acoustid Id": "acoustid_id",
  "----:com.apple.iTunes:Acoustid Fingerprint": "acoustid_fingerprint",
  "----:com.apple.iTunes:MusicIP PUID": "musicip_puid",
  "----:com.apple.iTunes:fingerprint": "musicip_fingerprint",
  "----:com.apple.iTunes:replaygain_track_gain": "replaygain_track_gain",
  "----:com.apple.iTunes:replaygain_track_peak": "replaygain_track_peak",
  "----:com.apple.iTunes:replaygain_album_gain": "replaygain_album_gain",
  "----:com.apple.iTunes:replaygain_album_peak": "replaygain_album_peak",
  "----:com.apple.iTunes:replaygain_track_minmax": "replaygain_track_minmax",
  "----:com.apple.iTunes:replaygain_album_minmax": "replaygain_album_minmax",
  "----:com.apple.iTunes:replaygain_undo": "replaygain_undo",
  // Additional mappings:
  gnre: "genre",
  // ToDo: check mapping
  "----:com.apple.iTunes:ALBUMARTISTSORT": "albumartistsort",
  "----:com.apple.iTunes:ARTISTS": "artists",
  "----:com.apple.iTunes:ORIGINALDATE": "originaldate",
  "----:com.apple.iTunes:ORIGINALYEAR": "originalyear",
  "----:com.apple.iTunes:RELEASEDATE": "releasedate",
  // '----:com.apple.iTunes:PERFORMER': 'performer'
  desc: "description",
  ldes: "longDescription",
  "©mvn": "movement",
  "©mvi": "movementIndex",
  "©mvc": "movementTotal",
  "©wrk": "work",
  catg: "category",
  egid: "podcastId",
  hdvd: "hdVideo",
  keyw: "keywords",
  shwm: "showMovement",
  stik: "stik",
  rate: "rating"
};
const tagType = "iTunes";
class MP4TagMapper extends CaseInsensitiveTagMap {
  constructor() {
    super([tagType], mp4TagMap);
  }
  postMap(tag, warnings) {
    switch (tag.id) {
      case "rate":
        tag.value = {
          source: void 0,
          rating: parseFloat(tag.value) / 100
        };
        break;
    }
  }
}
const vorbisTagMap = {
  TITLE: "title",
  ARTIST: "artist",
  ARTISTS: "artists",
  ALBUMARTIST: "albumartist",
  "ALBUM ARTIST": "albumartist",
  ALBUM: "album",
  DATE: "date",
  ORIGINALDATE: "originaldate",
  ORIGINALYEAR: "originalyear",
  RELEASEDATE: "releasedate",
  COMMENT: "comment",
  TRACKNUMBER: "track",
  DISCNUMBER: "disk",
  GENRE: "genre",
  METADATA_BLOCK_PICTURE: "picture",
  COMPOSER: "composer",
  LYRICS: "lyrics",
  ALBUMSORT: "albumsort",
  TITLESORT: "titlesort",
  WORK: "work",
  ARTISTSORT: "artistsort",
  ALBUMARTISTSORT: "albumartistsort",
  COMPOSERSORT: "composersort",
  LYRICIST: "lyricist",
  WRITER: "writer",
  CONDUCTOR: "conductor",
  // 'PERFORMER=artist (instrument)': 'performer:instrument', // ToDo
  REMIXER: "remixer",
  ARRANGER: "arranger",
  ENGINEER: "engineer",
  PRODUCER: "producer",
  DJMIXER: "djmixer",
  MIXER: "mixer",
  LABEL: "label",
  GROUPING: "grouping",
  SUBTITLE: "subtitle",
  DISCSUBTITLE: "discsubtitle",
  TRACKTOTAL: "totaltracks",
  DISCTOTAL: "totaldiscs",
  COMPILATION: "compilation",
  RATING: "rating",
  BPM: "bpm",
  KEY: "key",
  MOOD: "mood",
  MEDIA: "media",
  CATALOGNUMBER: "catalognumber",
  RELEASESTATUS: "releasestatus",
  RELEASETYPE: "releasetype",
  RELEASECOUNTRY: "releasecountry",
  SCRIPT: "script",
  LANGUAGE: "language",
  COPYRIGHT: "copyright",
  LICENSE: "license",
  ENCODEDBY: "encodedby",
  ENCODERSETTINGS: "encodersettings",
  BARCODE: "barcode",
  ISRC: "isrc",
  ASIN: "asin",
  MUSICBRAINZ_TRACKID: "musicbrainz_recordingid",
  MUSICBRAINZ_RELEASETRACKID: "musicbrainz_trackid",
  MUSICBRAINZ_ALBUMID: "musicbrainz_albumid",
  MUSICBRAINZ_ARTISTID: "musicbrainz_artistid",
  MUSICBRAINZ_ALBUMARTISTID: "musicbrainz_albumartistid",
  MUSICBRAINZ_RELEASEGROUPID: "musicbrainz_releasegroupid",
  MUSICBRAINZ_WORKID: "musicbrainz_workid",
  MUSICBRAINZ_TRMID: "musicbrainz_trmid",
  MUSICBRAINZ_DISCID: "musicbrainz_discid",
  ACOUSTID_ID: "acoustid_id",
  ACOUSTID_ID_FINGERPRINT: "acoustid_fingerprint",
  MUSICIP_PUID: "musicip_puid",
  // 'FINGERPRINT=MusicMagic Fingerprint {fingerprint}': 'musicip_fingerprint', // ToDo
  WEBSITE: "website",
  NOTES: "notes",
  TOTALTRACKS: "totaltracks",
  TOTALDISCS: "totaldiscs",
  // Discogs
  DISCOGS_ARTIST_ID: "discogs_artist_id",
  DISCOGS_ARTISTS: "artists",
  DISCOGS_ARTIST_NAME: "artists",
  DISCOGS_ALBUM_ARTISTS: "albumartist",
  DISCOGS_CATALOG: "catalognumber",
  DISCOGS_COUNTRY: "releasecountry",
  DISCOGS_DATE: "originaldate",
  DISCOGS_LABEL: "label",
  DISCOGS_LABEL_ID: "discogs_label_id",
  DISCOGS_MASTER_RELEASE_ID: "discogs_master_release_id",
  DISCOGS_RATING: "discogs_rating",
  DISCOGS_RELEASED: "date",
  DISCOGS_RELEASE_ID: "discogs_release_id",
  DISCOGS_VOTES: "discogs_votes",
  CATALOGID: "catalognumber",
  STYLE: "genre",
  //
  REPLAYGAIN_TRACK_GAIN: "replaygain_track_gain",
  REPLAYGAIN_TRACK_PEAK: "replaygain_track_peak",
  REPLAYGAIN_ALBUM_GAIN: "replaygain_album_gain",
  REPLAYGAIN_ALBUM_PEAK: "replaygain_album_peak",
  // To Sure if these (REPLAYGAIN_MINMAX, REPLAYGAIN_ALBUM_MINMAX & REPLAYGAIN_UNDO) are used for Vorbis:
  REPLAYGAIN_MINMAX: "replaygain_track_minmax",
  REPLAYGAIN_ALBUM_MINMAX: "replaygain_album_minmax",
  REPLAYGAIN_UNDO: "replaygain_undo"
};
class VorbisTagMapper extends CommonTagMapper {
  static toRating(email, rating, maxScore) {
    return {
      source: email ? email.toLowerCase() : email,
      rating: parseFloat(rating) / maxScore * CommonTagMapper.maxRatingScore
    };
  }
  constructor() {
    super(["vorbis"], vorbisTagMap);
  }
  postMap(tag) {
    if (tag.id === "RATING") {
      tag.value = VorbisTagMapper.toRating(void 0, tag.value, 100);
    } else if (tag.id.indexOf("RATING:") === 0) {
      const keys = tag.id.split(":");
      tag.value = VorbisTagMapper.toRating(keys[1], tag.value, 1);
      tag.id = keys[0];
    }
  }
}
const riffInfoTagMap = {
  IART: "artist",
  // Artist
  ICRD: "date",
  // DateCreated
  INAM: "title",
  // Title
  TITL: "title",
  IPRD: "album",
  // Product
  ITRK: "track",
  IPRT: "track",
  // Additional tag for track index
  COMM: "comment",
  // Comments
  ICMT: "comment",
  // Country
  ICNT: "releasecountry",
  GNRE: "genre",
  // Genre
  IWRI: "writer",
  // WrittenBy
  RATE: "rating",
  YEAR: "year",
  ISFT: "encodedby",
  // Software
  CODE: "encodedby",
  // EncodedBy
  TURL: "website",
  // URL,
  IGNR: "genre",
  // Genre
  IENG: "engineer",
  // Engineer
  ITCH: "technician",
  // Technician
  IMED: "media",
  // Original Media
  IRPD: "album"
  // Product, where the file was intended for
};
class RiffInfoTagMapper extends CommonTagMapper {
  constructor() {
    super(["exif"], riffInfoTagMap);
  }
}
const ebmlTagMap = {
  "segment:title": "title",
  "album:ARTIST": "albumartist",
  "album:ARTISTSORT": "albumartistsort",
  "album:TITLE": "album",
  "album:DATE_RECORDED": "originaldate",
  "album:DATE_RELEASED": "releasedate",
  "album:PART_NUMBER": "disk",
  "album:TOTAL_PARTS": "totaltracks",
  "track:ARTIST": "artist",
  "track:ARTISTSORT": "artistsort",
  "track:TITLE": "title",
  "track:PART_NUMBER": "track",
  "track:MUSICBRAINZ_TRACKID": "musicbrainz_recordingid",
  "track:MUSICBRAINZ_ALBUMID": "musicbrainz_albumid",
  "track:MUSICBRAINZ_ARTISTID": "musicbrainz_artistid",
  "track:PUBLISHER": "label",
  "track:GENRE": "genre",
  "track:ENCODER": "encodedby",
  "track:ENCODER_OPTIONS": "encodersettings",
  "edition:TOTAL_PARTS": "totaldiscs",
  picture: "picture"
};
class MatroskaTagMapper extends CaseInsensitiveTagMap {
  constructor() {
    super(["matroska"], ebmlTagMap);
  }
}
const tagMap = {
  NAME: "title",
  AUTH: "artist",
  "(c) ": "copyright",
  ANNO: "comment"
};
class AiffTagMapper extends CommonTagMapper {
  constructor() {
    super(["AIFF"], tagMap);
  }
}
class CombinedTagMapper {
  constructor() {
    this.tagMappers = {};
    [
      new ID3v1TagMapper(),
      new ID3v22TagMapper(),
      new ID3v24TagMapper(),
      new MP4TagMapper(),
      new MP4TagMapper(),
      new VorbisTagMapper(),
      new APEv2TagMapper(),
      new AsfTagMapper(),
      new RiffInfoTagMapper(),
      new MatroskaTagMapper(),
      new AiffTagMapper()
    ].forEach((mapper) => {
      this.registerTagMapper(mapper);
    });
  }
  /**
   * Convert native to generic (common) tags
   * @param tagType Originating tag format
   * @param tag     Native tag to map to a generic tag id
   * @param warnings
   * @return Generic tag result (output of this function)
   */
  mapTag(tagType2, tag, warnings) {
    const tagMapper = this.tagMappers[tagType2];
    if (tagMapper) {
      return this.tagMappers[tagType2].mapGenericTag(tag, warnings);
    }
    throw new Error("No generic tag mapper defined for tag-format: " + tagType2);
  }
  registerTagMapper(genericTagMapper) {
    for (const tagType2 of genericTagMapper.tagTypes) {
      this.tagMappers[tagType2] = genericTagMapper;
    }
  }
}
const debug$q = initDebug("music-metadata:collector");
const TagPriority = ["matroska", "APEv2", "vorbis", "ID3v2.4", "ID3v2.3", "ID3v2.2", "exif", "asf", "iTunes", "AIFF", "ID3v1"];
class MetadataCollector {
  constructor(opts) {
    this.opts = opts;
    this.format = {
      tagTypes: [],
      trackInfo: []
    };
    this.native = {};
    this.common = {
      track: { no: null, of: null },
      disk: { no: null, of: null },
      movementIndex: {}
    };
    this.quality = {
      warnings: []
    };
    this.commonOrigin = {};
    this.originPriority = {};
    this.tagMapper = new CombinedTagMapper();
    let priority = 1;
    for (const tagType2 of TagPriority) {
      this.originPriority[tagType2] = priority++;
    }
    this.originPriority.artificial = 500;
    this.originPriority.id3v1 = 600;
  }
  /**
   * @returns {boolean} true if one or more tags have been found
   */
  hasAny() {
    return Object.keys(this.native).length > 0;
  }
  addStreamInfo(streamInfo) {
    debug$q(`streamInfo: type=${TrackType[streamInfo.type]}, codec=${streamInfo.codecName}`);
    this.format.trackInfo.push(streamInfo);
  }
  setFormat(key, value) {
    debug$q(`format: ${key} = ${value}`);
    this.format[key] = value;
    if (this.opts.observer) {
      this.opts.observer({ metadata: this, tag: { type: "format", id: key, value } });
    }
  }
  async addTag(tagType2, tagId, value) {
    debug$q(`tag ${tagType2}.${tagId} = ${value}`);
    if (!this.native[tagType2]) {
      this.format.tagTypes.push(tagType2);
      this.native[tagType2] = [];
    }
    this.native[tagType2].push({ id: tagId, value });
    await this.toCommon(tagType2, tagId, value);
  }
  addWarning(warning) {
    this.quality.warnings.push({ message: warning });
  }
  async postMap(tagType2, tag) {
    switch (tag.id) {
      case "artist":
        if (this.commonOrigin.artist === this.originPriority[tagType2]) {
          return this.postMap("artificial", { id: "artists", value: tag.value });
        }
        if (!this.common.artists) {
          this.setGenericTag("artificial", { id: "artists", value: tag.value });
        }
        break;
      case "artists":
        if (!this.common.artist || this.commonOrigin.artist === this.originPriority.artificial) {
          if (!this.common.artists || this.common.artists.indexOf(tag.value) === -1) {
            const artists = (this.common.artists || []).concat([tag.value]);
            const value = joinArtists(artists);
            const artistTag = { id: "artist", value };
            this.setGenericTag("artificial", artistTag);
          }
        }
        break;
      case "picture":
        return this.postFixPicture(tag.value).then((picture) => {
          if (picture !== null) {
            tag.value = picture;
            this.setGenericTag(tagType2, tag);
          }
        });
      case "totaltracks":
        this.common.track.of = CommonTagMapper.toIntOrNull(tag.value);
        return;
      case "totaldiscs":
        this.common.disk.of = CommonTagMapper.toIntOrNull(tag.value);
        return;
      case "movementTotal":
        this.common.movementIndex.of = CommonTagMapper.toIntOrNull(tag.value);
        return;
      case "track":
      case "disk":
      case "movementIndex":
        const of = this.common[tag.id].of;
        this.common[tag.id] = CommonTagMapper.normalizeTrack(tag.value);
        this.common[tag.id].of = of != null ? of : this.common[tag.id].of;
        return;
      case "bpm":
      case "year":
      case "originalyear":
        tag.value = parseInt(tag.value, 10);
        break;
      case "date":
        const year = parseInt(tag.value.substr(0, 4), 10);
        if (!isNaN(year)) {
          this.common.year = year;
        }
        break;
      case "discogs_label_id":
      case "discogs_release_id":
      case "discogs_master_release_id":
      case "discogs_artist_id":
      case "discogs_votes":
        tag.value = typeof tag.value === "string" ? parseInt(tag.value, 10) : tag.value;
        break;
      case "replaygain_track_gain":
      case "replaygain_track_peak":
      case "replaygain_album_gain":
      case "replaygain_album_peak":
        tag.value = toRatio(tag.value);
        break;
      case "replaygain_track_minmax":
        tag.value = tag.value.split(",").map((v) => parseInt(v, 10));
        break;
      case "replaygain_undo":
        const minMix = tag.value.split(",").map((v) => parseInt(v, 10));
        tag.value = {
          leftChannel: minMix[0],
          rightChannel: minMix[1]
        };
        break;
      case "gapless":
      case "compilation":
      case "podcast":
      case "showMovement":
        tag.value = tag.value === "1" || tag.value === 1;
        break;
      case "isrc":
        if (this.common[tag.id] && this.common[tag.id].indexOf(tag.value) !== -1)
          return;
        break;
    }
    if (tag.value !== null) {
      this.setGenericTag(tagType2, tag);
    }
  }
  /**
   * Convert native tags to common tags
   * @returns {IAudioMetadata} Native + common tags
   */
  toCommonMetadata() {
    return {
      format: this.format,
      native: this.native,
      quality: this.quality,
      common: this.common
    };
  }
  /**
   * Fix some common issues with picture object
   * @param picture Picture
   */
  async postFixPicture(picture) {
    if (picture.data && picture.data.length > 0) {
      if (!picture.format) {
        const fileType = await fileTypeFromBuffer(Uint8Array.from(picture.data));
        if (fileType) {
          picture.format = fileType.mime;
        } else {
          return null;
        }
      }
      picture.format = picture.format.toLocaleLowerCase();
      switch (picture.format) {
        case "image/jpg":
          picture.format = "image/jpeg";
      }
      return picture;
    }
    this.addWarning(`Empty picture tag found`);
    return null;
  }
  /**
   * Convert native tag to common tags
   */
  async toCommon(tagType2, tagId, value) {
    const tag = { id: tagId, value };
    const genericTag = this.tagMapper.mapTag(tagType2, tag, this);
    if (genericTag) {
      await this.postMap(tagType2, genericTag);
    }
  }
  /**
   * Set generic tag
   */
  setGenericTag(tagType2, tag) {
    debug$q(`common.${tag.id} = ${tag.value}`);
    const prio0 = this.commonOrigin[tag.id] || 1e3;
    const prio1 = this.originPriority[tagType2];
    if (isSingleton(tag.id)) {
      if (prio1 <= prio0) {
        this.common[tag.id] = tag.value;
        this.commonOrigin[tag.id] = prio1;
      } else {
        return debug$q(`Ignore native tag (singleton): ${tagType2}.${tag.id} = ${tag.value}`);
      }
    } else {
      if (prio1 === prio0) {
        if (!isUnique(tag.id) || this.common[tag.id].indexOf(tag.value) === -1) {
          this.common[tag.id].push(tag.value);
        } else {
          debug$q(`Ignore duplicate value: ${tagType2}.${tag.id} = ${tag.value}`);
        }
      } else if (prio1 < prio0) {
        this.common[tag.id] = [tag.value];
        this.commonOrigin[tag.id] = prio1;
      } else {
        return debug$q(`Ignore native tag (list): ${tagType2}.${tag.id} = ${tag.value}`);
      }
    }
    if (this.opts.observer) {
      this.opts.observer({ metadata: this, tag: { type: "common", id: tag.id, value: tag.value } });
    }
  }
}
function joinArtists(artists) {
  if (artists.length > 2) {
    return artists.slice(0, artists.length - 1).join(", ") + " & " + artists[artists.length - 1];
  }
  return artists.join(" & ");
}
var AttachedPictureType;
(function(AttachedPictureType2) {
  AttachedPictureType2[AttachedPictureType2["Other"] = 0] = "Other";
  AttachedPictureType2[AttachedPictureType2["32x32 pixels 'file icon' (PNG only)"] = 1] = "32x32 pixels 'file icon' (PNG only)";
  AttachedPictureType2[AttachedPictureType2["Other file icon"] = 2] = "Other file icon";
  AttachedPictureType2[AttachedPictureType2["Cover (front)"] = 3] = "Cover (front)";
  AttachedPictureType2[AttachedPictureType2["Cover (back)"] = 4] = "Cover (back)";
  AttachedPictureType2[AttachedPictureType2["Leaflet page"] = 5] = "Leaflet page";
  AttachedPictureType2[AttachedPictureType2["Media (e.g. label side of CD)"] = 6] = "Media (e.g. label side of CD)";
  AttachedPictureType2[AttachedPictureType2["Lead artist/lead performer/soloist"] = 7] = "Lead artist/lead performer/soloist";
  AttachedPictureType2[AttachedPictureType2["Artist/performer"] = 8] = "Artist/performer";
  AttachedPictureType2[AttachedPictureType2["Conductor"] = 9] = "Conductor";
  AttachedPictureType2[AttachedPictureType2["Band/Orchestra"] = 10] = "Band/Orchestra";
  AttachedPictureType2[AttachedPictureType2["Composer"] = 11] = "Composer";
  AttachedPictureType2[AttachedPictureType2["Lyricist/text writer"] = 12] = "Lyricist/text writer";
  AttachedPictureType2[AttachedPictureType2["Recording Location"] = 13] = "Recording Location";
  AttachedPictureType2[AttachedPictureType2["During recording"] = 14] = "During recording";
  AttachedPictureType2[AttachedPictureType2["During performance"] = 15] = "During performance";
  AttachedPictureType2[AttachedPictureType2["Movie/video screen capture"] = 16] = "Movie/video screen capture";
  AttachedPictureType2[AttachedPictureType2["A bright coloured fish"] = 17] = "A bright coloured fish";
  AttachedPictureType2[AttachedPictureType2["Illustration"] = 18] = "Illustration";
  AttachedPictureType2[AttachedPictureType2["Band/artist logotype"] = 19] = "Band/artist logotype";
  AttachedPictureType2[AttachedPictureType2["Publisher/Studio logotype"] = 20] = "Publisher/Studio logotype";
})(AttachedPictureType || (AttachedPictureType = {}));
const UINT32SYNCSAFE = {
  get: (buf, off) => {
    return buf[off + 3] & 127 | buf[off + 2] << 7 | buf[off + 1] << 14 | buf[off] << 21;
  },
  len: 4
};
const ID3v2Header = {
  len: 10,
  get: (buf, off) => {
    return {
      // ID3v2/file identifier   "ID3"
      fileIdentifier: new StringType(3, "ascii").get(buf, off),
      // ID3v2 versionIndex
      version: {
        major: INT8.get(buf, off + 3),
        revision: INT8.get(buf, off + 4)
      },
      // ID3v2 flags
      flags: {
        // Unsynchronisation
        unsynchronisation: getBit(buf, off + 5, 7),
        // Extended header
        isExtendedHeader: getBit(buf, off + 5, 6),
        // Experimental indicator
        expIndicator: getBit(buf, off + 5, 5),
        footer: getBit(buf, off + 5, 4)
      },
      size: UINT32SYNCSAFE.get(buf, off + 6)
    };
  }
};
const ExtendedHeader = {
  len: 10,
  get: (buf, off) => {
    return {
      // Extended header size
      size: UINT32_BE.get(buf, off),
      // Extended Flags
      extendedFlags: UINT16_BE.get(buf, off + 4),
      // Size of padding
      sizeOfPadding: UINT32_BE.get(buf, off + 6),
      // CRC data present
      crcDataPresent: getBit(buf, off + 4, 31)
    };
  }
};
const TextEncodingToken = {
  len: 1,
  get: (uint8Array, off) => {
    switch (uint8Array[off]) {
      case 0:
        return { encoding: "latin1" };
      case 1:
        return { encoding: "utf-16le", bom: true };
      case 2:
        return { encoding: "utf-16le", bom: false };
      case 3:
        return { encoding: "utf8", bom: false };
      default:
        return { encoding: "utf8", bom: false };
    }
  }
};
class BasicParser {
  /**
   * Initialize parser with output (metadata), input (tokenizer) & parsing options (options).
   * @param {INativeMetadataCollector} metadata Output
   * @param {ITokenizer} tokenizer Input
   * @param {IOptions} options Parsing options
   */
  init(metadata, tokenizer, options) {
    this.metadata = metadata;
    this.tokenizer = tokenizer;
    this.options = options;
    return this;
  }
}
const validFourCC = /^[\x21-\x7e©][\x20-\x7e\x00()]{3}/;
const FourCcToken = {
  len: 4,
  get: (buf, off) => {
    const id = uint8ArrayToString(buf.slice(off, off + FourCcToken.len), "latin1");
    if (!id.match(validFourCC)) {
      throw new Error(`FourCC contains invalid characters: ${a2hex(id)} "${id}"`);
    }
    return id;
  },
  put: (buffer, offset, id) => {
    const str = stringToUint8Array(id);
    if (str.length !== 4)
      throw new Error("Invalid length");
    buffer.set(str, offset);
    return offset + 4;
  }
};
var DataType$1;
(function(DataType2) {
  DataType2[DataType2["text_utf8"] = 0] = "text_utf8";
  DataType2[DataType2["binary"] = 1] = "binary";
  DataType2[DataType2["external_info"] = 2] = "external_info";
  DataType2[DataType2["reserved"] = 3] = "reserved";
})(DataType$1 || (DataType$1 = {}));
const DescriptorParser = {
  len: 52,
  get: (buf, off) => {
    return {
      // should equal 'MAC '
      ID: FourCcToken.get(buf, off),
      // versionIndex number * 1000 (3.81 = 3810) (remember that 4-byte alignment causes this to take 4-bytes)
      version: UINT32_LE.get(buf, off + 4) / 1e3,
      // the number of descriptor bytes (allows later expansion of this header)
      descriptorBytes: UINT32_LE.get(buf, off + 8),
      // the number of header APE_HEADER bytes
      headerBytes: UINT32_LE.get(buf, off + 12),
      // the number of header APE_HEADER bytes
      seekTableBytes: UINT32_LE.get(buf, off + 16),
      // the number of header data bytes (from original file)
      headerDataBytes: UINT32_LE.get(buf, off + 20),
      // the number of bytes of APE frame data
      apeFrameDataBytes: UINT32_LE.get(buf, off + 24),
      // the high order number of APE frame data bytes
      apeFrameDataBytesHigh: UINT32_LE.get(buf, off + 28),
      // the terminating data of the file (not including tag data)
      terminatingDataBytes: UINT32_LE.get(buf, off + 32),
      // the MD5 hash of the file (see notes for usage... it's a little tricky)
      fileMD5: new Uint8ArrayType(16).get(buf, off + 36)
    };
  }
};
const Header$5 = {
  len: 24,
  get: (buf, off) => {
    return {
      // the compression level (see defines I.E. COMPRESSION_LEVEL_FAST)
      compressionLevel: UINT16_LE.get(buf, off),
      // any format flags (for future use)
      formatFlags: UINT16_LE.get(buf, off + 2),
      // the number of audio blocks in one frame
      blocksPerFrame: UINT32_LE.get(buf, off + 4),
      // the number of audio blocks in the final frame
      finalFrameBlocks: UINT32_LE.get(buf, off + 8),
      // the total number of frames
      totalFrames: UINT32_LE.get(buf, off + 12),
      // the bits per sample (typically 16)
      bitsPerSample: UINT16_LE.get(buf, off + 16),
      // the number of channels (1 or 2)
      channel: UINT16_LE.get(buf, off + 18),
      // the sample rate (typically 44100)
      sampleRate: UINT32_LE.get(buf, off + 20)
    };
  }
};
const TagFooter = {
  len: 32,
  get: (buf, off) => {
    return {
      // should equal 'APETAGEX'
      ID: new StringType(8, "ascii").get(buf, off),
      // equals CURRENT_APE_TAG_VERSION
      version: UINT32_LE.get(buf, off + 8),
      // the complete size of the tag, including this footer (excludes header)
      size: UINT32_LE.get(buf, off + 12),
      // the number of fields in the tag
      fields: UINT32_LE.get(buf, off + 16),
      // reserved for later use (must be zero),
      flags: parseTagFlags(UINT32_LE.get(buf, off + 20))
    };
  }
};
const TagItemHeader = {
  len: 8,
  get: (buf, off) => {
    return {
      // Length of assigned value in bytes
      size: UINT32_LE.get(buf, off),
      // reserved for later use (must be zero),
      flags: parseTagFlags(UINT32_LE.get(buf, off + 4))
    };
  }
};
function parseTagFlags(flags) {
  return {
    containsHeader: isBitSet(flags, 31),
    containsFooter: isBitSet(flags, 30),
    isHeader: isBitSet(flags, 31),
    readOnly: isBitSet(flags, 0),
    dataType: (flags & 6) >> 1
  };
}
function isBitSet(num, bit) {
  return (num & 1 << bit) !== 0;
}
const debug$p = initDebug("music-metadata:parser:APEv2");
const tagFormat$1 = "APEv2";
const preamble = "APETAGEX";
class APEv2Parser extends BasicParser {
  constructor() {
    super(...arguments);
    this.ape = {};
  }
  static tryParseApeHeader(metadata, tokenizer, options) {
    const apeParser = new APEv2Parser();
    apeParser.init(metadata, tokenizer, options);
    return apeParser.tryParseApeHeader();
  }
  /**
   * Calculate the media file duration
   * @param ah ApeHeader
   * @return {number} duration in seconds
   */
  static calculateDuration(ah) {
    let duration = ah.totalFrames > 1 ? ah.blocksPerFrame * (ah.totalFrames - 1) : 0;
    duration += ah.finalFrameBlocks;
    return duration / ah.sampleRate;
  }
  /**
   * Calculates the APEv1 / APEv2 first field offset
   * @param reader
   * @param offset
   */
  static async findApeFooterOffset(reader, offset) {
    const apeBuf = new Uint8Array(TagFooter.len);
    await reader.randomRead(apeBuf, 0, TagFooter.len, offset - TagFooter.len);
    const tagFooter = TagFooter.get(apeBuf, 0);
    if (tagFooter.ID === "APETAGEX") {
      debug$p(`APE footer header at offset=${offset}`);
      return { footer: tagFooter, offset: offset - tagFooter.size };
    }
  }
  static parseTagFooter(metadata, buffer, options) {
    const footer = TagFooter.get(buffer, buffer.length - TagFooter.len);
    if (footer.ID !== preamble)
      throw new Error("Unexpected APEv2 Footer ID preamble value.");
    fromBuffer$1(buffer);
    const apeParser = new APEv2Parser();
    apeParser.init(metadata, fromBuffer$1(buffer), options);
    return apeParser.parseTags(footer);
  }
  /**
   * Parse APEv1 / APEv2 header if header signature found
   */
  async tryParseApeHeader() {
    if (this.tokenizer.fileInfo.size && this.tokenizer.fileInfo.size - this.tokenizer.position < TagFooter.len) {
      debug$p(`No APEv2 header found, end-of-file reached`);
      return;
    }
    const footer = await this.tokenizer.peekToken(TagFooter);
    if (footer.ID === preamble) {
      await this.tokenizer.ignore(TagFooter.len);
      return this.parseTags(footer);
    } else {
      debug$p(`APEv2 header not found at offset=${this.tokenizer.position}`);
      if (this.tokenizer.fileInfo.size) {
        const remaining = this.tokenizer.fileInfo.size - this.tokenizer.position;
        const buffer = new Uint8Array(remaining);
        await this.tokenizer.readBuffer(buffer);
        return APEv2Parser.parseTagFooter(this.metadata, buffer, this.options);
      }
    }
  }
  async parse() {
    const descriptor = await this.tokenizer.readToken(DescriptorParser);
    if (descriptor.ID !== "MAC ")
      throw new Error("Unexpected descriptor ID");
    this.ape.descriptor = descriptor;
    const lenExp = descriptor.descriptorBytes - DescriptorParser.len;
    const header = await (lenExp > 0 ? this.parseDescriptorExpansion(lenExp) : this.parseHeader());
    await this.tokenizer.ignore(header.forwardBytes);
    return this.tryParseApeHeader();
  }
  async parseTags(footer) {
    const keyBuffer = new Uint8Array(256);
    let bytesRemaining = footer.size - TagFooter.len;
    debug$p(`Parse APE tags at offset=${this.tokenizer.position}, size=${bytesRemaining}`);
    for (let i = 0; i < footer.fields; i++) {
      if (bytesRemaining < TagItemHeader.len) {
        this.metadata.addWarning(`APEv2 Tag-header: ${footer.fields - i} items remaining, but no more tag data to read.`);
        break;
      }
      const tagItemHeader = await this.tokenizer.readToken(TagItemHeader);
      bytesRemaining -= TagItemHeader.len + tagItemHeader.size;
      await this.tokenizer.peekBuffer(keyBuffer, { length: Math.min(keyBuffer.length, bytesRemaining) });
      let zero = findZero(keyBuffer, 0, keyBuffer.length);
      const key = await this.tokenizer.readToken(new StringType(zero, "ascii"));
      await this.tokenizer.ignore(1);
      bytesRemaining -= key.length + 1;
      switch (tagItemHeader.flags.dataType) {
        case DataType$1.text_utf8: {
          const value = await this.tokenizer.readToken(new StringType(tagItemHeader.size, "utf8"));
          const values = value.split(/\x00/g);
          await Promise.all(values.map((val) => this.metadata.addTag(tagFormat$1, key, val)));
          break;
        }
        case DataType$1.binary:
          if (this.options.skipCovers) {
            await this.tokenizer.ignore(tagItemHeader.size);
          } else {
            const picData = new Uint8Array(tagItemHeader.size);
            await this.tokenizer.readBuffer(picData);
            zero = findZero(picData, 0, picData.length);
            const description = uint8ArrayToString(picData.slice(0, zero));
            const data = picData.slice(zero + 1);
            await this.metadata.addTag(tagFormat$1, key, {
              description,
              data
            });
          }
          break;
        case DataType$1.external_info:
          debug$p(`Ignore external info ${key}`);
          await this.tokenizer.ignore(tagItemHeader.size);
          break;
        case DataType$1.reserved:
          debug$p(`Ignore external info ${key}`);
          this.metadata.addWarning(`APEv2 header declares a reserved datatype for "${key}"`);
          await this.tokenizer.ignore(tagItemHeader.size);
          break;
      }
    }
  }
  async parseDescriptorExpansion(lenExp) {
    await this.tokenizer.ignore(lenExp);
    return this.parseHeader();
  }
  async parseHeader() {
    const header = await this.tokenizer.readToken(Header$5);
    this.metadata.setFormat("lossless", true);
    this.metadata.setFormat("container", "Monkey's Audio");
    this.metadata.setFormat("bitsPerSample", header.bitsPerSample);
    this.metadata.setFormat("sampleRate", header.sampleRate);
    this.metadata.setFormat("numberOfChannels", header.channel);
    this.metadata.setFormat("duration", APEv2Parser.calculateDuration(header));
    return {
      forwardBytes: this.ape.descriptor.seekTableBytes + this.ape.descriptor.headerDataBytes + this.ape.descriptor.apeFrameDataBytes + this.ape.descriptor.terminatingDataBytes
    };
  }
}
const debug$o = initDebug("music-metadata:parser:ID3v1");
const Genres = [
  "Blues",
  "Classic Rock",
  "Country",
  "Dance",
  "Disco",
  "Funk",
  "Grunge",
  "Hip-Hop",
  "Jazz",
  "Metal",
  "New Age",
  "Oldies",
  "Other",
  "Pop",
  "R&B",
  "Rap",
  "Reggae",
  "Rock",
  "Techno",
  "Industrial",
  "Alternative",
  "Ska",
  "Death Metal",
  "Pranks",
  "Soundtrack",
  "Euro-Techno",
  "Ambient",
  "Trip-Hop",
  "Vocal",
  "Jazz+Funk",
  "Fusion",
  "Trance",
  "Classical",
  "Instrumental",
  "Acid",
  "House",
  "Game",
  "Sound Clip",
  "Gospel",
  "Noise",
  "Alt. Rock",
  "Bass",
  "Soul",
  "Punk",
  "Space",
  "Meditative",
  "Instrumental Pop",
  "Instrumental Rock",
  "Ethnic",
  "Gothic",
  "Darkwave",
  "Techno-Industrial",
  "Electronic",
  "Pop-Folk",
  "Eurodance",
  "Dream",
  "Southern Rock",
  "Comedy",
  "Cult",
  "Gangsta Rap",
  "Top 40",
  "Christian Rap",
  "Pop/Funk",
  "Jungle",
  "Native American",
  "Cabaret",
  "New Wave",
  "Psychedelic",
  "Rave",
  "Showtunes",
  "Trailer",
  "Lo-Fi",
  "Tribal",
  "Acid Punk",
  "Acid Jazz",
  "Polka",
  "Retro",
  "Musical",
  "Rock & Roll",
  "Hard Rock",
  "Folk",
  "Folk/Rock",
  "National Folk",
  "Swing",
  "Fast-Fusion",
  "Bebob",
  "Latin",
  "Revival",
  "Celtic",
  "Bluegrass",
  "Avantgarde",
  "Gothic Rock",
  "Progressive Rock",
  "Psychedelic Rock",
  "Symphonic Rock",
  "Slow Rock",
  "Big Band",
  "Chorus",
  "Easy Listening",
  "Acoustic",
  "Humour",
  "Speech",
  "Chanson",
  "Opera",
  "Chamber Music",
  "Sonata",
  "Symphony",
  "Booty Bass",
  "Primus",
  "Porn Groove",
  "Satire",
  "Slow Jam",
  "Club",
  "Tango",
  "Samba",
  "Folklore",
  "Ballad",
  "Power Ballad",
  "Rhythmic Soul",
  "Freestyle",
  "Duet",
  "Punk Rock",
  "Drum Solo",
  "A Cappella",
  "Euro-House",
  "Dance Hall",
  "Goa",
  "Drum & Bass",
  "Club-House",
  "Hardcore",
  "Terror",
  "Indie",
  "BritPop",
  "Negerpunk",
  "Polsk Punk",
  "Beat",
  "Christian Gangsta Rap",
  "Heavy Metal",
  "Black Metal",
  "Crossover",
  "Contemporary Christian",
  "Christian Rock",
  "Merengue",
  "Salsa",
  "Thrash Metal",
  "Anime",
  "JPop",
  "Synthpop",
  "Abstract",
  "Art Rock",
  "Baroque",
  "Bhangra",
  "Big Beat",
  "Breakbeat",
  "Chillout",
  "Downtempo",
  "Dub",
  "EBM",
  "Eclectic",
  "Electro",
  "Electroclash",
  "Emo",
  "Experimental",
  "Garage",
  "Global",
  "IDM",
  "Illbient",
  "Industro-Goth",
  "Jam Band",
  "Krautrock",
  "Leftfield",
  "Lounge",
  "Math Rock",
  "New Romantic",
  "Nu-Breakz",
  "Post-Punk",
  "Post-Rock",
  "Psytrance",
  "Shoegaze",
  "Space Rock",
  "Trop Rock",
  "World Music",
  "Neoclassical",
  "Audiobook",
  "Audio Theatre",
  "Neue Deutsche Welle",
  "Podcast",
  "Indie Rock",
  "G-Funk",
  "Dubstep",
  "Garage Rock",
  "Psybient"
];
const Iid3v1Token = {
  len: 128,
  /**
   * @param buf Buffer possibly holding the 128 bytes ID3v1.1 metadata header
   * @param off Offset in buffer in bytes
   * @returns ID3v1.1 header if first 3 bytes equals 'TAG', otherwise null is returned
   */
  get: (buf, off) => {
    const header = new Id3v1StringType(3).get(buf, off);
    return header === "TAG" ? {
      header,
      title: new Id3v1StringType(30).get(buf, off + 3),
      artist: new Id3v1StringType(30).get(buf, off + 33),
      album: new Id3v1StringType(30).get(buf, off + 63),
      year: new Id3v1StringType(4).get(buf, off + 93),
      comment: new Id3v1StringType(28).get(buf, off + 97),
      // ID3v1.1 separator for track
      zeroByte: UINT8.get(buf, off + 127),
      // track: ID3v1.1 field added by Michael Mutschler
      track: UINT8.get(buf, off + 126),
      genre: UINT8.get(buf, off + 127)
    } : null;
  }
};
class Id3v1StringType extends StringType {
  constructor(len) {
    super(len, "latin1");
  }
  get(buf, off) {
    let value = super.get(buf, off);
    value = trimRightNull(value);
    value = value.trim();
    return value.length > 0 ? value : void 0;
  }
}
class ID3v1Parser extends BasicParser {
  static getGenre(genreIndex) {
    if (genreIndex < Genres.length) {
      return Genres[genreIndex];
    }
    return void 0;
  }
  async parse() {
    if (!this.tokenizer.fileInfo.size) {
      debug$o("Skip checking for ID3v1 because the file-size is unknown");
      return;
    }
    if (this.options.apeHeader) {
      this.tokenizer.ignore(this.options.apeHeader.offset - this.tokenizer.position);
      const apeParser = new APEv2Parser();
      apeParser.init(this.metadata, this.tokenizer, this.options);
      await apeParser.parseTags(this.options.apeHeader.footer);
    }
    const offset = this.tokenizer.fileInfo.size - Iid3v1Token.len;
    if (this.tokenizer.position > offset) {
      debug$o("Already consumed the last 128 bytes");
      return;
    }
    const header = await this.tokenizer.readToken(Iid3v1Token, offset);
    if (header) {
      debug$o("ID3v1 header found at: pos=%s", this.tokenizer.fileInfo.size - Iid3v1Token.len);
      for (const id of ["title", "artist", "album", "comment", "track", "year"]) {
        if (header[id] && header[id] !== "")
          await this.addTag(id, header[id]);
      }
      const genre = ID3v1Parser.getGenre(header.genre);
      if (genre)
        await this.addTag("genre", genre);
    } else {
      debug$o("ID3v1 header not found at: pos=%s", this.tokenizer.fileInfo.size - Iid3v1Token.len);
    }
  }
  async addTag(id, value) {
    await this.metadata.addTag("ID3v1", id, value);
  }
}
async function hasID3v1Header(reader) {
  if (reader.fileSize >= 128) {
    const tag = new Uint8Array(3);
    await reader.randomRead(tag, 0, tag.length, reader.fileSize - 128);
    return new TextDecoder("latin1").decode(tag) === "TAG";
  }
  return false;
}
const debug$n = initDebug("music-metadata:id3v2:frame-parser");
const defaultEnc = "latin1";
function parseGenre(origVal) {
  const genres = [];
  let code;
  let word = "";
  for (const c of origVal) {
    if (typeof code === "string") {
      if (c === "(" && code === "") {
        word += "(";
        code = void 0;
      } else if (c === ")") {
        if (word !== "") {
          genres.push(word);
          word = "";
        }
        const genre = parseGenreCode(code);
        if (genre) {
          genres.push(genre);
        }
        code = void 0;
      } else
        code += c;
    } else if (c === "(") {
      code = "";
    } else {
      word += c;
    }
  }
  if (word) {
    if (genres.length === 0 && word.match(/^\d*$/)) {
      word = Genres[word];
    }
    genres.push(word);
  }
  return genres;
}
function parseGenreCode(code) {
  if (code === "RX")
    return "Remix";
  if (code === "CR")
    return "Cover";
  if (code.match(/^\d*$/)) {
    return Genres[code];
  }
}
class FrameParser {
  /**
   * Create id3v2 frame parser
   * @param major - Major version, e.g. (4) for  id3v2.4
   * @param warningCollector - Used to collect decode issue
   */
  constructor(major, warningCollector) {
    this.major = major;
    this.warningCollector = warningCollector;
  }
  readData(uint8Array, type, includeCovers) {
    if (uint8Array.length === 0) {
      this.warningCollector.addWarning(`id3v2.${this.major} header has empty tag type=${type}`);
      return;
    }
    const { encoding, bom } = TextEncodingToken.get(uint8Array, 0);
    const length = uint8Array.length;
    let offset = 0;
    let output = [];
    const nullTerminatorLength = FrameParser.getNullTerminatorLength(encoding);
    let fzero;
    const out = {};
    debug$n(`Parsing tag type=${type}, encoding=${encoding}, bom=${bom}`);
    switch (type !== "TXXX" && type[0] === "T" ? "T*" : type) {
      case "T*":
      case "GRP1":
      case "IPLS":
      case "MVIN":
      case "MVNM":
      case "PCS":
      case "PCST":
        let text;
        try {
          text = decodeString(uint8Array.slice(1), encoding).replace(/\x00+$/, "");
        } catch (error) {
          this.warningCollector.addWarning(`id3v2.${this.major} type=${type} header has invalid string value: ${error.message}`);
        }
        switch (type) {
          case "TMCL":
          case "TIPL":
          case "IPLS":
            output = this.splitValue(type, text);
            output = FrameParser.functionList(output);
            break;
          case "TRK":
          case "TRCK":
          case "TPOS":
            output = text;
            break;
          case "TCOM":
          case "TEXT":
          case "TOLY":
          case "TOPE":
          case "TPE1":
          case "TSRC":
            output = this.splitValue(type, text);
            break;
          case "TCO":
          case "TCON":
            output = this.splitValue(type, text).map((v) => parseGenre(v)).reduce((acc, val) => acc.concat(val), []);
            break;
          case "PCS":
          case "PCST":
            output = this.major >= 4 ? this.splitValue(type, text) : [text];
            output = Array.isArray(output) && output[0] === "" ? 1 : 0;
            break;
          default:
            output = this.major >= 4 ? this.splitValue(type, text) : [text];
        }
        break;
      case "TXXX":
        output = FrameParser.readIdentifierAndData(uint8Array, offset + 1, length, encoding);
        output = {
          description: output.id,
          text: this.splitValue(type, decodeString(output.data, encoding).replace(/\x00+$/, ""))
        };
        break;
      case "PIC":
      case "APIC":
        if (includeCovers) {
          const pic = {};
          offset += 1;
          switch (this.major) {
            case 2:
              pic.format = decodeString(uint8Array.slice(offset, offset + 3), "latin1");
              offset += 3;
              break;
            case 3:
            case 4:
              fzero = findZero(uint8Array, offset, length, defaultEnc);
              pic.format = decodeString(uint8Array.slice(offset, fzero), defaultEnc);
              offset = fzero + 1;
              break;
            default:
              throw new Error("Warning: unexpected major versionIndex: " + this.major);
          }
          pic.format = FrameParser.fixPictureMimeType(pic.format);
          pic.type = AttachedPictureType[uint8Array[offset]];
          offset += 1;
          fzero = findZero(uint8Array, offset, length, encoding);
          pic.description = decodeString(uint8Array.slice(offset, fzero), encoding);
          offset = fzero + nullTerminatorLength;
          pic.data = uint8Array.slice(offset, length);
          output = pic;
        }
        break;
      case "CNT":
      case "PCNT":
        output = UINT32_BE.get(uint8Array, 0);
        break;
      case "SYLT":
        offset += 7;
        output = [];
        while (offset < length) {
          const txt = uint8Array.slice(offset, offset = findZero(uint8Array, offset, length, encoding));
          offset += 5;
          output.push(decodeString(txt, encoding));
        }
        break;
      case "ULT":
      case "USLT":
      case "COM":
      case "COMM":
        offset += 1;
        out.language = decodeString(uint8Array.slice(offset, offset + 3), defaultEnc);
        offset += 3;
        fzero = findZero(uint8Array, offset, length, encoding);
        out.description = decodeString(uint8Array.slice(offset, fzero), encoding);
        offset = fzero + nullTerminatorLength;
        out.text = decodeString(uint8Array.slice(offset, length), encoding).replace(/\x00+$/, "");
        output = [out];
        break;
      case "UFID":
        output = FrameParser.readIdentifierAndData(uint8Array, offset, length, defaultEnc);
        output = { owner_identifier: output.id, identifier: output.data };
        break;
      case "PRIV":
        output = FrameParser.readIdentifierAndData(uint8Array, offset, length, defaultEnc);
        output = { owner_identifier: output.id, data: output.data };
        break;
      case "POPM":
        fzero = findZero(uint8Array, offset, length, defaultEnc);
        const email = decodeString(uint8Array.slice(offset, fzero), defaultEnc);
        offset = fzero + 1;
        const dataLen = length - offset;
        output = {
          email,
          rating: UINT8.get(uint8Array, offset),
          counter: dataLen >= 5 ? UINT32_BE.get(uint8Array, offset + 1) : void 0
        };
        break;
      case "GEOB": {
        fzero = findZero(uint8Array, offset + 1, length, encoding);
        const mimeType = decodeString(uint8Array.slice(offset + 1, fzero), defaultEnc);
        offset = fzero + 1;
        fzero = findZero(uint8Array, offset, length - offset, encoding);
        const filename = decodeString(uint8Array.slice(offset, fzero), defaultEnc);
        offset = fzero + 1;
        fzero = findZero(uint8Array, offset, length - offset, encoding);
        const description = decodeString(uint8Array.slice(offset, fzero), defaultEnc);
        output = {
          type: mimeType,
          filename,
          description,
          data: uint8Array.slice(offset + 1, length)
        };
        break;
      }
      case "WCOM":
      case "WCOP":
      case "WOAF":
      case "WOAR":
      case "WOAS":
      case "WORS":
      case "WPAY":
      case "WPUB":
        output = decodeString(uint8Array.slice(offset, fzero), defaultEnc);
        break;
      case "WXXX": {
        fzero = findZero(uint8Array, offset + 1, length, encoding);
        const description = decodeString(uint8Array.slice(offset + 1, fzero), encoding);
        offset = fzero + (encoding === "utf-16le" ? 2 : 1);
        output = { description, url: decodeString(uint8Array.slice(offset, length), defaultEnc) };
        break;
      }
      case "WFD":
      case "WFED":
        output = decodeString(uint8Array.slice(offset + 1, findZero(uint8Array, offset + 1, length, encoding)), encoding);
        break;
      case "MCDI": {
        output = uint8Array.slice(0, length);
        break;
      }
      default:
        debug$n("Warning: unsupported id3v2-tag-type: " + type);
        break;
    }
    return output;
  }
  static fixPictureMimeType(pictureType) {
    pictureType = pictureType.toLocaleLowerCase();
    switch (pictureType) {
      case "jpg":
        return "image/jpeg";
      case "png":
        return "image/png";
    }
    return pictureType;
  }
  /**
   * Converts TMCL (Musician credits list) or TIPL (Involved people list)
   * @param entries
   */
  static functionList(entries) {
    const res = {};
    for (let i = 0; i + 1 < entries.length; i += 2) {
      const names = entries[i + 1].split(",");
      res[entries[i]] = res.hasOwnProperty(entries[i]) ? res[entries[i]].concat(names) : names;
    }
    return res;
  }
  /**
   * id3v2.4 defines that multiple T* values are separated by 0x00
   * id3v2.3 defines that TCOM, TEXT, TOLY, TOPE & TPE1 values are separated by /
   * @param tag - Tag name
   * @param text - Concatenated tag value
   * @returns Split tag value
   */
  splitValue(tag, text) {
    let values;
    if (this.major < 4) {
      values = text.split(/\x00/g);
      if (values.length > 1) {
        this.warningCollector.addWarning(`ID3v2.${this.major} ${tag} uses non standard null-separator.`);
      } else {
        values = text.split(/\//g);
      }
    } else {
      values = text.split(/\x00/g);
    }
    return FrameParser.trimArray(values);
  }
  static trimArray(values) {
    return values.map((value) => value.replace(/\x00+$/, "").trim());
  }
  static readIdentifierAndData(uint8Array, offset, length, encoding) {
    const fzero = findZero(uint8Array, offset, length, encoding);
    const id = decodeString(uint8Array.slice(offset, fzero), encoding);
    offset = fzero + FrameParser.getNullTerminatorLength(encoding);
    return { id, data: uint8Array.slice(offset, length) };
  }
  static getNullTerminatorLength(enc) {
    return enc === "utf-16le" ? 2 : 1;
  }
}
const asciiDecoder = new TextDecoder("ascii");
class ID3v2Parser {
  static removeUnsyncBytes(buffer) {
    let readI = 0;
    let writeI = 0;
    while (readI < buffer.length - 1) {
      if (readI !== writeI) {
        buffer[writeI] = buffer[readI];
      }
      readI += buffer[readI] === 255 && buffer[readI + 1] === 0 ? 2 : 1;
      writeI++;
    }
    if (readI < buffer.length) {
      buffer[writeI++] = buffer[readI];
    }
    return buffer.slice(0, writeI);
  }
  static getFrameHeaderLength(majorVer) {
    switch (majorVer) {
      case 2:
        return 6;
      case 3:
      case 4:
        return 10;
      default:
        throw new Error("header versionIndex is incorrect");
    }
  }
  static readFrameFlags(b) {
    return {
      status: {
        tag_alter_preservation: getBit(b, 0, 6),
        file_alter_preservation: getBit(b, 0, 5),
        read_only: getBit(b, 0, 4)
      },
      format: {
        grouping_identity: getBit(b, 1, 7),
        compression: getBit(b, 1, 3),
        encryption: getBit(b, 1, 2),
        unsynchronisation: getBit(b, 1, 1),
        data_length_indicator: getBit(b, 1, 0)
      }
    };
  }
  static readFrameData(uint8Array, frameHeader, majorVer, includeCovers, warningCollector) {
    const frameParser = new FrameParser(majorVer, warningCollector);
    switch (majorVer) {
      case 2:
        return frameParser.readData(uint8Array, frameHeader.id, includeCovers);
      case 3:
      case 4:
        if (frameHeader.flags.format.unsynchronisation) {
          uint8Array = ID3v2Parser.removeUnsyncBytes(uint8Array);
        }
        if (frameHeader.flags.format.data_length_indicator) {
          uint8Array = uint8Array.slice(4, uint8Array.length);
        }
        return frameParser.readData(uint8Array, frameHeader.id, includeCovers);
      default:
        throw new Error("Unexpected majorVer: " + majorVer);
    }
  }
  /**
   * Create a combined tag key, of tag & description
   * @param tag e.g.: COM
   * @param description e.g. iTunPGAP
   * @returns string e.g. COM:iTunPGAP
   */
  static makeDescriptionTagName(tag, description) {
    return tag + (description ? ":" + description : "");
  }
  async parse(metadata, tokenizer, options) {
    this.tokenizer = tokenizer;
    this.metadata = metadata;
    this.options = options;
    const id3Header = await this.tokenizer.readToken(ID3v2Header);
    if (id3Header.fileIdentifier !== "ID3") {
      throw new Error("expected ID3-header file-identifier 'ID3' was not found");
    }
    this.id3Header = id3Header;
    this.headerType = "ID3v2." + id3Header.version.major;
    return id3Header.flags.isExtendedHeader ? this.parseExtendedHeader() : this.parseId3Data(id3Header.size);
  }
  async parseExtendedHeader() {
    const extendedHeader = await this.tokenizer.readToken(ExtendedHeader);
    const dataRemaining = extendedHeader.size - ExtendedHeader.len;
    return dataRemaining > 0 ? this.parseExtendedHeaderData(dataRemaining, extendedHeader.size) : this.parseId3Data(this.id3Header.size - extendedHeader.size);
  }
  async parseExtendedHeaderData(dataRemaining, extendedHeaderSize) {
    await this.tokenizer.ignore(dataRemaining);
    return this.parseId3Data(this.id3Header.size - extendedHeaderSize);
  }
  async parseId3Data(dataLen) {
    const uint8Array = await this.tokenizer.readToken(new Uint8ArrayType(dataLen));
    for (const tag of this.parseMetadata(uint8Array)) {
      if (tag.id === "TXXX") {
        if (tag.value) {
          await Promise.all(tag.value.text.map((text) => this.addTag(ID3v2Parser.makeDescriptionTagName(tag.id, tag.value.description), text)));
        }
      } else if (tag.id === "COM") {
        await Promise.all(tag.value.map((value) => this.addTag(ID3v2Parser.makeDescriptionTagName(tag.id, value.description), value.text)));
      } else if (tag.id === "COMM") {
        await Promise.all(tag.value.map((value) => this.addTag(ID3v2Parser.makeDescriptionTagName(tag.id, value.description), value)));
      } else if (Array.isArray(tag.value)) {
        await Promise.all(tag.value.map((value) => this.addTag(tag.id, value)));
      } else {
        await this.addTag(tag.id, tag.value);
      }
    }
  }
  async addTag(id, value) {
    await this.metadata.addTag(this.headerType, id, value);
  }
  parseMetadata(data) {
    let offset = 0;
    const tags = [];
    while (true) {
      if (offset === data.length)
        break;
      const frameHeaderLength = ID3v2Parser.getFrameHeaderLength(this.id3Header.version.major);
      if (offset + frameHeaderLength > data.length) {
        this.metadata.addWarning("Illegal ID3v2 tag length");
        break;
      }
      const frameHeaderBytes = data.slice(offset, offset += frameHeaderLength);
      const frameHeader = this.readFrameHeader(frameHeaderBytes, this.id3Header.version.major);
      const frameDataBytes = data.slice(offset, offset += frameHeader.length);
      const values = ID3v2Parser.readFrameData(frameDataBytes, frameHeader, this.id3Header.version.major, !this.options.skipCovers, this.metadata);
      if (values) {
        tags.push({ id: frameHeader.id, value: values });
      }
    }
    return tags;
  }
  readFrameHeader(uint8Array, majorVer) {
    let header;
    switch (majorVer) {
      case 2:
        header = {
          id: asciiDecoder.decode(uint8Array.slice(0, 3)),
          length: UINT24_BE.get(uint8Array, 3)
        };
        if (!header.id.match(/[A-Z0-9]{3}/g)) {
          this.metadata.addWarning(`Invalid ID3v2.${this.id3Header.version.major} frame-header-ID: ${header.id}`);
        }
        break;
      case 3:
      case 4:
        header = {
          id: asciiDecoder.decode(uint8Array.slice(0, 4)),
          length: (majorVer === 4 ? UINT32SYNCSAFE : UINT32_BE).get(uint8Array, 4),
          flags: ID3v2Parser.readFrameFlags(uint8Array.slice(8, 10))
        };
        if (!header.id.match(/[A-Z0-9]{4}/g)) {
          this.metadata.addWarning(`Invalid ID3v2.${this.id3Header.version.major} frame-header-ID: ${header.id}`);
        }
        break;
      default:
        throw new Error("Unexpected majorVer: " + majorVer);
    }
    return header;
  }
}
class Common {
  constructor(header, isAifc) {
    this.isAifc = isAifc;
    const minimumChunkSize = isAifc ? 22 : 18;
    if (header.chunkSize < minimumChunkSize)
      throw new Error(`COMMON CHUNK size should always be at least ${minimumChunkSize}`);
    this.len = header.chunkSize;
  }
  get(buf, off) {
    const shift = UINT16_BE.get(buf, off + 8) - 16398;
    const baseSampleRate = UINT16_BE.get(buf, off + 8 + 2);
    const res = {
      numChannels: UINT16_BE.get(buf, off),
      numSampleFrames: UINT32_BE.get(buf, off + 2),
      sampleSize: UINT16_BE.get(buf, off + 6),
      sampleRate: shift < 0 ? baseSampleRate >> Math.abs(shift) : baseSampleRate << shift
    };
    if (this.isAifc) {
      res.compressionType = FourCcToken.get(buf, off + 18);
      if (this.len > 22) {
        const strLen = UINT8.get(buf, off + 22);
        if (strLen > 0) {
          const padding = (strLen + 1) % 2;
          if (23 + strLen + padding === this.len) {
            res.compressionName = new StringType(strLen, "latin1").get(buf, off + 23);
          } else {
            throw new Error("Illegal pstring length");
          }
        } else {
          res.compressionName = void 0;
        }
      }
    } else {
      res.compressionName = "PCM";
    }
    return res;
  }
}
const Header$4 = {
  len: 8,
  get: (buf, off) => {
    return {
      // Chunk type ID
      chunkID: FourCcToken.get(buf, off),
      // Chunk size
      chunkSize: Number(BigInt(UINT32_BE.get(buf, off + 4)))
    };
  }
};
const debug$m = initDebug("music-metadata:parser:aiff");
const compressionTypes = {
  NONE: "not compressed	PCM	Apple Computer",
  sowt: "PCM (byte swapped)",
  fl32: "32-bit floating point IEEE 32-bit float",
  fl64: "64-bit floating point IEEE 64-bit float	Apple Computer",
  alaw: "ALaw 2:1	8-bit ITU-T G.711 A-law",
  ulaw: "µLaw 2:1	8-bit ITU-T G.711 µ-law	Apple Computer",
  ULAW: "CCITT G.711 u-law 8-bit ITU-T G.711 µ-law",
  ALAW: "CCITT G.711 A-law 8-bit ITU-T G.711 A-law",
  FL32: "Float 32	IEEE 32-bit float "
};
class AIFFParser extends BasicParser {
  async parse() {
    const header = await this.tokenizer.readToken(Header$4);
    if (header.chunkID !== "FORM")
      throw new Error("Invalid Chunk-ID, expected 'FORM'");
    const type = await this.tokenizer.readToken(FourCcToken);
    switch (type) {
      case "AIFF":
        this.metadata.setFormat("container", type);
        this.isCompressed = false;
        break;
      case "AIFC":
        this.metadata.setFormat("container", "AIFF-C");
        this.isCompressed = true;
        break;
      default:
        throw Error("Unsupported AIFF type: " + type);
    }
    this.metadata.setFormat("lossless", !this.isCompressed);
    try {
      while (!this.tokenizer.fileInfo.size || this.tokenizer.fileInfo.size - this.tokenizer.position >= Header$4.len) {
        debug$m("Reading AIFF chunk at offset=" + this.tokenizer.position);
        const chunkHeader = await this.tokenizer.readToken(Header$4);
        const nextChunk = 2 * Math.round(chunkHeader.chunkSize / 2);
        const bytesRead = await this.readData(chunkHeader);
        await this.tokenizer.ignore(nextChunk - bytesRead);
      }
    } catch (err) {
      if (err instanceof EndOfStreamError) {
        debug$m(`End-of-stream`);
      } else {
        throw err;
      }
    }
  }
  async readData(header) {
    var _a;
    switch (header.chunkID) {
      case "COMM":
        const common2 = await this.tokenizer.readToken(new Common(header, this.isCompressed));
        this.metadata.setFormat("bitsPerSample", common2.sampleSize);
        this.metadata.setFormat("sampleRate", common2.sampleRate);
        this.metadata.setFormat("numberOfChannels", common2.numChannels);
        this.metadata.setFormat("numberOfSamples", common2.numSampleFrames);
        this.metadata.setFormat("duration", common2.numSampleFrames / common2.sampleRate);
        this.metadata.setFormat("codec", (_a = common2.compressionName) !== null && _a !== void 0 ? _a : compressionTypes[common2.compressionType]);
        return header.chunkSize;
      case "ID3 ":
        const id3_data = await this.tokenizer.readToken(new Uint8ArrayType(header.chunkSize));
        const rst = fromBuffer$1(id3_data);
        await new ID3v2Parser().parse(this.metadata, rst, this.options);
        return header.chunkSize;
      case "SSND":
        if (this.metadata.format.duration) {
          this.metadata.setFormat("bitrate", 8 * header.chunkSize / this.metadata.format.duration);
        }
        return 0;
      case "NAME":
      case "AUTH":
      case "(c) ":
      case "ANNO":
        return this.readTextChunk(header);
      default:
        debug$m(`Ignore chunk id=${header.chunkID}, size=${header.chunkSize}`);
        return 0;
    }
  }
  async readTextChunk(header) {
    const value = await this.tokenizer.readToken(new StringType(header.chunkSize, "ascii"));
    const values = value.split("\0").map((v) => v.trim()).filter((v) => v && v.length);
    await Promise.all(values.map((v) => this.metadata.addTag("AIFF", header.chunkID, v)));
    return header.chunkSize;
  }
}
class GUID {
  static fromBin(bin, offset = 0) {
    return new GUID(this.decode(bin, offset));
  }
  /**
   * Decode GUID in format like "B503BF5F-2EA9-CF11-8EE3-00C00C205365"
   * @param objectId Binary GUID
   * @param offset Read offset in bytes, default 0
   * @returns GUID as dashed hexadecimal representation
   */
  static decode(objectId, offset = 0) {
    const view = new DataView(objectId.buffer, offset);
    const guid = view.getUint32(0, true).toString(16) + "-" + view.getUint16(4, true).toString(16) + "-" + view.getUint16(6, true).toString(16) + "-" + view.getUint16(8).toString(16) + "-" + uint8ArrayToHex(objectId.slice(offset + 10, offset + 16));
    return guid.toUpperCase();
  }
  /**
   * Decode stream type
   * @param mediaType Media type GUID
   * @returns Media type
   */
  static decodeMediaType(mediaType) {
    switch (mediaType.str) {
      case GUID.AudioMedia.str:
        return "audio";
      case GUID.VideoMedia.str:
        return "video";
      case GUID.CommandMedia.str:
        return "command";
      case GUID.Degradable_JPEG_Media.str:
        return "degradable-jpeg";
      case GUID.FileTransferMedia.str:
        return "file-transfer";
      case GUID.BinaryMedia.str:
        return "binary";
    }
  }
  /**
   * Encode GUID
   * @param guid GUID like: "B503BF5F-2EA9-CF11-8EE3-00C00C205365"
   * @returns Encoded Binary GUID
   */
  static encode(str) {
    const bin = new Uint8Array(16);
    const view = new DataView(bin.buffer);
    view.setUint32(0, parseInt(str.slice(0, 8), 16), true);
    view.setUint16(4, parseInt(str.slice(9, 13), 16), true);
    view.setUint16(6, parseInt(str.slice(14, 18), 16), true);
    bin.set(hexToUint8Array(str.slice(19, 23)), 8);
    bin.set(hexToUint8Array(str.slice(24)), 10);
    return bin;
  }
  constructor(str) {
    this.str = str;
  }
  equals(guid) {
    return this.str === guid.str;
  }
  toBin() {
    return GUID.encode(this.str);
  }
}
GUID.HeaderObject = new GUID("75B22630-668E-11CF-A6D9-00AA0062CE6C");
GUID.DataObject = new GUID("75B22636-668E-11CF-A6D9-00AA0062CE6C");
GUID.SimpleIndexObject = new GUID("33000890-E5B1-11CF-89F4-00A0C90349CB");
GUID.IndexObject = new GUID("D6E229D3-35DA-11D1-9034-00A0C90349BE");
GUID.MediaObjectIndexObject = new GUID("FEB103F8-12AD-4C64-840F-2A1D2F7AD48C");
GUID.TimecodeIndexObject = new GUID("3CB73FD0-0C4A-4803-953D-EDF7B6228F0C");
GUID.FilePropertiesObject = new GUID("8CABDCA1-A947-11CF-8EE4-00C00C205365");
GUID.StreamPropertiesObject = new GUID("B7DC0791-A9B7-11CF-8EE6-00C00C205365");
GUID.HeaderExtensionObject = new GUID("5FBF03B5-A92E-11CF-8EE3-00C00C205365");
GUID.CodecListObject = new GUID("86D15240-311D-11D0-A3A4-00A0C90348F6");
GUID.ScriptCommandObject = new GUID("1EFB1A30-0B62-11D0-A39B-00A0C90348F6");
GUID.MarkerObject = new GUID("F487CD01-A951-11CF-8EE6-00C00C205365");
GUID.BitrateMutualExclusionObject = new GUID("D6E229DC-35DA-11D1-9034-00A0C90349BE");
GUID.ErrorCorrectionObject = new GUID("75B22635-668E-11CF-A6D9-00AA0062CE6C");
GUID.ContentDescriptionObject = new GUID("75B22633-668E-11CF-A6D9-00AA0062CE6C");
GUID.ExtendedContentDescriptionObject = new GUID("D2D0A440-E307-11D2-97F0-00A0C95EA850");
GUID.ContentBrandingObject = new GUID("2211B3FA-BD23-11D2-B4B7-00A0C955FC6E");
GUID.StreamBitratePropertiesObject = new GUID("7BF875CE-468D-11D1-8D82-006097C9A2B2");
GUID.ContentEncryptionObject = new GUID("2211B3FB-BD23-11D2-B4B7-00A0C955FC6E");
GUID.ExtendedContentEncryptionObject = new GUID("298AE614-2622-4C17-B935-DAE07EE9289C");
GUID.DigitalSignatureObject = new GUID("2211B3FC-BD23-11D2-B4B7-00A0C955FC6E");
GUID.PaddingObject = new GUID("1806D474-CADF-4509-A4BA-9AABCB96AAE8");
GUID.ExtendedStreamPropertiesObject = new GUID("14E6A5CB-C672-4332-8399-A96952065B5A");
GUID.AdvancedMutualExclusionObject = new GUID("A08649CF-4775-4670-8A16-6E35357566CD");
GUID.GroupMutualExclusionObject = new GUID("D1465A40-5A79-4338-B71B-E36B8FD6C249");
GUID.StreamPrioritizationObject = new GUID("D4FED15B-88D3-454F-81F0-ED5C45999E24");
GUID.BandwidthSharingObject = new GUID("A69609E6-517B-11D2-B6AF-00C04FD908E9");
GUID.LanguageListObject = new GUID("7C4346A9-EFE0-4BFC-B229-393EDE415C85");
GUID.MetadataObject = new GUID("C5F8CBEA-5BAF-4877-8467-AA8C44FA4CCA");
GUID.MetadataLibraryObject = new GUID("44231C94-9498-49D1-A141-1D134E457054");
GUID.IndexParametersObject = new GUID("D6E229DF-35DA-11D1-9034-00A0C90349BE");
GUID.MediaObjectIndexParametersObject = new GUID("6B203BAD-3F11-48E4-ACA8-D7613DE2CFA7");
GUID.TimecodeIndexParametersObject = new GUID("F55E496D-9797-4B5D-8C8B-604DFE9BFB24");
GUID.CompatibilityObject = new GUID("26F18B5D-4584-47EC-9F5F-0E651F0452C9");
GUID.AdvancedContentEncryptionObject = new GUID("43058533-6981-49E6-9B74-AD12CB86D58C");
GUID.AudioMedia = new GUID("F8699E40-5B4D-11CF-A8FD-00805F5C442B");
GUID.VideoMedia = new GUID("BC19EFC0-5B4D-11CF-A8FD-00805F5C442B");
GUID.CommandMedia = new GUID("59DACFC0-59E6-11D0-A3AC-00A0C90348F6");
GUID.JFIF_Media = new GUID("B61BE100-5B4E-11CF-A8FD-00805F5C442B");
GUID.Degradable_JPEG_Media = new GUID("35907DE0-E415-11CF-A917-00805F5C442B");
GUID.FileTransferMedia = new GUID("91BD222C-F21C-497A-8B6D-5AA86BFC0185");
GUID.BinaryMedia = new GUID("3AFB65E2-47EF-40F2-AC2C-70A90D71D343");
GUID.ASF_Index_Placeholder_Object = new GUID("D9AADE20-7C17-4F9C-BC28-8555DD98E2A2");
class AsfUtil {
  static getParserForAttr(i) {
    return AsfUtil.attributeParsers[i];
  }
  static parseUnicodeAttr(uint8Array) {
    return stripNulls(decodeString(uint8Array, "utf-16le"));
  }
  static parseByteArrayAttr(buf) {
    return new Uint8Array(buf);
  }
  static parseBoolAttr(buf, offset = 0) {
    return AsfUtil.parseWordAttr(buf, offset) === 1;
  }
  static parseDWordAttr(buf, offset = 0) {
    return UINT32_LE.get(buf, offset);
  }
  static parseQWordAttr(buf, offset = 0) {
    return UINT64_LE.get(buf, offset);
  }
  static parseWordAttr(buf, offset = 0) {
    return UINT16_LE.get(buf, offset);
  }
}
AsfUtil.attributeParsers = [
  AsfUtil.parseUnicodeAttr,
  AsfUtil.parseByteArrayAttr,
  AsfUtil.parseBoolAttr,
  AsfUtil.parseDWordAttr,
  AsfUtil.parseQWordAttr,
  AsfUtil.parseWordAttr,
  AsfUtil.parseByteArrayAttr
];
var DataType;
(function(DataType2) {
  DataType2[DataType2["UnicodeString"] = 0] = "UnicodeString";
  DataType2[DataType2["ByteArray"] = 1] = "ByteArray";
  DataType2[DataType2["Bool"] = 2] = "Bool";
  DataType2[DataType2["DWord"] = 3] = "DWord";
  DataType2[DataType2["QWord"] = 4] = "QWord";
  DataType2[DataType2["Word"] = 5] = "Word";
})(DataType || (DataType = {}));
const TopLevelHeaderObjectToken = {
  len: 30,
  get: (buf, off) => {
    return {
      objectId: GUID.fromBin(buf, off),
      objectSize: Number(UINT64_LE.get(buf, off + 16)),
      numberOfHeaderObjects: UINT32_LE.get(buf, off + 24)
      // Reserved: 2 bytes
    };
  }
};
const HeaderObjectToken = {
  len: 24,
  get: (buf, off) => {
    return {
      objectId: GUID.fromBin(buf, off),
      objectSize: Number(UINT64_LE.get(buf, off + 16))
    };
  }
};
class State {
  constructor(header) {
    this.len = Number(header.objectSize) - HeaderObjectToken.len;
  }
  postProcessTag(tags, name, valueType, data) {
    if (name === "WM/Picture") {
      tags.push({ id: name, value: WmPictureToken.fromBuffer(data) });
    } else {
      const parseAttr = AsfUtil.getParserForAttr(valueType);
      if (!parseAttr) {
        throw new Error("unexpected value headerType: " + valueType);
      }
      tags.push({ id: name, value: parseAttr(data) });
    }
  }
}
class IgnoreObjectState extends State {
  constructor(header) {
    super(header);
  }
  get(buf, off) {
    return null;
  }
}
class FilePropertiesObject extends State {
  constructor(header) {
    super(header);
  }
  get(buf, off) {
    return {
      fileId: GUID.fromBin(buf, off),
      fileSize: UINT64_LE.get(buf, off + 16),
      creationDate: UINT64_LE.get(buf, off + 24),
      dataPacketsCount: UINT64_LE.get(buf, off + 32),
      playDuration: UINT64_LE.get(buf, off + 40),
      sendDuration: UINT64_LE.get(buf, off + 48),
      preroll: UINT64_LE.get(buf, off + 56),
      flags: {
        broadcast: getBit(buf, off + 64, 24),
        seekable: getBit(buf, off + 64, 25)
      },
      // flagsNumeric: Token.UINT32_LE.get(buf, off + 64),
      minimumDataPacketSize: UINT32_LE.get(buf, off + 68),
      maximumDataPacketSize: UINT32_LE.get(buf, off + 72),
      maximumBitrate: UINT32_LE.get(buf, off + 76)
    };
  }
}
FilePropertiesObject.guid = GUID.FilePropertiesObject;
class StreamPropertiesObject extends State {
  constructor(header) {
    super(header);
  }
  get(buf, off) {
    return {
      streamType: GUID.decodeMediaType(GUID.fromBin(buf, off)),
      errorCorrectionType: GUID.fromBin(buf, off + 8)
      // ToDo
    };
  }
}
StreamPropertiesObject.guid = GUID.StreamPropertiesObject;
class HeaderExtensionObject {
  constructor() {
    this.len = 22;
  }
  get(buf, off) {
    const view = new DataView(buf.buffer, off);
    return {
      reserved1: GUID.fromBin(buf, off),
      reserved2: view.getUint16(16, true),
      extensionDataSize: view.getUint16(18, true)
    };
  }
}
HeaderExtensionObject.guid = GUID.HeaderExtensionObject;
const CodecListObjectHeader = {
  len: 20,
  get: (buf, off) => {
    const view = new DataView(buf.buffer, off);
    return {
      entryCount: view.getUint16(16, true)
    };
  }
};
async function readString(tokenizer) {
  const length = await tokenizer.readNumber(UINT16_LE);
  return (await tokenizer.readToken(new StringType(length * 2, "utf-16le"))).replace("\0", "");
}
async function readCodecEntries(tokenizer) {
  const codecHeader = await tokenizer.readToken(CodecListObjectHeader);
  const entries = [];
  for (let i = 0; i < codecHeader.entryCount; ++i) {
    entries.push(await readCodecEntry(tokenizer));
  }
  return entries;
}
async function readInformation(tokenizer) {
  const length = await tokenizer.readNumber(UINT16_LE);
  const buf = new Uint8Array(length);
  await tokenizer.readBuffer(buf);
  return buf;
}
async function readCodecEntry(tokenizer) {
  const type = await tokenizer.readNumber(UINT16_LE);
  return {
    type: {
      videoCodec: (type & 1) === 1,
      audioCodec: (type & 2) === 2
    },
    codecName: await readString(tokenizer),
    description: await readString(tokenizer),
    information: await readInformation(tokenizer)
  };
}
class ContentDescriptionObjectState extends State {
  constructor(header) {
    super(header);
  }
  get(buf, off) {
    const tags = [];
    const view = new DataView(buf.buffer, off);
    let pos = 10;
    for (let i = 0; i < ContentDescriptionObjectState.contentDescTags.length; ++i) {
      const length = view.getUint16(i * 2, true);
      if (length > 0) {
        const tagName = ContentDescriptionObjectState.contentDescTags[i];
        const end = pos + length;
        tags.push({ id: tagName, value: AsfUtil.parseUnicodeAttr(buf.slice(off + pos, off + end)) });
        pos = end;
      }
    }
    return tags;
  }
}
ContentDescriptionObjectState.guid = GUID.ContentDescriptionObject;
ContentDescriptionObjectState.contentDescTags = ["Title", "Author", "Copyright", "Description", "Rating"];
class ExtendedContentDescriptionObjectState extends State {
  constructor(header) {
    super(header);
  }
  get(buf, off) {
    const tags = [];
    const view = new DataView(buf.buffer, off);
    const attrCount = view.getUint16(0, true);
    let pos = 2;
    for (let i = 0; i < attrCount; i += 1) {
      const nameLen = view.getUint16(pos, true);
      pos += 2;
      const name = AsfUtil.parseUnicodeAttr(buf.slice(off + pos, off + pos + nameLen));
      pos += nameLen;
      const valueType = view.getUint16(pos, true);
      pos += 2;
      const valueLen = view.getUint16(pos, true);
      pos += 2;
      const value = buf.slice(off + pos, off + pos + valueLen);
      pos += valueLen;
      this.postProcessTag(tags, name, valueType, value);
    }
    return tags;
  }
}
ExtendedContentDescriptionObjectState.guid = GUID.ExtendedContentDescriptionObject;
class ExtendedStreamPropertiesObjectState extends State {
  constructor(header) {
    super(header);
  }
  get(buf, off) {
    const view = new DataView(buf.buffer, off);
    return {
      startTime: UINT64_LE.get(buf, off),
      endTime: UINT64_LE.get(buf, off + 8),
      dataBitrate: view.getInt32(12, true),
      bufferSize: view.getInt32(16, true),
      initialBufferFullness: view.getInt32(20, true),
      alternateDataBitrate: view.getInt32(24, true),
      alternateBufferSize: view.getInt32(28, true),
      alternateInitialBufferFullness: view.getInt32(32, true),
      maximumObjectSize: view.getInt32(36, true),
      flags: {
        reliableFlag: getBit(buf, off + 40, 0),
        seekableFlag: getBit(buf, off + 40, 1),
        resendLiveCleanpointsFlag: getBit(buf, off + 40, 2)
      },
      // flagsNumeric: Token.UINT32_LE.get(buf, off + 64),
      streamNumber: view.getInt16(42, true),
      streamLanguageId: view.getInt16(44, true),
      averageTimePerFrame: view.getInt32(52, true),
      streamNameCount: view.getInt32(54, true),
      payloadExtensionSystems: view.getInt32(56, true),
      streamNames: [],
      // ToDo
      streamPropertiesObject: null
    };
  }
}
ExtendedStreamPropertiesObjectState.guid = GUID.ExtendedStreamPropertiesObject;
class MetadataObjectState extends State {
  constructor(header) {
    super(header);
  }
  get(uint8Array, off) {
    const tags = [];
    const view = new DataView(uint8Array.buffer, off);
    const descriptionRecordsCount = view.getUint16(0, true);
    let pos = 2;
    for (let i = 0; i < descriptionRecordsCount; i += 1) {
      pos += 4;
      const nameLen = view.getUint16(pos, true);
      pos += 2;
      const dataType = view.getUint16(pos, true);
      pos += 2;
      const dataLen = view.getUint32(pos, true);
      pos += 4;
      const name = AsfUtil.parseUnicodeAttr(uint8Array.slice(off + pos, off + pos + nameLen));
      pos += nameLen;
      const data = uint8Array.slice(off + pos, off + pos + dataLen);
      pos += dataLen;
      this.postProcessTag(tags, name, dataType, data);
    }
    return tags;
  }
}
MetadataObjectState.guid = GUID.MetadataObject;
class MetadataLibraryObjectState extends MetadataObjectState {
  constructor(header) {
    super(header);
  }
}
MetadataLibraryObjectState.guid = GUID.MetadataLibraryObject;
class WmPictureToken {
  static fromBase64(base64str) {
    return this.fromBuffer(base64ToUint8Array(base64str));
  }
  static fromBuffer(buffer) {
    const pic = new WmPictureToken(buffer.length);
    return pic.get(buffer, 0);
  }
  constructor(len) {
    this.len = len;
  }
  get(buffer, offset) {
    const view = new DataView(buffer.buffer, offset);
    const typeId = view.getUint8(0);
    const size = view.getInt32(1, true);
    let index = 5;
    while (view.getUint16(index) !== 0) {
      index += 2;
    }
    const format2 = new StringType(index - 5, "utf-16le").get(buffer, 5);
    while (view.getUint16(index) !== 0) {
      index += 2;
    }
    const description = new StringType(index - 5, "utf-16le").get(buffer, 5);
    return {
      type: AttachedPictureType[typeId],
      format: format2,
      description,
      size,
      data: buffer.slice(index + 4)
    };
  }
}
const debug$l = initDebug("music-metadata:parser:ASF");
const headerType = "asf";
class AsfParser extends BasicParser {
  async parse() {
    const header = await this.tokenizer.readToken(TopLevelHeaderObjectToken);
    if (!header.objectId.equals(GUID.HeaderObject)) {
      throw new Error("expected asf header; but was not found; got: " + header.objectId.str);
    }
    try {
      await this.parseObjectHeader(header.numberOfHeaderObjects);
    } catch (err) {
      debug$l("Error while parsing ASF: %s", err);
    }
  }
  async parseObjectHeader(numberOfObjectHeaders) {
    let tags;
    do {
      const header = await this.tokenizer.readToken(HeaderObjectToken);
      debug$l("header GUID=%s", header.objectId.str);
      switch (header.objectId.str) {
        case FilePropertiesObject.guid.str:
          const fpo = await this.tokenizer.readToken(new FilePropertiesObject(header));
          this.metadata.setFormat("duration", Number(fpo.playDuration / BigInt(1e3)) / 1e4 - Number(fpo.preroll) / 1e3);
          this.metadata.setFormat("bitrate", fpo.maximumBitrate);
          break;
        case StreamPropertiesObject.guid.str:
          const spo = await this.tokenizer.readToken(new StreamPropertiesObject(header));
          this.metadata.setFormat("container", "ASF/" + spo.streamType);
          break;
        case HeaderExtensionObject.guid.str:
          const extHeader = await this.tokenizer.readToken(new HeaderExtensionObject());
          await this.parseExtensionObject(extHeader.extensionDataSize);
          break;
        case ContentDescriptionObjectState.guid.str:
          tags = await this.tokenizer.readToken(new ContentDescriptionObjectState(header));
          await this.addTags(tags);
          break;
        case ExtendedContentDescriptionObjectState.guid.str:
          tags = await this.tokenizer.readToken(new ExtendedContentDescriptionObjectState(header));
          await this.addTags(tags);
          break;
        case GUID.CodecListObject.str:
          const codecs = await readCodecEntries(this.tokenizer);
          codecs.forEach((codec) => {
            this.metadata.addStreamInfo({
              type: codec.type.videoCodec ? TrackType.video : TrackType.audio,
              codecName: codec.codecName
            });
          });
          const audioCodecs = codecs.filter((codec) => codec.type.audioCodec).map((codec) => codec.codecName).join("/");
          this.metadata.setFormat("codec", audioCodecs);
          break;
        case GUID.StreamBitratePropertiesObject.str:
          await this.tokenizer.ignore(header.objectSize - HeaderObjectToken.len);
          break;
        case GUID.PaddingObject.str:
          debug$l("Padding: %s bytes", header.objectSize - HeaderObjectToken.len);
          await this.tokenizer.ignore(header.objectSize - HeaderObjectToken.len);
          break;
        default:
          this.metadata.addWarning("Ignore ASF-Object-GUID: " + header.objectId.str);
          debug$l("Ignore ASF-Object-GUID: %s", header.objectId.str);
          await this.tokenizer.readToken(new IgnoreObjectState(header));
      }
    } while (--numberOfObjectHeaders);
  }
  async addTags(tags) {
    await Promise.all(tags.map(({ id, value }) => this.metadata.addTag(headerType, id, value)));
  }
  async parseExtensionObject(extensionSize) {
    do {
      const header = await this.tokenizer.readToken(HeaderObjectToken);
      const remaining = header.objectSize - HeaderObjectToken.len;
      switch (header.objectId.str) {
        case ExtendedStreamPropertiesObjectState.guid.str:
          await this.tokenizer.readToken(new ExtendedStreamPropertiesObjectState(header));
          break;
        case MetadataObjectState.guid.str:
          const moTags = await this.tokenizer.readToken(new MetadataObjectState(header));
          await this.addTags(moTags);
          break;
        case MetadataLibraryObjectState.guid.str:
          const mlTags = await this.tokenizer.readToken(new MetadataLibraryObjectState(header));
          await this.addTags(mlTags);
          break;
        case GUID.PaddingObject.str:
          await this.tokenizer.ignore(remaining);
          break;
        case GUID.CompatibilityObject.str:
          this.tokenizer.ignore(remaining);
          break;
        case GUID.ASF_Index_Placeholder_Object.str:
          await this.tokenizer.ignore(remaining);
          break;
        default:
          this.metadata.addWarning("Ignore ASF-Object-GUID: " + header.objectId.str);
          await this.tokenizer.readToken(new IgnoreObjectState(header));
          break;
      }
      extensionSize -= header.objectSize;
    } while (extensionSize > 0);
  }
}
class VorbisPictureToken {
  static fromBase64(base64str) {
    return this.fromBuffer(Uint8Array.from(atob(base64str), (c) => c.charCodeAt(0)));
  }
  static fromBuffer(buffer) {
    const pic = new VorbisPictureToken(buffer.length);
    return pic.get(buffer, 0);
  }
  constructor(len) {
    this.len = len;
  }
  get(buffer, offset) {
    const type = AttachedPictureType[UINT32_BE.get(buffer, offset)];
    const mimeLen = UINT32_BE.get(buffer, offset += 4);
    const format2 = new StringType(mimeLen, "utf-8").get(buffer, offset += 4);
    const descLen = UINT32_BE.get(buffer, offset += mimeLen);
    const description = new StringType(descLen, "utf-8").get(buffer, offset += 4);
    const width = UINT32_BE.get(buffer, offset += descLen);
    const height = UINT32_BE.get(buffer, offset += 4);
    const colour_depth = UINT32_BE.get(buffer, offset += 4);
    const indexed_color = UINT32_BE.get(buffer, offset += 4);
    const picDataLen = UINT32_BE.get(buffer, offset += 4);
    const data = Uint8Array.from(buffer.slice(offset += 4, offset + picDataLen));
    return {
      type,
      format: format2,
      description,
      width,
      height,
      colour_depth,
      indexed_color,
      data
    };
  }
}
const CommonHeader = {
  len: 7,
  get: (buf, off) => {
    return {
      packetType: UINT8.get(buf, off),
      vorbis: new StringType(6, "ascii").get(buf, off + 1)
    };
  }
};
const IdentificationHeader$1 = {
  len: 23,
  get: (uint8Array, off) => {
    return {
      version: UINT32_LE.get(uint8Array, off + 0),
      channelMode: UINT8.get(uint8Array, off + 4),
      sampleRate: UINT32_LE.get(uint8Array, off + 5),
      bitrateMax: UINT32_LE.get(uint8Array, off + 9),
      bitrateNominal: UINT32_LE.get(uint8Array, off + 13),
      bitrateMin: UINT32_LE.get(uint8Array, off + 17)
    };
  }
};
const debug$k = initDebug("music-metadata:parser:ID3");
class AbstractID3Parser extends BasicParser {
  constructor() {
    super(...arguments);
    this.id3parser = new ID3v2Parser();
  }
  static async startsWithID3v2Header(tokenizer) {
    return (await tokenizer.peekToken(ID3v2Header)).fileIdentifier === "ID3";
  }
  async parse() {
    try {
      await this.parseID3v2();
    } catch (err) {
      if (err instanceof EndOfStreamError) {
        debug$k(`End-of-stream`);
      } else {
        throw err;
      }
    }
  }
  finalize() {
    return;
  }
  async parseID3v2() {
    await this.tryReadId3v2Headers();
    debug$k("End of ID3v2 header, go to MPEG-parser: pos=%s", this.tokenizer.position);
    await this.postId3v2Parse();
    if (this.options.skipPostHeaders && this.metadata.hasAny()) {
      this.finalize();
    } else {
      const id3v1parser = new ID3v1Parser();
      await id3v1parser.init(this.metadata, this.tokenizer, this.options).parse();
      this.finalize();
    }
  }
  async tryReadId3v2Headers() {
    const id3Header = await this.tokenizer.peekToken(ID3v2Header);
    if (id3Header.fileIdentifier === "ID3") {
      debug$k("Found ID3v2 header, pos=%s", this.tokenizer.position);
      await this.id3parser.parse(this.metadata, this.tokenizer, this.options);
      return this.tryReadId3v2Headers();
    }
  }
}
class VorbisDecoder {
  constructor(data, offset) {
    this.data = data;
    this.offset = offset;
  }
  readInt32() {
    const value = UINT32_LE.get(this.data, this.offset);
    this.offset += 4;
    return value;
  }
  readStringUtf8() {
    const len = this.readInt32();
    const value = new TextDecoder("utf-8").decode(this.data.subarray(this.offset, this.offset + len));
    this.offset += len;
    return value;
  }
  parseUserComment() {
    const offset0 = this.offset;
    const v = this.readStringUtf8();
    const idx = v.indexOf("=");
    return {
      key: v.slice(0, idx).toUpperCase(),
      value: v.slice(idx + 1),
      len: this.offset - offset0
    };
  }
}
const debug$j = initDebug("music-metadata:parser:ogg:vorbis1");
class VorbisParser {
  constructor(metadata, options) {
    this.metadata = metadata;
    this.options = options;
    this.pageSegments = [];
  }
  /**
   * Vorbis 1 parser
   * @param header Ogg Page Header
   * @param pageData Page data
   */
  async parsePage(header, pageData) {
    if (header.headerType.firstPage) {
      this.parseFirstPage(header, pageData);
    } else {
      if (header.headerType.continued) {
        if (this.pageSegments.length === 0) {
          throw new Error("Cannot continue on previous page");
        }
        this.pageSegments.push(pageData);
      }
      if (header.headerType.lastPage || !header.headerType.continued) {
        if (this.pageSegments.length > 0) {
          const fullPage = VorbisParser.mergeUint8Arrays(this.pageSegments);
          await this.parseFullPage(fullPage);
        }
        this.pageSegments = header.headerType.lastPage ? [] : [pageData];
      }
    }
    if (header.headerType.lastPage) {
      this.calculateDuration(header);
    }
  }
  static mergeUint8Arrays(arrays) {
    const totalSize = arrays.reduce((acc, e) => acc + e.length, 0);
    const merged = new Uint8Array(totalSize);
    arrays.forEach((array, i, _arrays) => {
      const offset = _arrays.slice(0, i).reduce((acc, e) => acc + e.length, 0);
      merged.set(array, offset);
    });
    return merged;
  }
  async flush() {
    await this.parseFullPage(VorbisParser.mergeUint8Arrays(this.pageSegments));
  }
  async parseUserComment(pageData, offset) {
    const decoder = new VorbisDecoder(pageData, offset);
    const tag = decoder.parseUserComment();
    await this.addTag(tag.key, tag.value);
    return tag.len;
  }
  async addTag(id, value) {
    if (id === "METADATA_BLOCK_PICTURE" && typeof value === "string") {
      if (this.options.skipCovers) {
        debug$j(`Ignore picture`);
        return;
      }
      value = VorbisPictureToken.fromBase64(value);
      debug$j(`Push picture: id=${id}, format=${value.format}`);
    } else {
      debug$j(`Push tag: id=${id}, value=${value}`);
    }
    await this.metadata.addTag("vorbis", id, value);
  }
  calculateDuration(header) {
    if (this.metadata.format.sampleRate && header.absoluteGranulePosition >= 0) {
      this.metadata.setFormat("numberOfSamples", header.absoluteGranulePosition);
      this.metadata.setFormat("duration", this.metadata.format.numberOfSamples / this.metadata.format.sampleRate);
    }
  }
  /**
   * Parse first Ogg/Vorbis page
   * @param header
   * @param pageData
   */
  parseFirstPage(header, pageData) {
    this.metadata.setFormat("codec", "Vorbis I");
    debug$j("Parse first page");
    const commonHeader = CommonHeader.get(pageData, 0);
    if (commonHeader.vorbis !== "vorbis")
      throw new Error("Metadata does not look like Vorbis");
    if (commonHeader.packetType === 1) {
      const idHeader = IdentificationHeader$1.get(pageData, CommonHeader.len);
      this.metadata.setFormat("sampleRate", idHeader.sampleRate);
      this.metadata.setFormat("bitrate", idHeader.bitrateNominal);
      this.metadata.setFormat("numberOfChannels", idHeader.channelMode);
      debug$j("sample-rate=%s[hz], bitrate=%s[b/s], channel-mode=%s", idHeader.sampleRate, idHeader.bitrateNominal, idHeader.channelMode);
    } else
      throw new Error("First Ogg page should be type 1: the identification header");
  }
  async parseFullPage(pageData) {
    const commonHeader = CommonHeader.get(pageData, 0);
    debug$j("Parse full page: type=%s, byteLength=%s", commonHeader.packetType, pageData.byteLength);
    switch (commonHeader.packetType) {
      case 3:
        return this.parseUserCommentList(pageData, CommonHeader.len);
    }
  }
  /**
   * Ref: https://xiph.org/vorbis/doc/Vorbis_I_spec.html#x1-840005.2
   */
  async parseUserCommentList(pageData, offset) {
    const strLen = UINT32_LE.get(pageData, offset);
    offset += 4;
    offset += strLen;
    let userCommentListLength = UINT32_LE.get(pageData, offset);
    offset += 4;
    while (userCommentListLength-- > 0) {
      offset += await this.parseUserComment(pageData, offset);
    }
  }
}
const debug$i = initDebug("music-metadata:parser:FLAC");
var BlockType;
(function(BlockType2) {
  BlockType2[BlockType2["STREAMINFO"] = 0] = "STREAMINFO";
  BlockType2[BlockType2["PADDING"] = 1] = "PADDING";
  BlockType2[BlockType2["APPLICATION"] = 2] = "APPLICATION";
  BlockType2[BlockType2["SEEKTABLE"] = 3] = "SEEKTABLE";
  BlockType2[BlockType2["VORBIS_COMMENT"] = 4] = "VORBIS_COMMENT";
  BlockType2[BlockType2["CUESHEET"] = 5] = "CUESHEET";
  BlockType2[BlockType2["PICTURE"] = 6] = "PICTURE";
})(BlockType || (BlockType = {}));
class FlacParser extends AbstractID3Parser {
  constructor() {
    super(...arguments);
    this.padding = 0;
  }
  /**
   * Initialize parser with output (metadata), input (tokenizer) & parsing options (options).
   * @param {INativeMetadataCollector} metadata Output
   * @param {ITokenizer} tokenizer Input
   * @param {IOptions} options Parsing options
   */
  init(metadata, tokenizer, options) {
    super.init(metadata, tokenizer, options);
    this.vorbisParser = new VorbisParser(metadata, options);
    return this;
  }
  async postId3v2Parse() {
    const fourCC = await this.tokenizer.readToken(FourCcToken);
    if (fourCC.toString() !== "fLaC") {
      throw new Error("Invalid FLAC preamble");
    }
    let blockHeader;
    do {
      blockHeader = await this.tokenizer.readToken(Metadata.BlockHeader);
      await this.parseDataBlock(blockHeader);
    } while (!blockHeader.lastBlock);
    if (this.tokenizer.fileInfo.size && this.metadata.format.duration) {
      const dataSize = this.tokenizer.fileInfo.size - this.tokenizer.position;
      this.metadata.setFormat("bitrate", 8 * dataSize / this.metadata.format.duration);
    }
  }
  async parseDataBlock(blockHeader) {
    debug$i(`blockHeader type=${blockHeader.type}, length=${blockHeader.length}`);
    switch (blockHeader.type) {
      case BlockType.STREAMINFO:
        return this.parseBlockStreamInfo(blockHeader.length);
      case BlockType.PADDING:
        this.padding += blockHeader.length;
        break;
      case BlockType.APPLICATION:
        break;
      case BlockType.SEEKTABLE:
        break;
      case BlockType.VORBIS_COMMENT:
        return this.parseComment(blockHeader.length);
      case BlockType.CUESHEET:
        break;
      case BlockType.PICTURE:
        await this.parsePicture(blockHeader.length);
        return;
      default:
        this.metadata.addWarning("Unknown block type: " + blockHeader.type);
    }
    return this.tokenizer.ignore(blockHeader.length).then();
  }
  /**
   * Parse STREAMINFO
   */
  async parseBlockStreamInfo(dataLen) {
    if (dataLen !== Metadata.BlockStreamInfo.len)
      throw new Error("Unexpected block-stream-info length");
    const streamInfo = await this.tokenizer.readToken(Metadata.BlockStreamInfo);
    this.metadata.setFormat("container", "FLAC");
    this.metadata.setFormat("codec", "FLAC");
    this.metadata.setFormat("lossless", true);
    this.metadata.setFormat("numberOfChannels", streamInfo.channels);
    this.metadata.setFormat("bitsPerSample", streamInfo.bitsPerSample);
    this.metadata.setFormat("sampleRate", streamInfo.sampleRate);
    if (streamInfo.totalSamples > 0) {
      this.metadata.setFormat("duration", streamInfo.totalSamples / streamInfo.sampleRate);
    }
  }
  /**
   * Parse VORBIS_COMMENT
   * Ref: https://www.xiph.org/vorbis/doc/Vorbis_I_spec.html#x1-640004.2.3
   */
  async parseComment(dataLen) {
    const data = await this.tokenizer.readToken(new Uint8ArrayType(dataLen));
    const decoder = new VorbisDecoder(data, 0);
    decoder.readStringUtf8();
    const commentListLength = decoder.readInt32();
    const tags = new Array(commentListLength);
    for (let i = 0; i < commentListLength; i++) {
      tags[i] = decoder.parseUserComment();
    }
    await Promise.all(tags.map((tag) => this.vorbisParser.addTag(tag.key, tag.value)));
  }
  async parsePicture(dataLen) {
    if (this.options.skipCovers) {
      return this.tokenizer.ignore(dataLen);
    } else {
      const picture = await this.tokenizer.readToken(new VorbisPictureToken(dataLen));
      this.vorbisParser.addTag("METADATA_BLOCK_PICTURE", picture);
    }
  }
}
class Metadata {
}
Metadata.BlockHeader = {
  len: 4,
  get: (buf, off) => {
    return {
      lastBlock: getBit(buf, off, 7),
      type: getBitAllignedNumber(buf, off, 1, 7),
      length: UINT24_BE.get(buf, off + 1)
    };
  }
};
Metadata.BlockStreamInfo = {
  len: 34,
  get: (buf, off) => {
    return {
      // The minimum block size (in samples) used in the stream.
      minimumBlockSize: UINT16_BE.get(buf, off),
      // The maximum block size (in samples) used in the stream.
      // (Minimum blocksize == maximum blocksize) implies a fixed-blocksize stream.
      maximumBlockSize: UINT16_BE.get(buf, off + 2) / 1e3,
      // The minimum frame size (in bytes) used in the stream.
      // May be 0 to imply the value is not known.
      minimumFrameSize: UINT24_BE.get(buf, off + 4),
      // The maximum frame size (in bytes) used in the stream.
      // May be 0 to imply the value is not known.
      maximumFrameSize: UINT24_BE.get(buf, off + 7),
      // Sample rate in Hz. Though 20 bits are available,
      // the maximum sample rate is limited by the structure of frame headers to 655350Hz.
      // Also, a value of 0 is invalid.
      sampleRate: UINT24_BE.get(buf, off + 10) >> 4,
      // probably slower: sampleRate: common.getBitAllignedNumber(buf, off + 10, 0, 20),
      // (number of channels)-1. FLAC supports from 1 to 8 channels
      channels: getBitAllignedNumber(buf, off + 12, 4, 3) + 1,
      // bits per sample)-1.
      // FLAC supports from 4 to 32 bits per sample. Currently the reference encoder and decoders only support up to 24 bits per sample.
      bitsPerSample: getBitAllignedNumber(buf, off + 12, 7, 5) + 1,
      // Total samples in stream.
      // 'Samples' means inter-channel sample, i.e. one second of 44.1Khz audio will have 44100 samples regardless of the number of channels.
      // A value of zero here means the number of total samples is unknown.
      totalSamples: getBitAllignedNumber(buf, off + 13, 4, 36),
      // the MD5 hash of the file (see notes for usage... it's a littly tricky)
      fileMD5: new Uint8ArrayType(16).get(buf, off + 18)
    };
  }
};
const debug$h = initDebug("music-metadata:parser:MP4:atom");
const Header$3 = {
  len: 8,
  get: (buf, off) => {
    const length = UINT32_BE.get(buf, off);
    if (length < 0)
      throw new Error("Invalid atom header length");
    return {
      length: BigInt(length),
      name: new StringType(4, "latin1").get(buf, off + 4)
    };
  },
  put: (buf, off, hdr) => {
    UINT32_BE.put(buf, off, Number(hdr.length));
    return FourCcToken.put(buf, off + 4, hdr.name);
  }
};
const ExtendedSize = UINT64_BE;
const ftyp = {
  len: 4,
  get: (buf, off) => {
    return {
      type: new StringType(4, "ascii").get(buf, off)
    };
  }
};
class FixedLengthAtom {
  /**
   *
   * @param {number} len Length as specified in the size field
   * @param {number} expLen Total length of sum of specified fields in the standard
   * @param atomId Atom ID
   */
  constructor(len, expLen, atomId) {
    this.len = len;
    if (len < expLen) {
      throw new Error(`Atom ${atomId} expected to be ${expLen}, but specifies ${len} bytes long.`);
    } else if (len > expLen) {
      debug$h(`Warning: atom ${atomId} expected to be ${expLen}, but was actually ${len} bytes long.`);
    }
  }
}
const SecondsSinceMacEpoch = {
  len: 4,
  get: (buf, off) => {
    const secondsSinceUnixEpoch = UINT32_BE.get(buf, off) - 2082844800;
    return new Date(secondsSinceUnixEpoch * 1e3);
  }
};
class MdhdAtom extends FixedLengthAtom {
  constructor(len) {
    super(len, 24, "mdhd");
    this.len = len;
  }
  get(buf, off) {
    return {
      version: UINT8.get(buf, off + 0),
      flags: UINT24_BE.get(buf, off + 1),
      creationTime: SecondsSinceMacEpoch.get(buf, off + 4),
      modificationTime: SecondsSinceMacEpoch.get(buf, off + 8),
      timeScale: UINT32_BE.get(buf, off + 12),
      duration: UINT32_BE.get(buf, off + 16),
      language: UINT16_BE.get(buf, off + 20),
      quality: UINT16_BE.get(buf, off + 22)
    };
  }
}
class MvhdAtom extends FixedLengthAtom {
  constructor(len) {
    super(len, 100, "mvhd");
    this.len = len;
  }
  get(buf, off) {
    return {
      version: UINT8.get(buf, off),
      flags: UINT24_BE.get(buf, off + 1),
      creationTime: SecondsSinceMacEpoch.get(buf, off + 4),
      modificationTime: SecondsSinceMacEpoch.get(buf, off + 8),
      timeScale: UINT32_BE.get(buf, off + 12),
      duration: UINT32_BE.get(buf, off + 16),
      preferredRate: UINT32_BE.get(buf, off + 20),
      preferredVolume: UINT16_BE.get(buf, off + 24),
      // ignore reserver: 10 bytes
      // ignore matrix structure: 36 bytes
      previewTime: UINT32_BE.get(buf, off + 72),
      previewDuration: UINT32_BE.get(buf, off + 76),
      posterTime: UINT32_BE.get(buf, off + 80),
      selectionTime: UINT32_BE.get(buf, off + 84),
      selectionDuration: UINT32_BE.get(buf, off + 88),
      currentTime: UINT32_BE.get(buf, off + 92),
      nextTrackID: UINT32_BE.get(buf, off + 96)
    };
  }
}
class DataAtom {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    return {
      type: {
        set: UINT8.get(buf, off + 0),
        type: UINT24_BE.get(buf, off + 1)
      },
      locale: UINT24_BE.get(buf, off + 4),
      value: new Uint8ArrayType(this.len - 8).get(buf, off + 8)
    };
  }
}
class NameAtom {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    return {
      version: UINT8.get(buf, off),
      flags: UINT24_BE.get(buf, off + 1),
      name: new StringType(this.len - 4, "utf-8").get(buf, off + 4)
    };
  }
}
class TrackHeaderAtom {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    return {
      version: UINT8.get(buf, off),
      flags: UINT24_BE.get(buf, off + 1),
      creationTime: SecondsSinceMacEpoch.get(buf, off + 4),
      modificationTime: SecondsSinceMacEpoch.get(buf, off + 8),
      trackId: UINT32_BE.get(buf, off + 12),
      // reserved 4 bytes
      duration: UINT32_BE.get(buf, off + 20),
      layer: UINT16_BE.get(buf, off + 24),
      alternateGroup: UINT16_BE.get(buf, off + 26),
      volume: UINT16_BE.get(buf, off + 28)
      // ToDo: fixed point
      // ToDo: add remaining fields
    };
  }
}
const stsdHeader = {
  len: 8,
  get: (buf, off) => {
    return {
      version: UINT8.get(buf, off),
      flags: UINT24_BE.get(buf, off + 1),
      numberOfEntries: UINT32_BE.get(buf, off + 4)
    };
  }
};
class SampleDescriptionTable {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    return {
      dataFormat: FourCcToken.get(buf, off),
      dataReferenceIndex: UINT16_BE.get(buf, off + 10),
      description: new Uint8ArrayType(this.len - 12).get(buf, off + 12)
    };
  }
}
class StsdAtom {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    const header = stsdHeader.get(buf, off);
    off += stsdHeader.len;
    const table = [];
    for (let n = 0; n < header.numberOfEntries; ++n) {
      const size = UINT32_BE.get(buf, off);
      off += UINT32_BE.len;
      table.push(new SampleDescriptionTable(size).get(buf, off));
      off += size;
    }
    return {
      header,
      table
    };
  }
}
const SoundSampleDescriptionVersion = {
  len: 8,
  get(buf, off) {
    return {
      version: INT16_BE.get(buf, off),
      revision: INT16_BE.get(buf, off + 2),
      vendor: INT32_BE.get(buf, off + 4)
    };
  }
};
const SoundSampleDescriptionV0 = {
  len: 12,
  get(buf, off) {
    return {
      numAudioChannels: INT16_BE.get(buf, off + 0),
      sampleSize: INT16_BE.get(buf, off + 2),
      compressionId: INT16_BE.get(buf, off + 4),
      packetSize: INT16_BE.get(buf, off + 6),
      sampleRate: UINT16_BE.get(buf, off + 8) + UINT16_BE.get(buf, off + 10) / 1e4
    };
  }
};
class SimpleTableAtom {
  constructor(len, token) {
    this.len = len;
    this.token = token;
  }
  get(buf, off) {
    const nrOfEntries = INT32_BE.get(buf, off + 4);
    return {
      version: INT8.get(buf, off + 0),
      flags: INT24_BE.get(buf, off + 1),
      numberOfEntries: nrOfEntries,
      entries: readTokenTable(buf, this.token, off + 8, this.len - 8, nrOfEntries)
    };
  }
}
const TimeToSampleToken = {
  len: 8,
  get(buf, off) {
    return {
      count: INT32_BE.get(buf, off + 0),
      duration: INT32_BE.get(buf, off + 4)
    };
  }
};
class SttsAtom extends SimpleTableAtom {
  constructor(len) {
    super(len, TimeToSampleToken);
    this.len = len;
  }
}
const SampleToChunkToken = {
  len: 12,
  get(buf, off) {
    return {
      firstChunk: INT32_BE.get(buf, off),
      samplesPerChunk: INT32_BE.get(buf, off + 4),
      sampleDescriptionId: INT32_BE.get(buf, off + 8)
    };
  }
};
class StscAtom extends SimpleTableAtom {
  constructor(len) {
    super(len, SampleToChunkToken);
    this.len = len;
  }
}
class StszAtom {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    const nrOfEntries = INT32_BE.get(buf, off + 8);
    return {
      version: INT8.get(buf, off),
      flags: INT24_BE.get(buf, off + 1),
      sampleSize: INT32_BE.get(buf, off + 4),
      numberOfEntries: nrOfEntries,
      entries: readTokenTable(buf, INT32_BE, off + 12, this.len - 12, nrOfEntries)
    };
  }
}
class StcoAtom extends SimpleTableAtom {
  constructor(len) {
    super(len, INT32_BE);
    this.len = len;
  }
}
class ChapterText {
  constructor(len) {
    this.len = len;
  }
  get(buf, off) {
    const titleLen = INT16_BE.get(buf, off + 0);
    const str = new StringType(titleLen, "utf-8");
    return str.get(buf, off + 2);
  }
}
function readTokenTable(buf, token, off, remainingLen, numberOfEntries) {
  debug$h(`remainingLen=${remainingLen}, numberOfEntries=${numberOfEntries} * token-len=${token.len}`);
  if (remainingLen === 0)
    return [];
  if (remainingLen !== numberOfEntries * token.len)
    throw new Error("mismatch number-of-entries with remaining atom-length");
  const entries = [];
  for (let n = 0; n < numberOfEntries; ++n) {
    entries.push(token.get(buf, off));
    off += token.len;
  }
  return entries;
}
const debug$g = initDebug("music-metadata:parser:MP4:Atom");
class Atom {
  static async readAtom(tokenizer, dataHandler, parent, remaining) {
    const offset = tokenizer.position;
    const header = await tokenizer.readToken(Header$3);
    const extended = header.length === BigInt(1);
    if (extended) {
      header.length = await tokenizer.readToken(ExtendedSize);
    }
    const atomBean = new Atom(header, header.length === BigInt(1), parent);
    const payloadLength = atomBean.getPayloadLength(remaining);
    debug$g(`parse atom name=${atomBean.atomPath}, extended=${atomBean.extended}, offset=${offset}, len=${atomBean.header.length}`);
    await atomBean.readData(tokenizer, dataHandler, payloadLength);
    return atomBean;
  }
  constructor(header, extended, parent) {
    this.header = header;
    this.extended = extended;
    this.parent = parent;
    this.children = [];
    this.atomPath = (this.parent ? this.parent.atomPath + "." : "") + this.header.name;
  }
  getHeaderLength() {
    return this.extended ? 16 : 8;
  }
  getPayloadLength(remaining) {
    return (this.header.length === BigInt(0) ? remaining : Number(this.header.length)) - this.getHeaderLength();
  }
  async readAtoms(tokenizer, dataHandler, size) {
    while (size > 0) {
      const atomBean = await Atom.readAtom(tokenizer, dataHandler, this, size);
      this.children.push(atomBean);
      size -= atomBean.header.length === BigInt(0) ? size : Number(atomBean.header.length);
    }
  }
  async readData(tokenizer, dataHandler, remaining) {
    switch (this.header.name) {
      case "moov":
      case "udta":
      case "trak":
      case "mdia":
      case "minf":
      case "stbl":
      case "<id>":
      case "ilst":
      case "tref":
        return this.readAtoms(tokenizer, dataHandler, this.getPayloadLength(remaining));
      case "meta":
        const peekHeader = await tokenizer.peekToken(Header$3);
        const paddingLength = peekHeader.name === "hdlr" ? 0 : 4;
        await tokenizer.ignore(paddingLength);
        return this.readAtoms(tokenizer, dataHandler, this.getPayloadLength(remaining) - paddingLength);
      case "mdhd":
      case "mvhd":
      case "tkhd":
      case "stsz":
      case "mdat":
      default:
        return dataHandler(this, remaining);
    }
  }
}
const debug$f = initDebug("music-metadata:parser:MP4");
const tagFormat = "iTunes";
const encoderDict = {
  raw: {
    lossy: false,
    format: "raw"
  },
  MAC3: {
    lossy: true,
    format: "MACE 3:1"
  },
  MAC6: {
    lossy: true,
    format: "MACE 6:1"
  },
  ima4: {
    lossy: true,
    format: "IMA 4:1"
  },
  ulaw: {
    lossy: true,
    format: "uLaw 2:1"
  },
  alaw: {
    lossy: true,
    format: "uLaw 2:1"
  },
  Qclp: {
    lossy: true,
    format: "QUALCOMM PureVoice"
  },
  ".mp3": {
    lossy: true,
    format: "MPEG-1 layer 3"
  },
  alac: {
    lossy: false,
    format: "ALAC"
  },
  "ac-3": {
    lossy: true,
    format: "AC-3"
  },
  mp4a: {
    lossy: true,
    format: "MPEG-4/AAC"
  },
  mp4s: {
    lossy: true,
    format: "MP4S"
  },
  // Closed Captioning Media, https://developer.apple.com/library/archive/documentation/QuickTime/QTFF/QTFFChap3/qtff3.html#//apple_ref/doc/uid/TP40000939-CH205-SW87
  c608: {
    lossy: true,
    format: "CEA-608"
  },
  c708: {
    lossy: true,
    format: "CEA-708"
  }
};
function distinct(value, index, self) {
  return self.indexOf(value) === index;
}
class MP4Parser extends BasicParser {
  constructor() {
    super(...arguments);
    this.atomParsers = {
      /**
       * Parse movie header (mvhd) atom
       * Ref: https://developer.apple.com/library/archive/documentation/QuickTime/QTFF/QTFFChap2/qtff2.html#//apple_ref/doc/uid/TP40000939-CH204-56313
       */
      mvhd: async (len) => {
        const mvhd = await this.tokenizer.readToken(new MvhdAtom(len));
        this.metadata.setFormat("creationTime", mvhd.creationTime);
        this.metadata.setFormat("modificationTime", mvhd.modificationTime);
      },
      /**
       * Parse media header (mdhd) atom
       * Ref: https://developer.apple.com/library/archive/documentation/QuickTime/QTFF/QTFFChap2/qtff2.html#//apple_ref/doc/uid/TP40000939-CH204-25615
       */
      mdhd: async (len) => {
        const mdhd_data = await this.tokenizer.readToken(new MdhdAtom(len));
        const td = this.getTrackDescription();
        td.creationTime = mdhd_data.creationTime;
        td.modificationTime = mdhd_data.modificationTime;
        td.timeScale = mdhd_data.timeScale;
        td.duration = mdhd_data.duration;
      },
      chap: async (len) => {
        const td = this.getTrackDescription();
        const trackIds = [];
        while (len >= UINT32_BE.len) {
          trackIds.push(await this.tokenizer.readNumber(UINT32_BE));
          len -= UINT32_BE.len;
        }
        td.chapterList = trackIds;
      },
      tkhd: async (len) => {
        const track = await this.tokenizer.readToken(new TrackHeaderAtom(len));
        this.tracks.push(track);
      },
      /**
       * Parse mdat atom.
       * Will scan for chapters
       */
      mdat: async (len) => {
        this.audioLengthInBytes = len;
        this.calculateBitRate();
        if (this.options.includeChapters) {
          const trackWithChapters = this.tracks.filter((track) => track.chapterList);
          if (trackWithChapters.length === 1) {
            const chapterTrackIds = trackWithChapters[0].chapterList;
            const chapterTracks = this.tracks.filter((track) => chapterTrackIds.indexOf(track.trackId) !== -1);
            if (chapterTracks.length === 1) {
              return this.parseChapterTrack(chapterTracks[0], trackWithChapters[0], len);
            }
          }
        }
        await this.tokenizer.ignore(len);
      },
      ftyp: async (len) => {
        const types = [];
        while (len > 0) {
          const ftype = await this.tokenizer.readToken(ftyp);
          len -= ftyp.len;
          const value = ftype.type.replace(/\W/g, "");
          if (value.length > 0) {
            types.push(value);
          }
        }
        debug$f(`ftyp: ${types.join("/")}`);
        const x = types.filter(distinct).join("/");
        this.metadata.setFormat("container", x);
      },
      /**
       * Parse sample description atom
       */
      stsd: async (len) => {
        const stsd = await this.tokenizer.readToken(new StsdAtom(len));
        const trackDescription = this.getTrackDescription();
        trackDescription.soundSampleDescription = stsd.table.map((dfEntry) => this.parseSoundSampleDescription(dfEntry));
      },
      /**
       * sample-to-Chunk Atoms
       */
      stsc: async (len) => {
        const stsc = await this.tokenizer.readToken(new StscAtom(len));
        this.getTrackDescription().sampleToChunkTable = stsc.entries;
      },
      /**
       * time-to-sample table
       */
      stts: async (len) => {
        const stts = await this.tokenizer.readToken(new SttsAtom(len));
        this.getTrackDescription().timeToSampleTable = stts.entries;
      },
      /**
       * Parse sample-sizes atom ('stsz')
       */
      stsz: async (len) => {
        const stsz = await this.tokenizer.readToken(new StszAtom(len));
        const td = this.getTrackDescription();
        td.sampleSize = stsz.sampleSize;
        td.sampleSizeTable = stsz.entries;
      },
      /**
       * Parse chunk-offset atom ('stco')
       */
      stco: async (len) => {
        const stco = await this.tokenizer.readToken(new StcoAtom(len));
        this.getTrackDescription().chunkOffsetTable = stco.entries;
      },
      date: async (len) => {
        const date = await this.tokenizer.readToken(new StringType(len, "utf-8"));
        await this.addTag("date", date);
      }
    };
  }
  static read_BE_Integer(array, signed) {
    const integerType = (signed ? "INT" : "UINT") + array.length * 8 + (array.length > 1 ? "_BE" : "");
    const token = Token[integerType];
    if (!token) {
      throw new Error('Token for integer type not found: "' + integerType + '"');
    }
    return Number(token.get(array, 0));
  }
  async parse() {
    this.tracks = [];
    let remainingFileSize = this.tokenizer.fileInfo.size;
    while (!this.tokenizer.fileInfo.size || remainingFileSize > 0) {
      try {
        const token = await this.tokenizer.peekToken(Header$3);
        if (token.name === "\0\0\0\0") {
          const errMsg = `Error at offset=${this.tokenizer.position}: box.id=0`;
          debug$f(errMsg);
          this.addWarning(errMsg);
          break;
        }
      } catch (error) {
        const errMsg = `Error at offset=${this.tokenizer.position}: ${error.message}`;
        debug$f(errMsg);
        this.addWarning(errMsg);
        break;
      }
      const rootAtom = await Atom.readAtom(this.tokenizer, (atom, remaining) => this.handleAtom(atom, remaining), null, remainingFileSize);
      remainingFileSize -= rootAtom.header.length === BigInt(0) ? remainingFileSize : Number(rootAtom.header.length);
    }
    const formatList = [];
    this.tracks.forEach((track) => {
      const trackFormats = [];
      track.soundSampleDescription.forEach((ssd) => {
        const streamInfo = {};
        const encoderInfo = encoderDict[ssd.dataFormat];
        if (encoderInfo) {
          trackFormats.push(encoderInfo.format);
          streamInfo.codecName = encoderInfo.format;
        } else {
          streamInfo.codecName = `<${ssd.dataFormat}>`;
        }
        if (ssd.description) {
          const { description } = ssd;
          if (description.sampleRate > 0) {
            streamInfo.type = TrackType.audio;
            streamInfo.audio = {
              samplingFrequency: description.sampleRate,
              bitDepth: description.sampleSize,
              channels: description.numAudioChannels
            };
          }
        }
        this.metadata.addStreamInfo(streamInfo);
      });
      if (trackFormats.length >= 1) {
        formatList.push(trackFormats.join("/"));
      }
    });
    if (formatList.length > 0) {
      this.metadata.setFormat("codec", formatList.filter(distinct).join("+"));
    }
    const audioTracks = this.tracks.filter((track) => {
      return track.soundSampleDescription.length >= 1 && track.soundSampleDescription[0].description && track.soundSampleDescription[0].description.numAudioChannels > 0;
    });
    if (audioTracks.length >= 1) {
      const audioTrack = audioTracks[0];
      if (audioTrack.timeScale > 0) {
        const duration = audioTrack.duration / audioTrack.timeScale;
        this.metadata.setFormat("duration", duration);
      }
      const ssd = audioTrack.soundSampleDescription[0];
      if (ssd.description) {
        this.metadata.setFormat("sampleRate", ssd.description.sampleRate);
        this.metadata.setFormat("bitsPerSample", ssd.description.sampleSize);
        this.metadata.setFormat("numberOfChannels", ssd.description.numAudioChannels);
        if (audioTrack.timeScale === 0 && audioTrack.timeToSampleTable.length > 0) {
          const totalSampleSize = audioTrack.timeToSampleTable.map((ttstEntry) => ttstEntry.count * ttstEntry.duration).reduce((total, sampleSize) => total + sampleSize);
          const duration = totalSampleSize / ssd.description.sampleRate;
          this.metadata.setFormat("duration", duration);
        }
      }
      const encoderInfo = encoderDict[ssd.dataFormat];
      if (encoderInfo) {
        this.metadata.setFormat("lossless", !encoderInfo.lossy);
      }
      this.calculateBitRate();
    }
  }
  async handleAtom(atom, remaining) {
    if (atom.parent) {
      switch (atom.parent.header.name) {
        case "ilst":
        case "<id>":
          return this.parseMetadataItemData(atom);
      }
    }
    if (this.atomParsers[atom.header.name]) {
      return this.atomParsers[atom.header.name](remaining);
    } else {
      debug$f(`No parser for atom path=${atom.atomPath}, payload-len=${remaining}, ignoring atom`);
      await this.tokenizer.ignore(remaining);
    }
  }
  getTrackDescription() {
    return this.tracks[this.tracks.length - 1];
  }
  calculateBitRate() {
    if (this.audioLengthInBytes && this.metadata.format.duration) {
      this.metadata.setFormat("bitrate", 8 * this.audioLengthInBytes / this.metadata.format.duration);
    }
  }
  async addTag(id, value) {
    await this.metadata.addTag(tagFormat, id, value);
  }
  addWarning(message) {
    debug$f("Warning: " + message);
    this.metadata.addWarning(message);
  }
  /**
   * Parse data of Meta-item-list-atom (item of 'ilst' atom)
   * @param metaAtom
   * Ref: https://developer.apple.com/library/content/documentation/QuickTime/QTFF/Metadata/Metadata.html#//apple_ref/doc/uid/TP40000939-CH1-SW8
   */
  parseMetadataItemData(metaAtom) {
    let tagKey = metaAtom.header.name;
    return metaAtom.readAtoms(this.tokenizer, async (child, remaining) => {
      const payLoadLength = child.getPayloadLength(remaining);
      switch (child.header.name) {
        case "data":
          return this.parseValueAtom(tagKey, child);
        case "name":
        case "mean":
        case "rate":
          const name = await this.tokenizer.readToken(new NameAtom(payLoadLength));
          tagKey += ":" + name.name;
          break;
        default:
          const uint8Array = await this.tokenizer.readToken(new Uint8ArrayType(payLoadLength));
          this.addWarning("Unsupported meta-item: " + tagKey + "[" + child.header.name + "] => value=" + uint8ArrayToHex(uint8Array) + " ascii=" + uint8ArrayToString(uint8Array, "ascii"));
      }
    }, metaAtom.getPayloadLength(0));
  }
  async parseValueAtom(tagKey, metaAtom) {
    const dataAtom = await this.tokenizer.readToken(new DataAtom(Number(metaAtom.header.length) - Header$3.len));
    if (dataAtom.type.set !== 0) {
      throw new Error("Unsupported type-set != 0: " + dataAtom.type.set);
    }
    switch (dataAtom.type.type) {
      case 0:
        switch (tagKey) {
          case "trkn":
          case "disk":
            const num = UINT8.get(dataAtom.value, 3);
            const of = UINT8.get(dataAtom.value, 5);
            await this.addTag(tagKey, num + "/" + of);
            break;
          case "gnre":
            const genreInt = UINT8.get(dataAtom.value, 1);
            const genreStr = Genres[genreInt - 1];
            await this.addTag(tagKey, genreStr);
            break;
          case "rate":
            const rate = new TextDecoder("ascii").decode(dataAtom.value);
            await this.addTag(tagKey, rate);
            break;
          default:
            debug$f("unknown proprietary value type for: " + metaAtom.atomPath);
        }
        break;
      case 1:
      case 18:
        await this.addTag(tagKey, new TextDecoder("utf-8").decode(dataAtom.value));
        break;
      case 13:
        if (this.options.skipCovers)
          break;
        await this.addTag(tagKey, {
          format: "image/jpeg",
          data: Uint8Array.from(dataAtom.value)
        });
        break;
      case 14:
        if (this.options.skipCovers)
          break;
        await this.addTag(tagKey, {
          format: "image/png",
          data: Uint8Array.from(dataAtom.value)
        });
        break;
      case 21:
        await this.addTag(tagKey, MP4Parser.read_BE_Integer(dataAtom.value, true));
        break;
      case 22:
        await this.addTag(tagKey, MP4Parser.read_BE_Integer(dataAtom.value, false));
        break;
      case 65:
        await this.addTag(tagKey, UINT8.get(dataAtom.value, 0));
        break;
      case 66:
        await this.addTag(tagKey, UINT16_BE.get(dataAtom.value, 0));
        break;
      case 67:
        await this.addTag(tagKey, UINT32_BE.get(dataAtom.value, 0));
        break;
      default:
        this.addWarning(`atom key=${tagKey}, has unknown well-known-type (data-type): ${dataAtom.type.type}`);
    }
  }
  /**
   * @param sampleDescription
   * Ref: https://developer.apple.com/library/archive/documentation/QuickTime/QTFF/QTFFChap3/qtff3.html#//apple_ref/doc/uid/TP40000939-CH205-128916
   */
  parseSoundSampleDescription(sampleDescription) {
    const ssd = {
      dataFormat: sampleDescription.dataFormat,
      dataReferenceIndex: sampleDescription.dataReferenceIndex
    };
    let offset = 0;
    const version = SoundSampleDescriptionVersion.get(sampleDescription.description, offset);
    offset += SoundSampleDescriptionVersion.len;
    if (version.version === 0 || version.version === 1) {
      ssd.description = SoundSampleDescriptionV0.get(sampleDescription.description, offset);
    } else {
      debug$f(`Warning: sound-sample-description ${version} not implemented`);
    }
    return ssd;
  }
  async parseChapterTrack(chapterTrack, track, len) {
    if (!chapterTrack.sampleSize) {
      if (chapterTrack.chunkOffsetTable.length !== chapterTrack.sampleSizeTable.length)
        throw new Error("Expected equal chunk-offset-table & sample-size-table length.");
    }
    const chapters = [];
    for (let i = 0; i < chapterTrack.chunkOffsetTable.length && len > 0; ++i) {
      const chunkOffset = chapterTrack.chunkOffsetTable[i];
      const nextChunkLen = chunkOffset - this.tokenizer.position;
      const sampleSize = chapterTrack.sampleSize > 0 ? chapterTrack.sampleSize : chapterTrack.sampleSizeTable[i];
      len -= nextChunkLen + sampleSize;
      if (len < 0)
        throw new Error("Chapter chunk exceeding token length");
      await this.tokenizer.ignore(nextChunkLen);
      const title = await this.tokenizer.readToken(new ChapterText(sampleSize));
      debug$f(`Chapter ${i + 1}: ${title}`);
      const chapter = {
        title,
        sampleOffset: this.findSampleOffset(track, this.tokenizer.position)
      };
      debug$f(`Chapter title=${chapter.title}, offset=${chapter.sampleOffset}/${this.tracks[0].duration}`);
      chapters.push(chapter);
    }
    this.metadata.setFormat("chapters", chapters);
    await this.tokenizer.ignore(len);
  }
  findSampleOffset(track, chapterOffset) {
    let totalDuration = 0;
    track.timeToSampleTable.forEach((e) => {
      totalDuration += e.count * e.duration;
    });
    debug$f(`Total duration=${totalDuration}`);
    let chunkIndex = 0;
    while (chunkIndex < track.chunkOffsetTable.length && track.chunkOffsetTable[chunkIndex] < chapterOffset) {
      ++chunkIndex;
    }
    return this.getChunkDuration(chunkIndex + 1, track);
  }
  getChunkDuration(chunkId, track) {
    let ttsi = 0;
    let ttsc = track.timeToSampleTable[ttsi].count;
    let ttsd = track.timeToSampleTable[ttsi].duration;
    let curChunkId = 1;
    let samplesPerChunk = this.getSamplesPerChunk(curChunkId, track.sampleToChunkTable);
    let totalDuration = 0;
    while (curChunkId < chunkId) {
      const nrOfSamples = Math.min(ttsc, samplesPerChunk);
      totalDuration += nrOfSamples * ttsd;
      ttsc -= nrOfSamples;
      samplesPerChunk -= nrOfSamples;
      if (samplesPerChunk === 0) {
        ++curChunkId;
        samplesPerChunk = this.getSamplesPerChunk(curChunkId, track.sampleToChunkTable);
      } else {
        ++ttsi;
        ttsc = track.timeToSampleTable[ttsi].count;
        ttsd = track.timeToSampleTable[ttsi].duration;
      }
    }
    return totalDuration;
  }
  getSamplesPerChunk(chunkId, stcTable) {
    for (let i = 0; i < stcTable.length - 1; ++i) {
      if (chunkId >= stcTable[i].firstChunk && chunkId < stcTable[i + 1].firstChunk) {
        return stcTable[i].samplesPerChunk;
      }
    }
    return stcTable[stcTable.length - 1].samplesPerChunk;
  }
}
var NameCode;
(function(NameCode2) {
  NameCode2[NameCode2["not_set"] = 0] = "not_set";
  NameCode2[NameCode2["radio"] = 1] = "radio";
  NameCode2[NameCode2["audiophile"] = 2] = "audiophile";
})(NameCode || (NameCode = {}));
var ReplayGainOriginator;
(function(ReplayGainOriginator2) {
  ReplayGainOriginator2[ReplayGainOriginator2["unspecified"] = 0] = "unspecified";
  ReplayGainOriginator2[ReplayGainOriginator2["engineer"] = 1] = "engineer";
  ReplayGainOriginator2[ReplayGainOriginator2["user"] = 2] = "user";
  ReplayGainOriginator2[ReplayGainOriginator2["automatic"] = 3] = "automatic";
  ReplayGainOriginator2[ReplayGainOriginator2["rms_average"] = 4] = "rms_average";
})(ReplayGainOriginator || (ReplayGainOriginator = {}));
const ReplayGain = {
  len: 2,
  get: (buf, off) => {
    const gain_type = getBitAllignedNumber(buf, off, 0, 3);
    const sign = getBitAllignedNumber(buf, off, 6, 1);
    const gain_adj = getBitAllignedNumber(buf, off, 7, 9) / 10;
    if (gain_type > 0) {
      return {
        type: getBitAllignedNumber(buf, off, 0, 3),
        origin: getBitAllignedNumber(buf, off, 3, 3),
        adjustment: sign ? -gain_adj : gain_adj
      };
    }
    return void 0;
  }
};
const ExtendedLameHeader = {
  len: 27,
  get: (buf, off) => {
    const track_peak = UINT32_BE.get(buf, off + 2);
    return {
      revision: getBitAllignedNumber(buf, off, 0, 4),
      vbr_method: getBitAllignedNumber(buf, off, 4, 4),
      lowpass_filter: 100 * UINT8.get(buf, off + 1),
      track_peak: track_peak === 0 ? void 0 : track_peak / Math.pow(2, 23),
      track_gain: ReplayGain.get(buf, 6),
      album_gain: ReplayGain.get(buf, 8),
      music_length: UINT32_BE.get(buf, off + 20),
      music_crc: UINT8.get(buf, off + 24),
      header_crc: UINT16_BE.get(buf, off + 24)
    };
  }
};
const InfoTagHeaderTag = new StringType(4, "ascii");
const LameEncoderVersion = new StringType(6, "ascii");
const XingHeaderFlags = {
  len: 4,
  get: (buf, off) => {
    return {
      frames: isBitSet$1(buf, off, 31),
      bytes: isBitSet$1(buf, off, 30),
      toc: isBitSet$1(buf, off, 29),
      vbrScale: isBitSet$1(buf, off, 28)
    };
  }
};
async function readXingHeader(tokenizer) {
  const flags = await tokenizer.readToken(XingHeaderFlags);
  const xingInfoTag = {};
  if (flags.frames) {
    xingInfoTag.numFrames = await tokenizer.readToken(UINT32_BE);
  }
  if (flags.bytes) {
    xingInfoTag.streamSize = await tokenizer.readToken(UINT32_BE);
  }
  if (flags.toc) {
    xingInfoTag.toc = new Uint8Array(100);
    await tokenizer.readBuffer(xingInfoTag.toc);
  }
  if (flags.vbrScale) {
    xingInfoTag.vbrScale = await tokenizer.readToken(UINT32_BE);
  }
  const lameTag = await tokenizer.peekToken(new StringType(4, "ascii"));
  if (lameTag === "LAME") {
    await tokenizer.ignore(4);
    xingInfoTag.lame = {
      version: await tokenizer.readToken(new StringType(5, "ascii"))
    };
    const match = xingInfoTag.lame.version.match(/\d+.\d+/g);
    if (match) {
      const majorMinorVersion = xingInfoTag.lame.version.match(/\d+.\d+/g)[0];
      const version = majorMinorVersion.split(".").map((n) => parseInt(n, 10));
      if (version[0] >= 3 && version[1] >= 90) {
        xingInfoTag.lame.extended = await tokenizer.readToken(ExtendedLameHeader);
      }
    }
  }
  return xingInfoTag;
}
const debug$e = initDebug("music-metadata:parser:mpeg");
const maxPeekLen = 1024;
const MPEG4 = {
  /**
   * Audio Object Types
   */
  AudioObjectTypes: [
    "AAC Main",
    "AAC LC",
    // Low Complexity
    "AAC SSR",
    // Scalable Sample Rate
    "AAC LTP"
    // Long Term Prediction
  ],
  /**
   * Sampling Frequencies
   * https://wiki.multimedia.cx/index.php/MPEG-4_Audio#Sampling_Frequencies
   */
  SamplingFrequencies: [
    96e3,
    88200,
    64e3,
    48e3,
    44100,
    32e3,
    24e3,
    22050,
    16e3,
    12e3,
    11025,
    8e3,
    7350,
    void 0,
    void 0,
    -1
  ]
  /**
   * Channel Configurations
   */
};
const MPEG4_ChannelConfigurations = [
  void 0,
  ["front-center"],
  ["front-left", "front-right"],
  ["front-center", "front-left", "front-right"],
  ["front-center", "front-left", "front-right", "back-center"],
  ["front-center", "front-left", "front-right", "back-left", "back-right"],
  ["front-center", "front-left", "front-right", "back-left", "back-right", "LFE-channel"],
  ["front-center", "front-left", "front-right", "side-left", "side-right", "back-left", "back-right", "LFE-channel"]
];
class MpegFrameHeader {
  constructor(buf, off) {
    this.versionIndex = getBitAllignedNumber(buf, off + 1, 3, 2);
    this.layer = MpegFrameHeader.LayerDescription[getBitAllignedNumber(buf, off + 1, 5, 2)];
    if (this.versionIndex > 1 && this.layer === 0) {
      this.parseAdtsHeader(buf, off);
    } else {
      this.parseMpegHeader(buf, off);
    }
    this.isProtectedByCRC = !isBitSet$1(buf, off + 1, 7);
  }
  calcDuration(numFrames) {
    return numFrames * this.calcSamplesPerFrame() / this.samplingRate;
  }
  calcSamplesPerFrame() {
    return MpegFrameHeader.samplesInFrameTable[this.version === 1 ? 0 : 1][this.layer];
  }
  calculateSideInfoLength() {
    if (this.layer !== 3)
      return 2;
    if (this.channelModeIndex === 3) {
      if (this.version === 1) {
        return 17;
      } else if (this.version === 2 || this.version === 2.5) {
        return 9;
      }
    } else {
      if (this.version === 1) {
        return 32;
      } else if (this.version === 2 || this.version === 2.5) {
        return 17;
      }
    }
  }
  calcSlotSize() {
    return [null, 4, 1, 1][this.layer];
  }
  parseMpegHeader(buf, off) {
    this.container = "MPEG";
    this.bitrateIndex = getBitAllignedNumber(buf, off + 2, 0, 4);
    this.sampRateFreqIndex = getBitAllignedNumber(buf, off + 2, 4, 2);
    this.padding = isBitSet$1(buf, off + 2, 6);
    this.privateBit = isBitSet$1(buf, off + 2, 7);
    this.channelModeIndex = getBitAllignedNumber(buf, off + 3, 0, 2);
    this.modeExtension = getBitAllignedNumber(buf, off + 3, 2, 2);
    this.isCopyrighted = isBitSet$1(buf, off + 3, 4);
    this.isOriginalMedia = isBitSet$1(buf, off + 3, 5);
    this.emphasis = getBitAllignedNumber(buf, off + 3, 7, 2);
    this.version = MpegFrameHeader.VersionID[this.versionIndex];
    this.channelMode = MpegFrameHeader.ChannelMode[this.channelModeIndex];
    this.codec = `MPEG ${this.version} Layer ${this.layer}`;
    const bitrateInKbps = this.calcBitrate();
    if (!bitrateInKbps) {
      throw new Error("Cannot determine bit-rate");
    }
    this.bitrate = bitrateInKbps * 1e3;
    this.samplingRate = this.calcSamplingRate();
    if (this.samplingRate == null) {
      throw new Error("Cannot determine sampling-rate");
    }
  }
  parseAdtsHeader(buf, off) {
    debug$e(`layer=0 => ADTS`);
    this.version = this.versionIndex === 2 ? 4 : 2;
    this.container = "ADTS/MPEG-" + this.version;
    const profileIndex = getBitAllignedNumber(buf, off + 2, 0, 2);
    this.codec = "AAC";
    this.codecProfile = MPEG4.AudioObjectTypes[profileIndex];
    debug$e(`MPEG-4 audio-codec=${this.codec}`);
    const samplingFrequencyIndex = getBitAllignedNumber(buf, off + 2, 2, 4);
    this.samplingRate = MPEG4.SamplingFrequencies[samplingFrequencyIndex];
    debug$e(`sampling-rate=${this.samplingRate}`);
    const channelIndex = getBitAllignedNumber(buf, off + 2, 7, 3);
    this.mp4ChannelConfig = MPEG4_ChannelConfigurations[channelIndex];
    debug$e(`channel-config=${this.mp4ChannelConfig.join("+")}`);
    this.frameLength = getBitAllignedNumber(buf, off + 3, 6, 2) << 11;
  }
  calcBitrate() {
    if (this.bitrateIndex === 0 || // free
    this.bitrateIndex === 15) {
      return;
    }
    const codecIndex = `${Math.floor(this.version)}${this.layer}`;
    return MpegFrameHeader.bitrate_index[this.bitrateIndex][codecIndex];
  }
  calcSamplingRate() {
    if (this.sampRateFreqIndex === 3)
      return null;
    return MpegFrameHeader.sampling_rate_freq_index[this.version][this.sampRateFreqIndex];
  }
}
MpegFrameHeader.SyncByte1 = 255;
MpegFrameHeader.SyncByte2 = 224;
MpegFrameHeader.VersionID = [2.5, null, 2, 1];
MpegFrameHeader.LayerDescription = [0, 3, 2, 1];
MpegFrameHeader.ChannelMode = ["stereo", "joint_stereo", "dual_channel", "mono"];
MpegFrameHeader.bitrate_index = {
  1: { 11: 32, 12: 32, 13: 32, 21: 32, 22: 8, 23: 8 },
  2: { 11: 64, 12: 48, 13: 40, 21: 48, 22: 16, 23: 16 },
  3: { 11: 96, 12: 56, 13: 48, 21: 56, 22: 24, 23: 24 },
  4: { 11: 128, 12: 64, 13: 56, 21: 64, 22: 32, 23: 32 },
  5: { 11: 160, 12: 80, 13: 64, 21: 80, 22: 40, 23: 40 },
  6: { 11: 192, 12: 96, 13: 80, 21: 96, 22: 48, 23: 48 },
  7: { 11: 224, 12: 112, 13: 96, 21: 112, 22: 56, 23: 56 },
  8: { 11: 256, 12: 128, 13: 112, 21: 128, 22: 64, 23: 64 },
  9: { 11: 288, 12: 160, 13: 128, 21: 144, 22: 80, 23: 80 },
  10: { 11: 320, 12: 192, 13: 160, 21: 160, 22: 96, 23: 96 },
  11: { 11: 352, 12: 224, 13: 192, 21: 176, 22: 112, 23: 112 },
  12: { 11: 384, 12: 256, 13: 224, 21: 192, 22: 128, 23: 128 },
  13: { 11: 416, 12: 320, 13: 256, 21: 224, 22: 144, 23: 144 },
  14: { 11: 448, 12: 384, 13: 320, 21: 256, 22: 160, 23: 160 }
};
MpegFrameHeader.sampling_rate_freq_index = {
  1: { 0: 44100, 1: 48e3, 2: 32e3 },
  2: { 0: 22050, 1: 24e3, 2: 16e3 },
  2.5: { 0: 11025, 1: 12e3, 2: 8e3 }
};
MpegFrameHeader.samplesInFrameTable = [
  /* Layer   I    II   III */
  [0, 384, 1152, 1152],
  // MPEG-1
  [0, 384, 1152, 576]
  // MPEG-2(.5
];
const FrameHeader = {
  len: 4,
  get: (buf, off) => {
    return new MpegFrameHeader(buf, off);
  }
};
function getVbrCodecProfile(vbrScale) {
  return "V" + Math.floor((100 - vbrScale) / 10);
}
class MpegParser extends AbstractID3Parser {
  constructor() {
    super(...arguments);
    this.frameCount = 0;
    this.syncFrameCount = -1;
    this.countSkipFrameData = 0;
    this.totalDataLength = 0;
    this.bitrates = [];
    this.calculateEofDuration = false;
    this.buf_frame_header = new Uint8Array(4);
    this.syncPeek = {
      buf: new Uint8Array(maxPeekLen),
      len: 0
    };
  }
  /**
   * Called after ID3 headers have been parsed
   */
  async postId3v2Parse() {
    this.metadata.setFormat("lossless", false);
    try {
      let quit = false;
      while (!quit) {
        await this.sync();
        quit = await this.parseCommonMpegHeader();
      }
    } catch (err) {
      if (err instanceof EndOfStreamError) {
        debug$e(`End-of-stream`);
        if (this.calculateEofDuration) {
          const numberOfSamples = this.frameCount * this.samplesPerFrame;
          this.metadata.setFormat("numberOfSamples", numberOfSamples);
          const duration = numberOfSamples / this.metadata.format.sampleRate;
          debug$e(`Calculate duration at EOF: ${duration} sec.`, duration);
          this.metadata.setFormat("duration", duration);
        }
      } else {
        throw err;
      }
    }
  }
  /**
   * Called after file has been fully parsed, this allows, if present, to exclude the ID3v1.1 header length
   */
  finalize() {
    const format2 = this.metadata.format;
    const hasID3v1 = this.metadata.native.hasOwnProperty("ID3v1");
    if (format2.duration && this.tokenizer.fileInfo.size) {
      const mpegSize = this.tokenizer.fileInfo.size - this.mpegOffset - (hasID3v1 ? 128 : 0);
      if (format2.codecProfile && format2.codecProfile[0] === "V") {
        this.metadata.setFormat("bitrate", mpegSize * 8 / format2.duration);
      }
    } else if (this.tokenizer.fileInfo.size && format2.codecProfile === "CBR") {
      const mpegSize = this.tokenizer.fileInfo.size - this.mpegOffset - (hasID3v1 ? 128 : 0);
      const numberOfSamples = Math.round(mpegSize / this.frame_size) * this.samplesPerFrame;
      this.metadata.setFormat("numberOfSamples", numberOfSamples);
      const duration = numberOfSamples / format2.sampleRate;
      debug$e("Calculate CBR duration based on file size: %s", duration);
      this.metadata.setFormat("duration", duration);
    }
  }
  async sync() {
    let gotFirstSync = false;
    while (true) {
      let bo = 0;
      this.syncPeek.len = await this.tokenizer.peekBuffer(this.syncPeek.buf, { length: maxPeekLen, mayBeLess: true });
      if (this.syncPeek.len <= 163) {
        throw new EndOfStreamError();
      }
      while (true) {
        if (gotFirstSync && (this.syncPeek.buf[bo] & 224) === 224) {
          this.buf_frame_header[0] = MpegFrameHeader.SyncByte1;
          this.buf_frame_header[1] = this.syncPeek.buf[bo];
          await this.tokenizer.ignore(bo);
          debug$e(`Sync at offset=${this.tokenizer.position - 1}, frameCount=${this.frameCount}`);
          if (this.syncFrameCount === this.frameCount) {
            debug$e(`Re-synced MPEG stream, frameCount=${this.frameCount}`);
            this.frameCount = 0;
            this.frame_size = 0;
          }
          this.syncFrameCount = this.frameCount;
          return;
        } else {
          gotFirstSync = false;
          bo = this.syncPeek.buf.indexOf(MpegFrameHeader.SyncByte1, bo);
          if (bo === -1) {
            if (this.syncPeek.len < this.syncPeek.buf.length) {
              throw new EndOfStreamError();
            }
            await this.tokenizer.ignore(this.syncPeek.len);
            break;
          } else {
            ++bo;
            gotFirstSync = true;
          }
        }
      }
    }
  }
  /**
   * Combined ADTS & MPEG (MP2 & MP3) header handling
   * @return {Promise<boolean>} true if parser should quit
   */
  async parseCommonMpegHeader() {
    if (this.frameCount === 0) {
      this.mpegOffset = this.tokenizer.position - 1;
    }
    await this.tokenizer.peekBuffer(this.buf_frame_header, { offset: 1, length: 3 });
    let header;
    try {
      header = FrameHeader.get(this.buf_frame_header, 0);
    } catch (err) {
      await this.tokenizer.ignore(1);
      this.metadata.addWarning("Parse error: " + err.message);
      return false;
    }
    await this.tokenizer.ignore(3);
    this.metadata.setFormat("container", header.container);
    this.metadata.setFormat("codec", header.codec);
    this.metadata.setFormat("lossless", false);
    this.metadata.setFormat("sampleRate", header.samplingRate);
    this.frameCount++;
    return header.version >= 2 && header.layer === 0 ? this.parseAdts(header) : this.parseAudioFrameHeader(header);
  }
  /**
   * @return {Promise<boolean>} true if parser should quit
   */
  async parseAudioFrameHeader(header) {
    this.metadata.setFormat("numberOfChannels", header.channelMode === "mono" ? 1 : 2);
    this.metadata.setFormat("bitrate", header.bitrate);
    if (this.frameCount < 20 * 1e4) {
      debug$e("offset=%s MP%s bitrate=%s sample-rate=%s", this.tokenizer.position - 4, header.layer, header.bitrate, header.samplingRate);
    }
    const slot_size = header.calcSlotSize();
    if (slot_size === null) {
      throw new Error("invalid slot_size");
    }
    const samples_per_frame = header.calcSamplesPerFrame();
    debug$e(`samples_per_frame=${samples_per_frame}`);
    const bps = samples_per_frame / 8;
    const fsize = bps * header.bitrate / header.samplingRate + (header.padding ? slot_size : 0);
    this.frame_size = Math.floor(fsize);
    this.audioFrameHeader = header;
    this.bitrates.push(header.bitrate);
    if (this.frameCount === 1) {
      this.offset = FrameHeader.len;
      await this.skipSideInformation();
      return false;
    }
    if (this.frameCount === 3) {
      if (this.areAllSame(this.bitrates)) {
        this.samplesPerFrame = samples_per_frame;
        this.metadata.setFormat("codecProfile", "CBR");
        if (this.tokenizer.fileInfo.size)
          return true;
      } else if (this.metadata.format.duration) {
        return true;
      }
      if (!this.options.duration) {
        return true;
      }
    }
    if (this.options.duration && this.frameCount === 4) {
      this.samplesPerFrame = samples_per_frame;
      this.calculateEofDuration = true;
    }
    this.offset = 4;
    if (header.isProtectedByCRC) {
      await this.parseCrc();
      return false;
    } else {
      await this.skipSideInformation();
      return false;
    }
  }
  async parseAdts(header) {
    const buf = new Uint8Array(3);
    await this.tokenizer.readBuffer(buf);
    header.frameLength += getBitAllignedNumber(buf, 0, 0, 11);
    this.totalDataLength += header.frameLength;
    this.samplesPerFrame = 1024;
    const framesPerSec = header.samplingRate / this.samplesPerFrame;
    const bytesPerFrame = this.frameCount === 0 ? 0 : this.totalDataLength / this.frameCount;
    const bitrate = 8 * bytesPerFrame * framesPerSec + 0.5;
    this.metadata.setFormat("bitrate", bitrate);
    debug$e(`frame-count=${this.frameCount}, size=${header.frameLength} bytes, bit-rate=${bitrate}`);
    await this.tokenizer.ignore(header.frameLength > 7 ? header.frameLength - 7 : 1);
    if (this.frameCount === 3) {
      this.metadata.setFormat("codecProfile", header.codecProfile);
      if (header.mp4ChannelConfig) {
        this.metadata.setFormat("numberOfChannels", header.mp4ChannelConfig.length);
      }
      if (this.options.duration) {
        this.calculateEofDuration = true;
      } else {
        return true;
      }
    }
    return false;
  }
  async parseCrc() {
    this.crc = await this.tokenizer.readNumber(INT16_BE);
    this.offset += 2;
    return this.skipSideInformation();
  }
  async skipSideInformation() {
    const sideinfo_length = this.audioFrameHeader.calculateSideInfoLength();
    await this.tokenizer.readToken(new Uint8ArrayType(sideinfo_length));
    this.offset += sideinfo_length;
    await this.readXtraInfoHeader();
    return;
  }
  async readXtraInfoHeader() {
    const headerTag = await this.tokenizer.readToken(InfoTagHeaderTag);
    this.offset += InfoTagHeaderTag.len;
    switch (headerTag) {
      case "Info":
        this.metadata.setFormat("codecProfile", "CBR");
        return this.readXingInfoHeader();
      case "Xing":
        const infoTag = await this.readXingInfoHeader();
        const codecProfile = getVbrCodecProfile(infoTag.vbrScale);
        this.metadata.setFormat("codecProfile", codecProfile);
        return null;
      case "Xtra":
        break;
      case "LAME":
        const version = await this.tokenizer.readToken(LameEncoderVersion);
        if (this.frame_size >= this.offset + LameEncoderVersion.len) {
          this.offset += LameEncoderVersion.len;
          this.metadata.setFormat("tool", "LAME " + version);
          await this.skipFrameData(this.frame_size - this.offset);
          return null;
        } else {
          this.metadata.addWarning("Corrupt LAME header");
          break;
        }
    }
    const frameDataLeft = this.frame_size - this.offset;
    if (frameDataLeft < 0) {
      this.metadata.addWarning("Frame " + this.frameCount + "corrupt: negative frameDataLeft");
    } else {
      await this.skipFrameData(frameDataLeft);
    }
    return null;
  }
  /**
   * Ref: http://gabriel.mp3-tech.org/mp3infotag.html
   * @returns {Promise<string>}
   */
  async readXingInfoHeader() {
    const offset = this.tokenizer.position;
    const infoTag = await readXingHeader(this.tokenizer);
    this.offset += this.tokenizer.position - offset;
    if (infoTag.lame) {
      this.metadata.setFormat("tool", "LAME " + stripNulls(infoTag.lame.version));
      if (infoTag.lame.extended) {
        this.metadata.setFormat("trackPeakLevel", infoTag.lame.extended.track_peak);
        if (infoTag.lame.extended.track_gain) {
          this.metadata.setFormat("trackGain", infoTag.lame.extended.track_gain.adjustment);
        }
        if (infoTag.lame.extended.album_gain) {
          this.metadata.setFormat("albumGain", infoTag.lame.extended.album_gain.adjustment);
        }
        this.metadata.setFormat("duration", infoTag.lame.extended.music_length / 1e3);
      }
    }
    if (infoTag.streamSize) {
      const duration = this.audioFrameHeader.calcDuration(infoTag.numFrames);
      this.metadata.setFormat("duration", duration);
      debug$e("Get duration from Xing header: %s", this.metadata.format.duration);
      return infoTag;
    }
    const frameDataLeft = this.frame_size - this.offset;
    await this.skipFrameData(frameDataLeft);
    return infoTag;
  }
  async skipFrameData(frameDataLeft) {
    if (frameDataLeft < 0)
      throw new Error("frame-data-left cannot be negative");
    await this.tokenizer.ignore(frameDataLeft);
    this.countSkipFrameData += frameDataLeft;
  }
  areAllSame(array) {
    const first = array[0];
    return array.every((element) => {
      return element === first;
    });
  }
}
const debug$d = initDebug("music-metadata:parser:musepack:sv8");
const PacketKey = new StringType(2, "latin1");
const SH_part1 = {
  len: 5,
  get: (buf, off) => {
    return {
      crc: UINT32_LE.get(buf, off),
      streamVersion: UINT8.get(buf, off + 4)
    };
  }
};
const SH_part3 = {
  len: 2,
  get: (buf, off) => {
    return {
      sampleFrequency: [44100, 48e3, 37800, 32e3][getBitAllignedNumber(buf, off, 0, 3)],
      maxUsedBands: getBitAllignedNumber(buf, off, 3, 5),
      channelCount: getBitAllignedNumber(buf, off + 1, 0, 4) + 1,
      msUsed: isBitSet$1(buf, off + 1, 4),
      audioBlockFrames: getBitAllignedNumber(buf, off + 1, 5, 3)
    };
  }
};
class StreamReader {
  constructor(tokenizer) {
    this.tokenizer = tokenizer;
  }
  async readPacketHeader() {
    const key = await this.tokenizer.readToken(PacketKey);
    const size = await this.readVariableSizeField();
    return {
      key,
      payloadLength: size.value - 2 - size.len
    };
  }
  async readStreamHeader(size) {
    const streamHeader = {};
    debug$d(`Reading SH at offset=${this.tokenizer.position}`);
    const part1 = await this.tokenizer.readToken(SH_part1);
    size -= SH_part1.len;
    Object.assign(streamHeader, part1);
    debug$d(`SH.streamVersion = ${part1.streamVersion}`);
    const sampleCount = await this.readVariableSizeField();
    size -= sampleCount.len;
    streamHeader.sampleCount = sampleCount.value;
    const bs = await this.readVariableSizeField();
    size -= bs.len;
    streamHeader.beginningOfSilence = bs.value;
    const part3 = await this.tokenizer.readToken(SH_part3);
    size -= SH_part3.len;
    Object.assign(streamHeader, part3);
    await this.tokenizer.ignore(size);
    return streamHeader;
  }
  async readVariableSizeField(len = 1, hb = 0) {
    let n = await this.tokenizer.readNumber(UINT8);
    if ((n & 128) === 0) {
      return { len, value: hb + n };
    }
    n &= 127;
    n += hb;
    return this.readVariableSizeField(len + 1, n << 7);
  }
}
const debug$c = initDebug("music-metadata:parser:musepack");
class MpcSv8Parser extends BasicParser {
  constructor() {
    super(...arguments);
    this.audioLength = 0;
  }
  async parse() {
    const signature = await this.tokenizer.readToken(FourCcToken);
    if (signature !== "MPCK")
      throw new Error("Invalid Magic number");
    this.metadata.setFormat("container", "Musepack, SV8");
    return this.parsePacket();
  }
  async parsePacket() {
    const sv8reader = new StreamReader(this.tokenizer);
    do {
      const header = await sv8reader.readPacketHeader();
      debug$c(`packet-header key=${header.key}, payloadLength=${header.payloadLength}`);
      switch (header.key) {
        case "SH":
          const sh = await sv8reader.readStreamHeader(header.payloadLength);
          this.metadata.setFormat("numberOfSamples", sh.sampleCount);
          this.metadata.setFormat("sampleRate", sh.sampleFrequency);
          this.metadata.setFormat("duration", sh.sampleCount / sh.sampleFrequency);
          this.metadata.setFormat("numberOfChannels", sh.channelCount);
          break;
        case "AP":
          this.audioLength += header.payloadLength;
          await this.tokenizer.ignore(header.payloadLength);
          break;
        case "RG":
        case "EI":
        case "SO":
        case "ST":
        case "CT":
          await this.tokenizer.ignore(header.payloadLength);
          break;
        case "SE":
          this.metadata.setFormat("bitrate", this.audioLength * 8 / this.metadata.format.duration);
          return APEv2Parser.tryParseApeHeader(this.metadata, this.tokenizer, this.options);
        default:
          throw new Error(`Unexpected header: ${header.key}`);
      }
    } while (true);
  }
}
class BitReader {
  constructor(tokenizer) {
    this.tokenizer = tokenizer;
    this.pos = 0;
    this.dword = void 0;
  }
  /**
   *
   * @param bits 1..30 bits
   */
  async read(bits) {
    while (this.dword === void 0) {
      this.dword = await this.tokenizer.readToken(UINT32_LE);
    }
    let out = this.dword;
    this.pos += bits;
    if (this.pos < 32) {
      out >>>= 32 - this.pos;
      return out & (1 << bits) - 1;
    } else {
      this.pos -= 32;
      if (this.pos === 0) {
        this.dword = void 0;
        return out & (1 << bits) - 1;
      } else {
        this.dword = await this.tokenizer.readToken(UINT32_LE);
        if (this.pos) {
          out <<= this.pos;
          out |= this.dword >>> 32 - this.pos;
        }
        return out & (1 << bits) - 1;
      }
    }
  }
  async ignore(bits) {
    if (this.pos > 0) {
      const remaining = 32 - this.pos;
      this.dword = void 0;
      bits -= remaining;
      this.pos = 0;
    }
    const remainder = bits % 32;
    const numOfWords = (bits - remainder) / 32;
    await this.tokenizer.ignore(numOfWords * 4);
    return this.read(remainder);
  }
}
const Header$2 = {
  len: 6 * 4,
  get: (buf, off) => {
    const header = {
      // word 0
      signature: new TextDecoder("latin1").decode(buf.subarray(off, off + 3)),
      // versionIndex number * 1000 (3.81 = 3810) (remember that 4-byte alignment causes this to take 4-bytes)
      streamMinorVersion: getBitAllignedNumber(buf, off + 3, 0, 4),
      streamMajorVersion: getBitAllignedNumber(buf, off + 3, 4, 4),
      // word 1
      frameCount: UINT32_LE.get(buf, off + 4),
      // word 2
      maxLevel: UINT16_LE.get(buf, off + 8),
      sampleFrequency: [44100, 48e3, 37800, 32e3][getBitAllignedNumber(buf, off + 10, 0, 2)],
      link: getBitAllignedNumber(buf, off + 10, 2, 2),
      profile: getBitAllignedNumber(buf, off + 10, 4, 4),
      maxBand: getBitAllignedNumber(buf, off + 11, 0, 6),
      intensityStereo: isBitSet$1(buf, off + 11, 6),
      midSideStereo: isBitSet$1(buf, off + 11, 7),
      // word 3
      titlePeak: UINT16_LE.get(buf, off + 12),
      titleGain: UINT16_LE.get(buf, off + 14),
      // word 4
      albumPeak: UINT16_LE.get(buf, off + 16),
      albumGain: UINT16_LE.get(buf, off + 18),
      // word
      lastFrameLength: UINT32_LE.get(buf, off + 20) >>> 20 & 2047,
      trueGapless: isBitSet$1(buf, off + 23, 0)
    };
    header.lastFrameLength = header.trueGapless ? UINT32_LE.get(buf, 20) >>> 20 & 2047 : 0;
    return header;
  }
};
const debug$b = initDebug("music-metadata:parser:musepack");
class MpcSv7Parser extends BasicParser {
  constructor() {
    super(...arguments);
    this.audioLength = 0;
  }
  async parse() {
    const header = await this.tokenizer.readToken(Header$2);
    if (header.signature !== "MP+")
      throw new Error("Unexpected magic number");
    debug$b(`stream-version=${header.streamMajorVersion}.${header.streamMinorVersion}`);
    this.metadata.setFormat("container", "Musepack, SV7");
    this.metadata.setFormat("sampleRate", header.sampleFrequency);
    const numberOfSamples = 1152 * (header.frameCount - 1) + header.lastFrameLength;
    this.metadata.setFormat("numberOfSamples", numberOfSamples);
    this.duration = numberOfSamples / header.sampleFrequency;
    this.metadata.setFormat("duration", this.duration);
    this.bitreader = new BitReader(this.tokenizer);
    this.metadata.setFormat("numberOfChannels", header.midSideStereo || header.intensityStereo ? 2 : 1);
    const version = await this.bitreader.read(8);
    this.metadata.setFormat("codec", (version / 100).toFixed(2));
    await this.skipAudioData(header.frameCount);
    debug$b(`End of audio stream, switching to APEv2, offset=${this.tokenizer.position}`);
    return APEv2Parser.tryParseApeHeader(this.metadata, this.tokenizer, this.options);
  }
  async skipAudioData(frameCount) {
    while (frameCount-- > 0) {
      const frameLength = await this.bitreader.read(20);
      this.audioLength += 20 + frameLength;
      await this.bitreader.ignore(frameLength);
    }
    const lastFrameLength = await this.bitreader.read(11);
    this.audioLength += lastFrameLength;
    this.metadata.setFormat("bitrate", this.audioLength / this.duration);
  }
}
const debug$a = initDebug("music-metadata:parser:musepack");
class MusepackParser extends AbstractID3Parser {
  async postId3v2Parse() {
    const signature = await this.tokenizer.peekToken(new StringType(3, "latin1"));
    let mpcParser;
    switch (signature) {
      case "MP+": {
        debug$a("Musepack stream-version 7");
        mpcParser = new MpcSv7Parser();
        break;
      }
      case "MPC": {
        debug$a("Musepack stream-version 8");
        mpcParser = new MpcSv8Parser();
        break;
      }
      default: {
        throw new Error("Invalid Musepack signature prefix");
      }
    }
    mpcParser.init(this.metadata, this.tokenizer, this.options);
    return mpcParser.parse();
  }
}
class IdHeader {
  constructor(len) {
    this.len = len;
    if (len < 19) {
      throw new Error("ID-header-page 0 should be at least 19 bytes long");
    }
  }
  get(buf, off) {
    return {
      magicSignature: new StringType(8, "ascii").get(buf, off + 0),
      version: UINT8.get(buf, off + 8),
      channelCount: UINT8.get(buf, off + 9),
      preSkip: UINT16_LE.get(buf, off + 10),
      inputSampleRate: UINT32_LE.get(buf, off + 12),
      outputGain: UINT16_LE.get(buf, off + 16),
      channelMapping: UINT8.get(buf, off + 18)
    };
  }
}
class OpusParser extends VorbisParser {
  constructor(metadata, options, tokenizer) {
    super(metadata, options);
    this.tokenizer = tokenizer;
    this.lastPos = -1;
  }
  /**
   * Parse first Opus Ogg page
   * @param {IPageHeader} header
   * @param {Uint8Array} pageData
   */
  parseFirstPage(header, pageData) {
    this.metadata.setFormat("codec", "Opus");
    this.idHeader = new IdHeader(pageData.length).get(pageData, 0);
    if (this.idHeader.magicSignature !== "OpusHead")
      throw new Error("Illegal ogg/Opus magic-signature");
    this.metadata.setFormat("sampleRate", this.idHeader.inputSampleRate);
    this.metadata.setFormat("numberOfChannels", this.idHeader.channelCount);
  }
  async parseFullPage(pageData) {
    const magicSignature = new StringType(8, "ascii").get(pageData, 0);
    switch (magicSignature) {
      case "OpusTags":
        await this.parseUserCommentList(pageData, 8);
        this.lastPos = this.tokenizer.position - pageData.length;
        break;
    }
  }
  calculateDuration(header) {
    if (this.metadata.format.sampleRate && header.absoluteGranulePosition >= 0) {
      const pos_48bit = header.absoluteGranulePosition - this.idHeader.preSkip;
      this.metadata.setFormat("numberOfSamples", pos_48bit);
      this.metadata.setFormat("duration", pos_48bit / 48e3);
      if (this.lastPos !== -1 && this.tokenizer.fileInfo.size && this.metadata.format.duration) {
        const dataSize = this.tokenizer.fileInfo.size - this.lastPos;
        this.metadata.setFormat("bitrate", 8 * dataSize / this.metadata.format.duration);
      }
    }
  }
}
const Header$1 = {
  len: 80,
  get: (buf, off) => {
    return {
      speex: new StringType(8, "ascii").get(buf, off + 0),
      version: trimRightNull(new StringType(20, "ascii").get(buf, off + 8)),
      version_id: INT32_LE.get(buf, off + 28),
      header_size: INT32_LE.get(buf, off + 32),
      rate: INT32_LE.get(buf, off + 36),
      mode: INT32_LE.get(buf, off + 40),
      mode_bitstream_version: INT32_LE.get(buf, off + 44),
      nb_channels: INT32_LE.get(buf, off + 48),
      bitrate: INT32_LE.get(buf, off + 52),
      frame_size: INT32_LE.get(buf, off + 56),
      vbr: INT32_LE.get(buf, off + 60),
      frames_per_packet: INT32_LE.get(buf, off + 64),
      extra_headers: INT32_LE.get(buf, off + 68),
      reserved1: INT32_LE.get(buf, off + 72),
      reserved2: INT32_LE.get(buf, off + 76)
    };
  }
};
const debug$9 = initDebug("music-metadata:parser:ogg:speex");
class SpeexParser extends VorbisParser {
  constructor(metadata, options, tokenizer) {
    super(metadata, options);
    this.tokenizer = tokenizer;
  }
  /**
   * Parse first Speex Ogg page
   * @param {IPageHeader} header
   * @param {Uint8Array} pageData
   */
  parseFirstPage(header, pageData) {
    debug$9("First Ogg/Speex page");
    const speexHeader = Header$1.get(pageData, 0);
    this.metadata.setFormat("codec", `Speex ${speexHeader.version}`);
    this.metadata.setFormat("numberOfChannels", speexHeader.nb_channels);
    this.metadata.setFormat("sampleRate", speexHeader.rate);
    if (speexHeader.bitrate !== -1) {
      this.metadata.setFormat("bitrate", speexHeader.bitrate);
    }
  }
}
const IdentificationHeader = {
  len: 42,
  get: (buf, off) => {
    return {
      id: new StringType(7, "ascii").get(buf, off),
      vmaj: UINT8.get(buf, off + 7),
      vmin: UINT8.get(buf, off + 8),
      vrev: UINT8.get(buf, off + 9),
      vmbw: UINT16_BE.get(buf, off + 10),
      vmbh: UINT16_BE.get(buf, off + 17),
      nombr: UINT24_BE.get(buf, off + 37),
      nqual: UINT8.get(buf, off + 40)
    };
  }
};
const debug$8 = initDebug("music-metadata:parser:ogg:theora");
class TheoraParser {
  constructor(metadata, options, tokenizer) {
    this.metadata = metadata;
    this.tokenizer = tokenizer;
  }
  /**
   * Vorbis 1 parser
   * @param header Ogg Page Header
   * @param pageData Page data
   */
  async parsePage(header, pageData) {
    if (header.headerType.firstPage) {
      await this.parseFirstPage(header, pageData);
    }
  }
  async flush() {
    debug$8("flush");
  }
  calculateDuration(header) {
    debug$8("duration calculation not implemented");
  }
  /**
   * Parse first Theora Ogg page. the initial identification header packet
   * @param {IPageHeader} header
   * @param {Buffer} pageData
   */
  async parseFirstPage(header, pageData) {
    debug$8("First Ogg/Theora page");
    this.metadata.setFormat("codec", "Theora");
    const idHeader = IdentificationHeader.get(pageData, 0);
    this.metadata.setFormat("bitrate", idHeader.nombr);
  }
}
const debug$7 = initDebug("music-metadata:parser:ogg");
class SegmentTable {
  static sum(buf, off, len) {
    let s = 0;
    for (let i = off; i < off + len; ++i) {
      s += buf[i];
    }
    return s;
  }
  constructor(header) {
    this.len = header.page_segments;
  }
  get(buf, off) {
    return {
      totalPageSize: SegmentTable.sum(buf, off, this.len)
    };
  }
}
class OggParser extends BasicParser {
  /**
   * Parse page
   * @returns {Promise<void>}
   */
  async parse() {
    debug$7("pos=%s, parsePage()", this.tokenizer.position);
    try {
      let header;
      do {
        header = await this.tokenizer.readToken(OggParser.Header);
        if (header.capturePattern !== "OggS")
          throw new Error("Invalid Ogg capture pattern");
        this.metadata.setFormat("container", "Ogg");
        this.header = header;
        this.pageNumber = header.pageSequenceNo;
        debug$7("page#=%s, Ogg.id=%s", header.pageSequenceNo, header.capturePattern);
        const segmentTable = await this.tokenizer.readToken(new SegmentTable(header));
        debug$7("totalPageSize=%s", segmentTable.totalPageSize);
        const pageData = await this.tokenizer.readToken(new Uint8ArrayType(segmentTable.totalPageSize));
        debug$7("firstPage=%s, lastPage=%s, continued=%s", header.headerType.firstPage, header.headerType.lastPage, header.headerType.continued);
        if (header.headerType.firstPage) {
          const id = new TextDecoder("ascii").decode(pageData.subarray(0, 7));
          switch (id) {
            case "vorbis":
              debug$7("Set page consumer to Ogg/Vorbis");
              this.pageConsumer = new VorbisParser(this.metadata, this.options);
              break;
            case "OpusHea":
              debug$7("Set page consumer to Ogg/Opus");
              this.pageConsumer = new OpusParser(this.metadata, this.options, this.tokenizer);
              break;
            case "Speex  ":
              debug$7("Set page consumer to Ogg/Speex");
              this.pageConsumer = new SpeexParser(this.metadata, this.options, this.tokenizer);
              break;
            case "fishead":
            case "\0theora":
              debug$7("Set page consumer to Ogg/Theora");
              this.pageConsumer = new TheoraParser(this.metadata, this.options, this.tokenizer);
              break;
            default:
              throw new Error("gg audio-codec not recognized (id=" + id + ")");
          }
        }
        await this.pageConsumer.parsePage(header, pageData);
      } while (!header.headerType.lastPage);
    } catch (err) {
      if (err instanceof EndOfStreamError) {
        this.metadata.addWarning("Last OGG-page is not marked with last-page flag");
        debug$7(`End-of-stream`);
        this.metadata.addWarning("Last OGG-page is not marked with last-page flag");
        if (this.header) {
          this.pageConsumer.calculateDuration(this.header);
        }
      } else if (err.message.startsWith("FourCC")) {
        if (this.pageNumber > 0) {
          this.metadata.addWarning("Invalid FourCC ID, maybe last OGG-page is not marked with last-page flag");
          await this.pageConsumer.flush();
        }
      } else {
        throw err;
      }
    }
  }
}
OggParser.Header = {
  len: 27,
  get: (buf, off) => {
    return {
      capturePattern: FourCcToken.get(buf, off),
      version: UINT8.get(buf, off + 4),
      headerType: {
        continued: getBit(buf, off + 5, 0),
        firstPage: getBit(buf, off + 5, 1),
        lastPage: getBit(buf, off + 5, 2)
      },
      // packet_flag: Token.UINT8.get(buf, off + 5),
      absoluteGranulePosition: Number(UINT64_LE.get(buf, off + 6)),
      streamSerialNumber: UINT32_LE.get(buf, off + 14),
      pageSequenceNo: UINT32_LE.get(buf, off + 18),
      pageChecksum: UINT32_LE.get(buf, off + 22),
      page_segments: UINT8.get(buf, off + 26)
    };
  }
};
const Header = {
  len: 8,
  get: (buf, off) => {
    return {
      // Group-ID
      chunkID: new StringType(4, "latin1").get(buf, off),
      // Size
      chunkSize: UINT32_LE.get(buf, off + 4)
    };
  }
};
class ListInfoTagValue {
  constructor(tagHeader) {
    this.tagHeader = tagHeader;
    this.len = tagHeader.chunkSize;
    this.len += this.len & 1;
  }
  get(buf, off) {
    return new StringType(this.tagHeader.chunkSize, "ascii").get(buf, off);
  }
}
var WaveFormat;
(function(WaveFormat2) {
  WaveFormat2[WaveFormat2["PCM"] = 1] = "PCM";
  WaveFormat2[WaveFormat2["ADPCM"] = 2] = "ADPCM";
  WaveFormat2[WaveFormat2["IEEE_FLOAT"] = 3] = "IEEE_FLOAT";
  WaveFormat2[WaveFormat2["MPEG_ADTS_AAC"] = 5632] = "MPEG_ADTS_AAC";
  WaveFormat2[WaveFormat2["MPEG_LOAS"] = 5634] = "MPEG_LOAS";
  WaveFormat2[WaveFormat2["RAW_AAC1"] = 255] = "RAW_AAC1";
  WaveFormat2[WaveFormat2["DOLBY_AC3_SPDIF"] = 146] = "DOLBY_AC3_SPDIF";
  WaveFormat2[WaveFormat2["DVM"] = 8192] = "DVM";
  WaveFormat2[WaveFormat2["RAW_SPORT"] = 576] = "RAW_SPORT";
  WaveFormat2[WaveFormat2["ESST_AC3"] = 577] = "ESST_AC3";
  WaveFormat2[WaveFormat2["DRM"] = 9] = "DRM";
  WaveFormat2[WaveFormat2["DTS2"] = 8193] = "DTS2";
  WaveFormat2[WaveFormat2["MPEG"] = 80] = "MPEG";
})(WaveFormat || (WaveFormat = {}));
class Format {
  constructor(header) {
    if (header.chunkSize < 16)
      throw new Error("Invalid chunk size");
    this.len = header.chunkSize;
  }
  get(buf, off) {
    return {
      wFormatTag: UINT16_LE.get(buf, off),
      nChannels: UINT16_LE.get(buf, off + 2),
      nSamplesPerSec: UINT32_LE.get(buf, off + 4),
      nAvgBytesPerSec: UINT32_LE.get(buf, off + 8),
      nBlockAlign: UINT16_LE.get(buf, off + 12),
      wBitsPerSample: UINT16_LE.get(buf, off + 14)
    };
  }
}
class FactChunk {
  constructor(header) {
    if (header.chunkSize < 4) {
      throw new Error("Invalid fact chunk size.");
    }
    this.len = header.chunkSize;
  }
  get(buf, off) {
    return {
      dwSampleLength: UINT32_LE.get(buf, off)
    };
  }
}
const BroadcastAudioExtensionChunk = {
  len: 420,
  get: (uint8array, off) => {
    return {
      description: stripNulls(new StringType(256, "ascii").get(uint8array, off)).trim(),
      originator: stripNulls(new StringType(32, "ascii").get(uint8array, off + 256)).trim(),
      originatorReference: stripNulls(new StringType(32, "ascii").get(uint8array, off + 288)).trim(),
      originationDate: stripNulls(new StringType(10, "ascii").get(uint8array, off + 320)).trim(),
      originationTime: stripNulls(new StringType(8, "ascii").get(uint8array, off + 330)).trim(),
      timeReferenceLow: UINT32_LE.get(uint8array, off + 338),
      timeReferenceHigh: UINT32_LE.get(uint8array, off + 342),
      version: UINT16_LE.get(uint8array, off + 346),
      umid: new Uint8ArrayType(64).get(uint8array, off + 348),
      loudnessValue: UINT16_LE.get(uint8array, off + 412),
      maxTruePeakLevel: UINT16_LE.get(uint8array, off + 414),
      maxMomentaryLoudness: UINT16_LE.get(uint8array, off + 416),
      maxShortTermLoudness: UINT16_LE.get(uint8array, off + 418)
    };
  }
};
const debug$6 = initDebug("music-metadata:parser:RIFF");
class WaveParser extends BasicParser {
  async parse() {
    const riffHeader = await this.tokenizer.readToken(Header);
    debug$6(`pos=${this.tokenizer.position}, parse: chunkID=${riffHeader.chunkID}`);
    if (riffHeader.chunkID !== "RIFF")
      return;
    return this.parseRiffChunk(riffHeader.chunkSize).catch((err) => {
      if (!(err instanceof EndOfStreamError)) {
        throw err;
      }
    });
  }
  async parseRiffChunk(chunkSize) {
    const type = await this.tokenizer.readToken(FourCcToken);
    this.metadata.setFormat("container", type);
    switch (type) {
      case "WAVE":
        return this.readWaveChunk(chunkSize - FourCcToken.len);
      default:
        throw new Error(`Unsupported RIFF format: RIFF/${type}`);
    }
  }
  async readWaveChunk(remaining) {
    while (remaining >= Header.len) {
      const header = await this.tokenizer.readToken(Header);
      remaining -= Header.len + header.chunkSize;
      if (header.chunkSize > remaining) {
        this.metadata.addWarning("Data chunk size exceeds file size");
      }
      this.header = header;
      debug$6(`pos=${this.tokenizer.position}, readChunk: chunkID=RIFF/WAVE/${header.chunkID}`);
      switch (header.chunkID) {
        case "LIST":
          await this.parseListTag(header);
          break;
        case "fact":
          this.metadata.setFormat("lossless", false);
          this.fact = await this.tokenizer.readToken(new FactChunk(header));
          break;
        case "fmt ":
          const fmt = await this.tokenizer.readToken(new Format(header));
          let subFormat = WaveFormat[fmt.wFormatTag];
          if (!subFormat) {
            debug$6("WAVE/non-PCM format=" + fmt.wFormatTag);
            subFormat = "non-PCM (" + fmt.wFormatTag + ")";
          }
          this.metadata.setFormat("codec", subFormat);
          this.metadata.setFormat("bitsPerSample", fmt.wBitsPerSample);
          this.metadata.setFormat("sampleRate", fmt.nSamplesPerSec);
          this.metadata.setFormat("numberOfChannels", fmt.nChannels);
          this.metadata.setFormat("bitrate", fmt.nBlockAlign * fmt.nSamplesPerSec * 8);
          this.blockAlign = fmt.nBlockAlign;
          break;
        case "id3 ":
        case "ID3 ":
          const id3_data = await this.tokenizer.readToken(new Uint8ArrayType(header.chunkSize));
          const rst = fromBuffer$1(id3_data);
          await new ID3v2Parser().parse(this.metadata, rst, this.options);
          break;
        case "data":
          if (this.metadata.format.lossless !== false) {
            this.metadata.setFormat("lossless", true);
          }
          let chunkSize = header.chunkSize;
          if (this.tokenizer.fileInfo.size) {
            const calcRemaining = this.tokenizer.fileInfo.size - this.tokenizer.position;
            if (calcRemaining < chunkSize) {
              this.metadata.addWarning("data chunk length exceeding file length");
              chunkSize = calcRemaining;
            }
          }
          const numberOfSamples = this.fact ? this.fact.dwSampleLength : chunkSize === 4294967295 ? void 0 : chunkSize / this.blockAlign;
          if (numberOfSamples) {
            this.metadata.setFormat("numberOfSamples", numberOfSamples);
            this.metadata.setFormat("duration", numberOfSamples / this.metadata.format.sampleRate);
          }
          if (this.metadata.format.codec === "ADPCM") {
            this.metadata.setFormat("bitrate", 352e3);
          } else {
            this.metadata.setFormat("bitrate", this.blockAlign * this.metadata.format.sampleRate * 8);
          }
          await this.tokenizer.ignore(header.chunkSize);
          break;
        case "bext":
          const bext = await this.tokenizer.readToken(BroadcastAudioExtensionChunk);
          Object.keys(bext).forEach((key) => {
            this.metadata.addTag("exif", "bext." + key, bext[key]);
          });
          const bextRemaining = header.chunkSize - BroadcastAudioExtensionChunk.len;
          await this.tokenizer.ignore(bextRemaining);
          break;
        case "\0\0\0\0":
          debug$6(`Ignore padding chunk: RIFF/${header.chunkID} of ${header.chunkSize} bytes`);
          this.metadata.addWarning("Ignore chunk: RIFF/" + header.chunkID);
          await this.tokenizer.ignore(header.chunkSize);
          break;
        default:
          debug$6(`Ignore chunk: RIFF/${header.chunkID} of ${header.chunkSize} bytes`);
          this.metadata.addWarning("Ignore chunk: RIFF/" + header.chunkID);
          await this.tokenizer.ignore(header.chunkSize);
      }
      if (this.header.chunkSize % 2 === 1) {
        debug$6("Read odd padding byte");
        await this.tokenizer.ignore(1);
      }
    }
  }
  async parseListTag(listHeader) {
    const listType = await this.tokenizer.readToken(new StringType(4, "latin1"));
    debug$6("pos=%s, parseListTag: chunkID=RIFF/WAVE/LIST/%s", this.tokenizer.position, listType);
    switch (listType) {
      case "INFO":
        return this.parseRiffInfoTags(listHeader.chunkSize - 4);
      case "adtl":
      default:
        this.metadata.addWarning("Ignore chunk: RIFF/WAVE/LIST/" + listType);
        debug$6("Ignoring chunkID=RIFF/WAVE/LIST/" + listType);
        return this.tokenizer.ignore(listHeader.chunkSize - 4).then();
    }
  }
  async parseRiffInfoTags(chunkSize) {
    while (chunkSize >= 8) {
      const header = await this.tokenizer.readToken(Header);
      const valueToken = new ListInfoTagValue(header);
      const value = await this.tokenizer.readToken(valueToken);
      this.addTag(header.chunkID, stripNulls(value));
      chunkSize -= 8 + valueToken.len;
    }
    if (chunkSize !== 0) {
      throw Error("Illegal remaining size: " + chunkSize);
    }
  }
  addTag(id, value) {
    this.metadata.addTag("exif", id, value);
  }
}
const SampleRates = [
  6e3,
  8e3,
  9600,
  11025,
  12e3,
  16e3,
  22050,
  24e3,
  32e3,
  44100,
  48e3,
  64e3,
  88200,
  96e3,
  192e3,
  -1
];
class WavPack {
  static isBitSet(flags, bitOffset) {
    return WavPack.getBitAllignedNumber(flags, bitOffset, 1) === 1;
  }
  static getBitAllignedNumber(flags, bitOffset, len) {
    return flags >>> bitOffset & 4294967295 >>> 32 - len;
  }
}
WavPack.BlockHeaderToken = {
  len: 32,
  get: (buf, off) => {
    const flags = UINT32_LE.get(buf, off + 24);
    const res = {
      // should equal 'wvpk'
      BlockID: FourCcToken.get(buf, off),
      //  0x402 to 0x410 are valid for decode
      blockSize: UINT32_LE.get(buf, off + 4),
      //  0x402 (1026) to 0x410 are valid for decode
      version: UINT16_LE.get(buf, off + 8),
      //  40-bit total samples for entire file (if block_index == 0 and a value of -1 indicates an unknown length)
      totalSamples: (
        /* replace with bigint? (Token.UINT8.get(buf, off + 11) << 32) + */
        UINT32_LE.get(buf, off + 12)
      ),
      // 40-bit block_index
      blockIndex: (
        /* replace with bigint? (Token.UINT8.get(buf, off + 10) << 32) + */
        UINT32_LE.get(buf, off + 16)
      ),
      // 40-bit total samples for entire file (if block_index == 0 and a value of -1 indicates an unknown length)
      blockSamples: UINT32_LE.get(buf, off + 20),
      // various flags for id and decoding
      flags: {
        bitsPerSample: (1 + WavPack.getBitAllignedNumber(flags, 0, 2)) * 8,
        isMono: WavPack.isBitSet(flags, 2),
        isHybrid: WavPack.isBitSet(flags, 3),
        isJointStereo: WavPack.isBitSet(flags, 4),
        crossChannel: WavPack.isBitSet(flags, 5),
        hybridNoiseShaping: WavPack.isBitSet(flags, 6),
        floatingPoint: WavPack.isBitSet(flags, 7),
        samplingRate: SampleRates[WavPack.getBitAllignedNumber(flags, 23, 4)],
        isDSD: WavPack.isBitSet(flags, 31)
      },
      // crc for actual decoded data
      crc: new Uint8ArrayType(4).get(buf, off + 28)
    };
    if (res.flags.isDSD) {
      res.totalSamples *= 8;
    }
    return res;
  }
};
WavPack.MetadataIdToken = {
  len: 1,
  get: (buf, off) => {
    return {
      functionId: WavPack.getBitAllignedNumber(buf[off], 0, 6),
      // functionId overlaps with isOptional flag
      isOptional: WavPack.isBitSet(buf[off], 5),
      isOddSize: WavPack.isBitSet(buf[off], 6),
      largeBlock: WavPack.isBitSet(buf[off], 7)
    };
  }
};
const debug$5 = initDebug("music-metadata:parser:WavPack");
class WavPackParser extends BasicParser {
  async parse() {
    this.audioDataSize = 0;
    await this.parseWavPackBlocks();
    return APEv2Parser.tryParseApeHeader(this.metadata, this.tokenizer, this.options);
  }
  async parseWavPackBlocks() {
    do {
      const blockId = await this.tokenizer.peekToken(FourCcToken);
      if (blockId !== "wvpk")
        break;
      const header = await this.tokenizer.readToken(WavPack.BlockHeaderToken);
      if (header.BlockID !== "wvpk")
        throw new Error("Invalid WavPack Block-ID");
      debug$5(`WavPack header blockIndex=${header.blockIndex}, len=${WavPack.BlockHeaderToken.len}`);
      if (header.blockIndex === 0 && !this.metadata.format.container) {
        this.metadata.setFormat("container", "WavPack");
        this.metadata.setFormat("lossless", !header.flags.isHybrid);
        this.metadata.setFormat("bitsPerSample", header.flags.bitsPerSample);
        if (!header.flags.isDSD) {
          this.metadata.setFormat("sampleRate", header.flags.samplingRate);
          this.metadata.setFormat("duration", header.totalSamples / header.flags.samplingRate);
        }
        this.metadata.setFormat("numberOfChannels", header.flags.isMono ? 1 : 2);
        this.metadata.setFormat("numberOfSamples", header.totalSamples);
        this.metadata.setFormat("codec", header.flags.isDSD ? "DSD" : "PCM");
      }
      const ignoreBytes = header.blockSize - (WavPack.BlockHeaderToken.len - 8);
      await (header.blockIndex === 0 ? this.parseMetadataSubBlock(header, ignoreBytes) : this.tokenizer.ignore(ignoreBytes));
      if (header.blockSamples > 0) {
        this.audioDataSize += header.blockSize;
      }
    } while (!this.tokenizer.fileInfo.size || this.tokenizer.fileInfo.size - this.tokenizer.position >= WavPack.BlockHeaderToken.len);
    this.metadata.setFormat("bitrate", this.audioDataSize * 8 / this.metadata.format.duration);
  }
  /**
   * Ref: http://www.wavpack.com/WavPack5FileFormat.pdf, 3.0 Metadata Sub-blocks
   * @param header Header
   * @param remainingLength
   */
  async parseMetadataSubBlock(header, remainingLength) {
    while (remainingLength > WavPack.MetadataIdToken.len) {
      const id = await this.tokenizer.readToken(WavPack.MetadataIdToken);
      const dataSizeInWords = await this.tokenizer.readNumber(id.largeBlock ? UINT24_LE : UINT8);
      const data = new Uint8Array(dataSizeInWords * 2 - (id.isOddSize ? 1 : 0));
      await this.tokenizer.readBuffer(data);
      debug$5(`Metadata Sub-Blocks functionId=0x${id.functionId.toString(16)}, id.largeBlock=${id.largeBlock},data-size=${data.length}`);
      switch (id.functionId) {
        case 0:
          break;
        case 14:
          debug$5("ID_DSD_BLOCK");
          const mp = 1 << UINT8.get(data, 0);
          const samplingRate = header.flags.samplingRate * mp * 8;
          if (!header.flags.isDSD)
            throw new Error("Only expect DSD block if DSD-flag is set");
          this.metadata.setFormat("sampleRate", samplingRate);
          this.metadata.setFormat("duration", header.totalSamples / samplingRate);
          break;
        case 36:
          debug$5("ID_ALT_TRAILER: trailer for non-wav files");
          break;
        case 38:
          this.metadata.setFormat("audioMD5", data);
          break;
        case 47:
          debug$5(`ID_BLOCK_CHECKSUM: checksum=${uint8ArrayToHex(data)}`);
          break;
        default:
          debug$5(`Ignore unsupported meta-sub-block-id functionId=0x${id.functionId.toString(16)}`);
          break;
      }
      remainingLength -= WavPack.MetadataIdToken.len + (id.largeBlock ? UINT24_LE.len : UINT8.len) + dataSizeInWords * 2;
      debug$5(`remainingLength=${remainingLength}`);
      if (id.isOddSize)
        this.tokenizer.ignore(1);
    }
    if (remainingLength !== 0)
      throw new Error("metadata-sub-block should fit it remaining length");
  }
}
const ChunkHeader = {
  len: 12,
  get: (buf, off) => {
    return { id: FourCcToken.get(buf, off), size: UINT64_LE.get(buf, off + 4) };
  }
};
const DsdChunk = {
  len: 16,
  get: (buf, off) => {
    return {
      fileSize: INT64_LE.get(buf, off),
      metadataPointer: INT64_LE.get(buf, off + 8)
    };
  }
};
var ChannelType;
(function(ChannelType2) {
  ChannelType2[ChannelType2["mono"] = 1] = "mono";
  ChannelType2[ChannelType2["stereo"] = 2] = "stereo";
  ChannelType2[ChannelType2["channels"] = 3] = "channels";
  ChannelType2[ChannelType2["quad"] = 4] = "quad";
  ChannelType2[ChannelType2["4 channels"] = 5] = "4 channels";
  ChannelType2[ChannelType2["5 channels"] = 6] = "5 channels";
  ChannelType2[ChannelType2["5.1 channels"] = 7] = "5.1 channels";
})(ChannelType || (ChannelType = {}));
const FormatChunk = {
  len: 40,
  get: (buf, off) => {
    return {
      formatVersion: INT32_LE.get(buf, off),
      formatID: INT32_LE.get(buf, off + 4),
      channelType: INT32_LE.get(buf, off + 8),
      channelNum: INT32_LE.get(buf, off + 12),
      samplingFrequency: INT32_LE.get(buf, off + 16),
      bitsPerSample: INT32_LE.get(buf, off + 20),
      sampleCount: INT64_LE.get(buf, off + 24),
      blockSizePerChannel: INT32_LE.get(buf, off + 32)
    };
  }
};
const debug$4 = initDebug("music-metadata:parser:DSF");
class DsfParser extends AbstractID3Parser {
  async postId3v2Parse() {
    const p0 = this.tokenizer.position;
    const chunkHeader = await this.tokenizer.readToken(ChunkHeader);
    if (chunkHeader.id !== "DSD ")
      throw new Error("Invalid chunk signature");
    this.metadata.setFormat("container", "DSF");
    this.metadata.setFormat("lossless", true);
    const dsdChunk = await this.tokenizer.readToken(DsdChunk);
    if (dsdChunk.metadataPointer === BigInt(0)) {
      debug$4(`No ID3v2 tag present`);
    } else {
      debug$4(`expect ID3v2 at offset=${dsdChunk.metadataPointer}`);
      await this.parseChunks(dsdChunk.fileSize - chunkHeader.size);
      await this.tokenizer.ignore(Number(dsdChunk.metadataPointer) - this.tokenizer.position - p0);
      return new ID3v2Parser().parse(this.metadata, this.tokenizer, this.options);
    }
  }
  async parseChunks(bytesRemaining) {
    while (bytesRemaining >= ChunkHeader.len) {
      const chunkHeader = await this.tokenizer.readToken(ChunkHeader);
      debug$4(`Parsing chunk name=${chunkHeader.id} size=${chunkHeader.size}`);
      switch (chunkHeader.id) {
        case "fmt ":
          const formatChunk = await this.tokenizer.readToken(FormatChunk);
          this.metadata.setFormat("numberOfChannels", formatChunk.channelNum);
          this.metadata.setFormat("sampleRate", formatChunk.samplingFrequency);
          this.metadata.setFormat("bitsPerSample", formatChunk.bitsPerSample);
          this.metadata.setFormat("numberOfSamples", formatChunk.sampleCount);
          this.metadata.setFormat("duration", Number(formatChunk.sampleCount) / formatChunk.samplingFrequency);
          const bitrate = formatChunk.bitsPerSample * formatChunk.samplingFrequency * formatChunk.channelNum;
          this.metadata.setFormat("bitrate", bitrate);
          return;
        default:
          this.tokenizer.ignore(Number(chunkHeader.size) - ChunkHeader.len);
          break;
      }
      bytesRemaining -= chunkHeader.size;
    }
  }
}
const ChunkHeader64 = {
  len: 12,
  get: (buf, off) => {
    return {
      // Group-ID
      chunkID: FourCcToken.get(buf, off),
      // Size
      chunkSize: INT64_BE.get(buf, off + 4)
    };
  }
};
const debug$3 = initDebug("music-metadata:parser:aiff");
class DsdiffParser extends BasicParser {
  async parse() {
    const header = await this.tokenizer.readToken(ChunkHeader64);
    if (header.chunkID !== "FRM8")
      throw new Error("Unexpected chunk-ID");
    const type = (await this.tokenizer.readToken(FourCcToken)).trim();
    switch (type) {
      case "DSD":
        this.metadata.setFormat("container", `DSDIFF/${type}`);
        this.metadata.setFormat("lossless", true);
        return this.readFmt8Chunks(header.chunkSize - BigInt(FourCcToken.len));
      default:
        throw Error(`Unsupported DSDIFF type: ${type}`);
    }
  }
  async readFmt8Chunks(remainingSize) {
    while (remainingSize >= ChunkHeader64.len) {
      const chunkHeader = await this.tokenizer.readToken(ChunkHeader64);
      debug$3(`Chunk id=${chunkHeader.chunkID}`);
      await this.readData(chunkHeader);
      remainingSize -= BigInt(ChunkHeader64.len) + chunkHeader.chunkSize;
    }
  }
  async readData(header) {
    debug$3(`Reading data of chunk[ID=${header.chunkID}, size=${header.chunkSize}]`);
    const p0 = this.tokenizer.position;
    switch (header.chunkID.trim()) {
      case "FVER":
        const version = await this.tokenizer.readToken(UINT32_LE);
        debug$3(`DSDIFF version=${version}`);
        break;
      case "PROP":
        const propType = await this.tokenizer.readToken(FourCcToken);
        if (propType !== "SND ")
          throw new Error("Unexpected PROP-chunk ID");
        await this.handleSoundPropertyChunks(header.chunkSize - BigInt(FourCcToken.len));
        break;
      case "ID3":
        const id3_data = await this.tokenizer.readToken(new Uint8ArrayType(Number(header.chunkSize)));
        const rst = fromBuffer$1(id3_data);
        await new ID3v2Parser().parse(this.metadata, rst, this.options);
        break;
      default:
        debug$3(`Ignore chunk[ID=${header.chunkID}, size=${header.chunkSize}]`);
        break;
      case "DSD":
        this.metadata.setFormat("numberOfSamples", Number(header.chunkSize * BigInt(8) / BigInt(this.metadata.format.numberOfChannels)));
        this.metadata.setFormat("duration", this.metadata.format.numberOfSamples / this.metadata.format.sampleRate);
        break;
    }
    const remaining = header.chunkSize - BigInt(this.tokenizer.position - p0);
    if (remaining > 0) {
      debug$3(`After Parsing chunk, remaining ${remaining} bytes`);
      await this.tokenizer.ignore(Number(remaining));
    }
  }
  async handleSoundPropertyChunks(remainingSize) {
    debug$3(`Parsing sound-property-chunks, remainingSize=${remainingSize}`);
    while (remainingSize > 0) {
      const sndPropHeader = await this.tokenizer.readToken(ChunkHeader64);
      debug$3(`Sound-property-chunk[ID=${sndPropHeader.chunkID}, size=${sndPropHeader.chunkSize}]`);
      const p0 = this.tokenizer.position;
      switch (sndPropHeader.chunkID.trim()) {
        case "FS":
          const sampleRate = await this.tokenizer.readToken(UINT32_BE);
          this.metadata.setFormat("sampleRate", sampleRate);
          break;
        case "CHNL":
          const numChannels = await this.tokenizer.readToken(UINT16_BE);
          this.metadata.setFormat("numberOfChannels", numChannels);
          await this.handleChannelChunks(sndPropHeader.chunkSize - BigInt(UINT16_BE.len));
          break;
        case "CMPR":
          const compressionIdCode = (await this.tokenizer.readToken(FourCcToken)).trim();
          const count = await this.tokenizer.readToken(UINT8);
          const compressionName = await this.tokenizer.readToken(new StringType(count, "ascii"));
          if (compressionIdCode === "DSD") {
            this.metadata.setFormat("lossless", true);
            this.metadata.setFormat("bitsPerSample", 1);
          }
          this.metadata.setFormat("codec", `${compressionIdCode} (${compressionName})`);
          break;
        case "ABSS":
          const hours = await this.tokenizer.readToken(UINT16_BE);
          const minutes = await this.tokenizer.readToken(UINT8);
          const seconds = await this.tokenizer.readToken(UINT8);
          const samples = await this.tokenizer.readToken(UINT32_BE);
          debug$3(`ABSS ${hours}:${minutes}:${seconds}.${samples}`);
          break;
        case "LSCO":
          const lsConfig = await this.tokenizer.readToken(UINT16_BE);
          debug$3(`LSCO lsConfig=${lsConfig}`);
          break;
        case "COMT":
        default:
          debug$3(`Unknown sound-property-chunk[ID=${sndPropHeader.chunkID}, size=${sndPropHeader.chunkSize}]`);
          await this.tokenizer.ignore(Number(sndPropHeader.chunkSize));
      }
      const remaining = sndPropHeader.chunkSize - BigInt(this.tokenizer.position - p0);
      if (remaining > 0) {
        debug$3(`After Parsing sound-property-chunk ${sndPropHeader.chunkSize}, remaining ${remaining} bytes`);
        await this.tokenizer.ignore(Number(remaining));
      }
      remainingSize -= BigInt(ChunkHeader64.len) + sndPropHeader.chunkSize;
      debug$3(`Parsing sound-property-chunks, remainingSize=${remainingSize}`);
    }
    if (this.metadata.format.lossless && this.metadata.format.sampleRate && this.metadata.format.numberOfChannels && this.metadata.format.bitsPerSample) {
      const bitrate = this.metadata.format.sampleRate * this.metadata.format.numberOfChannels * this.metadata.format.bitsPerSample;
      this.metadata.setFormat("bitrate", bitrate);
    }
  }
  async handleChannelChunks(remainingSize) {
    debug$3(`Parsing channel-chunks, remainingSize=${remainingSize}`);
    const channels = [];
    while (remainingSize >= FourCcToken.len) {
      const channelId = await this.tokenizer.readToken(FourCcToken);
      debug$3(`Channel[ID=${channelId}]`);
      channels.push(channelId);
      remainingSize -= BigInt(FourCcToken.len);
    }
    debug$3(`Channels: ${channels.join(", ")}`);
    return channels;
  }
}
const elements = {
  440786851: {
    name: "ebml",
    container: {
      17030: { name: "ebmlVersion", value: DataType$2.uint },
      // 5.1.1
      17143: { name: "ebmlReadVersion", value: DataType$2.uint },
      // 5.1.2
      17138: { name: "ebmlMaxIDWidth", value: DataType$2.uint },
      // 5.1.3
      17139: { name: "ebmlMaxSizeWidth", value: DataType$2.uint },
      // 5.1.4
      17026: { name: "docType", value: DataType$2.string },
      // 5.1.5
      17031: { name: "docTypeVersion", value: DataType$2.uint },
      // 5.1.6
      17029: { name: "docTypeReadVersion", value: DataType$2.uint }
      // 5.1.7
    }
  },
  // Matroska segments
  408125543: {
    name: "segment",
    container: {
      // Meta Seek Information
      290298740: {
        name: "seekHead",
        container: {
          19899: {
            name: "seek",
            container: {
              21419: { name: "seekId", value: DataType$2.binary },
              21420: { name: "seekPosition", value: DataType$2.uint }
            }
          }
        }
      },
      // Segment Information
      357149030: {
        name: "info",
        container: {
          29604: { name: "uid", value: DataType$2.uid },
          29572: { name: "filename", value: DataType$2.string },
          3979555: { name: "prevUID", value: DataType$2.uid },
          3965867: { name: "prevFilename", value: DataType$2.string },
          4110627: { name: "nextUID", value: DataType$2.uid },
          4096955: { name: "nextFilename", value: DataType$2.string },
          2807729: { name: "timecodeScale", value: DataType$2.uint },
          17545: { name: "duration", value: DataType$2.float },
          17505: { name: "dateUTC", value: DataType$2.uint },
          31657: { name: "title", value: DataType$2.string },
          19840: { name: "muxingApp", value: DataType$2.string },
          22337: { name: "writingApp", value: DataType$2.string }
        }
      },
      // Cluster
      524531317: {
        name: "cluster",
        multiple: true,
        container: {
          231: { name: "timecode", value: DataType$2.uid },
          163: { name: "unknown", value: DataType$2.binary },
          167: { name: "position", value: DataType$2.uid },
          171: { name: "prevSize", value: DataType$2.uid }
        }
      },
      // Track
      374648427: {
        name: "tracks",
        container: {
          174: {
            name: "entries",
            multiple: true,
            container: {
              215: { name: "trackNumber", value: DataType$2.uint },
              29637: { name: "uid", value: DataType$2.uid },
              131: { name: "trackType", value: DataType$2.uint },
              185: { name: "flagEnabled", value: DataType$2.bool },
              136: { name: "flagDefault", value: DataType$2.bool },
              21930: { name: "flagForced", value: DataType$2.bool },
              // extended
              156: { name: "flagLacing", value: DataType$2.bool },
              28135: { name: "minCache", value: DataType$2.uint },
              28136: { name: "maxCache", value: DataType$2.uint },
              2352003: { name: "defaultDuration", value: DataType$2.uint },
              2306383: { name: "timecodeScale", value: DataType$2.float },
              21358: { name: "name", value: DataType$2.string },
              2274716: { name: "language", value: DataType$2.string },
              134: { name: "codecID", value: DataType$2.string },
              25506: { name: "codecPrivate", value: DataType$2.binary },
              2459272: { name: "codecName", value: DataType$2.string },
              3839639: { name: "codecSettings", value: DataType$2.string },
              3883072: { name: "codecInfoUrl", value: DataType$2.string },
              2536e3: { name: "codecDownloadUrl", value: DataType$2.string },
              170: { name: "codecDecodeAll", value: DataType$2.bool },
              28587: { name: "trackOverlay", value: DataType$2.uint },
              // Video
              224: {
                name: "video",
                container: {
                  154: { name: "flagInterlaced", value: DataType$2.bool },
                  21432: { name: "stereoMode", value: DataType$2.uint },
                  176: { name: "pixelWidth", value: DataType$2.uint },
                  186: { name: "pixelHeight", value: DataType$2.uint },
                  21680: { name: "displayWidth", value: DataType$2.uint },
                  21690: { name: "displayHeight", value: DataType$2.uint },
                  21683: { name: "aspectRatioType", value: DataType$2.uint },
                  3061028: { name: "colourSpace", value: DataType$2.uint },
                  3126563: { name: "gammaValue", value: DataType$2.float }
                }
              },
              // Audio
              225: {
                name: "audio",
                container: {
                  181: { name: "samplingFrequency", value: DataType$2.float },
                  30901: { name: "outputSamplingFrequency", value: DataType$2.float },
                  159: { name: "channels", value: DataType$2.uint },
                  // https://www.matroska.org/technical/specs/index.html
                  148: { name: "channels", value: DataType$2.uint },
                  32123: { name: "channelPositions", value: DataType$2.binary },
                  25188: { name: "bitDepth", value: DataType$2.uint }
                }
              },
              // Content Encoding
              28032: {
                name: "contentEncodings",
                container: {
                  25152: {
                    name: "contentEncoding",
                    container: {
                      20529: { name: "order", value: DataType$2.uint },
                      20530: { name: "scope", value: DataType$2.bool },
                      20531: { name: "type", value: DataType$2.uint },
                      20532: {
                        name: "contentEncoding",
                        container: {
                          16980: { name: "contentCompAlgo", value: DataType$2.uint },
                          16981: { name: "contentCompSettings", value: DataType$2.binary }
                        }
                      },
                      20533: {
                        name: "contentEncoding",
                        container: {
                          18401: { name: "contentEncAlgo", value: DataType$2.uint },
                          18402: { name: "contentEncKeyID", value: DataType$2.binary },
                          18403: { name: "contentSignature ", value: DataType$2.binary },
                          18404: { name: "ContentSigKeyID  ", value: DataType$2.binary },
                          18405: { name: "contentSigAlgo ", value: DataType$2.uint },
                          18406: { name: "contentSigHashAlgo ", value: DataType$2.uint }
                        }
                      },
                      25188: { name: "bitDepth", value: DataType$2.uint }
                    }
                  }
                }
              }
            }
          }
        }
      },
      // Cueing Data
      475249515: {
        name: "cues",
        container: {
          187: {
            name: "cuePoint",
            container: {
              179: { name: "cueTime", value: DataType$2.uid },
              183: {
                name: "positions",
                container: {
                  247: { name: "track", value: DataType$2.uint },
                  241: { name: "clusterPosition", value: DataType$2.uint },
                  21368: { name: "blockNumber", value: DataType$2.uint },
                  234: { name: "codecState", value: DataType$2.uint },
                  219: {
                    name: "reference",
                    container: {
                      150: { name: "time", value: DataType$2.uint },
                      151: { name: "cluster", value: DataType$2.uint },
                      21343: { name: "number", value: DataType$2.uint },
                      235: { name: "codecState", value: DataType$2.uint }
                    }
                  },
                  240: { name: "relativePosition", value: DataType$2.uint }
                  // extended
                }
              }
            }
          }
        }
      },
      // Attachment
      423732329: {
        name: "attachments",
        container: {
          24999: {
            name: "attachedFiles",
            multiple: true,
            container: {
              18046: { name: "description", value: DataType$2.string },
              18030: { name: "name", value: DataType$2.string },
              18016: { name: "mimeType", value: DataType$2.string },
              18012: { name: "data", value: DataType$2.binary },
              18094: { name: "uid", value: DataType$2.uid }
            }
          }
        }
      },
      // Chapters
      272869232: {
        name: "chapters",
        container: {
          17849: {
            name: "editionEntry",
            container: {
              182: {
                name: "chapterAtom",
                container: {
                  29636: { name: "uid", value: DataType$2.uid },
                  145: { name: "timeStart", value: DataType$2.uint },
                  146: { name: "timeEnd", value: DataType$2.uid },
                  152: { name: "hidden", value: DataType$2.bool },
                  17816: { name: "enabled", value: DataType$2.uid },
                  143: {
                    name: "track",
                    container: {
                      137: { name: "trackNumber", value: DataType$2.uid },
                      128: {
                        name: "display",
                        container: {
                          133: { name: "string", value: DataType$2.string },
                          17276: { name: "language ", value: DataType$2.string },
                          17278: { name: "country ", value: DataType$2.string }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      },
      // Tagging
      307544935: {
        name: "tags",
        container: {
          29555: {
            name: "tag",
            multiple: true,
            container: {
              25536: {
                name: "target",
                container: {
                  25541: { name: "tagTrackUID", value: DataType$2.uid },
                  25540: { name: "tagChapterUID", value: DataType$2.uint },
                  25542: { name: "tagAttachmentUID", value: DataType$2.uid },
                  25546: { name: "targetType", value: DataType$2.string },
                  // extended
                  26826: { name: "targetTypeValue", value: DataType$2.uint },
                  // extended
                  25545: { name: "tagEditionUID", value: DataType$2.uid }
                  // extended
                }
              },
              26568: {
                name: "simpleTags",
                multiple: true,
                container: {
                  17827: { name: "name", value: DataType$2.string },
                  17543: { name: "string", value: DataType$2.string },
                  17541: { name: "binary", value: DataType$2.binary },
                  17530: { name: "language", value: DataType$2.string },
                  // extended
                  17531: { name: "languageIETF", value: DataType$2.string },
                  // extended
                  17540: { name: "default", value: DataType$2.bool }
                  // extended
                }
              }
            }
          }
        }
      }
    }
  }
};
const debug$2 = initDebug("music-metadata:parser:matroska");
class MatroskaParser extends BasicParser {
  constructor() {
    super();
    this.padding = 0;
    this.parserMap = /* @__PURE__ */ new Map();
    this.ebmlMaxIDLength = 4;
    this.ebmlMaxSizeLength = 8;
    this.parserMap.set(DataType$2.uint, (e) => this.readUint(e));
    this.parserMap.set(DataType$2.string, (e) => this.readString(e));
    this.parserMap.set(DataType$2.binary, (e) => this.readBuffer(e));
    this.parserMap.set(DataType$2.uid, async (e) => this.readBuffer(e));
    this.parserMap.set(DataType$2.bool, (e) => this.readFlag(e));
    this.parserMap.set(DataType$2.float, (e) => this.readFloat(e));
  }
  /**
   * Initialize parser with output (metadata), input (tokenizer) & parsing options (options).
   * @param {INativeMetadataCollector} metadata Output
   * @param {ITokenizer} tokenizer Input
   * @param {IOptions} options Parsing options
   */
  init(metadata, tokenizer, options) {
    super.init(metadata, tokenizer, options);
    return this;
  }
  async parse() {
    var _a;
    const containerSize = (_a = this.tokenizer.fileInfo.size) !== null && _a !== void 0 ? _a : Number.MAX_SAFE_INTEGER;
    const matroska = await this.parseContainer(elements, containerSize, []);
    this.metadata.setFormat("container", `EBML/${matroska.ebml.docType}`);
    if (matroska.segment) {
      const info = matroska.segment.info;
      if (info) {
        const timecodeScale = info.timecodeScale ? info.timecodeScale : 1e6;
        if (typeof info.duration === "number") {
          const duration = info.duration * timecodeScale / 1e9;
          await this.addTag("segment:title", info.title);
          this.metadata.setFormat("duration", Number(duration));
        }
      }
      const audioTracks = matroska.segment.tracks;
      if (audioTracks && audioTracks.entries) {
        audioTracks.entries.forEach((entry) => {
          const stream = {
            codecName: entry.codecID.replace("A_", "").replace("V_", ""),
            codecSettings: entry.codecSettings,
            flagDefault: entry.flagDefault,
            flagLacing: entry.flagLacing,
            flagEnabled: entry.flagEnabled,
            language: entry.language,
            name: entry.name,
            type: entry.trackType,
            audio: entry.audio,
            video: entry.video
          };
          this.metadata.addStreamInfo(stream);
        });
        const audioTrack = audioTracks.entries.filter((entry) => {
          return entry.trackType === TrackType.audio.valueOf();
        }).reduce((acc, cur) => {
          if (!acc) {
            return cur;
          }
          if (!acc.flagDefault && cur.flagDefault) {
            return cur;
          }
          if (cur.trackNumber && cur.trackNumber < acc.trackNumber) {
            return cur;
          }
          return acc;
        }, null);
        if (audioTrack) {
          this.metadata.setFormat("codec", audioTrack.codecID.replace("A_", ""));
          this.metadata.setFormat("sampleRate", audioTrack.audio.samplingFrequency);
          this.metadata.setFormat("numberOfChannels", audioTrack.audio.channels);
        }
        if (matroska.segment.tags) {
          await Promise.all(matroska.segment.tags.tag.map(async (tag) => {
            const target = tag.target;
            const targetType = (target === null || target === void 0 ? void 0 : target.targetTypeValue) ? TargetType[target.targetTypeValue] : (target === null || target === void 0 ? void 0 : target.targetType) ? target.targetType : "track";
            await Promise.all(tag.simpleTags.map(async (simpleTag) => {
              const value = simpleTag.string ? simpleTag.string : simpleTag.binary;
              await this.addTag(`${targetType}:${simpleTag.name}`, value);
            }));
          }));
        }
        if (matroska.segment.attachments) {
          await Promise.all(matroska.segment.attachments.attachedFiles.filter((file) => file.mimeType.startsWith("image/")).map((file) => this.addTag("picture", {
            data: file.data,
            format: file.mimeType,
            description: file.description,
            name: file.name
          })));
        }
      }
    }
  }
  async parseContainer(container, posDone, path) {
    const tree = {};
    while (this.tokenizer.position < posDone) {
      let element;
      try {
        element = await this.readElement();
      } catch (error) {
        if (error.message === "End-Of-Stream") {
          break;
        }
        throw error;
      }
      const type = container[element.id];
      if (type) {
        debug$2(`Element: name=${type.name}, container=${!!type.container}`);
        if (type.container) {
          const res = await this.parseContainer(type.container, element.len >= 0 ? this.tokenizer.position + element.len : -1, path.concat([type.name]));
          if (type.multiple) {
            if (!tree[type.name]) {
              tree[type.name] = [];
            }
            tree[type.name].push(res);
          } else {
            tree[type.name] = res;
          }
        } else {
          tree[type.name] = await this.parserMap.get(type.value)(element);
        }
      } else {
        switch (element.id) {
          case 236:
            this.padding += element.len;
            await this.tokenizer.ignore(element.len);
            break;
          default:
            debug$2(`parseEbml: path=${path.join("/")}, unknown element: id=${element.id.toString(16)}`);
            this.padding += element.len;
            await this.tokenizer.ignore(element.len);
        }
      }
    }
    return tree;
  }
  async readVintData(maxLength) {
    const msb = await this.tokenizer.peekNumber(UINT8);
    let mask = 128;
    let oc = 1;
    while ((msb & mask) === 0) {
      if (oc > maxLength) {
        throw new Error("VINT value exceeding maximum size");
      }
      ++oc;
      mask >>= 1;
    }
    const id = new Uint8Array(oc);
    await this.tokenizer.readBuffer(id);
    return id;
  }
  async readElement() {
    const id = await this.readVintData(this.ebmlMaxIDLength);
    const lenField = await this.readVintData(this.ebmlMaxSizeLength);
    lenField[0] ^= 128 >> lenField.length - 1;
    return {
      id: MatroskaParser.readUIntBE(id, id.length),
      len: MatroskaParser.readUIntBE(lenField, lenField.length)
    };
  }
  async readFloat(e) {
    switch (e.len) {
      case 0:
        return 0;
      case 4:
        return this.tokenizer.readNumber(Float32_BE);
      case 8:
        return this.tokenizer.readNumber(Float64_BE);
      case 10:
        return this.tokenizer.readNumber(Float64_BE);
      default:
        throw new Error(`Invalid IEEE-754 float length: ${e.len}`);
    }
  }
  async readFlag(e) {
    return await this.readUint(e) === 1;
  }
  async readUint(e) {
    const buf = await this.readBuffer(e);
    return MatroskaParser.readUIntBE(buf, e.len);
  }
  async readString(e) {
    const rawString = await this.tokenizer.readToken(new StringType(e.len, "utf-8"));
    return rawString.replace(/\x00.*$/g, "");
  }
  async readBuffer(e) {
    const buf = new Uint8Array(e.len);
    await this.tokenizer.readBuffer(buf);
    return buf;
  }
  async addTag(tagId, value) {
    await this.metadata.addTag("matroska", tagId, value);
  }
  static readUIntBE(buf, len) {
    return Number(MatroskaParser.readUIntBeAsBigInt(buf, len));
  }
  /**
   * Reeds an unsigned integer from a big endian buffer of length `len`
   * @param buf Buffer to decode from
   * @param len Number of bytes
   * @private
   */
  static readUIntBeAsBigInt(buf, len) {
    const normalizedNumber = new Uint8Array(8);
    const cleanNumber = buf.subarray(0, len);
    try {
      normalizedNumber.set(cleanNumber, 8 - len);
      return UINT64_BE.get(normalizedNumber, 0);
    } catch (error) {
      return BigInt(-1);
    }
  }
}
const debug$1 = initDebug("music-metadata:parser:factory");
function parseHttpContentType(contentType$1) {
  const type = contentType.parse(contentType$1);
  const mime = mediaTyper.parse(type.type);
  return {
    type: mime.type,
    subtype: mime.subtype,
    suffix: mime.suffix,
    parameters: type.parameters
  };
}
async function parse(tokenizer, parserId, opts = {}) {
  const parser = await ParserFactory.loadParser(parserId);
  const metadata = new MetadataCollector(opts);
  await parser.init(metadata, tokenizer, opts).parse();
  return metadata.toCommonMetadata();
}
class ParserFactory {
  /**
   * Parse metadata from tokenizer
   * @param tokenizer - Tokenizer
   * @param opts - Options
   * @returns Native metadata
   */
  static async parseOnContentType(tokenizer, opts) {
    const { mimeType, path, url } = await tokenizer.fileInfo;
    const parserId = ParserFactory.getParserIdForMimeType(mimeType) || ParserFactory.getParserIdForExtension(path) || ParserFactory.getParserIdForExtension(url);
    if (!parserId) {
      debug$1("No parser found for MIME-type / extension: " + mimeType);
    }
    return this.parse(tokenizer, parserId, opts);
  }
  static async parse(tokenizer, parserId, opts) {
    if (!parserId) {
      debug$1("Guess parser on content...");
      const buf = new Uint8Array(4100);
      await tokenizer.peekBuffer(buf, { mayBeLess: true });
      if (tokenizer.fileInfo.path) {
        parserId = this.getParserIdForExtension(tokenizer.fileInfo.path);
      }
      if (!parserId) {
        const guessedType = await fileTypeFromBuffer(buf);
        if (!guessedType) {
          throw new Error("Failed to determine audio format");
        }
        debug$1(`Guessed file type is mime=${guessedType.mime}, extension=${guessedType.ext}`);
        parserId = ParserFactory.getParserIdForMimeType(guessedType.mime);
        if (!parserId) {
          throw new Error("Guessed MIME-type not supported: " + guessedType.mime);
        }
      }
    }
    return parse(tokenizer, parserId, opts);
  }
  /**
   * @param filePath - Path, filename or extension to audio file
   * @return Parser sub-module name
   */
  static getParserIdForExtension(filePath) {
    if (!filePath)
      return;
    const extension = this.getExtension(filePath).toLocaleLowerCase() || filePath;
    switch (extension) {
      case ".mp2":
      case ".mp3":
      case ".m2a":
      case ".aac":
        return "mpeg";
      case ".ape":
        return "apev2";
      case ".mp4":
      case ".m4a":
      case ".m4b":
      case ".m4pa":
      case ".m4v":
      case ".m4r":
      case ".3gp":
        return "mp4";
      case ".wma":
      case ".wmv":
      case ".asf":
        return "asf";
      case ".flac":
        return "flac";
      case ".ogg":
      case ".ogv":
      case ".oga":
      case ".ogm":
      case ".ogx":
      case ".opus":
      case ".spx":
        return "ogg";
      case ".aif":
      case ".aiff":
      case ".aifc":
        return "aiff";
      case ".wav":
      case ".bwf":
        return "riff";
      case ".wv":
      case ".wvp":
        return "wavpack";
      case ".mpc":
        return "musepack";
      case ".dsf":
        return "dsf";
      case ".dff":
        return "dsdiff";
      case ".mka":
      case ".mkv":
      case ".mk3d":
      case ".mks":
      case ".webm":
        return "matroska";
    }
  }
  static async loadParser(moduleName) {
    switch (moduleName) {
      case "aiff":
        return new AIFFParser();
      case "adts":
      case "mpeg":
        return new MpegParser();
      case "apev2":
        return new APEv2Parser();
      case "asf":
        return new AsfParser();
      case "dsf":
        return new DsfParser();
      case "dsdiff":
        return new DsdiffParser();
      case "flac":
        return new FlacParser();
      case "mp4":
        return new MP4Parser();
      case "musepack":
        return new MusepackParser();
      case "ogg":
        return new OggParser();
      case "riff":
        return new WaveParser();
      case "wavpack":
        return new WavPackParser();
      case "matroska":
        return new MatroskaParser();
      default:
        throw new Error(`Unknown parser type: ${moduleName}`);
    }
  }
  static getExtension(fname) {
    const i = fname.lastIndexOf(".");
    return i === -1 ? "" : fname.slice(i);
  }
  /**
   * @param httpContentType - HTTP Content-Type, extension, path or filename
   * @returns Parser sub-module name
   */
  static getParserIdForMimeType(httpContentType) {
    let mime;
    try {
      mime = parseHttpContentType(httpContentType);
    } catch (err) {
      debug$1(`Invalid HTTP Content-Type header value: ${httpContentType}`);
      return;
    }
    const subType = mime.subtype.indexOf("x-") === 0 ? mime.subtype.substring(2) : mime.subtype;
    switch (mime.type) {
      case "audio":
        switch (subType) {
          case "mp3":
          case "mpeg":
            return "mpeg";
          case "aac":
          case "aacp":
            return "adts";
          case "flac":
            return "flac";
          case "ape":
          case "monkeys-audio":
            return "apev2";
          case "mp4":
          case "m4a":
            return "mp4";
          case "ogg":
          case "opus":
          case "speex":
            return "ogg";
          case "ms-wma":
          case "ms-wmv":
          case "ms-asf":
            return "asf";
          case "aiff":
          case "aif":
          case "aifc":
            return "aiff";
          case "vnd.wave":
          case "wav":
          case "wave":
            return "riff";
          case "wavpack":
            return "wavpack";
          case "musepack":
            return "musepack";
          case "matroska":
          case "webm":
            return "matroska";
          case "dsf":
            return "dsf";
        }
        break;
      case "video":
        switch (subType) {
          case "ms-asf":
          case "ms-wmv":
            return "asf";
          case "m4v":
          case "mp4":
            return "mp4";
          case "ogg":
            return "ogg";
          case "matroska":
          case "webm":
            return "matroska";
        }
        break;
      case "application":
        switch (subType) {
          case "vnd.ms-asf":
            return "asf";
          case "ogg":
            return "ogg";
        }
        break;
    }
  }
}
const endTag2 = "LYRICS200";
async function getLyricsHeaderLength(reader) {
  if (reader.fileSize >= 143) {
    const buf = new Uint8Array(15);
    await reader.randomRead(buf, 0, buf.length, reader.fileSize - 143);
    const txt = new TextDecoder("latin1").decode(buf);
    const tag = txt.slice(6);
    if (tag === endTag2) {
      return parseInt(txt.slice(0, 6), 10) + 15;
    }
  }
  return 0;
}
async function scanAppendingHeaders(randomReader, options = {}) {
  let apeOffset = randomReader.fileSize;
  if (await hasID3v1Header(randomReader)) {
    apeOffset -= 128;
    const lyricsLen = await getLyricsHeaderLength(randomReader);
    apeOffset -= lyricsLen;
  }
  options.apeHeader = await APEv2Parser.findApeFooterOffset(randomReader, apeOffset);
}
class RandomFileReader {
  constructor(fileHandle, filePath, fileSize) {
    this.fileHandle = fileHandle;
    this.filePath = filePath;
    this.fileSize = fileSize;
  }
  /**
   * Read from a given position of an abstracted file or buffer.
   * @param buffer {Uint8Array} is the buffer that the data will be written to.
   * @param offset {number} is the offset in the buffer to start writing at.
   * @param length {number}is an integer specifying the number of bytes to read.
   * @param position {number} is an argument specifying where to begin reading from in the file.
   * @return {Promise<number>} bytes read
   */
  async randomRead(buffer, offset, length, position) {
    const result = await this.fileHandle.read(buffer, offset, length, position);
    return result.bytesRead;
  }
  async close() {
    return this.fileHandle.close();
  }
  static async init(filePath, fileSize) {
    const fileHandle = await fs__namespace.promises.open(filePath, "r");
    return new RandomFileReader(fileHandle, filePath, fileSize);
  }
}
const debug = initDebug("music-metadata:parser");
async function parseFile(filePath, options = {}) {
  debug(`parseFile: ${filePath}`);
  const fileTokenizer = await fromFile(filePath);
  const fileReader = await RandomFileReader.init(filePath, fileTokenizer.fileInfo.size);
  try {
    await scanAppendingHeaders(fileReader, options);
  } finally {
    await fileReader.close();
  }
  try {
    const parserName = ParserFactory.getParserIdForExtension(filePath);
    if (!parserName)
      debug(" Parser could not be determined by file extension");
    return await ParserFactory.parse(fileTokenizer, parserName, options);
  } finally {
    await fileTokenizer.close();
  }
}
class MetadataService {
  /** 读取音频标签；任何解析失败都退回文件名，不中断扫描 */
  async readTags(filePath) {
    const fallbackTitle = displayNameFromPath(filePath);
    const result = {
      title: fallbackTitle,
      artist: "",
      album: "",
      duration: 0,
      bitrate: void 0
    };
    if (!isAudioFile(filePath)) {
      return result;
    }
    try {
      const metadata = await parseFile(filePath, { duration: true });
      result.title = metadata.common.title?.trim() || fallbackTitle;
      result.artist = metadata.common.artist?.trim() || metadata.common.albumartist?.trim() || "";
      result.album = metadata.common.album?.trim() || "";
      result.duration = Math.round(metadata.format.duration ?? 0);
      result.bitrate = metadata.format.bitrate ? Math.round(metadata.format.bitrate / 1e3) : void 0;
    } catch (error) {
      log.warn(`读取元数据失败，使用文件名兜底：${filePath}`, error);
    }
    return result;
  }
  /**
   * 提取封面：优先内嵌封面导出到 userData/covers，其次目录内 cover.jpg/png，
   * 均无则返回空字符串由渲染层展示占位图。
   */
  async extractCover(filePath) {
    const dir = node_path.dirname(filePath);
    try {
      const entries = await promises.readdir(dir);
      const sibling = entries.find((entry) => /^cover\.(jpe?g|png)$/i.test(entry));
      if (sibling) {
        return node_path.join(dir, sibling);
      }
    } catch {
    }
    try {
      const metadata = await parseFile(filePath, { skipCovers: false });
      const picture = metadata.common.picture?.[0];
      if (!picture?.data?.length) {
        return "";
      }
      const coversDir = node_path.join(electron.app.getPath("userData"), "covers");
      const { mkdir, writeFile, access } = await import("node:fs/promises");
      await mkdir(coversDir, { recursive: true });
      const extension = picture.format.includes("png") ? "png" : "jpg";
      const target = node_path.join(coversDir, `${safeFileName(node_path.basename(filePath, node_path.extname(filePath)))}-${extension}`);
      try {
        await access(target);
        return target;
      } catch {
        await writeFile(target, picture.data);
        return target;
      }
    } catch (error) {
      log.warn(`提取封面失败：${filePath}`, error);
      return "";
    }
  }
}
class PlaylistService {
  constructor(db) {
    this.db = db;
  }
  create(name) {
    return this.db.createPlaylist(name.trim() || "新建歌单");
  }
  rename(id, name) {
    if (!name.trim()) {
      throw new Error("歌单名称不能为空");
    }
    this.db.renamePlaylist(id, name.trim());
  }
  remove(id) {
    this.db.deletePlaylist(id);
  }
  list() {
    return this.db.listPlaylists();
  }
  addSong(playlistId, song) {
    this.db.addToPlaylist(playlistId, song);
  }
  removeSong(playlistId, songId) {
    this.db.removeFromPlaylist(playlistId, songId);
  }
  /** 切换收藏状态，返回切换后是否为「已收藏」；接收完整 Song 以便网络歌曲也能存快照 */
  toggleFavorite(song) {
    return this.db.toggleFavorite(song);
  }
  listFavorites() {
    return this.db.listFavorites();
  }
  /** 写入历史：接收完整歌曲快照，兼容仅传 id 的旧调用方 */
  addHistory(song) {
    this.db.addHistory(song);
  }
  listRecent() {
    return this.db.listRecent();
  }
  saveQueue(songIds) {
    this.db.saveQueue(songIds);
  }
  getQueue() {
    return this.db.getQueue();
  }
}
class SettingsService {
  constructor() {
    this.store = new Store({
      name: "settings",
      defaults: this.getDefault()
    });
  }
  getDefault() {
    const shortcuts = {
      playPause: "Ctrl+Alt+P",
      next: "Ctrl+Alt+Right",
      prev: "Ctrl+Alt+Left",
      volumeUp: "Ctrl+Alt+Up",
      volumeDown: "Ctrl+Alt+Down"
    };
    return {
      musicFolders: [],
      autoStart: false,
      minimizeToTray: true,
      volume: 70,
      playMode: "sequence",
      lyric: {
        enabled: false,
        fontSize: 24,
        color: "#ffffff",
        activeColor: "#4fd1c5",
        lineHeight: 1.6,
        alwaysOnTop: true,
        opacity: 0.85
      },
      enabledSources: {
        "public-api": true,
        bilibili: true,
        ccmixter: true
      },
      shortcuts,
      bilibiliCookie: "",
      theme: "dark",
      language: "zh-CN"
    };
  }
  get() {
    const defaults = this.getDefault();
    const stored = this.store.store;
    return {
      ...defaults,
      ...stored,
      lyric: { ...defaults.lyric, ...stored.lyric ?? {} },
      enabledSources: { ...defaults.enabledSources, ...stored.enabledSources ?? {} },
      shortcuts: { ...defaults.shortcuts, ...stored.shortcuts ?? {} }
    };
  }
  set(patch) {
    const current = this.get();
    const next = {
      ...current,
      ...patch,
      lyric: { ...current.lyric, ...patch.lyric ?? {} },
      enabledSources: { ...current.enabledSources, ...patch.enabledSources ?? {} },
      shortcuts: { ...current.shortcuts, ...patch.shortcuts ?? {} }
    };
    this.store.set(next);
    return next;
  }
}
class ShortcutService {
  constructor(mainWindow2) {
    this.mainWindow = mainWindow2;
    this.registered = [];
  }
  /** 重新注册全部快捷键，返回每项是否注册成功 */
  register(shortcuts) {
    this.unregisterAll();
    return Object.keys(shortcuts).map((action) => {
      const accelerator = shortcuts[action];
      if (!accelerator) {
        return false;
      }
      try {
        const success = electron.globalShortcut.register(accelerator, () => {
          const win = this.mainWindow;
          if (win && !win.isDestroyed()) {
            win.webContents.send(IPC.PLAYER_CONTROL, action);
            if (win.isMinimized()) {
              win.restore();
            }
          }
        });
        if (success) {
          this.registered.push(accelerator);
        } else {
          log.warn(`快捷键已被占用，跳过注册：${accelerator}`);
        }
        return success;
      } catch (error) {
        log.warn(`快捷键注册失败：${accelerator}`, error);
        return false;
      }
    });
  }
  unregisterAll() {
    this.registered.forEach((accelerator) => {
      try {
        electron.globalShortcut.unregister(accelerator);
      } catch {
      }
    });
    this.registered = [];
  }
  destroy() {
    this.unregisterAll();
  }
}
class SourceManager {
  constructor(settings, proxy) {
    this.settings = settings;
    this.proxy = proxy;
    this.sources = /* @__PURE__ */ new Map();
  }
  register(source) {
    if (this.sources.has(source.id)) {
      log.warn(`音源 id 重复注册：${source.id}`);
      return;
    }
    this.sources.set(source.id, source);
  }
  list() {
    const enabledSources = this.settings.get().enabledSources;
    return Array.from(this.sources.values()).map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      enabled: enabledSources[source.id] !== false
    }));
  }
  getSource(id) {
    return this.sources.get(id);
  }
  /**
   * 并行搜索所有已启用音源：单个音源超时/失败不影响其他音源，
   * 总耗时由「各源之和」降为「最慢的源」。结果按音源注册顺序稳定聚合。
   */
  async search(keyword, sourceId) {
    const targets = sourceId ? [this.sources.get(sourceId)].filter((source) => Boolean(source)) : Array.from(this.sources.values());
    const enabled = targets.filter((source) => this.isEnabled(source));
    const settled = await Promise.allSettled(enabled.map(async (source) => source.search(keyword)));
    const results = [];
    settled.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") {
        results.push(...outcome.value);
        return;
      }
      log.warn(`音源搜索失败：${enabled[index].id}`, outcome.reason);
    });
    return results;
  }
  /** 解析真实播放地址并注册到流代理，返回可播放的代理 URL */
  async resolve(song) {
    const source = song.sourceId ? this.sources.get(song.sourceId) : void 0;
    if (!source) {
      throw new SourceError("NOT_FOUND", "未找到对应音源插件，无法播放该歌曲");
    }
    if (!this.isEnabled(source)) {
      throw new SourceError("DISABLED", "该音源已在设置中禁用，请先启用后重试");
    }
    try {
      const track = await source.resolve(song);
      if (!track?.url) {
        throw new SourceError("NOT_FOUND", "未获取到音频播放地址");
      }
      return this.proxy.register(track);
    } catch (error) {
      if (error instanceof SourceError) {
        throw error;
      }
      log.warn(`音源解析失败：${source.id}`, error);
      throw new SourceError("NETWORK", "音频地址解析失败，请稍后重试");
    }
  }
  /** 依次询问实现 parseUrl 的已启用音源，返回首个成功解析的歌曲 */
  async parseUrl(input) {
    for (const source of this.sources.values()) {
      if (!source.parseUrl || !this.isEnabled(source)) {
        continue;
      }
      try {
        const song = await source.parseUrl(input);
        if (song) {
          return song;
        }
      } catch (error) {
        log.warn(`链接解析失败：${source.id}`, error);
      }
    }
    return null;
  }
  toggle(id, enabled) {
    if (!this.sources.has(id)) {
      throw new Error("音源不存在");
    }
    this.settings.set({ enabledSources: { [id]: enabled } });
  }
  isEnabled(source) {
    return this.settings.get().enabledSources[source.id] !== false && source.isEnabled();
  }
}
class StreamProxyService {
  constructor() {
    this.tracks = /* @__PURE__ */ new Map();
    this.server = null;
    this.port = 0;
    this.readyPromise = null;
    this.cleanupTimer = null;
  }
  /**
   * 启动 HTTP 服务并在监听就绪后返回随机端口。
   * 返回 Promise 避免同步读取 port 得到 0，导致紧邻启动的 register() 生成 :0 URL。
   */
  start() {
    if (this.readyPromise) {
      return this.readyPromise;
    }
    this.readyPromise = new Promise((resolve) => {
      this.server = node_http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });
      this.server.listen(0, "127.0.0.1", () => {
        const address = this.server?.address();
        this.port = typeof address === "object" && address ? address.port : 0;
        log.info(`流代理服务已启动：127.0.0.1:${this.port}`);
        resolve(this.port);
      });
    });
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 10 * 60 * 1e3);
    this.cleanupTimer.unref?.();
    return this.readyPromise;
  }
  /** 仅返回已就绪端口；未就绪时显式报错，防止生成不可播放的 :0 地址 */
  getPort() {
    if (!this.port) {
      throw new Error("音频代理服务尚未就绪，请稍后重试");
    }
    return this.port;
  }
  /** 注册轨道并生成代理 URL，默认 2 小时后过期 */
  register(track) {
    const port = this.getPort();
    const id = node_crypto.randomUUID();
    this.tracks.set(id, {
      ...track,
      createdAt: Date.now(),
      expiresAt: track.expiresAt ?? Date.now() + 2 * 60 * 60 * 1e3
    });
    return `http://127.0.0.1:${port}/stream/${id}`;
  }
  /** 清理过期轨道，避免长期播放后内存堆积 */
  cleanupExpired() {
    const now = Date.now();
    this.tracks.forEach((track, id) => {
      if (track.expiresAt && track.expiresAt <= now) {
        this.tracks.delete(id);
      }
    });
  }
  stop() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.server?.close();
    this.server = null;
    this.port = 0;
    this.readyPromise = null;
    this.tracks.clear();
  }
  async handleRequest(req, res) {
    const match = /^\/stream\/([^/?]+)/.exec(req.url ?? "");
    if (!match) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ message: "未找到音频资源" }));
      return;
    }
    const track = this.tracks.get(match[1]);
    if (!track) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ message: "音频地址已过期，请重新解析" }));
      return;
    }
    const headers = { ...track.headers ?? {} };
    const range = req.headers.range;
    if (range) {
      headers.Range = Array.isArray(range) ? range[0] : range;
    }
    let responded = false;
    let settled = false;
    let timeoutTimer = null;
    const clearTimeoutTimer = () => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };
    const fail = (code, message, status) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeoutTimer();
      log.warn(`流代理返回错误 [${code}] HTTP ${status}：${track.url}`);
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "X-Stream-Proxy-Error": code,
        "Cache-Control": "no-store"
      });
      res.end(JSON.stringify({ code, message }));
    };
    try {
      const request = electron.net.request({ url: track.url, headers, method: "GET" });
      request.on("response", (response) => {
        responded = true;
        clearTimeoutTimer();
        const upstream = response;
        upstream.on("error", (error) => {
          clearTimeoutTimer();
          log.warn(`流代理上游音频传输中断：${track.url}`, error);
          if (!settled && !responded) {
            fail("UPSTREAM_NETWORK", "音频源传输中断，请稍后重试", 502);
          } else {
            res.destroy();
          }
        });
        const status = response.statusCode ?? 200;
        if (status >= 400) {
          const code = status === 403 || status === 401 ? "UPSTREAM_FORBIDDEN" : status === 404 ? "UPSTREAM_NOT_FOUND" : status === 416 ? "UPSTREAM_RANGE_INVALID" : "UPSTREAM_ERROR";
          fail(code, `音频源返回 HTTP ${status}，请稍后重试`, status);
          upstream.resume();
          return;
        }
        const responseHeaders = {};
        const contentType2 = response.headers["content-type"];
        responseHeaders["Content-Type"] = Array.isArray(contentType2) ? contentType2[0] : contentType2 ?? "audio/mpeg";
        responseHeaders["Accept-Ranges"] = "bytes";
        const contentRange = response.headers["content-range"];
        if (contentRange) {
          responseHeaders["Content-Range"] = Array.isArray(contentRange) ? contentRange[0] : contentRange;
        }
        const contentLength = response.headers["content-length"];
        if (contentLength) {
          responseHeaders["Content-Length"] = Array.isArray(contentLength) ? contentLength[0] : contentLength;
        }
        responseHeaders["Cache-Control"] = "no-store";
        res.writeHead(status, responseHeaders);
        upstream.pipe(res);
      });
      request.on("error", (error) => {
        clearTimeoutTimer();
        log.warn(`流代理请求失败：${track.url}`, error);
        if (settled) {
          return;
        }
        if (!responded) {
          fail("UPSTREAM_NETWORK", "音频源暂时不可用，请稍后重试", 502);
        } else {
          res.destroy();
        }
      });
      request.on("abort", clearTimeoutTimer);
      res.on("error", (error) => {
        clearTimeoutTimer();
        log.warn(`流代理客户端连接异常：${track.url}`, error);
        request.abort();
      });
      res.on("close", () => {
        clearTimeoutTimer();
        if (!res.writableEnded) {
          request.abort();
        }
      });
      timeoutTimer = setTimeout(() => {
        if (!responded && !settled) {
          fail("UPSTREAM_TIMEOUT", "音频源响应超时，请稍后重试", 504);
          request.abort();
        }
      }, 3e4);
      timeoutTimer.unref?.();
      request.end();
    } catch (error) {
      log.warn(`流代理内部错误：${track.url}`, error);
      fail("PROXY_ERROR", "音频代理服务异常，请重试", 502);
    }
  }
}
const TRAY_ICON_DATA = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR42mP8z8AARMAIgBgDGRgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgYGBgQAGf8BCeH2ZQAAAABJRU5ErkJggg==";
class TrayService {
  constructor(mainWindow2, deps) {
    this.mainWindow = mainWindow2;
    this.deps = deps;
    this.tray = null;
    this.enabled = true;
  }
  create() {
    if (this.tray && !this.tray.isDestroyed()) {
      return;
    }
    const image = electron.nativeImage.createFromDataURL(TRAY_ICON_DATA);
    this.tray = new electron.Tray(image);
    this.tray.setToolTip("音乐播放器");
    this.refreshMenu();
    this.tray.on("double-click", () => {
      this.showWindow();
    });
  }
  /** 设置是否允许「关闭窗口时最小化到托盘」 */
  setEnabled(enabled) {
    this.enabled = enabled;
    this.refreshMenu();
  }
  isEnabled() {
    return this.enabled;
  }
  destroy() {
    this.tray?.destroy();
    this.tray = null;
  }
  showWindow() {
    if (this.mainWindow.isDestroyed()) {
      return;
    }
    this.mainWindow.show();
    if (this.mainWindow.isMinimized()) {
      this.mainWindow.restore();
    }
    this.mainWindow.focus();
  }
  control(action) {
    this.showWindow();
    if (!this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IPC.PLAYER_CONTROL, action);
    }
    this.deps.onControl(action);
  }
  refreshMenu() {
    if (!this.tray) {
      return;
    }
    this.tray.setContextMenu(electron.Menu.buildFromTemplate([
      { label: "显示音乐播放器", click: () => this.showWindow() },
      { type: "separator" },
      { label: "播放 / 暂停", click: () => this.control("playPause") },
      { label: "上一曲", click: () => this.control("prev") },
      { label: "下一曲", click: () => this.control("next") },
      { type: "separator" },
      {
        label: this.enabled ? "最小化到托盘：开" : "最小化到托盘：关",
        enabled: false
      },
      {
        label: "退出",
        click: () => {
          this.deps.onControl("quit");
          electron.app.quit();
        }
      }
    ]));
  }
}
const SOURCE_ID$2 = "public-api";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const COMMONS_REFERER = "https://commons.wikimedia.org/";
function createPublicApiSource(deps) {
  const { settings } = deps;
  return {
    id: SOURCE_ID$2,
    name: "公开音源",
    description: "来自 Wikimedia Commons 的公共领域/开放许可音频，免登录可用",
    isEnabled: () => settings.get().enabledSources[SOURCE_ID$2] !== false,
    async search(keyword, options = {}) {
      const query = new URLSearchParams({
        action: "query",
        format: "json",
        generator: "search",
        gsrsearch: `filetype:audio ${keyword}`,
        gsrnamespace: "6",
        gsrlimit: String(Math.min(options.pageSize ?? 20, 50)),
        prop: "imageinfo",
        iiprop: "url|size|mime"
      });
      try {
        const payload = await httpJson(`${COMMONS_API}?${query.toString()}`);
        const pages = Object.values(payload.query?.pages ?? {});
        return pages.filter((page) => Boolean(page.imageinfo?.[0]?.url)).map((page) => {
          const info = page.imageinfo;
          return {
            id: node_crypto.randomUUID(),
            title: page.title.replace(/^File:/i, "").replace(/\.[^.]+$/, ""),
            artist: "Wikimedia Commons",
            album: "公开音源",
            duration: 0,
            source: "public",
            sourceId: SOURCE_ID$2,
            rawUrl: info[0].url,
            size: info[0].size,
            addedAt: Date.now()
          };
        });
      } catch (error) {
        log.warn("公开音源搜索失败，已降级为空结果", error);
        return [];
      }
    },
    async resolve(song) {
      if (!song.rawUrl) {
        throw new SourceError("NOT_FOUND", "该公开音频缺少播放地址，请重新搜索");
      }
      return {
        url: song.rawUrl,
        headers: {
          Referer: COMMONS_REFERER,
          "User-Agent": DEFAULT_USER_AGENT
        }
      };
    }
  };
}
const SOURCE_ID$1 = "bilibili";
const API_BASE = "https://api.bilibili.com";
const REFERER = "https://www.bilibili.com/";
const BV_ALPHABET = "fZodR9XQDSUm21yCkr6zBqiveYah8bt4xsWpHnJE7jL5VG3guMTKNPAwcF";
const BV_POSITIONS = [11, 10, 3, 8, 4, 6];
function avToBv(aid) {
  let value = (aid ^ 177451812) + 8728348608;
  const chars = "BV1  4 1 7  ".split("");
  for (let i = 0; i < 6; i += 1) {
    chars[BV_POSITIONS[i]] = BV_ALPHABET[value % 58];
    value = Math.floor(value / 58);
  }
  return chars.join("");
}
function extractBv(input) {
  const text = input.trim();
  const bvMatch = /BV[0-9A-Za-z]{10}/.exec(text);
  if (bvMatch) {
    return bvMatch[0];
  }
  const avMatch = /(?:av)(\d{1,12})/i.exec(text);
  if (avMatch) {
    const aid = Number(avMatch[1]);
    return Number.isFinite(aid) && aid > 0 ? avToBv(aid) : "";
  }
  return "";
}
function durationToSeconds(text) {
  if (!text) {
    return 0;
  }
  return text.split(":").map((part) => Number(part) || 0).reduce((total, part) => total * 60 + part, 0);
}
function stripHtml(text) {
  return (text ?? "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
}
async function fetchView(bvid, headers) {
  const response = await httpJson(
    `${API_BASE}/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
    { headers }
  );
  if (response.code === -412 || response.code === -403 || response.code === 412) {
    throw new SourceError("RISK_CONTROL", "B站接口暂时受限，请稍后重试或在设置中填写 Cookie（SESSDATA）");
  }
  if (response.code !== 0 || !response.data) {
    throw new SourceError("NOT_FOUND", "未找到该视频，请检查 BV 号或链接是否正确");
  }
  return response.data;
}
function viewToSong(data, bvid) {
  return {
    id: node_crypto.randomUUID(),
    title: stripHtml(data.title) || bvid,
    artist: stripHtml(data.owner?.name) || "B站UP主",
    album: "B站音频",
    duration: data.duration ?? 0,
    source: "bilibili",
    sourceId: SOURCE_ID$1,
    bvid,
    rawUrl: `${REFERER}video/${bvid}`,
    coverPath: data.pic && /^https?:/.test(data.pic) ? data.pic : void 0,
    addedAt: Date.now()
  };
}
function createBilibiliSource(deps) {
  const { settings } = deps;
  const requestHeaders = () => {
    const cookie = settings.get().bilibiliCookie.trim();
    return {
      Referer: REFERER,
      "User-Agent": DEFAULT_USER_AGENT,
      ...cookie ? { Cookie: cookie } : {}
    };
  };
  return {
    id: SOURCE_ID$1,
    name: "B站音源",
    description: "通过 B站公开接口解析视频音频流，默认免 Cookie，支持 BV 号/链接",
    isEnabled: () => settings.get().enabledSources[SOURCE_ID$1] !== false,
    async search(keyword, options = {}) {
      const query = new URLSearchParams({
        search_type: "video",
        keyword,
        page: String(options.page ?? 1)
      });
      try {
        const payload = await httpJson(
          `${API_BASE}/x/web-interface/search/type?${query.toString()}`,
          { headers: requestHeaders() }
        );
        if (payload.code === -412 || payload.code === -403) {
          throw new SourceError(
            "RISK_CONTROL",
            "B站搜索接口受限，请稍后重试或在设置中填写 Cookie（SESSDATA）"
          );
        }
        if (payload.code !== 0 || !payload.data?.result) {
          return [];
        }
        return payload.data.result.filter((item) => Boolean(item.bvid)).map((item) => ({
          id: node_crypto.randomUUID(),
          title: stripHtml(item.title),
          artist: stripHtml(item.author) || "B站UP主",
          album: "B站音频",
          duration: durationToSeconds(item.duration),
          source: "bilibili",
          sourceId: SOURCE_ID$1,
          bvid: item.bvid,
          rawUrl: `${REFERER}video/${item.bvid}`,
          coverPath: item.pic && /^https?:/.test(item.pic) ? item.pic : void 0,
          addedAt: Date.now()
        }));
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn("B站搜索失败", error);
        throw new SourceError("NETWORK", "B站搜索失败，请检查网络或稍后重试");
      }
    },
    async resolve(song) {
      const bvid = song.bvid || extractBv(song.rawUrl ?? "");
      if (!bvid) {
        throw new SourceError("PARSE", "缺少 BV 号，无法解析音频");
      }
      const headers = requestHeaders();
      const view = await fetchView(bvid, headers);
      if (view.cid == null) {
        throw new SourceError("PARSE", "未获取到视频 CID，请确认链接有效");
      }
      const query = new URLSearchParams({ bvid, cid: String(view.cid), fnval: "16", fourk: "0" });
      const playUrl = await httpJson(
        `${API_BASE}/x/player/playurl?${query.toString()}`,
        { headers }
      );
      if (playUrl.code === -412 || playUrl.code === -403) {
        throw new SourceError("RISK_CONTROL", "B站接口受限，请在设置中填写 Cookie（SESSDATA）或稍后重试");
      }
      if (playUrl.code !== 0 || !playUrl.data) {
        throw new SourceError("NOT_FOUND", "该视频暂不支持音频播放，请稍后重试");
      }
      const audio = playUrl.data.dash?.audio?.[0];
      const url = audio?.baseUrl || audio?.backupUrl?.[0] || playUrl.data.durl?.[0]?.url;
      if (!url) {
        throw new SourceError("NOT_FOUND", "该视频没有可播放的音频流");
      }
      return { url, headers };
    },
    async parseUrl(input) {
      const bvid = extractBv(input);
      if (!bvid) {
        return null;
      }
      try {
        const view = await fetchView(bvid, requestHeaders());
        return viewToSong(view, bvid);
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn("B站链接解析失败", error);
        throw new SourceError("PARSE", "B站链接解析失败，请检查 BV 号或链接是否正确");
      }
    }
  };
}
const SOURCE_ID = "ccmixter";
const SEARCH_API = "https://ccmixter.org/api/query";
const AUDIO_REFERER = "https://ccmixter.org/";
const REQUEST_TIMEOUT_MS = 8e3;
function firstText(value) {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return "";
}
function parseCcmixterDuration(value) {
  const raw = firstText(value);
  if (!raw) {
    return 0;
  }
  if (raw.includes(":")) {
    const parts = raw.split(":").map((part) => Number(part) || 0);
    if (parts.some((part) => !Number.isFinite(part))) {
      return 0;
    }
    return parts.reduce((total, part) => total * 60 + part, 0);
  }
  const seconds = Math.round(Number(raw) || 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}
function pickAudioFile(files) {
  const audioFiles = files.filter((file) => {
    const name = (file.file_name ?? "").toLowerCase();
    const mediaType = (file.file_format_info?.["media-type"] ?? "").toLowerCase();
    return Boolean(file.download_url) && (mediaType === "audio" || /\.(mp3|ogg|oga|m4a|wav)$/.test(name));
  });
  const mp3 = audioFiles.find((file) => (file.file_name ?? "").toLowerCase().endsWith(".mp3"));
  return mp3 ?? audioFiles.find((file) => /\.(ogg|oga|m4a|wav)$/.test((file.file_name ?? "").toLowerCase())) ?? null;
}
function toSong(upload) {
  const file = pickAudioFile(upload.files ?? []);
  if (!file?.download_url) {
    return null;
  }
  const fileName = firstText(file.file_name);
  return {
    id: node_crypto.randomUUID(),
    title: firstText(upload.upload_name) || fileName.replace(/\.[^.]+$/, "") || "未命名曲目",
    artist: firstText(upload.user_real_name) || firstText(upload.user_name) || "ccMixter 音乐人",
    album: "ccMixter 开放音乐",
    duration: parseCcmixterDuration(file.file_format_info?.ps),
    source: "network",
    sourceId: SOURCE_ID,
    rawUrl: file.download_url,
    size: Number(file.file_rawsize) || void 0,
    addedAt: Date.now()
  };
}
function createCcmixterSource(deps) {
  const { settings } = deps;
  return {
    id: SOURCE_ID,
    name: "ccMixter 开放音乐",
    description: "Creative Commons 授权社区音乐，免 Key 免登录（搜索直连 ccMixter 公开 API）",
    isEnabled: () => settings.get().enabledSources[SOURCE_ID] !== false,
    async search(keyword, options = {}) {
      const cleaned = keyword.trim();
      if (!cleaned) {
        return [];
      }
      const limit = Math.max(1, Math.min(options.pageSize ?? 20, 50));
      const url = `${SEARCH_API}?f=json&limit=${limit}&q=${encodeURIComponent(cleaned)}`;
      try {
        const payload = await httpJson(url, { timeoutMs: REQUEST_TIMEOUT_MS });
        if (!Array.isArray(payload)) {
          return [];
        }
        return payload.map((upload) => toSong(upload)).filter((song) => song !== null);
      } catch (error) {
        log.warn("ccMixter 搜索失败，已降级为空结果", error);
        return [];
      }
    },
    async resolve(song) {
      const url = song.rawUrl;
      if (!url) {
        throw new SourceError("NOT_FOUND", "该 ccMixter 曲目缺少播放地址，请重新搜索");
      }
      return {
        url,
        headers: {
          Referer: AUDIO_REFERER,
          "User-Agent": DEFAULT_USER_AGENT
        }
      };
    }
  };
}
function registerBuiltInSources(sourceManager, settings) {
  sourceManager.register(createPublicApiSource({ settings }));
  sourceManager.register(createBilibiliSource({ settings }));
  sourceManager.register(createCcmixterSource({ settings }));
}
process.on("uncaughtException", (error) => {
  if (/net::ERR_/i.test(error.message)) {
    log.warn("主进程未捕获异常（网络类瞬态错误，已忽略不退出）：", error);
    return;
  }
  log.error("主进程未捕获异常（已兜底继续运行，不退出进程）：", error);
});
process.on("unhandledRejection", (reason) => {
  log.error("主进程未处理的 Promise 拒绝（已兜底继续运行，不退出进程）：", reason);
});
const hasLock = electron.app.requestSingleInstanceLock();
if (!hasLock) {
  electron.app.quit();
} else {
  let isQuitting = false;
  electron.app.on("second-instance", () => {
    const win = getMainWindow();
    if (win) {
      if (win.isMinimized()) {
        win.restore();
      }
      win.show();
      win.focus();
    }
  });
  electron.app.on("before-quit", () => {
    isQuitting = true;
  });
  electron.app.whenReady().then(async () => {
    const settings = new SettingsService();
    const db = new DatabaseService(node_path.join(electron.app.getPath("userData"), "library.db"));
    db.init();
    const metadata = new MetadataService();
    const scanner = new LibraryScanner(metadata, db);
    const playlists = new PlaylistService(db);
    const lyricService = new LyricService(db);
    const proxy = new StreamProxyService();
    await proxy.start();
    const sources = new SourceManager(settings, proxy);
    registerBuiltInSources(sources, settings);
    const mainWindow2 = createMainWindow();
    const shortcuts = new ShortcutService(mainWindow2);
    shortcuts.register(settings.get().shortcuts);
    const tray = new TrayService(mainWindow2, {
      onControl: (action) => {
        if (action === "quit") {
          isQuitting = true;
        }
      }
    });
    tray.create();
    registerAllIpcHandlers({
      db,
      scanner,
      playlists,
      lyricService,
      settings,
      sources,
      shortcuts,
      tray
    });
    mainWindow2.webContents.on("did-finish-load", () => {
      const queueIds = db.getQueue();
      if (queueIds.length > 0) {
        const songs = db.getSongsByIds(queueIds);
        if (songs.length > 0) {
          mainWindow2.webContents.send(IPC.QUEUE_RESTORE, songs);
        }
      }
    });
    mainWindow2.on("close", (event) => {
      if (!isQuitting && settings.get().minimizeToTray) {
        event.preventDefault();
        mainWindow2.hide();
      }
    });
    electron.app.setLoginItemSettings({ openAtLogin: settings.get().autoStart });
    log.info("音乐播放器主进程已就绪");
  }).catch((error) => {
    log.error("应用启动失败", error);
  });
  electron.app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      electron.app.quit();
    }
  });
  electron.app.on("will-quit", () => {
    globalShortcutCleanup();
  });
}
function globalShortcutCleanup() {
  try {
    const { globalShortcut } = require("electron");
    globalShortcut.unregisterAll();
  } catch {
  }
}
