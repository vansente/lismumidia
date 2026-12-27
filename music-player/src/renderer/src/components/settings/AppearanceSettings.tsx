import { Box, Button, FormControlLabel, Switch, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ImageIcon from '@mui/icons-material/Image';
import type { ThemeToken } from '@shared/types/models';
import { THEME_LABELS, THEME_TOKENS, THEME_TOKEN_ORDER } from '../../themeTokens';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';

/** 外观设置：主题色、本地背景图片、天气特效开关与叠加策略 */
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
                  // 浅色主题色卡文字必须跟随 token，否则淡蓝面板上白字不可读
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
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
          支持 png/jpg/jpeg/webp/gif/bmp；背景自动叠加半透明遮罩保证文字可读。
        </Typography>
      </Box>

      <Box className="rounded-lg border border-divider/20 p-3">
        <Typography variant="subtitle1" sx={{ mb: 1 }}>天气背景特效</Typography>
        <FormControlLabel
          control={
            <Switch
              checked={settings.weatherEffectsEnabled}
              onChange={(event) => void patch({ weatherEffectsEnabled: event.target.checked })}
            />
          }
          label="开启晴天 / 下雨 / 下雪背景特效（默认开启）"
        />
        <FormControlLabel
          control={
            <Switch
              checked={settings.hideBackgroundWhenEffectsOn}
              onChange={(event) => void patch({ hideBackgroundWhenEffectsOn: event.target.checked })}
            />
          }
          label="开启特效时隐藏背景图片（默认关闭，叠加显示）"
        />
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
          天气获取失败时自动降级为普通背景，不弹错；窗口最小化或系统要求减少动画时暂停特效。
        </Typography>
      </Box>
    </Box>
  );
}
