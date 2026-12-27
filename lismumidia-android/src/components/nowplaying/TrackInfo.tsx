import { Box, Chip, Typography } from '@mui/material';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { formatBitrate } from '../../utils/format';

/** 正在播放的歌曲信息与桌面歌词入口说明 */
export default function TrackInfo(): JSX.Element {
  const song = usePlayerStore((state) => state.current);
  const lyricEnabled = useSettingsStore((state) => state.settings.lyric.enabled);

  return (
    <Box className="flex w-full flex-col gap-1 py-4">
      <Typography variant="h6" noWrap sx={{ color: 'text.primary' }}>
        {song?.title ?? '未播放'}
      </Typography>
      <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
        歌手：{song?.artist || '未知歌手'}
      </Typography>
      <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
        专辑：{song?.album || '未知专辑'}
      </Typography>
      <Box className="mt-2 flex flex-wrap gap-1">
        <Chip size="small" label={song?.source === 'local' ? '本地歌曲' : song?.source === 'bilibili' ? 'B站音源' : '网络音源'} />
        {song?.bitrate ? <Chip size="small" variant="outlined" label={formatBitrate(song.bitrate)} /> : null}
        {lyricEnabled ? <Chip size="small" color="success" variant="outlined" label="桌面歌词已启用" /> : null}
      </Box>
    </Box>
  );
}
