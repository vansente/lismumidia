import { List, ListItemButton, ListItemIcon, ListItemText, Typography } from '@mui/material';
import WhatshotIcon from '@mui/icons-material/Whatshot';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import PlaylistPlayIcon from '@mui/icons-material/PlaylistPlay';
import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import FavoriteIcon from '@mui/icons-material/Favorite';

export type PageKey = 'recommend' | 'playback' | 'favorites' | 'playlists' | 'online';

export interface SidebarProps {
  current: PageKey;
  onNavigate: (page: PageKey) => void;
}

/** 导航顺序：推荐 → 播放 → 喜欢 → 搜索 → 歌单（后四项与安卓版对齐：播放 → 喜欢 → 搜索 → 歌单） */
const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: JSX.Element }> = [
  { key: 'recommend', label: '推荐音乐', icon: <WhatshotIcon /> },
  { key: 'playback', label: '播放', icon: <QueueMusicIcon /> },
  { key: 'favorites', label: '喜欢', icon: <FavoriteIcon /> },
  { key: 'online', label: '搜索', icon: <CloudQueueIcon /> },
  { key: 'playlists', label: '歌单', icon: <PlaylistPlayIcon /> },
];

/** 左侧导航栏 */
export default function Sidebar({ current, onNavigate }: SidebarProps): JSX.Element {
  return (
    <aside className="flex h-full w-[190px] shrink-0 flex-col border-r border-divider/20 bg-panel/70">
      <Typography variant="overline" sx={{ px: 2, pt: 2, color: 'text.secondary' }}>
        音乐
      </Typography>
      <List dense sx={{ px: 1 }}>
        {NAV_ITEMS.map((item) => (
          <ListItemButton
            key={item.key}
            selected={current === item.key}
            onClick={() => onNavigate(item.key)}
            sx={{
              borderRadius: 1.5,
              mb: 0.5,
              '&.Mui-selected': { bgcolor: 'rgb(var(--app-accent) / 0.14)', color: 'primary.main' },
            }}
          >
            <ListItemIcon sx={{ minWidth: 34, color: 'inherit' }}>{item.icon}</ListItemIcon>
            <ListItemText primary={item.label} />
          </ListItemButton>
        ))}
      </List>
      <div className="mt-auto px-4 pb-4 text-xs leading-5 text-muted">
        本地曲库 + 网络音源 + 桌面歌词
      </div>
    </aside>
  );
}
