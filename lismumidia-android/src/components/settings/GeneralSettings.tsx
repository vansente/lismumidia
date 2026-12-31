import { Box, Button, IconButton, MenuItem, Slider, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import type { PlayMode } from '@shared/types/models';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';
import { APP_AUTHOR, APP_VERSION, APP_DISCLAIMER } from '../../version';

const MODES: Array<{ value: PlayMode; label: string }> = [
  { value: 'sequence', label: '顺序播放' },
  { value: 'list-loop', label: '列表循环' },
  { value: 'single-loop', label: '单曲循环' },
  { value: 'random', label: '随机播放' },
];

/** 安卓常规设置：音乐文件夹、默认音量与播放模式（裁剪开机自启/托盘/缓存目录） */
export default function GeneralSettings(): JSX.Element {
  const settings = useSettingsStore((state) => state.settings);
  const patch = useSettingsStore((state) => state.patch);

  const addFolder = (): void => {
    api.settings.pickFolder().then((folder) => {
      if (folder && !settings.musicFolders.includes(folder)) {
        void patch({ musicFolders: [...settings.musicFolders, folder] });
      }
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '选择文件夹失败');
    });
  };

  return (
    <Box className="flex flex-col gap-4">
      <Box>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>音乐文件夹</Typography>
        <Box className="flex flex-col gap-1">
          {settings.musicFolders.map((folder) => (
            <Box key={folder} className="flex items-center gap-2">
              <TextField size="small" fullWidth value={folder} InputProps={{ readOnly: true }} />
              <IconButton
                size="small"
                color="error"
                onClick={() => void patch({
                  musicFolders: settings.musicFolders.filter((item) => item !== folder),
                })}
                aria-label="移除文件夹"
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
          ))}
        </Box>
        <Button size="small" sx={{ mt: 1 }} variant="outlined" onClick={addFolder}>添加文件夹</Button>
      </Box>

      <Box>
        <Typography variant="body2" gutterBottom>默认音量：{settings.volume}%</Typography>
        <Slider
          value={settings.volume}
          min={0}
          max={100}
          onChange={(_event, value) => { void patch({ volume: Number(value) }); }}
        />
      </Box>

      <TextField
        select
        size="small"
        label="默认播放模式"
        value={settings.playMode}
        onChange={(event) => void patch({ playMode: event.target.value as PlayMode })}
        sx={{ maxWidth: 220 }}
      >
        {MODES.map((mode) => (
          <MenuItem key={mode.value} value={mode.value}>{mode.label}</MenuItem>
        ))}
      </TextField>

      <Box className="flex flex-col gap-1 border-t border-divider/20 pt-3">
        <Typography variant="subtitle1">关于</Typography>
        <Typography variant="body2" color="text.secondary">
          作者：{APP_AUTHOR}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          版本号：{APP_VERSION}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          免责声明：{APP_DISCLAIMER}
        </Typography>
      </Box>
    </Box>
  );
}
