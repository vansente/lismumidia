import { useEffect, useState } from 'react';
import { Box, Button, Chip, List, ListItemButton, ListItemText, TextField, Typography } from '@mui/material';
import LinkIcon from '@mui/icons-material/Link';
import SearchIcon from '@mui/icons-material/Search';
import WhatshotIcon from '@mui/icons-material/Whatshot';
import type { Song } from '@shared/types/models';
import { sourceBadgeLabel } from '../../utils/searchUtils';
import { api } from '../../api';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';
import EmptyState from '../common/EmptyState';
import { formatTime } from '../../utils/format';

/**
 * 抖音音源页：粘贴公开分享文案/链接/视频 ID 解析（保持 UPGRADE2 行为不变），
 * 或点「抖音热歌」拉取跨平台内容池（REQ-2）。
 * 内容池由主进程经网易云/QQ/酷狗定向检索、去重、上限 30、TTL 30min 缓存；
 * 这里只做按歌名/歌手本地过滤，点击行按真实 sourceId 走 api.source.resolve，不经过抖音搜索接口。
 */
export default function DouyinSourceView(): JSX.Element {
  const [input, setInput] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [loading, setLoading] = useState(false);
  const [hotPool, setHotPool] = useState<Song[] | null>(null);
  const [filter, setFilter] = useState('');
  const enabled = useSettingsStore((state) => state.settings.enabledSources.douyin !== false);
  const cookieConfigured = Boolean(useSettingsStore((state) => state.settings.douyinCookie));

  useEffect(() => {
    const onGlobalSearch = (event: Event): void => {
      setInput((event as CustomEvent<string>).detail ?? '');
    };
    window.addEventListener('global-search', onGlobalSearch);
    return () => window.removeEventListener('global-search', onGlobalSearch);
  }, []);

  const parse = async (): Promise<void> => {
    if (!input.trim()) {
      showToast('请先粘贴抖音分享链接或视频 ID', 'warning');
      return;
    }
    setLoading(true);
    try {
      const song = await api.source.parseUrl(input);
      if (!song) {
        showToast('未识别的抖音链接，请粘贴分享文案、完整链接或 19 位视频 ID', 'warning');
        return;
      }
      setResults([song]);
      setHotPool(null);
      showToast('解析成功，双击结果即可播放', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '抖音链接解析失败');
    } finally {
      setLoading(false);
    }
  };

  const search = async (): Promise<void> => {
    if (!input.trim()) {
      return;
    }
    setLoading(true);
    try {
      setResults(await api.source.search(input, 'douyin'));
      setHotPool(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '抖音搜索失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  /** REQ-2：拉取跨平台抖音热歌池；失败静默降级为空池 + 中文 Toast */
  const loadHotPool = async (): Promise<void> => {
    setLoading(true);
    try {
      const pool = await api.source.hotPool();
      setHotPool(pool);
      setResults([]);
      if (pool.length === 0) {
        showToast('暂未获取到抖音热歌，请稍后重试', 'info');
      }
    } catch {
      setHotPool([]);
      showToast('抖音热歌池暂不可用，请稍后重试', 'info');
    } finally {
      setLoading(false);
    }
  };

  const play = async (song: Song): Promise<void> => {
    try {
      // 按真实 sourceId（网易云/QQ/酷狗）解析，不经过抖音搜索接口
      const remoteUrl = await api.source.resolve(song);
      usePlayerStore.getState().playSolo({ ...song, remoteUrl });
      showToast(`正在播放：${sourceBadgeLabel(song.sourceId)} · ${song.title}`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '无法播放该音频');
    }
  };

  const visibleHot = hotPool?.filter((song) => {
    const keyword = filter.trim().toLowerCase();
    if (!keyword) {
      return true;
    }
    return song.title.toLowerCase().includes(keyword) || song.artist.toLowerCase().includes(keyword);
  }) ?? [];

  const displaySongs = hotPool ? visibleHot : results;

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <Typography variant="h6" sx={{ mb: 1 }}>抖音视频音乐</Typography>
      <Box className="mb-2 flex items-center gap-2">
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          仅解析公开分享内容；遇到安全验证可在设置中填写本机 Cookie，不会伪造签名或绕过风控
        </Typography>
        {cookieConfigured ? <Chip size="small" color="success" label="已配置 Cookie" /> : null}
      </Box>
      <Box className="mb-3 flex gap-2">
        <TextField
          size="small"
          fullWidth
          value={input}
          placeholder="粘贴抖音分享文案 / 链接 / 视频 ID，或输入搜索关键词"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void parse();
            }
          }}
        />
        <Button variant="contained" startIcon={<LinkIcon />} disabled={loading || !enabled} onClick={() => void parse()}>
          解析链接
        </Button>
        <Button variant="outlined" startIcon={<SearchIcon />} disabled={loading || !enabled} onClick={() => void search()}>
          搜索
        </Button>
        <Button variant="outlined" startIcon={<WhatshotIcon />} disabled={loading} onClick={() => void loadHotPool()}>
          抖音热歌
        </Button>
      </Box>
      {hotPool ? (
        <Box className="mb-2">
          <TextField
            size="small"
            fullWidth
            value={filter}
            placeholder="按歌名 / 歌手本地过滤抖音热歌"
            onChange={(event) => setFilter(event.target.value)}
            inputProps={{ 'aria-label': '抖音热歌本地过滤' }}
          />
        </Box>
      ) : null}
      {!enabled && !hotPool ? (
        <EmptyState title="抖音音源已禁用" description="请在设置 → 音源管理中启用后使用" />
      ) : displaySongs.length === 0 ? (
        <EmptyState
          title="暂无结果"
          description="粘贴公开分享链接解析，或点「抖音热歌」拉取跨平台热门歌曲后按歌名过滤"
        />
      ) : (
        <List className="min-h-0 flex-1 overflow-auto">
          {displaySongs.map((song) => (
            <ListItemButton key={song.id} divider onDoubleClick={() => void play(song)} onClick={() => void play(song)}>
              <ListItemText
                primary={song.title}
                secondary={`${sourceBadgeLabel(song.sourceId)} · ${song.artist} · ${formatTime(song.duration)}`}
              />
            </ListItemButton>
          ))}
        </List>
      )}
    </div>
  );
}
