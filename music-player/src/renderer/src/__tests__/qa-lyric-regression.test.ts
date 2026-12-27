// @vitest-environment jsdom
/**
 * QA 独立回归补测（问题1 歌词同步/高亮）
 * 覆盖工程师用例未触及的边界：NaN/越界索引兜底、参数化滚动居中数学、
 * findLyricIndex 单一实现、seek 绕过节流、桌面强调色变量保留。
 */
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

import type { Song } from '@shared/types/models';
import { getActiveLyricIndex } from '../utils/lrcParser';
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
];

function song(id = 'song-qa'): Song {
  return {
    id, title: 'QA 回归歌曲', artist: '歌手', album: '', duration: 100,
    source: 'network', sourceId: 'bilibili',
    remoteUrl: 'http://127.0.0.1:9900/stream/test', addedAt: 1,
  };
}

function makeLyric() {
  return { songId: 'song-qa', lines: LINES, offsetMs: 0, source: 'online' as const };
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
  addEventListener(): void { /* 测试替身无需真实事件 */ }
  removeEventListener(): void { /* 测试替身无需真实事件 */ }
  play(): Promise<void> { this.paused = false; return Promise.resolve(); }
  pause(): void { this.paused = true; }
  load(): void { /* 无需解码 */ }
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
  usePlayerStore.setState({
    current: song(), queue: [song()], currentIndex: 0,
    playing: false, progress: 0, mode: 'sequence',
  });
  useLyricStore.setState({ lyric: makeLyric(), currentIndex: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('QA - computeLyricScrollTop 参数化居中数学', () => {
  const layouts = [
    { label: '小视口/普通行高', viewport: 200, lineHeight: 38 },
    { label: '大视口/桌面行高', viewport: 600, lineHeight: 52 },
    { label: '视口等于行高', viewport: 38, lineHeight: 38 },
    { label: '视口小于行高', viewport: 20, lineHeight: 38 },
    { label: '奇数视口/奇数行高', viewport: 301, lineHeight: 37 },
  ];

  for (const { label, viewport, lineHeight } of layouts) {
    it(`${label}：首行/中间行/末行滚动后行中心落在视口中心`, () => {
      // 真实布局：上占位 50%视口 + N*行高 + 下占位 50%视口
      const count = 8;
      const offsetTopOf = (k: number): number => viewport * 0.5 + k * lineHeight;
      for (const k of [0, 3, count - 1]) {
        const scrollTop = computeLyricScrollTop(offsetTopOf(k), lineHeight, viewport);
        expect(scrollTop).toBeGreaterThanOrEqual(0);
        expect(scrollTop).toBeLessThanOrEqual(count * lineHeight);
        const lineCenter = offsetTopOf(k) + lineHeight / 2 - scrollTop;
        expect(Math.abs(lineCenter - viewport / 2)).toBeLessThan(1e-9);
      }
    });
  }

  it('非法 viewport / offsetTop 回退 0，不产生负 scrollTop', () => {
    expect(computeLyricScrollTop(100, 38, Number.NaN)).toBe(0);
    expect(computeLyricScrollTop(100, 38, -1)).toBe(0);
    expect(computeLyricScrollTop(100, 38, 0)).toBe(0);
    expect(computeLyricScrollTop(Number.NaN, 38, 300)).toBe(0);
    expect(computeLyricScrollTop(100, Number.NaN, 300)).toBe(0);
  });
});

describe('QA - LyricView 高亮兜底（有歌词必有且仅有一行高亮）', () => {
  it('NaN / 负数 / 越界索引全部回退首行，且恰好一行高亮', () => {
    for (const index of [Number.NaN, -1, -99, LINES.length, 999]) {
      const view = render(createElement(LyricView, { lines: LINES, currentIndex: index }));
      const active = screen.getAllByTestId('lyric-line')
        .filter((row) => row.getAttribute('data-lyric-active') === 'true');
      expect(active).toHaveLength(1);
      expect(active[0].getAttribute('data-index')).toBe('0');
      view.unmount();
    }
  });

  it('每个合法索引都恰好高亮对应行', () => {
    for (let index = 0; index < LINES.length; index += 1) {
      const view = render(createElement(LyricView, { lines: LINES, currentIndex: index }));
      const active = screen.getAllByTestId('lyric-line')
        .filter((row) => row.getAttribute('data-lyric-active') === 'true');
      expect(active).toHaveLength(1);
      expect(active[0].getAttribute('data-index')).toBe(String(index));
      view.unmount();
    }
  });

  it('空歌词不渲染任何数据行（无高亮但不报错）', () => {
    const view = render(createElement(LyricView, { lines: [], currentIndex: Number.NaN }));
    expect(screen.queryAllByTestId('lyric-line')).toHaveLength(0);
    view.unmount();
  });

  it('桌面窗保留 --lyric-active-color，内嵌使用主题强调色，非当前行降透明度', () => {
    const source = readFileSync(resolve(__dirname, '../components/lyric/LyricView.tsx'), 'utf-8');
    expect(source).toContain('var(--lyric-active-color, rgb(var(--app-accent)))');
    expect(source).toContain('rgb(var(--app-accent))');
    expect(source).toContain('opacity: active ? 1 : 0.42');
    // 根因修复：不再用按列表自身高度解析的百分比位移
    expect(source).not.toContain('translateY(calc(40%');
    expect(source).toContain('overflow-y-auto');
  });
});

describe('QA - LyricView 滚动定位（jsdom 组件级）', () => {
  it('中间行：容器 scrollTop 按真实 offsetTop 与视口高度设为居中值', () => {
    const viewport = 260;
    const lineHeight = 38;
    const offsetTop = viewport * 0.5 + 3 * lineHeight; // 第 4 行
    const view = render(createElement(LyricView, { lines: LINES, currentIndex: 0 }));
    const container = view.container.querySelector('[data-testid="lyric-scroll-container"]') as HTMLDivElement;
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: viewport });
    const target = view.container.querySelector('[data-index="3"]') as HTMLElement;
    Object.defineProperty(target, 'offsetTop', { configurable: true, value: offsetTop });
    Object.defineProperty(target, 'offsetHeight', { configurable: true, value: lineHeight });

    view.rerender(createElement(LyricView, { lines: LINES, currentIndex: 3 }));
    expect(container.scrollTop).toBe(computeLyricScrollTop(offsetTop, lineHeight, viewport));
    expect(container.scrollTop).toBe(offsetTop - (viewport - lineHeight) / 2);
    view.unmount();
  });

  it('首行：占位使 offsetTop>0，scrollTop 非 0 且首行仍居中', () => {
    const viewport = 200;
    const lineHeight = 38;
    const offsetTop = viewport * 0.5;
    const view = render(createElement(LyricView, { lines: LINES, currentIndex: 4 }));
    const container = view.container.querySelector('[data-testid="lyric-scroll-container"]') as HTMLDivElement;
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: viewport });
    const target = view.container.querySelector('[data-index="0"]') as HTMLElement;
    Object.defineProperty(target, 'offsetTop', { configurable: true, value: offsetTop });
    Object.defineProperty(target, 'offsetHeight', { configurable: true, value: lineHeight });

    view.rerender(createElement(LyricView, { lines: LINES, currentIndex: 0 }));
    expect(container.scrollTop).toBe(offsetTop - (viewport - lineHeight) / 2);
    expect(container.scrollTop).toBeGreaterThan(0);
    view.unmount();
  });
});

