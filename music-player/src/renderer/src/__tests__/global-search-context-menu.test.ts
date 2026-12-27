// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { Playlist, Song } from '@shared/types/models';
import GlobalSearchPage from '../pages/GlobalSearchPage';
import { useToastStore } from '../components/common/ToastHost';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import { useSearchStore } from '../store/searchStore';
import { createSearchContextMenuHandlers } from '../utils/searchContextMenu';

function makeSong(id: string, overrides: Partial<Song> = {}): Song {
  return {
    id,
    title: `歌曲-${id}`,
    artist: '测试歌手',
    album: '测试专辑',
    duration: 120,
    source: 'network',
    sourceId: 'net-source',
    addedAt: 1,
    ...overrides,
  };
}

function makePlaylist(id: string, name: string): Playlist {
  return {
    id,
    name,
    songIds: [],
    isSystem: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('全局搜索右键菜单 - 回调接线（纯函数）', () => {
  it('立即播放复用注入的 play，且不产生额外提示', () => {
    const song = makeSong('net-1', { title: '网络歌曲' });
    const play = vi.fn();
    const notify = vi.fn();
    const handlers = createSearchContextMenuHandlers({
      play,
      toggleFavorite: vi.fn().mockResolvedValue(true),
      addSong: vi.fn().mockResolvedValue(undefined),
      appendToQueue: vi.fn(),
      playNext: vi.fn(),
      playlists: [],
      notify,
    });

    handlers.onPlay(song);

    expect(play).toHaveBeenCalledWith(song);
    expect(play.mock.calls[0][0]).toBe(song); // 完整快照，不是 id
    expect(notify).not.toHaveBeenCalled();
  });

  it('收藏/取消收藏传完整 Song 快照，并按返回值提示', async () => {
    const song = makeSong('net-2', { title: '收藏测试' });
    const toggleFavorite = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const notify = vi.fn();
    const handlers = createSearchContextMenuHandlers({
      play: vi.fn(),
      toggleFavorite,
      addSong: vi.fn().mockResolvedValue(undefined),
      appendToQueue: vi.fn(),
      playNext: vi.fn(),
      playlists: [],
      notify,
    });

    handlers.onToggleFavorite(song);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('已收藏：收藏测试', 'success'));
    expect(toggleFavorite.mock.calls[0][0]).toBe(song);

    handlers.onToggleFavorite(song);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('已取消收藏：收藏测试', 'success'));
  });

  it('收藏操作失败时给出降级失败提示', async () => {
    const song = makeSong('net-2f', { title: '收藏失败' });
    const toggleFavorite = vi.fn().mockRejectedValue(new Error('offline'));
    const notify = vi.fn();
    const handlers = createSearchContextMenuHandlers({
      play: vi.fn(),
      toggleFavorite,
      addSong: vi.fn().mockResolvedValue(undefined),
      appendToQueue: vi.fn(),
      playNext: vi.fn(),
      playlists: [],
      notify,
    });

    handlers.onToggleFavorite(song);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('收藏操作失败'));
    expect(toggleFavorite.mock.calls[0][0]).toBe(song);
  });

  it('加入播放队列使用 appendToQueue（队尾），下一首播放使用 playNext', () => {
    const song = makeSong('net-3', { title: '入队测试' });
    const appendToQueue = vi.fn();
    const playNext = vi.fn();
    const notify = vi.fn();
    const handlers = createSearchContextMenuHandlers({
      play: vi.fn(),
      toggleFavorite: vi.fn().mockResolvedValue(true),
      addSong: vi.fn().mockResolvedValue(undefined),
      appendToQueue,
      playNext,
      playlists: [],
      notify,
    });

    handlers.onAddToQueue(song);
    handlers.onPlayNext(song);

    expect(appendToQueue).toHaveBeenCalledWith(song);
    expect(playNext).toHaveBeenCalledWith(song);
    expect(notify).toHaveBeenCalledWith('已加入播放队列末尾：入队测试', 'success');
    expect(notify).toHaveBeenCalledWith('将作为下一首播放：入队测试', 'success');
  });

  it('加入歌单传 playlistId 与完整 Song 快照，提示使用歌单名；失败时降级提示', async () => {
    const song = makeSong('net-4', { title: '歌单测试' });
    const addSong = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
    const notify = vi.fn();
    const handlers = createSearchContextMenuHandlers({
      play: vi.fn(),
      toggleFavorite: vi.fn().mockResolvedValue(true),
      addSong,
      appendToQueue: vi.fn(),
      playNext: vi.fn(),
      playlists: [makePlaylist('pl-1', '我的歌单')],
      notify,
    });

    handlers.onAddToPlaylist('pl-1', song);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('已加入歌单「我的歌单」：歌单测试', 'success'));
    expect(addSong.mock.calls[0]).toEqual(['pl-1', song]);

    handlers.onAddToPlaylist('pl-1', song);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('加入歌单失败'));
  });
});

