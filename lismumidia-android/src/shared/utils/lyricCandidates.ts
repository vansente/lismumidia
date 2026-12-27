import type { LyricCandidate, Song } from '../types/models';
import { parseLrc } from './lrc';

/** 网易云候选输入（search 结果完整元数据 + 已取回的 lrc 文本） */
export interface NeteaseCandidateInput {
  id: number;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  lrcText: string;
}

/** LRCLIB 候选输入（/api/search 结果：trackName/artistName/duration + 歌词文本） */
export interface LrclibCandidateInput {
  trackName: string;
  artistName: string;
  duration: number;
  text: string;
}

/** 候选键/文本统一归一化：小写去首尾空白 */
function normalizeKey(value: string): string {
  return (value ?? '').trim().toLowerCase();
}

/** 纯文本（无时间戳）转单行 LRC，使 parseLrc 能统一解析；已含时间戳则原样返回 */
function ensureTimedText(text: string): string {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    return '';
  }
  if (/\[\d{1,3}:\d{2}/.test(trimmed)) {
    return trimmed;
  }
  return `[00:00.00]${trimmed.replace(/\r?\n/g, ' ')}`;
}

/** 网易云搜索候选 → LyricCandidate；无可用歌词行返回 null */
export function toNeteaseCandidate(input: NeteaseCandidateInput): LyricCandidate | null {
  const parsed = parseLrc(ensureTimedText(input.lrcText));
  if (parsed.lines.length === 0) {
    return null;
  }
  return {
    id: `netease:${input.id}`,
    title: (input.title ?? '').trim(),
    artist: (input.artist ?? '').trim(),
    album: (input.album ?? '').trim(),
    duration: Math.max(0, Math.round((input.durationMs ?? 0) / 1000)),
    source: 'netease',
    lines: parsed.lines,
    offsetMs: parsed.offsetMs,
  };
}

/** LRCLIB 搜索候选 → LyricCandidate；无可用歌词行返回 null */
export function toLrclibCandidate(input: LrclibCandidateInput): LyricCandidate | null {
  const parsed = parseLrc(ensureTimedText(input.text));
  if (parsed.lines.length === 0) {
    return null;
  }
  const trackName = (input.trackName ?? '').trim();
  const artistName = (input.artistName ?? '').trim();
  return {
    id: `lrclib:${normalizeKey(trackName)}|${normalizeKey(artistName)}`,
    title: trackName,
    artist: artistName,
    album: '',
    duration: Math.max(0, Math.round(input.duration ?? 0)),
    source: 'lrclib',
    lines: parsed.lines,
    offsetMs: parsed.offsetMs,
  };
}

/**
 * 合并网易云与 LRCLIB 候选：按稳定候选键去重（网易云按 id、LRCLIB 按 trackName|artistName），
 * 保持网易云在前、LRCLIB 在后的顺序，并截断到 limit（默认 8）。
 */
export function mergeCandidates(
  netease: LyricCandidate[],
  lrclib: LyricCandidate[],
  limit = 8,
): LyricCandidate[] {
  const merged: LyricCandidate[] = [];
  const seen = new Set<string>();
  for (const candidate of [...netease, ...lrclib]) {
    if (!candidate || seen.has(candidate.id)) {
      continue;
    }
    seen.add(candidate.id);
    merged.push(candidate);
    if (merged.length >= limit) {
      break;
    }
  }
  return merged;
}

/** 两首歌曲时长差是否在容差内（双方时长都 > 0 才可比较，默认阈值 5s） */
export function isDurationClose(a: number, b: number, tolerance = 5): boolean {
  return a > 0 && b > 0 && Math.abs(a - b) <= tolerance;
}

/** 歌手名匹配度：完全一致 2 分、互相包含 1 分、无匹配 0 分（小写去空白归一） */
function artistMatchLevel(songArtist: string, candidateArtist: string): number {
  const left = normalizeKey(songArtist);
  const right = normalizeKey(candidateArtist);
  if (!left || !right) {
    return 0;
  }
  if (left === right) {
    return 2;
  }
  if (left.includes(right) || right.includes(left)) {
    return 1;
  }
  return 0;
}

/** 时长接近度评分：双方都 > 0 且差 ≤5s 时给正向分，越接近分越高；不可比时 0 分 */
function durationScore(songDuration: number, candidateDuration: number): number {
  if (songDuration <= 0 || candidateDuration <= 0) {
    return 0;
  }
  const distance = Math.abs(songDuration - candidateDuration);
  if (distance <= 5) {
    // 接近时映射到 [995, 1000]，差距越小分越高
    return 1000 - distance;
  }
  return 0;
}

/**
 * 候选排序（REQ-5）：按「歌手名匹配度 + 时长接近度」降序。
 * 歌手匹配占主导（每级相差 1000 分），同级别内时长接近（≤5s）者靠前、越接近越靠前。
 * 使用稳定排序，得分相同时保持原顺序（网易云在前、LRCLIB 在后）。
 */
export function rankLyricCandidates(candidates: LyricCandidate[], song: Song): LyricCandidate[] {
  const songArtist = song?.artist ?? '';
  const songDuration = Number.isFinite(song?.duration) ? (song.duration as number) : 0;
  return [...candidates].sort((a, b) => {
    const scoreA = artistMatchLevel(songArtist, a.artist) * 1000 + durationScore(songDuration, a.duration);
    const scoreB = artistMatchLevel(songArtist, b.artist) * 1000 + durationScore(songDuration, b.duration);
    return scoreB - scoreA;
  });
}

/** 候选三态判定：0=none（提示无结果）、1=apply（直接应用）、>1=choose（弹窗选择） */
export function decideCandidateAction(count: number): 'none' | 'apply' | 'choose' {
  if (!Number.isFinite(count) || count <= 0) {
    return 'none';
  }
  if (count === 1) {
    return 'apply';
  }
  return 'choose';
}
