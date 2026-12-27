import { useEffect, useState } from 'react';
import { Box, Button, List, ListItemButton, ListItemText, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import type { Song, SourceDescriptor } from '@shared/types/models';
import { api } from '../../api';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { groupSongsBySource, type SongGroup } from '../../utils/searchUtils';
import { showToast } from '../common/ToastHost';
import EmptyState from '../common/EmptyState';

/** 「网络音源」Tab 聚合的免费音乐源集合（与「搜索结果」的全源聚合区分，不混入 B站/抖音） */
export const FREE_SOURCE_IDS = ['netease-search', 'ccmixter', 'public-api'] as const;

/** 网络音源页：并发聚合网易云搜索 + ccMixter + 公开音源，任一源失败/超时不阻塞其余源 */
export default function NetworkSourceView(): JSX.Element {
  const [keyword, setKeyword] = useState('');
  const [groups, setGroups] = useState<SongGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [sources, setSources] = useState<SourceDescriptor[]>([]);
  const enabledSources = useSettingsStore((state) => state.settings.enabledSources);

  useEffect(() => {
    api.source.list().then(setSources).catch(() => undefined);
    const onGlobalSearch = (event: Event): void => {
      const value = (event as CustomEvent<string>).detail ?? '';
      setKeyword(value);
      if (value.trim()) {
        void search(value);
      }
    };
    window.addEventListener('global-search', onGlobalSearch);
    return () => window.removeEventListener('global-search', onGlobalSearch);
  }, []);

  const enabledFreeIds = FREE_SOURCE_IDS.filter((id) => enabledSources[id] !== false);

  const search = async (value: string): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }
    // 实时读取启用状态，避免 window 事件监听器捕获旧的 enabledSources 闭包
    const currentEnabled = useSettingsStore.getState().settings.enabledSources;
    const ids = FREE_SOURCE_IDS.filter((id) => currentEnabled[id] !== false);
    if (ids.length === 0) {
      setGroups([]);
      return;
    }
    setLoading(true);
    setGroups([]);
    const collected: Song[] = [];
    // 三免费源并发搜索；单源失败/超时静默降级，不影响其余源结果
    await Promise.allSettled(
      ids.map(async (id) => {
        try {
          const songs = await api.source.search(trimmed, id);
          collected.push(...songs);
          // 渐进展示：任一源返回即按来源重新分组渲染
          setGroups(groupSongsBySource(collected));
        } catch {
          // 静默降级
        }
      }),
    );
    setLoading(false);
  };

  const play = async (song: Song): Promise<void> => {
    try {
      const remoteUrl = await api.source.resolve(song);
      usePlayerStore.getState().playSolo({ ...song, remoteUrl });
    } catch (error) {
      showToast(error instanceof Error ? error.message : '无法播放该网络歌曲');
    }
  };

  const freeSourceNames = FREE_SOURCE_IDS
    .map((id) => sources.find((source) => source.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <Typography variant="h6" sx={{ mb: 1 }}>网络音源</Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        聚合网易云搜索 / ccMixter / 公开音源等免费音乐，与「搜索结果」（含 B站/抖音）区分。
        {freeSourceNames.length > 0 ? ` 当前免费源：${freeSourceNames.join('、')}` : ''}
      </Typography>
      <Box className="mb-3 flex gap-2">
        <TextField
          size="small"
          fullWidth
          value={keyword}
          placeholder="输入歌曲名或关键词"
          onChange={(event) => setKeyword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void search(keyword);
            }
          }}
        />
        <Button
          variant="contained"
          startIcon={<SearchIcon />}
          disabled={loading || enabledFreeIds.length === 0 || !keyword.trim()}
          onClick={() => void search(keyword)}
        >
          搜索
        </Button>
      </Box>
      {enabledFreeIds.length === 0 ? (
        <EmptyState title="免费音乐源已禁用" description="请在设置 → 音源管理中启用后使用" />
      ) : groups.length === 0 ? (
        <EmptyState
          title="暂无搜索结果"
          description={loading ? '正在搜索…' : '换个关键词试试，或使用搜索结果（含 B站/抖音）'}
        />
      ) : (
        <List className="min-h-0 flex-1 overflow-auto">
          {groups.map((group) => (
            <Box key={group.sourceId} sx={{ mb: 2 }}>
              <Typography variant="subtitle2" sx={{ px: 2, mb: 0.5, color: 'text.secondary' }}>
                {group.label}
              </Typography>
              {group.songs.map((song) => (
                <ListItemButton key={song.id} divider onDoubleClick={() => void play(song)} onClick={() => void play(song)}>
                  <ListItemText
                    primary={song.title}
                    secondary={`${song.artist}${song.size ? ` · ${(song.size / 1048576).toFixed(1)} MB` : ''}`}
                  />
                </ListItemButton>
              ))}
            </Box>
          ))}
        </List>
      )}
    </div>
  );
}
