import type { PlayHistoryItem, Playlist, PlaylistSnapshot, SavedPlaybackState, Song } from '@shared/types/models';
import type { ScanResult } from '@shared/types/ipc';
import { HISTORY_LIMIT, historyDedupeKey, toHistorySnapshot } from '@shared/utils/history';
import { songIdentityKey } from '@shared/utils/libraryIdentity';
import { normalizePlaylistSnapshots } from '@shared/utils/playlist';
import { generateId, PREF_KEYS, preferencesStore } from './preferences';

/** 歌单/收藏/历史/队列服务：Preferences 替代 SQLite，完整保存 Song 快照（含平台 id） */
export class PlaylistService {
  private async getPlaylists(): Promise<Playlist[]> {
    return (await preferencesStore.get<Playlist[]>(PREF_KEYS.playlists)) ?? [];
  }

  private async getFavorites(): Promise<Song[]> {
    return (await preferencesStore.get<Song[]>(PREF_KEYS.favorites)) ?? [];
  }

  private async getRecent(): Promise<PlayHistoryItem[]> {
    return (await preferencesStore.get<PlayHistoryItem[]>(PREF_KEYS.recent)) ?? [];
  }

  async snapshot(): Promise<PlaylistSnapshot> {
    const [playlists, favorites, recent] = await Promise.all([
      this.getPlaylists(),
      this.getFavorites(),
      this.getRecent(),
    ]);
    return { playlists, favorites, recent };
  }

  async create(name: string): Promise<Playlist> {
    const now = Date.now();
    const playlist: Playlist = {
      id: generateId(),
      name: name.trim() || '新建歌单',
      songIds: [],
      songs: [],
      isSystem: false,
      createdAt: now,
      updatedAt: now,
    };
    const list = await this.getPlaylists();
    await preferencesStore.set(PREF_KEYS.playlists, [...list, playlist]);
    return playlist;
  }

  async rename(id: string, name: string): Promise<void> {
    if (!name.trim()) {
      throw new Error('歌单名称不能为空');
    }
    const list = await this.getPlaylists();
    const index = list.findIndex((item) => item.id === id);
    if (index < 0) {
      throw new Error('歌单不存在，可能已被删除');
    }
    list[index] = { ...list[index], name: name.trim(), updatedAt: Date.now() };
    await preferencesStore.set(PREF_KEYS.playlists, list);
  }

  async remove(id: string): Promise<void> {
    const list = await this.getPlaylists();
    const target = list.find((item) => item.id === id);
    if (target?.isSystem) {
      throw new Error('系统歌单不可删除');
    }
    await preferencesStore.set(PREF_KEYS.playlists, list.filter((item) => item.id !== id));
  }

  async addSong(playlistId: string, song: Song | string): Promise<void> {
    const list = await this.getPlaylists();
    const index = list.findIndex((item) => item.id === playlistId);
    if (index < 0) {
      throw new Error('歌单不存在，可能已被删除');
    }
    const songId = typeof song === 'string' ? song : song.id;
    if (!songId) {
      throw new Error('歌曲缺少有效 id，无法加入歌单');
    }
    const playlist = list[index];
    const songIds = playlist.songIds.includes(songId)
      ? playlist.songIds
      : [...playlist.songIds, songId];
    const snapshot = typeof song === 'string'
      ? undefined
      : toHistorySnapshot({ ...song, id: songId });
    const songMap = { ...(playlist.songMap ?? {}) };
    if (snapshot) {
      songMap[songId] = snapshot;
    }
    const normalized = normalizePlaylistSnapshots({ songIds, songMap });
    list[index] = {
      ...playlist,
      songIds,
      ...normalized,
      updatedAt: Date.now(),
    };
    await preferencesStore.set(PREF_KEYS.playlists, list);
  }

  async removeSong(playlistId: string, songId: string): Promise<void> {
    const list = await this.getPlaylists();
    const index = list.findIndex((item) => item.id === playlistId);
    if (index < 0) {
      return;
    }
    const playlist = list[index];
    const songIds = playlist.songIds.filter((id) => id !== songId);
    const songMap = { ...(playlist.songMap ?? {}) };
    delete songMap[songId];
    const normalized = normalizePlaylistSnapshots({ songIds, songMap });
    list[index] = { ...playlist, songIds, ...normalized, updatedAt: Date.now() };
    await preferencesStore.set(PREF_KEYS.playlists, list);
  }

  /** 切换收藏：返回切换后是否已收藏；完整 Song 快照保证网络歌曲可还原 */
  async toggleFavorite(song: Song | string): Promise<boolean> {
    const favorites = await this.getFavorites();
    const songId = typeof song === 'string' ? song : song.id;
    const index = favorites.findIndex((item) => item.id === songId);
    if (index >= 0) {
      await preferencesStore.set(PREF_KEYS.favorites, favorites.filter((_, i) => i !== index));
      return false;
    }
    const snapshot = typeof song === 'string'
      ? undefined
      : toHistorySnapshot({ ...song, id: songId });
    await preferencesStore.set(PREF_KEYS.favorites, [...favorites, ...(snapshot ? [snapshot] : [])]);
    return Boolean(snapshot);
  }

