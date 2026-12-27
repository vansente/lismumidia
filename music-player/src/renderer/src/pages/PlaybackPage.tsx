import { useMemo, useState } from 'react';
import { Box, Button, Tab, Tabs, Typography } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import HistoryIcon from '@mui/icons-material/History';
import LibraryMusicIcon from '@mui/icons-material/LibraryMusic';
import ClearAllIcon from '@mui/icons-material/ClearAll';
import type { Song } from '@shared/types/models';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import { useLibraryStore } from '../store/libraryStore';
import { getPlayingSong, getUpcomingSongs, resolveHistorySongs } from '../utils/playback';
import SongList from '../components/library/SongList';
import ScanImportBar from '../components/library/ScanImportBar';
import ConfirmDialog from '../components/common/ConfirmDialog';

type PlaybackTab = 'library' | 'queue';
const TAB_INDEX: Record<PlaybackTab, number> = { library: 0, queue: 1 };
const TAB_KEY = (['library', 'queue'] as PlaybackTab[]);

/**
 * 播放列表（合并原「歌曲库」与「播放列表」）：
 * - 「我的曲库」Tab：扫描/导入 + 曲库列表（原歌曲库全部功能）
 * - 「播放队列」Tab：当前播放 / 即将播放 / 历史播放记录（原播放列表全部功能）
 */
