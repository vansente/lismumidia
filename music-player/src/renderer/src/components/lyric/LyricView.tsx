import { useLayoutEffect, useRef, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import type { LyricCandidate, LyricLine } from '@shared/types/models';
import { useLyricStore } from '../../store/lyricStore';
import { usePlayerStore } from '../../store/playerStore';
import { searchLyricCandidates, selectCandidate } from '../../hooks/useLyrics';
import { showToast } from '../common/ToastHost';
import EmptyState from '../common/EmptyState';
import LyricCandidateDialog from './LyricCandidateDialog';

export interface LyricViewProps {
  /** 桌面歌词窗使用更大的行距与字号；形态保持不变，不显示检索按钮 */
  desktop?: boolean;
  /** 桌面歌词窗由主进程推送数据，直接传入，避免依赖歌词窗本地 store */
  lines?: LyricLine[];
  currentIndex?: number;
}

/**
 * 计算使当前行居中的 scrollTop（纯函数，便于单测）。
 * 历史实现用列表自身位移，其中 40% 相对「整份歌词列表」高度而非可视区，
 * 长歌词时把高亮行推到可视区之外——这正是「歌词有文本但没有任何高亮」的根因。
 */
export function computeLyricScrollTop(
  lineOffsetTop: number,
  lineHeight: number,
  viewportHeight: number,
): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return 0;
  }
  const height = Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 0;
  const top = Number.isFinite(lineOffsetTop) ? lineOffsetTop : 0;
  return Math.max(0, top - (viewportHeight - height) / 2);
}

/** 内嵌歌词视图 / 桌面歌词窗：整行高亮 + 自动滚动保持当前行居中 */
export default function LyricView({ desktop = false, lines: externalLines, currentIndex: externalIndex }: LyricViewProps): JSX.Element {
  const lyric = useLyricStore((state) => state.lyric);
  const storeIndex = useLyricStore((state) => state.currentIndex);
  const lines = externalLines ?? lyric?.lines ?? [];
  const rawIndex = externalIndex ?? storeIndex;
  // 前奏/推送尚未到达、索引越界或非有限值时优先高亮第一行，保证「有歌词就有一行高亮」
  const currentIndex = Number.isFinite(rawIndex) && rawIndex >= 0 && rawIndex < lines.length
    ? rawIndex
    : (lines.length > 0 ? 0 : -1);
  const lineHeight = desktop ? 52 : 38;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLParagraphElement | null>(null);
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<LyricCandidate[]>([]);
  const [candidateOpen, setCandidateOpen] = useState(false);
  const sourceLabel = lyric?.source === 'local' ? '本地 .lrc'
    : lyric?.source === 'online' ? '在线'
      : lyric?.source === 'none' ? '未找到'
        : '';

  /**
   * 当前行变化时滚动容器（而非位移整份列表），使高亮行始终处于可视区中间。
   * 上下各留 50% 高度的占位，使首行/末行也能真正居中。
   */
  useLayoutEffect(() => {
    const container = scrollRef.current;
    const active = activeRef.current;
    if (!container || !active || currentIndex < 0) {
      return;
    }
    const height = active.offsetHeight || lineHeight;
    container.scrollTop = computeLyricScrollTop(active.offsetTop, height, container.clientHeight);
  }, [currentIndex, lines, lineHeight]);

  const onSearch = async (): Promise<void> => {
    const song = usePlayerStore.getState().current;
    if (!song) {
      showToast('请先选择一首歌曲');
      return;
    }
    setSearching(true);
    try {
      // 手动检索走候选流：0 提示 / 1 直接应用 / >1 弹候选弹窗（忽略缓存）
      const result = await searchLyricCandidates(song);
      if (result.action === 'none') {
        showToast('未检索到歌词，请稍后重试', 'info');
      } else if (result.action === 'apply') {
        showToast('已联网检索到歌词并缓存', 'success');
      } else {
        setCandidates(result.candidates);
        setCandidateOpen(true);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '检索歌词失败，请稍后重试', 'info');
    } finally {
      setSearching(false);
    }
  };

  const onSelectCandidate = async (candidate: LyricCandidate): Promise<void> => {
    const song = usePlayerStore.getState().current;
    if (!song) {
      return;
    }
    setCandidateOpen(false);
    try {
      await selectCandidate(song, candidate.id);
      showToast('已应用所选歌词并缓存', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '应用歌词失败，请稍后重试', 'info');
    }
  };

  /** 检索按钮常驻：无歌词「联网检索歌词」、有歌词「重新检索歌词」；桌面窗不显示 */
  const header = desktop ? null : (
    <Box className="flex shrink-0 items-center justify-between gap-2 px-3 pt-1">
      <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: 11 }}>
        {sourceLabel ? `来源：${sourceLabel}` : '歌词'}
      </Typography>
      <Button
        size="small"
        variant="outlined"
        disabled={searching}
        startIcon={<SearchIcon />}
        onClick={() => void onSearch()}
      >
        {searching ? '检索中…' : (lines.length > 0 ? '重新检索歌词' : '联网检索歌词')}
      </Button>
    </Box>
  );

  const candidateDialog = (
    <LyricCandidateDialog
      open={candidateOpen}
      candidates={candidates}
      songDuration={usePlayerStore.getState().current?.duration ?? 0}
      onClose={() => setCandidateOpen(false)}
      onSelect={(candidate) => void onSelectCandidate(candidate)}
    />
  );

  if (lines.length === 0) {
    return (
      <div className="flex h-full w-full flex-col">
        {header}
        {candidateDialog}
        <EmptyState title="暂无歌词" description="支持同名 .lrc 本地歌词与在线歌词检索" />
      </div>
    );
  }

  return (
    <Box className="flex h-full min-h-0 flex-col">
      {header}
      {candidateDialog}
      <Box
        ref={scrollRef}
        data-testid="lyric-scroll-container"
        className="relative min-h-0 flex-1 overflow-y-auto"
        sx={{ scrollBehavior: 'smooth', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}
      >
        {/* 首尾占位：让第一行与最后一行也能滚动到视觉中心 */}
        <Box aria-hidden="true" sx={{ height: '50%', flexShrink: 0 }} />
        {lines.map((line, index) => {
          const active = index === currentIndex;
          return (
            <Typography
              key={`${line.time}-${index}`}
              ref={active ? activeRef : undefined}
              component="p"
              data-testid="lyric-line"
              data-index={index}
              data-lyric-active={active ? 'true' : 'false'}
              className="text-center"
              sx={{
                height: lineHeight,
                lineHeight: `${lineHeight}px`,
                fontSize: desktop ? 'var(--lyric-font-size, 24px)' : 14,
                color: active
                  ? (desktop ? 'var(--lyric-active-color, rgb(var(--app-accent)))' : 'rgb(var(--app-accent))')
                  : (desktop ? 'var(--lyric-color, #ffffff)' : 'rgb(var(--app-text))'),
                opacity: active ? 1 : 0.42,
                fontWeight: active ? 700 : 400,
                transition: 'color 200ms ease, opacity 200ms ease, font-weight 200ms ease',
                px: 2,
              }}
            >
              {line.text || '♪'}
            </Typography>
          );
        })}
        <Box aria-hidden="true" sx={{ height: '50%', flexShrink: 0 }} />
      </Box>
    </Box>
  );
}
