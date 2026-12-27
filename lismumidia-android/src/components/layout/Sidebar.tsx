import { IconButton, Tooltip } from '@mui/material';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import PlaylistPlayIcon from '@mui/icons-material/PlaylistPlay';
import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import FavoriteIcon from '@mui/icons-material/Favorite';
import SettingsIcon from '@mui/icons-material/Settings';

export type PageKey = 'playback' | 'playlists' | 'online' | 'favorites';

export interface SidebarProps {
  current: PageKey;
  onNavigate: (page: PageKey) => void;
}

/** 顶部导航顺序：播放（取代原曲库首位） → 在线 → 喜欢 → 歌单 */
const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: JSX.Element }> = [
  { key: 'playback', label: '播放', icon: <QueueMusicIcon sx={{ fontSize: 20 }} /> },
  { key: 'online', label: '在线', icon: <CloudQueueIcon sx={{ fontSize: 20 }} /> },
  { key: 'favorites', label: '喜欢', icon: <FavoriteIcon sx={{ fontSize: 20 }} /> },
  { key: 'playlists', label: '歌单', icon: <PlaylistPlayIcon sx={{ fontSize: 20 }} /> },
];

/** 安卓端顶部紧凑导航栏：320/360px 下 4 项 + 设置均单行显示、触控高度 ≥44px */
export default function Sidebar({ current, onNavigate }: SidebarProps): JSX.Element {
  return (
    <nav className="flex h-14 shrink-0 items-center gap-0.5 overflow-hidden border-b border-divider/20 bg-panel/90 px-0.5">
      <span aria-hidden="true" className="shrink-0 px-1 text-xs font-semibold text-accent">♪</span>
      <div className="flex min-w-0 flex-1 items-center justify-around gap-0.5">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onNavigate(item.key)}
            aria-label={item.label}
            className={`flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center rounded-lg px-0 py-1 text-[10px] sm:text-[11px] ${
              current === item.key ? 'bg-accent/15 text-accent' : 'text-muted'
            }`}
          >
            {item.icon}
            <span className="mt-0.5 block max-w-full truncate whitespace-nowrap leading-none">{item.label}</span>
          </button>
        ))}
      </div>
      <Tooltip title="设置">
        <IconButton
          size="small"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('app:open-settings'));
          }}
          aria-label="设置"
          sx={{ width: 40, height: 44, flexShrink: 0, p: 0 }}
        >
          <SettingsIcon sx={{ fontSize: 20 }} />
        </IconButton>
      </Tooltip>
    </nav>
  );
}