  async addHistory(song: Song | string): Promise<void> {
    const songId = typeof song === 'string' ? song : song.id;
    if (!songId) {
      return;
    }
    const snapshot = typeof song === 'string' ? undefined : toHistorySnapshot(song);
    const key = historyDedupeKey(snapshot ?? songId);
    const recent = (await this.getRecent()).filter((item) => historyDedupeKey(item) !== key);
    const item: PlayHistoryItem = {
      songId,
      playedAt: Date.now(),
      ...(snapshot ? { song: snapshot } : {}),
    };
    const next = [item, ...recent].slice(0, HISTORY_LIMIT);
    await preferencesStore.set(PREF_KEYS.recent, next);
  }

  async historyList(): Promise<PlayHistoryItem[]> {
    return this.getRecent();
  }

  /**
   * 删除单条历史：按曲目身份键匹配（网络歌曲 id 每次搜索都变化，
   * 按身份键才能稳定命中最近写入的那一条），保留其余记录。
   */
  async removeHistoryItem(song: Song | string): Promise<void> {
    const songId = typeof song === 'string' ? song : song.id;
    if (!songId) {
      return;
    }
    const key = historyDedupeKey(typeof song === 'string' ? songId : song);
    const recent = (await this.getRecent()).filter((item) => historyDedupeKey(item) !== key);
    await preferencesStore.set(PREF_KEYS.recent, recent);
  }

  async clearHistory(): Promise<void> {
    await preferencesStore.set(PREF_KEYS.recent, []);
  }

  async saveQueue(songIds: string[]): Promise<void> {
    await preferencesStore.set(PREF_KEYS.queue, songIds);
  }

  async getQueue(): Promise<string[]> {
    return (await preferencesStore.get<string[]>(PREF_KEYS.queue)) ?? [];
  }

  /** 保存上次播放状态（曲目/队列/进度），关 App 后重开从此续播 */
  async savePlaybackState(state: SavedPlaybackState): Promise<void> {
    await preferencesStore.set(PREF_KEYS.playbackState, state);
  }

  /** 读取上次播放状态；无记录或数据损坏时返回 null */
  async loadPlaybackState(): Promise<SavedPlaybackState | null> {
    return (await preferencesStore.get<SavedPlaybackState>(PREF_KEYS.playbackState)) ?? null;
  }

  /** 直接写入原始数据（供 JSON 导入使用） */
  async replaceAll(data: {
    playlists: Playlist[];
    favorites: Song[];
    recent: PlayHistoryItem[];
    queue: string[];
  }): Promise<void> {
    await Promise.all([
      preferencesStore.set(PREF_KEYS.playlists, data.playlists),
      preferencesStore.set(PREF_KEYS.favorites, data.favorites),
      preferencesStore.set(PREF_KEYS.recent, data.recent),
      preferencesStore.set(PREF_KEYS.queue, data.queue),
    ]);
  }
}

export const playlistService = new PlaylistService();

/** 曲库去重合并：以身份键与 filePath 为准，保留已有 id 与 addedAt */
export function mergeSongs(existing: Song[], incoming: Song[]): { songs: Song[]; added: number; updated: number } {
  const byId = new Map<string, Song>();
  const byIdentity = new Map<string, Song>();
  const byPath = new Map<string, Song>();
  for (const song of existing) {
    byId.set(song.id, song);
    const identity = song.identityKey || songIdentityKey(song);
    byIdentity.set(identity, song);
    if (song.filePath) {
      byPath.set(song.filePath, song);
    }
  }
  let added = 0;
  let updated = 0;
  for (const song of incoming) {
    const identity = song.identityKey || songIdentityKey(song);
    const matched = byIdentity.get(identity) ?? (song.filePath ? byPath.get(song.filePath) : undefined);
    const next: Song = matched
      ? { ...song, id: matched.id, addedAt: matched.addedAt, identityKey: identity }
      : { ...song, identityKey: identity };
    if (matched) {
      updated += 1;
      byId.set(matched.id, next);
      byIdentity.set(identity, next);
    } else {
      added += 1;
      byId.set(next.id, next);
      byIdentity.set(identity, next);
    }
    if (next.filePath) {
      byPath.set(next.filePath, next);
    }
  }
  const songs = Array.from(byId.values()).sort((a, b) => b.addedAt - a.addedAt);
  return { songs, added, updated };
}

/** 曲库扫描统计（避免与 unused import 冲突） */
export function emptyScanResult(): ScanResult {
  return { added: 0, updated: 0, removed: 0 };
}
