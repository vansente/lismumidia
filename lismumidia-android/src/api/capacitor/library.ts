import { Directory, Filesystem } from '@capacitor/filesystem';
import type { Song } from '@shared/types/models';
import type { ScanProgress, ScanResult } from '@shared/types/ipc';
import { songIdentityKey } from '@shared/utils/libraryIdentity';
import { compatApi, localEvents } from './compat';
import { generateId, PREF_KEYS, preferencesStore } from './preferences';
import { MediaStorePlugin, type NativeAudioItem } from './plugins';
import { mergeSongs } from './playlist';

const AUDIO_EXT = /\.(mp3|flac|m4a|aac|wav|ogg|opus|wma|ape|mp4|webm)$/i;

/** 文件名兜底：去除序号与扩展名 */
export function displayNameFromUri(uri: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(uri);
    } catch {
      return uri;
    }
  })();
  const name = decoded.split(/[\\/]/).pop()?.split('?')[0] ?? uri;
  return name.replace(/\.[^.]+$/, '').replace(/^\s*\d{1,3}[\s._-]+/, '').trim() || '未知歌曲';
}

function nativeItemToSong(item: NativeAudioItem): Song {
  const filePath = item.uri || `content://media/external/audio/media/${item.id}`;
  const fallbackTitle = displayNameFromUri(item.displayName || item.relativePath || filePath);
  const title = (item.title || '').trim() || fallbackTitle;
  return {
    id: `media:${item.id || filePath}`,
    title,
    artist: (item.artist || '').trim(),
    album: (item.album || '').trim(),
    duration: Math.max(0, Math.round((item.durationMs || 0) / 1000)),
    bitrate: undefined,
    source: 'local',
    filePath,
    addedAt: Date.now(),
    identityKey: songIdentityKey({
      id: '',
      title,
      artist: (item.artist || '').trim(),
      album: (item.album || '').trim(),
      duration: 0,
      source: 'local',
      filePath,
      addedAt: 0,
    }),
  };
}

/** 从 URI/路径构造粗略 Song（Filesystem 兜底或手动导入） */
function uriToSong(uri: string): Song {
  const title = displayNameFromUri(uri);
  return {
    id: `local:${generateId()}`,
    title,
    artist: '',
    album: '',
    duration: 0,
    source: 'local',
    filePath: uri,
    addedAt: Date.now(),
  };
}

/** Filesystem 兜底扫描：在外部存储目录递归列出音频文件（受分区存储限制） */
async function scanViaFilesystem(): Promise<Song[]> {
  const result: Song[] = [];
  const queue: Array<{ path: string; depth: number }> = [{ path: '', depth: 0 }];
  let visited = 0;
  while (queue.length > 0 && visited < 4000) {
    const current = queue.shift() as { path: string; depth: number };
    visited += 1;
    try {
      const entries = await Filesystem.readdir({
        path: current.path,
        directory: Directory.ExternalStorage,
      });
      for (const entry of entries.files) {
        const fullPath = current.path ? `${current.path}/${entry.name}` : entry.name;
        if (entry.type === 'directory') {
          if (current.depth < 5) {
            queue.push({ path: fullPath, depth: current.depth + 1 });
          }
        } else if (AUDIO_EXT.test(entry.name)) {
          try {
            const uri = await Filesystem.getUri({
              path: fullPath,
              directory: Directory.ExternalStorage,
            });
            result.push(uriToSong(uri.uri));
          } catch {
            result.push(uriToSong(fullPath));
          }
        }
      }
    } catch {
      // 分区存储限制导致无法读取该目录时静默跳过
    }
  }
  return result;
}

/** 本地曲库扫描：MediaStore 主 + Filesystem 兜底；元数据缺失用文件名兜底 */
export class LibraryScanner {
  async list(filter = ''): Promise<Song[]> {
    const songs = (await preferencesStore.get<Song[]>(PREF_KEYS.librarySongs)) ?? [];
    const keyword = filter.trim().toLowerCase();
    if (!keyword) {
      return songs;
    }
    return songs.filter((song) =>
      song.title.toLowerCase().includes(keyword)
      || song.artist.toLowerCase().includes(keyword)
      || song.album.toLowerCase().includes(keyword));
  }

  private async persist(songs: Song[]): Promise<void> {
    await preferencesStore.set(PREF_KEYS.librarySongs, songs);
  }

  async scan(folders: string[]): Promise<ScanResult> {
    const existing = await this.list();
    let incoming: Song[] = [];
    let permissionGranted = true;

    if (MediaStorePlugin) {
      try {
        const permission = await MediaStorePlugin.requestAudioPermission();
        permissionGranted = permission.granted;
      } catch {
        permissionGranted = false;
      }
      if (permissionGranted) {
        try {
          const { items } = await MediaStorePlugin.queryAudio();
          incoming = items.map(nativeItemToSong);
        } catch {
          incoming = [];
        }
      }
    }

    // MediaStore 无结果时用 Filesystem 兜底
    if (incoming.length === 0) {
      incoming = await scanViaFilesystem();
    }

    // 若用户指定了音乐文件夹，按 folder 路径前缀过滤（MediaStore relativePath 或 uri）
    const selectedFolders = folders.map((folder) => folder.trim()).filter(Boolean);
    if (selectedFolders.length > 0) {
      incoming = incoming.filter((song) =>
        selectedFolders.some((folder) => {
          const uri = song.filePath ?? '';
          return uri.includes(folder) || folder.includes(uri);
        }));
    }

    localEvents.emit('scan:progress', { scanned: 0, total: incoming.length, currentFile: '' } as ScanProgress);
    const merged = mergeSongs(existing, incoming);
    const existingPaths = new Set(existing.filter((song) => song.source === 'local').map((song) => song.filePath));
    const presentPaths = new Set(incoming.map((song) => song.filePath));
    const removed = selectedFolders.length === 0
      ? Array.from(existingPaths).filter((path) => path && !presentPaths.has(path)).length
      : 0;
    const kept = selectedFolders.length === 0
      ? merged.songs.filter((song) => song.source !== 'local' || (song.filePath ? presentPaths.has(song.filePath) : true))
      : merged.songs;
    await this.persist(kept);
    localEvents.emit('scan:progress', {
      scanned: incoming.length,
      total: incoming.length,
      currentFile: '',
    } as ScanProgress);
    return { added: merged.added, updated: merged.updated, removed };
  }

  async pickFiles(): Promise<string[]> {
    if (!MediaStorePlugin) {
      return [];
    }
    try {
      const { uris } = await MediaStorePlugin.openDocuments();
      return uris;
    } catch {
      return [];
    }
  }

  async importFiles(paths: string[]): Promise<Song[]> {
    const incoming = paths.filter(Boolean).map(uriToSong);
    const existing = await this.list();
    const merged = mergeSongs(existing, incoming);
    await this.persist(merged.songs);
    return incoming.map((song) => merged.songs.find((item) => item.filePath === song.filePath) ?? song);
  }

  pathForFile(file: File): string {
    return file?.name ?? '';
  }

  async remove(id: string): Promise<void> {
    const songs = await this.list();
    await this.persist(songs.filter((song) => song.id !== id));
  }

  async clear(): Promise<void> {
    await this.persist([]);
  }
}

export const libraryScanner = new LibraryScanner();

export { compatApi };
