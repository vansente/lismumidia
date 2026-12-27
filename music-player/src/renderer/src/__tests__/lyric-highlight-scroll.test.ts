// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mocks = vi.hoisted(() => ({
  apiLyricGet: vi.fn(),
  apiLyricSearch: vi.fn(),
  apiLyricPushState: vi.fn(),
  apiAddHistory: vi.fn(),
  apiSaveQueue: vi.fn(),
  apiResolve: vi.fn(),
  apiCacheGet: vi.fn(),
  apiMiniPushState: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    lyric: { get: mocks.apiLyricGet, search: mocks.apiLyricSearch, pushState: mocks.apiLyricPushState },
    playlist: {
      addHistory: mocks.apiAddHistory,
      saveQueue: mocks.apiSaveQueue,
      list: vi.fn().mockResolvedValue({ playlists: [], favorites: [], recent: [] }),
    },
    source: { resolve: mocks.apiResolve },
    cache: { get: mocks.apiCacheGet },
    mini: { pushState: mocks.apiMiniPushState },
  },
}));

import type { Lyric, Song } from '@shared/types/models';
import { findLyricIndex, getActiveLyricIndex } from '../utils/lrcParser';
import { useAudioPlayer, audioController } from '../hooks/useAudioPlayer';
import { useLyricStore } from '../store/lyricStore';
import { usePlayerStore } from '../store/playerStore';
import LyricView, { computeLyricScrollTop } from '../components/lyric/LyricView';

const LINES = [
  { time: 0, text: '第一句' },
  { time: 10, text: '第二句' },
  { time: 20, text: '第三句' },
  { time: 30, text: '第四句' },
  { time: 40, text: '第五句' },
  { time: 50, text: '第六句' },
];

function song(id = 'song-1'): Song {
  return {
    id, title: '测试歌曲', artist: '歌手', album: '', duration: 100,
    source: 'network', sourceId: 'bilibili',
    remoteUrl: 'http://127.0.0.1:9900/stream/test', addedAt: 1,
  };
}

function makeLyric(): Lyric {
  return { songId: 'song-1', lines: LINES, offsetMs: 0, source: 'online' };
}

class FakeAudio {
  currentTime = 0;
  duration = 100;
  src = '';
  paused = true;
  volume = 1;
  muted = false;
  preload = '';
  crossOrigin = '';
  error = null;
  private readonly listeners = new Map<string, Array<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: () => void): void {
    const list = (this.listeners.get(type) ?? []).filter((item) => item !== listener);
    this.listeners.set(type, list);
  }

  play(): Promise<void> { this.paused = false; return Promise.resolve(); }
  pause(): void { this.paused = true; }
  load(): void { /* 假实现无需解码 */ }
  get currentSrc(): string { return this.src; }
}

let fakeAudio: FakeAudio;

