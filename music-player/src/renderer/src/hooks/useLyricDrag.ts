import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api';

export interface LyricDragHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** 桌面歌词窗拖拽：使用 Pointer Capture，鼠标移出窗口也能持续平移 */
export function useLyricDrag(): LyricDragHandlers {
  const dragging = useRef(false);
  const last = useRef({ x: 0, y: 0 });

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>): void => {
    // 交互控件（如关闭按钮）上按下时不启动拖拽：否则 Pointer Capture 会把后续
    // click 重定向到拖拽条，导致子按钮点击失效。
    if ((event.target as HTMLElement).closest('button, a, input, [role="button"]')) {
      return;
    }
    dragging.current = true;
    last.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    api.lyric.dragStart({ dx: 0, dy: 0, begin: true, passthrough: false }).catch(() => undefined);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    if (!dragging.current) {
      return;
    }
    const dx = event.clientX - last.current.x;
    const dy = event.clientY - last.current.y;
    last.current = { x: event.clientX, y: event.clientY };
    if (dx === 0 && dy === 0) {
      return;
    }
    api.lyric.dragStart({ dx, dy }).catch(() => undefined);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>): void => {
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return { onPointerDown, onPointerMove, onPointerUp };
}
