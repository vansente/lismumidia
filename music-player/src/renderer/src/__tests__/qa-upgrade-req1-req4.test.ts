// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Song } from '@shared/types/models';
import GlobalSearchPage from '../pages/GlobalSearchPage';
import OnlineSourcesPage from '../pages/OnlineSourcesPage';
import { useLibraryStore } from '../store/libraryStore';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import { useSearchStore } from '../store/searchStore';

/** QA 补充：REQ-1 三种搜索播放入口只播当前曲；REQ-4 搜索框迁移且无曲库副作用 */

function makeSong(id: string): Song {
  return {
    id,
    title: `歌曲-${id}`,
    artist: '测试歌手',
    album: '测试专辑',
    duration: 120,
    source: 'network',
    sourceId: 'net-source',
    addedAt: 1,
  };
}

const songA = makeSong('A');
const songB = makeSong('B');
const queueSong1 = makeSong('queued-1');
const queueSong2 = makeSong('queued-2');
const ok = (data: unknown) => ({ code: 0, data });

function installBridge(results: Song[]): { resolve: ReturnType<typeof vi.fn>; saveQueue: ReturnType<typeof vi.fn> } {
  const resolve = vi.fn().mockImplementation(async (song: Song) => ok(`http://127.0.0.1:9987/stream/${song.id}`));
  const saveQueue = vi.fn().mockResolvedValue(ok(undefined));
  const bridge = {
    source: {
      list: vi.fn().mockResolvedValue(ok([{ id: 'net-source', name: '网络音源', description: '', enabled: true }])),
      search: vi.fn().mockResolvedValue(ok(results)),
      resolve,
    },
    playlist: {
      list: vi.fn().mockResolvedValue(ok({ playlists: [], favorites: [], recent: [] })),
      saveQueue,
      toggleFavorite: vi.fn().mockResolvedValue(ok(true)),
      addSong: vi.fn().mockResolvedValue(ok(undefined)),
    },
    lyric: { pushState: vi.fn().mockResolvedValue(ok(undefined)) },
  };
  (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
  return { resolve, saveQueue };
}

describe('QA 补充 REQ-1 - 搜索播放三种入口只播当前曲', () => {
  beforeEach(() => {
    installBridge([songA, songB]);
    useSearchStore.setState({ keyword: '关键词', version: 1 });
    usePlaylistStore.setState({ playlists: [], favorites: [], recent: [] });
    usePlayerStore.setState({
      current: queueSong1,
      queue: [queueSong1, queueSong2],
      currentIndex: 0,
      playing: false,
      progress: 12,
      duration: 100,
      mode: 'sequence',
    });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    vi.clearAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
    useSearchStore.setState({ keyword: '', version: 0 });
  });

  it('AC-1.2 点击播放按钮：搜索曲去重后追加队尾并播放，既有队列保留', async () => {
    render(createElement(GlobalSearchPage));
    const row = (await screen.findByText(songB.title)).closest('[role="button"]') as HTMLElement;
    expect(row).toBeTruthy();

    fireEvent.click(within(row).getByText('播放'));

    await waitFor(() => expect(usePlayerStore.getState().current?.id).toBe('B'));
    const state = usePlayerStore.getState();
    // 新语义：不清空既有队列，搜索曲追加到队尾
    expect(state.queue.map((song) => song.id)).toEqual(['queued-1', 'queued-2', 'B']);
    expect(state.currentIndex).toBe(2);
    expect(state.progress).toBe(0);
    expect(state.playing).toBe(true);
    expect(state.queue.some((song) => song.id === 'A')).toBe(false);
  });

  it('AC-1.1 双击结果行：搜索曲追加队尾播放，既有队列保留', async () => {
    render(createElement(GlobalSearchPage));

    fireEvent.doubleClick(await screen.findByText(songA.title));

    await waitFor(() => expect(usePlayerStore.getState().current?.id).toBe('A'));
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['queued-1', 'queued-2', 'A']);
  });

  it('AC-1.1 右键「立即播放」：搜索曲追加队尾播放，既有队列保留', async () => {
    render(createElement(GlobalSearchPage));

    fireEvent.contextMenu(await screen.findByText(songA.title), { clientX: 40, clientY: 40 });
    fireEvent.click(await screen.findByText('立即播放'));

    await waitFor(() => expect(usePlayerStore.getState().current?.id).toBe('A'));
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['queued-1', 'queued-2', 'A']);
  });

  it('AC-1.4 搜索曲位于队尾时再点「下一首」回到队首，不跳到其他搜索结果', async () => {
    render(createElement(GlobalSearchPage));
    const row = (await screen.findByText(songB.title)).closest('[role="button"]') as HTMLElement;
    fireEvent.click(within(row).getByText('播放'));
    await waitFor(() => expect(usePlayerStore.getState().current?.id).toBe('B'));

    usePlayerStore.getState().next();
    expect(usePlayerStore.getState().current?.id).toBe('queued-1');
  });

  it('AC-1.3 右键加入队列 / 下一首播放能力保持原语义', async () => {
    installBridge([songA, songB]);
    render(createElement(GlobalSearchPage));

    fireEvent.contextMenu(await screen.findByText(songA.title), { clientX: 40, clientY: 40 });
    fireEvent.click(await screen.findByText('加入播放队列'));
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['queued-1', 'queued-2', 'A']);

    fireEvent.contextMenu(await screen.findByText(songA.title), { clientX: 40, clientY: 40 });
    fireEvent.click(await screen.findByText('下一首播放'));
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['queued-1', 'A', 'queued-2']);
  });

  it('playSolo 去重后追加到队尾并播放，保留原有播放序列', () => {
    const { saveQueue } = installBridge([songA]);
    // 先构造既有手动队列：A 在队首
    usePlayerStore.getState().playQueue([songA, { ...songA, id: 'queued-2' }], 0);
    usePlayerStore.getState().playSolo(songB);

    // 既有队列保留，B 追加到队尾；当前曲目为 B
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['A', 'queued-2', 'B']);
    expect(usePlayerStore.getState().current?.id).toBe('B');
    expect(usePlayerStore.getState().currentIndex).toBe(2);
    expect(saveQueue).toHaveBeenLastCalledWith(['A', 'queued-2', 'B']);
  });

  it('playSolo 对已在队列中的歌曲先移除旧位置再追加到队尾', () => {
    const { saveQueue } = installBridge([songA]);
    usePlayerStore.getState().playQueue([songA, { ...songB, id: 'queued-2' }], 0);
    usePlayerStore.getState().playSolo(songA);

    // A 的旧位置被移除，追加到队尾
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['queued-2', 'A']);
    expect(saveQueue).toHaveBeenLastCalledWith(['queued-2', 'A']);
  });
});

