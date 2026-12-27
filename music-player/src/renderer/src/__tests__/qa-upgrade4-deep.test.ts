// @vitest-environment jsdom
/**
 * QA 独立深度回归（UPGRADE4）——不依赖工程师自测报告，直接证明行为：
 * - REQ-8 律动必须真的把音频送进 AnalyserNode（自测只断言了节点存在，漏了图连通性）
 * - REQ-1 QQ/酷狗播放成功路径、酷狗搜索过滤与直链兜底
 * - REQ-2 热歌池失败保留旧缓存 + 合规 grep
 * - REQ-4 网易云免费直链判定与 302 Referer 链路
 * - REQ-3/5/6/8 移除 Tab、按歌名搜歌词、一次提交一次搜索、迷你窗律动 DOM
 */
import { createElement, type MutableRefObject } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import { createEmptySnapshot } from '@shared/utils/miniState';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { isNeteaseFreeAudioUrl, createNeteaseSearchSource } from '../../../main/sources/NeteaseSearchSource';
import { createQQSource } from '../../../main/sources/QQSource';
import { createKugouSource, mapKugouSong } from '../../../main/sources/KugouSource';
import { DouyinHotPoolService } from '../../../main/services/DouyinHotPoolService';
import type { SourceManager } from '../../../main/services/SourceManager';
import { equalizerEngine } from '../hooks/useEqualizer';
import { useSearchStore } from '../store/searchStore';
import { usePlayerStore } from '../store/playerStore';
import { useLyricStore } from '../store/lyricStore';
import { useSettingsStore } from '../store/settingsStore';
import { defaultSettings } from '../utils/defaultSettings';
import MiniControlBar from '../components/mini/MiniControlBar';
import OnlineSourcesPage from '../pages/OnlineSourcesPage';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mocks = vi.hoisted(() => ({
  httpJson: vi.fn(),
  httpRequest: vi.fn(),
}));
vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'qa-ua',
  httpJson: mocks.httpJson,
  httpRequest: mocks.httpRequest,
  httpText: vi.fn(),
}));

class FakeParam {
  value = 0;
}
class FakeNode {
  gain = new FakeParam();
  Q = new FakeParam();
  frequency = new FakeParam();
  delayTime = new FakeParam();
  type = '';
  buffer: unknown = null;
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  frequencyBinCount = 128;
  connect = vi.fn();
  disconnect = vi.fn();
  getByteFrequencyData = vi.fn();
}
class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  createMediaElementSource = vi.fn(() => new FakeNode());
  createBiquadFilter = vi.fn(() => new FakeNode());
  createAnalyser = vi.fn(() => new FakeNode());
  destination = new FakeNode();
  sampleRate = 44100;
  close = vi.fn().mockResolvedValue(undefined);
  constructor() {
    FakeAudioContext.last = this;
  }
}

const neteaseSong: Song = {
  id: 'netease-search:3431668317', title: '难却', artist: '平生不晚', album: '难却',
  duration: 186, source: 'network', sourceId: 'netease-search', neteaseSearchId: '3431668317', addedAt: 1,
};

function makeSettings(enabledSources: Record<string, boolean> = {}): never {
  return { get: () => ({ enabledSources, playbackCacheEnabled: false }), set: vi.fn() } as never;
}
function makeSong(id: string, sourceId: string): Song {
  return {
    id, title: `歌曲-${id}`, artist: '歌手', album: '', duration: 100,
    source: 'network', sourceId, addedAt: 1,
  };
}
const readSource = (relative: string): string => readFileSync(resolve(process.cwd(), relative), 'utf8');

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  FakeAudioContext.last = null;
  useSettingsStore.setState({ settings: defaultSettings() });
  useSearchStore.setState({ keyword: '', version: 0 });
  useLyricStore.setState({ lyric: { songId: '', lines: [], offsetMs: 0, source: 'none' }, currentIndex: 0 });
  usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  mocks.httpJson.mockReset();
  mocks.httpRequest.mockReset();
});

