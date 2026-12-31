import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box, Button, Chip, IconButton, List, ListItemButton, ListItemText, TextField, Typography,
} from '@mui/material';
import LinkIcon from '@mui/icons-material/Link';
import SearchIcon from '@mui/icons-material/Search';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import FavoriteIcon from '@mui/icons-material/Favorite';
import ShuffleIcon from '@mui/icons-material/Shuffle';
import type { Song } from '@shared/types/models';
import { api } from '../../api';
import { usePlayerStore } from '../../store/playerStore';
import { usePlaylistStore } from '../../store/playlistStore';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';
import EmptyState from '../common/EmptyState';
import { formatTime } from '../../utils/format';

/** BV 号 / av 号 / bilibili.com、b23.tv 链接：命中即走 parseUrl，否则走关键词搜索 */
function isBilibiliLocator(text: string): boolean {
  return /BV[0-9A-Za-z]{10}/.test(text)
    || /\bav\d{1,12}\b/i.test(text)
    || /(?:https?:\/\/)?(?:www\.|m\.)?(?:bilibili\.com|b23\.tv)/i.test(text);
}

/** 风控/禁用类错误补充 SESSDATA 引导，其余错误原样展示 */
function errorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return /受限|风控|412|403|SESSDATA/i.test(message)
    ? `${message}；可在设置中填写 SESSDATA 后重试`
    : message;
}

