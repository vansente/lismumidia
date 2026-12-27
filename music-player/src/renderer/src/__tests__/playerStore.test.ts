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

describe('playerStore 播放状态', () => {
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

  it('播放歌曲时自动创建队列', () => {
    const song = makeSong('1');
    usePlayerStore.getState().play(song);
    const state = usePlayerStore.getState();
    expect(state.current?.id).toBe('1');
    expect(state.queue).toHaveLength(1);
    expect(state.playing).toBe(true);
  });

  it('下一曲在列表内循环', () => {
    const songs = [makeSong('1'), makeSong('2'), makeSong('3')];
    usePlayerStore.getState().playQueue(songs, 0);
    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('2');
    usePlayerStore.getState().next();
    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('1');
  });

  it('上一曲在播放超过 3 秒时回到开头', () => {
    const songs = [makeSong('1'), makeSong('2')];
    usePlayerStore.getState().playQueue(songs, 1);
    usePlayerStore.getState().setProgress(10);
    usePlayerStore.getState().prev();
    expect(usePlayerStore.getState().current?.id).toBe('2');
    expect(usePlayerStore.getState().progress).toBe(0);
  });

  it('队列排序后当前歌曲索引正确', () => {
    const songs = [makeSong('1'), makeSong('2'), makeSong('3')];
    usePlayerStore.getState().playQueue(songs, 2);
    usePlayerStore.getState().moveQueueItem(2, 0);
    const state = usePlayerStore.getState();
    expect(state.currentIndex).toBe(0);
    expect(state.queue[0].id).toBe('3');
  });

  it('音量限制在 0~100', () => {
    usePlayerStore.getState().setVolume(150);
    expect(usePlayerStore.getState().volume).toBe(100);
    usePlayerStore.getState().setVolume(-10);
    expect(usePlayerStore.getState().volume).toBe(0);
  });

  it('addToQueue 插入到当前之后，下一首立即播放刚加入的歌', () => {
    const songs = [makeSong('1'), makeSong('2')];
    usePlayerStore.getState().playQueue(songs, 0);
    usePlayerStore.getState().addToQueue(makeSong('X'));
    const state = usePlayerStore.getState();
    expect(state.queue.map((s) => s.id)).toEqual(['1', 'X', '2']);
    expect(state.current?.id).toBe('1');
    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('X');
  });

  it('playNext 与 addToQueue 同义：成为下一首', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2')], 0);
    usePlayerStore.getState().playNext(makeSong('Y'));
    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('Y');
  });

  it('appendToQueue 加入队尾，不改变下一首', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2')], 0);
    usePlayerStore.getState().appendToQueue(makeSong('Z'));
    const state = usePlayerStore.getState();
    expect(state.queue.map((s) => s.id)).toEqual(['1', '2', 'Z']);
    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('2');
  });

  it('队列为空时加入队列，歌曲成为当前曲目但不自动播放', () => {
    usePlayerStore.getState().addToQueue(makeSong('A'));
    const state = usePlayerStore.getState();
    expect(state.current?.id).toBe('A');
    expect(state.currentIndex).toBe(0);
    expect(state.playing).toBe(false);
  });

  it('重复加入同一首歌只保留一条，避免队列污染', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2')], 0);
    // 当前播放的是 '1'，再次加入应被忽略（不重复、不改变队列）
    usePlayerStore.getState().addToQueue(makeSong('1'));
    expect(usePlayerStore.getState().queue.filter((s) => s.id === '1')).toHaveLength(1);
    // 加入非当前的重复歌：先移除旧的再插入到下一首，仍只保留一条
    usePlayerStore.getState().addToQueue(makeSong('2'));
    expect(usePlayerStore.getState().queue.filter((s) => s.id === '2')).toHaveLength(1);
  });

  it('切歌时清除网络歌曲的过期代理地址，强制重新解析', () => {
    const network = (id: string): Song => ({
      id, title: `网歌${id}`, artist: '歌手', album: '', duration: 100,
      source: 'network', sourceId: 'ccmixter', rawUrl: 'https://x/a.mp3',
      remoteUrl: 'http://127.0.0.1:1234/stream/expired', addedAt: Date.now(),
    });
    usePlayerStore.getState().playQueue([network('n1'), network('n2')], 0);
    usePlayerStore.getState().next();
    const current = usePlayerStore.getState().current;
    expect(current?.id).toBe('n2');
    expect(current?.remoteUrl).toBeUndefined();
    expect(current?.rawUrl).toBe('https://x/a.mp3');
  });
});

