import { useEffect, useState } from 'react';
import { Box, Button, Chip, List, ListItemButton, ListItemText, TextField, Typography } from '@mui/material';
import LinkIcon from '@mui/icons-material/Link';
import SearchIcon from '@mui/icons-material/Search';
import type { Song } from '@shared/types/models';
import { api } from '../../api';
import { usePlayerStore } from '../../store/playerStore';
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

/** B站音源页：支持 BV号/链接解析与关键词搜索，双击结果播放 */
export default function BilibiliSourceView(): JSX.Element {
  const [input, setInput] = useState('');
  const [results, setResults] = useState<Song[]>([]);
  const [emptyHint, setEmptyHint] = useState(EMPTY_INITIAL);
  const [loading, setLoading] = useState(false);
  const enabled = useSettingsStore((state) => state.settings.enabledSources.bilibili !== false);
  const cookieConfigured = Boolean(useSettingsStore((state) => state.settings.bilibiliCookie));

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
      showToast('解析成功，双击结果即可播放', 'success');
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
      setResults(songs);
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
        <List className="min-h-0 flex-1 overflow-auto">
          {results.map((song) => (
            <ListItemButton key={song.id} divider onDoubleClick={() => void play(song)} onClick={() => void play(song)}>
              <ListItemText
                primary={song.title}
                secondary={`UP主：${song.artist} · ${formatTime(song.duration)} · ${song.bvid ?? ''}`}
              />
            </ListItemButton>
          ))}
        </List>
      )}
    </div>
  );
}
