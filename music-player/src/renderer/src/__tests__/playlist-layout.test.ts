import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PageKey } from '../components/layout/Sidebar';
import { RIGHT_ASIDE_HIDDEN_PAGES, shouldHideRightAside } from '../utils/layout';

const root = resolve(__dirname, '../../../..');

describe('我的歌单 - 平铺布局', () => {
  it('仅「我的歌单」页隐藏右侧信息栏，其它页面保持原样', () => {
    expect(shouldHideRightAside('playlists')).toBe(true);
    expect(shouldHideRightAside('recommend')).toBe(false);
    expect(shouldHideRightAside('playback')).toBe(false);
    expect(shouldHideRightAside('online')).toBe(false);
    expect(RIGHT_ASIDE_HIDDEN_PAGES).toEqual(['playlists']);
  });

  it('PageKey 全集均被判定函数覆盖，无遗漏页面', () => {
    const allPages: PageKey[] = ['recommend', 'playback', 'favorites', 'playlists', 'online'];
    expect(allPages.filter(shouldHideRightAside)).toEqual(['playlists']);
  });

  it('PlaylistPage 不再渲染播放队列列，MainLayout 按纯函数条件渲染右侧栏', () => {
    const playlistPage = readFileSync(resolve(root, 'src/renderer/src/pages/PlaylistPage.tsx'), 'utf8');
    expect(playlistPage).not.toContain('QueuePanel');
    expect(playlistPage).toContain('PlaylistPanel');

    const mainLayout = readFileSync(resolve(root, 'src/renderer/src/components/layout/MainLayout.tsx'), 'utf8');
    expect(mainLayout).toContain('shouldHideRightAside(page)');
    expect(mainLayout).toContain('<aside');
  });
});
