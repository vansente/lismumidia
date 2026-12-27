import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import fg from 'fast-glob';
import type { Song } from '../../shared/types/models';
import type { ScanProgress, ScanResult } from '../../shared/types/ipc';
import { AUDIO_GLOB_PATTERN, isAudioFile, normalizePath } from '../utils/path';

import type { DatabaseService } from './DatabaseService';
import type { MetadataService } from './MetadataService';
import log from '../utils/logger';

/** 曲库扫描服务：在后台递归枚举文件、批量解析元数据并增量更新数据库 */
export class LibraryScanner {
  constructor(
    private readonly meta: MetadataService,
    private readonly db: DatabaseService,
  ) {}

  /** 扫描配置的音乐文件夹，每 50 首提交一次事务并回报进度 */
  async scan(
    folders: string[],
    onProgress: (progress: ScanProgress) => void,
  ): Promise<ScanResult> {
    const files: string[] = [];
    for (const folder of folders) {
      if (!folder) {
        continue;
      }
      const base = folder.replace(/\\/g, '/').replace(/\/+$/, '');
      try {
        const matches = await fg(`${base}/${AUDIO_GLOB_PATTERN}`, {
          onlyFiles: true,
          followSymbolicLinks: false,
        });
        files.push(...matches.map((file) => normalizePath(file)));
      } catch (error) {
        log.warn(`扫描文件夹失败：${folder}`, error);
      }
    }

    const uniqueFiles = Array.from(new Set(files)).filter(isAudioFile);
    const existing = new Map<string, Song>();
    this.db.listSongs().forEach((song) => {
      if (song.filePath) {
        existing.set(song.filePath, song);
      }
    });

    onProgress({ scanned: 0, total: uniqueFiles.length, currentFile: '' });
    let added = 0;
    let updated = 0;

    for (let offset = 0; offset < uniqueFiles.length; offset += 50) {
      const batch = uniqueFiles.slice(offset, offset + 50);
      const prepared: Song[] = [];
      for (const filePath of batch) {
        const previous = existing.get(filePath);
        prepared.push(await this.buildSong(filePath, previous));
      }
      this.db.transaction(() => {
        prepared.forEach((song) => this.db.upsertSong(song));
      });
      prepared.forEach((song) => {
        if (song.filePath && existing.has(song.filePath)) {
          updated += 1;
        } else {
          added += 1;
        }
      });
      onProgress({
        scanned: Math.min(offset + batch.length, uniqueFiles.length),
        total: uniqueFiles.length,
        currentFile: batch[batch.length - 1] ?? '',
      });
    }

    // 增量清理：磁盘上已不存在的本地歌曲记录同步移除
    const present = new Set(uniqueFiles);
    let removed = 0;
    const stale = Array.from(existing.keys()).filter((filePath) => !present.has(filePath));
    this.db.transaction(() => {
      stale.forEach((filePath) => {
        const song = existing.get(filePath);
        if (song) {
          this.db.deleteSong(song.id);
          removed += 1;
        }
      });
    });

    return { added, updated, removed };
  }

  /** 手动导入单曲或文件夹 */
  async importFiles(paths: string[]): Promise<Song[]> {
    const files: string[] = [];
    for (const input of paths) {
      const normalized = normalizePath(input);
      try {
        const info = await stat(normalized);
        if (info.isDirectory()) {
          const base = normalized.replace(/\\/g, '/');
          const matches = await fg(`${base}/${AUDIO_GLOB_PATTERN}`, {
            onlyFiles: true,
          });
          files.push(...matches.map((file) => normalizePath(file)));
        } else if (isAudioFile(normalized)) {
          files.push(normalized);
        }
      } catch (error) {
        log.warn(`导入路径不可用：${normalized}`, error);
      }
    }

    const existing = new Map<string, Song>();
    this.db.listSongs().forEach((song) => {
      if (song.filePath) {
        existing.set(song.filePath, song);
      }
    });

    const imported: Song[] = [];
    for (const filePath of Array.from(new Set(files))) {
      const song = await this.buildSong(filePath, existing.get(filePath));
      this.db.upsertSong(song);
      imported.push(song);
    }
    return imported;
  }

  /** 构造歌曲记录：元数据优先，保留已有 id 与 addedAt 避免重复与历史断裂 */
  private async buildSong(filePath: string, previous?: Song): Promise<Song> {
    const tags = await this.meta.readTags(filePath);
    const coverPath = previous?.coverPath || (await this.meta.extractCover(filePath));
    return {
      id: previous?.id ?? randomUUID(),
      title: tags.title || displayName(filePath),
      artist: tags.artist ?? '',
      album: tags.album ?? '',
      duration: tags.duration ?? 0,
      bitrate: tags.bitrate,
      source: 'local',
      sourceId: undefined,
      filePath,
      coverPath: coverPath || undefined,
      remoteUrl: undefined,
      rawUrl: undefined,
      bvid: undefined,
      size: undefined,
      addedAt: previous?.addedAt ?? Date.now(),
    };
  }
}

/** 文件名兜底（与工具函数同语义，避免循环依赖此处内联） */
function displayName(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() ?? filePath;
  return name.replace(/\.[^.]+$/, '').replace(/^\s*\d{1,3}[\s._-]+/, '').trim() || '未知歌曲';
}
