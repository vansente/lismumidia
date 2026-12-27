import { beforeEach, describe, expect, it, vi } from 'vitest';

/** 用内存实现替代 electron-store，验证旧配置迁移到含抖音字段的新默认值 */
const storeState = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('electron-store', () => ({
  default: class MockStore<T> {
    constructor(_options: unknown) {
      // 构造参数（name/defaults）在测试中不需要落盘
    }

    get store(): T {
      return storeState.data as T;
    }

    set(patch: Record<string, unknown>): void {
      storeState.data = { ...storeState.data, ...patch };
    }
  },
}));

import type { Song } from '@shared/types/models';
import { SettingsService } from '../../../main/services/SettingsService';
import { defaultSettings } from '../utils/defaultSettings';
import { groupSongsBySource, sourceBadgeLabel } from '../utils/searchUtils';

function makeSong(id: string, sourceId: string): Song {
  return {
    id, title: `抖音歌曲${id}`, artist: '抖音用户', album: '抖音视频音乐', duration: 30,
    source: 'network', sourceId, addedAt: Date.now(),
  };
}

describe('抖音音源 - 设置默认值与旧配置迁移', () => {
  beforeEach(() => {
    storeState.data = {};
  });

  it('主进程默认启用抖音音源且 Cookie 为空', () => {
    const service = new SettingsService();
    const defaults = service.getDefault();
    expect(defaults.enabledSources.douyin).toBe(true);
    expect(defaults.douyinCookie).toBe('');
  });

  it('旧配置缺少抖音字段时按默认值合并，同时保留用户原有设置', () => {
    storeState.data = {
      musicFolders: ['D:/music'],
      volume: 33,
      bilibiliCookie: 'SESSDATA=old',
      enabledSources: { bilibili: false, ccmixter: false },
    };
    const settings = new SettingsService().get();

    expect(settings.volume).toBe(33);
    expect(settings.bilibiliCookie).toBe('SESSDATA=old');
    expect(settings.enabledSources.bilibili).toBe(false);
    expect(settings.enabledSources.ccmixter).toBe(false);
    // 新增字段从默认值补齐，实现平滑迁移
    expect(settings.enabledSources.douyin).toBe(true);
    expect(settings.douyinCookie).toBe('');
  });

  it('抖音 Cookie 与开关可持久化到本地设置', () => {
    const service = new SettingsService();
    const next = service.set({ douyinCookie: 'sessionid=local', enabledSources: { douyin: false } });

    expect(next.douyinCookie).toBe('sessionid=local');
    expect(next.enabledSources.douyin).toBe(false);
    expect(new SettingsService().get().douyinCookie).toBe('sessionid=local');
  });

  it('渲染层首帧默认值与主进程保持一致', () => {
    const settings = defaultSettings();
    expect(settings.enabledSources.douyin).toBe(true);
    expect(settings.douyinCookie).toBe('');
  });
});

describe('抖音音源 - 聚合搜索徽标与分组', () => {
  it('抖音来源显示「抖音」徽标', () => {
    expect(sourceBadgeLabel('douyin')).toBe('抖音');
    expect(sourceBadgeLabel('ccmixter')).toBe('ccMixter');
    expect(sourceBadgeLabel('unknown-source')).toBe('网络音源');
  });

  // UPGRADE5 REQ-4：B站固定置顶，抖音作为「其它」按首次出现顺序排在其后
  it('聚合结果按音源分组时抖音独立成组', () => {
    const groups = groupSongsBySource([
      makeSong('d1', 'douyin'),
      makeSong('b1', 'bilibili'),
      makeSong('d2', 'douyin'),
    ]);

    expect(groups.map((group) => group.sourceId)).toEqual(['bilibili', 'douyin']);
    expect(groups.map((group) => group.label)).toEqual(['B站', '抖音']);
    expect(groups[0].songs.map((song) => song.id)).toEqual(['b1']);
    expect(groups[1].songs.map((song) => song.id)).toEqual(['d1', 'd2']);
  });
});
