import { create } from 'zustand';
import type { PlayMode, Song } from '@shared/types/models';
import { api } from '../api';

export interface PlayerState {
  current: Song | null;
  queue: Song[];
  currentIndex: number;
  mode: PlayMode;
  playing: boolean;
  progress: number;
  duration: number;
  volume: number;
  muted: boolean;
  play: (song: Song, queue?: Song[]) => void;
  /** 搜索场景专用：选中歌曲追加到队列末尾并播放，保留原有播放序列，不清空既有队列 */
  playSolo: (song: Song) => void;
  playQueue: (queue: Song[], index: number) => void;
  next: () => void;
  prev: () => void;
  setPlaying: (playing: boolean) => void;
  setProgress: (progress: number) => void;
  setDuration: (duration: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setMode: (mode: PlayMode) => void;
  addToQueue: (song: Song) => void;
  appendToQueue: (song: Song) => void;
  playNext: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  moveQueueItem: (from: number, to: number) => void;
  setCurrentRemoteUrl: (remoteUrl: string) => void;
  restoreQueue: (songs: Song[]) => void;
}

/** 播放状态是渲染侧唯一数据源；主进程仅镜像用于快捷键/托盘 */
export const usePlayerStore = create<PlayerState>((set, get) => {
  const saveQueue = (queue: Song[]): void => {
    api.playlist.saveQueue(queue.map((song) => song.id));
  };

  /** 上次播放状态持久化：进度每 5 秒节流一次，切歌/暂停/停止立即保存 */
  let lastProgressSave = 0;
  let progressSaveTimer: number | null = null;
  const persistPlayback = (force = false): void => {
    const state = get();
    const now = Date.now();
    if (!force && state.progress <= 0) {
      return;
    }
    if (!force && now - lastProgressSave < 5000) {
      if (progressSaveTimer === null) {
        progressSaveTimer = window.setTimeout(() => {
          progressSaveTimer = null;
          persistPlayback(true);
        }, 5000);
      }
      return;
    }
    lastProgressSave = now;
    api.playlist.savePlaybackState({
      song: state.current,
      queue: state.queue,
      currentIndex: state.currentIndex,
      playing: state.playing,
      progress: state.progress,
      updatedAt: now,
    }).catch(() => undefined);
  };

  /** 切歌时清除网络歌曲的过期代理地址，强制 useAudioPlayer 重新 resolve 真实流 */
  const stripStaleRemoteUrl = (song: Song): Song => {
    if (song.source === 'local' || !song.remoteUrl) {
      return song;
    }
    const { remoteUrl: _discard, ...rest } = song;
    return rest;
  };

  const pickNextIndex = (state: PlayerState): number => {
    if (state.queue.length === 0) {
      return -1;
    }
    if (state.mode === 'random') {
      if (state.queue.length === 1) {
        return 0;
      }
      let next = state.currentIndex;
      while (next === state.currentIndex) {
        next = Math.floor(Math.random() * state.queue.length);
      }
      return next;
    }
    return (state.currentIndex + 1) % state.queue.length;
  };

  return {
    current: null,
    queue: [],
    currentIndex: -1,
    mode: 'sequence',
    playing: false,
    progress: 0,
    duration: 0,
    volume: 70,
    muted: false,

    play: (song, queue) => {
      const nextQueue = queue && queue.length > 0 ? queue : get().queue;
      const index = nextQueue.findIndex((item) => item.id === song.id);
      set({
        // 回归修复：立即播放也走同一份「过期代理地址」清洗，避免重启后端口变化导致 404 卡住
        current: stripStaleRemoteUrl(song),
        queue: nextQueue,
        currentIndex: index >= 0 ? index : 0,
        playing: true,
        progress: 0,
      });
      if (!queue && nextQueue.length === 0) {
        set({ queue: [song], currentIndex: 0 });
      }
      saveQueue(get().queue);
      persistPlayback(true);
    },

    /**
     * 搜索播放语义：选中歌曲后追加到队列末尾并播放，保留原有播放序列不变。
     * 已在队列中的歌曲先移除旧位置再追加到队尾，当前播放跟随用户选择；
     * 保留调用方 resolve 出的有效代理地址，下一首按队列顺序自然推进。
     */
    playSolo: (song) => {
      const state = get();
      const queue = [...state.queue.filter((item) => item.id !== song.id), song];
      const index = queue.length - 1;
      set({ current: song, queue, currentIndex: index, playing: true, progress: 0 });
      saveQueue(queue);
      persistPlayback(true);
    },

    playQueue: (queue, index) => {
      if (queue.length === 0 || index < 0 || index >= queue.length) {
        return;
      }
      set({ queue, currentIndex: index, current: stripStaleRemoteUrl(queue[index]), playing: true, progress: 0 });
      saveQueue(queue);
      persistPlayback(true);
    },

    next: () => {
      const state = get();
      const index = pickNextIndex(state);
      if (index < 0) {
        set({ playing: false });
        persistPlayback(true);
        return;
      }
      set({ currentIndex: index, current: stripStaleRemoteUrl(state.queue[index]), progress: 0, playing: true });
      persistPlayback(true);
    },

    prev: () => {
      const state = get();
      if (state.queue.length === 0) {
        return;
      }
      // 播放超过 3 秒时「上一曲」先回到本曲开头
      if (state.progress > 3) {
        set({ progress: 0 });
        persistPlayback(true);
        return;
      }
      const index = state.currentIndex <= 0 ? state.queue.length - 1 : state.currentIndex - 1;
      set({ currentIndex: index, current: stripStaleRemoteUrl(state.queue[index]), progress: 0, playing: true });
      persistPlayback(true);
    },

    setPlaying: (playing) => {
      set({ playing });
      persistPlayback(true);
    },
    setProgress: (progress) => {
      set({ progress });
      persistPlayback();
    },
    setDuration: (duration) => set({ duration }),
    setVolume: (volume) => set({ volume: Math.max(0, Math.min(100, volume)), muted: false }),
    toggleMute: () => set((state) => ({ muted: !state.muted })),
    setMode: (mode) => set({ mode }),

    /**
     * 加入队列：插入到当前播放之后，使「下一首」立即播放刚加入的歌曲。
     * 队列为空时该曲作为当前曲目（不自动播放）；已在队列中则先移除旧位置避免重复。
     */
    addToQueue: (song) => {
      const state = get();
      // 正在播放的就是这首歌时无需重复加入
      if (state.current?.id === song.id) {
        return;
      }
      const queue = state.queue.filter((item) => item.id !== song.id);
      if (queue.length === 0) {
        set({ queue: [song], current: stripStaleRemoteUrl(song), currentIndex: 0, progress: 0 });
        saveQueue([song]);
        return;
      }
      const insertAt = state.currentIndex < 0 ? queue.length : Math.min(state.currentIndex + 1, queue.length);
      queue.splice(insertAt, 0, song);
      // 当前曲目保持在原位置：插入点在当前之后，currentIndex 不变。
      // currentIndex 为 -1（尚未播放）时指向队首，点下一首即可从队首开始。
      const currentIndex = state.currentIndex < 0 ? 0 : state.currentIndex;
      set({ queue, currentIndex });
      saveQueue(queue);
    },

    /** 追加到队尾：不改变「下一首」，仅加入队列末尾 */
    appendToQueue: (song) => {
      const state = get();
      if (state.current?.id === song.id) {
        return;
      }
      const queue = state.queue.filter((item) => item.id !== song.id);
      if (queue.length === 0) {
        set({ queue: [song], current: stripStaleRemoteUrl(song), currentIndex: 0, progress: 0 });
        saveQueue([song]);
        return;
      }
      const next = [...queue, song];
      set({ queue: next });
      saveQueue(next);
    },

    /** 下一首播放：插入到当前之后，与 addToQueue 同义（语义化入口） */
    playNext: (song) => {
      get().addToQueue(song);
    },

    /**
     * 从队列移除指定下标：
     * - 删除当前项且队列仍有后续曲目时，自动续播下一首并重置进度；
     * - 删除最后一项或清空后优雅停止（playing=false），不保留悬空 current；
     * - 删除当前项之前的曲目仅重算索引，不打断当前播放。
     */
    removeFromQueue: (index) => {
      const state = get();
      if (index < 0 || index >= state.queue.length) {
        return;
      }
      const queue = state.queue.filter((_, itemIndex) => itemIndex !== index);
      let currentIndex = state.currentIndex;
      let current = state.current;
      if (index < currentIndex) {
        currentIndex -= 1;
      } else if (index === currentIndex) {
        currentIndex = queue.length === 0 ? -1 : Math.min(index, queue.length - 1);
        current = currentIndex >= 0 ? stripStaleRemoteUrl(queue[currentIndex]) : null;
      }
      const currentChanged = current !== state.current;
      set({
        queue,
        currentIndex,
        current,
        playing: queue.length === 0 ? false : state.playing,
        progress: currentChanged ? 0 : state.progress,
        duration: currentChanged ? 0 : state.duration,
      });
      saveQueue(queue);
      persistPlayback(true);
    },

    clearQueue: () => {
      set({ queue: [], currentIndex: -1, current: null, playing: false, progress: 0, duration: 0 });
      saveQueue([]);
      persistPlayback(true);
    },

    moveQueueItem: (from, to) => {
      const state = get();
      if (from === to || from < 0 || to < 0 || from >= state.queue.length || to >= state.queue.length) {
        return;
      }
      const queue = [...state.queue];
      const [moved] = queue.splice(from, 1);
      queue.splice(to, 0, moved);
      let currentIndex = state.currentIndex;
      if (currentIndex === from) {
        currentIndex = to;
      } else if (from < currentIndex && to >= currentIndex) {
        currentIndex -= 1;
      } else if (from > currentIndex && to <= currentIndex) {
        currentIndex += 1;
      }
      set({ queue, currentIndex });
      saveQueue(queue);
      persistPlayback(true);
    },

    setCurrentRemoteUrl: (remoteUrl) => {
      const current = get().current;
      if (!current) {
        return;
      }
      const updated: Song = { ...current, remoteUrl };
      const queue = [...get().queue];
      if (queue[get().currentIndex]) {
        queue[get().currentIndex] = updated;
      }
      set({ current: updated, queue });
    },

    restoreQueue: (songs) => {
      if (songs.length === 0) {
        return;
      }
      set({ queue: songs, current: stripStaleRemoteUrl(songs[0]), currentIndex: 0, playing: false, progress: 0 });
    },
  };
});
