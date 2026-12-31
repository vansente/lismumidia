import { useMemo, useState } from 'react';
import { TextField, Typography } from '@mui/material';
import { usePlaylistStore } from '../store/playlistStore';
import SongList from '../components/library/SongList';

/** 我喜欢：收藏歌曲列表，支持按歌名/歌手本地检索 */
export default function FavoritesPage(): JSX.Element {
  const favorites = usePlaylistStore((state) => state.favorites);
  const [keyword, setKeyword] = useState('');

  const filtered = useMemo(() => {
    const trimmed = keyword.trim().toLowerCase();
    if (!trimmed) {
      return favorites;
    }
    return favorites.filter((song) =>
      song.title.toLowerCase().includes(trimmed) || (song.artist ?? '').toLowerCase().includes(trimmed),
    );
  }, [favorites, keyword]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Typography variant="h6" sx={{ px: 4, py: 2 }}>我喜欢（{favorites.length}）</Typography>
      <div className="px-4 pb-2">
        <TextField
          size="small"
          fullWidth
          value={keyword}
          placeholder="检索已收藏的歌曲（歌名 / 歌手）"
          onChange={(event) => setKeyword(event.target.value)}
          inputProps={{ 'aria-label': '检索收藏歌曲' }}
        />
      </div>
      <div className="min-h-0 flex-1">
        <SongList
          songs={filtered}
          emptyTitle={keyword.trim() ? '没有匹配的歌曲' : '还没有收藏歌曲'}
          emptyDescription={keyword.trim() ? '换个关键词试试，或清空检索条件' : '在搜索结果中点 ♥ 收藏喜欢的歌曲'}
        />
      </div>
    </div>
  );
}
