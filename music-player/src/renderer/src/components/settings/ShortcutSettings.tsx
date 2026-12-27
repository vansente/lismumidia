import { Box, TextField, Typography } from '@mui/material';
import type { ShortcutAction } from '@shared/types/models';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';

const ACTIONS: Array<{ key: ShortcutAction; label: string }> = [
  { key: 'playPause', label: '播放 / 暂停' },
  { key: 'next', label: '下一曲' },
  { key: 'prev', label: '上一曲' },
  { key: 'volumeUp', label: '音量增加' },
  { key: 'volumeDown', label: '音量减少' },
];

/** 全局快捷键设置：Electron accelerator 格式，如 Ctrl+Alt+P */
export default function ShortcutSettings(): JSX.Element {
  const shortcuts = useSettingsStore((state) => state.settings.shortcuts);
  const patch = useSettingsStore((state) => state.patch);

  return (
    <Box className="flex flex-col gap-3">
      <Typography variant="subtitle1">全局快捷键</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        格式示例：Ctrl+Alt+P、Ctrl+Alt+Up。注册失败的快捷键会被忽略，不会影响其他按键。
      </Typography>
      {ACTIONS.map((action) => (
        <Box key={action.key} className="flex items-center gap-3">
          <Typography variant="body2" sx={{ width: 100 }}>{action.label}</Typography>
          <TextField
            size="small"
            value={shortcuts[action.key]}
            onChange={(event) => {
              void patch({ shortcuts: { [action.key]: event.target.value } }).catch(() => {
                showToast('快捷键设置保存失败');
              });
            }}
          />
        </Box>
      ))}
    </Box>
  );
}
