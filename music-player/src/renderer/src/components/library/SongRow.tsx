import type { MouseEvent } from 'react';
import type { ListChildComponentProps } from 'react-window';
import DeleteIcon from '@mui/icons-material/Delete';
import { Favorite, FavoriteBorder, MoreVert } from '@mui/icons-material';
import { IconButton, Tooltip } from '@mui/material';
import type { Song } from '@shared/types/models';
import { formatTime } from '../../utils/format';

export interface SongRowData {
  songs: Song[];
  currentId: string | null;
  favoriteIds: Set<string>;
  onPlay: (song: Song, index: number) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, song: Song) => void;
  /** 可选：提供后行尾显示「移出队列」按钮（播放队列/历史场景复用） */
  onRemove?: (index: number) => void;
  /** 可选：提供后行尾显示可点击的收藏切换按钮（播放列表场景复用） */
  onToggleFavorite?: (song: Song) => void;
}

/** 单行歌曲：序号 / 标题 / 歌手 / 时长，双击播放 */
export default function SongRow({ index, style, data }: ListChildComponentProps<SongRowData>): JSX.Element {
  const song = data.songs[index];
  const active = song?.id === data.currentId;
  const favorite = Boolean(song && data.favoriteIds.has(song.id));

  return (
    <div
      style={style}
      className={`grid h-14 grid-cols-[48px_minmax(0,1fr)_180px_90px_40px] items-center border-b border-divider/10 px-4 text-sm hover:bg-foreground/5 ${
        active ? 'bg-accent/10 text-accent' : 'text-foreground'
      }`}
      onDoubleClick={() => song && data.onPlay(song, index)}
      onContextMenu={(event) => {
        if (song) {
          data.onContextMenu(event, song);
        }
      }}
    >
      <span className="text-xs text-muted">{String(index + 1).padStart(2, '0')}</span>
      <span className="truncate pr-3" title={song?.title}>{song?.title ?? ''}</span>
      <span className="truncate pr-3 text-muted" title={song?.artist}>{song?.artist || '未知歌手'}</span>
      <span className="tabular-nums text-muted">{formatTime(song?.duration ?? 0)}</span>
      <span className="flex items-center justify-end gap-1">
        {favorite ? (
          data.onToggleFavorite && song ? (
            <Tooltip title="取消收藏">
              <IconButton
                size="small"
                aria-label="取消收藏"
                sx={{ flexShrink: 0, p: 0.25 }}
                onClick={(event) => {
                  event.stopPropagation();
                  data.onToggleFavorite?.(song);
                }}
              >
                <Favorite fontSize="small" sx={{ color: '#f472b6' }} />
              </IconButton>
            </Tooltip>
          ) : (
            <Favorite fontSize="small" sx={{ color: '#f472b6', flexShrink: 0 }} />
          )
        ) : data.onToggleFavorite && song ? (
          <Tooltip title="收藏">
            <IconButton
              size="small"
              aria-label="收藏"
              sx={{ flexShrink: 0, p: 0.25 }}
              onClick={(event) => {
                event.stopPropagation();
                data.onToggleFavorite?.(song);
              }}
            >
              <FavoriteBorder fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
        {data.onRemove ? (
          <Tooltip title="移出队列">
            <IconButton
              size="small"
              aria-label="移出队列"
              color="error"
              onClick={(event) => {
                event.stopPropagation();
                data.onRemove?.(index);
              }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : (
          <IconButton
            size="small"
            aria-label="更多操作"
            onClick={(event) => {
              if (song) {
                data.onContextMenu(event, song);
              }
            }}
          >
            <MoreVert fontSize="small" />
          </IconButton>
        )}
      </span>
    </div>
  );
}
