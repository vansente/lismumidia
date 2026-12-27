import { Typography } from '@mui/material';
import { usePlaylistStore } from '../store/playlistStore';
import SongList from '../components/library/SongList';

/** 我喜欢：收藏歌曲列表 */
export default function FavoritesPage(): JSX.Element {
  const favorites = usePlaylistStore((state) => state.favorites);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Typography variant="h6" sx={{ px: 4, py: 2 }}>我喜欢（{favorites.length}）</Typography>
      <div className="min-h-0 flex-1">
        <SongList songs={favorites} />
      </div>
    </div>
  );
}
