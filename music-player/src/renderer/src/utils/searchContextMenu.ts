import type { Playlist, Song } from '@shared/types/models';

/** 与 showToast 相同的提示级别集合（此处独立声明，避免 utils 依赖 UI 组件） */
export type SearchMenuToastSeverity = 'success' | 'error' | 'info' | 'warning';

/** 搜索结果右键菜单回调所依赖的外部能力，由页面注入具体 store 调用 */
export interface SearchContextMenuDeps {
  /** 解析真实地址后播放；必须复用页面已有的 resolve 流程 */
  play: (song: Song) => void;
  toggleFavorite: (song: Song) => Promise<boolean>;
  addSong: (playlistId: string, song: Song) => Promise<void>;
  /** 追加到队尾（区别于插在当前之后的 addToQueue） */
  appendToQueue: (song: Song) => void;
  playNext: (song: Song) => void;
  playlists: Playlist[];
  notify: (message: string, severity?: SearchMenuToastSeverity) => void;
}

/** 与 SongContextMenu 对齐的五个业务回调（删除项对网络歌曲无意义，由页面传空操作） */
export interface SearchContextMenuHandlers {
  onPlay: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
  onPlayNext: (song: Song) => void;
  onAddToPlaylist: (playlistId: string, song: Song) => void;
}

/**
 * 构造搜索结果右键菜单的业务回调。
 *
 * 抽成纯函数便于单测验证「哪个菜单项调用哪个 store 方法」以及完整 Song 快照的传递：
 * 网络歌曲不在本地曲库，收藏/加入歌单必须存快照才能在「我喜欢」/「我的歌单」中还原播放。
 */
export function createSearchContextMenuHandlers(deps: SearchContextMenuDeps): SearchContextMenuHandlers {
  const { play, toggleFavorite, addSong, appendToQueue, playNext, playlists, notify } = deps;

  return {
    onPlay: (song: Song): void => {
      play(song);
    },

    onToggleFavorite: (song: Song): void => {
      void toggleFavorite(song).then((favorite) => {
        notify(favorite ? `已收藏：${song.title}` : `已取消收藏：${song.title}`, 'success');
      }).catch(() => notify('收藏操作失败'));
    },

    onAddToQueue: (song: Song): void => {
      appendToQueue(song);
      notify(`已加入播放队列末尾：${song.title}`, 'success');
    },

    onPlayNext: (song: Song): void => {
      playNext(song);
      notify(`将作为下一首播放：${song.title}`, 'success');
    },

    onAddToPlaylist: (playlistId: string, song: Song): void => {
      const target = playlists.find((item) => item.id === playlistId);
      void addSong(playlistId, song).then(() => {
        notify(`已加入歌单「${target?.name ?? ''}」：${song.title}`, 'success');
      }).catch(() => notify('加入歌单失败'));
    },
  };
}
