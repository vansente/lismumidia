import { describe, expect, it } from 'vitest';
import { formatTime, formatBitrate, formatSize } from '../utils/format';

describe('格式化工具', () => {
  it('将秒格式化为 mm:ss', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(65)).toBe('01:05');
    expect(formatTime(3725)).toBe('01:02:05');
    expect(formatTime(-5)).toBe('00:00');
  });

  it('格式化比特率', () => {
    expect(formatBitrate(undefined)).toBe('未知');
    expect(formatBitrate(320)).toBe('320 kbps');
    expect(formatBitrate(1411)).toBe('1.4 Mbps');
  });

  it('格式化文件大小', () => {
    expect(formatSize(0)).toBe('未知');
    expect(formatSize(1024)).toBe('1.0 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
