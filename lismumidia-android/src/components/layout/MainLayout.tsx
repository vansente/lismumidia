import { useEffect, useState } from 'react';
import { Divider } from '@mui/material';
import { api } from '../../api';
import Sidebar, { type PageKey } from './Sidebar';
import CoverPanel from '../nowplaying/CoverPanel';
import TrackInfo from '../nowplaying/TrackInfo';
import LyricView from '../lyric/LyricView';
import SettingsDialog from '../settings/SettingsDialog';
import MiniControlBar from '../mini/MiniControlBar';
import FavoritesPage from '../../pages/FavoritesPage';
import PlaybackPage from '../../pages/PlaybackPage';
import PlaylistPage from '../../pages/PlaylistPage';
import OnlineSourcesPage from '../../pages/OnlineSourcesPage';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { useLyrics } from '../../hooks/useLyrics';
import { useIpcEvents } from '../../hooks/useIpcEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useLibraryStore } from '../../store/libraryStore';
import { usePlaylistStore } from '../../store/playlistStore';
import { usePlayerStore } from '../../store/playerStore';
import { shouldHideRightAside } from '../../utils/layout';

/** 安卓端主界面：顶部导航 + 内容区 + 宽屏右侧歌词栏 + App 内常驻迷你条 */
export default function MainLayout(): JSX.Element {
  const [page, setPage] = useState<PageKey>('playback');

  useAudioPlayer();
  useLyrics();
  useIpcEvents();

  useEffect(() => {
    const onNavigate = (event: Event): void => {
      setPage((event as CustomEvent<PageKey>).detail);
    };
    const onOpenSettings = (): void => {
      useSettingsStore.getState().openDialog();
    };
    window.addEventListener('app:navigate', onNavigate);
    window.addEventListener('app:open-settings', onOpenSettings);
    return () => {
      window.removeEventListener('app:navigate', onNavigate);
      window.removeEventListener('app:open-settings', onOpenSettings);
    };
  }, []);

  useEffect(() => {
    void useSettingsStore.getState().load().then(() => {
      const settings = useSettingsStore.getState().settings;
      usePlayerStore.getState().setVolume(settings.volume);
      usePlayerStore.getState().setMode(settings.playMode);
    });
    void useLibraryStore.getState().reload();
    void usePlaylistStore.getState().reload();
    /**
     * 重启续播：读取上次播放记录（曲目/队列/进度），
     * 恢复曲目与队列，并在元数据加载后定位到上次进度；上次处于播放中则自动续播。
     */
    void api.playlist.loadPlaybackState().then((saved) => {
      if (!saved || !saved.song || saved.queue.length === 0) {
        void usePlayerStore.getState().setPlaying(false);
        return;
      }
      const player = usePlayerStore.getState();
      player.restoreQueue(saved.queue);
      if (saved.currentIndex >= 0 && saved.queue[saved.currentIndex]) {
        // 重启续播关键修复：不把上次会话的过期 remoteUrl 写回 store。
        // playQueue 内部通过 stripStaleRemoteUrl 清洗 current 的 remoteUrl，
        // 使 useAudioPlayer 切歌链路先查 mushc 缓存，命中直接用 file:// 播放，
        // 未命中再走联网解析，避免重启后端口变化导致失效代理地址绕过缓存。
        usePlayerStore.getState().playQueue([...saved.queue], saved.currentIndex);
        if (saved.progress > 0) {
          usePlayerStore.getState().setProgress(saved.progress);
        }
        if (saved.playing) {
          void usePlayerStore.getState().setPlaying(true);
        } else {
          void usePlayerStore.getState().setPlaying(false);
        }
      }
    }).catch(() => undefined);
  }, []);

  const ready = useSettingsStore((state) => state.ready);
  const volume = usePlayerStore((state) => state.volume);
  const mode = usePlayerStore((state) => state.mode);
  useEffect(() => {
    if (!ready) {
      return;
    }
    const settings = useSettingsStore.getState().settings;
    if (settings.volume !== volume || settings.playMode !== mode) {
      void useSettingsStore.getState().patch({ volume, playMode: mode });
    }
  }, [ready, volume, mode]);

  const content = (() => {
    switch (page) {
      case 'favorites': return <FavoritesPage />;
      case 'playback': return <PlaybackPage />;
      case 'playlists': return <PlaylistPage />;
      case 'online': return <OnlineSourcesPage />;
      default: return <PlaybackPage />;
    }
  })();

  return (
    <div className="flex h-screen w-screen flex-col bg-transparent text-foreground">
      <Sidebar current={page} onNavigate={setPage} />
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 bg-transparent">{content}</main>
        {shouldHideRightAside(page) ? null : (
          <aside className="hidden w-[300px] shrink-0 flex-col border-l border-divider/20 bg-panel/80 p-4 lg:flex">
            <CoverPanel />
            <TrackInfo />
            <Divider sx={{ my: 1 }} />
            <LyricView />
          </aside>
        )}
      </div>
      <MiniControlBar />
      <SettingsDialog />
    </div>
  );
}
