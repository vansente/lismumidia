/** 秒 → mm:ss（超过一小时显示 hh:mm:ss） */
export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`;
}

/** kbps → 可读比特率 */
export function formatBitrate(bitrate?: number): string {
  if (!bitrate || bitrate <= 0) {
    return '未知';
  }
  return bitrate >= 1000 ? `${(bitrate / 1000).toFixed(1)} Mbps` : `${Math.round(bitrate)} kbps`;
}

/** 字节 → 可读文件大小 */
export function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) {
    return '未知';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

/** Unix 毫秒 → yyyy-MM-dd HH:mm */
export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
