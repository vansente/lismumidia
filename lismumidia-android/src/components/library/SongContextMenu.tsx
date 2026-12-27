import { Menu, MenuItem, Divider, ListItemIcon, ListItemText } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import FavoriteIcon from '@mui/icons-material/Favorite';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import DeleteIcon from '@mui/icons-material/Delete';
import type { Playlist, Song } from '@shared/types/models';

export interface SongContextMenuProps {
  anchor: { x: number; y: number } | null;
  song: Song | null;
  playlists: Playlist[];
  onClose: () => void;
  onPlay: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
  onPlayNext: (song: Song) => void;
  onAddToPlaylist: (playlistId: string, song: Song) => void;
  /** 可选：默认 noop；PlayerBar 当前播放场景传 false 隐藏删除项 */
  onDelete?: (song: Song) => void;
  /** 默认 true；PlayerBar 传 false 隐藏「从曲库移除」 */
  showDelete?: boolean;
  /** 默认「立即播放」；PlayerBar 传「重新播放」 */
  playLabel?: string;
}

/** 歌曲右键菜单：播放 / 收藏 / 加入歌单 / 从曲库删除 */
export default function SongContextMenu({
  anchor,
  song,
  playlists,
  onClose,
  onPlay,
  onToggleFavorite,
  onAddToQueue,
  onPlayNext,
  onAddToPlaylist,
  onDelete = () => undefined,
  showDelete = true,
  playLabel = '立即播放',
}: SongContextMenuProps): JSX.Element {
  return (
    <Menu
      open={Boolean(anchor) && Boolean(song)}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={anchor ? { top: anchor.y, left: anchor.x } : undefined}
    >
      <MenuItem onClick={() => { if (song) onPlay(song); onClose(); }}>
        <ListItemIcon><PlayArrowIcon fontSize="small" /></ListItemIcon>
        <ListItemText primary={playLabel} />
      </MenuItem>
      <MenuItem onClick={() => { if (song) onToggleFavorite(song); onClose(); }}>
        <ListItemIcon><FavoriteIcon fontSize="small" /></ListItemIcon>
        <ListItemText primary="收藏 / 取消收藏" />
      </MenuItem>
      <Divider />
      <MenuItem onClick={() => { if (song) onPlayNext(song); onClose(); }}>
        <ListItemIcon><SkipNextIcon fontSize="small" /></ListItemIcon>
        <ListItemText primary="下一首播放" />
      </MenuItem>
      <MenuItem onClick={() => { if (song) onAddToQueue(song); onClose(); }}>
        <ListItemIcon><QueueMusicIcon fontSize="small" /></ListItemIcon>
        <ListItemText primary="加入播放队列" />
      </MenuItem>
      <Divider />
      {playlists.filter((playlist) => !playlist.isSystem).map((playlist) => (
        <MenuItem
          key={playlist.id}
          onClick={() => { if (song) onAddToPlaylist(playlist.id, song); onClose(); }}
        >
          <ListItemIcon><PlaylistAddIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary={`加入「${playlist.name}」`} />
        </MenuItem>
      ))}
      {showDelete !== false && song?.source === 'local' ? (
        <>
          <Divider />
          <MenuItem onClick={() => { if (song) onDelete(song); onClose(); }}>
            <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>
            <ListItemText primary="从曲库移除" sx={{ color: '#f87171' }} />
          </MenuItem>
        </>
      ) : null}
    </Menu>
  );
}
