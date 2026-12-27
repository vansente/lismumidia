import { Box } from '@mui/material';
import MusicNoteIcon from '@mui/icons-material/MusicNote';
import { usePlayerStore } from '../../store/playerStore';

/** 专辑封面：本地内嵌/同级 cover.jpg 或网络封面；缺失时显示占位图 */
export default function CoverPanel(): JSX.Element {
  const song = usePlayerStore((state) => state.current);
  const coverUrl = (() => {
    if (!song) {
      return '';
    }
    if (song.coverPath && /^https?:/.test(song.coverPath)) {
      return song.coverPath;
    }
    if (song.coverPath) {
      const normalized = song.coverPath.replace(/\\/g, '/');
      return `file:///${normalized.split('/').map((part, index) =>
        index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)).join('/')}`;
    }
    return '';
  })();

  return (
    <Box className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-divider/20 bg-elevated">
      {coverUrl ? (
        <Box
          component="img"
          src={coverUrl}
          alt="专辑封面"
          sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
          onError={(event) => {
            (event.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
      ) : (
        <MusicNoteIcon sx={{ fontSize: 80, color: 'rgb(var(--app-text) / 0.18)' }} />
      )}
    </Box>
  );
}
