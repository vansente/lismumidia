import type { PageKey } from '../components/layout/Sidebar';

/**
 * 需要隐藏右侧全局信息栏（封面/歌词/时间天气）的页面。
 * 「我的歌单」页用户明确要求去掉红框区域，让选中的二级菜单（歌单歌曲列表）完整平铺。
 */
export const RIGHT_ASIDE_HIDDEN_PAGES: readonly PageKey[] = ['playlists'];

/** 纯函数：判断指定页面是否隐藏右侧栏；用于 MainLayout 条件渲染与单测断言 */
export function shouldHideRightAside(page: PageKey): boolean {
  return RIGHT_ASIDE_HIDDEN_PAGES.includes(page);
}