/** B站音乐检索页：只调用 source.search(..., 'bilibili') 或 source.parseUrl，绝不混入其它音源结果 */
export default function BilibiliSourceView(): JSX.Element {
  const [input, setInput] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const enabled = useSettingsStore((state) => state.settings.enabledSources.bilibili !== false);
  const cookieConfigured = Boolean(useSettingsStore((state) => state.settings.bilibiliCookie));
  const favorites = usePlaylistStore((state) => state.favorites);
  const favoriteIds = useMemo(() => new Set(favorites.map((song) => song.id)), [favorites]);

  const ensureEnabled = useCallback((): boolean => {
    if (useSettingsStore.getState().settings.enabledSources.bilibili === false) {
      showToast('B站音源已禁用，请在设置 → 音源管理中启用', 'warning');
      return false;
    }
    return true;
  }, []);

  const parseWith = useCallback(async (value: string): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed || !ensureEnabled()) {
      return;
    }
    setSearched(true);
    setLoading(true);
    setResults([]);
    try {
      const song = await api.source.parseUrl(trimmed);
      if (!song) {
        showToast('未识别的链接，请粘贴 B站视频链接、BV 号或 av 号', 'warning');
        return;
      }
      setResults([song]);
      showToast('解析成功，点击结果即可播放', 'success');
    } catch (error) {
      showToast(errorMessage(error, '解析失败'), 'warning');
    } finally {
      setLoading(false);
    }
  }, [ensureEnabled]);

  const searchWith = useCallback(async (value: string): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed || !ensureEnabled()) {
      return;
    }
    setSearched(true);
    setLoading(true);
    setResults([]);
    try {
      const songs = await api.source.search(trimmed, 'bilibili');
      // 双保险：即使后端聚合返回异常，也只保留 B 站来源的结果
      setResults(songs.filter((song) => song.source === 'bilibili' || song.sourceId === 'bilibili'));
    } catch (error) {
      showToast(errorMessage(error, 'B站搜索失败'), 'warning');
    } finally {
      setLoading(false);
    }
  }, [ensureEnabled]);

  /** 搜索按钮/回车/global-search 统一入口：BV/av/链接走解析，其余走 B 站关键词搜索 */
  const smartSearch = useCallback(async (value: string): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }
    if (isBilibiliLocator(trimmed)) {
      await parseWith(trimmed);
      return;
    }
    await searchWith(trimmed);
  }, [parseWith, searchWith]);

  useEffect(() => {
    const onGlobalSearch = (event: Event): void => {
      const detail = (event as CustomEvent<string>).detail ?? '';
      const keyword = typeof detail === 'string' ? detail.trim() : '';
      setInput(keyword);
      // 非空关键词每次事件都搜索一次，包括同名重复提交
      if (keyword) {
        void smartSearch(keyword);
      }
    };
    window.addEventListener('global-search', onGlobalSearch);
    return () => window.removeEventListener('global-search', onGlobalSearch);
  }, [smartSearch]);

  const play = async (song: Song): Promise<void> => {
    try {
      const remoteUrl = await api.source.resolve(song);
      usePlayerStore.getState().playSolo({ ...song, remoteUrl });
    } catch (error) {
      showToast(errorMessage(error, '无法播放该 B站音频'), 'warning');
    }
  };

  const addToQueue = (song: Song): void => {
    usePlayerStore.getState().addToQueue(song);
    showToast(`已加入播放队列：${song.title}`, 'success');
  };

  /** 搜索结果行内喜欢/取消喜欢：传完整歌曲存快照，网络/B站歌曲不在曲库也能收藏 */
  const toggleFavorite = (song: Song): void => {
    void usePlaylistStore.getState().toggleFavorite(song).then((isFavorite) => {
      showToast(isFavorite ? `已喜欢：${song.title}` : `已取消喜欢：${song.title}`, isFavorite ? 'success' : 'info');
    }).catch(() => showToast('操作失败，请稍后重试'));
  };

  /**
   * 随机播放：将当前搜索结果洗牌打乱，从随机一首开始按打乱后的顺序播放。
   * 实现语义为「洗牌一次 + 随机起始下标 + 顺序播放」，兼顾随机感与可预期的列表推进。
   */
  const playRandom = (): void => {
    if (results.length === 0) {
      showToast('当前没有可随机播放的 B 站歌曲', 'warning');
      return;
    }
    const shuffled = [...results];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }
    const startIndex = Math.floor(Math.random() * shuffled.length);
    usePlayerStore.getState().playQueue(shuffled, startIndex);
    showToast(`开始随机播放：${shuffled[startIndex].title}`, 'success');
  };

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden px-3 pb-3 pt-2 sm:px-4 sm:pb-4 sm:pt-3">
      <Box className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <Typography variant="subtitle1" noWrap sx={{ fontSize: { xs: '1rem', sm: '1.25rem' } }}>
          B站音乐检索
        </Typography>
        <Typography variant="caption" className="min-w-0 truncate text-muted">
          默认免 Cookie；若接口受限，可在设置中填写 SESSDATA
        </Typography>
        {cookieConfigured ? <Chip size="small" color="success" label="已配置 Cookie" /> : null}
      </Box>

      <Box className="mb-2 flex w-full flex-col gap-2 sm:flex-row sm:items-center">
        <TextField
          size="small"
          fullWidth
          value={input}
          placeholder="输入关键词，或粘贴 BV 号 / av 号 / B站链接"
          inputProps={{ 'aria-label': 'B站音乐搜索关键词' }}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void smartSearch(input);
            }
          }}
          sx={{ minWidth: 0 }}
        />
        <Box className="flex w-full gap-2 sm:w-auto">
          <Button
            size="small"
            variant="contained"
            aria-label="解析链接"
            sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', sm: { flex: 'none' } }}
            startIcon={<LinkIcon fontSize="small" />}
            disabled={loading || !enabled}
            onClick={() => void parseWith(input)}
          >
            解析链接
          </Button>
          <Button
            size="small"
            variant="outlined"
            aria-label="搜索 B 站音乐"
            sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', sm: { flex: 'none' } }}
            startIcon={<SearchIcon fontSize="small" />}
            disabled={loading || !enabled}
            onClick={() => void smartSearch(input)}
          >
            搜索
          </Button>
        </Box>
      </Box>

      {results.length > 0 ? (
        <>
          <Box className="mb-1 flex shrink-0 items-center gap-2">
            <Typography variant="subtitle2" noWrap>B站音乐</Typography>
            <Typography variant="caption" className="min-w-0 truncate text-muted">共 {results.length} 首</Typography>
            <Button
              size="small"
              variant="outlined"
              aria-label="随机播放全部 B 站结果"
              startIcon={<ShuffleIcon fontSize="small" />}
              sx={{ flexShrink: 0, minWidth: 0, whiteSpace: 'nowrap', fontSize: '0.75rem', px: 1, py: 0.25 }}
              onClick={playRandom}
            >
              随机播放
            </Button>
          </Box>
          <List className="min-h-0 min-w-0 flex-1 overflow-auto" dense disablePadding
            sx={{ scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}
          >
            {results.map((song) => (
              <ListItemButton
                key={song.id}
                divider
                sx={{ minWidth: 0, overflow: 'hidden', px: { xs: 0.5, sm: 2 } }}
                onClick={() => void play(song)}
              >
                <ListItemText
                  primary={song.title}
                  secondary={[song.artist || 'UP主', formatTime(song.duration), song.bvid].filter(Boolean).join(' · ')}
                  primaryTypographyProps={{ noWrap: true, fontSize: 14 }}
                  secondaryTypographyProps={{ noWrap: true, fontSize: 12 }}
                  sx={{ minWidth: 0, mr: 0.5 }}
                />
                <IconButton
                  size="small"
                  aria-label={favoriteIds.has(song.id) ? `取消喜欢：${song.title}` : `喜欢：${song.title}`}
                  sx={{ flexShrink: 0, color: favoriteIds.has(song.id) ? 'error.main' : undefined }}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleFavorite(song);
                  }}
                >
                  {favoriteIds.has(song.id) ? <FavoriteIcon fontSize="small" /> : <FavoriteBorderIcon fontSize="small" />}
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={`加入播放队列：${song.title}`}
                  sx={{ flexShrink: 0 }}
                  onClick={(event) => {
                    event.stopPropagation();
                    addToQueue(song);
                  }}
                >
                  <PlaylistAddIcon fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={`播放：${song.title}`}
                  sx={{ flexShrink: 0 }}
                  onClick={(event) => {
                    event.stopPropagation();
                    void play(song);
                  }}
                >
                  <PlayArrowIcon fontSize="small" />
                </IconButton>
              </ListItemButton>
            ))}
          </List>
        </>
      ) : !enabled ? (
        <EmptyState
          title="B站音源已禁用"
          description="请在设置 → 音源管理中启用；若接口受限，可在设置中填写 SESSDATA 后重试"
        />
      ) : !searched ? (
        <EmptyState title="搜索 B 站音乐" description="输入关键词搜索，或粘贴 BV 号 / av 号 / bilibili.com 链接解析" />
      ) : (
        <EmptyState title="没有找到 B 站音乐结果" description="换个关键词试试；若接口受限，可在设置中填写 SESSDATA 后重试" />
      )}
    </div>
  );
}
