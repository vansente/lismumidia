import { useMemo, useState } from 'react';
import { Box, Button, Tab, Tabs, Typography } from '@mui/material';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import HistoryIcon from '@mui/icons-material/History';
import { usePlayerStore } from '../store/playerStore';
import { usePlaylistStore } from '../store/playlistStore';
import { resolveHistorySongs } from '../utils/playback';
import SongList from '../components/library/SongList';
import ConfirmDialog from '../components/common/ConfirmDialog';

type PlaybackTab = 'queue' | 'history';
const TAB_INDEX: Record<PlaybackTab, number> = { queue: 0, history: 1 };
const TAB_KEY = (['queue', 'history'] as PlaybackTab[]);

/**
 * 播放页：
 * - 「播放列表」Tab：完整播放列表（当前播放与队列合并为一个列表，当前曲目高亮）
 * - 「历史播放记录」Tab：最近播放过的歌曲（原「我的曲库」功能已移除）
 */
export default function PlaybackPage(): JSX.Element {
  const [tab, setTab] = useState<PlaybackTab>('queue');
  const [clearOpen, setClearOpen] = useState(false);
  const [historyClearOpen, setHistoryClearOpen] = useState(false);
  const queue = usePlayerStore((state) => state.queue);
  const recent = usePlaylistStore((state) => state.recent);

  // 历史记录以写入时的歌曲快照为准，曲库已移除，快照缺失的旧数据跳过
  const history = useMemo(() => resolveHistorySongs(recent, []), [recent]);

  /** 清空按钮：统一用文字显示 */
  const clearButtonSx = { minWidth: 56, px: 1.5, flexShrink: 0 };

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      <Typography
        variant="h6"
        noWrap
        sx={{ px: { xs: 1.5, sm: 4 }, py: { xs: 1, sm: 2 }, fontSize: { xs: '1.05rem', sm: '1.25rem' } }}
      >
        播放
      </Typography>
      <Tabs
        value={TAB_INDEX[tab]}
        onChange={(_e, v: number) => setTab(TAB_KEY[v])}
        textColor="primary"
        indicatorColor="primary"
        variant="fullWidth"
        sx={{ px: { xs: 0.5, sm: 2 }, borderBottom: 1, borderColor: 'divider', minWidth: 0, maxWidth: '100%' }}
      >
        <Tab
          icon={<QueueMusicIcon fontSize="small" />}
          iconPosition="start"
          label="播放列表"
          sx={{ minWidth: 0, px: { xs: 0.5, sm: 2 }, fontSize: { xs: '0.75rem', sm: '0.875rem' } }}
        />
        <Tab
          icon={<HistoryIcon fontSize="small" />}
          iconPosition="start"
          label="历史播放记录"
          sx={{ minWidth: 0, px: { xs: 0.5, sm: 2 }, fontSize: { xs: '0.75rem', sm: '0.875rem' } }}
        />
      </Tabs>

      {tab === 'queue' ? (
        <div className="min-h-0 min-w-0 flex-1 px-3 pb-4 pt-2 sm:px-4">
          {/* 播放列表：当前播放与队列合并为单一列表，当前曲目在行内高亮；列表撑满可用空间 */}
          <section className="flex h-full min-h-0 flex-col rounded-lg border border-divider/20 bg-panel/50 p-2 sm:p-3">
            <Box className="flex h-9 shrink-0 min-w-0 items-center gap-1">
              <QueueMusicIcon fontSize="small" sx={{ color: 'primary.main', flexShrink: 0 }} />
              <Typography variant="subtitle2" noWrap className="min-w-0 truncate">
                播放列表（{queue.length}）
              </Typography>
              <Button
                size="small"
                aria-label="清空列表"
                sx={{ ...clearButtonSx, ml: 'auto' }}
                disabled={queue.length === 0}
                onClick={() => setClearOpen(true)}
              >
                清空
              </Button>
            </Box>
            <div className="min-h-0 min-w-0 flex-1">
              <SongList
                songs={queue}
                showContextMenu={false}
                emptyTitle="播放列表为空"
                emptyDescription="搜索歌曲后加入播放队列，或直接播放一首歌曲"
                onPlay={(_song, index) => usePlayerStore.getState().playQueue(queue, index)}
                onRemove={(index) => usePlayerStore.getState().removeFromQueue(index)}
                onToggleFavorite={(song) => {
                  void usePlaylistStore.getState().toggleFavorite(song);
                }}
              />
            </div>
          </section>
        </div>
      ) : (
        <div className="min-h-0 min-w-0 flex-1 px-3 pb-4 pt-2 sm:px-4">
          {/* 历史播放记录：列表撑满可用空间 */}
          <section className="flex h-full min-h-0 flex-col rounded-lg border border-divider/20 bg-panel/50 p-2 sm:p-3">
            <Box className="flex h-9 shrink-0 min-w-0 items-center gap-1">
              <HistoryIcon fontSize="small" sx={{ color: 'primary.main', flexShrink: 0 }} />
              <Typography variant="subtitle2" noWrap className="min-w-0 truncate">
                历史播放记录（{history.length}）
              </Typography>
              <Button
                size="small"
                aria-label="清空列表"
                sx={{ ...clearButtonSx, ml: 'auto' }}
                disabled={history.length === 0}
                onClick={() => setHistoryClearOpen(true)}
              >
                清空
              </Button>
            </Box>
            <div className="min-h-0 min-w-0 flex-1">
              <SongList
                songs={history}
                emptyTitle="暂无播放记录"
                emptyDescription="播放过的歌曲会记录在这里"
                onPlay={(song) => usePlayerStore.getState().playSolo(song)}
                onRemove={(index) => {
                  const song = history[index];
                  if (song) {
                    void usePlaylistStore.getState().removeHistoryItem(song);
                  }
                }}
              />
            </div>
          </section>
        </div>
      )}

      {/* 清空列表二次确认：停播并清空整个播放列表 */}
      <ConfirmDialog
        open={clearOpen}
        title="清空播放列表"
        message="将清空整个播放列表并停止播放；收藏、歌单与历史播放记录不会受影响。"
        confirmText="确认清空"
        onCancel={() => setClearOpen(false)}
        onConfirm={() => {
          setClearOpen(false);
          usePlayerStore.getState().clearQueue();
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