describe('QA - 单一进度源与工具函数边界', () => {
  it('seek 绕过 150ms 节流：连续两次 seek 都立即推送', () => {
    const { unmount } = renderHook(() => useAudioPlayer());
    act(() => { audioController.seek(1); }); // 占用节流窗口
    mocks.apiLyricPushState.mockClear();
    act(() => { audioController.seek(30); }); // 非 force 会被节流，seek 强制推送
    expect(mocks.apiLyricPushState).toHaveBeenCalledTimes(1);
    expect(mocks.apiLyricPushState.mock.calls[0][0]).toMatchObject({ progress: 30, currentIndex: 3 });
    expect(useLyricStore.getState().currentIndex).toBe(3);
    unmount();
  });

  it('getActiveLyricIndex：前奏/NaN/空/末行后/offset 全部符合预期', () => {
    expect(getActiveLyricIndex([], 10)).toBe(-1);
    expect(getActiveLyricIndex(LINES, -100)).toBe(0);
    expect(getActiveLyricIndex(LINES, Number.NaN)).toBe(0);
    expect(getActiveLyricIndex(LINES, 10)).toBe(1);
    expect(getActiveLyricIndex(LINES, 1e9)).toBe(LINES.length - 1);
    expect(getActiveLyricIndex([{ time: 10, text: 'a' }], 9, 2000)).toBe(0);
  });

  it('findLyricIndex 仅 shared 一处实现，renderer 只做 re-export', () => {
    function walk(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (
        entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
      ));
    }
    const srcRoot = resolve(__dirname, '../../..');
    const functionSignature = 'export function findLyricIndex';
    const implementations = walk(srcRoot)
      .filter((file) => /\.(ts|tsx)$/.test(file))
      // 排除测试文件自身：断言里包含函数签名字符串，否则会自匹配
      .filter((file) => !file.replace(/\\/g, '/').includes('/__tests__/'))
      .filter((file) => readFileSync(file, 'utf-8').includes(functionSignature));
    expect(implementations).toHaveLength(1);
    expect(implementations[0].replace(/\\/g, '/')).toContain('/shared/utils/lrc.ts');

    const renderer = readFileSync(resolve(__dirname, '../utils/lrcParser.ts'), 'utf-8');
    expect(renderer).toContain('findLyricIndex as sharedFindLyricIndex');
    expect(renderer).not.toContain('export function findLyricIndex');
  });
});