describe('QA 补充 REQ-4 - 搜索框迁移且无 libraryStore 副作用', () => {
  afterEach(() => {
    cleanup();
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    useLibraryStore.setState({ filter: '', songs: [] });
    useSearchStore.setState({ keyword: '', version: 0 });
  });

  it('AC-4.3 searchStore.submit 不修改 libraryStore.filter，仅广播 global-search', () => {
    useLibraryStore.setState({ filter: 'local-keyword' });
    const listener = vi.fn();
    window.addEventListener('global-search', listener);

    useSearchStore.getState().submit('周杰伦');

    expect(useLibraryStore.getState().filter).toBe('local-keyword');
    expect(useSearchStore.getState().keyword).toBe('周杰伦');
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0][0] as CustomEvent).detail).toBe('周杰伦');
    window.removeEventListener('global-search', listener);
  });

  it('AC-4.2 在线音乐页有搜索框，回车提交 / 清空行为与原顶部搜索一致', async () => {
    installBridge([songA]);
    useLibraryStore.setState({ filter: 'local-keyword' });
    render(createElement(OnlineSourcesPage));

    const input = await screen.findByLabelText('在线音乐搜索');
    fireEvent.change(input, { target: { value: '周杰伦' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(useSearchStore.getState().keyword).toBe('周杰伦');
    expect(useLibraryStore.getState().filter).toBe('local-keyword');

    fireEvent.click(await screen.findByLabelText('清空搜索'));
    expect(useSearchStore.getState().keyword).toBe('');
    expect((input as HTMLInputElement).value).toBe('');
    expect(useLibraryStore.getState().filter).toBe('local-keyword');
  });
});
