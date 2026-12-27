import { Box, Slider, TextField, Typography } from '@mui/material';
import { useSettingsStore } from '../../store/settingsStore';

/** App 内歌词页样式设置（裁剪桌面歌词悬浮窗开关与置顶） */
export default function LyricSettings(): JSX.Element {
  const lyric = useSettingsStore((state) => state.settings.lyric);
  const patch = useSettingsStore((state) => state.patch);

  return (
    <Box className="flex flex-col gap-4">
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
    </Box>
  );
}
