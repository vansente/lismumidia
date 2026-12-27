import { Box, Button, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ImageIcon from '@mui/icons-material/Image';
import type { ThemeToken } from '@shared/types/models';
import { THEME_LABELS, THEME_TOKENS, THEME_TOKEN_ORDER } from '../../themeTokens';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';

/** 安卓外观设置：主题色与本地背景图片（裁剪天气特效） */
export default function AppearanceSettings(): JSX.Element {
  const settings = useSettingsStore((state) => state.settings);
  const patch = useSettingsStore((state) => state.patch);

  const pickImage = (): void => {
    api.settings.pickImage().then((path) => {
      if (path) {
        void patch({ backgroundImagePath: path });
      }
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '选择背景图片失败');
    });
  };

  return (
    <Box className="flex flex-col gap-4">
      <Box>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>主题色</Typography>
        <Box className="flex flex-wrap gap-3">
          {THEME_TOKEN_ORDER.map((token: ThemeToken) => {
            const selected = settings.theme === token;
            return (
              <button
                key={token}
                type="button"
                aria-label={THEME_LABELS[token]}
                onClick={() => void patch({ theme: token })}
                className="flex h-14 w-14 cursor-pointer flex-col items-center justify-center rounded-lg border"
                style={{
                  borderColor: selected ? THEME_TOKENS[token].primary : 'divider',
                  background: THEME_TOKENS[token].panel,
                  color: THEME_TOKENS[token].text,
                }}
              >
                <span
                  className="mb-1 flex h-5 w-5 items-center justify-center rounded-full"
                  style={{ background: THEME_TOKENS[token].primary, color: THEME_TOKENS[token].contrastText }}
                >
                  {selected ? <CheckIcon sx={{ fontSize: 14 }} /> : null}
                </span>
                <span className="text-[10px]">{THEME_LABELS[token]}</span>
              </button>
            );
          })}
        </Box>
      </Box>

      <Box className="rounded-lg border border-divider/20 p-3">
        <Typography variant="subtitle1" sx={{ mb: 1 }}>背景图片</Typography>
        <Box className="flex items-center gap-2">
          <Button size="small" variant="outlined" startIcon={<ImageIcon />} onClick={pickImage}>
            选择背景图片
          </Button>
          <Button
            size="small"
            color="warning"
            variant="text"
            disabled={!settings.backgroundImagePath}
            onClick={() => void patch({ backgroundImagePath: '' })}
          >
            清除背景
          </Button>
        </Box>
        <Typography variant="caption" sx={{ color: 'text.secondary', mt: 1, display: 'block' }}>
          {settings.backgroundImagePath || '未设置背景，使用纯色背景'}
        </Typography>
      </Box>
    </Box>
  );
}
