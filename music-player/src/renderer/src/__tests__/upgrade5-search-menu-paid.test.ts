// @vitest-environment jsdom
/**
 * UPGRADE5 T04：当前播放右键菜单 / B站固定置顶 / 搜索阶段付费过滤。
 * 合规：只验证「过滤」，不涉及任何 VIP 破解或签名伪造实现。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// 主进程 logger 依赖 electron-log，单测环境用轻量替身
vi.mock('electron-log', () => ({
  default: {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} },
    initialize: vi.fn(),
  },
}));

import type { Song } from '@shared/types/models';
import { isKugouPaidPayload, mapKugouSong } from '../../../main/sources/KugouSource';
import { isQqPaidPayload, mapQqSong } from '../../../main/sources/QQSource';
import PlayerBar from '../components/player/PlayerBar';
import SongContextMenu from '../components/library/SongContextMenu';
import { audioController } from '../hooks/useAudioPlayer';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import {
  SOURCE_GROUP_ORDER,
  appendUniqueSongs,
  groupSongsBySource,
  sourceBadgeLabel,
} from '../utils/searchUtils';

const root = resolve(__dirname, '../../../..');

function makeSong(id: string, sourceId: string): Song {
  return {
    id,
    title: `歌曲-${id}`,
    artist: '歌手',
    album: '',
    duration: 100,
    source: 'network',
    sourceId,
    addedAt: 1,
  };
}

describe('UPGRADE5 REQ-4：B站结果固定置顶', () => {
  it('乱序输入下固定 bilibili > netease-search > qq > kugou > 其它', () => {
    expect(SOURCE_GROUP_ORDER).toEqual(['bilibili', 'netease-search', 'qq', 'kugou']);
    const songs = [
      makeSong('k1', 'kugou'),
      makeSong('u1', 'unknown-a'),
      makeSong('q1', 'qq'),
      makeSong('n1', 'netease-search'),
      makeSong('b1', 'bilibili'),
      makeSong('u2', 'unknown-b'),
      makeSong('k2', 'kugou'),
    ];
    const groups = groupSongsBySource(songs);
    expect(groups.map((group) => group.sourceId)).toEqual([
      'bilibili', 'netease-search', 'qq', 'kugou', 'unknown-a', 'unknown-b',
    ]);
    expect(groups[0].songs.map((song) => song.id)).toEqual(['b1']);
    expect(groups[3].songs.map((song) => song.id)).toEqual(['k1', 'k2']); // 组内顺序不变
  });

  it('徽标与去重逻辑不变', () => {
    expect(sourceBadgeLabel('bilibili')).toBe('B站');
    expect(sourceBadgeLabel('qq')).toBe('QQ音乐');
    const merged = appendUniqueSongs([makeSong('a', 'bilibili')], [makeSong('a', 'bilibili'), makeSong('b', 'qq')]);
    expect(merged.map((song) => song.id)).toEqual(['a', 'b']);
  });
});

describe('UPGRADE5 REQ-5：搜索阶段付费过滤（只过滤，不破解）', () => {
  const songmid = '003BgwNZ3gUjR2';

  it('QQ 只读直接字段 fee/pay_type/privilege，不臆造 f 竖线索引', () => {
    expect(isQqPaidPayload({ fee: 1 })).toBe(true);
    expect(isQqPaidPayload({ pay_type: 1 })).toBe(true);
    expect(isQqPaidPayload({ privilege: 1 })).toBe(true);
    expect(isQqPaidPayload({ fee: 0 })).toBe(false);
    expect(isQqPaidPayload({ f: 'x|1|2|3|4|5|6|7|8|9|1|2|3|4|5|6|7|8|9|2|paid' })).toBe(false);

    expect(mapQqSong({ songname: '付费曲', songmid, fee: 1 })).toBeNull();
    expect(mapQqSong({ songname: '会员曲', songmid, privilege: 2 })).toBeNull();
    expect(mapQqSong({ songname: 'data 内付费', data: { songmid, fee: 1 } })).toBeNull();
    const free = mapQqSong({ songname: '免费曲', songmid, fee: 0 });
    expect(free?.qqSongId).toBe(songmid);
  });

  it('酷狗补 Privilege/privilege 过滤，免费曲放行', () => {
    expect(isKugouPaidPayload({ PayType: 1 })).toBe(true);
    expect(isKugouPaidPayload({ Privilege: 1 })).toBe(true);
    expect(isKugouPaidPayload({ privilege: 1 })).toBe(true);
    expect(isKugouPaidPayload({ PayType: 0 })).toBe(false);
    expect(mapKugouSong({ SongName: '付费', FileHash: 'ABC', PayType: 1 })).toBeNull();
    expect(mapKugouSong({ SongName: '特权', FileHash: 'ABC', Privilege: 1 })).toBeNull();
    expect(mapKugouSong({ SongName: '特权2', FileHash: 'ABC', privilege: 1 })).toBeNull();
    expect(mapKugouSong({ SongName: '免费', FileHash: 'ABC' })?.kugouFileHash).toBe('ABC');
  });

  it('漏网付费曲的 resolve 中文兜底仍在（不静默失败、不破解）', () => {
    const qq = readFileSync(resolve(root, 'src/main/sources/QQSource.ts'), 'utf8');
    const kugou = readFileSync(resolve(root, 'src/main/sources/KugouSource.ts'), 'utf8');
    expect(qq).toContain("SourceError('VIP_OR_PAID'");
    expect(qq).toContain('该 QQ 歌曲暂无法免费播放');
    expect(kugou).toContain("SourceError('VIP_OR_PAID'");
    expect(kugou).toContain('该酷狗歌曲暂无法免费播放');
    // 合规：源码中没有签名伪造/解密入口
    expect(qq).not.toMatch(/signature|decrypt|vkey\s*=/i);
    expect(kugou).not.toMatch(/decrypt|decodeAac/i);
  });
});

describe('UPGRADE5 REQ-3：当前播放歌曲右键菜单', () => {
  const current: Song = {
    id: 'menu-current',
    title: '正在播放的歌',
    artist: '测试歌手',
    album: '',
    duration: 120,
    source: 'local',
    filePath: 'D:\\music\\test.mp3',
    addedAt: 1,
  };

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    usePlayerStore.setState({ current: null, queue: [], currentIndex: -1, playing: false });
    usePlaylistStore.setState({ playlists: [], favorites: [], recent: [] });
  });

  it('SongContextMenu showDelete=false 时本地曲也无删除项，playLabel 可定制', async () => {
    render(createElement(SongContextMenu, {
      anchor: { x: 10, y: 10 },
      song: current,
      playlists: [],
      onClose: vi.fn(),
      onPlay: vi.fn(),
      onToggleFavorite: vi.fn(),
      onAddToQueue: vi.fn(),
      onPlayNext: vi.fn(),
      onAddToPlaylist: vi.fn(),
      showDelete: false,
      playLabel: '重新播放',
    }));
    expect(await screen.findByText('重新播放')).toBeTruthy();
    expect(screen.queryByText('从曲库移除')).toBeNull();
    expect(screen.queryByText('立即播放')).toBeNull();
  });

  it('PlayerBar 右键当前歌曲弹出五项菜单，「重新播放」走 seek(0)+play 不重建音频图', async () => {
    usePlayerStore.setState({
      current, queue: [current], currentIndex: 0, playing: true, progress: 42, duration: 120,
    });
    usePlaylistStore.setState({
      playlists: [{ id: 'pl-1', name: '天下无双', songIds: [], isSystem: false, createdAt: 1, updatedAt: 1 }],
      favorites: [], recent: [],
    });
    const seek = vi.spyOn(audioController, 'seek').mockImplementation(() => undefined);
    const play = vi.spyOn(audioController, 'play').mockImplementation(() => undefined);

    render(createElement(PlayerBar));
    fireEvent.contextMenu(screen.getByText('正在播放的歌'), { clientX: 120, clientY: 200 });
    expect(await screen.findByText('重新播放')).toBeTruthy();
    expect(screen.getByText('收藏 / 取消收藏')).toBeTruthy();
    expect(screen.getByText('下一首播放')).toBeTruthy();
    expect(screen.getByText('加入播放队列')).toBeTruthy();
    expect(screen.getByText('加入「天下无双」')).toBeTruthy();
    expect(screen.queryByText('从曲库移除')).toBeNull();

    fireEvent.click(screen.getByText('重新播放'));
    expect(seek).toHaveBeenCalledWith(0);
    expect(play).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().current?.id).toBe('menu-current'); // 未切歌
  });

  it('无当前歌曲时右键不弹菜单', () => {
    render(createElement(PlayerBar));
    expect(screen.getByText('未播放')).toBeTruthy();
    fireEvent.contextMenu(screen.getByText('未播放'), { clientX: 10, clientY: 10 });
    expect(screen.queryByText('重新播放')).toBeNull();
  });
});
