import type { CSSProperties } from 'react';
import { IconButton, Tooltip } from '@mui/material';
import SettingsIcon from '@mui/icons-material/Settings';
import MinimizeIcon from '@mui/icons-material/Remove';
import MaximizeIcon from '@mui/icons-material/CropSquare';
import CloseIcon from '@mui/icons-material/Close';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';

/**
 * 自绘标题栏：品牌 + 设置入口 + 窗口控制按钮。
 * 搜索框已按 REQ-4 迁移到「在线音乐」页，标题栏不再持有任何搜索 state，
 * 也不再联动修改本地曲库过滤条件。
 */
export default function TitleBar(): JSX.Element {
  const openSettings = useSettingsStore((state) => state.openDialog);

  return (
    <div
      className="flex h-11 shrink-0 items-center justify-between border-b border-divider/20 bg-panel/70 px-3"
      style={{ WebkitAppRegion: 'drag' } as CSSProperties}
    >
      <div className="flex items-center gap-2 text-sm font-semibold tracking-wide text-accent">
        <span className="text-lg">♪</span>
        <span>lismumidia</span>
      </div>

      <div className="no-drag flex items-center justify-end gap-1">
        <Tooltip title="设置">
          <IconButton size="small" onClick={openSettings} aria-label="设置">
            <SettingsIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="最小化">
          <IconButton size="small" onClick={api.window.minimize} aria-label="最小化">
            <MinimizeIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="最大化 / 还原">
          <IconButton size="small" onClick={api.window.maximize} aria-label="最大化">
            <MaximizeIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="关闭">
          <IconButton size="small" onClick={api.window.close} aria-label="关闭">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
}
