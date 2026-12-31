import { useEffect, useMemo, useRef, useState } from 'react';
import { useMediaQuery } from '@mui/material';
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
  /** 可选：提供后每行显示收藏切换按钮（播放列表场景复用） */
  onToggleFavorite?: (song: Song) => void;
  showContextMenu?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}

/** 移动卡片行高 64px，桌面行高 56px；必须与 SongRow 的 DOM 高度严格一致 */
const MOBILE_ROW_HEIGHT = 64;
const DESKTOP_ROW_HEIGHT = 56;

/**
 * 虚拟歌曲列表：<640px 使用两行卡片（28px 序号 + 主信息 + 40px 操作），
 * ≥640px 保留原桌面五列；行高由 compact 决定，避免窄屏出现横向滚动条与文字竖排。
 * 全部歌曲均渲染，不做数量截断。
 */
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
  const compact = useMediaQuery('(max-width: 639px)');
  const coarsePointer = useMediaQuery('(pointer: coarse)');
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
    compact,
    coarsePointer,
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
  }), [songs, currentId, favoriteIds, compact, coarsePointer, onPlay, onRemove, onToggleFavorite]);

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      {compact ? (
        <div className="grid h-9 shrink-0 grid-cols-[28px_minmax(0,1fr)_40px] items-center gap-2 overflow-hidden border-b border-divider/20 px-3 text-xs text-muted">
          <span className="min-w-0" />
          <span className="min-w-0" />
          <span className="min-w-0 truncate">操作</span>
        </div>
      ) : (
        <div className="grid h-9 shrink-0 grid-cols-[48px_minmax(0,1fr)_180px_90px_40px] items-center overflow-hidden border-b border-divider/20 px-4 text-xs text-muted">
          <span className="min-w-0" />
          <span className="min-w-0" />
          <span className="min-w-0" />
          <span className="min-w-0" />
          <span className="min-w-0 truncate">操作</span>
        </div>
      )}
      <div ref={containerRef} className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {songs.length === 0 ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <FixedSizeList
            height={height}
            width="100%"
            itemCount={songs.length}
            itemSize={compact ? MOBILE_ROW_HEIGHT : DESKTOP_ROW_HEIGHT}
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
