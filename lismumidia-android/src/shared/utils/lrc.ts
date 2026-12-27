import type { Lyric, LyricLine } from '../types/models';

/**
 * 纯函数 LRC 解析器：主进程歌词服务与渲染层歌词工具共用同一实现，
 * 避免两处逻辑漂移。支持 [mm:ss.xx]、[mm:ss:xx] 与 `offset:` 元数据。
 */
export function parseLrc(source: string): Omit<Lyric, 'songId'> {
  const lines: LyricLine[] = [];
  let offsetMs = 0;
  const timeTag = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  source.split(/\r?\n/).forEach((rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      return;
    }
    const offsetMatch = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(trimmed);
    if (offsetMatch) {
      offsetMs = Number(offsetMatch[1]);
      return;
    }
    if (/^\[(ar|ti|al|by|tool|length|re|ve):/i.test(trimmed)) {
      return;
    }

    timeTag.lastIndex = 0;
    const stamps: number[] = [];
    let match: RegExpExecArray | null = null;
    while ((match = timeTag.exec(trimmed)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fractionText = match[3] ?? '0';
      const fraction = Number(fractionText) / Math.pow(10, fractionText.length);
      stamps.push(minutes * 60 + seconds + fraction);
    }
    if (stamps.length === 0) {
      return;
    }

    const text = trimmed.replace(timeTag, '').trim();
    stamps.forEach((time) => {
      lines.push({ time, text });
    });
  });

  lines.sort((a, b) => a.time - b.time);
  // 合并同一时间戳的空行与重复行，避免逐句高亮抖动
  const merged: LyricLine[] = [];
  lines.forEach((line) => {
    const previous = merged[merged.length - 1];
    if (previous && Math.abs(previous.time - line.time) < 0.001) {
      if (!previous.text) {
        previous.text = line.text;
      }
      return;
    }
    merged.push({ ...line });
  });

  return { lines: merged, offsetMs, source: merged.length > 0 ? 'online' : 'none' };
}

/**
 * 二分查找当前歌词行索引：返回时间 <= 播放时间的最后一行。
 * offsetMs 为正表示歌词整体提前出现（目标时间 = 播放时间 + offsetMs/1000）。
 * 首行尚未到达时返回 -1；调用方若要「始终有高亮行」，请使用 getActiveLyricIndex。
 */
export function findLyricIndex(
  lines: LyricLine[],
  time: number,
  offsetMs = 0,
): number {
  if (lines.length === 0 || !Number.isFinite(time)) {
    return -1;
  }
  const target = time + offsetMs / 1000;
  let left = 0;
  let right = lines.length - 1;
  let answer = -1;
  while (left <= right) {
    const mid = (left + right) >> 1;
    if (lines[mid].time <= target) {
      answer = mid;
      left = mid + 1;
    } else {
      right = mid - 1;
    }
  }
  return answer;
}

/**
 * 渲染用高亮索引：歌词非空时即使处于前奏（首行时间之前）也高亮第一行，
 * 避免「歌词已显示但整段无高亮」的观感。空歌词仍返回 -1。
 */
export function getActiveLyricIndex(
  lines: LyricLine[],
  time: number,
  offsetMs = 0,
): number {
  if (lines.length === 0) {
    return -1;
  }
  const index = findLyricIndex(lines, time, offsetMs);
  return index < 0 ? 0 : index;
}
