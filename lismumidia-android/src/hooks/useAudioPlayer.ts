import { useEffect, useRef } from 'react';
import type {
  EqualizerCustomGains,
  EqualizerPreset,
  PlayMode,
  ShortcutAction,
  Song,
} from '@shared/types/models';
import type { MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';
import { sameVisibleStateExceptProgress, shouldPushSnapshot } from '@shared/utils/miniState';
import { USE_WEB_AUDIO } from '../platform';
import { api } from '../api';
import { usePlayerStore } from '../store/playerStore';
import { useSettingsStore } from '../store/settingsStore';
import { useLyricStore } from '../store/lyricStore';
import { usePlaylistStore } from '../store/playlistStore';
import { getActiveLyricIndex } from '../utils/lrcParser';
import { showToast } from '../components/common/ToastHost';

/** 供事件订阅/通知栏命令调用的播放控制句柄 */
export interface AudioController {
  play: () => void;
  pause: () => void;
  toggle: () => void;
  stop: () => void;
  prev: () => void;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  setMute: (muted: boolean) => void;
  setMode: (mode: PlayMode) => void;
  applyEqualizer: (preset: EqualizerPreset, customGains?: EqualizerCustomGains) => void;
  pushLyricState: (force?: boolean, timeOverride?: number) => void;
  pushState: () => void;
  handleCommand: (command: MiniCommand) => void;
  handleAction: (action: ShortcutAction) => void;
}

const noop = (): void => undefined;
const PLAY_MODES: readonly PlayMode[] = ['sequence', 'single-loop', 'list-loop', 'random'];

let pushSequence = 0;
let lastSnapshot: PlayerStateSnapshot | null = null;
let lastProgressPush = 0;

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
    equalizerPreset: 'off',
    sequence: pushSequence + 1,
  };
}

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

