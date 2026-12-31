import { useMemo, useEffect, useState } from 'react';
import { Box, Button, Chip, IconButton, List, ListItemButton, ListItemText, TextField, Typography } from '@mui/material';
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

const EMPTY_INITIAL = '粘贴 BV 号解析，或输入关键词搜索 B站视频音频';
const EMPTY_SEARCHED = '没有找到 B 站音乐结果，换个关键词或粘贴 BV 号';

/** 判断输入是否为 BV 号 / av 号 / B站链接，用于回车键智能分流 */
function looksLikeBiliLink(input: string): boolean {
  const text = input.trim();
  return /BV[0-9A-Za-z]{10}/i.test(text) || /(?:av)\d{1,12}/i.test(text) || /bilibili\.com|b23\.tv/i.test(text);
}

/** B站音源页：支持 BV号/链接解析与关键词搜索，搜索结果每行可喜欢/加入队列/播放 */
export default function BilibiliSourceView(): JSX.Element {
  const [input, setInput] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [emptyHint, setEmptyHint] = useState(EMPTY_INITIAL);
  const [loading, setLoading] = useState(false);
  const enabled = useSettingsStore((state) => state.settings.enabledSources.bilibili !== false);
  const cookieConfigured = Boolean(useSettingsStore((state) => state.settings.bilibiliCookie));
  const favorites = usePlaylistStore((state) => state.favorites);

  const favoriteIds = useMemo(() => new Set(favorites.map((song) => song.id)), [favorites]);

  useEffect(() => {
    const onGlobalSearch = (event: Event): void => {
      setInput((event as CustomEvent<string>).detail ?? '');
    };
    window.addEventListener('global-search', onGlobalSearch);
    return () => window.removeEventListener('global-search', onGlobalSearch);
  }, []);

  const parse = async (): Promise<void> => {
    if (!input.trim()) {
      return;
    }
    setLoading(true);
    try {
      const song = await api.source.parseUrl(input);
      if (!song) {
        setResults([]);
        setEmptyHint('未识别的链接，请粘贴 B站视频链接、BV 号或 av 号');
        showToast('未识别的链接，请粘贴 B站视频链接、BV 号或 av 号', 'warning');
        return;
      }
      setResults([song]);
      showToast('解析成功，点击结果即可播放', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '解析失败');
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
      const songs = await api.source.search(input, 'bilibili');
      // 双保险：只保留 B 站来源的结果
      setResults(songs.filter((song) => song.source === 'bilibili' || song.sourceId === 'bilibili'));
      setEmptyHint(songs.length === 0 ? EMPTY_SEARCHED : EMPTY_INITIAL);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'B站搜索失败');
    } finally {
      setLoading(false);
    }
  };

  const play = async (song: Song): Promise<void> => {
    try {
      const remoteUrl = await api.source.resolve(song);
      usePlayerStore.getState().playSolo({ ...song, remoteUrl });
    } catch (error) {
      showToast(error instanceof Error ? error.message : '无法播放该 B站音频');
    }
  };

  const addToQueue = (song: Song): void => {
    usePlayerStore.getState().addToQueue(song);
    showToast(`已加入播放队列：${song.title}`, 'success');
  };

  /** 搜索结果行内喜欢/取消喜欢：已喜欢红色实心可点击取消，未喜欢空心可点击收藏 */
  const toggleFavorite = (song: Song): void => {
    void usePlaylistStore.getState().toggleFavorite(song).then((isFavorite) => {
      showToast(isFavorite ? `已喜欢：${song.title}` : `已取消喜欢：${song.title}`, isFavorite ? 'success' : 'info');
    }).catch(() => showToast('操作失败，请稍后重试'));
  };

  /** 随机播放：将当前搜索结果洗牌打乱，从随机一首开始按打乱后的顺序播放 */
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
    <div className="flex h-full min-h-0 flex-col p-4">
      <Typography variant="h6" sx={{ mb: 1 }}>B站音源</Typography>
      <Box className="mb-2 flex items-center gap-2">
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          默认自动获取访客身份；若接口受限，可在设置中填写 SESSDATA
        </Typography>
        {cookieConfigured ? <Chip size="small" color="success" label="已配置 Cookie" /> : null}
      </Box>
      <Box className="mb-3 flex gap-2">
        <TextField
          size="small"
          fullWidth
          value={input}
          placeholder="粘贴 BV 号 / B站链接，或输入搜索关键词"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void (looksLikeBiliLink(input) ? parse() : search());
            }
          }}
        />
        <Button variant="contained" startIcon={<LinkIcon />} disabled={loading || !enabled} onClick={() => void parse()}>
          解析链接
        </Button>
        <Button variant="outlined" startIcon={<SearchIcon />} disabled={loading || !enabled} onClick={() => void search()}>
          搜索
        </Button>
      </Box>
      {!enabled ? (
        <EmptyState title="B站音源已禁用" description="请在设置 → 音源管理中启用后使用" />
      ) : results.length === 0 ? (
        <EmptyState title="暂无结果" description={emptyHint} />
      ) : (
        <>
          <Box className="mb-2 flex shrink-0 items-center gap-2">
            <Typography variant="subtitle2">B站音乐（{results.length} 首）</Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={<ShuffleIcon fontSize="small" />}
              onClick={playRandom}
            >
              随机播放
            </Button>
          </Box>
          {/* 搜索结果列表：隐藏滚动条 */}
          <List
            className="min-h-0 flex-1 overflow-auto"
            sx={{ scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}
          >
            {results.map((song) => (
              <ListItemButton
                key={song.id}
                divider
                onClick={() => void play(song)}
              >
                <ListItemText
                  primary={song.title}
                  secondary={`UP主：${song.artist} · ${formatTime(song.duration)} · ${song.bvid ?? ''}`}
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
      )}
    </div>
  );
}
