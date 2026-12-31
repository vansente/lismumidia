import { randomUUID } from 'node:crypto';
import type Store from 'electron-store';
import type {
  Lyric,
  PlayHistoryItem,
  Playlist,
  Song,
} from '../../shared/types/models';
import {
  HISTORY_LIMIT,
  historyDedupeKey,
  parseHistorySnapshot,
  toHistorySnapshot,
} from '../../shared/utils/history';
import { songIdentityKey } from '../../shared/utils/libraryIdentity';
import {
  buildPlaylistSongMap,
  normalizePlaylistSnapshots,
} from '../../shared/utils/playlist';

/** 持久化适配器：SQLite 与主程序未加载原生模块时的 JSON 兜底实现共用 */
export interface StoreAdapter {
  getSongs(): Song[];
  upsertSong(song: Song): void;
  /** 只删 songs 表记录，不级联收藏/歌单/歌词缓存（Q-6） */
  removeSong(id: string): void;
  /** 只清 songs 表，不删磁盘文件、不动其它快照（Q-6） */
  clearSongs(): void;
  getPlaylists(): Playlist[];
  putPlaylist(playlist: Playlist): void;
  removePlaylist(id: string): void;
  putPlaylistSong(playlistId: string, songId: string, position: number, snapshot?: Song): void;
  removePlaylistSong(playlistId: string, songId: string): void;
  getFavorites(): string[];
  setFavorite(songId: string, favorite: boolean, snapshot?: Song): void;
  getFavoriteSnapshots(): Record<string, Song>;
  getHistory(): PlayHistoryItem[];
  putHistory(item: PlayHistoryItem): void;
  /** 只清 history 表/数组，不动收藏、歌单、曲库、歌词缓存与队列 */
  clearHistory(): void;
  /** 删除单条历史（按曲目身份去重键匹配，兼容未写入去重键的旧数据） */
  removeHistoryItem(song: Song | string): void;
  getLyric(songId: string): Lyric | null;
  putLyric(lyric: Lyric): void;
  getQueue(): string[];
  putQueue(songIds: string[]): void;
  transaction<T>(fn: () => T): T;
  close(): void;
}

type SqliteDatabase = import('better-sqlite3').Database;

/** 惰性加载 better-sqlite3：原生模块损坏时由 DatabaseService 切换到 JSON 适配器 */
function openSqliteDatabase(file: string): SqliteDatabase {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const SqliteCtor = require('better-sqlite3') as typeof import('better-sqlite3');
  return new SqliteCtor(file);
}

function rowToSong(row: Record<string, unknown>): Song {
  return {
    id: String(row.id),
    title: String(row.title),
    artist: String(row.artist),
    album: String(row.album),
    duration: Number(row.duration) || 0,
    bitrate: row.bitrate == null ? undefined : Number(row.bitrate),
    source: (row.source as Song['source']) || 'local',
    sourceId: row.sourceId == null ? undefined : String(row.sourceId),
    filePath: row.filePath == null ? undefined : String(row.filePath),
    coverPath: row.coverPath == null ? undefined : String(row.coverPath),
    remoteUrl: row.remoteUrl == null ? undefined : String(row.remoteUrl),
    rawUrl: row.rawUrl == null ? undefined : String(row.rawUrl),
    bvid: row.bvid == null ? undefined : String(row.bvid),
    size: row.size == null ? undefined : Number(row.size),
    addedAt: Number(row.addedAt) || Date.now(),
    identityKey: row.identityKey == null ? undefined : String(row.identityKey),
  };
}

/** SQLite 适配器：结构化数据主实现 */
class SqliteAdapter implements StoreAdapter {
  private readonly db: SqliteDatabase;

  constructor(file: string) {
    this.db = openSqliteDatabase(file);
    this.initSchema();
  }

