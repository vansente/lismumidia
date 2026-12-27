import { useState } from 'react';
import { Box, Button, CircularProgress, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import LyricsIcon from '@mui/icons-material/Lyrics';
import ShuffleIcon from '@mui/icons-material/Shuffle';
import { usePlayerStore } from '../store/playerStore';
import { api } from '../api';
import type { Song } from '@shared/types/models';
import { buildLyricQuerySong, searchLyricCandidates, searchLyricOnline, selectCandidate } from '../hooks/useLyrics';
import { showToast } from '../components/common/ToastHost';
import LyricInputDialog from '../components/sources/LyricInputDialog';
import LyricCandidateDialog from '../components/lyric/LyricCandidateDialog';
import type { LyricCandidate } from '@shared/types/models';
import BilibiliSourceView from '../components/sources/BilibiliSourceView';

/**
 * 在线音乐页：B 站音乐检索 + 歌词检索，并提供「随机听」入口。
 * 随机听聚合 B 站与已启用的 MusicFree 插件搜索结果，洗牌后随机播放。
 */
export default function OnlineSourcesPage(): JSX.Element {
  const current = usePlayerStore((state) => state.current);
  const [searchingLyric, setSearchingLyric] = useState(false);
  const [lyricDialogOpen, setLyricDialogOpen] = useState(false);
  const [candidates, setCandidates] = useState<LyricCandidate[]>([]);
  const [candidateDialogOpen, setCandidateDialogOpen] = useState(false);
  const [shuffling, setShuffling] = useState(false);

  /**
   * 随机听：不想听自己收藏时，一键从在线音源随机发现歌曲。
   * 用一组热门关键词并行搜索 B站 + MusicFree 插件（按用户选择的曲源范围，
   * 不含抖音），合并去重后 Fisher-Yates 洗牌，从随机一首开始按洗牌顺序播放。
   */
  const startShuffle = async (): Promise<void> => {
    if (shuffling) {
      return;
    }
    setShuffling(true);
    try {
      const keywords = ['热门音乐', '流行歌曲', '经典老歌', '华语音乐', '轻音乐', '电子音乐'];
      const sourceIds = ['bilibili', 'musicfree'];
      const settled = await Promise.allSettled(
        keywords.flatMap((kw) => sourceIds.map((sourceId) => api.source.search(kw, sourceId))),
      );
      const pool: Song[] = [];
      const seen = new Set<string>();
      settled.forEach((outcome) => {
        if (outcome.status !== 'fulfilled') {
          return;
        }
        for (const song of outcome.value) {
          if (!seen.has(song.id)) {
            seen.add(song.id);
            pool.push(song);
          }
        }
      });
      if (pool.length === 0) {
        showToast('未获取到可随机播放的歌曲，请稍后重试或在设置中启用更多音源', 'warning');
        return;
      }
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = temp;
      }
      const startIndex = Math.floor(Math.random() * shuffled.length);
      usePlayerStore.getState().playQueue(shuffled, startIndex);
      showToast(`开始随机听：共 ${shuffled.length} 首，当前播放「${shuffled[startIndex].title}」`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '随机听启动失败，请稍后重试');
    } finally {
      setShuffling(false);
    }
  };

  /** 对当前播放歌曲检索歌词：与首页 LyricView 共用 searchLyricOnline 链路 */
  const searchCurrentLyric = async (): Promise<void> => {
    const currentSong = usePlayerStore.getState().current;
    if (!currentSong) {
      showToast('请先播放一首歌曲');
      return;
    }
    setSearchingLyric(true);
    try {
      const found = await searchLyricOnline(currentSong);
      showToast(found ? '已联网检索到歌词并缓存' : '未检索到歌词，请稍后重试', found ? 'success' : 'info');
    } finally {
      setSearchingLyric(false);
    }
  };

  /**
   * 按歌名搜歌词（不依赖当前播放曲）：复用三态流——
   * 0 份 Toast / 1 份直接应用 / >1 份弹窗选择；传 songDuration=0 避免时长徽标误判。
   */
  const searchByTitle = async (title: string, artist: string): Promise<void> => {
    setLyricDialogOpen(false);
    setSearchingLyric(true);
    try {
      const tempSong = buildLyricQuerySong(title, artist);
      const result = await searchLyricCandidates(tempSong);
      if (result.action === 'none') {
        showToast('未检索到歌词，请换个歌名或补充歌手后重试', 'info');
        return;
      }
      if (result.action === 'choose') {
        setCandidates(result.candidates);
        setCandidateDialogOpen(true);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '歌词检索失败，请稍后重试');
    } finally {
      setSearchingLyric(false);
    }
  };

  const chooseCandidate = (candidate: LyricCandidate): void => {
    const title = candidate.title || '歌词';
    const tempSong = buildLyricQuerySong(title, candidate.artist);
    void selectCandidate(tempSong, candidate.id).then(() => {
      showToast('歌词已加载', 'success');
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '歌词加载失败');
    });
    setCandidateDialogOpen(false);
  };

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
      <Box
        className="shrink-0 border-b border-divider/20"
        sx={{ px: { xs: 1.5, sm: 2 }, pt: { xs: 1.5, sm: 2 }, pb: 1, minWidth: 0 }}
      >
        <Box className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <Typography variant="h6" noWrap sx={{ fontSize: { xs: '1.05rem', sm: '1.25rem' } }}>在线音乐</Typography>
          <Typography variant="caption" className="min-w-0 truncate text-muted">仅显示 B 站音乐</Typography>
        </Box>
        <Box className="mt-2 flex w-full gap-2">
          <Button
            size="small"
            variant="contained"
            aria-label="随机听"
            sx={{ flex: 1, minWidth: 0, px: { xs: 0.5, sm: 2 }, whiteSpace: 'nowrap' }}
            disabled={shuffling}
            title="不想听收藏时，一键从在线音源随机发现并播放歌曲"
            startIcon={shuffling ? <CircularProgress size={14} /> : <ShuffleIcon fontSize="small" />}
            onClick={() => void startShuffle()}
          >
            {shuffling ? '随机中…' : '随机听'}
          </Button>
          <Button
            size="small"
            variant="outlined"
            aria-label="检索当前歌词"
            sx={{ flex: 1, minWidth: 0, px: { xs: 0.5, sm: 2 }, whiteSpace: 'nowrap' }}
            disabled={searchingLyric || !current}
            title={current ? '检索当前播放歌曲的歌词' : '请先播放一首歌曲'}
            startIcon={searchingLyric ? <CircularProgress size={14} /> : <SearchIcon fontSize="small" />}
            onClick={() => void searchCurrentLyric()}
          >
            {searchingLyric ? '检索中…' : '检索当前歌词'}
          </Button>
          <Button
            size="small"
            variant="outlined"
            aria-label="按歌名搜歌词"
            sx={{ flex: 1, minWidth: 0, px: { xs: 0.5, sm: 2 }, whiteSpace: 'nowrap' }}
            // 不 disable：无当前播放歌曲时也可按歌名搜歌词
            disabled={searchingLyric}
            title="不依赖当前播放歌曲，直接输入歌名检索歌词"
            startIcon={<LyricsIcon fontSize="small" />}
            onClick={() => setLyricDialogOpen(true)}
          >
            按歌名搜歌词
          </Button>
        </Box>
      </Box>
      <div className="min-h-0 min-w-0 flex-1"><BilibiliSourceView /></div>

      <LyricInputDialog
        open={lyricDialogOpen}
        loading={searchingLyric}
        onClose={() => setLyricDialogOpen(false)}
        onSubmit={(title, artist) => void searchByTitle(title, artist)}
      />
      <LyricCandidateDialog
        open={candidateDialogOpen}
        candidates={candidates}
        songDuration={0}
        onClose={() => setCandidateDialogOpen(false)}
        onSelect={chooseCandidate}
      />
    </div>
  );
}
