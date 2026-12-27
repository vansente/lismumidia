import { useState } from 'react';
import {
  Box, Button, Divider, IconButton, List, ListItemButton, ListItemText,
  TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import FavoriteIcon from '@mui/icons-material/Favorite';
import { resolvePlaylistSongs } from '@shared/utils/playlist';
import { usePlaylistStore } from '../../store/playlistStore';
import { usePlayerStore } from '../../store/playerStore';
import { useLibraryStore } from '../../store/libraryStore';
import { showToast } from '../common/ToastHost';
import ConfirmDialog from '../common/ConfirmDialog';
import EmptyState from '../common/EmptyState';
import SongList from '../library/SongList';
import { formatTime } from '../../utils/format';

const FAVORITES_ID = '__favorites__';

/** 我喜欢 + 我的歌单：我喜欢置顶，其他自定义歌单排序不变 */
export default function PlaylistPanel(): JSX.Element {
  const [name, setName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const playlists = usePlaylistStore((state) => state.playlists);
  const favorites = usePlaylistStore((state) => state.favorites);
  const currentId = usePlaylistStore((state) => state.currentPlaylistId);
  const songs = useLibraryStore((state) => state.songs);

  const showFavorites = currentId === FAVORITES_ID;
  const current = playlists.find((playlist) => playlist.id === currentId) ?? null;
  // 快照按 songId 建 Map 匹配（部分缺失也能逐条还原），缺失时回退曲库；
  // 数量显示与列表使用同一还原结果，避免出现「3 首歌曲却只显示 1 首」。
  const currentSongs = current ? resolvePlaylistSongs(current, songs) : [];

  const create = (): void => {
    if (!name.trim()) {
      return;
    }
    void usePlaylistStore.getState().create(name).then(() => {
      setName('');
      showToast('歌单已创建', 'success');
    }).catch(() => showToast('创建歌单失败'));
  };

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 overflow-hidden">
      {/* 一级菜单固定较窄宽度，歌曲列表 flex-1 占满剩余空间，消除横向滚动条与标题截断 */}
      <div className="flex w-60 shrink-0 flex-col border-r border-divider/20">
        <Box className="flex gap-1 p-3">
          <TextField
            size="small"
            fullWidth
            value={name}
            placeholder="新歌单名称"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') create(); }}
          />
          <Button size="small" variant="contained" startIcon={<AddIcon />} onClick={create}>新建</Button>
        </Box>
        <List className="min-h-0 flex-1 overflow-auto">
          {/* 我喜欢：固定置顶，不属于用户自定义歌单，不参与排序/重命名/删除 */}
          <ListItemButton
            selected={showFavorites}
            onClick={() => usePlaylistStore.getState().select(FAVORITES_ID)}
          >
            <FavoriteIcon fontSize="small" sx={{ mr: 1, color: showFavorites ? 'primary.main' : '#f472b6' }} />
            <ListItemText primary="我喜欢" secondary={`${favorites.length} 首歌曲`} />
          </ListItemButton>
          <Divider sx={{ my: 0.5 }} />
          {playlists.filter((playlist) => !playlist.isSystem).map((playlist) => (
            <ListItemButton
              key={playlist.id}
              selected={playlist.id === currentId}
              onClick={() => usePlaylistStore.getState().select(playlist.id)}
            >
              {renamingId === playlist.id ? (
                <TextField
                  size="small"
                  autoFocus
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  onBlur={() => {
                    if (renameValue.trim()) {
                      void usePlaylistStore.getState().rename(playlist.id, renameValue);
                    }
                    setRenamingId(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                />
              ) : (
                <ListItemText
                  primary={playlist.name}
                  secondary={`${resolvePlaylistSongs(playlist, songs).length} 首歌曲`}
                />
              )}
              <Tooltip title="重命名">
                <IconButton
                  size="small"
                  onClick={(event) => {
                    event.stopPropagation();
                    setRenamingId(playlist.id);
                    setRenameValue(playlist.name);
                  }}
                >
                  <EditIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="删除歌单">
                <IconButton
                  size="small"
                  color="error"
                  onClick={(event) => {
                    event.stopPropagation();
                    setPendingDelete(playlist.id);
                  }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </ListItemButton>
          ))}
        </List>
      </div>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {showFavorites ? (
          <>
            <Typography variant="subtitle1" sx={{ p: 2, pb: 1 }}>我喜欢（{favorites.length}）</Typography>
            <Divider />
            <div className="min-h-0 flex-1">
              <SongList songs={favorites} emptyTitle="还没有收藏歌曲" emptyDescription="在歌曲列表右键收藏喜欢的歌曲" />
            </div>
          </>
        ) : current ? (
          <>
            <Typography variant="subtitle1" sx={{ p: 2, pb: 1 }}>{current.name}</Typography>
            <Divider />
            {currentSongs.length === 0 ? (
              <EmptyState title="歌单还是空的" description="在歌曲列表右键，将歌曲加入此歌单" />
            ) : (
              <List className="min-h-0 flex-1 overflow-auto">
                {currentSongs.map((song) => (
                  <ListItemButton
                    key={song.id}
                    divider
                    onDoubleClick={() => usePlayerStore.getState().play(song, currentSongs)}
                  >
                    <ListItemText
                      primary={song.title}
                      secondary={`${song.artist} · ${formatTime(song.duration)}`}
                      primaryTypographyProps={{ noWrap: true }}
                      secondaryTypographyProps={{ noWrap: true }}
                    />
                    <Tooltip title="从歌单移出">
                      <IconButton
                        size="small"
                        onClick={(event) => {
                          event.stopPropagation();
                          void usePlaylistStore.getState().removeSong(current.id, song.id);
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </ListItemButton>
                ))}
              </List>
            )}
          </>
        ) : (
          <EmptyState title="选择一个歌单" description="左侧可新建歌单，或右键歌曲加入已有歌单" />
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除歌单"
        message="确定删除这个歌单吗？歌曲本身不会被删除。"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const id = pendingDelete;
          setPendingDelete(null);
          if (id) {
            void usePlaylistStore.getState().remove(id);
          }
        }}
      />
    </div>
  );
}