  private initSchema(): void {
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
        addedAt INTEGER NOT NULL,
        identityKey TEXT
      );
      -- 旧版本 songs 表无身份键：增量迁移，不丢既有曲库
      ${this.songColumns().includes('identityKey') ? '' : 'ALTER TABLE songs ADD COLUMN identityKey TEXT;'}
      CREATE INDEX IF NOT EXISTS idx_songs_title ON songs(title);
      CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
      CREATE INDEX IF NOT EXISTS idx_songs_identity ON songs(identityKey);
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
      ${this.playlistSongColumns().includes('song') ? '' : 'ALTER TABLE playlist_songs ADD COLUMN song TEXT;'}
      CREATE TABLE IF NOT EXISTS favorites (
        songId TEXT PRIMARY KEY,
        createdAt INTEGER NOT NULL,
        song TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_favorites_time ON favorites(createdAt DESC);
      -- 旧版本收藏表只有 songId/createdAt，增量升级补 song 列，不丢既有收藏
      ${this.favoriteColumns().includes('song') ? '' : 'ALTER TABLE favorites ADD COLUMN song TEXT;'}
      CREATE TABLE IF NOT EXISTS history (
        songId TEXT NOT NULL,
        playedAt INTEGER NOT NULL,
        PRIMARY KEY (songId, playedAt)
      );
      CREATE INDEX IF NOT EXISTS idx_history_time ON history(playedAt DESC);
      -- 旧版本历史表只有 songId/playedAt，增量升级时补列，不丢既有记录
      ${this.historyColumns().includes('song') ? '' : 'ALTER TABLE history ADD COLUMN song TEXT;'}
      ${this.historyColumns().includes('dedupeKey') ? '' : 'ALTER TABLE history ADD COLUMN dedupeKey TEXT;'}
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

  /** 读取 songs 现有列，供 identityKey 增量迁移判断 */
  private songColumns(): string[] {
    return (this.db.prepare('PRAGMA table_info(songs)').all() as Array<{ name: string }>).map((row) => row.name);
  }

  /** 读取 history 现有列，供增量迁移判断是否需要 ADD COLUMN */
  private historyColumns(): string[] {
    return (this.db.prepare('PRAGMA table_info(history)').all() as Array<{ name: string }>).map((row) => row.name);
  }

  /** 读取 playlist_songs 现有列，供增量迁移判断是否需要 ADD COLUMN */
  private playlistSongColumns(): string[] {
    return (this.db.prepare('PRAGMA table_info(playlist_songs)').all() as Array<{ name: string }>).map((row) => row.name);
  }

  /** 读取 favorites 现有列，供增量迁移判断是否需要 ADD COLUMN */
  private favoriteColumns(): string[] {
    return (this.db.prepare('PRAGMA table_info(favorites)').all() as Array<{ name: string }>).map((row) => row.name);
  }

  getSongs(): Song[] {
    const rows = this.db.prepare('SELECT * FROM songs ORDER BY addedAt DESC').all();
    return rows.map((row) => rowToSong(row as Record<string, unknown>));
  }

  upsertSong(song: Song): void {
    const identityKey = song.identityKey || songIdentityKey(song);
    const existingByIdentity = this.db
      .prepare('SELECT id FROM songs WHERE identityKey = ? LIMIT 1')
      .get(identityKey) as { id: string } | undefined;
    const existingByPath = song.filePath
      ? (this.db.prepare('SELECT id FROM songs WHERE filePath = ?').get(song.filePath) as { id: string } | undefined)
      : undefined;
    const id = existingByIdentity?.id ?? existingByPath?.id ?? song.id;
    this.db.prepare(`
      INSERT INTO songs (id,title,artist,album,duration,bitrate,source,sourceId,filePath,coverPath,remoteUrl,rawUrl,bvid,size,addedAt,identityKey)
      VALUES (@id,@title,@artist,@album,@duration,@bitrate,@source,@sourceId,@filePath,@coverPath,@remoteUrl,@rawUrl,@bvid,@size,@addedAt,@identityKey)
      ON CONFLICT(id) DO UPDATE SET
        title=excluded.title, artist=excluded.artist, album=excluded.album,
        duration=excluded.duration, bitrate=excluded.bitrate, source=excluded.source,
        sourceId=excluded.sourceId, coverPath=excluded.coverPath,
        remoteUrl=excluded.remoteUrl, rawUrl=excluded.rawUrl, bvid=excluded.bvid,
        size=excluded.size, addedAt=excluded.addedAt, identityKey=excluded.identityKey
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
      addedAt: song.addedAt,
      identityKey,
    });
  }

  removeSong(id: string): void {
    // Q-6：收藏/歌单/歌词缓存是独立快照，曲库删除不再级联清理。
    // 磁盘文件更不在此处触碰。
    this.db.prepare('DELETE FROM songs WHERE id = ?').run(id);
  }

  clearSongs(): void {
    // 只清 songs 表：queue_state / history / favorites / playlists / lyric_cache 全部保留
    this.db.prepare('DELETE FROM songs').run();
  }

  getPlaylists(): Playlist[] {
    const rows = this.db.prepare('SELECT * FROM playlists ORDER BY createdAt ASC').all() as Array<Record<string, unknown>>;
    return rows.map((row) => {
      const entries = this.db
        .prepare('SELECT songId, song FROM playlist_songs WHERE playlistId = ? ORDER BY position ASC')
        .all(row.id) as Array<{ songId: string; song: string | null }>;
      const songIds = entries.map((entry) => entry.songId);
      // 快照与 songId 同行存储，逐条解析后按 songId 建表；部分损坏/缺失不再拖累整首歌单
      const parsed = entries.map((entry) => parseHistorySnapshot(entry.song));
      const songMap = buildPlaylistSongMap(songIds, parsed);
      const normalized = normalizePlaylistSnapshots({ songIds, songMap });
      return {
        id: String(row.id),
        name: String(row.name),
        isSystem: Number(row.isSystem) === 1,
        songIds,
        ...(normalized.songs ? { songs: normalized.songs } : {}),
        ...(normalized.songMap ? { songMap: normalized.songMap } : {}),
        createdAt: Number(row.createdAt),
        updatedAt: Number(row.updatedAt),
      };
    });
  }

  putPlaylist(playlist: Playlist): void {
    this.db.prepare(`
      INSERT INTO playlists (id,name,isSystem,createdAt,updatedAt)
      VALUES (@id,@name,@isSystem,@createdAt,@updatedAt)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, updatedAt=excluded.updatedAt
    `).run({
      id: playlist.id,
      name: playlist.name,
      isSystem: playlist.isSystem ? 1 : 0,
      createdAt: playlist.createdAt,
      updatedAt: playlist.updatedAt,
    });
  }

  removePlaylist(id: string): void {
    this.db.prepare('DELETE FROM playlists WHERE id = ?').run(id);
    this.db.prepare('DELETE FROM playlist_songs WHERE playlistId = ?').run(id);
  }

  putPlaylistSong(playlistId: string, songId: string, position: number, snapshot?: Song): void {
    this.db.prepare(`
      INSERT OR IGNORE INTO playlist_songs (playlistId,songId,position,song) VALUES (?,?,?,?)
    `).run(playlistId, songId, position, snapshot ? JSON.stringify(snapshot) : null);
  }

  removePlaylistSong(playlistId: string, songId: string): void {
    this.db.prepare('DELETE FROM playlist_songs WHERE playlistId = ? AND songId = ?').run(playlistId, songId);
  }

  getFavorites(): string[] {
    const rows = this.db.prepare('SELECT songId FROM favorites ORDER BY createdAt DESC').all() as Array<{ songId: string }>;
    return rows.map((row) => row.songId);
  }

  getFavoriteSnapshots(): Record<string, Song> {
    const rows = this.db.prepare('SELECT songId, song FROM favorites WHERE song IS NOT NULL').all() as Array<{ songId: string; song: string }>;
    const result: Record<string, Song> = {};
    for (const row of rows) {
      const snapshot = parseHistorySnapshot(row.song);
      if (snapshot) {
        result[row.songId] = snapshot;
      }
    }
    return result;
  }

  setFavorite(songId: string, favorite: boolean, snapshot?: Song): void {
    if (favorite) {
      // 收藏时写入/更新快照：网络歌曲的 id 每次搜索会变，旧 id 收藏可能因重复收藏被覆盖，
      // 但用户主动收藏的是当前这首，快照取最新即可；本地歌曲快照也便于脱离曲库还原。
      this.db.prepare(`
        INSERT INTO favorites (songId, createdAt, song) VALUES (?,?,?)
        ON CONFLICT(songId) DO UPDATE SET createdAt=excluded.createdAt, song=excluded.song
      `).run(songId, Date.now(), snapshot ? JSON.stringify(snapshot) : null);
    } else {
      this.db.prepare('DELETE FROM favorites WHERE songId = ?').run(songId);
    }
  }

  getHistory(): PlayHistoryItem[] {
    const rows = this.db.prepare('SELECT songId,playedAt,song FROM history ORDER BY playedAt DESC LIMIT ?').all(HISTORY_LIMIT);
    return rows.map((row) => {
      const data = row as Record<string, unknown>;
      const snapshot = parseHistorySnapshot(data.song);
      return {
        songId: String(data.songId),
        playedAt: Number(data.playedAt),
        ...(snapshot ? { song: snapshot } : {}),
      };
    });
  }

  putHistory(item: PlayHistoryItem): void {
    const key = historyDedupeKey(item);
    // 同一曲目只保留最新一条：按去重键删除旧记录（含尚未写入去重键的历史数据）
    this.db.prepare('DELETE FROM history WHERE dedupeKey = ? OR (dedupeKey IS NULL AND songId = ?)').run(key, item.songId);
    this.db.prepare(`
      INSERT OR REPLACE INTO history (songId,playedAt,song,dedupeKey) VALUES (@songId,@playedAt,@song,@dedupeKey)
    `).run({
      songId: item.songId,
      playedAt: item.playedAt,
      song: item.song ? JSON.stringify(item.song) : null,
      dedupeKey: key,
    });
    // 最多保留 50 条，避免历史无限增长
    this.db.prepare(`DELETE FROM history WHERE playedAt NOT IN (
      SELECT playedAt FROM history ORDER BY playedAt DESC LIMIT ?
    )`).run(HISTORY_LIMIT);
  }

  clearHistory(): void {
    this.db.prepare('DELETE FROM history').run();
  }

  /** 按曲目身份去重键删除单条历史；兼容未写入去重键的旧数据（回退 songId 匹配） */
  removeHistoryItem(song: Song | string): void {
    const songId = typeof song === 'string' ? song : song.id;
    const key = historyDedupeKey(song);
    // dedupeKey 缺失的旧记录用 songId 兜底匹配，与 putHistory 的去重口径保持一致
    this.db.prepare('DELETE FROM history WHERE dedupeKey = ? OR (dedupeKey IS NULL AND songId = ?)').run(key, songId);
  }

  getLyric(songId: string): Lyric | null {
    const row = this.db.prepare('SELECT * FROM lyric_cache WHERE songId = ?').get(songId) as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    try {
      return {
        songId: String(row.songId),
        lines: JSON.parse(String(row.lines)) as Lyric['lines'],
        offsetMs: Number(row.offsetMs) || 0,
        source: (row.source as Lyric['source']) || 'none',
      };
    } catch {
      return null;
    }
  }

  putLyric(lyric: Lyric): void {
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
      updatedAt: Date.now(),
    });
  }

  getQueue(): string[] {
    const row = this.db.prepare('SELECT songIds FROM queue_state WHERE id = 1').get() as { songIds: string } | undefined;
    if (!row) {
      return [];
    }
    try {
      return JSON.parse(row.songIds) as string[];
    } catch {
      return [];
    }
  }

  putQueue(songIds: string[]): void {
    this.db.prepare(`
      INSERT INTO queue_state (id,songIds,updatedAt) VALUES (1,?,?)
      ON CONFLICT(id) DO UPDATE SET songIds=excluded.songIds, updatedAt=excluded.updatedAt
    `).run(JSON.stringify(songIds), Date.now());
  }

  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  close(): void {
    this.db.close();
  }
}

type JsonShape = {
  songs: Song[];
  playlists: Playlist[];
  favorites: string[];
  favoriteSnapshots: Record<string, Song>;
  history: PlayHistoryItem[];
  lyricCache: Record<string, Lyric>;
  queue: string[];
};

/** electron-store JSON 兜底适配器：原生模块不可用时使用，功能保持不变 */
class JsonAdapter implements StoreAdapter {
  private readonly store: Store<JsonShape>;

  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const StoreCtor = require('electron-store') as typeof Store;
    this.store = new StoreCtor<JsonShape>({
      name: 'library-fallback',
      defaults: {
        songs: [],
        playlists: [],
        favorites: [],
        favoriteSnapshots: {},
        history: [],
        lyricCache: {},
        queue: [],
      },
    });
  }

  private mutate(fn: (data: JsonShape) => void): void {
    const data: JsonShape = {
      songs: this.store.get('songs'),
      playlists: this.store.get('playlists'),
      favorites: this.store.get('favorites'),
      favoriteSnapshots: this.store.get('favoriteSnapshots') ?? {},
      history: this.store.get('history'),
      lyricCache: this.store.get('lyricCache'),
      queue: this.store.get('queue'),
    };
    fn(data);
    this.store.set(data);
  }

  getSongs(): Song[] {
    return [...this.store.get('songs')];
  }

  upsertSong(song: Song): void {
    const identityKey = song.identityKey || songIdentityKey(song);
    this.mutate((data) => {
      const index = data.songs.findIndex((item) => item.id === song.id
        || (song.filePath && item.filePath === song.filePath)
        || (item.identityKey ?? songIdentityKey(item)) === identityKey);
      if (index >= 0) {
        data.songs[index] = {
          ...data.songs[index],
          ...song,
          id: data.songs[index].id,
          identityKey,
        };
      } else {
        data.songs.push({ ...song, identityKey });
      }
    });
  }

  removeSong(id: string): void {
    // Q-6：只移除曲库记录；收藏/歌单/歌词缓存快照保持不动
    this.mutate((data) => {
      data.songs = data.songs.filter((song) => song.id !== id);
    });
  }

  clearSongs(): void {
    // 只清 songs 表对应的 JSON 数组；磁盘文件与其它数据集合均不触碰
    this.mutate((data) => {
      data.songs = [];
    });
  }

  getPlaylists(): Playlist[] {
    return this.store.get('playlists').map((playlist) => {
      // 读取时统一归一化：旧 songs 数组按 id 建索引，部分快照不再整体丢失
      const normalized = normalizePlaylistSnapshots(playlist);
      return {
        ...playlist,
        songIds: [...playlist.songIds],
        songs: normalized.songs,
        songMap: normalized.songMap,
      };
    });
  }

  putPlaylist(playlist: Playlist): void {
    this.mutate((data) => {
      const index = data.playlists.findIndex((item) => item.id === playlist.id);
      if (index >= 0) {
        const base = data.playlists[index];
        const merged: Playlist = { ...base, ...playlist };
        const normalized = normalizePlaylistSnapshots({
          songIds: merged.songIds,
          songs: playlist.songs !== undefined ? playlist.songs : base.songs,
          songMap: playlist.songMap !== undefined ? playlist.songMap : base.songMap,
        });
        data.playlists[index] = { ...merged, ...normalized };
      } else {
        const normalized = normalizePlaylistSnapshots(playlist);
        data.playlists.push({ ...playlist, ...normalized, songIds: [...playlist.songIds] });
      }
    });
  }

  removePlaylist(id: string): void {
    this.mutate((data) => {
      data.playlists = data.playlists.filter((playlist) => playlist.id !== id);
    });
  }

  putPlaylistSong(playlistId: string, songId: string, _position: number, snapshot?: Song): void {
    this.mutate((data) => {
      const playlist = data.playlists.find((item) => item.id === playlistId);
      if (playlist && !playlist.songIds.includes(songId)) {
        playlist.songIds.push(songId);
        // 快照按 songId 存储，杜绝「旧歌无快照 + 新歌有快照」时的数组错位
        const nextMap = { ...(playlist.songMap ?? {}) };
        if (snapshot && snapshot.id) {
          nextMap[songId] = snapshot.id === songId ? snapshot : { ...snapshot, id: songId };
        }
        const normalized = normalizePlaylistSnapshots({
          songIds: playlist.songIds,
          songs: playlist.songs,
          songMap: nextMap,
        });
        playlist.songs = normalized.songs;
        playlist.songMap = normalized.songMap;
        playlist.updatedAt = Date.now();
      }
    });
  }

  removePlaylistSong(playlistId: string, songId: string): void {
    this.mutate((data) => {
      const playlist = data.playlists.find((item) => item.id === playlistId);
      if (playlist) {
        playlist.songIds = playlist.songIds.filter((id) => id !== songId);
        const nextMap = { ...(playlist.songMap ?? {}) };
        delete nextMap[songId];
        const normalized = normalizePlaylistSnapshots({
          songIds: playlist.songIds,
          songs: playlist.songs,
          songMap: nextMap,
        });
        playlist.songs = normalized.songs;
        playlist.songMap = normalized.songMap;
        playlist.updatedAt = Date.now();
      }
    });
  }

  getFavorites(): string[] {
    return [...this.store.get('favorites')];
  }

  getFavoriteSnapshots(): Record<string, Song> {
    return { ...(this.store.get('favoriteSnapshots') ?? {}) };
  }

  setFavorite(songId: string, favorite: boolean, snapshot?: Song): void {
    this.mutate((data) => {
      data.favorites = favorite
        ? Array.from(new Set([songId, ...data.favorites]))
        : data.favorites.filter((id) => id !== songId);
      if (favorite && snapshot) {
        data.favoriteSnapshots = { ...data.favoriteSnapshots, [songId]: snapshot };
      } else if (!favorite) {
        const next = { ...data.favoriteSnapshots };
        delete next[songId];
        data.favoriteSnapshots = next;
      }
    });
  }

  getHistory(): PlayHistoryItem[] {
    const seen = new Set<string>();
    return this.store.get('history').filter((entry) => {
      const key = historyDedupeKey(entry);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    }).slice(0, HISTORY_LIMIT);
  }

  putHistory(item: PlayHistoryItem): void {
    const key = historyDedupeKey(item);
    this.mutate((data) => {
      data.history = [item, ...data.history.filter((entry) => historyDedupeKey(entry) !== key)]
        .sort((a, b) => b.playedAt - a.playedAt)
        .slice(0, HISTORY_LIMIT);
    });
  }

  clearHistory(): void {
    this.mutate((data) => {
      data.history = [];
    });
  }

  /** 按曲目身份去重键删除单条历史；无快照的旧数据其去重键自然回退为 songId，与 putHistory 口径一致 */
  removeHistoryItem(song: Song | string): void {
    const key = historyDedupeKey(song);
    this.mutate((data) => {
      data.history = data.history.filter((entry) => historyDedupeKey(entry) !== key);
    });
  }

  getLyric(songId: string): Lyric | null {
    return this.store.get('lyricCache')[songId] ?? null;
  }

  putLyric(lyric: Lyric): void {
    this.mutate((data) => {
      data.lyricCache[lyric.songId] = lyric;
    });
  }

  getQueue(): string[] {
    return [...this.store.get('queue')];
  }

  putQueue(songIds: string[]): void {
    this.mutate((data) => {
      data.queue = [...songIds];
    });
  }

  transaction<T>(fn: () => T): T {
    return fn();
  }

  close(): void {
    // electron-store 无长连接，无需关闭
  }
}

/** 数据库门面：对外提供仓储方法，内部自动选择 SQLite/JSON 适配器 */
export class DatabaseService {
  private adapter: StoreAdapter | null = null;
  private readonly dbFile: string;
  /** P2 总开关：播放/缓存歌曲是否自动并入曲库，默认开启 */
  private autoLibraryEnabled = true;

  constructor(dbFile: string) {
    this.dbFile = dbFile;
  }

  init(): void {
    if (this.adapter) {
      return;
    }
    try {
      this.adapter = new SqliteAdapter(this.dbFile);
    } catch {
      // 原生模块不可用（未 rebuild / 平台不匹配）时降级到 electron-store JSON 存储
      this.adapter = new JsonAdapter();
    }
  }

  private getAdapter(): StoreAdapter {
    if (!this.adapter) {
      this.init();
    }
    return this.adapter as StoreAdapter;
  }

  upsertSong(song: Song): void {
    this.getAdapter().upsertSong(song);
  }

  /** 设置页切换自动并库总开关；关闭后播放/缓存不再写入曲库，已并入的歌曲保留 */
  setAutoLibraryEnabled(enabled: boolean): void {
    this.autoLibraryEnabled = enabled;
  }

  /**
   * 播放即入库 / 缓存即入库的统一入口：按身份键去重。
   * 已存在时保留原 id 与用户手动导入的元数据，只补缺失字段；
   * 写入前一律转安全快照，剔除会过期的代理地址与身份键本身。
   */
  upsertLibraryAuto(song: Song): void {
    if (!this.autoLibraryEnabled) {
      return;
    }
    const snapshot = toHistorySnapshot(song);
    const key = songIdentityKey(snapshot);
    const adapter = this.getAdapter();
    const existing = adapter.getSongs().find((item) =>
      (item.identityKey ?? songIdentityKey(item)) === key,
    );
    if (existing) {
      const merged: Song = {
        ...existing,
        title: existing.title || snapshot.title,
        artist: existing.artist || snapshot.artist,
        album: existing.album || snapshot.album,
        duration: existing.duration || snapshot.duration,
        coverPath: existing.coverPath || snapshot.coverPath,
        filePath: existing.filePath || snapshot.filePath,
        sourceId: existing.sourceId || snapshot.sourceId,
        addedAt: existing.addedAt || Date.now(),
        identityKey: key,
      };
      adapter.upsertSong(merged);
      return;
    }
    adapter.upsertSong({
      ...snapshot,
      identityKey: key,
      addedAt: snapshot.addedAt || Date.now(),
    });
  }

  listSongs(filter = ''): Song[] {
    const keyword = filter.trim().toLowerCase();
    // 读取端再按身份键去重一次：兼容升级前写入的旧数据（双保险）
    const seen = new Set<string>();
    const songs = this.getAdapter().getSongs().filter((song) => {
      const key = song.identityKey || songIdentityKey(song);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
    if (!keyword) {
      return songs;
    }
    return songs.filter((song) =>
      [song.title, song.artist, song.album].some((field) => field.toLowerCase().includes(keyword)),
    );
  }

  deleteSong(id: string): void {
    this.getAdapter().removeSong(id);
  }

  /** 清空曲库：只清 songs 表，不删磁盘文件，不影响收藏/歌单/歌词缓存/队列/历史 */
  clearSongs(): void {
    this.getAdapter().clearSongs();
  }

  createPlaylist(name: string, isSystem = false): Playlist {
    const now = Date.now();
    const playlist: Playlist = {
      id: randomUUID(),
      name,
      songIds: [],
      isSystem,
      createdAt: now,
      updatedAt: now,
    };
    this.getAdapter().putPlaylist(playlist);
    return playlist;
  }

  renamePlaylist(id: string, name: string): void {
    const playlist = this.getAdapter().getPlaylists().find((item) => item.id === id);
    if (!playlist) {
      throw new Error('歌单不存在，可能已被删除');
    }
    this.getAdapter().putPlaylist({ ...playlist, name, updatedAt: Date.now() });
  }

  deletePlaylist(id: string): void {
    const playlist = this.getAdapter().getPlaylists().find((item) => item.id === id);
    if (playlist?.isSystem) {
      throw new Error('系统歌单不可删除');
    }
    this.getAdapter().removePlaylist(id);
  }

  /**
   * 加入歌单：优先持久化完整 Song 快照。网络/B站歌曲不在本地曲库，
   * 只存 songId 会导致「我的歌单」打开后无法还原歌曲而显示为空。
   * 仅传 id 的旧调用方从曲库补全快照，保持向后兼容。
   */
  addToPlaylist(playlistId: string, song: Song | string): void {
    const adapter = this.getAdapter();
    const playlist = adapter.getPlaylists().find((item) => item.id === playlistId);
    if (!playlist) {
      throw new Error('歌单不存在，可能已被删除');
    }
    const songId = typeof song === 'string' ? song : song.id;
    if (!songId) {
      throw new Error('歌曲缺少有效 id，无法加入歌单');
    }
    const songFromLibrary = typeof song === 'string' ? this.getSongsByIds([song])[0] : song;
    // 快照 id 必须与写入的 songId 一致，否则按 songId 匹配时会静默丢失
    const snapshot = songFromLibrary && songFromLibrary.id
      ? toHistorySnapshot({ ...songFromLibrary, id: songId })
      : undefined;
    adapter.putPlaylistSong(
      playlistId,
      songId,
      playlist.songIds.length,
      snapshot,
    );
    // 重新读取最新歌单再更新 updatedAt：JSON 适配器 getPlaylists() 返回副本，
    // 若沿用加歌前的旧副本调用 putPlaylist 会覆盖刚写入的 songIds。
    const refreshed = adapter.getPlaylists().find((item) => item.id === playlistId);
    if (refreshed) {
      adapter.putPlaylist({ ...refreshed, updatedAt: Date.now() });
    }
  }

  removeFromPlaylist(playlistId: string, songId: string): void {
    this.getAdapter().removePlaylistSong(playlistId, songId);
  }

  listPlaylists(): Playlist[] {
    return this.getAdapter().getPlaylists();
  }

  /**
   * 切换收藏：优先持久化完整 Song 快照，网络/B站歌曲不在本地曲库，
   * 必须存快照才能在「我喜欢」中还原标题/歌手/音源并重新 resolve 播放。
   * 仅传 id 的旧调用方从曲库补全快照，保持向后兼容。
   */
  toggleFavorite(song: Song | string): boolean {
    const adapter = this.getAdapter();
    const songId = typeof song === 'string' ? song : song.id;
    const currentlyFavorite = adapter.getFavorites().includes(songId);
    if (currentlyFavorite) {
      adapter.setFavorite(songId, false);
      return false;
    }
    const snapshot = typeof song === 'string'
      ? this.getSongsByIds([song])[0]
      : song;
    adapter.setFavorite(songId, true, snapshot ? toHistorySnapshot(snapshot) : undefined);
    return true;
  }

  listFavorites(): Song[] {
    const adapter = this.getAdapter();
    const favoriteIds = adapter.getFavorites();
    const snapshots = adapter.getFavoriteSnapshots();
    const songsById = new Map(adapter.getSongs().map((song) => [song.id, song]));
    // 按收藏顺序还原：优先用快照（网络歌曲），快照缺失时回退曲库（旧数据与本地歌曲）
    return favoriteIds
      .map((id) => snapshots[id] ?? songsById.get(id))
      .filter((song): song is Song => Boolean(song));
  }

  /**
   * 写入历史：优先持久化完整 Song 快照；仅传 id 的旧调用方仍可用，
   * 此时从曲库补全快照，本地/网络歌曲都可在「最近播放」正确显示。
   */
  addHistory(song: Song | string): void {
    const songId = typeof song === 'string' ? song : song.id;
    const snapshot = typeof song === 'string'
      ? this.getSongsByIds([song])[0]
      : song;
    // 播放即入库：由数据层统一触发，渲染层无需感知（REQ-5）
    if (snapshot) {
      this.upsertLibraryAuto(snapshot);
    }
    this.getAdapter().putHistory({
      songId,
      playedAt: Date.now(),
      ...(snapshot ? { song: toHistorySnapshot(snapshot) } : {}),
    });
  }

  listRecent(): PlayHistoryItem[] {
    return this.getAdapter().getHistory();
  }

  /** 只清空播放历史；收藏、歌单、曲库、歌词缓存与播放队列均保持不变 */
  clearHistory(): void {
    this.getAdapter().clearHistory();
  }

  /** 删除单条历史：按曲目身份去重键匹配，收藏/歌单/曲库/队列/磁盘文件全部保留 */
  removeHistoryItem(song: Song | string): void {
    this.getAdapter().removeHistoryItem(song);
  }

  saveLyric(lyric: Lyric): void {
    this.getAdapter().putLyric(lyric);
  }

  getLyric(songId: string): Lyric | null {
    return this.getAdapter().getLyric(songId);
  }

  saveQueue(songIds: string[]): void {
    this.getAdapter().putQueue(songIds);
  }

  getQueue(): string[] {
    return this.getAdapter().getQueue();
  }

  getSongsByIds(ids: string[]): Song[] {
    const map = new Map(this.getAdapter().getSongs().map((song) => [song.id, song]));
    return ids.map((id) => map.get(id)).filter((song): song is Song => Boolean(song));
  }

  /** 批量写入走事务，万首曲库扫描时显著减少磁盘提交次数 */
  transaction<T>(fn: () => T): T {
    return this.getAdapter().transaction(fn);
  }

  close(): void {
    this.adapter?.close();
    this.adapter = null;
  }

  /** 供 IPC handler 复用：返回统一的失败提示文本 */
  static describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
