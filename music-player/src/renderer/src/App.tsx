import DesktopLyricApp from './components/lyric/DesktopLyricApp';
import MiniPlayerApp from './components/mini/MiniPlayerApp';
import MainLayout from './components/layout/MainLayout';
import ToastHost from './components/common/ToastHost';

/** 主窗口 / 迷你窗 / 桌面歌词窗共用同一 React 应用，通过 ?window= 分流 */
export default function App(): JSX.Element {
  const windowKind = new URLSearchParams(window.location.search).get('window');
  if (windowKind === 'lyric') {
    return <DesktopLyricApp />;
  }
  if (windowKind === 'mini') {
    return <MiniPlayerApp />;
  }
  return (
    <>
      <MainLayout />
      <ToastHost />
    </>
  );
}
