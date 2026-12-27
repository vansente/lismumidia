import { Box, FormControlLabel, Slider, Switch, TextField, Typography } from '@mui/material';
import { api } from '../../api';
import { useLyricStore } from '../../store/lyricStore';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';

/** 桌面歌词设置：开关、字体、颜色、行距、置顶与透明度 */
export default function LyricSettings(): JSX.Element {
  const lyric = useSettingsStore((state) => state.settings.lyric);
  const patch = useSettingsStore((state) => state.patch);

  const toggleEnabled = (enabled: boolean): void => {
    const action = enabled ? api.lyric.open() : api.lyric.close();
    action.then(() => {
      useLyricStore.getState().setDesktopEnabled(enabled);
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '切换桌面歌词失败');
    });
  };

  return (
    <Box className="flex flex-col gap-4">
      <FormControlLabel
        control={<Switch checked={lyric.enabled} onChange={(event) => toggleEnabled(event.target.checked)} />}
        label="启用桌面歌词"
      />
      <Box>
        <Typography variant="body2" gutterBottom>字体大小：{lyric.fontSize}px</Typography>
        <Slider
          min={14}
          max={48}
          value={lyric.fontSize}
          onChange={(_event, value) => { void patch({ lyric: { fontSize: Number(value) } }); }}
        />
      </Box>
      <Box>
        <Typography variant="body2" gutterBottom>行距：{lyric.lineHeight.toFixed(1)}</Typography>
        <Slider
          min={1}
          max={2.4}
          step={0.1}
          value={lyric.lineHeight}
          onChange={(_event, value) => { void patch({ lyric: { lineHeight: Number(value) } }); }}
        />
      </Box>
      <Box>
        <Typography variant="body2" gutterBottom>不透明度：{Math.round(lyric.opacity * 100)}%</Typography>
        <Slider
          min={0.2}
          max={1}
          step={0.05}
          value={lyric.opacity}
          onChange={(_event, value) => { void patch({ lyric: { opacity: Number(value) } }); }}
        />
      </Box>
      <Box className="flex flex-wrap gap-4">
        <TextField
          type="color"
          size="small"
          label="普通歌词颜色"
          value={lyric.color}
          onChange={(event) => { void patch({ lyric: { color: event.target.value } }); }}
          sx={{ width: 160 }}
        />
        <TextField
          type="color"
          size="small"
          label="当前句颜色"
          value={lyric.activeColor}
          onChange={(event) => { void patch({ lyric: { activeColor: event.target.value } }); }}
          sx={{ width: 160 }}
        />
      </Box>
      <FormControlLabel
        control={<Switch checked={lyric.alwaysOnTop} onChange={(event) => void patch({ lyric: { alwaysOnTop: event.target.checked } })} />}
        label="始终置顶"
      />
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        歌词区域鼠标可穿透；将鼠标移到顶部拖拽条即可恢复交互并移动窗口。
      </Typography>
    </Box>
  );
}
