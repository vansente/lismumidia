import { useCallback, useEffect, useRef, useState } from 'react';
import type { MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';
import { normalizeSpectrumPayload } from '@shared/utils/audioLevel';
import { createEmptySnapshot, isNewerSnapshot } from '@shared/utils/miniState';
import { api } from '../api';

export interface MiniPlayerHook {
  state: PlayerStateSnapshot;
  command: (command: MiniCommand) => void;
  close: () => void;
  /** UPGRADE5 REQ-1：16 段频谱存 ref，高频更新不触发 React 重渲染 */
  spectrumRef: React.MutableRefObject<number[]>;
  /** 旧单值能量兼容别名（取 16 段均值），既有调用方/测试无需改动 */
  audioLevelRef: React.MutableRefObject<number>;
}

/** 迷你窗只读状态镜像：sequence 防乱序，命令上行后只等待主窗口状态回推 */
export function useMiniPlayer(): MiniPlayerHook {
  const [state, setState] = useState<PlayerStateSnapshot>(() => createEmptySnapshot());
  const lastRef = useRef<PlayerStateSnapshot | null>(null);
  const spectrumRef = useRef<number[]>(normalizeSpectrumPayload(null));
  const audioLevelRef = useRef<number>(0);

  useEffect(() => {
    let mounted = true;
    const accept = (snapshot: PlayerStateSnapshot | null): void => {
      if (!snapshot || !mounted || !isNewerSnapshot(snapshot, lastRef.current)) {
        return;
      }
      lastRef.current = snapshot;
      setState(snapshot);
    };
    void api.mini.getState().then(accept);
    const unsubscribeState = api.on.miniState(accept);
    // REQ-8 / UPGRADE5：订阅轻量频谱事件，写 ref 不触发重渲染；旧单值载荷自动降级
    const unsubscribeLevel = api.on.miniAudioLevel((levels: number[]) => {
      const bands = normalizeSpectrumPayload(levels);
      spectrumRef.current = bands;
      audioLevelRef.current = bands.reduce((sum, value) => sum + value, 0) / bands.length;
    });
    return () => {
      mounted = false;
      unsubscribeState();
      unsubscribeLevel();
    };
  }, []);

  const command = useCallback((next: MiniCommand): void => {
    void api.mini.command(next);
  }, []);

  const close = useCallback((): void => {
    void api.mini.close();
  }, []);

  return { state, command, close, spectrumRef, audioLevelRef };
}
