import { readdir } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { app } from 'electron';
import { parseFile } from 'music-metadata';
import type { Song } from '../../shared/types/models';
import { displayNameFromPath, isAudioFile, safeFileName } from '../utils/path';
import log from '../utils/logger';

/** 元数据服务：读取 ID3/Vorbis 标签与内嵌封面，缺失时以文件名兜底 */
export class MetadataService {
  /** 读取音频标签；任何解析失败都退回文件名，不中断扫描 */
  async readTags(filePath: string): Promise<Partial<Song>> {
    const fallbackTitle = displayNameFromPath(filePath);
    const result: Partial<Song> = {
      title: fallbackTitle,
      artist: '',
      album: '',
      duration: 0,
      bitrate: undefined,
    };
    if (!isAudioFile(filePath)) {
      return result;
    }
    try {
      const metadata = await parseFile(filePath, { duration: true });
      result.title = metadata.common.title?.trim() || fallbackTitle;
      result.artist = metadata.common.artist?.trim() || metadata.common.albumartist?.trim() || '';
      result.album = metadata.common.album?.trim() || '';
      result.duration = Math.round(metadata.format.duration ?? 0);
      result.bitrate = metadata.format.bitrate ? Math.round(metadata.format.bitrate / 1000) : undefined;
    } catch (error) {
      log.warn(`读取元数据失败，使用文件名兜底：${filePath}`, error);
    }
    return result;
  }

  /**
   * 提取封面：优先内嵌封面导出到 userData/covers，其次目录内 cover.jpg/png，
   * 均无则返回空字符串由渲染层展示占位图。
   */
  async extractCover(filePath: string): Promise<string> {
    const dir = dirname(filePath);
    try {
      const entries = await readdir(dir);
      const sibling = entries.find((entry) => /^cover\.(jpe?g|png)$/i.test(entry));
      if (sibling) {
        return join(dir, sibling);
      }
    } catch {
      // 目录不可读时继续尝试内嵌封面
    }

    try {
      const metadata = await parseFile(filePath, { skipCovers: false });
      const picture = metadata.common.picture?.[0];
      if (!picture?.data?.length) {
        return '';
      }
      const coversDir = join(app.getPath('userData'), 'covers');
      const { mkdir, writeFile, access } = await import('node:fs/promises');
      await mkdir(coversDir, { recursive: true });
      const extension = picture.format.includes('png') ? 'png' : 'jpg';
      const target = join(coversDir, `${safeFileName(basename(filePath, extname(filePath)))}-${extension}`);
      try {
        await access(target);
        return target;
      } catch {
        await writeFile(target, picture.data);
        return target;
      }
    } catch (error) {
      log.warn(`提取封面失败：${filePath}`, error);
      return '';
    }
  }
}
