import MainLayout from './components/layout/MainLayout';
import ToastHost from './components/common/ToastHost';

/** 安卓端单 WebView：主布局 + App 内常驻迷你条 + Toast 宿主 */
export default function App(): JSX.Element {
  return (
    <>
      <MainLayout />
      <ToastHost />
    </>
  );
}