/** 将 HTMLMediaElement 的 MediaError 归一化为可反馈的中文原因 */
function describeAudioFailure(audio: HTMLAudioElement, error: unknown): string {
  const code = audio.error?.code ?? 0;
  const detail = error instanceof Error ? error.message : String(error);
  const src = audio.currentSrc || audio.src;
  console.warn('[音频播放失败]', { mediaErrorCode: code, src, detail });
  if (code === 2) {
    return '无法播放：音频网络连接中断，请检查网络后重试';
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
 * 出声红线：安卓端 audio.src 直连 http(s)/content:// / file://，不设 crossOrigin，
 * 不注册本地代理，不接入 Web Audio，不设缓存兜底。
 */
export function setAudioSource(audio: HTMLAudioElement, src: string): void {
  try {
    if (typeof audio.removeAttribute === 'function') {
      audio.removeAttribute('crossorigin');
    }
  } catch {
    // 测试替身忽略
  }
  audio.src = src;
  audio.load();
}

/** 本地路径 → 可直接赋给 audio.src 的 URI（content:// / file:// / http(s) 原样透传） */
export function toFileAudioUrl(filePath: string): string {
  if (/^(content|file|https?):\/\//i.test(filePath)) {
    return filePath;
  }
  return `file:///${filePath.replace(/\\/g, '/').replace(/^\/+/, '')}`;
}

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

/** 播放引擎：渲染进程中唯一的 HTMLAudioElement，驱动 store 与歌词状态 */
export function useAudioPlayer(): void {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastPushRef = useRef(0);
  const firstSongEffectRef = useRef(true);
  const currentId = usePlayerStore((state) => state.current?.id ?? null);
  const playing = usePlayerStore((state) => state.playing);
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);

  useEffect(() => {
    if (USE_WEB_AUDIO) {
      console.warn('[平台] 安卓端不应启用 Web Audio EQ');
    }
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    /** 歌词状态推送：索引唯一入口 = getActiveLyricIndex，以 audio.currentTime 为真值 */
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
      const audioTime = Number.isFinite(timeOverride) ? timeOverride as number : audio.currentTime;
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
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      usePlayerStore.getState().setDuration(duration);
      // 重启续播：切歌时进度会重置为 0，因此元数据加载时 store 进度 > 0 即为上次记录的位置，
      // 定位过去并同步进度，随后正常播放/暂停（由 playing 状态决定）。
      const restoredProgress = usePlayerStore.getState().progress;
      if (restoredProgress > 0 && Number.isFinite(restoredProgress)) {
        const target = Math.max(0, Math.min(restoredProgress, duration || restoredProgress));
        audio.currentTime = target;
        usePlayerStore.getState().setProgress(target);
      }
    };
    const onEnded = (): void => {
      const state = usePlayerStore.getState();
      if (state.mode === 'single-loop') {
        audio.currentTime = 0;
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
        return;
      }
      showToast(describeAudioFailure(audio, audio.error ?? new Error('audio error event')));
      usePlayerStore.getState().setPlaying(false);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    audioController.play = () => {
      if (!audio.src) {
        usePlayerStore.getState().setPlaying(true);
        return;
      }
      void audio.play().then(() => {
        usePlayerStore.getState().setPlaying(true);
      }).catch((error: unknown) => {
        showToast(describeAudioFailure(audio, error));
        usePlayerStore.getState().setPlaying(false);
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
    audioController.stop = () => {
      audio.pause();
      audio.currentTime = 0;
      usePlayerStore.getState().setPlaying(false);
      usePlayerStore.getState().setProgress(0);
      pushStateToMini();
    };
    audioController.prev = () => {
      const beforeId = usePlayerStore.getState().current?.id;
      audio.pause();
      audio.currentTime = 0;
      usePlayerStore.getState().setProgress(0);
      usePlayerStore.getState().prev();
      const after = usePlayerStore.getState();
      if (after.playing && after.current?.id === beforeId && audio.src) {
        void audio.play().catch(() => undefined);
      }
    };
    audioController.seek = (time) => {
      if (!Number.isFinite(time) || time < 0) {
        return;
      }
      audio.currentTime = time;
      usePlayerStore.getState().setProgress(time);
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
    // 安卓端不接 Web Audio EQ：仅保留设置项变更入口，不触碰音频图
    audioController.applyEqualizer = (preset, customGains) => {
      void preset;
      const current = useSettingsStore.getState().settings;
      useSettingsStore.setState({
        settings: {
          ...current,
          equalizerPreset: 'off',
          equalizerCustomGains: customGains ?? current.equalizerCustomGains,
        },
      });
    };
    audioController.pushLyricState = pushLyricState;
    audioController.pushState = pushStateToMini;
    audioController.handleCommand = (command) => {
      switch (command.type) {
        case 'play': audioController.play(); break;
        case 'pause': audioController.pause(); break;
        case 'toggle': audioController.toggle(); break;
        case 'stop': audioController.stop(); break;
        case 'next': usePlayerStore.getState().next(); break;
        case 'prev': audioController.prev(); break;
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
        default: break;
      }
    };
    audioController.handleAction = (action) => {
      switch (action) {
        case 'playPause': audioController.toggle(); break;
        case 'next': usePlayerStore.getState().next(); break;
        case 'prev': audioController.prev(); break;
        case 'volumeUp': audioController.setVolume(usePlayerStore.getState().volume + 5); break;
        case 'volumeDown': audioController.setVolume(usePlayerStore.getState().volume - 5); break;
        default: break;
      }
    };

    pushStateToMini();

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.pause();
      audio.src = '';
      audioRef.current = null;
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

  useEffect(() => usePlayerStore.subscribe(() => {
    audioController.pushState();
  }), []);

  useEffect(() => useLyricStore.subscribe((state, previous) => {
    if (state.lyric !== previous.lyric) {
      audioController.pushLyricState(true);
    }
  }), []);

  /** 订阅原生媒体通知栏命令（P1） */
  useEffect(() => api.on.playerCommand((command) => {
    audioController.handleCommand(command);
  }), []);

  // 切歌：local 用 content:// / file://；在线用 api.source.resolve 返回直链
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
        } else {
          // mushc 缓存优先：命中直接用 file:// 播放，无需重新联网解析直链
          const cached = song.source !== 'local' ? await api.cache.get(song) : null;
          if (cached?.url) {
            src = cached.url;
            usePlayerStore.getState().setCurrentRemoteUrl(cached.url);
          } else if (song.remoteUrl && /^https?:\/\//i.test(song.remoteUrl)) {
            src = song.remoteUrl;
          } else {
            src = await api.source.resolve(song);
            usePlayerStore.getState().setCurrentRemoteUrl(src);
          }
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : '音频地址解析失败');
        usePlayerStore.getState().setPlaying(false);
        return;
      }
      if (cancelled) {
        return;
      }
      setAudioSource(audio, src);
      if (usePlayerStore.getState().playing) {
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

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    if (playing && audio.src && audio.paused) {
      void audio.play().catch(() => undefined);
    } else if (!playing && !audio.paused) {
      audio.pause();
    }
  }, [playing]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = Math.max(0, Math.min(1, volume / 100));
      audioRef.current.muted = muted;
    }
  }, [volume, muted]);
}
