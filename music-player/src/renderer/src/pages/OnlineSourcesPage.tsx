import { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, IconButton, Tab, Tabs, TextField, Typography } from '@mui/material';
import SmartDisplayIcon from '@mui/icons-material/SmartDisplay';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import MusicVideoIcon from '@mui/icons-material/MusicVideo';
import LyricsIcon from '@mui/icons-material/Lyrics';
import { useSearchStore } from '../store/searchStore';
import { usePlayerStore } from '../store/playerStore';
import { buildLyricQuerySong, searchLyricCandidates, searchLyricOnline, selectCandidate } from '../hooks/useLyrics';
import { showToast } from '../components/common/ToastHost';
import LyricInputDialog from '../components/sources/LyricInputDialog';
import LyricCandidateDialog from '../components/lyric/LyricCandidateDialog';
import type { LyricCandidate } from '@shared/types/models';
import GlobalSearchPage from './GlobalSearchPage';
import BilibiliSourceView from '../components/sources/BilibiliSourceView';
import DouyinSourceView from '../components/sources/DouyinSourceView';

// REQ-3：移除「网络音源」Tab，保留文件但 UI 不再引用（Q-5）
type OnlineTab = 'search' | 'bilibili' | 'douyin';

const TAB_INDEX: Record<OnlineTab, number> = {
  search: 0, bilibili: 1, douyin: 2,
};
const TAB_KEY = (['search', 'bilibili', 'douyin'] as OnlineTab[]);

/**
 * 在线音乐页：顶部搜索框 + 两个歌词按钮（检索当前歌词 / 按歌名搜歌词）+
 * 「搜索结果 / B站音源 / 抖音音源」三个 Tab（REQ-3 移除网络音源）。
 *
 * REQ-6 检索灵敏性：submit() 只更新 searchStore（version++ + 派发 global-search）；
 * 切 Tab 单一路径——只走 useEffect[searchVersion]，去掉直接 setTab 与 firstVersion 快照，
 * 保证「一次回车/点击即出结果」「同词二次提交也触发」。
 */
export default function OnlineSourcesPage(): JSX.Element {
  const [tab, setTab] = useState<OnlineTab>('search');
  const keyword = useSearchStore((state) => state.keyword);
  const searchVersion = useSearchStore((state) => state.version);
  const current = usePlayerStore((state) => state.current);
  const [draft, setDraft] = useState(keyword);
  const [searchingLyric, setSearchingLyric] = useState(false);
  const [lyricDialogOpen, setLyricDialogOpen] = useState(false);
  const [candidates, setCandidates] = useState<LyricCandidate[]>([]);
  const [candidateDialogOpen, setCandidateDialogOpen] = useState(false);

  useEffect(() => {
    setDraft(keyword);
  }, [keyword]);

  // 单一路径：任何提交（含首次）都切回搜索结果 Tab；不再用 firstVersion 快照吞掉首次提交
  useEffect(() => {
    if (searchVersion > 0) {
      setTab('search');
    }
  }, [searchVersion]);

  const submit = (): void => {
    useSearchStore.getState().submit(draft);
  };

  const clear = (): void => {
    setDraft('');
    useSearchStore.getState().submit('');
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
   * REQ-5：按歌名搜歌词（不依赖当前播放曲）。构造临时 Song 复用 UPGRADE3 三态流：
   * 0 份 Toast / 1 份直接应用 / >1 份弹窗选择。LyricCandidateDialog 传 songDuration=0 避免时长徽标误判。
   * Q-4 裁决：搜到的歌词只展示，不应用到当前曲（P2 本轮不做）。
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
    <div className="flex h-full min-h-0 flex-col">
      <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 2, pt: 2, pb: 1 }}>
        <Typography variant="h6" sx={{ mb: 1 }}>搜索</Typography>
        <Box className="flex items-center gap-2">
          <TextField
            size="small"
            fullWidth
            value={draft}
            placeholder="搜索歌曲 / 歌手 / 专辑 / BV号，回车搜索网络音乐"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                submit();
              }
            }}
            inputProps={{ 'aria-label': '在线音乐搜索' }}
            InputProps={{
              startAdornment: <SearchIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />,
              endAdornment: draft ? (
                <IconButton size="small" onClick={clear} aria-label="清空搜索">
                  <ClearIcon fontSize="small" />
                </IconButton>
              ) : null,
            }}
          />
          <Button
            size="small"
            variant="outlined"
            sx={{ flexShrink: 0 }}
            disabled={searchingLyric || !current}
            title={current ? '检索当前播放歌曲的歌词' : '请先播放一首歌曲'}
            startIcon={searchingLyric ? <CircularProgress size={14} /> : <SearchIcon />}
            onClick={() => void searchCurrentLyric()}
          >
            {searchingLyric ? '检索中…' : '检索当前歌词'}
          </Button>
          <Button
            size="small"
            variant="outlined"
            sx={{ flexShrink: 0 }}
            // 不 disable：无当前播放歌曲时也可按歌名搜歌词（AC-5.1）
            disabled={searchingLyric}
            title="不依赖当前播放歌曲，直接输入歌名检索歌词"
            startIcon={<LyricsIcon />}
            onClick={() => setLyricDialogOpen(true)}
          >
            按歌名搜歌词
          </Button>
        </Box>
        <Tabs
          value={TAB_INDEX[tab]}
          onChange={(_event, value: number) => setTab(TAB_KEY[value])}
          textColor="primary"
          indicatorColor="primary"
          variant="scrollable"
          scrollButtons="auto"
          sx={{ mt: 1 }}
        >
          <Tab icon={<SearchIcon fontSize="small" />} iconPosition="start" label="搜索结果" />
          <Tab icon={<SmartDisplayIcon fontSize="small" />} iconPosition="start" label="B站音源" />
          <Tab icon={<MusicVideoIcon fontSize="small" />} iconPosition="start" label="抖音音源" />
        </Tabs>
      </Box>
      <div className="min-h-0 flex-1">
        {tab === 'search' ? <GlobalSearchPage /> : null}
        {tab === 'bilibili' ? <BilibiliSourceView /> : null}
        {tab === 'douyin' ? <DouyinSourceView /> : null}
      </div>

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