afterEach(() => {
  cleanup();
  equalizerEngine.destroy();
  delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('QA REQ-8 律动音频图连通性（行为证明）', () => {
  const targets = (node: unknown): unknown[] => {
    const connect = (node as { connect?: unknown } | null)?.connect;
    if (!connect || (typeof connect !== 'function' && typeof connect !== 'object') || !('mock' in connect)) {
      return [];
    }
    const mock = (connect as { mock: { calls: unknown[][] } }).mock;
    return mock.calls.map((call) => call[0]);
  };

  it('AnalyserNode 必须在活跃音频图：high→analyser→destination，否则律动恒为 0', () => {
    equalizerEngine.attach(new FakeNode() as unknown as HTMLAudioElement);
    const ctx = FakeAudioContext.last;
    const { source, low, mid, high, analyser } = equalizerEngine.runtime;
    expect(
      targets(source).includes(low) && targets(low).includes(mid) && targets(mid).includes(high),
      '三段 EQ 必须常驻音频图，否则滤波无声',
    ).toBe(true);
    expect(
      targets(high).includes(analyser) && targets(analyser).includes(ctx?.destination),
      'AnalyserNode 必须串在 high 与 destination 之间，否则 getByteFrequencyData 恒为 0',
    ).toBe(true);
  });

  it('切换 EQ 预设后 AnalyserNode 引用与连接不变，律动与滤波共存', () => {
    equalizerEngine.attach(new FakeNode() as unknown as HTMLAudioElement);
    const ctx = FakeAudioContext.last;
    const analyser = equalizerEngine.runtime.analyser;
    equalizerEngine.applyPreset('rock');
    equalizerEngine.applyPreset('pop');
    expect(equalizerEngine.runtime.analyser).toBe(analyser);
    expect(targets(analyser).includes(ctx?.destination)).toBe(true);
    expect(equalizerEngine.runtime.low?.gain.value).toBe(3);
  });
});

describe('QA REQ-1 QQ/酷狗 播放成功路径与搜索过滤', () => {
  it('QQ 公开直链探测成功时返回 URL 与 Referer（不走 VIP/签名接口）', async () => {
    mocks.httpRequest.mockResolvedValue({ status: 206 });
    const source = createQQSource({ settings: makeSettings() });
    const track = await source.resolve({ ...makeSong('qq:003BgwNZ3gUjR2', 'qq'), qqSongId: '003BgwNZ3gUjR2' });
    expect(track.url).toContain('ws.stream.qqmusic.qq.com/C100003BgwNZ3gUjR2');
    expect(track.headers?.Referer).toBe('https://y.qq.com/');
    expect(mocks.httpRequest).toHaveBeenCalled();
  });

  it('酷狗搜索调用 song_search_v2 且过滤付费曲（PayType>0 不展示）', async () => {
    mocks.httpJson.mockResolvedValue({
      status: 1,
      data: { lists: [
        { SongName: '难却', SingerName: '平生不晚', FileHash: 'FREEHASH', Duration: 186 },
        { SongName: 'VIP曲', SingerName: '某歌手', FileHash: 'PAIDHASH', PayType: 1 },
      ] },
    });
    const source = createKugouSource({ settings: makeSettings() });
    const songs = await source.search('难却');
    expect(songs).toHaveLength(1);
    expect(songs[0].kugouFileHash).toBe('FREEHASH');
    const url = String(mocks.httpJson.mock.calls[0][0]);
    expect(url).toContain('song_search_v2');
    expect(url).toContain(encodeURIComponent('难却'));
    expect(mapKugouSong({ SongName: 'x', FileHash: '' })).toBeNull();
  });

  it('酷狗主直链为空时回退 backup_url', async () => {
    mocks.httpJson.mockResolvedValue({
      status: 1, errcode: 0, pay_type: 0, privilege: 0,
      url: '', backup_url: ['https://backup.kugou.com/a.mp3'],
    });
    const source = createKugouSource({ settings: makeSettings() });
    const track = await source.resolve({ ...makeSong('kugou:FREEHASH', 'kugou'), kugouFileHash: 'FREEHASH' });
    expect(track.url).toBe('https://backup.kugou.com/a.mp3');
  });

  it('四平台默认启用：defaultSettings + 老配置合并均无 qq/kugou 关闭', () => {
    const defaults = defaultSettings();
    expect(defaults.enabledSources.qq).toBe(true);
    expect(defaults.enabledSources.kugou).toBe(true);
    // 老配置只含 netease-search：合并后 qq/kugou 仍必须默认启用（零迁移）
    const merged = mergeSettingsWithDefaults(defaults, {
      enabledSources: { 'netease-search': true },
    } as never);
    expect(merged.enabledSources.qq).toBe(true);
    expect(merged.enabledSources.kugou).toBe(true);
  });
});

describe('QA REQ-2 热歌池缓存与合规', () => {
  it('缓存过期后拉取失败时保留旧缓存，而不是清空', async () => {
    let now = 1000;
    const first = makeSong('netease-search:a', 'netease-search');
    const search = vi.fn(async () => [first]);
    const service = new DouyinHotPoolService({ search } as unknown as SourceManager, () => now);
    const cached = await service.getHotPool();
    expect(cached).toEqual([first]);
    now += 31 * 60 * 1000;
    search.mockImplementation(async () => { throw new Error('风控'); });
    const afterFailure = await service.getHotPool();
    expect(afterFailure).toEqual(cached);
  });

  it('生产代码无 _$jsvmprt 签名伪造；新增热歌池链路不调用 douyin.com/search', () => {
    for (const file of [
      'src/main/services/DouyinHotPoolService.ts',
      'src/main/ipc/sourceHandlers.ts',
      'src/shared/utils/douyinHot.ts',
    ]) {
      expect(readSource(file)).not.toMatch(/douyin\.com\/search/i);
    }
    for (const file of [
      'src/main/services/DouyinHotPoolService.ts',
      'src/shared/utils/douyinHot.ts',
      'src/renderer/src/components/sources/DouyinSourceView.tsx',
    ]) {
      expect(readSource(file)).not.toMatch(/jsvmprt/i);
    }
  });

  it('既有 fetchDouyinHotPool / buildDouyinHotPool 源文件未被 UPGRADE4 改写', () => {
    const hotUtil = readSource('src/shared/utils/douyinHot.ts');
    // 旧函数仍保留自己的去重键与洗牌语义，新函数独立存在
    expect(hotUtil).toMatch(/export function buildDouyinHotPool[\s\S]*shuffleSongs/);
    expect(hotUtil).toMatch(/export function buildCrossPlatformHotPool[\s\S]*songIdentityKey/);
    expect(readSource('src/main/ipc/recommendHandlers.ts')).toContain('RECOMMEND_DOUYIN_HOT');
  });
});

describe('QA REQ-4 网易云直链判定与 302 链路', () => {
  it('isNeteaseFreeAudioUrl 只接受 music.126.net 的 http/https 直链', () => {
    expect(isNeteaseFreeAudioUrl('http://m701.music.126.net/2026/x.mp3')).toBe(true);
    expect(isNeteaseFreeAudioUrl('https://music.126.net/a.mp3')).toBe(true);
    expect(isNeteaseFreeAudioUrl('https://evil.com/a.mp3')).toBe(false);
    expect(isNeteaseFreeAudioUrl('javascript:alert(1)')).toBe(false);
  });

  it('resolve 从 302 取免费直链并注入 Referer，禁止把 http CDN 直接交给渲染层', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 302,
      headers: { get: (name: string) => (name.toLowerCase() === 'location' ? 'http://m701.music.126.net/x.mp3' : null) },
    });
    vi.stubGlobal('fetch', fetchMock);
    const source = createNeteaseSearchSource();
    const track = await source.resolve(neteaseSong);
    expect(track.url).toBe('http://m701.music.126.net/x.mp3');
    expect(track.headers?.Referer).toBe('https://music.163.com/');
    const init = fetchMock.mock.calls[0][1] as { redirect?: string; headers?: Record<string, string> };
    expect(init.redirect).toBe('manual');
    expect(init.headers?.Referer).toBe('https://music.163.com/');
  });

  it('302 到非免费域时抛 VIP_OR_PAID 中文降级', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      status: 302,
      headers: { get: () => 'https://vip.163.com/pay' },
    }));
    const source = createNeteaseSearchSource();
    await expect(source.resolve(neteaseSong)).rejects.toMatchObject({ code: 'VIP_OR_PAID' });
  });
});

