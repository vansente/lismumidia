// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronAPI } from '@shared/types/ipc';
import type { LyricCandidate, Song } from '@shared/types/models';
import { buildLyricQuerySong, searchLyricCandidates } from '../hooks/useLyrics';
import { useLyricStore } from '../store/lyricStore';
import { usePlayerStore } from '../store/playerStore';
import { useSearchStore } from '../store/searchStore';
import GlobalSearchPage from '../pages/GlobalSearchPage';
import OnlineSourcesPage from '../pages/OnlineSourcesPage';

const ok = (data: unknown) => ({ code: 0, data });
const TABS = ['搜索结果', 'B站音源', '抖音音源'];

function makeSong(id: string): Song {
  return {
    id, title: `歌曲-${id}`, artist: '歌手', album: '', duration: 100,
    source: 'network', sourceId: 'netease-search', addedAt: 1,
  };
}

function installBridge(searchImpl?: (keyword: string, sourceId?: string) => unknown): { search: ReturnType<typeof vi.fn> } {
  const search = vi.fn().mockImplementation(async (keyword: string, sourceId?: string) => {
    if (searchImpl) {
      return ok(await searchImpl(keyword, sourceId));
    }
    return ok([makeSong(`${sourceId ?? 'all'}-${keyword}`)]);
  });
  const bridge = {
    source: {
      list: vi.fn().mockResolvedValue(ok([{ id: 'netease-search', name: '网易云', description: '', enabled: true }])),
      search,
      resolve: vi.fn().mockResolvedValue(ok('http://127.0.0.1:9987/stream/x')),
      hotPool: vi.fn().mockResolvedValue(ok([])),
    },
    playlist: {
      list: vi.fn().mockResolvedValue(ok({ playlists: [], favorites: [], recent: [] })),
      addHistory: vi.fn().mockResolvedValue(ok(undefined)),
      saveQueue: vi.fn().mockResolvedValue(ok(undefined)),
    },
    lyric: {
      pushState: vi.fn().mockResolvedValue(ok(undefined)),
      searchCandidates: vi.fn().mockResolvedValue(ok([])),
      select: vi.fn().mockResolvedValue(ok({ songId: 'x', lines: [], offsetMs: 0, source: 'online' })),
    },
    cache: { get: vi.fn().mockResolvedValue(ok(null)) },
    mini: { pushState: vi.fn().mockResolvedValue(ok(undefined)), pushAudioLevel: vi.fn().mockResolvedValue(ok(undefined)) },
  };
  (window as unknown as { electronAPI: ElectronAPI }).electronAPI = bridge as unknown as ElectronAPI;
  return { search };
}

beforeEach(() => {
  useSearchStore.setState({ keyword: '', version: 0 });
  usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
  useLyricStore.setState({ lyric: { songId: '', lines: [], offsetMs: 0, source: 'none' }, currentIndex: 0 });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
  vi.clearAllMocks();
});

describe('UPGRADE4 T04 - REQ-3 移除网络音源 Tab', () => {
  it('在线音乐页只剩三个 Tab，无「网络音源」', () => {
    installBridge();
    render(createElement(OnlineSourcesPage));
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.textContent)).toEqual(TABS);
    expect(screen.queryByText('网络音源')).toBeNull();
  });

  it('无当前歌曲时「按歌名搜歌词」按钮可点击（不 disable）', () => {
    installBridge();
    usePlayerStore.setState({ current: null });
    render(createElement(OnlineSourcesPage));
    const byTitle = screen.getByRole('button', { name: '按歌名搜歌词' }) as HTMLButtonElement;
    const current = screen.getByRole('button', { name: /检索当前歌词/ }) as HTMLButtonElement;
    expect(byTitle.disabled).toBe(false);
    expect(current.disabled).toBe(true);
  });
});

