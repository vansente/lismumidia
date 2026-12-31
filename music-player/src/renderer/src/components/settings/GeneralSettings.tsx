import { useEffect, useState } from 'react';
import { Box, Button, FormControlLabel, IconButton, MenuItem, Slider, Switch, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import type { PlayMode } from '@shared/types/models';
import type { AudioCacheStats } from '@shared/types/ipc';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';
import { formatSize } from '../../utils/format';
import { showToast } from '../common/ToastHost';
import { APP_AUTHOR, APP_VERSION, APP_DISCLAIMER } from '../../version';

const MODES: Array<{ value: PlayMode; label: string }> = [
  { value: 'sequence', label: '顺序播放' },
  { value: 'list-loop', label: '列表循环' },
  { value: 'single-loop', label: '单曲循环' },
  { value: 'random', label: '随机播放' },
];

/** 常规设置：音乐文件夹、开机自启、托盘、音量、播放模式与本机播放缓存 */
export default function GeneralSettings(): JSX.Element {
  const settings = useSettingsStore((state) => state.settings);
  const patch = useSettingsStore((state) => state.patch);
  const [cacheDirDraft, setCacheDirDraft] = useState(settings.playbackCacheDir ?? '');
  const [cacheStats, setCacheStats] = useState<AudioCacheStats>({ dir: '', fileCount: 0, totalBytes: 0 });

  const refreshCacheStats = (): void => {
    api.cache.stats().then(setCacheStats).catch(() => undefined);
  };

  useEffect(() => {
    refreshCacheStats();
  }, [settings.playbackCacheDir, settings.playbackCacheEnabled]);

  useEffect(() => {
    setCacheDirDraft(settings.playbackCacheDir ?? '');
  }, [settings.playbackCacheDir]);

  const addFolder = (): void => {
    api.settings.pickFolder().then((folder) => {
      if (folder && !settings.musicFolders.includes(folder)) {
        void patch({ musicFolders: [...settings.musicFolders, folder] });
      }
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '选择文件夹失败');
    });
  };

  const pickCacheFolder = (): void => {
    api.settings.pickFolder().then((folder) => {
      if (!folder) {
        return;
      }
      setCacheDirDraft(folder);
      void patch({ playbackCacheDir: folder });
      refreshCacheStats();
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '选择缓存目录失败');
    });
  };

  const commitCacheDir = (): void => {
    const next = cacheDirDraft.trim();
    if (next === (settings.playbackCacheDir ?? '')) {
      return;
    }
    void patch({ playbackCacheDir: next }).then(refreshCacheStats).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '保存缓存目录失败');
    });
  };

  const clearCache = (): void => {
    if (typeof window !== 'undefined' && !window.confirm('确定清空本机播放缓存吗？此操作不可撤销。')) {
      return;
    }
    api.cache.clear().then((removed) => {
      refreshCacheStats();
      showToast(removed > 0 ? `已清空 ${removed} 个缓存文件` : '缓存已是空的', 'success');
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '清空缓存失败');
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

      <Box className="flex flex-wrap gap-6">
        <FormControlLabel
          control={<Switch checked={settings.autoStart} onChange={(event) => void patch({ autoStart: event.target.checked })} />}
          label="开机自动启动"
        />
        <FormControlLabel
          control={<Switch checked={settings.minimizeToTray} onChange={(event) => void patch({ minimizeToTray: event.target.checked })} />}
          label="关闭时最小化到托盘"
        />
        <FormControlLabel
          control={
            <Switch
              checked={settings.autoLibraryEnabled}
              onChange={(event) => void patch({ autoLibraryEnabled: event.target.checked })}
            />
          }
          label="播放/缓存的歌曲自动加入曲库"
        />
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

      <Box className="rounded-lg border border-divider/20 p-3 flex flex-col gap-2">
        <Typography variant="subtitle1">播放缓存</Typography>
        <FormControlLabel
          control={
            <Switch
              checked={settings.playbackCacheEnabled === true}
              onChange={(event) => void patch({ playbackCacheEnabled: event.target.checked })}
            />
          }
          label="缓存播放过的网络歌曲"
        />
        <Box className="flex items-center gap-2">
          <TextField
            size="small"
            fullWidth
            label="缓存目录（留空使用默认目录）"
            value={cacheDirDraft}
            onChange={(event) => setCacheDirDraft(event.target.value)}
            onBlur={commitCacheDir}
          />
          <Button size="small" variant="outlined" onClick={pickCacheFolder}>选择目录</Button>
        </Box>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          当前目录：{cacheStats.dir || '尚未创建'}；已缓存 {cacheStats.fileCount} 个文件，占用 {cacheStats.totalBytes > 0 ? formatSize(cacheStats.totalBytes) : '0 B'}
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          缓存仅保存在本机，用于音源失效时离线播放，不会上传或分享。清空时只删除本应用生成的缓存文件。
        </Typography>
        <Box>
          <Button size="small" color="warning" variant="outlined" onClick={clearCache}>清空缓存</Button>
        </Box>
      </Box>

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
