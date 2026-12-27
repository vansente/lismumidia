import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Chip, CircularProgress, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import SearchIcon from '@mui/icons-material/Search';
import type { Song, SourceDescriptor } from '@shared/types/models';
import { api } from '../api';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import { useSearchStore } from '../store/searchStore';
import { showToast } from '../components/common/ToastHost';
import SongContextMenu from '../components/library/SongContextMenu';
import EmptyState from '../components/common/EmptyState';
import { formatTime } from '../utils/format';
import { appendUniqueSongs, groupSongsBySource, sourceBadgeLabel } from '../utils/searchUtils';
import { createSearchContextMenuHandlers } from '../utils/searchContextMenu';

/** 右键菜单当前选中的结果项：anchor 与 song 成对保存，避免快速连续右键时错位 */
interface SearchContextMenuState {
  anchor: { x: number; y: number };
  song: Song;
}

/**
 * 全局搜索结果页：按音源并发请求、渐进展示（哪个音源先返回就先显示该组结果），
 * 避免单个不可达音源超时拖住整页。双击或点击播放按钮只播放当前选中曲；
 * 「加入队列」仅入队不打断当前播放；右键可播放/收藏/下一首播放/入队/加入歌单。
 */
export default function GlobalSearchPage(): JSX.Element {
  const keyword = useSearchStore((state) => state.keyword);
  const searchVersion = useSearchStore((state) => state.version);
  const [results, setResults] = useState<Song[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingSourceIds, setPendingSourceIds] = useState<string[]>([]);
  const [searchedKeyword, setSearchedKeyword] = useState('');
  const [sources, setSources] = useState<SourceDescriptor[]>([]);
  const [contextMenu, setContextMenu] = useState<SearchContextMenuState | null>(null);
  const sourcesRef = useRef<SourceDescriptor[]>([]);
  const requestSeq = useRef(0);
  const playlists = usePlaylistStore((state) => state.playlists);
  const currentId = usePlayerStore((state) => state.current?.id ?? null);
  const lastCurrentIdRef = useRef(currentId);

  useEffect(() => {
    api.source.list().then((list) => {
      sourcesRef.current = list;
      setSources(list);
    }).catch(() => {
      sourcesRef.current = [];
      setSources([]);
    });
  }, []);

  /**
   * 逐音源并发搜索，完成一组立刻追加一组；requestSeq 保证快速连发时旧结果不会覆盖新结果。
   */
  const runSearch = useCallback(async (value: string): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }
    const seq = ++requestSeq.current;
    setSearchedKeyword(trimmed);
    setResults([]);
    setPendingSourceIds([]);
    setLoading(true);
    setContextMenu(null);

    let descriptors = sourcesRef.current;
    if (descriptors.length === 0) {
      // 音源列表尚未加载完成（或读取失败）时补取一次，失败则退化为一次性聚合搜索
      try {
        descriptors = await api.source.list();
        sourcesRef.current = descriptors;
        setSources(descriptors);
      } catch {
        descriptors = [];
      }
    }
    if (seq !== requestSeq.current) {
      return;
    }

    const targets = descriptors.filter((descriptor) => descriptor.enabled);
    if (targets.length === 0) {
      try {
        const fallback = await api.source.search(trimmed);
        if (seq === requestSeq.current) {
          setResults(fallback);
        }
      } catch (error) {
        if (seq === requestSeq.current) {
          showToast(error instanceof Error ? error.message : '聚合搜索失败，请稍后重试');
        }
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
        }
      }
      return;
    }

    setPendingSourceIds(targets.map((descriptor) => descriptor.id));
    await Promise.all(targets.map(async (descriptor) => {
      try {
        const songs = await api.source.search(trimmed, descriptor.id);
        if (seq !== requestSeq.current) {
          return;
        }
        setResults((prev) => appendUniqueSongs(prev, songs));
      } catch (error) {
        // 单个音源失败只跳过该组，不显示错误打断其余音源的渐进结果
        if (seq === requestSeq.current) {
          console.warn(`[全局搜索] 音源 ${descriptor.id} 搜索失败`, error);
        }
      } finally {
        if (seq === requestSeq.current) {
          setPendingSourceIds((prev) => prev.filter((id) => id !== descriptor.id));
        }
      }
    }));
    if (seq === requestSeq.current) {
      setLoading(false);
    }
  }, []);

  // REQ-6 检索灵敏性：lastRun 严格按 version 判重。
  // version 每次提交自增（含相同关键词重复提交），只有「同一 version 的 effect 自触发」才跳过；
  // 绝不因关键词相同而吞掉用户主动提交（这是「要点好几次才出结果」的根因之一）。
  const lastRun = useRef<{ keyword: string; version: number }>({ keyword: '', version: 0 });
  useEffect(() => {
    const trimmed = keyword.trim();
    if (!trimmed) {
      // 清空搜索：移除旧结果，避免切换页面后仍显示上一次关键词的搜索结果
      if (lastRun.current.keyword) {
        setResults([]);
        setSearchedKeyword('');
        setPendingSourceIds([]);
        setLoading(false);
        setContextMenu(null);
        lastRun.current = { keyword: '', version: searchVersion };
      }
      return;
    }
    // 仅当当前 version 已被本 effect 处理过才跳过；同词不同 version 必然重新搜索
    if (lastRun.current.version === searchVersion && trimmed) {
      return;
    }
    lastRun.current = { keyword: trimmed, version: searchVersion };
    void runSearch(trimmed);
  }, [keyword, searchVersion, runSearch]);

  // 切歌时关闭右键菜单，避免菜单停留在上一首歌上
  useEffect(() => {
    if (lastCurrentIdRef.current !== currentId) {
      lastCurrentIdRef.current = currentId;
      setContextMenu(null);
    }
  }, [currentId]);

  // 搜索结果刷新/清空后若选中歌曲已不在结果中，关闭菜单，防止操作到旧歌曲快照
  useEffect(() => {
    if (contextMenu && !results.some((item) => item.id === contextMenu.song.id)) {
      setContextMenu(null);
    }
  }, [results, contextMenu]);

  /** 解析真实播放地址后只播放当前选中曲（REQ-1：搜索结果不整体入队） */
  const play = async (song: Song): Promise<void> => {
    try {
      const remoteUrl = await api.source.resolve(song);
      usePlayerStore.getState().playSolo({ ...song, remoteUrl });
    } catch (error) {
      showToast(error instanceof Error ? error.message : '无法播放该网络歌曲');
    }
  };

  /** 仅加入播放队列，不打断当前播放 */
  const addToQueue = (song: Song): void => {
    usePlayerStore.getState().addToQueue(song);
    showToast(`已加入播放队列：${song.title}`, 'success');
  };

  const contextMenuHandlers = createSearchContextMenuHandlers({
    play: (song) => { void play(song); },
    toggleFavorite: (song) => usePlaylistStore.getState().toggleFavorite(song),
    addSong: (playlistId, song) => usePlaylistStore.getState().addSong(playlistId, song),
    appendToQueue: (song) => usePlayerStore.getState().appendToQueue(song),
    playNext: (song) => usePlayerStore.getState().playNext(song),
    playlists,
    notify: showToast,
  });

  const groups = groupSongsBySource(results);
  const waitingText = pendingSourceIds.map((id) => sourceBadgeLabel(id)).join(' / ');

  return (
    <div className="flex h-full min-h-0 flex-col p-4">
      <Box className="mb-1 flex items-center gap-2">
        <SearchIcon sx={{ color: 'primary.main' }} />
        <Typography variant="h6">
          {searchedKeyword ? `搜索结果：${searchedKeyword}` : '搜索结果'}
        </Typography>
        {loading ? <CircularProgress size={18} sx={{ ml: 1 }} /> : null}
        {waitingText ? (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>正在等待：{waitingText}</Typography>
        ) : null}
      </Box>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        并发搜索所有已启用音源，按 B站 → 网易云 → QQ音乐 → 酷狗音乐 → 其它 固定顺序展示；付费 / VIP 歌曲已自动跳过，只展示可免费播放的结果。
      </Typography>

      {loading && results.length === 0 ? (
        <EmptyState
          title="正在搜索网络音源…"
          description={`正在请求 ${waitingText || '网络音源'}，先返回的音源会先显示`}
        />
      ) : !searchedKeyword ? (
        <EmptyState title="尚未搜索" description="在「在线音乐」页顶部搜索框输入关键词并回车，即可搜索网络免费音乐" />
      ) : results.length === 0 ? (
        <EmptyState
          title="没有找到可免费播放的结果"
          description="已自动跳过付费 / VIP 歌曲，换个关键词试试，或确认音源已在设置 → 音源管理中启用"
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          {groups.map((group) => (
            <Box key={group.sourceId} className="mb-3">
              <Box className="mb-1 flex items-center gap-2">
                <Chip size="small" color="primary" label={group.label} />
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {group.songs.length} 首
                </Typography>
              </Box>
              <List dense disablePadding>
                {group.songs.map((song, index) => (
                  <ListItemButton
                    key={song.id}
                    divider
                    onDoubleClick={() => void play(song)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setContextMenu({ anchor: { x: event.clientX, y: event.clientY }, song });
                    }}
                    sx={{ borderRadius: 1 }}
                  >
                    <Typography variant="body2" sx={{ width: 32, color: 'text.secondary', textAlign: 'center' }}>
                      {index + 1}
                    </Typography>
                    <ListItemText
                      primary={song.title}
                      secondary={`${song.artist} · ${formatTime(song.duration)} · ${song.album}`}
                      sx={{ mr: 1 }}
                    />
                    <Chip size="small" variant="outlined" label={sourceBadgeLabel(song.sourceId)} sx={{ mr: 1 }} />
                    <Button
                      size="small"
                      startIcon={<PlaylistAddIcon />}
                      onClick={(event) => {
                        event.stopPropagation();
                        addToQueue(song);
                      }}
                    >
                      加入队列
                    </Button>
                    <Button
                      size="small"
                      variant="contained"
                      startIcon={<PlayArrowIcon />}
                      onClick={(event) => {
                        event.stopPropagation();
                        void play(song);
                      }}
                    >
                      播放
                    </Button>
                  </ListItemButton>
                ))}
              </List>
            </Box>
          ))}
        </div>
      )}
      <SongContextMenu
        anchor={contextMenu?.anchor ?? null}
        song={contextMenu?.song ?? null}
        playlists={playlists}
        onClose={() => setContextMenu(null)}
        {...contextMenuHandlers}
        // 搜索结果均为网络歌曲，不属于本地曲库，无「从曲库移除」操作
        onDelete={() => undefined}
      />
    </div>
  );
}