beforeEach(() => {
  fakeAudio = new FakeAudio();
  vi.stubGlobal('Audio', class { constructor() { return fakeAudio; } });
  mocks.apiLyricGet.mockReset().mockResolvedValue(makeLyric());
  mocks.apiLyricSearch.mockReset().mockResolvedValue(makeLyric());
  mocks.apiLyricPushState.mockReset().mockResolvedValue(undefined);
  mocks.apiAddHistory.mockReset().mockResolvedValue(undefined);
  mocks.apiSaveQueue.mockReset();
  mocks.apiResolve.mockReset().mockResolvedValue('http://127.0.0.1:9900/stream/test');
  mocks.apiCacheGet.mockReset().mockResolvedValue(null);
  mocks.apiMiniPushState.mockReset().mockResolvedValue(undefined);
  usePlayerStore.setState({ current: song(), queue: [song()], currentIndex: 0, playing: false, progress: 0, mode: 'sequence' });
  useLyricStore.setState({ lyric: makeLyric(), currentIndex: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('歌词索引边界 - 前奏高亮与 offset 语义', () => {
  it('findLyricIndex 首行前返回 -1，行边界归入当前行，末行后保持末行', () => {
    expect(findLyricIndex(LINES, -1)).toBe(-1);
    expect(findLyricIndex(LINES, 5)).toBe(0);
    expect(findLyricIndex(LINES, 10)).toBe(1);
    expect(findLyricIndex(LINES, 999)).toBe(5);
    expect(findLyricIndex([], 10)).toBe(-1);
  });

  it('offsetMs 正负：正数提前、负数延后，且与非有限时间一致', () => {
    expect(findLyricIndex(LINES, 9, 2000)).toBe(1);
    expect(findLyricIndex(LINES, 11, -2000)).toBe(0);
    expect(findLyricIndex(LINES, Number.NaN)).toBe(-1);
  });

  it('getActiveLyricIndex 前奏高亮首行，空歌词仍为 -1', () => {
    expect(getActiveLyricIndex(LINES, 0)).toBe(0);
    expect(getActiveLyricIndex(LINES, 9)).toBe(0);
    expect(getActiveLyricIndex(LINES, 25)).toBe(2);
    expect(getActiveLyricIndex([], 25)).toBe(-1);
    expect(getActiveLyricIndex(LINES, 11, -2000)).toBe(0);
  });
});

describe('自动滚动定位 - 真实滚动容器而非整表位移', () => {
  it('computeLyricScrollTop 使当前行居中，并对边界做钳制', () => {
    // 容器 300px、行高 38px、第 5 行 offsetTop=300 → 300 - (300-38)/2 = 169
    expect(computeLyricScrollTop(300, 38, 300)).toBe(169);
    expect(computeLyricScrollTop(10, 38, 300)).toBe(0);
    expect(computeLyricScrollTop(300, 38, 0)).toBe(0);
    expect(computeLyricScrollTop(Number.NaN, 38, 300)).toBe(0);
  });

  it('当前行变化时容器 scrollTop 随之更新，高亮行保持在中心', () => {
    const renderView = (index: number) => createElement(LyricView, { lines: LINES, currentIndex: index });
    const view = render(renderView(0));
    const scroll = view.container.querySelector('[data-testid="lyric-scroll-container"]') as HTMLDivElement;
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 300 });
    const active = view.container.querySelector('[data-index="4"]') as HTMLElement;
    Object.defineProperty(active, 'offsetTop', { configurable: true, value: 300 });
    Object.defineProperty(active, 'offsetHeight', { configurable: true, value: 38 });

    view.rerender(renderView(4));
    expect(scroll.scrollTop).toBe(computeLyricScrollTop(300, 38, 300));
    expect(scroll.scrollTop).toBe(169);
  });

  it('整行高亮：当前行加粗且标记 active，其它行降透明度', () => {
    const view = render(createElement(LyricView, { lines: LINES, currentIndex: 2 }));
    const rows = screen.getAllByTestId('lyric-line');
    expect(rows).toHaveLength(LINES.length);
    expect(rows[2].getAttribute('data-lyric-active')).toBe('true');
    expect(rows[2].textContent).toContain('第三句');
    expect(rows.filter((row) => row.getAttribute('data-lyric-active') === 'true')).toHaveLength(1);
    expect(rows[1].getAttribute('data-lyric-active')).toBe('false');
    const source = readFileSync(resolve(__dirname, '../components/lyric/LyricView.tsx'), 'utf-8');
    expect(source).toContain('fontWeight: active ? 700 : 400');
    expect(source).toContain('rgb(var(--app-accent))');
    expect(source).toContain('overflow-y-auto');
    expect(source).not.toContain('translateY(calc(40%');
    view.unmount();
  });

  it('空歌词不渲染高亮行；索引越界时回退首行避免整段无高亮', () => {
    const empty = render(createElement(LyricView, { lines: [], currentIndex: -1 }));
    expect(screen.queryAllByTestId('lyric-line')).toHaveLength(0);
    empty.unmount();

    const fallback = render(createElement(LyricView, { lines: LINES, currentIndex: -1 }));
    expect(screen.getAllByTestId('lyric-line')[0].getAttribute('data-lyric-active')).toBe('true');
  });
});

describe('单一进度源 - seek / 切歌 / 歌词变更均经同一入口', () => {
  it('seek 强制推送 ≤300ms 内更新，内嵌与桌面共用同一高亮索引', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    mocks.apiLyricPushState.mockClear();
    audioController.seek(22);
    const payload = mocks.apiLyricPushState.mock.calls[0][0];
    expect(payload).toMatchObject({ songId: 'song-1', progress: 22, currentIndex: 2 });
    expect(useLyricStore.getState().currentIndex).toBe(2);

    const embedded = render(createElement(LyricView));
    const desktop = render(createElement(LyricView, { desktop: true, lines: payload.lines, currentIndex: payload.currentIndex }));
    const highlighted = (root: HTMLElement): number => Array.from(root.querySelectorAll('[data-testid="lyric-line"]'))
      .findIndex((row) => row.getAttribute('data-lyric-active') === 'true');
    expect(highlighted(embedded.container)).toBe(payload.currentIndex);
    expect(highlighted(desktop.container)).toBe(payload.currentIndex);
    embedded.unmount();
    desktop.unmount();
    unmount();
  });

  it('切歌按 0 秒重置索引，不沿用上一首残留的 currentTime', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    fakeAudio.currentTime = 45;
    mocks.apiLyricPushState.mockClear();
    act(() => {
      usePlayerStore.setState({ current: song('song-2'), progress: 0 });
    });
    const payload = mocks.apiLyricPushState.mock.calls.at(-1)?.[0];
    expect(payload).toMatchObject({ progress: 0, currentIndex: 0 });
    expect(useLyricStore.getState().currentIndex).toBe(0);
    unmount();
  });

  it('歌词数据变化后立即重算索引：前奏阶段也有高亮行', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    fakeAudio.currentTime = 2;
    mocks.apiLyricPushState.mockClear();
    // 首行在 10s 的歌词：findLyricIndex 返回 -1，但渲染索引必须是 0
    useLyricStore.getState().setLyric({
      songId: 'song-1', source: 'online', offsetMs: 0,
      lines: [{ time: 10, text: '前奏后第一句' }, { time: 20, text: '第二句' }],
    });
    const payload = mocks.apiLyricPushState.mock.calls.at(-1)?.[0];
    expect(payload.currentIndex).toBe(0);
    expect(useLyricStore.getState().currentIndex).toBe(0);
    unmount();
  });

  it('useLyrics 不再写 currentIndex：索引写入口唯一', () => {
    const source = readFileSync(resolve(__dirname, '../hooks/useLyrics.ts'), 'utf-8');
    expect(source).not.toContain('setCurrentIndex');
    expect(source).not.toContain('findLyricIndex');
    const audio = readFileSync(resolve(__dirname, '../hooks/useAudioPlayer.ts'), 'utf-8');
    expect(audio).toContain('setCurrentIndex(currentIndex)');
  });
});
