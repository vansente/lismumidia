import { useEffect, useMemo, useRef, useState } from 'react';
import { FixedSizeList } from 'react-window';
import type { Song } from '@shared/types/models';
import type { ScanProgress } from '@shared/types/ipc';
import { usePlayerStore } from '../../store/playerStore';
import { usePlaylistStore } from '../../store/playlistStore';
import EmptyState from '../common/EmptyState';
import ConfirmDialog from '../common/ConfirmDialog';
import { useLibraryStore } from '../../store/libraryStore';
import SongRow, { type SongRowData } from './SongRow';
import SongContextMenu from './SongContextMenu';
import { showToast } from '../common/ToastHost';

export interface SongListProps {
  songs: Song[];
  scanProgress?: ScanProgress | null;
  onPlay?: (song: Song, index: number) => void;
  /** 可选：提供后每行显示删除按钮，参数为当前列表内的下标 */
  onRemove?: (index: number) => void;
  /** 可选：提供后每行显示可点击的收藏切换按钮（播放列表场景复用） */
  onToggleFavorite?: (song: Song) => void;
  showContextMenu?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}

/** 虚拟歌曲列表：固定行高 56px，容器高度由 flex + ResizeObserver 提供；全部歌曲均渲染，不做数量截断 */
export default function SongList({
  songs,
  onPlay,
  onRemove,
  onToggleFavorite,
  showContextMenu = true,
  emptyTitle = '这里还没有歌曲',
  emptyDescription = '扫描本地文件夹或导入音频文件开始建立曲库',
}: SongListProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(420);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<Song | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Song | null>(null);
  const currentId = usePlayerStore((state) => state.current?.id ?? null);
  const playlists = usePlaylistStore((state) => state.playlists);
  const favorites = usePlaylistStore((state) => state.favorites);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    setHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);

  const favoriteIds = useMemo(() => new Set(favorites.map((song) => song.id)), [favorites]);
  const rowData: SongRowData = useMemo(() => ({
    songs,
    currentId,
    favoriteIds,
    onPlay: (song, index) => {
      if (onPlay) {
        onPlay(song, index);
        return;
      }
      usePlayerStore.getState().playQueue(songs, index);
    },
    onContextMenu: (event, song) => {
      setSelected(song);
      setAnchor({ x: event.clientX, y: event.clientY });
    },
    ...(onRemove ? { onRemove } : {}),
    ...(onToggleFavorite ? { onToggleFavorite } : {}),
  }), [songs, currentId, favoriteIds, onPlay, onRemove, onToggleFavorite]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid h-9 shrink-0 grid-cols-[48px_minmax(0,1fr)_180px_90px_40px] items-center border-b border-divider/20 px-4 text-xs text-muted">
        <span>#</span>
        <span>标题</span>
        <span>歌手</span>
        <span>时长</span>
        <span />
      </div>
      <div ref={containerRef} className="min-h-0 flex-1">
        {songs.length === 0 ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <FixedSizeList
            height={height}
            width="100%"
            itemCount={songs.length}
            itemSize={56}
            itemData={rowData}
            overscanCount={6}
          >
            {SongRow}
          </FixedSizeList>
        )}
      </div>
      {showContextMenu ? (
        <SongContextMenu
          anchor={anchor}
          song={selected}
          playlists={playlists}
          onClose={() => setAnchor(null)}
          onPlay={(song) => usePlayerStore.getState().play(song, songs)}
          onToggleFavorite={(song) => {
            // 传完整歌曲：网络/B站歌曲不在曲库，需存快照才能在「我喜欢」中还原播放
            void usePlaylistStore.getState().toggleFavorite(song);
          }}
          onAddToQueue={(song) => {
            usePlayerStore.getState().appendToQueue(song);
            showToast(`已加入播放队列末尾：${song.title}`, 'success');
          }}
          onPlayNext={(song) => {
            usePlayerStore.getState().playNext(song);
            showToast(`将作为下一首播放：${song.title}`, 'success');
          }}
          onAddToPlaylist={(playlistId, song) => {
            // 传完整歌曲：网络/B站歌曲不在曲库，需存快照才能在「我的歌单」中还原播放
            const target = usePlaylistStore.getState().playlists.find((item) => item.id === playlistId);
            void usePlaylistStore.getState().addSong(playlistId, song).then(() => {
              showToast(`已加入歌单「${target?.name ?? ''}」：${song.title}`, 'success');
            }).catch(() => showToast('加入歌单失败'));
          }}
          onDelete={(song) => {
            setPendingDelete(song);
            setAnchor(null);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="从曲库移除歌曲"
        message={`确定要从曲库移除「${pendingDelete?.title ?? ''}」吗？磁盘文件不会被删除。`}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const song = pendingDelete;
          setPendingDelete(null);
          if (song) {
            void useLibraryStore.getState().removeSong(song.id);
          }
        }}
      />
    </div>
  );
}
