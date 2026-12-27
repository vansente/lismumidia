import { useEffect, useRef, type ChangeEvent, type CSSProperties, type MutableRefObject } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import StopIcon from '@mui/icons-material/Stop';
import SkipPreviousIcon from '@mui/icons-material/SkipPrevious';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import CloseIcon from '@mui/icons-material/Close';
import type { MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';
import type { EqualizerPreset } from '@shared/types/models';
import {
  EQUALIZER_LABELS,
  EQUALIZER_PRESETS,
} from '@shared/utils/equalizer';
import {
  SPECTRUM_BAND_COUNT,
  normalizeSpectrumPayload,
  spectrumBarColor,
} from '@shared/utils/audioLevel';
import { formatTime } from '../../utils/format';

export interface MiniControlBarProps {
  state: PlayerStateSnapshot;
  command: (command: MiniCommand) => void;
  close: () => void;
  /** UPGRADE5：16 段频谱 ref；可选以兼容只传单值的旧调用方 */
  spectrumRef?: MutableRefObject<number[]>;
  /** 旧单值能量 ref（0..1），自动展开为 16 段均匀能量 */
  audioLevelRef?: MutableRefObject<number>;
}

const ZERO_BANDS = Array(SPECTRUM_BAND_COUNT).fill(0);

/** 迷你窗控制栏：只发命令、只渲染下行快照，不直接修改播放状态 */
export default function MiniControlBar({
  state,
  command,
  close,
  spectrumRef,
  audioLevelRef,
}: MiniControlBarProps): JSX.Element {
  const progressPercent = state.duration > 0
    ? Math.max(0, Math.min(100, (state.progress / state.duration) * 100))
    : 0;
  /** 旧律动发光层：保留既有 DOM 契约（transform/opacity），作为频谱背后的柔和光晕 */
  const decorRef = useRef<HTMLDivElement | null>(null);
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dotRefs = useRef<(HTMLDivElement | null)[]>([]);

  /**
   * UPGRADE5 REQ-1：16 柱 + 16 光点 rAF 直改 DOM，绝不高频 setState。
   * 读取 spectrumRef（旧单值 ref 展开为均匀能量）；暂停/无歌曲/reduced-motion 归零。
   * 光晕层沿用旧单值换算，保持既有 DOM 行为与测试契约零回归。
   */
  useEffect(() => {
    let rafId = 0;
    let reducedMotion = false;
    try {
      reducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reducedMotion = false;
    }

    const readBands = (): number[] => {
      if (spectrumRef) {
        return normalizeSpectrumPayload(spectrumRef.current);
      }
      if (audioLevelRef) {
        return normalizeSpectrumPayload(audioLevelRef.current);
      }
      return ZERO_BANDS;
    };

    const render = (): void => {
      const active = state.playing && !reducedMotion;
      const bands = active ? readBands() : ZERO_BANDS;

      for (let index = 0; index < SPECTRUM_BAND_COUNT; index += 1) {
        const level = bands[index] ?? 0;
        const bar = barRefs.current[index];
        if (bar) {
          bar.style.height = `${2 + level * 40}px`;
          bar.style.opacity = String(0.45 + level * 0.55);
        }
        const dot = dotRefs.current[index];
        if (dot) {
          dot.style.opacity = String(0.15 + level * 0.85);
          dot.style.transform = `scale(${(0.6 + level * 0.9).toFixed(3)})`;
        }
      }

      const decor = decorRef.current;
      if (decor) {
        const legacyLevel = active
          ? (audioLevelRef?.current ?? bands.reduce((sum, value) => sum + value, 0) / bands.length)
          : 0;
        const scale = 1 + legacyLevel * 0.35;
        const translateY = -legacyLevel * 10;
        decor.style.transform = `translateY(${translateY}px) scale(${scale})`;
        decor.style.opacity = String(0.25 + legacyLevel * 0.75);
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [spectrumRef, audioLevelRef, state.playing]);

  const seek = (event: ChangeEvent<HTMLInputElement>): void => {
    command({ type: 'seek', value: Number(event.target.value) });
  };

  return (
    <div className="relative flex h-full flex-col bg-panel text-foreground" style={{ WebkitAppRegion: 'drag' } as CSSProperties}>
      <div className="flex h-7 shrink-0 items-center justify-between border-b border-divider/20 px-2 text-xs text-accent">
        <span>♪ lismumidia</span>
        <button
          type="button"
          className="no-drag cursor-pointer border-none bg-transparent text-foreground/80"
          onClick={close}
          aria-label="关闭迷你窗"
        >
          <CloseIcon sx={{ fontSize: 15 }} />
        </button>
      </div>

      {/* 旧律动光晕：pointer-events:none，不遮挡任何交互；21~40px 的频谱柱在其上方绘制 */}
      <div
        ref={decorRef}
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-9 h-8 w-8 rounded-full"
        style={{
          transform: 'translateY(0px) scale(1)',
          opacity: 0.25,
          background: 'radial-gradient(circle, rgb(var(--app-accent) / 0.55) 0%, transparent 70%)',
          willChange: 'transform, opacity',
        }}
      />

      {/* REQ-1：16 柱频谱 + 柱底光点，固定 44px 高，不挤压曲名/进度/控制/音量 */}
      <div
        data-spectrum="true"
        className="pointer-events-none flex h-11 shrink-0 items-end justify-center gap-[3px] px-3 pb-1"
        aria-label="音频频谱"
      >
        {Array.from({ length: SPECTRUM_BAND_COUNT }, (_, index) => (
          <div key={index} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
            <div
              ref={(node) => { barRefs.current[index] = node; }}
              className="pointer-events-none w-full rounded-t-sm"
              style={{
                height: '2px',
                opacity: 0.45,
                backgroundColor: spectrumBarColor(index),
                willChange: 'height, transform, opacity',
              }}
            />
            <div
              ref={(node) => { dotRefs.current[index] = node; }}
              className="pointer-events-none mt-0.5 h-1 w-1 rounded-full"
              style={{
                opacity: 0.15,
                backgroundColor: spectrumBarColor(index),
                transform: 'scale(0.6)',
                willChange: 'transform, opacity',
              }}
            />
          </div>
        ))}
      </div>

      <div className="min-h-0 flex-1 px-3 pb-1">
        <div className="truncate text-sm font-medium" title={state.current?.title ?? ''}>
          {state.current?.title ?? '暂无播放歌曲'}
        </div>
        <div className="truncate text-xs text-muted" title={state.current?.artist ?? ''}>
          {state.current?.artist ?? '—'}
        </div>

        <div className="mt-1 h-0.5 w-full overflow-hidden rounded bg-foreground/10">
          <div className="h-full bg-accent" style={{ width: `${progressPercent}%` }} />
        </div>

        <div className="mt-1 flex items-center gap-2">
          <span className="w-9 text-right text-[10px] text-muted">{formatTime(state.progress)}</span>
          <input
            className="no-drag h-1 min-w-0 flex-1 accent-accent"
            type="range"
            min={0}
            max={Math.max(1, Math.floor(state.duration))}
            step={1}
            value={Math.min(state.progress, Math.max(1, Math.floor(state.duration)))}
            onChange={seek}
            aria-label="播放进度"
          />
          <span className="w-9 text-[10px] text-muted">{formatTime(state.duration)}</span>
        </div>

        <div className="no-drag mt-1 flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <Tooltip title="上一首">
              <IconButton size="small" onClick={() => command({ type: 'prev' })} aria-label="上一首">
                <SkipPreviousIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={state.playing ? '暂停' : '播放'}>
              <IconButton
                size="small"
                color="primary"
                onClick={() => command({ type: 'toggle' })}
                aria-label={state.playing ? '暂停' : '播放'}
              >
                {state.playing ? <PauseIcon fontSize="small" /> : <PlayArrowIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
            <Tooltip title="停止（回到开头）">
              <IconButton size="small" onClick={() => command({ type: 'stop' })} aria-label="停止">
                <StopIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title="下一首">
              <IconButton size="small" onClick={() => command({ type: 'next' })} aria-label="下一首">
                <SkipNextIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </div>
          <select
            className="no-drag max-w-[92px] rounded border border-divider/20 bg-elevated px-1 py-0.5 text-[11px] text-foreground"
            value={state.equalizerPreset}
            onChange={(event) => command({ type: 'equalizer', value: event.target.value })}
            aria-label="音效预设"
          >
            {(Object.keys(EQUALIZER_PRESETS) as EqualizerPreset[]).map((preset) => (
              <option key={preset} value={preset}>{EQUALIZER_LABELS[preset]}</option>
            ))}
          </select>
        </div>

        <div className="no-drag mt-1 flex items-center gap-2">
          <span className="text-[10px] text-muted">音量</span>
          <input
            className="h-1 flex-1 accent-accent"
            type="range"
            min={0}
            max={100}
            value={state.volume}
            onChange={(event) => command({ type: 'volume', value: Number(event.target.value) })}
            aria-label="音量"
          />
          <span className="w-7 text-right text-[10px] text-muted">{state.volume}</span>
        </div>
      </div>
    </div>
  );
}
