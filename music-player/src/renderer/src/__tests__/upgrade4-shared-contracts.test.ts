import { describe, expect, it } from 'vitest';
import type { Settings, Song } from '@shared/types/models';
import { IPC } from '@shared/types/ipc';
import {
  MINI_AUDIO_LEVEL_FPS,
  clampLevel,
  normalizeAudioLevel,
  shouldEmitLevel,
} from '@shared/utils/audioLevel';
import { buildCrossPlatformHotPool } from '@shared/utils/douyinHot';
import { songIdentityKey } from '@shared/utils/libraryIdentity';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { defaultSettings } from '../utils/defaultSettings';
import { SOURCE_BADGE_LABELS, appendUniqueSongs, sourceBadgeLabel } from '../utils/searchUtils';

function makeSong(patch: Partial<Song> = {}): Song {
  return {
    id: 'id-default',
    title: '难却',
    artist: '平生不晚',
    album: '难却',
    duration: 186,
    source: 'network',
    sourceId: 'netease-search',
    addedAt: 1,
    ...patch,
  };
}

describe('UPGRADE4 T01 - 统一身份键纳入 QQ/酷狗', () => {
  it('qqSongId / kugouFileHash 纳入 platformId，与既有平台字段同源', () => {
    const qq = makeSong({ id: 'qq:aaa', sourceId: 'qq', qqSongId: 'AAA' });
    const qq2 = makeSong({ id: 'qq:bbb', sourceId: 'qq', qqSongId: 'aaa' });
    expect(songIdentityKey(qq)).toBe('qq:aaa');
    expect(songIdentityKey(qq)).toBe(songIdentityKey(qq2));

    const kg = makeSong({ id: 'kugou:fff', sourceId: 'kugou', kugouFileHash: 'FFF' });
    expect(songIdentityKey(kg)).toBe('kugou:fff');
  });

  it('appendUniqueSongs 按新身份键去重（不新增第五套规则）', () => {
    const first = makeSong({ id: 'qq:1', sourceId: 'qq', qqSongId: 'SAME' });
    const second = makeSong({ id: 'qq:2', sourceId: 'qq', qqSongId: 'same' });
    expect(appendUniqueSongs([first], [second])).toHaveLength(1);
  });
});

describe('UPGRADE4 T01 - 来源徽标补 QQ/酷狗', () => {
  it('SOURCE_BADGE_LABELS 映射正确', () => {
    expect(SOURCE_BADGE_LABELS.qq).toBe('QQ音乐');
    expect(SOURCE_BADGE_LABELS.kugou).toBe('酷狗音乐');
    expect(sourceBadgeLabel('qq')).toBe('QQ音乐');
    expect(sourceBadgeLabel('kugou')).toBe('酷狗音乐');
    expect(sourceBadgeLabel(undefined)).toBe('网络音源');
  });
});

describe('UPGRADE4 T01 - 设置默认值与合法性校验', () => {
  it('默认四平台启用 + 律动开启', () => {
    const defaults = defaultSettings();
    expect(defaults.enabledSources.qq).toBe(true);
    expect(defaults.enabledSources.kugou).toBe(true);
    expect(defaults.miniRhythmMotionEnabled).toBe(true);
  });

  it('老配置缺新键时零迁移回退默认', () => {
    const defaults = defaultSettings();
    const legacy = { ...defaults } as Partial<Settings>;
    delete legacy.miniRhythmMotionEnabled;
    const merged = mergeSettingsWithDefaults(defaults, legacy);
    expect(merged.miniRhythmMotionEnabled).toBe(true);
  });

  it('非法预设与非法布尔值回退默认', () => {
    const defaults = defaultSettings();
    const merged = mergeSettingsWithDefaults(defaults, {
      miniRhythmMotionEnabled: 1 as never,
    });
    expect(merged.miniRhythmMotionEnabled).toBe(true);
  });
});

describe('UPGRADE4 T01 - 律动能量归一与 30fps 节流', () => {
  it('normalizeAudioLevel 低频均值归一到 0..1', () => {
    expect(normalizeAudioLevel(new Uint8Array([0, 0, 0, 0]))).toBe(0);
    expect(normalizeAudioLevel(new Uint8Array([255, 255, 255, 255]))).toBe(1);
    const mid = normalizeAudioLevel(new Uint8Array([128, 128, 128, 128]));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(normalizeAudioLevel(new Uint8Array())).toBe(0);
  });

  it('clampLevel 钳制越界与非有限值', () => {
    expect(clampLevel(-1)).toBe(0);
    expect(clampLevel(2)).toBe(1);
    expect(clampLevel(0.5)).toBe(0.5);
    expect(clampLevel(Number.NaN)).toBe(0);
  });

  it('shouldEmitLevel 按 30fps 节流', () => {
    expect(MINI_AUDIO_LEVEL_FPS).toBe(30);
    expect(shouldEmitLevel(1000, 0)).toBe(true);
    expect(shouldEmitLevel(1010, 1000)).toBe(false);
    // 30fps 间隔约 33.3ms：33ms 内不推送，满 34ms 放行
    expect(shouldEmitLevel(1033, 1000)).toBe(false);
    expect(shouldEmitLevel(1034, 1000, 30)).toBe(true);
    expect(shouldEmitLevel(1034, 1000, 60)).toBe(true);
  });
});

describe('UPGRADE4 T01 - 跨平台热歌池纯函数', () => {
  it('按身份键去重 + 上限 30 + 不洗牌', () => {
    const songs = Array.from({ length: 40 }, (_, index) => makeSong({
      id: `qq:${index}`, sourceId: 'qq', qqSongId: `id-${index}`,
    }));
    // 追加一条与首个同身份的重复曲
    songs.push(makeSong({ id: 'qq:dup', sourceId: 'qq', qqSongId: 'id-0' }));
    const pool = buildCrossPlatformHotPool(songs);
    expect(pool).toHaveLength(30);
    expect(pool[0].qqSongId).toBe('id-0');
    expect(pool[29].qqSongId).toBe('id-29');
    expect(new Set(pool.map((song) => song.qqSongId)).size).toBe(30);
  });
});

describe('UPGRADE4 T01 - IPC 通道常量', () => {
  it('三个新通道命名固定', () => {
    expect(IPC.SOURCE_DOUYIN_HOT_POOL).toBe('source:douyin-hot-pool');
    expect(IPC.PLAYER_AUDIO_LEVEL).toBe('player:audio-level');
    expect(IPC.MINI_AUDIO_LEVEL).toBe('mini:audio-level');
  });
});
