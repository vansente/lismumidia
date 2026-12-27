import { useState } from 'react';
import {
  Box, Button, Divider, IconButton, List, ListItemButton, ListItemText,
  TextField, Tooltip, Typography, useMediaQuery,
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

/** 我喜欢 + 我的歌单：我喜欢置顶；窄屏改为横向胶囊条，宽屏保留左右两栏 */
export default function PlaylistPanel(): JSX.Element {
  const [name, setName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const compact = useMediaQuery('(max-width: 639px)');
  const coarsePointer = useMediaQuery('(pointer: coarse)');
  const playlists = usePlaylistStore((state) => state.playlists);
  const favorites = usePlaylistStore((state) => state.favorites);
  const currentId = usePlaylistStore((state) => state.currentPlaylistId);
  const songs = useLibraryStore((state) => state.songs);

  const showFavorites = currentId === FAVORITES_ID;
  const current = playlists.find((playlist) => playlist.id === currentId) ?? null;
  // 快照按 songId 建 Map 匹配（部分缺失也能逐条还原），缺失时回退曲库；
  // 数量显示与列表使用同一还原结果，避免出现「3 首歌曲却只显示 1 首」。
  const currentSongs = current ? resolvePlaylistSongs(current, songs) : [];
  const customPlaylists = playlists.filter((playlist) => !playlist.isSystem);

  const create = (): void => {
    if (!name.trim()) {
      return;
    }
    void usePlaylistStore.getState().create(name).then(() => {
      setName('');
      showToast('歌单已创建', 'success');
    }).catch(() => showToast('创建歌单失败'));
  };

  const startRename = (playlistId: string, playlistName: string): void => {
    setRenamingId(playlistId);
    setRenameValue(playlistName);
  };

  const commitRename = (): void => {
    if (renamingId && renameValue.trim()) {
      void usePlaylistStore.getState().rename(renamingId, renameValue);
    }
    setRenamingId(null);
  };

  const renameField = (width: number): JSX.Element => (
    <TextField
      size="small"
      autoFocus
      value={renameValue}
      onChange={(event) => setRenameValue(event.target.value)}
      onBlur={commitRename}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
      onClick={(event) => event.stopPropagation()}
      sx={{ width, minWidth: 0 }}
    />
  );

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden sm:flex-row">
      {compact ? (
        /* 移动端：顶部横向可滚动歌单胶囊条，下方歌曲列表全宽 */
        <div className="shrink-0 border-b border-divider/20 px-3 pb-2 pt-2 sm:hidden">
          <Box className="mb-2 flex w-full gap-1">
            <TextField
              size="small"
              fullWidth
              value={name}
              placeholder="新歌单名称"
              inputProps={{ 'aria-label': '新歌单名称' }}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') create(); }}
              sx={{ minWidth: 0 }}
            />
            <Button
              size="small"
              variant="contained"
              aria-label="新建歌单"
              sx={{ flexShrink: 0, minWidth: 40, px: 1 }}
              onClick={create}
            >
              <AddIcon fontSize="small" />
            </Button>
          </Box>
          <div className="flex min-w-0 gap-1 overflow-x-auto pb-1">
            <Button
              size="small"
              variant={showFavorites ? 'contained' : 'outlined'}
              aria-label="我喜欢"
              sx={{ flexShrink: 0, minWidth: 0, maxWidth: 140, px: 1 }}
              onClick={() => usePlaylistStore.getState().select(FAVORITES_ID)}
            >
              <FavoriteIcon sx={{ fontSize: 18, mr: 0.5, color: showFavorites ? 'inherit' : '#f472b6' }} />
              <span className="truncate">我喜欢 {favorites.length}</span>
            </Button>
            {customPlaylists.map((playlist) => (
              <Box
                key={playlist.id}
                className="flex shrink-0 items-center rounded border border-divider/30"
                sx={{ maxWidth: 210 }}
              >
                {renamingId === playlist.id ? (
                  renameField(104)
                ) : (
                  <Button
                    size="small"
                    aria-label={`选择歌单 ${playlist.name}`}
                    sx={{ minWidth: 0, maxWidth: 118, px: 1 }}
                    onClick={() => usePlaylistStore.getState().select(playlist.id)}
                  >
                    <span className="truncate">{playlist.name}（{resolvePlaylistSongs(playlist, songs).length}）</span>
                  </Button>
                )}
                <IconButton
                  size="small"
                  aria-label="重命名"
                  sx={{ p: 0.5, flexShrink: 0 }}
                  onClick={(event) => {
                    event.stopPropagation();
                    startRename(playlist.id, playlist.name);
                  }}
                >
                  <EditIcon sx={{ fontSize: 16 }} />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label="删除歌单"
                  color="error"
                  sx={{ p: 0.5, flexShrink: 0 }}
                  onClick={(event) => {
                    event.stopPropagation();
                    setPendingDelete(playlist.id);
                  }}
                >
                  <DeleteIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Box>
            ))}
          </div>
        </div>
      ) : (
        /* 桌面：保留 240px 常驻左栏 */
        <div className="flex h-full min-h-0 w-60 shrink-0 flex-col border-r border-divider/20">
          <Box className="flex gap-1 p-3">
            <TextField
              size="small"
              fullWidth
              value={name}
              placeholder="新歌单名称"
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') create(); }}
              sx={{ minWidth: 0 }}
            />
            <Button size="small" variant="contained" sx={{ flexShrink: 0 }} onClick={create}>新建</Button>
          </Box>
          <List className="min-h-0 flex-1 overflow-auto">
            {/* 我喜欢：固定置顶，不属于用户自定义歌单，不参与排序/重命名/删除 */}
            <ListItemButton
              selected={showFavorites}
              sx={{ minWidth: 0, overflow: 'hidden' }}
              onClick={() => usePlaylistStore.getState().select(FAVORITES_ID)}
            >
              <FavoriteIcon fontSize="small" sx={{ mr: 1, flexShrink: 0, color: showFavorites ? 'primary.main' : '#f472b6' }} />
              <ListItemText
                primary="我喜欢"
                secondary={`${favorites.length} 首歌曲`}
                primaryTypographyProps={{ noWrap: true }}
                secondaryTypographyProps={{ noWrap: true }}
                sx={{ minWidth: 0 }}
              />
            </ListItemButton>
            <Divider sx={{ my: 0.5 }} />
            {customPlaylists.map((playlist) => (
              <ListItemButton
                key={playlist.id}
                selected={playlist.id === currentId}
                sx={{ minWidth: 0, overflow: 'hidden' }}
                onClick={() => usePlaylistStore.getState().select(playlist.id)}
              >
                {renamingId === playlist.id ? (
                  renameField(96)
                ) : (
                  <ListItemText
                    primary={playlist.name}
                    secondary={`${resolvePlaylistSongs(playlist, songs).length} 首歌曲`}
                    primaryTypographyProps={{ noWrap: true }}
                    secondaryTypographyProps={{ noWrap: true }}
                    sx={{ minWidth: 0 }}
                  />
                )}
                <Tooltip title="重命名">
                  <IconButton
                    size="small"
                    aria-label="重命名"
                    sx={{ flexShrink: 0 }}
                    onClick={(event) => {
                      event.stopPropagation();
                      startRename(playlist.id, playlist.name);
                    }}
                  >
                    <EditIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="删除歌单">
                  <IconButton
                    size="small"
                    aria-label="删除歌单"
                    color="error"
                    sx={{ flexShrink: 0 }}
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
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {showFavorites ? (
          <>
            <Typography variant="subtitle1" noWrap sx={{ p: { xs: 1.5, sm: 2 }, pb: 1 }}>我喜欢（{favorites.length}）</Typography>
            <Divider />
            <div className="min-h-0 min-w-0 flex-1">
              <SongList songs={favorites} emptyTitle="还没有收藏歌曲" emptyDescription="在歌曲列表菜单中收藏喜欢的歌曲" />
            </div>
          </>
        ) : current ? (
          <>
            <Typography variant="subtitle1" noWrap sx={{ p: { xs: 1.5, sm: 2 }, pb: 1 }}>{current.name}</Typography>
            <Divider />
            {currentSongs.length === 0 ? (
              <EmptyState title="歌单还是空的" description="在歌曲列表菜单中，将歌曲加入此歌单" />
            ) : (
              <List className="min-h-0 min-w-0 flex-1 overflow-auto">
                {currentSongs.map((song) => (
                  <ListItemButton
                    key={song.id}
                    divider
                    sx={{ minWidth: 0, overflow: 'hidden', px: { xs: 1, sm: 2 } }}
                    onClick={() => { if (coarsePointer) usePlayerStore.getState().play(song, currentSongs); }}
                    onDoubleClick={() => usePlayerStore.getState().play(song, currentSongs)}
                  >
                    <ListItemText
                      primary={song.title}
                      secondary={`${song.artist} · ${formatTime(song.duration)}`}
                      primaryTypographyProps={{ noWrap: true }}
                      secondaryTypographyProps={{ noWrap: true }}
                      sx={{ minWidth: 0, mr: 1 }}
                    />
                    <Tooltip title="从歌单移出">
                      <IconButton
                        size="small"
                        aria-label="从歌单移出"
                        sx={{ flexShrink: 0 }}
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
          <EmptyState title="选择一个歌单" description="新建歌单，或在歌曲列表菜单中将歌曲加入已有歌单" />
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
