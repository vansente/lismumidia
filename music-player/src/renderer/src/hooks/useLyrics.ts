import { useEffect } from 'react';
import type { Lyric, LyricCandidate, Song } from '@shared/types/models';
import { decideCandidateAction } from '@shared/utils/lyricCandidates';
import { api } from '../api';
import { usePlayerStore } from '../store/playerStore';
import { useLyricStore } from '../store/lyricStore';

/**
 * 用户主动联网检索歌词：忽略缓存按歌曲名/歌手检索并写入缓存。
 * 返回是否找到歌词，供 UI 提示。
 * Q-4：失败时只返回 false，不调用 setLyric —— 旧歌词与缓存完整保留；
 * 首页常驻按钮与在线音乐页按钮共用本实现，不复制检索逻辑、不新增 IPC。
 *
 * 注意：本函数只负责「歌词数据」，不写 currentIndex。
 * 高亮索引的唯一权威入口是 useAudioPlayer.pushLyricState（以 audio.currentTime 为准），
 * 它对 lyricStore.lyric 的变化做订阅并强制重算，因此这里写入新歌词后高亮会自动跟上。
 */
export async function searchLyricOnline(song: Song): Promise<boolean> {
  try {
    const result = await api.lyric.search(song);
    const found = result.lines.length > 0;
    if (found) {
      useLyricStore.getState().setLyric(result);
    }
    return found;
  } catch {
    return false;
  }
}

/**
 * REQ-5：构造「按歌名搜歌词」的临时 Song（不依赖当前播放曲）。
 * id 用归一化歌名前缀，避免与真实播放曲身份键冲突；缓存按临时 songId 双写，互不污染。
 * 歌手选填，其余字段为空；sourceId='lyric-query' 仅用于路由，不对应真实音源插件。
 */
export function buildLyricQuerySong(title: string, artist = ''): Song {
  const normalized = title.trim().toLowerCase().replace(/\s+/g, '');
  return {
    id: `lyric-query:${normalized}`,
    title: title.trim(),
    artist: artist.trim(),
    album: '',
    duration: 0,
    source: 'network',
    sourceId: 'lyric-query',
    addedAt: Date.now(),
  };
}

/** 候选检索结果：action 三态（none/apply/choose），choose 时携带候选供弹窗渲染 */
export interface LyricCandidateSearchResult {
  action: 'none' | 'apply' | 'choose';
  candidates: LyricCandidate[];
}

/**
 * 手动「重新检索歌词」候选流（Q-1）：
 * 0 份 → action='none'；1 份 → 直接 select 应用 → action='apply'；>1 份 → action='choose' 交给弹窗。
 * 三态判定统一走 decideCandidateAction，禁止在 UI 内散落 if(count)。
 * 本函数只写歌词数据，不写 currentIndex；高亮由 useAudioPlayer 对 lyric 变化订阅自动重算。
 */
export async function searchLyricCandidates(song: Song): Promise<LyricCandidateSearchResult> {
  const candidates = await api.lyric.searchCandidates(song);
  const action = decideCandidateAction(candidates.length);
  if (action === 'apply') {
    const result = await selectCandidate(song, candidates[0].id);
    useLyricStore.getState().setLyric(result);
  }
  return { action, candidates };
}

/** 选中候选 → 主进程重建并缓存 Lyric → 写入歌词 store（弹窗选择 / 单候选直接应用共用） */
export async function selectCandidate(song: Song, candidateId: string): Promise<Lyric> {
  const result = await api.lyric.select(song, candidateId);
  useLyricStore.getState().setLyric(result);
  return result;
}

/** 歌词拉取：本地 lrc → 在线 → 缓存，由主进程 LyricService 完成 */
export function useLyrics(): void {
  const songId = usePlayerStore((state) => state.current?.id ?? null);

  useEffect(() => {
    const store = useLyricStore.getState();
    if (!songId) {
      store.setLyric({ songId: '', lines: [], offsetMs: 0, source: 'none' });
      return;
    }
    const song = usePlayerStore.getState().current;
    if (!song) {
      return;
    }
    let cancelled = false;
    api.lyric.get(song).then((result: Lyric) => {
      if (!cancelled) {
        useLyricStore.getState().setLyric(result);
      }
    }).catch(() => {
      if (!cancelled) {
        useLyricStore.getState().setLyric({ songId, lines: [], offsetMs: 0, source: 'none' });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [songId]);
}
