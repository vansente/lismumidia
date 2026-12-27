import { Box, Slider, Typography } from '@mui/material';
import { usePlayerStore } from '../../store/playerStore';
import { audioController } from '../../hooks/useAudioPlayer';
import { formatTime } from '../../utils/format';

/** 播放进度条：拖动提交后跳转，时间显示统一 mm:ss */
export default function ProgressBar(): JSX.Element {
  const progress = usePlayerStore((state) => state.progress);
  const duration = usePlayerStore((state) => state.duration);

  return (
    <Box className="flex flex-1 items-center gap-2 px-3">
      <Typography variant="caption" sx={{ color: 'text.secondary', minWidth: 42 }}>
        {formatTime(progress)}
      </Typography>
      <Slider
        size="small"
        value={Math.min(progress, duration || progress || 0)}
        min={0}
        max={Math.max(duration, 1)}
        step={0.1}
        valueLabelDisplay="off"
        onChangeCommitted={(_event, value) => audioController.seek(Number(value))}
        aria-label="播放进度"
      />
      <Typography variant="caption" sx={{ color: 'text.secondary', minWidth: 42 }}>
        {formatTime(duration)}
      </Typography>
    </Box>
  );
}
