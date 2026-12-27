import { useEffect, useState } from 'react';
import { Box, Button, Chip, CircularProgress, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import WhatshotIcon from '@mui/icons-material/Whatshot';
import RefreshIcon from '@mui/icons-material/Refresh';
import ShuffleIcon from '@mui/icons-material/Shuffle';
import { RANKING_SOURCE_CONFIG, type RecommendSection } from '@shared/config/rankings';
import { api } from '../api';
import { usePlayerStore } from '../store/playerStore';
import { showToast } from '../components/common/ToastHost';
import { RECOMMEND_SECTIONS, recommendSearchQuery, type RecommendTrack } from '../utils/recommendData';

/**
 * 推荐音乐（默认首页）：热门金曲榜 / 新歌榜 / 怀旧专区 / 热门歌单分享。
 * 四板块真实榜单由主进程抓取并经 IPC 回传，失败在主进程按板块回退预置数据；
 * 曲目只存歌名+歌手，点击后仍走原聚合搜索 → resolve → 单曲播放链路。
 * 顶部独立「抖音热门随机播放」按钮不改 playerStore.mode。
 */
export default function RecommendPage(): JSX.Element {
  const [sections, setSections] = useState<RecommendSection[]>(RECOMMEND_SECTIONS);
  const [searchingId, setSearchingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [douyinLoading, setDouyinLoading] = useState(false);

  // 首次进入拉一次；30 分钟缓存由主进程维护，页面切换回来不会重复联网
  useEffect(() => {
    let cancelled = false;
    api.recommend.getRankings().then((result) => {
      if (!cancelled && result?.length) {
        setSections(result);
      }
    }).catch(() => {
      // 主进程已按板块回退；这里仅兜底保留预置数据，不弹错
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const playRecommended = async (item: RecommendTrack): Promise<void> => {
    setSearchingId(item.id);
    try {
      const query = recommendSearchQuery(item);
      const results = await api.source.search(query);
      if (!results || results.length === 0) {
        showToast(`未检索到「${item.title}」的播放资源，请稍后重试`);
        return;
      }
      // 优先取与检索歌名最贴近的结果（搜索已按相关度排序，取首个）
      const song = results[0];
      const remoteUrl = await api.source.resolve(song);
      // 只播放检索到的这一首，不把其余搜索结果塞进队列
      usePlayerStore.getState().play({ ...song, remoteUrl }, [song]);
      showToast(`正在播放：${song.title}`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '检索资源失败，请稍后重试');
    } finally {
      setSearchingId(null);
    }
  };

  /** P2：强制刷新榜单（清主进程缓存并立即重拉） */
  const refreshRankings = async (): Promise<void> => {
    setRefreshing(true);
    try {
      const result = await api.recommend.getRankings({ force: true });
      if (result?.length) {
        setSections(result);
      }
      showToast('榜单已刷新', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '榜单刷新失败，请稍后重试');
    } finally {
      setRefreshing(false);
    }
  };

  /** 抖音热门随机播放：池子在主进程成池+洗牌，这里只 playQueue，不改 mode */
  const playDouyinHot = async (): Promise<void> => {
    setDouyinLoading(true);
    try {
      const pool = await api.recommend.getDouyinHot();
      if (!pool || pool.length === 0) {
        showToast('暂未获取到抖音热门歌曲，请稍后重试');
        return;
      }
      usePlayerStore.getState().playQueue(pool, 0);
      showToast(`已随机播放 ${pool.length} 首抖音热门歌曲`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '抖音热歌检索失败，请稍后重试');
    } finally {
      setDouyinLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <Box className="flex shrink-0 items-center gap-2 px-4 py-3">
        <WhatshotIcon sx={{ color: 'primary.main' }} />
        <Typography variant="h6">推荐音乐</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', ml: 1 }}>
          真实榜单驱动，点击自动检索可播放资源
        </Typography>
        <Box className="ml-auto flex items-center gap-1">
          <Button
            size="small"
            startIcon={refreshing ? <CircularProgress size={14} /> : <RefreshIcon />}
            disabled={refreshing}
            onClick={() => void refreshRankings()}
          >
            {refreshing ? '刷新中…' : '刷新榜单'}
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={douyinLoading ? <CircularProgress size={14} color="inherit" /> : <ShuffleIcon />}
            disabled={douyinLoading}
            onClick={() => void playDouyinHot()}
          >
            {douyinLoading ? '检索中…' : '抖音热门随机播放'}
          </Button>
        </Box>
      </Box>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 px-4 pb-4 xl:grid-cols-2">
        {sections.map((section) => (
          <Box key={section.id} className="flex min-h-0 flex-col rounded-lg border border-divider/20 bg-panel/40 p-3">
            <Box className="mb-2 flex items-center justify-between">
              <Typography variant="subtitle1">{section.title}</Typography>
              <Chip size="small" label={`${section.tracks.length} 首`} />
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', mb: 1 }}>
              {section.description}
              {section.source
                ? ` · 来源：${section.source === 'preset' ? '预置数据' : (RANKING_SOURCE_CONFIG[section.id]?.label ?? section.source)}`
                : ''}
            </Typography>
            <List dense className="min-h-0 flex-1 overflow-auto">
              {section.tracks.map((item, index) => (
                <ListItemButton
                  key={item.id}
                  divider
                  onClick={() => void playRecommended(item)}
                  disabled={searchingId !== null}
                >
                  <Typography variant="body2" sx={{ width: 28, color: 'text.secondary', textAlign: 'center' }}>
                    {index + 1}
                  </Typography>
                  <ListItemText primary={item.title} secondary={item.artist} />
                  {searchingId === item.id ? (
                    <CircularProgress size={18} />
                  ) : (
                    <Button size="small" startIcon={<PlayArrowIcon />} onClick={(e) => { e.stopPropagation(); void playRecommended(item); }}>
                      播放
                    </Button>
                  )}
                </ListItemButton>
              ))}
            </List>
          </Box>
        ))}
      </div>
    </div>
  );
}