export default function PlaybackPage(): JSX.Element {
  const [tab, setTab] = useState<PlaybackTab>('library');
  const [pendingLibraryRemove, setPendingLibraryRemove] = useState<Song | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [historyClearOpen, setHistoryClearOpen] = useState(false);
  const current = usePlayerStore((state) => state.current);
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const recent = usePlaylistStore((state) => state.recent);
  const allSongs = useLibraryStore((state) => state.songs);
  const scanProgress = useLibraryStore((state) => state.scanProgress);

  const playing = useMemo(() => getPlayingSong(current, queue, currentIndex), [current, queue, currentIndex]);
  const upcoming = useMemo(() => getUpcomingSongs(queue, currentIndex), [queue, currentIndex]);
  const history = useMemo(() => resolveHistorySongs(recent, allSongs), [recent, allSongs]);
  const playingList = useMemo(() => (playing ? [playing] : []), [playing]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Typography variant="h6" sx={{ px: 4, py: 2 }}>播放列表</Typography>
      <Tabs
        value={TAB_INDEX[tab]}
        onChange={(_e, v: number) => setTab(TAB_KEY[v])}
        textColor="primary"
        indicatorColor="primary"
        sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}
      >
        <Tab icon={<LibraryMusicIcon fontSize="small" />} iconPosition="start" label="我的曲库" />
        <Tab icon={<QueueMusicIcon fontSize="small" />} iconPosition="start" label="播放队列" />
      </Tabs>

      {tab === 'library' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <ScanImportBar />
          <Box className="flex shrink-0 justify-end px-4 pt-1">
            <Button
              size="small"
              startIcon={<ClearAllIcon />}
              disabled={allSongs.length === 0}
              onClick={() => setClearOpen(true)}
            >
              清空曲库
            </Button>
          </Box>
          <div className="min-h-0 flex-1">
            <SongList
              songs={allSongs}
              scanProgress={scanProgress}
              onRemove={(index) => setPendingLibraryRemove(allSongs[index] ?? null)}
            />
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 pt-3">
          {/* 当前播放 */}
          <section className="flex min-h-0 shrink-0 flex-col" style={{ height: '24%' }}>
            <Box className="flex shrink-0 items-center gap-1">
              <PlayArrowIcon fontSize="small" sx={{ color: 'primary.main' }} />
              <Typography variant="subtitle2">当前播放（{playingList.length}）</Typography>
            </Box>
            <div className="min-h-0 flex-1">
              <SongList
                songs={playingList}
                showContextMenu={false}
                emptyTitle="当前没有播放的歌曲"
                emptyDescription="双击歌曲开始播放"
                onRemove={currentIndex >= 0 ? () => usePlayerStore.getState().removeFromQueue(currentIndex) : undefined}
              />
            </div>
          </section>

          {/* 即将播放 */}
          <section className="flex min-h-0 flex-1 flex-col">
            <Box className="flex shrink-0 items-center gap-1">
              <QueueMusicIcon fontSize="small" sx={{ color: 'primary.main' }} />
              <Typography variant="subtitle2">即将播放（{upcoming.length}）</Typography>
              <Button
                size="small"
                sx={{ ml: 'auto' }}
                startIcon={<ClearAllIcon />}
                disabled={queue.length === 0}
                onClick={() => usePlayerStore.getState().clearQueue()}
              >
                清空队列
              </Button>
            </Box>
            <div className="min-h-0 flex-1">
              <SongList
                songs={upcoming}
                emptyTitle="队列中没有待播放歌曲"
                emptyDescription="右键歌曲选择「下一首播放」或「加入播放队列」"
                // upcoming 是 queue 的切片，播放/删除时必须换算回完整队列的真实下标
                onPlay={(_song, index) => usePlayerStore.getState().playQueue(queue, currentIndex + 1 + index)}
                onRemove={(index) => usePlayerStore.getState().removeFromQueue(currentIndex + 1 + index)}
              />
            </div>
          </section>

          {/* 历史播放记录 */}
          <section className="flex min-h-0 flex-1 flex-col">
            <Box className="flex shrink-0 items-center gap-1">
              <HistoryIcon fontSize="small" sx={{ color: 'primary.main' }} />
              <Typography variant="subtitle2">历史播放记录（{history.length}）</Typography>
              <Button
                size="small"
                sx={{ ml: 'auto' }}
                startIcon={<ClearAllIcon />}
                disabled={history.length === 0}
                onClick={() => setHistoryClearOpen(true)}
              >
                清空历史
              </Button>
            </Box>
            <div className="min-h-0 flex-1">
              <SongList
                songs={history}
                emptyTitle="暂无播放记录"
                emptyDescription="播放过的歌曲会记录在这里"
              />
            </div>
          </section>
        </div>
      )}

      {/* 曲库行内删除二次确认：只移除曲库记录，磁盘文件与收藏/歌单快照保留 */}
      <ConfirmDialog
        open={Boolean(pendingLibraryRemove)}
        title="从曲库移除歌曲"
        message={`确定要从曲库移除「${pendingLibraryRemove?.title ?? ''}」吗？磁盘文件不会被删除。`}
        onCancel={() => setPendingLibraryRemove(null)}
        onConfirm={() => {
          const song = pendingLibraryRemove;
          setPendingLibraryRemove(null);
          if (song) {
            void useLibraryStore.getState().removeSong(song.id);
          }
        }}
      />
      {/* 清空曲库二次确认：强调不删磁盘文件、不动其它数据 */}
      <ConfirmDialog
        open={clearOpen}
        title="清空曲库"
        message="将清空曲库中的全部歌曲，不会删除磁盘文件；收藏、歌单、歌词缓存与播放队列不受影响。"
        confirmText="确认清空"
        onCancel={() => setClearOpen(false)}
        onConfirm={() => {
          setClearOpen(false);
          void useLibraryStore.getState().clearAll();
        }}
      />
      {/* 清空历史二次确认：只清播放记录，不动收藏/歌单/曲库/队列/当前播放 */}
      <ConfirmDialog
        open={historyClearOpen}
        title="清空历史播放记录"
        message="将清空全部历史播放记录；收藏、歌单、曲库、播放队列与当前播放不会受影响。"
        confirmText="确认清空"
        onCancel={() => setHistoryClearOpen(false)}
        onConfirm={() => {
          setHistoryClearOpen(false);
          void usePlaylistStore.getState().clearHistory();
        }}
      />
    </div>
  );
}
