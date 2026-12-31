import type { MouseEvent } from 'react';
import type { ListChildComponentProps } from 'react-window';
import DeleteIcon from '@mui/icons-material/Delete';
import Favorite from '@mui/icons-material/Favorite';
import FavoriteBorder from '@mui/icons-material/FavoriteBorder';
import MoreVert from '@mui/icons-material/MoreVert';
import PlayArrow from '@mui/icons-material/PlayArrow';
import { IconButton, Tooltip } from '@mui/material';
import type { Song } from '@shared/types/models';
import { formatTime } from '../../utils/format';

export interface SongRowData {
  songs: Song[];
  currentId: string | null;
  favoriteIds: Set<string>;
  /** <640px 使用两行卡片行（64px），否则桌面五列（56px） */
  compact: boolean;
  /** 触屏设备单击整行即播放；桌面仍使用双击 */
  coarsePointer: boolean;
  onPlay: (song: Song, index: number) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, song: Song) => void;
  /** 可选：提供后行尾显示「移出列表」按钮（播放队列/历史场景复用） */
  onRemove?: (index: number) => void;
  /** 可选：提供后行首显示可点击的收藏切换按钮（播放列表场景复用） */
  onToggleFavorite?: (song: Song) => void;
}

/** 单行歌曲：移动卡片两行信息 / 桌面五列；触屏单击、桌面双击播放 */
export default function SongRow({ index, style, data }: ListChildComponentProps<SongRowData>): JSX.Element {
  const song = data.songs[index];
  const active = song?.id === data.currentId;
  const duration = formatTime(song?.duration ?? 0);
  const favorite = Boolean(song && data.favoriteIds.has(song.id));

  const play = (): void => {
    if (song) {
      data.onPlay(song, index);
    }
  };

  const openMenu = (event: MouseEvent<HTMLElement>): void => {
    if (song) {
      data.onContextMenu(event, song);
    }
  };

  /** 收藏心形 + 单个操作按钮；移动按钮固定 36px 触控区且不换行 */
  const actionCell = (mobile: boolean): JSX.Element => (
    <span className={`flex items-center justify-end ${mobile ? '' : 'min-w-0 gap-1 overflow-hidden'}`}>
      {favorite ? (
        data.onToggleFavorite && song ? (
          <Tooltip title="取消收藏">
            <IconButton
              size="small"
              aria-label="取消收藏"
              sx={mobile ? { width: 36, height: 36, p: 0.5, flexShrink: 0 } : { flexShrink: 0, p: 0.25 }}
              onClick={(event) => {
                event.stopPropagation();
                data.onToggleFavorite?.(song);
              }}
            >
              <Favorite sx={{ fontSize: mobile ? 12 : 20, color: '#f472b6' }} />
            </IconButton>
          </Tooltip>
        ) : (
          <Favorite
            aria-label="已收藏"
            sx={{ fontSize: mobile ? 12 : 20, color: '#f472b6', flexShrink: 0 }}
          />
        )
      ) : data.onToggleFavorite && song ? (
        <Tooltip title="收藏">
          <IconButton
            size="small"
            aria-label="收藏"
            sx={mobile ? { width: 36, height: 36, p: 0.5, flexShrink: 0 } : { flexShrink: 0, p: 0.25 }}
            onClick={(event) => {
              event.stopPropagation();
              data.onToggleFavorite?.(song);
            }}
          >
            <FavoriteBorder sx={{ fontSize: mobile ? 12 : 20 }} />
          </IconButton>
        </Tooltip>
      ) : null}
      {data.onRemove ? (
        <Tooltip title="移出队列">
          <IconButton
            size="small"
            aria-label="移出队列"
            color="error"
            sx={mobile ? { width: 36, height: 36, p: 0.5, flexShrink: 0 } : { flexShrink: 0 }}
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
          sx={mobile ? { width: 36, height: 36, p: 0.5, flexShrink: 0 } : { flexShrink: 0 }}
          onClick={(event) => {
            event.stopPropagation();
            openMenu(event);
          }}
        >
          <MoreVert fontSize="small" />
        </IconButton>
      )}
    </span>
  );

  return (
    <div
      style={style}
      className={`grid items-center overflow-hidden border-b border-divider/10 hover:bg-foreground/5 ${
        data.compact
          ? 'h-16 grid-cols-[28px_minmax(0,1fr)_40px] gap-2 px-3'
          : 'h-14 grid-cols-[48px_minmax(0,1fr)_180px_90px_40px] px-4 text-sm'
      } ${active ? 'bg-accent/10 text-accent' : 'text-foreground'}`}
      onClick={() => {
        if (data.coarsePointer) {
          play();
        }
      }}
      onDoubleClick={data.coarsePointer ? undefined : play}
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event);
      }}
    >
      {data.compact ? (
        <>
          <span className="flex min-w-0 items-center justify-center text-xs text-muted">
            {active ? <PlayArrow sx={{ fontSize: 18, color: 'primary.main' }} /> : String(index + 1).padStart(2, '0')}
          </span>
          <span className="flex min-w-0 flex-col justify-center overflow-hidden">
            <span className="block truncate text-sm font-medium" title={song?.title ?? ''}>
              {song?.title ?? ''}
            </span>
            <span className="block truncate text-xs text-muted" title={`${song?.artist || '未知歌手'} · ${duration}`}>
              {song?.artist || '未知歌手'} · {duration}
            </span>
          </span>
          {actionCell(true)}
        </>
      ) : (
        <>
          <span className="flex min-w-0 items-center overflow-hidden text-xs text-muted">
            {active ? <PlayArrow sx={{ fontSize: 18, color: 'primary.main' }} /> : String(index + 1).padStart(2, '0')}
          </span>
          <span className="min-w-0 truncate overflow-hidden pr-3" title={song?.title ?? ''}>{song?.title ?? ''}</span>
          <span className="min-w-0 truncate overflow-hidden pr-3 text-muted" title={song?.artist ?? ''}>
            {song?.artist || '未知歌手'}
          </span>
          <span className="min-w-0 truncate overflow-hidden tabular-nums text-muted">{duration}</span>
          {actionCell(false)}
        </>
      )}
    </div>
  );
}
