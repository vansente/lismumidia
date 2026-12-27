import { existsSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';

/** 支持的音频扩展名（小写，不含点） */
export const AUDIO_EXTENSIONS = ['mp3', 'flac', 'm4a', 'wav', 'ogg'] as const;

/** fast-glob 使用的大小写不敏感匹配模式 */
export const AUDIO_GLOB_PATTERN = `**/*.{${AUDIO_EXTENSIONS.join(',')}}`;

/** 规范化路径：统一分隔符为 Windows 反斜杠并解析为绝对路径 */
export function normalizePath(input: string): string {
  return resolve(input.replace(/\//g, '\\'));
}

/** 判断给定路径是否为受支持的音频文件 */
export function isAudioFile(filePath: string): boolean {
  const ext = extname(filePath).replace('.', '').toLowerCase();
  return (AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}

/** 元数据缺失时的文件名兜底：去掉扩展名与常见噪音前缀 */
export function displayNameFromPath(filePath: string): string {
  const name = basename(filePath, extname(filePath));
  return name.replace(/^\s*\d{1,3}[\s._-]+/, '').trim() || '未知歌曲';
}

/** 生成可安全写入磁盘的文件名 */
export function safeFileName(input: string): string {
  return input.replace(/[<>:"|?*\\/\x00-\x1f]/g, '_').slice(0, 120) || 'cover';
}

/** 本地文件 → Chromium 可直接播放的 file:// URL */
export function toFileUrl(filePath: string): string {
  return pathToFileURL(filePath).href;
}

/**
 * UPGRADE5 REQ-2：解析真实托盘/窗口图标路径。
 * 依次尝试 app.getAppPath()/build/icon.ico → process.resourcesPath/icon.ico → cwd/build/icon.ico；
 * 命中返回绝对路径，全失败返回 null（调用方回退内嵌 base64，测试/异常环境不崩）。
 */
export function resolveAppIconPath(): string | null {
  const candidates: string[] = [];
  if (app && typeof app.getAppPath === 'function') {
    try {
      candidates.push(join(app.getAppPath(), 'build', 'icon.ico'));
    } catch {
      // 测试替身/未就绪的 app 对象忽略
    }
  }
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'icon.ico'));
  }
  if (typeof process.cwd === 'function') {
    candidates.push(join(process.cwd(), 'build', 'icon.ico'));
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}
