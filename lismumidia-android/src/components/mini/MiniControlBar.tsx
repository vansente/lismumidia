import { IconButton, Tooltip } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import RepeatIcon from '@mui/icons-material/Repeat';
import RepeatOneIcon from '@mui/icons-material/RepeatOne';
import ShuffleIcon from '@mui/icons-material/Shuffle';
import LyricsIcon from '@mui/icons-material/Lyrics';
import type { PlayMode } from '@shared/types/models';
import { SPECTRUM_BAND_COUNT, spectrumBarColor } from '@shared/utils/audioLevel';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { audioController } from '../../hooks/useAudioPlayer';
import { formatTime } from '../../utils/format';

const MODE_ORDER: PlayMode[] = ['sequence', 'list-loop', 'single-loop', 'random'];
const MODE_LABELS: Record<PlayMode, string> = {
  sequence: '顺序播放',
  'list-loop': '列表循环',
  'single-loop': '单曲循环',
  random: '随机播放',
};

/**
 * 安卓端 App 内底部常驻迷你播放条（零权限，不依赖多窗口）。
 * 出声红线：频谱降级为静态占位条，不做 Web Audio 采样，不含桌面歌词/悬浮窗入口。
 */
export default function MiniControlBar(): JSX.Element {
  const current = usePlayerStore((state) => state.current);
  const playing = usePlayerStore((state) => state.playing);
  const progress = usePlayerStore((state) => state.progress);
  const duration = usePlayerStore((state) => state.duration);
  const mode = usePlayerStore((state) => state.mode);
  const setMode = usePlayerStore((state) => state.setMode);
  const progressPercent = duration > 0 ? Math.max(0, Math.min(100, (progress / duration) * 100)) : 0;

  const cycleMode = (): void => {
    const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
    setMode(next);
  };

  const openPlayback = (): void => {
    window.dispatchEvent(new CustomEvent('app:navigate', { detail: 'playback' }));
  };

  return (
    <footer className="flex h-16 shrink-0 flex-col border-t border-divider/20 bg-panel/90 px-2 pb-1">
      <div className="h-0.5 w-full overflow-hidden rounded bg-foreground/10">
        <div className="h-full bg-accent" style={{ width: `${progressPercent}%` }} />
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={openPlayback}
          className="flex min-w-0 flex-1 cursor-pointer flex-col items-start text-left"
          aria-label="打开播放页"
        >
          <span className="w-full truncate text-xs font-medium text-foreground">
            {current?.title ?? '未播放'}
          </span>
          <span className="w-full truncate text-[11px] text-muted">
            {current?.artist ?? '—'} · {formatTime(progress)} / {formatTime(duration)}
          </span>
        </button>

        {/* 频谱降级：静态装饰条，无 rAF / AnalyserNode */}
        <div className="hidden items-end gap-[2px] sm:flex" aria-hidden="true">
          {Array.from({ length: SPECTRUM_BAND_COUNT }, (_, index) => (
            <span
              key={index}
              className="w-[2px] rounded-sm"
              style={{
                height: `${4 + ((index * 7) % 11)}px`,
                opacity: playing ? 0.7 : 0.3,
                backgroundColor: spectrumBarColor(index),
              }}
            />
          ))}
        </div>

        <div className="flex shrink-0 items-center">
          <Tooltip title="上一曲">
            <IconButton size="small" onClick={() => audioController.prev()} aria-label="上一曲">
              <SkipPreviousIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={playing ? '暂停' : '播放'}>
            <IconButton
              size="small"
              color="primary"
              onClick={() => audioController.toggle()}
              aria-label={playing ? '暂停' : '播放'}
            >
              {playing ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Tooltip title="下一曲">
            <IconButton size="small" onClick={() => usePlayerStore.getState().next()} aria-label="下一曲">
              <SkipNextIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={`播放模式：${MODE_LABELS[mode]}`}>
            <IconButton size="small" onClick={cycleMode} aria-label="播放模式">
              {mode === 'single-loop' ? <RepeatOneIcon fontSize="small" /> :
                mode === 'random' ? <ShuffleIcon fontSize="small" /> :
                  <RepeatIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <Tooltip title="App 内歌词">
            <IconButton
              size="small"
              onClick={openPlayback}
              disabled={!current}
              aria-label="歌词"
            >
              <LyricsIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      </div>
    </footer>
  );
}
