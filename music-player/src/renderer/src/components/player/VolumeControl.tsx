import { IconButton, Slider, Tooltip } from '@mui/material';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import { usePlayerStore } from '../../store/playerStore';

/** 音量滑块与静音切换 */
export default function VolumeControl(): JSX.Element {
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const toggleMute = usePlayerStore((state) => state.toggleMute);

  return (
    <div className="flex w-36 items-center gap-1">
      <Tooltip title={muted ? '取消静音' : '静音'}>
        <IconButton size="small" onClick={toggleMute} aria-label="静音">
          {muted || volume === 0 ? <VolumeOffIcon fontSize="small" /> : <VolumeUpIcon fontSize="small" />}
        </IconButton>
      </Tooltip>
      <Slider
        size="small"
        value={muted ? 0 : volume}
        min={0}
        max={100}
        onChange={(_event, value) => setVolume(Number(value))}
        aria-label="音量"
      />
    </div>
  );
}
