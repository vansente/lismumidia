import { useEffect, useState, type MouseEvent } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import RepeatIcon from '@mui/icons-material/Repeat';
import RepeatOneIcon from '@mui/icons-material/RepeatOne';
import ShuffleIcon from '@mui/icons-material/Shuffle';
import type { PlayMode, Song } from '@shared/types/models';
import { usePlayerStore } from '../../store/playerStore';
import { usePlaylistStore } from '../../store/playlistStore';
import { audioController } from '../../hooks/useAudioPlayer';
import { api } from '../../api';
import { createSearchContextMenuHandlers } from '../../utils/searchContextMenu';
import { showToast } from '../common/ToastHost';
import SongContextMenu from '../library/SongContextMenu';
import ProgressBar from './ProgressBar';
import VolumeControl from './VolumeControl';

const MODE_LABELS: Record<PlayMode, string> = {
  sequence: '顺序播放',
  'single-loop': '单曲循环',
  'list-loop': '列表循环',
  random: '随机播放',
};
const MODE_ORDER: PlayMode[] = ['sequence', 'list-loop', 'single-loop', 'random'];

/** 完整播放控制条（供宽屏/播放页复用；裁剪迷你悬浮窗、EQ、桌面歌词入口） */
export default function PlayerBar(): JSX.Element {
  const playing = usePlayerStore((state) => state.playing);
  const mode = usePlayerStore((state) => state.mode);
  const setMode = usePlayerStore((state) => state.setMode);
  const current = usePlayerStore((state) => state.current);
  const playlists = usePlaylistStore((state) => state.playlists);
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [menuSong, setMenuSong] = useState<Song | null>(null);

  useEffect(() => {
    setMenuAnchor(null);
    setMenuSong(null);
  }, [current?.id]);

  const handleSongContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    if (!current) {
      return;
    }
    event.preventDefault();
    setMenuAnchor({ x: event.clientX, y: event.clientY });
    setMenuSong(current);
  };

  const replayCurrent = (song: Song): void => {
    if (song.source !== 'local' && !song.remoteUrl) {
      void api.source.resolve(song).then((url) => {
        usePlayerStore.getState().setCurrentRemoteUrl(url);
        audioController.seek(0);
        audioController.play();
      }).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : '无法重新播放该歌曲');
      });
      return;
    }
    audioController.seek(0);
    audioController.play();
  };

  const contextMenuHandlers = createSearchContextMenuHandlers({
    play: replayCurrent,
    toggleFavorite: (song) => usePlaylistStore.getState().toggleFavorite(song),
    addSong: (playlistId, song) => usePlaylistStore.getState().addSong(playlistId, song),
    appendToQueue: (song) => usePlayerStore.getState().appendToQueue(song),
    playNext: (song) => usePlayerStore.getState().playNext(song),
    playlists,
    notify: showToast,
  });

  const cycleMode = (): void => {
    const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
    setMode(next);
    showToast(`播放模式：${MODE_LABELS[next]}`, 'success');
  };

  return (
    <footer className="flex h-16 shrink-0 items-center gap-3 border-t border-divider/20 bg-panel/80 px-4">
      <div
        className="w-40 min-w-0 shrink-0 cursor-default select-none"
        onContextMenu={handleSongContextMenu}
        title={current ? `${current.title} · ${current.artist}（右键更多操作）` : '未播放'}
        aria-label="当前播放歌曲信息"
      >
        <div className="truncate text-xs font-medium text-foreground">{current?.title ?? '未播放'}</div>
        <div className="truncate text-[11px] text-muted">{current?.artist ?? '—'}</div>
      </div>

      <div className="flex w-72 shrink-0 items-center gap-1">
        <Tooltip title="上一曲">
          <IconButton onClick={() => audioController.prev()} aria-label="上一曲">
            <SkipPreviousIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={playing ? '暂停' : '播放'}>
          <IconButton
            onClick={audioController.toggle}
            color="primary"
            sx={{ bgcolor: 'rgb(var(--app-accent) / 0.14)' }}
            aria-label={playing ? '暂停' : '播放'}
          >
            {playing ? <PauseIcon /> : <PlayArrowIcon />}
          </IconButton>
        </Tooltip>
        <Tooltip title="下一曲">
          <IconButton onClick={() => usePlayerStore.getState().next()} aria-label="下一曲">
            <SkipNextIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={`播放模式：${MODE_LABELS[mode]}`}>
          <IconButton onClick={cycleMode} size="small" aria-label="播放模式">
            {mode === 'single-loop' ? <RepeatOneIcon fontSize="small" /> :
              mode === 'random' ? <ShuffleIcon fontSize="small" /> :
                <RepeatIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      </div>

      <ProgressBar />
      <VolumeControl />

      <SongContextMenu
        anchor={menuAnchor}
        song={menuSong}
        playlists={playlists}
        onClose={() => { setMenuAnchor(null); setMenuSong(null); }}
        showDelete={false}
        playLabel="重新播放"
        {...contextMenuHandlers}
      />
    </footer>
  );
}