describe('playerStore - 清空队列与单曲删除', () => {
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

  it('clearQueue 一次性清空队列并优雅停止，不留悬空 current', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2')], 0);
    usePlayerStore.getState().setProgress(30);
    usePlayerStore.getState().setDuration(200);

    usePlayerStore.getState().clearQueue();
    const state = usePlayerStore.getState();
    expect(state.queue).toEqual([]);
    expect(state.currentIndex).toBe(-1);
    expect(state.current).toBeNull();
    expect(state.playing).toBe(false);
    expect(state.progress).toBe(0);
    expect(state.duration).toBe(0);
  });

  it('删除当前项之前的曲目：索引重算，当前播放不中断', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2'), makeSong('3')], 2);
    usePlayerStore.getState().setProgress(12);

    usePlayerStore.getState().removeFromQueue(0);
    const state = usePlayerStore.getState();
    expect(state.queue.map((song) => song.id)).toEqual(['2', '3']);
    expect(state.currentIndex).toBe(1);
    expect(state.current?.id).toBe('3');
    expect(state.playing).toBe(true);
    expect(state.progress).toBe(12);
  });

  it('删除当前播放项：自动续播下一首并重置进度', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2'), makeSong('3')], 0);
    usePlayerStore.getState().setProgress(42);

    usePlayerStore.getState().removeFromQueue(0);
    const state = usePlayerStore.getState();
    expect(state.queue.map((song) => song.id)).toEqual(['2', '3']);
    expect(state.currentIndex).toBe(0);
    expect(state.current?.id).toBe('2');
    expect(state.playing).toBe(true);
    expect(state.progress).toBe(0);
  });

  it('删除队尾当前项：回退到上一首继续播放', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2'), makeSong('3')], 2);

    usePlayerStore.getState().removeFromQueue(2);
    const state = usePlayerStore.getState();
    expect(state.currentIndex).toBe(1);
    expect(state.current?.id).toBe('2');
    expect(state.playing).toBe(true);
  });

  it('删除队列中最后一首：优雅停止，不崩溃', () => {
    usePlayerStore.getState().playQueue([makeSong('1')], 0);

    usePlayerStore.getState().removeFromQueue(0);
    const state = usePlayerStore.getState();
    expect(state.queue).toEqual([]);
    expect(state.currentIndex).toBe(-1);
    expect(state.current).toBeNull();
    expect(state.playing).toBe(false);
  });

  it('越界下标删除是空操作，不破坏队列', () => {
    usePlayerStore.getState().playQueue([makeSong('1'), makeSong('2')], 0);
    const before = usePlayerStore.getState();

    usePlayerStore.getState().removeFromQueue(5);
    usePlayerStore.getState().removeFromQueue(-1);
    const after = usePlayerStore.getState();
    expect(after.queue).toEqual(before.queue);
    expect(after.currentIndex).toBe(before.currentIndex);
    expect(after.current?.id).toBe(before.current?.id);
  });

  it('删除当前网络歌曲后自动清除过期 remoteUrl', () => {
    const network = (id: string): Song => ({
      id, title: `网歌${id}`, artist: '歌手', album: '', duration: 100,
      source: 'network', sourceId: 'ccmixter', rawUrl: 'https://x/a.mp3',
      remoteUrl: 'http://127.0.0.1:1234/stream/expired', addedAt: Date.now(),
    });
    usePlayerStore.getState().playQueue([network('n1'), network('n2')], 0);

    usePlayerStore.getState().removeFromQueue(0);
    expect(usePlayerStore.getState().current?.id).toBe('n2');
    expect(usePlayerStore.getState().current?.remoteUrl).toBeUndefined();
  });
});
