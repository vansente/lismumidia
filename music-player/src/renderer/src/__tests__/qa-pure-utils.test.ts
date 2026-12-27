import { describe, expect, it } from 'vitest';
import { parseLrc, findLyricIndex } from '../utils/lrcParser';
import { formatTime, formatBitrate, formatSize, formatDate } from '../utils/format';

/** QA 独立补充：LRC 解析边缘路径 */
describe('QA - LRC 解析边缘路径', () => {
  it('毫秒两位/三位精度均可解析', () => {
    const result = parseLrc('[00:01.5]两位\n[00:02.125]三位');
    expect(result.lines[0].time).toBeCloseTo(1.5, 3);
    expect(result.lines[1].time).toBeCloseTo(2.125, 3);
  });

  it('冒号分隔毫秒 [mm:ss:xx] 亦可解析', () => {
    const result = parseLrc('[00:03:50]冒号毫秒');
    expect(result.lines[0].time).toBeCloseTo(3.5, 3);
  });

  it('乱序时间轴自动排序', () => {
    const result = parseLrc('[00:05.00]三\n[00:00.00]一\n[00:02.00]二');
    expect(result.lines.map((l) => l.text)).toEqual(['一', '二', '三']);
  });

  it('空歌词 / 仅元数据 → source=none 且 lines 为空', () => {
    const result = parseLrc('[ti:标题]\n[ar:歌手]\n[offset:0]\n\n');
    expect(result.lines).toHaveLength(0);
    expect(result.source).toBe('none');
  });

  it('无时间标签的普通文本行被忽略', () => {
    const result = parseLrc('这是普通文本\n[00:01.00]有效歌词\nanother line');
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].text).toBe('有效歌词');
  });

  it('负 offset 被正确解析', () => {
    const result = parseLrc('[offset:-300]\n[00:01.00]歌词');
    expect(result.offsetMs).toBe(-300);
  });

  it('超过一分钟的分钟位解析正确', () => {
    const result = parseLrc('[01:02.00]一分零二秒');
    expect(result.lines[0].time).toBeCloseTo(62, 3);
  });
});

/** QA 独立补充：二分查找当前行索引的边界 */
describe('QA - findLyricIndex 边界', () => {
  const lines = [
    { time: 0, text: 'a' },
    { time: 1.5, text: 'b' },
    { time: 3, text: 'c' },
  ];

  it('开头/精确命中/行间/结尾', () => {
    expect(findLyricIndex(lines, 0)).toBe(0);
    expect(findLyricIndex(lines, 1.5)).toBe(1);
    expect(findLyricIndex(lines, 2.99)).toBe(1);
    expect(findLyricIndex(lines, 3)).toBe(2);
    expect(findLyricIndex(lines, 9999)).toBe(2);
  });

  it('seek 回退到首行之前返回 -1', () => {
    expect(findLyricIndex(lines, -0.01)).toBe(-1);
  });

  it('offsetMs 正偏移使歌词提前出现', () => {
    // +500ms 表示提前：target = time + 0.5
    expect(findLyricIndex(lines, 1, 500)).toBe(1); // 1 + 0.5 = 1.5 命中第二行
    expect(findLyricIndex(lines, 2.5, 500)).toBe(2); // 3.0 命中第三行
  });

  it('offsetMs 负偏移使歌词延后出现', () => {
    expect(findLyricIndex(lines, 1.4, -500)).toBe(0); // 1.4 - 0.5 = 0.9 仍在第一行
  });

  it('空数组恒返回 -1', () => {
    expect(findLyricIndex([], 5)).toBe(-1);
    expect(findLyricIndex([], 5, 500)).toBe(-1);
  });
});

/** QA 独立补充：格式化工具边缘路径 */
describe('QA - format 工具边缘路径', () => {
  it('formatTime 零秒与跨小时', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(3600)).toBe('01:00:00');
    expect(formatTime(3661)).toBe('01:01:01');
    expect(formatTime(3599)).toBe('59:59');
  });

  it('formatTime 对 NaN/Infinity/undefined(as any) 安全降级', () => {
    expect(formatTime(NaN)).toBe('00:00');
    expect(formatTime(Infinity)).toBe('00:00');
    expect(formatTime(undefined as unknown as number)).toBe('00:00');
  });

  it('formatBitrate 边界', () => {
    expect(formatBitrate(0)).toBe('未知');
    expect(formatBitrate(NaN)).toBe('未知');
    expect(formatBitrate(999)).toBe('999 kbps');
    expect(formatBitrate(1000)).toBe('1.0 Mbps');
  });

  it('formatSize 边界', () => {
    expect(formatSize(NaN)).toBe('未知');
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(2 * 1024 * 1024 * 1024)).toBe('2.0 GB');
  });

  it('formatDate 非法时间戳返回空串', () => {
    expect(formatDate(NaN)).toBe('');
    expect(formatDate(0)).not.toBe('');
  });
});
