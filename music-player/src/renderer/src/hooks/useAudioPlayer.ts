import { useEffect, useRef } from 'react';
import type {
  EqualizerCustomGains,
  EqualizerPreset,
  PlayMode,
  Settings,
  ShortcutAction,
  Song,
} from '@shared/types/models';
import type { MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';
import {
  MINI_RESUME_EVENT,
  SPECTRUM_BAND_COUNT,
  buildSpectrumBands,
  normalizeAudioLevel,
  shouldEmitLevel,
} from '@shared/utils/audioLevel';
import { isEqualizerPreset } from '@shared/utils/equalizer';
import { sameVisibleStateExceptProgress, shouldPushSnapshot } from '@shared/utils/miniState';
import { api } from '../api';
import { usePlayerStore } from '../store/playerStore';
import { useSettingsStore } from '../store/settingsStore';
import { useLyricStore } from '../store/lyricStore';
import { usePlaylistStore } from '../store/playlistStore';
import { getActiveLyricIndex } from '../utils/lrcParser';
import { showToast } from '../components/common/ToastHost';
import {
  equalizerEngine,
  shouldAttachForExplicitEffects,
  shouldAttachWebAudio,
} from './useEqualizer';

/** 供 useIpcEvents / 托盘 / 快捷键 / 迷你窗调用的播放控制句柄 */
export interface AudioController {
  play: () => void;
  pause: () => void;
  toggle: () => void;
  stop: () => void;
  /** 上一首：先停止当前播放，再切到上一首（避免仅改进度导致音频仍在播、看似无效） */
  prev: () => void;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  setMute: (muted: boolean) => void;
  setMode: (mode: PlayMode) => void;
  applyEqualizer: (preset: EqualizerPreset, customGains?: EqualizerCustomGains) => void;
  /**
   * 歌词状态推送（highlight 索引的唯一权威入口）：
   * force=true 绕过 150ms 节流（seek 后 ≤300ms 内高亮跟上）；
   * timeOverride 用于切歌时按 0 秒重置，避免读到上一首残留的 audio.currentTime。
   */
  pushLyricState: (force?: boolean, timeOverride?: number) => void;
  pushState: () => void;
  handleCommand: (command: MiniCommand) => void;
  handleAction: (action: ShortcutAction) => void;
}

const noop = (): void => undefined;
const PLAY_MODES: readonly PlayMode[] = ['sequence', 'single-loop', 'list-loop', 'random'];

/** 状态镜像推送计数器：单调递增的 sequence 让迷你窗丢弃乱序旧快照 */
let pushSequence = 0;
let lastSnapshot: PlayerStateSnapshot | null = null;
let lastProgressPush = 0;

/** 组装迷你窗可见状态子集；不推送 queue 等大数据 */
function buildPlayerSnapshot(): PlayerStateSnapshot {
  const state = usePlayerStore.getState();
  return {
    current: state.current,
    playing: state.playing,
    progress: state.progress,
    duration: state.duration,
    volume: state.volume,
    muted: state.muted,
    mode: state.mode,
    equalizerPreset: useSettingsStore.getState().settings.equalizerPreset,
    sequence: pushSequence + 1,
  };
}

/** 向上推送状态：非进度变化立即推；纯进度变化 100ms 节流 */
function pushStateToMini(): void {
  const candidate = buildPlayerSnapshot();
  const now = Date.now();
  if (!shouldPushSnapshot(candidate, lastSnapshot, now, lastProgressPush)) {
    return;
  }
  pushSequence = candidate.sequence;
  if (sameVisibleStateExceptProgress(lastSnapshot, candidate)) {
    lastProgressPush = now;
  }
  lastSnapshot = candidate;
  void api.mini.pushState(candidate);
}

/**
 * 将 HTMLMediaElement 的 MediaError 归一化为可反馈的中文原因并写入控制台，
 * 便于区分「网络中断 / 解码失败 / 源不可用（含代理 403/502 的非媒体响应）」。
 */
function describeAudioFailure(audio: HTMLAudioElement, error: unknown): string {
  const code = audio.error?.code ?? 0;
  const detail = error instanceof Error ? error.message : String(error);
  const src = audio.currentSrc || audio.src;
  // REQ-4 AC-4.3：标记来源，便于区分代理流 / 本地缓存 / 本地文件
  const sourceTag = src.includes('/stream/')
    ? 'stream-proxy'
    : src.startsWith('file:')
      ? (src.includes('audio-cache') ? 'cache' : 'local-file')
      : 'remote';
  const codeLabel = code === 2
    ? '网络中断(2)'
    : code === 3
      ? '解码失败(3)'
      : code === 4
        ? '源不可用(4)'
        : '未知(0)';
  console.warn('[音频播放失败]', {
    mediaErrorCode: code,
    mediaErrorCodeLabel: codeLabel,
    mediaErrorMessage: audio.error?.message ?? '',
    sourceTag,
    src,
    detail,
  });
  if (code === 2) {
    return '无法播放：音频网络连接中断，请检查网络或代理服务';
  }
  if (code === 3) {
    return '无法播放：音频解码失败，该格式可能不受支持';
  }
  if (code === 4) {
    return '无法播放：音频源不可用或地址已失效，请重试';
  }
  return '无法开始播放，请检查音频源或点击重试';
}

/**
 * REQ-4 AC-4.1/4.2：统一媒体的加载时序——先设 crossOrigin（http(s) 代理流匿名 CORS），
 * 再赋 src，最后显式 load()。切歌 effect 与缓存兜底共用，杜绝时序漂移导致的
 * 「搜得到却放不出声 / 开 EQ 静音」。
 * 远程 http CDN 直链禁止直接赋值（混合内容），只接受本地回环代理或 file://。
 */
export function setAudioSource(audio: HTMLAudioElement, src: string): void {
  applyCrossOrigin(audio, src);
  audio.src = src;
  audio.load();
}

/**
 * REQ-8：从 AnalyserNode 读取低频能量并归一到 0..1。
 * analyser 缺失 / 跨域流 taint 导致 getByteFrequencyData 抛错时静默返回 0（静止动画）。
 */
export function readAnalyserLevel(analyser: AnalyserNode | null, buffer: Uint8Array<ArrayBuffer> | null): number {
  if (!analyser || !buffer) {
    return 0;
  }
  try {
    analyser.getByteFrequencyData(buffer);
    return normalizeAudioLevel(buffer);
  } catch {
    return 0;
  }
}

/**
 * UPGRADE5 REQ-1：从已接通的 AnalyserNode 读取 16 段频谱能量。
 * 单次 getByteFrequencyData + 对数分桶；taint 抛错/无节点时静默返回全零。
 * 不创建/断开任何音频节点，绝不影响 audio.play() 出声。
 */
export function readAnalyserSpectrum(
  analyser: AnalyserNode | null,
  buffer: Uint8Array<ArrayBuffer> | null,
  bandCount = SPECTRUM_BAND_COUNT,
): number[] {
  if (!analyser || !buffer) {
    return Array(bandCount).fill(0);
  }
  try {
    analyser.getByteFrequencyData(buffer);
    return buildSpectrumBands(buffer, bandCount);
  } catch {
    return Array(bandCount).fill(0);
  }
}

/** 暂停/停止/无歌曲/MINI_CLOSED 时推送的静止基线（16 段全零） */
function zeroSpectrum(): number[] {
  return Array(SPECTRUM_BAND_COUNT).fill(0);
}

/** 模块级控制句柄：挂载 useAudioPlayer 后填充，卸载后回到空实现 */
export const audioController: AudioController = {
  play: noop,
  pause: noop,
  toggle: noop,
  stop: noop,
  prev: noop,
  seek: noop,
  setVolume: noop,
  setMute: noop,
  setMode: noop,
  applyEqualizer: noop,
  pushLyricState: noop,
  pushState: noop,
  handleCommand: noop,
  handleAction: noop,
};

/** Windows 路径 → Chromium 可播放的 file:// URL（保留盘符冒号） */
export function toFileAudioUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const segments = normalized.split('/').map((segment, index) => {
    if (index === 0 && /^[A-Za-z]:$/.test(segment)) {
      return segment;
    }
    return segment ? encodeURIComponent(segment) : segment;
  });
  return `file:///${segments.join('/')}`;
}

