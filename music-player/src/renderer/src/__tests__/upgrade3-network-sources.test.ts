// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings, Song } from '@shared/types/models';
import type { SettingsService } from '../../../main/services/SettingsService';

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mocks = vi.hoisted(() => ({
  httpJson: vi.fn(),
  sourceList: vi.fn(),
  sourceSearch: vi.fn(),
  sourceResolve: vi.fn(),
}));

vi.mock('../../../main/utils/http', () => ({
  DEFAULT_USER_AGENT: 'test-ua',
  httpRequest: vi.fn(),
  httpText: vi.fn(),
  httpJson: mocks.httpJson,
}));

vi.mock('../api', () => ({
  isBridgeAvailable: () => false,
  api: {
    source: {
      list: mocks.sourceList,
      search: mocks.sourceSearch,
      resolve: mocks.sourceResolve,
    },
  },
}));

import {
  PUBLIC_API_SEARCH_TIMEOUT_MS,
  createPublicApiSource,
} from '../../../main/sources/PublicApiSource';
import NetworkSourceView, { FREE_SOURCE_IDS } from '../components/sources/NetworkSourceView';
import { useSettingsStore } from '../store/settingsStore';
import { defaultSettings } from '../utils/defaultSettings';

function makeSettings(enabled = true): SettingsService {
  const settings: Settings = {
    musicFolders: [], autoStart: false, minimizeToTray: true, volume: 70, playMode: 'sequence',
    lyric: {
      enabled: false, fontSize: 24, color: '#ffffff', activeColor: '#4fd1c5',
      lineHeight: 1.6, alwaysOnTop: true, opacity: 0.85,
    },
    enabledSources: { 'public-api': enabled, bilibili: true, ccmixter: true },
    shortcuts: { playPause: '', next: '', prev: '', volumeUp: '', volumeDown: '' },
    bilibiliCookie: '', douyinCookie: '', playbackCacheEnabled: false, playbackCacheDir: '', theme: 'dark', language: 'zh-CN',
    backgroundImagePath: '', weatherEffectsEnabled: true, equalizerPreset: 'off', autoLibraryEnabled: true, hideBackgroundWhenEffectsOn: false,
  };
  return { get: () => settings } as unknown as SettingsService;
}

function makeSong(sourceId: string, title: string, artist = '歌手'): Song {
  return {
    id: `${sourceId}:${title}`,
    title,
    artist,
    album: '',
    duration: 200,
    source: 'network',
    sourceId,
    addedAt: 1,
  };
}

beforeEach(() => {
  mocks.httpJson.mockReset();
  mocks.sourceList.mockReset().mockResolvedValue([]);
  mocks.sourceSearch.mockReset();
  mocks.sourceResolve.mockReset();
  useSettingsStore.setState({ settings: defaultSettings() });
});

afterEach(() => {
  cleanup();
});

describe('UPGRADE3 - Wikimedia 短超时与静默降级', () => {
  it('公开音源搜索超时常量为 5 秒', () => {
    expect(PUBLIC_API_SEARCH_TIMEOUT_MS).toBe(5000);
  });

  it('公开音源 search 显式传入 5s 超时', async () => {
    mocks.httpJson.mockResolvedValueOnce({ query: { pages: {} } });
    const source = createPublicApiSource({ settings: makeSettings() });
    await source.search('测试');
    expect(mocks.httpJson).toHaveBeenCalledWith(
      expect.stringContaining('commons.wikimedia.org'),
      { timeoutMs: PUBLIC_API_SEARCH_TIMEOUT_MS },
    );
  });

  it('公开音源超时/失败静默返回空数组', async () => {
    mocks.httpJson.mockRejectedValueOnce(new Error('timeout'));
    const source = createPublicApiSource({ settings: makeSettings() });
    const songs = await source.search('测试');
    expect(songs).toEqual([]);
  });
});

describe('UPGRADE3 - 网络音源 Tab 并发聚合三免费源', () => {
  it('FREE_SOURCE_IDS 聚合三免费源且不混入 B站/抖音', () => {
    expect(FREE_SOURCE_IDS).toEqual(['netease-search', 'ccmixter', 'public-api']);
  });

  it('三源并发搜索、单源失败不阻塞其余源、结果按来源分组展示', async () => {
    mocks.sourceSearch.mockImplementation(async (keyword: string, sourceId?: string) => {
      if (sourceId === 'public-api') {
        throw new Error('Wikimedia timeout');
      }
      if (sourceId === 'netease-search') {
        return [makeSong('netease-search', '晴天', '周杰伦')];
      }
      if (sourceId === 'ccmixter') {
        return [makeSong('ccmixter', 'English Song', 'ccMixter 音乐人')];
      }
      return [];
    });

    render(createElement(NetworkSourceView));
    fireEvent.change(screen.getByPlaceholderText('输入歌曲名或关键词'), { target: { value: '晴天' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));

    await waitFor(() => {
      expect(screen.getByText('晴天')).toBeTruthy();
      expect(screen.getByText('English Song')).toBeTruthy();
    });

    // 三个免费源都并发请求，任一源失败不阻塞其余源
    expect(mocks.sourceSearch).toHaveBeenCalledWith('晴天', 'netease-search');
    expect(mocks.sourceSearch).toHaveBeenCalledWith('晴天', 'ccmixter');
    expect(mocks.sourceSearch).toHaveBeenCalledWith('晴天', 'public-api');

    // 分组徽标：网易云与 ccMixter 出现，Wikimedia 因失败缺席
    expect(screen.getByText('网易云')).toBeTruthy();
    expect(screen.getByText('ccMixter')).toBeTruthy();
    expect(screen.queryByText('Wikimedia')).toBeNull();
  });

  it('三个免费源全禁用时提示启用', async () => {
    useSettingsStore.setState({
      settings: {
        ...defaultSettings(),
        enabledSources: { 'netease-search': false, ccmixter: false, 'public-api': false },
      },
    });
    render(createElement(NetworkSourceView));
    await waitFor(() => {
      expect(screen.getByText('免费音乐源已禁用')).toBeTruthy();
      expect(screen.getByText('请在设置 → 音源管理中启用后使用')).toBeTruthy();
    });
  });

  it('无结果时更新空态文案（含 B站/抖音 指引）', () => {
    mocks.sourceSearch.mockResolvedValue([]);
    render(createElement(NetworkSourceView));
    fireEvent.change(screen.getByPlaceholderText('输入歌曲名或关键词'), { target: { value: '不存在的歌' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    return waitFor(() => {
      expect(screen.getByText('换个关键词试试，或使用搜索结果（含 B站/抖音）')).toBeTruthy();
    });
  });
});