describe('全局搜索右键菜单 - 页面集成', () => {
  const netSong = makeSong('net-page', { title: '网络歌曲', source: 'network', sourceId: 'net-source' });
  const currentSong = makeSong('cur', { title: '当前播放' });
  const otherSong = makeSong('other', { title: '后续歌曲' });
  const playlist = makePlaylist('pl-1', '我的歌单');
  const remoteUrl = 'http://127.0.0.1:9987/stream/net-page';

  function installBridge(searchResults: Song[] = [netSong]): void {
    const ok = (data: unknown) => ({ code: 0, data });
    const bridge = {
      source: {
        list: vi.fn().mockResolvedValue(ok([
          { id: 'net-source', name: '网络音源', description: '', enabled: true },
        ])),
        search: vi.fn().mockResolvedValue(ok(searchResults)),
        resolve: vi.fn().mockResolvedValue(ok(remoteUrl)),
      },
      playlist: {
        saveQueue: vi.fn().mockResolvedValue(ok(undefined)),
        list: vi.fn().mockResolvedValue(ok({ playlists: [playlist], favorites: [], recent: [] })),
        toggleFavorite: vi.fn().mockResolvedValue(ok(true)),
        addSong: vi.fn().mockResolvedValue(ok(undefined)),
      },
      lyric: { pushState: vi.fn().mockResolvedValue(ok(undefined)) },
    };
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
  }

  function getBridge(): {
    source: { resolve: ReturnType<typeof vi.fn> };
    playlist: { toggleFavorite: ReturnType<typeof vi.fn>; addSong: ReturnType<typeof vi.fn> };
  } {
    return (window as unknown as { electronAPI: ElectronAPI }).electronAPI as unknown as {
      source: { resolve: ReturnType<typeof vi.fn> };
      playlist: { toggleFavorite: ReturnType<typeof vi.fn>; addSong: ReturnType<typeof vi.fn> };
    };
  }

  async function openMenu(): Promise<void> {
    const title = await screen.findByText('网络歌曲');
    fireEvent.contextMenu(title, { clientX: 120, clientY: 240 });
    await screen.findByText('立即播放');
  }

  beforeEach(() => {
    installBridge();
    useSearchStore.setState({ keyword: '周杰伦', version: 1 });
    usePlaylistStore.setState({ playlists: [playlist], favorites: [], recent: [] });
    usePlayerStore.setState({
      current: currentSong,
      queue: [currentSong, otherSong],
      currentIndex: 0,
      playing: true,
      progress: 0,
    });
    useToastStore.setState({ current: null });
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    vi.clearAllMocks();
    useSearchStore.setState({ keyword: '', version: 0 });
    usePlaylistStore.setState({ playlists: [], favorites: [], recent: [] });
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
    useToastStore.setState({ current: null });
  });

  it('右键结果项弹出完整菜单，网络歌曲无「从曲库移除」', async () => {
    render(createElement(GlobalSearchPage));
    await openMenu();

    expect(screen.getByText('收藏 / 取消收藏')).toBeTruthy();
    expect(screen.getByText('下一首播放')).toBeTruthy();
    expect(screen.getByText('加入播放队列')).toBeTruthy();
    expect(screen.getByText('加入「我的歌单」')).toBeTruthy();
    expect(screen.queryByText('从曲库移除')).toBeNull();
  });

  it('菜单项调用正确的 store 方法，加入队尾/下一首位置不同，且传完整快照', async () => {
    render(createElement(GlobalSearchPage));
    const bridge = getBridge();

    await openMenu();
    fireEvent.click(screen.getByText('加入播放队列'));
    await waitFor(() => expect(useToastStore.getState().current?.message).toContain('队列末尾'));
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['cur', 'other', 'net-page']);

    await openMenu();
    fireEvent.click(screen.getByText('下一首播放'));
    await waitFor(() => expect(useToastStore.getState().current?.message).toContain('下一首'));
    expect(usePlayerStore.getState().queue.map((song) => song.id)).toEqual(['cur', 'net-page', 'other']);

    await openMenu();
    fireEvent.click(screen.getByText('收藏 / 取消收藏'));
    await waitFor(() => expect(bridge.playlist.toggleFavorite).toHaveBeenCalledTimes(1));
    expect(bridge.playlist.toggleFavorite.mock.calls[0][0]).toEqual(netSong);

    await openMenu();
    fireEvent.click(screen.getByText('加入「我的歌单」'));
    await waitFor(() => expect(bridge.playlist.addSong).toHaveBeenCalledTimes(1));
    expect(bridge.playlist.addSong.mock.calls[0]).toEqual(['pl-1', netSong]);

    await openMenu();
    fireEvent.click(screen.getByText('立即播放'));
    await waitFor(() => expect(bridge.source.resolve).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(usePlayerStore.getState().current?.remoteUrl).toBe(remoteUrl));
    expect(bridge.source.resolve.mock.calls[0][0]).toEqual(netSong);
  });

  it('选择菜单项后关闭菜单；刷新搜索与切歌时也不停留在旧歌曲上', async () => {
    render(createElement(GlobalSearchPage));

    await openMenu();
    fireEvent.click(screen.getByText('下一首播放'));
    await waitFor(() => expect(screen.queryByText('立即播放')).toBeNull());

    await openMenu();
    expect(screen.getByText('立即播放')).toBeTruthy();
    await act(async () => {
      useSearchStore.getState().setKeyword('新的关键词');
    });
    await waitFor(() => expect(screen.queryByText('立即播放')).toBeNull());

    // 新关键词的结果回来后再次打开菜单，然后模拟外部切歌
    await openMenu();
    expect(screen.getByText('立即播放')).toBeTruthy();
    await act(async () => {
      usePlayerStore.getState().next();
    });
    expect(usePlayerStore.getState().current?.id).toBe('net-page');
    await waitFor(() => expect(screen.queryByText('立即播放')).toBeNull());
  });

  it('快速连续右键不同歌曲时，菜单始终绑定最后一次右键的歌曲（anchor 与 song 成对保存）', async () => {
    const secondSong = makeSong('net-page-2', { title: '第二首网络歌曲', sourceId: 'net-source' });
    installBridge([netSong, secondSong]);
    render(createElement(GlobalSearchPage));
    const bridge = getBridge();

    const firstTitle = await screen.findByText('网络歌曲');
    const secondTitle = await screen.findByText('第二首网络歌曲');
    fireEvent.contextMenu(firstTitle, { clientX: 10, clientY: 10 });
    // 紧接第二次右键，切换选中项与锚点
    fireEvent.contextMenu(secondTitle, { clientX: 300, clientY: 400 });
    await screen.findByText('立即播放');

    fireEvent.click(screen.getByText('立即播放'));
    await waitFor(() => expect(bridge.source.resolve).toHaveBeenCalledTimes(1));
    // 操作的是第二首歌的完整快照，而非第一次右键的歌曲
    expect(bridge.source.resolve.mock.calls[0][0]).toEqual(secondSong);
    await waitFor(() => expect(usePlayerStore.getState().current?.id).toBe('net-page-2'));
  });

  it('立即播放解析失败时给出错误提示，且不改变当前播放', async () => {
    const bridge = getBridge();
    bridge.source.resolve.mockResolvedValueOnce({ code: 1, message: '解析失败：无可用地址' });
    render(createElement(GlobalSearchPage));

    await openMenu();
    fireEvent.click(screen.getByText('立即播放'));
    await waitFor(() =>
      expect(useToastStore.getState().current?.message).toBe('解析失败：无可用地址'),
    );
    // 当前播放不应被切走
    expect(usePlayerStore.getState().current?.id).toBe('cur');
  });

  it.each([
    ['没有歌单', [] as Playlist[]],
    ['只有系统歌单', [makePlaylist('sys-fav', '我喜欢')].map((p) => ({ ...p, isSystem: true }))],
  ])('%s 时不显示任何「加入歌单」菜单项', async (_label, playlists) => {
    usePlaylistStore.setState({ playlists, favorites: [], recent: [] });
    render(createElement(GlobalSearchPage));

    await openMenu();
    expect(screen.getByText('立即播放')).toBeTruthy();
    expect(screen.queryByText(/^加入「/)).toBeNull();
  });

  it.each(['立即播放', '收藏 / 取消收藏', '下一首播放', '加入播放队列', '加入「我的歌单」'])(
    '点击菜单项「%s」后菜单关闭、无残留',
    async (label) => {
      render(createElement(GlobalSearchPage));
      await openMenu();
      fireEvent.click(screen.getByText(label));
      await waitFor(() => expect(screen.queryByText('立即播放')).toBeNull());
    },
  );
});
