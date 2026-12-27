import { describe, expect, it } from 'vitest';
import { parseLrc } from '../utils/lrcParser';
import { findLyricIndex } from '../utils/lrcParser';

describe('LRC 解析器', () => {
  it('解析标准时间轴并排序', () => {
    const result = parseLrc('[ti:示例]\n[00:02.50]第二句\n[00:00.00]第一句\n[00:05.125]第三句');
    expect(result.lines).toHaveLength(3);
    expect(result.lines[0]).toEqual({ time: 0, text: '第一句' });
    expect(result.lines[1].time).toBeCloseTo(2.5, 3);
    expect(result.lines[2].time).toBeCloseTo(5.125, 3);
  });

  it('识别 offset 元数据', () => {
    const result = parseLrc('[offset:500]\n[00:01.00]歌词');
    expect(result.offsetMs).toBe(500);
    expect(result.lines[0].text).toBe('歌词');
  });

  it('支持同一时间戳多段歌词', () => {
    const result = parseLrc('[00:01.00][00:03.00]重复的歌词');
    expect(result.lines.map((line) => line.time)).toEqual([1, 3]);
  });

  it('二分查找当前歌词行', () => {
    const lines = [
      { time: 0, text: 'a' },
      { time: 1.5, text: 'b' },
      { time: 3, text: 'c' },
    ];
    expect(findLyricIndex(lines, 0)).toBe(0);
    expect(findLyricIndex(lines, 2)).toBe(1);
    expect(findLyricIndex(lines, 10)).toBe(2);
    expect(findLyricIndex([], 1)).toBe(-1);
  });
});
