import { useEffect, useState, type MouseEvent } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import RepeatIcon from '@mui/icons-material/Repeat';
import RepeatOneIcon from '@mui/icons-material/RepeatOne';
import ShuffleIcon from '@mui/icons-material/Shuffle';
import LyricsIcon from '@mui/icons-material/Lyrics';
import PictureInPictureAltIcon from '@mui/icons-material/PictureInPictureAlt';
import EqualizerIcon from '@mui/icons-material/Equalizer';
import type { PlayMode, Song } from '@shared/types/models';
import { usePlayerStore } from '../../store/playerStore';
import { useLyricStore } from '../../store/lyricStore';
import { useSettingsStore } from '../../store/settingsStore';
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

/** 底部播放控制条：播放/切歌/进度/音量/模式/歌词开关 */
export default function PlayerBar(): JSX.Element {
  const playing = usePlayerStore((state) => state.playing);
  const mode = usePlayerStore((state) => state.mode);
  const setMode = usePlayerStore((state) => state.setMode);
  const current = usePlayerStore((state) => state.current);
  const desktopEnabled = useLyricStore((state) => state.desktopEnabled);
  const playlists = usePlaylistStore((state) => state.playlists);
  const [miniOpen, setMiniOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [menuSong, setMenuSong] = useState<Song | null>(null);

  // 迷你窗可从自身关闭按钮关闭，主进程广播 MINI_CLOSED 后同步按钮状态，避免下次点击变成「再关一次」
  useEffect(() => api.on.miniClosed(() => setMiniOpen(false)), []);

  // 切歌时关闭当前播放菜单，避免菜单停留在上一首歌上
  useEffect(() => {
    setMenuAnchor(null);
    setMenuSong(null);
  }, [current?.id]);

  /** 紧凑歌曲信息区右键：记录纯 {x,y} 锚点与当前 Song 快照 */
  const handleSongContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    if (!current) {
      return;
    }
    event.preventDefault();
    setMenuAnchor({ x: event.clientX, y: event.clientY });
    setMenuSong(current);
  };

  /**
   * 当前播放曲「重新播放」：回到开头后复用 audioController.play()，
   * 绝不调用 playSolo / 切歌 effect / equalizerEngine.attach，保持音频图与手势栈不变。
   */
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

  const toggleMini = (): void => {
    const next = !miniOpen;
    setMiniOpen(next);
    if (next) {
      void api.mini.open();
    } else {
      void api.mini.close();
    }
  };

  const cycleMode = (): void => {
    const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
    setMode(next);
    showToast(`播放模式：${MODE_LABELS[next]}`, 'success');
  };

  const toggleDesktopLyric = (): void => {
    const store = useLyricStore.getState();
    if (store.desktopEnabled) {
      api.lyric.close().then(() => {
        useLyricStore.getState().setDesktopEnabled(false);
      }).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : '关闭桌面歌词失败');
      });
    } else {
      api.lyric.open().then(() => {
        useLyricStore.getState().setDesktopEnabled(true);
        showToast('桌面歌词已开启', 'success');
      }).catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : '开启桌面歌词失败');
      });
    }
  };

  return (
    <footer className="flex h-16 shrink-0 items-center gap-3 border-t border-divider/20 bg-panel/80 px-4">
      {/* UPGRADE5 REQ-3：紧凑「歌名 · 歌手」右键区，不改播放按钮布局 */}
      <div
        className="w-40 min-w-0 shrink-0 cursor-default select-none"
        onContextMenu={handleSongContextMenu}
        title={current ? `${current.title} · ${current.artist}（右键更多操作）` : '未播放'}
        aria-label="当前播放歌曲信息"
      >
        <div className="truncate text-xs font-medium text-foreground">
          {current?.title ?? '未播放'}
        </div>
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

      <div className="flex shrink-0 items-center gap-2">
        <VolumeControl />
        <Tooltip title={miniOpen ? '关闭迷你窗' : '打开迷你悬浮窗'}>
          <IconButton
            size="small"
            onClick={toggleMini}
            color={miniOpen ? 'primary' : 'default'}
            aria-label="迷你悬浮窗"
          >
            <PictureInPictureAltIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="音效设置">
          <IconButton
            size="small"
            onClick={() => useSettingsStore.getState().openDialog()}
            aria-label="音效设置"
          >
            <EqualizerIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title={desktopEnabled ? '关闭桌面歌词' : '开启桌面歌词'}>
          <IconButton
            size="small"
            onClick={toggleDesktopLyric}
            color={desktopEnabled ? 'primary' : 'default'}
            disabled={!current}
            aria-label="桌面歌词"
          >
            <LyricsIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </div>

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