describe('QA REQ-3 网络音源 Tab 移除但文件保留', () => {
  it('OnlineSourcesPage 无 network 类型/引用，三 Tab 固定；文件仍保留', () => {
    const page = readSource('src/renderer/src/pages/OnlineSourcesPage.tsx');
    expect(page).not.toMatch(/NetworkSourceView/);
    expect(page).not.toMatch(/'network'/);
    // 注释允许出现「移除网络音源」说明，但绝不能有渲染标签或渲染分支
    expect(page).not.toMatch(/label="网络音源"/);
    expect(page).not.toMatch(/tab === 'network'/);
    expect(page).toContain("type OnlineTab = 'search' | 'bilibili' | 'douyin'");
    expect(() => readSource('src/renderer/src/components/sources/NetworkSourceView.tsx')).not.toThrow();
    expect(() => readSource('src/main/sources/PublicApiSource.ts')).not.toThrow();
  });
});

describe('QA REQ-5/REQ-6 按歌名搜歌词与一次提交一次搜索', () => {
  function installBridge(): void {
    const bridge = {
      source: {
        list: vi.fn().mockResolvedValue({ code: 0, data: [{ id: 'netease-search', name: '网易云', description: '', enabled: true }] }),
        search: vi.fn().mockResolvedValue({ code: 0, data: [] }),
        resolve: vi.fn().mockResolvedValue({ code: 0, data: 'http://127.0.0.1/stream/x' }),
        hotPool: vi.fn().mockResolvedValue({ code: 0, data: [] }),
      },
      lyric: {
        searchCandidates: vi.fn().mockResolvedValue({ code: 0, data: [] }),
        select: vi.fn().mockResolvedValue({ code: 0, data: { songId: 'lyric-query:难却', lines: [], offsetMs: 0, source: 'online' } }),
        pushState: vi.fn().mockResolvedValue({ code: 0, data: undefined }),
      },
      playlist: {
        list: vi.fn().mockResolvedValue({ code: 0, data: { playlists: [], favorites: [], recent: [] } }),
        addHistory: vi.fn().mockResolvedValue({ code: 0, data: undefined }),
        saveQueue: vi.fn().mockResolvedValue({ code: 0, data: undefined }),
      },
      cache: { get: vi.fn().mockResolvedValue({ code: 0, data: null }) },
      mini: { pushState: vi.fn().mockResolvedValue({ code: 0, data: undefined }), pushAudioLevel: vi.fn().mockResolvedValue({ code: 0, data: undefined }) },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
  }

  it('按歌名搜歌词复用 searchCandidates，临时 songId 不污染真实播放曲', async () => {
    installBridge();
    render(createElement(OnlineSourcesPage));
    fireEvent.click(screen.getByRole('button', { name: '按歌名搜歌词' }));
    const input = await screen.findByLabelText('歌词歌名');
    fireEvent.change(input, { target: { value: '难却' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索歌词' }));
    await waitFor(() => {
      const apiRef = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
      expect(apiRef.lyric.searchCandidates).toHaveBeenCalledTimes(1);
    });
    const apiRef = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    const song = (apiRef.lyric.searchCandidates as ReturnType<typeof vi.fn>).mock.calls[0][0] as Song;
    expect(song.id).toBe('lyric-query:难却');
    expect(song.sourceId).toBe('lyric-query');
    expect(apiRef.source.search).not.toHaveBeenCalled();
  });

  it('在线音乐页一次回车只触发一次 api.source.search（不是点几次才出结果）', async () => {
    installBridge();
    render(createElement(OnlineSourcesPage));
    const input = screen.getByLabelText('在线音乐搜索');
    fireEvent.change(input, { target: { value: '难却' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    await waitFor(() => {
      const apiRef = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
      expect(apiRef.source.search).toHaveBeenCalledTimes(1);
    });
    expect(useSearchStore.getState().version).toBe(1);
  });
});

describe('QA REQ-8 迷你窗律动 DOM 行为', () => {
  it('装饰层 pointer-events:none；能量驱动 transform，暂停回基线（ref 不触发 setState）', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const levelRef: MutableRefObject<number> = { current: 0.8 };
    const { container, rerender } = render(createElement(MiniControlBar, {
      state: { ...createEmptySnapshot(), playing: true, current: neteaseSong },
      command: vi.fn(),
      close: vi.fn(),
      audioLevelRef: levelRef,
    }));
    const decor = container.querySelector('div[aria-hidden="true"]') as HTMLElement;
    expect(decor.className).toContain('pointer-events-none');
    frames[frames.length - 1](16);
    expect(decor.style.transform).toMatch(/scale\(1\.2/);
    expect(decor.style.transform).toContain('translateY(-8px)');

    levelRef.current = 0;
    rerender(createElement(MiniControlBar, {
      state: { ...createEmptySnapshot(), playing: false, current: neteaseSong },
      command: vi.fn(),
      close: vi.fn(),
      audioLevelRef: levelRef,
    }));
    frames[frames.length - 1](32);
    expect(decor.style.transform).toBe('translateY(0px) scale(1)');
  });

  it('prefers-reduced-motion 开启时动画停基线', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => { frames.push(cb); return frames.length; }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const levelRef: MutableRefObject<number> = { current: 1 };
    const { container } = render(createElement(MiniControlBar, {
      state: { ...createEmptySnapshot(), playing: true, current: neteaseSong },
      command: vi.fn(), close: vi.fn(), audioLevelRef: levelRef,
    }));
    const decor = container.querySelector('div[aria-hidden="true"]') as HTMLElement;
    frames[frames.length - 1](16);
    expect(decor.style.transform).toBe('translateY(0px) scale(1)');
  });
});
