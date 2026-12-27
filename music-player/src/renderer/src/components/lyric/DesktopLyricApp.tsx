import { useEffect } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import type { LyricStyle } from '@shared/types/models';
import { api } from '../../api';
import { useIpcEvents } from '../../hooks/useIpcEvents';
import { useLyricDrag } from '../../hooks/useLyricDrag';
import { useLyricStore } from '../../store/lyricStore';
import { useSettingsStore } from '../../store/settingsStore';
import LyricView from './LyricView';

/** 桌面歌词窗根组件：拖拽条 + 可穿透歌词区域 + 一键关闭 */
export default function DesktopLyricApp(): JSX.Element {
  useIpcEvents({ mode: 'lyric' });
  const dragHandlers = useLyricDrag();
  const settings = useSettingsStore((state) => state.settings);
  const desktopStyle = useLyricStore((state) => state.desktopStyle);
  const payload = useLyricStore((state) => state.remotePayload);
  const style: LyricStyle = desktopStyle ?? settings.lyric;

  useEffect(() => {
    document.documentElement.classList.add('lyric-window');
    void useSettingsStore.getState().load();
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--lyric-font-size', `${style.fontSize}px`);
    document.documentElement.style.setProperty('--lyric-color', style.color);
    document.documentElement.style.setProperty('--lyric-active-color', style.activeColor);
    document.documentElement.style.setProperty('--lyric-line-height', String(style.lineHeight));
  }, [style]);

  return (
    <div className="flex h-screen w-screen flex-col" style={{ opacity: style.opacity }}>
      <div
        className="lyric-drag-bar flex h-7 shrink-0 items-center justify-between rounded-t-lg bg-foreground/10 px-3 text-xs text-white/80"
        onMouseEnter={() => {
          api.lyric.dragStart({ dx: 0, dy: 0, passthrough: false }).catch(() => undefined);
        }}
        onPointerDown={dragHandlers.onPointerDown}
        onPointerMove={dragHandlers.onPointerMove}
        onPointerUp={dragHandlers.onPointerUp}
      >
        <span>♪ 桌面歌词（拖动可移动位置）</span>
        <Tooltip title="关闭桌面歌词">
          <IconButton
            size="small"
            className="no-drag"
            // 阻止 pointerdown 冒泡到拖拽条：否则拖拽条的 setPointerCapture 会把
            // 后续 click 重定向到拖拽条，导致这个关闭按钮的 onClick 永远不触发。
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              api.lyric.close().catch(() => undefined);
            }}
            aria-label="关闭桌面歌词"
          >
            <CloseIcon sx={{ fontSize: 16, color: '#ffffff' }} />
          </IconButton>
        </Tooltip>
      </div>
      <div
        className="flex min-h-0 flex-1 items-stretch justify-center rounded-b-lg bg-black/25 px-2"
        onMouseEnter={() => {
          api.lyric.dragStart({ dx: 0, dy: 0, passthrough: true }).catch(() => undefined);
        }}
      >
        {payload && payload.lines.length > 0 ? (
          <LyricView
            desktop
            lines={payload?.lines ?? []}
            currentIndex={payload?.currentIndex ?? -1}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-white/60">
            等待播放歌曲…
          </div>
        )}
      </div>
    </div>
  );
}
