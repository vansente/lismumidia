import type { PlayHistoryItem, Playlist, Song } from '../../shared/types/models';
import type { DatabaseService } from './DatabaseService';

/** 歌单/收藏/历史/队列业务服务，全部基于 DatabaseService 的仓储方法 */
export class PlaylistService {
  constructor(private readonly db: DatabaseService) {}

  create(name: string): Playlist {
    return this.db.createPlaylist(name.trim() || '新建歌单');
  }

  rename(id: string, name: string): void {
    if (!name.trim()) {
      throw new Error('歌单名称不能为空');
    }
    this.db.renamePlaylist(id, name.trim());
  }

  remove(id: string): void {
    this.db.deletePlaylist(id);
  }

  list(): Playlist[] {
    return this.db.listPlaylists();
  }

  addSong(playlistId: string, song: Song | string): void {
    this.db.addToPlaylist(playlistId, song);
  }

  removeSong(playlistId: string, songId: string): void {
    this.db.removeFromPlaylist(playlistId, songId);
  }

  /** 切换收藏状态，返回切换后是否为「已收藏」；接收完整 Song 以便网络歌曲也能存快照 */
  toggleFavorite(song: Song | string): boolean {
    return this.db.toggleFavorite(song);
  }

  listFavorites(): Song[] {
    return this.db.listFavorites();
  }

  /** 写入历史：接收完整歌曲快照，兼容仅传 id 的旧调用方 */
  addHistory(song: Song | string): void {
    this.db.addHistory(song);
  }

  listRecent(): PlayHistoryItem[] {
    return this.db.listRecent();
  }

  /** 只清空历史播放记录，不触碰收藏/歌单/曲库/队列/磁盘文件 */
  clearHistory(): void {
    this.db.clearHistory();
  }

  /** 删除单条历史：按曲目身份去重键匹配，兼容未写入去重键的旧数据 */
  removeHistoryItem(song: Song | string): void {
    this.db.removeHistoryItem(song);
  }

  saveQueue(songIds: string[]): void {
    this.db.saveQueue(songIds);
  }

  getQueue(): string[] {
    return this.db.getQueue();
  }
}