/**
 * 远程代理流开启 Web Audio 后必须匿名 CORS，否则会静音；本地 file:// 不设 crossOrigin。
 * 单测中的 FakeAudio 可能不是完整 HTMLAudioElement，故对 DOM 方法做运行时保护。
 */
function applyCrossOrigin(audio: HTMLAudioElement, src: string): void {
  try {
    if (/^https?:\/\//i.test(src)) {
      audio.crossOrigin = 'anonymous';
    } else if (typeof audio.removeAttribute === 'function') {
      audio.removeAttribute('crossorigin');
    }
  } catch {
    // 非标准音频实现（测试替身）忽略 CORS 属性设置
  }
}

/**
 * 播放失败时的本地缓存兜底：
 * 主进程 resolve 内部已有一层回退，这里覆盖「解析成功但流地址随后失效」与音源临时不可用。
 */
async function tryPlayCachedAudio(audio: HTMLAudioElement, song: Song): Promise<boolean> {
  if (song.source === 'local' || audio.src.startsWith('file:')) {
    return false;
  }
  try {
    const cached = await api.cache.get(song);
    if (!cached?.url) {
      return false;
    }
    // 缓存命中是 file:// 本地文件，不设 crossOrigin，避免同源策略副作用
    setAudioSource(audio, cached.url);
    showToast('音源失效，已使用本地缓存播放', 'success');
    if (usePlayerStore.getState().playing) {
      void equalizerEngine.resume();
      await audio.play().catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  }
}

/** 播放引擎：渲染进程中唯一的 HTMLAudioElement，驱动 store 与歌词状态 */
export function useAudioPlayer(): void {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastPushRef = useRef(0);
  /** 首次挂载不算「切歌」，避免消耗节流窗口；后续 currentId 变化才强制重置索引 */
  const firstSongEffectRef = useRef(true);
  const currentId = usePlayerStore((state) => state.current?.id ?? null);
  const playing = usePlayerStore((state) => state.playing);
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);
  // REQ-8：律动开关（默认开，老配置缺键视为开启）
  const miniMotionEnabled = useSettingsStore((state) => state.settings.miniRhythmMotionEnabled !== false);

  // 初始化音频元素与事件监听
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;
    /**
     * BUGFIX-MOTION：attach 与 resume 统一在「真实用户手势」中完成，且早于 audio.play()。
     *
     * 启动时（模块初始化 / 切歌 effect）绝不 attach——上一轮 §34 的教训是 ctx 若 suspended，
     * play() 虽 resolve、时长可读，但媒体时钟冻结在 0 且无声。这里由 play() 与 window
     * pointerdown/keydown 两条手势入口触发：pointerdown 先于 click 发生，因此「点歌曲列表」
     * 这种不经 audioController.play() 的路径也能在手势栈内完成 attach + resume。
     * 默认设置（律动开）在此拿到 AnalyserNode；关闭律动且 EQ off 时判据为 false，直连播放。
     */
    const ensureWebAudio = (): void => {
      const settings = useSettingsStore.getState().settings;
      if (shouldAttachWebAudio(settings)) {
        equalizerEngine.ensureAttached(audio, settings);
      }
      // resume 必须同步发生在用户手势调用栈内，不能放到 await 之后
      void equalizerEngine.resume();
    };
    /** 通用手势解锁：任何点击/按键都在手势栈内补做 attach + resume（律动/音效场景） */
    const unlockOnGesture = (): void => {
      ensureWebAudio();
    };
    window.addEventListener('pointerdown', unlockOnGesture);
    window.addEventListener('keydown', unlockOnGesture);

    /**
     * BUGFIX-MOTION：设置开关只更新设置 + 音效参数，绝不直接接管「正在播放」的元素。
     *
     * - 已 attach：仅改参数并 resume，不重复 createMediaElementSource；
     * - 未 attach 且暂停：开关点击本身是手势，可安全 attach；
     * - 未 attach 且正在播放：pause → attach → resume → play，保证 ctx 创建即 running；
     * - 纯律动开关（无 EQ）：不 attach，交给下一次播放手势，避免设置页渲染触发挂载。
     */
    const applyAudioSetting = (nextSettings: Settings, apply: () => void): void => {
      if (shouldAttachForExplicitEffects(nextSettings) && !equalizerEngine.attached) {
        if (usePlayerStore.getState().playing && !audio.paused) {
          audio.pause();
          equalizerEngine.ensureAttached(audio, nextSettings);
          void equalizerEngine.resume();
          void audio.play().catch(() => undefined);
        } else {
          equalizerEngine.ensureAttached(audio, nextSettings);
          void equalizerEngine.resume();
        }
      } else if (equalizerEngine.attached) {
        void equalizerEngine.resume();
      }
      apply();
    };

    /**
     * 桌面歌词推送：进度真值 = audio.currentTime，索引唯一入口 = getActiveLyricIndex。
     * useLyrics 已不再写 currentIndex，彻底消除「store.progress effect」与
     * 「audio.currentTime 推送」两套写入互相覆盖导致的整段无高亮/错位。
     * 前奏阶段 getActiveLyricIndex 返回 0，保证歌词可见时始终有一行高亮。
     */
    const pushLyricState = (force = false, timeOverride?: number): void => {
      const now = Date.now();
      if (!force && now - lastPushRef.current < 150) {
        return;
      }
      lastPushRef.current = now;
      const state = usePlayerStore.getState();
      if (!state.current) {
        return;
      }
      const lyricState = useLyricStore.getState();
      const lines = lyricState.lyric?.lines ?? [];
      const offsetMs = lyricState.lyric?.offsetMs ?? 0;
      const audioTime = Number.isFinite(timeOverride)
        ? timeOverride as number
        : audio.currentTime;
      const time = Number.isFinite(audioTime) ? audioTime : state.progress;
      const currentIndex = getActiveLyricIndex(lines, time, offsetMs);
      if (currentIndex !== lyricState.currentIndex) {
        lyricState.setCurrentIndex(currentIndex);
      }
      api.lyric.pushState({
        songId: state.current.id,
        lines,
        currentIndex,
        progress: time,
      }).catch(() => undefined);
    };

    const onTimeUpdate = (): void => {
      usePlayerStore.getState().setProgress(audio.currentTime);
      pushLyricState();
    };
    const onLoadedMetadata = (): void => {
      usePlayerStore.getState().setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    };
    const onEnded = (): void => {
      const state = usePlayerStore.getState();
      if (state.mode === 'single-loop') {
        audio.currentTime = 0;
        void equalizerEngine.resume();
        void audio.play().catch(() => undefined);
        return;
      }
      if (state.mode === 'sequence' && state.currentIndex >= state.queue.length - 1) {
        state.setPlaying(false);
        usePlayerStore.getState().setProgress(0);
        return;
      }
      state.next();
    };
    const onError = (): void => {
      const song = usePlayerStore.getState().current;
      if (!song) {
        showToast(describeAudioFailure(audio, audio.error ?? new Error('audio error event')));
        usePlayerStore.getState().setPlaying(false);
        return;
      }
      void tryPlayCachedAudio(audio, song).then((usedCache) => {
        if (!usedCache) {
          showToast(describeAudioFailure(audio, audio.error ?? new Error('audio error event')));
          usePlayerStore.getState().setPlaying(false);
        }
      });
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    audioController.play = () => {
      // 用户手势内同步完成「按需 attach + resume」，再起播，避免 ctx 挂起导致时钟冻结
      ensureWebAudio();
      if (!audio.src) {
        usePlayerStore.getState().setPlaying(true);
        return;
      }
      void audio.play().then(() => {
        usePlayerStore.getState().setPlaying(true);
      }).catch(async (error: unknown) => {
        const song = usePlayerStore.getState().current;
        const usedCache = song ? await tryPlayCachedAudio(audio, song) : false;
        if (!usedCache) {
          showToast(describeAudioFailure(audio, error));
          usePlayerStore.getState().setPlaying(false);
        }
      });
    };
    audioController.pause = () => {
      audio.pause();
      usePlayerStore.getState().setPlaying(false);
    };
    audioController.toggle = () => {
      if (usePlayerStore.getState().playing) {
        audioController.pause();
      } else {
        audioController.play();
      }
    };
    /** 「停止」= 暂停并回到开头；不清队列、不换曲目 */
    audioController.stop = () => {
      audio.pause();
      audio.currentTime = 0;
      usePlayerStore.getState().setPlaying(false);
      usePlayerStore.getState().setProgress(0);
      pushStateToMini();
    };
    /**
     * 「上一首」= 先停止当前播放（暂停 + 进度归零），再切到上一首。
     * 必须先 stop：否则 store.prev() 在进度 >3s 时只改 store.progress，
     * 而音频元素仍在播放，timeupdate 会把真实进度写回，表现为「点击无效」。
     */
    audioController.prev = () => {
      const beforeId = usePlayerStore.getState().current?.id;
      audio.pause();
      audio.currentTime = 0;
      usePlayerStore.getState().setProgress(0);
      usePlayerStore.getState().prev();
      const after = usePlayerStore.getState();
      // 单曲队列：currentId 未变化，切歌 effect 不会重新加载/播放，需主动从头续播
      if (after.playing && after.current?.id === beforeId && audio.src) {
        void equalizerEngine.resume();
        void audio.play().catch(() => undefined);
      }
    };
    audioController.seek = (time) => {
      if (!Number.isFinite(time) || time < 0) {
        return;
      }
      audio.currentTime = time;
      usePlayerStore.getState().setProgress(time);
      // 拖动进度条后立即推送，绕过 150ms 节流，保证 ≤300ms 内高亮切换
      pushLyricState(true);
    };
    audioController.setVolume = (next) => {
      usePlayerStore.getState().setVolume(next);
    };
    audioController.setMute = (next) => {
      usePlayerStore.setState({ muted: Boolean(next) });
    };
    audioController.setMode = (next) => {
      if (PLAY_MODES.includes(next)) {
        usePlayerStore.getState().setMode(next);
      }
    };
    audioController.applyEqualizer = (preset, customGains) => {
      const next = isEqualizerPreset(preset) ? preset : 'off';
      const current = useSettingsStore.getState().settings;
      const nextSettings: Settings = {
        ...current,
        equalizerPreset: next,
        equalizerCustomGains: customGains ?? current.equalizerCustomGains,
      };
      applyAudioSetting(nextSettings, () => equalizerEngine.applyPreset(next, customGains));
      if (current.equalizerPreset !== next) {
        // 主进程已持久化时仅同步本地镜像，避免重复 IPC 写入
        useSettingsStore.setState({ settings: nextSettings });
      }
      pushStateToMini();
    };
    audioController.pushLyricState = pushLyricState;
    audioController.pushState = pushStateToMini;
    audioController.handleCommand = (command) => {
      switch (command.type) {
        case 'play':
          audioController.play();
          break;
        case 'pause':
          audioController.pause();
          break;
        case 'toggle':
          audioController.toggle();
          break;
        case 'stop':
          audioController.stop();
          break;
        case 'next':
          usePlayerStore.getState().next();
          break;
        case 'prev':
          audioController.prev();
          break;
        case 'seek':
          if (typeof command.value === 'number') {
            audioController.seek(command.value);
          }
          break;
        case 'volume':
          if (typeof command.value === 'number') {
            audioController.setVolume(command.value);
          }
          break;
        case 'mute':
          if (typeof command.value === 'boolean') {
            audioController.setMute(command.value);
          } else {
            usePlayerStore.getState().toggleMute();
          }
          break;
        case 'mode':
          if (typeof command.value === 'string') {
            audioController.setMode(command.value as PlayMode);
          }
          break;
        case 'equalizer':
          audioController.applyEqualizer(String(command.value ?? 'off') as EqualizerPreset);
          break;
        default:
          break;
      }
    };
    audioController.handleAction = (action) => {
      switch (action) {
        case 'playPause':
          audioController.toggle();
          break;
        case 'next':
          usePlayerStore.getState().next();
          break;
        case 'prev':
          audioController.prev();
          break;
        case 'volumeUp':
          audioController.setVolume(usePlayerStore.getState().volume + 5);
          break;
        case 'volumeDown':
          audioController.setVolume(usePlayerStore.getState().volume - 5);
          break;
        default:
          break;
      }
    };

    // 挂载后主动推一次初始快照，迷你窗无需等待首次操作即可显示状态
    pushStateToMini();

    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.pause();
      audio.src = '';
      audioRef.current = null;
      equalizerEngine.destroy();
      lastSnapshot = null;
      lastProgressPush = 0;
      pushSequence = 0;
      audioController.play = noop;
      audioController.pause = noop;
      audioController.toggle = noop;
      audioController.stop = noop;
      audioController.prev = noop;
      audioController.seek = noop;
      audioController.setVolume = noop;
      audioController.setMute = noop;
      audioController.setMode = noop;
      audioController.applyEqualizer = noop;
      audioController.pushLyricState = noop;
      audioController.pushState = noop;
      audioController.handleCommand = noop;
      audioController.handleAction = noop;
    };
  }, []);

  // 状态镜像：真值变化即推送（内部按 progress 100ms 节流）
  useEffect(() => usePlayerStore.subscribe(() => {
    audioController.pushState();
  }), []);

  /**
   * 歌词数据变化（切歌 / 联网重检索）后立即重算高亮：
   * 仍走 pushLyricState 这唯一入口，避免出现「歌词已换、索引还是上一首」的空窗。
   */
  useEffect(() => useLyricStore.subscribe((state, previous) => {
    if (state.lyric !== previous.lyric) {
      audioController.pushLyricState(true);
    }
  }), []);

  // 切歌：只在歌曲 id 变化时重载 src，避免 remoteUrl 回填导致重复起播
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentId) {
      if (audio) {
        audio.pause();
        audio.src = '';
      }
      return;
    }
    let cancelled = false;
    // 切歌重置：按 0 秒重新计算高亮，不读取上一首残留的 audio.currentTime
    if (firstSongEffectRef.current) {
      firstSongEffectRef.current = false;
    } else {
      audioController.pushLyricState(true, 0);
    }
    const currentSong = usePlayerStore.getState().current;
    if (currentSong) {
      api.playlist.addHistory(currentSong).then(() => {
        void usePlaylistStore.getState().reload();
      }).catch(() => undefined);
    }
    const start = async (): Promise<void> => {
      const song = usePlayerStore.getState().current;
      if (!song) {
        return;
      }
      let src = '';
      try {
        if (song.source === 'local' && song.filePath) {
          src = toFileAudioUrl(song.filePath);
        } else if (song.remoteUrl) {
          src = song.remoteUrl;
        } else {
          src = await api.source.resolve(song);
          usePlayerStore.getState().setCurrentRemoteUrl(src);
        }
      } catch (error) {
        if (!await tryPlayCachedAudio(audio, song)) {
          showToast(error instanceof Error ? error.message : '音频地址解析失败');
          usePlayerStore.getState().setPlaying(false);
        }
        return;
      }
      if (cancelled) {
        return;
      }
      // 统一加载时序（crossOrigin→src→load）：远程代理流匿名 CORS 才能与 Web Audio 共存，
      // 本地 file:// 不设 crossOrigin。禁止把 http CDN 直链直接赋给 audio.src（混合内容）。
      setAudioSource(audio, src);
      if (usePlayerStore.getState().playing) {
        // 切歌自动起播也要尝试恢复；真正的手势解锁由 play()/window 手势监听负责
        void equalizerEngine.resume();
        await audio.play().catch(() => {
          showToast('无法自动播放，请点击播放按钮重试');
        });
      }
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, [currentId]);

  // 播放/暂停状态同步
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    if (playing && audio.src && audio.paused) {
      void equalizerEngine.resume();
      void audio.play().catch(() => undefined);
    } else if (!playing && !audio.paused) {
      audio.pause();
    }
  }, [playing]);

  // 音量同步
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = Math.max(0, Math.min(1, volume / 100));
      audioRef.current.muted = muted;
    }
  }, [volume, muted]);

  /**
   * REQ-8 律动采样：playing + 有歌曲 + 开关开 + 迷你窗开 + 未 reduced-motion 时启动 rAF，
   * 从 AnalyserNode 低频能量经 30fps 节流推送到主进程；关闭/暂停/无歌曲/MINI_CLOSED 即停 rAF 并能量归零。
   * 推送走轻量事件 PLAYER_AUDIO_LEVEL，不污染 PlayerStateSnapshot；无 Web Audio 时静默降级。
   */
  useEffect(() => {
    let rafId = 0;
    let lastEmit = 0;
    let miniOpen = true;
    let reducedMotion = false;
    try {
      reducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reducedMotion = false;
    }
    const pushLevel = (levels: number[]): void => {
      // 桥不可用或旧测试替身缺方法时静默降级
      if (typeof api.mini?.pushAudioLevel === 'function') {
        void api.mini.pushAudioLevel(levels);
      }
    };
    const active = (): boolean => {
      const state = usePlayerStore.getState();
      return Boolean(state.current) && state.playing && miniMotionEnabled && miniOpen && !reducedMotion;
    };

    const frame = (now: number): void => {
      if (!active()) {
        rafId = 0;
        return;
      }
      if (shouldEmitLevel(now, lastEmit)) {
        lastEmit = now;
        const bands = readAnalyserSpectrum(
          equalizerEngine.getAnalyser(),
          equalizerEngine.runtime.levelBuffer,
        );
        pushLevel(bands);
      }
      rafId = requestAnimationFrame(frame);
    };
    const startLoop = (): void => {
      if (!rafId && active()) {
        rafId = requestAnimationFrame(frame);
      }
    };

    const onMiniClosed = (): void => {
      miniOpen = false;
      // 关闭即停采样并能量归零，让迷你窗 16 柱回到基线
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      pushLevel(zeroSpectrum());
    };
    const onMiniResume = (): void => {
      miniOpen = true;
      // 迷你窗重新打开后恢复采样（若此时 playing/开关仍满足条件）
      startLoop();
    };
    // 旧测试替身可能只 mock 了部分 on.* 订阅，缺失时降级为 noop
    const unsubscribeMiniClosed = typeof api.on?.miniClosed === 'function'
      ? api.on.miniClosed(onMiniClosed)
      : (): void => undefined;
    window.addEventListener(MINI_RESUME_EVENT, onMiniResume);

    if (active()) {
      rafId = requestAnimationFrame(frame);
    } else {
      pushLevel(zeroSpectrum());
    }

    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      unsubscribeMiniClosed();
      window.removeEventListener(MINI_RESUME_EVENT, onMiniResume);
    };
  }, [playing, currentId, miniMotionEnabled]);
}
