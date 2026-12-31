import { useEffect, useState } from 'react';
import { Box, FormControlLabel, Switch, TextField, Typography } from '@mui/material';
import type { SourceDescriptor } from '@shared/types/models';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';

/**
 * 音源管理：启用/禁用插件与可选 B站/抖音 Cookie（仅本机保存）。
 * 与安卓版对齐：界面隐藏 B站与抖音音源开关（两者默认保持启用，不影响实际播放与搜索），
 * 其余音源开关照常展示。
 */
/** 界面隐藏的音源：开关不展示，但保持默认启用状态 */
const HIDDEN_SOURCE_IDS = new Set(['bilibili', 'douyin']);
export default function SourceSettings(): JSX.Element {
  const [sources, setSources] = useState<SourceDescriptor[]>([]);
  const enabledSources = useSettingsStore((state) => state.settings.enabledSources);
  const cookie = useSettingsStore((state) => state.settings.bilibiliCookie);
  const douyinCookie = useSettingsStore((state) => state.settings.douyinCookie);
  const patch = useSettingsStore((state) => state.patch);

  useEffect(() => {
    api.source.list().then(setSources).catch(() => setSources([]));
  }, [enabledSources]);

  const toggle = (id: string, enabled: boolean): void => {
    api.source.toggle(id, enabled).then(() => {
      void patch({ enabledSources: { [id]: enabled } });
      setSources((items) => items.map((source) => source.id === id ? { ...source, enabled } : source));
      showToast(`${enabled ? '已启用' : '已禁用'}音源`, 'success');
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '切换音源状态失败');
    });
  };

  return (
    <Box className="flex flex-col gap-3">
      <Typography variant="subtitle1">可插拔音源</Typography>
      {sources.filter((source) => !HIDDEN_SOURCE_IDS.has(source.id)).map((source) => (
        <Box key={source.id} className="rounded-lg border border-divider/20 p-3">
          <FormControlLabel
            control={<Switch checked={source.enabled} onChange={(event) => toggle(source.id, event.target.checked)} />}
            label={`${source.name}（${source.id}）`}
          />
          <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
            {source.description}
          </Typography>
        </Box>
      ))}
      <Typography variant="subtitle1" sx={{ mt: 2 }}>B站接口设置</Typography>
      <TextField
        size="small"
        fullWidth
        label="Cookie（可选，SESSDATA 或完整 Cookie）"
        type="password"
        value={cookie}
        placeholder="可只粘贴 SESSDATA 的值，也可粘贴完整 Cookie；留空默认访客身份"
        onChange={(event) => { void patch({ bilibiliCookie: event.target.value }); }}
      />
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        可只粘贴 SESSDATA 的值，也可粘贴完整 Cookie；留空默认访客身份即可搜索与播放。仅在访客请求遇到 -412/403 风控或空结果时才会使用；Cookie 仅保存在本机，不会上传到任何服务器。
      </Typography>
      <Typography variant="subtitle1" sx={{ mt: 2 }}>抖音接口设置</Typography>
      <TextField
        size="small"
        fullWidth
        label="Cookie（可选，用于访问需登录的公开分享内容）"
        type="password"
        value={douyinCookie}
        placeholder="留空则仅解析无需登录的公开内容"
        onChange={(event) => { void patch({ douyinCookie: event.target.value }); }}
      />
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        遇到安全验证/解析不到数据时可选填本机 Cookie；音源不会伪造接口签名或绕过风控，Cookie 仅保存在本机，不上传。
      </Typography>
    </Box>
  );
}
