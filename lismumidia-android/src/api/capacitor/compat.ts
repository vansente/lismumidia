import type { AudioCacheStats, CachedAudioInfo, LyricUpdatePayload, MiniCommand, PlayerStateSnapshot, ScanProgress } from '@shared/types/ipc';
import type { LyricStyle, ShortcutAction, Song } from '@shared/types/models';
import { PRESET_SECTIONS, type RecommendSection } from '@shared/config/rankings';
import { normalizeSpectrumPayload } from '@shared/utils/audioLevel';
import { mushcCacheService } from './mushcCache';

/** 安卓端本地事件总线：替代 Electron 主进程广播 */
class LocalEventBus {
  private readonly listeners = new Map<string, Set<(payload: unknown) => void>>();

  on(event: string, listener: (payload: unknown) => void): () => void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  emit(event: string, payload?: unknown): void {
    this.listeners.get(event)?.forEach((listener) => {
      try {
        listener(payload);
      } catch {
        // 单个订阅者异常不影响其他订阅者
      }
    });
  }
}

export const localEvents = new LocalEventBus();

/** 裁剪项契约兼容实现：返回安全空值，组件无需分支判断 */
export const compatApi = {
  cache: {
    async get(song: Song): Promise<CachedAudioInfo | null> {
      return mushcCacheService.get(song);
    },
    async clear(): Promise<number> {
      return mushcCacheService.clear();
    },
    async stats(): Promise<AudioCacheStats> {
      return mushcCacheService.stats();
    },
  },
  recommend: {
    async getRankings(_options?: { force?: boolean }): Promise<RecommendSection[]> {
      return PRESET_SECTIONS;
    },
    async getDouyinHot(): Promise<Song[]> {
      return [];
    },
  },
  source: {
    async hotPool(): Promise<Song[]> {
      return [];
    },
  },
  window: {
    minimize(): void {},
    maximize(): void {},
    close(): void {},
  },
  mini: {
    open(): void {
      localEvents.emit('mini:opened');
    },
    close(): void {
      localEvents.emit('mini:closed');
    },
    command(command: MiniCommand): void {
      localEvents.emit('mini:command', command);
    },
    getState(): PlayerStateSnapshot | null {
      return null;
    },
    pushState(_snapshot: PlayerStateSnapshot): void {},
    pushAudioLevel(_level: number | number[]): void {},
  },
  lyric: {
    pushState(_payload: LyricUpdatePayload): Promise<void> {
      return Promise.resolve();
    },
    open(): Promise<void> {
      return Promise.resolve();
    },
    close(): Promise<void> {
      return Promise.resolve();
    },
    dragStart(_delta: unknown): Promise<void> {
      return Promise.resolve();
    },
  },
  on: {
    scanProgress: (listener: (payload: ScanProgress) => void): (() => void) =>
      localEvents.on('scan:progress', listener as (payload: unknown) => void),
    playerControl: (listener: (action: ShortcutAction) => void): (() => void) =>
      localEvents.on('player:control', listener as (payload: unknown) => void),
    lyricRender: (listener: (payload: LyricUpdatePayload) => void): (() => void) =>
      localEvents.on('lyric:render', listener as (payload: unknown) => void),
    lyricConfig: (listener: (style: LyricStyle) => void): (() => void) =>
      localEvents.on('lyric:config', listener as (payload: unknown) => void),
    lyricClosed: (listener: () => void): (() => void) =>
      localEvents.on('lyric:closed', listener as (payload: unknown) => void),
    queueRestore: (listener: (songs: Song[]) => void): (() => void) =>
      localEvents.on('queue:restore', listener as (payload: unknown) => void),
    miniState: (listener: (snapshot: PlayerStateSnapshot) => void): (() => void) =>
      localEvents.on('mini:state', listener as (payload: unknown) => void),
    miniClosed: (listener: () => void): (() => void) =>
      localEvents.on('mini:closed', listener as (payload: unknown) => void),
    playerCommand: (listener: (command: MiniCommand) => void): (() => void) =>
      localEvents.on('player:command', listener as (payload: unknown) => void),
    miniAudioLevel: (listener: (levels: number[]) => void): (() => void) =>
      localEvents.on('mini:audio-level', (payload: unknown) => {
        listener(normalizeSpectrumPayload(payload as number | number[] | null));
      }),
  },
};
