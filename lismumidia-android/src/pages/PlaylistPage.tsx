import PlaylistPanel from '../components/playlist/PlaylistPanel';

/**
 * 我的歌单：歌单列表 + 选中歌单的歌曲列表完整平铺。
 * 原先右侧的播放队列列已移除（用户明确要求），队列仍可在「播放列表」页查看与操作。
 */
export default function PlaylistPage(): JSX.Element {
  return (
    <div className="h-full min-h-0 w-full min-w-0">
      <PlaylistPanel />
    </div>
  );
}
