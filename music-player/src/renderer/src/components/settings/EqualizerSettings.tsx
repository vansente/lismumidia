import { Box, Button, Slider, Switch, Typography } from '@mui/material';
import type { EqualizerCustomGains, EqualizerPreset } from '@shared/types/models';
import {
  EQUALIZER_CUSTOM_DEFAULTS,
  EQUALIZER_GAIN_MAX,
  EQUALIZER_GAIN_MIN,
  EQUALIZER_LABELS,
  EQUALIZER_PRESETS,
  normalizeCustomGains,
} from '@shared/utils/equalizer';
import { useSettingsStore } from '../../store/settingsStore';
import { audioController } from '../../hooks/useAudioPlayer';

const NOTES: Record<EqualizerPreset, string> = {
  off: '不调整频段，保持原始声音',
  bass: '提升低频，适合电子与重节奏音乐',
  surround: '压低中频、提升高频，突出层次与细节',
  pop: '轻微提升高低频，适合流行人声',
  rock: '强化低频与高频，适合摇滚乐',
  acoustic: '温和提升中高频，适合原声与轻音乐',
  custom: '拖动下方滑条直接调节低/中/高频增益',
};

const BANDS: Array<{ key: keyof EqualizerCustomGains; label: string }> = [
  { key: 'low', label: '低' },
  { key: 'mid', label: '中' },
  { key: 'high', label: '高' },
];

/** 音效设置：七档均衡器预设（含自定义）+ 自定义增益三滑条，作用于实际播放声音并持久化 */
export default function EqualizerSettings(): JSX.Element {
  const preset = useSettingsStore((state) => state.settings.equalizerPreset);
  const customGains = useSettingsStore((state) => state.settings.equalizerCustomGains ?? EQUALIZER_CUSTOM_DEFAULTS);
  const miniRhythm = useSettingsStore((state) => state.settings.miniRhythmMotionEnabled !== false);
  const patch = useSettingsStore((state) => state.patch);

  const select = (next: EqualizerPreset): void => {
    // 立即作用于当前音频元素，再持久化；重启后由主窗口挂载时恢复
    audioController.applyEqualizer(next);
    void patch({ equalizerPreset: next });
  };

  const onGainChange = (band: keyof EqualizerCustomGains, value: number): void => {
    const nextGains = normalizeCustomGains({ ...customGains, [band]: value });
    // 实时预览 + 拖动即切 custom + 持久化
    audioController.applyEqualizer('custom', nextGains);
    void patch({ equalizerCustomGains: nextGains, equalizerPreset: 'custom' });
  };

  const resetGains = (): void => {
    audioController.applyEqualizer('custom', EQUALIZER_CUSTOM_DEFAULTS);
    void patch({ equalizerCustomGains: EQUALIZER_CUSTOM_DEFAULTS, equalizerPreset: 'custom' });
  };

  const toggleMiniRhythm = (): void => {
    void patch({ miniRhythmMotionEnabled: !miniRhythm });
  };

  return (
    <Box className="flex flex-col gap-3">
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        音效直接作用于播放声音（Web Audio 三频段滤波），切换不影响音量与播放状态；设置会保存，重启后继续生效。
      </Typography>
      <Box className="grid grid-cols-2 gap-2">
        {(Object.keys(EQUALIZER_PRESETS) as EqualizerPreset[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => select(key)}
            aria-pressed={preset === key}
            className="cursor-pointer rounded-lg border p-3 text-left"
            style={{
              borderColor: preset === key ? 'rgb(var(--app-accent))' : 'divider',
              background: preset === key ? 'rgb(var(--app-accent) / 0.12)' : 'rgb(var(--app-elevated))',
              color: 'rgb(var(--app-text))',
            }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {EQUALIZER_LABELS[key]}
            </Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {NOTES[key]}
            </Typography>
          </button>
        ))}
      </Box>

      <Box className="rounded-lg border border-divider/20 p-3">
        <Box className="mb-2 flex items-center justify-between">
          <Typography variant="subtitle1">自定义增益</Typography>
          <Button size="small" variant="outlined" onClick={resetGains}>重置</Button>
        </Box>
        {BANDS.map(({ key, label }) => (
          <Box key={key} className="flex items-center gap-3 py-1">
            <Typography variant="caption" sx={{ width: 28, color: 'text.secondary' }}>
              {label}频
            </Typography>
            <Slider
              min={EQUALIZER_GAIN_MIN}
              max={EQUALIZER_GAIN_MAX}
              step={1}
              value={customGains[key]}
              onChange={(_event, value) => onGainChange(key, Number(value))}
              valueLabelDisplay="auto"
              aria-label={`${label}频增益`}
              data-testid={`equalizer-gain-${key}`}
            />
            <Typography variant="caption" sx={{ width: 40, textAlign: 'right', color: 'text.secondary' }}>
              {customGains[key] > 0 ? '+' : ''}{customGains[key]} dB
            </Typography>
          </Box>
        ))}
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          范围 {EQUALIZER_GAIN_MIN} ~ +{EQUALIZER_GAIN_MAX} dB，拖动任一滑条自动切换到「自定义」并即时保存。
        </Typography>
      </Box>

      {/* REQ-8 迷你窗律动开关：默认开，尊重 prefers-reduced-motion */}
      <Box className="flex items-center justify-between rounded-lg border border-divider/20 p-3">
        <Box>
          <Typography variant="subtitle1">迷你窗律动</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            播放时迷你窗装饰层随节奏起伏；系统会尊重「减少动态效果」设置，暂停时自动静止。
          </Typography>
        </Box>
        <Switch
          checked={miniRhythm}
          onChange={toggleMiniRhythm}
          inputProps={{ 'aria-label': '迷你窗律动开关' }}
        />
      </Box>
    </Box>
  );
}
