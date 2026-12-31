import { useEffect, useState } from 'react';
import { Box, Button, FormControlLabel, Switch, TextField, Typography } from '@mui/material';
import type { SourceDescriptor } from '@shared/types/models';
import { api } from '../../api';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';
import { loadMusicFreeIndex, type MusicFreePluginInfo } from '../../api/capacitor/sources/musicFree';

/** 音源管理：可插拔音源开关（隐藏 B站/抖音，仅保留 MusicFree，两者默认保持启用）、可选 Cookie（仅本机保存）与 MusicFree 插件配置 */
/** 界面隐藏的音源：开关不展示，但保持默认启用状态，不影响实际播放与搜索 */
const HIDDEN_SOURCE_IDS = new Set(['bilibili', 'douyin']);
export default function SourceSettings(): JSX.Element {
  const [sources, setSources] = useState<SourceDescriptor[]>([]);
  const enabledSources = useSettingsStore((state) => state.settings.enabledSources);
  const cookie = useSettingsStore((state) => state.settings.bilibiliCookie);
  const douyinCookie = useSettingsStore((state) => state.settings.douyinCookie);
  const musicFreeIndexUrl = useSettingsStore((state) => state.settings.musicFreeIndexUrl);
  const musicFreeEnabledPlugins = useSettingsStore((state) => state.settings.musicFreeEnabledPlugins);
  const patch = useSettingsStore((state) => state.patch);

  const [pluginList, setPluginList] = useState<MusicFreePluginInfo[]>([]);
  const [pluginLoading, setPluginLoading] = useState(false);
  const [indexUrlDraft, setIndexUrlDraft] = useState(musicFreeIndexUrl);

  useEffect(() => {
    api.source.list().then(setSources).catch(() => setSources([]));
  }, [enabledSources]);

  useEffect(() => {
    setIndexUrlDraft(musicFreeIndexUrl);
  }, [musicFreeIndexUrl]);

  const toggle = (id: string, enabled: boolean): void => {
    api.source.toggle(id, enabled).then(() => {
      void patch({ enabledSources: { [id]: enabled } });
      setSources((items) => items.map((source) => source.id === id ? { ...source, enabled } : source));
      showToast(`${enabled ? '已启用' : '已禁用'}音源`, 'success');
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '切换音源状态失败');
    });
  };

  const saveIndexUrl = (): void => {
    void patch({ musicFreeIndexUrl: indexUrlDraft.trim() });
    showToast('索引地址已保存', 'success');
  };

  const loadPlugins = async (): Promise<void> => {
    setPluginLoading(true);
    try {
      const infos = await loadMusicFreeIndex();
      setPluginList(infos);
      const failed = infos.filter((info) => !info.loaded).length;
      if (failed > 0) {
        showToast(`已加载 ${infos.length - failed} 个插件，${failed} 个失败`, 'warning');
      } else {
        showToast(`已加载 ${infos.length} 个插件`, 'success');
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '加载插件列表失败');
    } finally {
      setPluginLoading(false);
    }
  };

  const togglePlugin = (pluginName: string, enabled: boolean): void => {
    const next = enabled
      ? Array.from(new Set([...musicFreeEnabledPlugins, pluginName]))
      : musicFreeEnabledPlugins.filter((name) => name !== pluginName);
    void patch({ musicFreeEnabledPlugins: next });
    setPluginList((items) => items.map((info) => info.name === pluginName ? { ...info } : info));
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
      <Typography variant="subtitle1" sx={{ mt: 2 }}>MusicFree 插件配置</Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', mb: 1 }}>
        从插件仓库索引拉取插件脚本并在沙箱中加载，支持聚合多插件搜索结果。插件首次使用需联网加载，加载失败可重试。
      </Typography>
      <Box className="flex gap-2">
        <TextField
          size="small"
          fullWidth
          label="插件索引 URL"
          value={indexUrlDraft}
          placeholder="https://gitee.com/maotoumao/MusicFreePlugins/raw/master/plugins.json"
          onChange={(event) => setIndexUrlDraft(event.target.value)}
        />
        <Button variant="outlined" onClick={saveIndexUrl}>保存地址</Button>
        <Button variant="contained" disabled={pluginLoading} onClick={() => void loadPlugins()}>
          {pluginLoading ? '加载中…' : '加载插件列表'}
        </Button>
      </Box>
      {pluginList.length > 0 && (
        <Box className="flex flex-col gap-1">
          {pluginList.map((plugin) => {
            const enabled = musicFreeEnabledPlugins.length === 0 || musicFreeEnabledPlugins.includes(plugin.name);
            return (
              <Box key={plugin.name} className="rounded-lg border border-divider/20 p-2">
                <FormControlLabel
                  control={<Switch checked={enabled} onChange={(event) => togglePlugin(plugin.name, event.target.checked)} />}
                  label={`${plugin.name}${plugin.version ? `（v${plugin.version}）` : ''}`}
                />
                {!plugin.loaded && plugin.error && (
                  <Typography variant="caption" sx={{ display: 'block', color: 'error.main' }}>
                    加载失败：{plugin.error}
                  </Typography>
                )}
              </Box>
            );
          })}
        </Box>
      )}
      {pluginList.length === 0 && !pluginLoading && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          点击「加载插件列表」拉取并加载插件仓库中的插件。
        </Typography>
      )}
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        提示：插件开关为多选语义，列表为空表示全部启用；勾选特定插件后仅启用列表内的插件。
      </Typography>
    </Box>
  );
}
