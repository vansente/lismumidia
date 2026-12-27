import { beforeEach, describe, expect, it } from 'vitest';
import type { Song } from '@shared/types/models';
import { usePlayerStore } from '../store/playerStore';

function makeSong(id: string): Song {
  return {
    id,
    title: `歌曲${id}`,
    artist: '测试歌手',
    album: '测试专辑',
    duration: 100,
    source: 'local',
    filePath: `C:\\Music\\${id}.mp3`,
    addedAt: Date.now(),
  };
}

describe('QA - playerStore 播放模式与队列边界', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      current: null,
      queue: [],
      currentIndex: -1,
      mode: 'sequence',
      playing: false,
      progress: 0,
      duration: 0,
      volume: 70,
      muted: false,
    });
  });

  it('空队列 next 不崩溃且停止播放', () => {
    usePlayerStore.getState().next();
    const state = usePlayerStore.getState();
    expect(state.current).toBeNull();
    expect(state.playing).toBe(false);
  });

  it('空队列 prev 不崩溃', () => {
    usePlayerStore.getState().setProgress(10);
    expect(() => usePlayerStore.getState().prev()).not.toThrow();
    expect(usePlayerStore.getState().current).toBeNull();
  });

  it('单曲队列 next 保持在唯一一首', () => {
    const song = makeSong('only');
    usePlayerStore.getState().playQueue([song], 0);
    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('only');
    expect(usePlayerStore.getState().currentIndex).toBe(0);
  });

  it('random 模式多次 next 索引永不越界', () => {
    const songs = [makeSong('1'), makeSong('2'), makeSong('3')];
    usePlayerStore.getState().playQueue(songs, 1);
    usePlayerStore.getState().setMode('random');
    for (let i = 0; i < 50; i += 1) {
      usePlayerStore.getState().next();
      const state = usePlayerStore.getState();
      expect(state.currentIndex).toBeGreaterThanOrEqual(0);
      expect(state.currentIndex).toBeLessThan(3);
      expect(state.current).toBe(songs[state.currentIndex]);
    }
  });

  it('sequence 模式 playQueue 忽略非法索引', () => {
    const songs = [makeSong('1'), makeSong('2')];
    usePlayerStore.getState().playQueue(songs, -1);
    expect(usePlayerStore.getState().current).toBeNull();
    usePlayerStore.getState().playQueue(songs, 99);
    expect(usePlayerStore.getState().current).toBeNull();
    usePlayerStore.getState().playQueue([], 0);
    expect(usePlayerStore.getState().current).toBeNull();
  });

  it('play 指定新队列但歌曲不在其中时索引回退到 0', () => {
    const songs = [makeSong('1'), makeSong('2')];
    usePlayerStore.getState().play(makeSong('alien'), songs);
    const state = usePlayerStore.getState();
    expect(state.current?.id).toBe('alien');
    expect(state.currentIndex).toBe(0);
  });

  it('setMode 可切换到四种模式', () => {
    const modes = ['sequence', 'single-loop', 'list-loop', 'random'] as const;
    for (const mode of modes) {
      usePlayerStore.getState().setMode(mode);
      expect(usePlayerStore.getState().mode).toBe(mode);
    }
  });

  it('音量钳制 <0 与 >100 且解除静音', () => {
    usePlayerStore.setState({ muted: true });
    usePlayerStore.getState().setVolume(200);
    expect(usePlayerStore.getState().volume).toBe(100);
    expect(usePlayerStore.getState().muted).toBe(false);
    usePlayerStore.getState().setVolume(-50);
    expect(usePlayerStore.getState().volume).toBe(0);
  });

  it('clearQueue 后状态完全复位', () => {
    const songs = [makeSong('1'), makeSong('2')];
    usePlayerStore.getState().playQueue(songs, 0);
    usePlayerStore.getState().setProgress(30);
    usePlayerStore.getState().clearQueue();
    const state = usePlayerStore.getState();
    expect(state.queue).toHaveLength(0);
    expect(state.current).toBeNull();
    expect(state.currentIndex).toBe(-1);
    expect(state.playing).toBe(false);
    expect(state.progress).toBe(0);
  });

  it('removeFromQueue 移除当前歌曲后索引不越界', () => {
    const songs = [makeSong('1'), makeSong('2')];
    usePlayerStore.getState().playQueue(songs, 1);
    usePlayerStore.getState().removeFromQueue(1);
    const state = usePlayerStore.getState();
    expect(state.queue).toHaveLength(1);
    expect(state.currentIndex).toBe(0);
    expect(state.current?.id).toBe('1');
  });
});
