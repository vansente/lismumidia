import { useEffect, useState } from 'react';
import { Divider } from '@mui/material';
import TitleBar from './TitleBar';
import Sidebar, { type PageKey } from './Sidebar';
import PlayerBar from '../player/PlayerBar';
import CoverPanel from '../nowplaying/CoverPanel';
import TrackInfo from '../nowplaying/TrackInfo';
import LyricView from '../lyric/LyricView';
import DateTimeWeather from '../common/DateTimeWeather';
import SettingsDialog from '../settings/SettingsDialog';
import RecommendPage from '../../pages/RecommendPage';
import PlaybackPage from '../../pages/PlaybackPage';
import PlaylistPage from '../../pages/PlaylistPage';
import OnlineSourcesPage from '../../pages/OnlineSourcesPage';
import FavoritesPage from '../../pages/FavoritesPage';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { useLyrics } from '../../hooks/useLyrics';
import { useIpcEvents } from '../../hooks/useIpcEvents';
import { useSettingsStore } from '../../store/settingsStore';
import { useLibraryStore } from '../../store/libraryStore';
import { usePlaylistStore } from '../../store/playlistStore';
import { usePlayerStore } from '../../store/playerStore';
import { shouldHideRightAside } from '../../utils/layout';

/** 主界面：自绘标题栏 + 左侧导航 + 内容区 + 右侧信息栏 + 底部播放条 */
export default function MainLayout(): JSX.Element {
  const [page, setPage] = useState<PageKey>('recommend');

  useAudioPlayer();
  useLyrics();
  useIpcEvents();

  // 标题栏全局搜索回车后跳转到「在线音乐」页（默认展示搜索结果 Tab）
  useEffect(() => {
    const onNavigate = (event: Event): void => {
      setPage((event as CustomEvent<PageKey>).detail);
    };
    window.addEventListener('app:navigate', onNavigate);
    return () => window.removeEventListener('app:navigate', onNavigate);
  }, []);

  useEffect(() => {
    void useSettingsStore.getState().load().then(() => {
      const settings = useSettingsStore.getState().settings;
      usePlayerStore.getState().setVolume(settings.volume);
      usePlayerStore.getState().setMode(settings.playMode);
      void usePlayerStore.getState().setPlaying(false);
    });
    void useLibraryStore.getState().reload();
    void usePlaylistStore.getState().reload();
  }, []);

  // 音量与播放模式变更回写到设置（ready 后执行，避免首帧覆盖磁盘配置）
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
      case 'playback': return <PlaybackPage />;
      case 'favorites': return <FavoritesPage />;
      case 'playlists': return <PlaylistPage />;
      case 'online': return <OnlineSourcesPage />;
      default: return <RecommendPage />;
    }
  })();

  return (
    <div className="flex h-screen w-screen flex-col bg-transparent text-foreground">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar current={page} onNavigate={setPage} />
        <main className="min-w-0 flex-1 bg-transparent">{content}</main>
        {/* 「我的歌单」页隐藏右侧栏，让二级菜单完整平铺；其它页面保持原样 */}
        {shouldHideRightAside(page) ? null : (
          <aside className="flex w-[300px] shrink-0 flex-col border-l border-divider/20 bg-panel/80 p-4">
            <CoverPanel />
            <TrackInfo />
            <Divider sx={{ my: 1 }} />
            <LyricView />
            <Divider sx={{ my: 1 }} />
            <DateTimeWeather />
          </aside>
        )}
      </div>
      <PlayerBar />
      <SettingsDialog />
    </div>
  );
}