describe('UPGRADE4 T04 - REQ-5 按歌名搜歌词三态', () => {
  it('构造临时 Song：id 归一化、不依赖当前播放曲、duration=0', () => {
    const song = buildLyricQuerySong('  难 却 ', '平生不晚');
    expect(song.id).toBe('lyric-query:难却');
    expect(song.title).toBe('难 却');
    expect(song.artist).toBe('平生不晚');
    expect(song.duration).toBe(0);
    expect(song.sourceId).toBe('lyric-query');
    expect(song.neteaseSearchId).toBeUndefined();
  });

  it('0 份候选 → action=none，写歌词 store 不变', async () => {
    const bridge = installBridge();
    const apiRef = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    (apiRef.lyric.searchCandidates as ReturnType<typeof vi.fn>).mockResolvedValue(ok([]));
    const result = await searchLyricCandidates(buildLyricQuerySong('不存在'));
    expect(result.action).toBe('none');
    expect(bridge.search).not.toHaveBeenCalled();
  });

  it('1 份候选 → 直接 select 应用，写歌词 store', async () => {
    installBridge();
    const apiRef = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    const candidate: LyricCandidate = {
      id: 'netease:1', title: '难却', artist: '平生不晚', album: '', duration: 186,
      source: 'netease', lines: [{ time: 0, text: '难却' }], offsetMs: 0,
    };
    (apiRef.lyric.searchCandidates as ReturnType<typeof vi.fn>).mockResolvedValue(ok([candidate]));
    (apiRef.lyric.select as ReturnType<typeof vi.fn>).mockResolvedValue(ok({
      songId: 'lyric-query:难却', lines: candidate.lines, offsetMs: 0, source: 'online',
    }));
    const result = await searchLyricCandidates(buildLyricQuerySong('难却'));
    expect(result.action).toBe('apply');
    expect(useLyricStore.getState().lyric?.lines[0]?.text).toBe('难却');
  });

  it('>1 份候选 → action=choose，交给弹窗（songDuration=0）', async () => {
    installBridge();
    const apiRef = (window as unknown as { electronAPI: ElectronAPI }).electronAPI;
    const candidates: LyricCandidate[] = [
      { id: 'a', title: '难却', artist: 'A', album: '', duration: 180, source: 'netease', lines: [], offsetMs: 0 },
      { id: 'b', title: '难却', artist: 'B', album: '', duration: 190, source: 'lrclib', lines: [], offsetMs: 0 },
    ];
    (apiRef.lyric.searchCandidates as ReturnType<typeof vi.fn>).mockResolvedValue(ok(candidates));
    const result = await searchLyricCandidates(buildLyricQuerySong('难却'));
    expect(result.action).toBe('choose');
    expect(result.candidates).toHaveLength(2);
  });
});

describe('UPGRADE4 T04 - REQ-6 检索灵敏性竞态', () => {
  it('一次提交触发一次搜索（请求计数 +1）', async () => {
    const { search } = installBridge();
    render(createElement(GlobalSearchPage));
    useSearchStore.getState().submit('难却');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    expect(search).toHaveBeenCalledWith('难却', 'netease-search');
  });

  it('同一关键词重复提交两次，触发两次搜索（version 自增生效）', async () => {
    const { search } = installBridge();
    render(createElement(GlobalSearchPage));
    useSearchStore.getState().submit('难却');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    useSearchStore.getState().submit('难却');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  });

  it('快速连发只展示最后一次关键词的结果（requestSeq 生效）', async () => {
    let resolveFirst: (songs: Song[]) => void = () => undefined;
    const { search } = installBridge((keyword) => {
      if (keyword === '第一') {
        return new Promise<Song[]>((resolve) => { resolveFirst = resolve; });
      }
      return [makeSong('final')];
    });
    render(createElement(GlobalSearchPage));
    useSearchStore.getState().submit('第一');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
    useSearchStore.getState().submit('第二');
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    // 旧请求后返回也不得覆盖新结果
    resolveFirst([makeSong('stale')]);
    await waitFor(() => expect(screen.getByText('歌曲-final')).toBeTruthy());
    expect(screen.queryByText('歌曲-stale')).toBeNull();
  });

  it('从其它 Tab 提交后自动切回搜索结果 Tab（单一 useEffect 路径）', async () => {
    installBridge();
    render(createElement(OnlineSourcesPage));
    // 切到抖音 Tab
    fireEvent.click(screen.getByRole('tab', { name: /抖音音源/ }));
    expect((screen.getByRole('tab', { name: /抖音音源/ }) as HTMLElement).getAttribute('aria-selected')).toBe('true');
    // 提交搜索后切回搜索结果
    const input = screen.getByLabelText('在线音乐搜索');
    fireEvent.change(input, { target: { value: '难却' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    await waitFor(() => {
      expect((screen.getByRole('tab', { name: /搜索结果/ }) as HTMLElement).getAttribute('aria-selected')).toBe('true');
    });
  });
});
