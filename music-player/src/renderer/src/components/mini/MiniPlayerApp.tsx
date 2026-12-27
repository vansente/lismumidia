import { useEffect } from 'react';
import { useMiniPlayer } from '../../hooks/useMiniPlayer';
import { useSettingsStore } from '../../store/settingsStore';
import MiniControlBar from './MiniControlBar';

/** ?window=mini 分流入口：独立悬浮窗只渲染控制栏，不挂载播放器/歌词/设置 */
export default function MiniPlayerApp(): JSX.Element {
  const { state, command, close, spectrumRef, audioLevelRef } = useMiniPlayer();

  // 迷你窗也读取持久化主题色，外观自然跟随主窗口（REQ-6b）
  useEffect(() => {
    if (!useSettingsStore.getState().ready) {
      void useSettingsStore.getState().load();
    }
  }, []);

  return (
    <MiniControlBar
      state={state}
      command={command}
      close={close}
      spectrumRef={spectrumRef}
      audioLevelRef={audioLevelRef}
    />
  );
}
