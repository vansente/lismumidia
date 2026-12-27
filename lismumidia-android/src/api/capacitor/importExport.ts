import { Directory, Filesystem } from '@capacitor/filesystem';
import type { PlayHistoryItem, Playlist, Settings, Song } from '@shared/types/models';
import { mergeFavoriteSongs } from '@shared/utils/favoriteMerge';
import { playlistService } from './playlist';
import { preferencesStore } from './preferences';
import { MediaStorePlugin } from './plugins';

/** JSON 备份 schema（保留 song 快照，含平台 id；见架构 §3.6） */
export interface LismumidiaBackup {
  schemaVersion: 1;
  exportedAt: string;
  app: 'lismumidia-android';
  data: {
    playlists: Playlist[];
    favorites: Song[];
    recent: PlayHistoryItem[];
    queue: string[];
    settings: Pick<Settings, 'theme' | 'volume' | 'playMode' | 'enabledSources' | 'bilibiliCookie'>;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 校验备份结构；坏数据不崩溃，返回中文错误 */
export function validateBackup(raw: unknown): LismumidiaBackup {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.app !== 'lismumidia-android' || !isRecord(raw.data)) {
    throw new Error('备份文件格式不正确或版本不受支持');
  }
  const data = raw.data;
  if (!Array.isArray(data.playlists) || !Array.isArray(data.favorites)
    || !Array.isArray(data.recent) || !Array.isArray(data.queue)) {
    throw new Error('备份文件缺少歌单/收藏/历史/队列数据');
  }
  return {
    schemaVersion: 1,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    app: 'lismumidia-android',
    data: {
      playlists: data.playlists as Playlist[],
      favorites: data.favorites as Song[],
      recent: data.recent as PlayHistoryItem[],
      queue: data.queue as string[],
      settings: isRecord(data.settings) ? (data.settings as LismumidiaBackup['data']['settings']) : {
        theme: 'lightblue',
        volume: 70,
        playMode: 'sequence',
        enabledSources: {},
        bilibiliCookie: '',
      },
    },
  };
}

/** PC 播放器「我喜欢」导出文件（仅收藏，不含其它数据） */
export interface PcFavoritesImport {
  schemaVersion: 1;
  app: 'lismumidia-pc-favorites';
  exportedAt: string;
  data: { favorites: Song[] };
}

/** 安全合并结果统计，供 UI Toast 反馈 */
export interface PcFavoritesMergeResult {
  added: number;
  skipped: number;
  total: number;
}

/** 校验 PC 收藏导出文件；剔除会过期的 PC 代理地址，只保留可重新解析的 bvid */
export function validatePcFavoritesImport(raw: unknown): PcFavoritesImport {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || raw.app !== 'lismumidia-pc-favorites' || !isRecord(raw.data)) {
    throw new Error('PC 收藏文件格式不正确或版本不受支持');
  }
  const favorites = raw.data.favorites;
  if (!Array.isArray(favorites) || favorites.length === 0) {
    throw new Error('PC 收藏文件缺少 favorites 数据');
  }
  const songs: Song[] = favorites.map((item: unknown, index: number) => {
    if (!isRecord(item)) {
      throw new Error(`第 ${index + 1} 首收藏格式不正确`);
    }
    const song = item as unknown as Song;
    if (typeof song.id !== 'string' || !song.id || typeof song.title !== 'string' || !song.title) {
      throw new Error(`第 ${index + 1} 首收藏缺少 id 或标题`);
    }
    if (song.source !== 'bilibili' || typeof song.bvid !== 'string' || !song.bvid) {
      throw new Error(`第 ${index + 1} 首收藏不是有效的 B站歌曲`);
    }
    // 剔除 PC 本机代理地址和源站直链，避免安卓端拿到不可达/会过期的地址
    const safe: Song = { ...song, source: 'bilibili', sourceId: 'bilibili' };
    delete safe.remoteUrl;
    delete safe.rawUrl;
    delete safe.filePath;
    if (!safe.identityKey) {
      safe.identityKey = `bilibili:${song.bvid.trim().toLowerCase()}`;
    }
    return safe;
  });
  return {
    schemaVersion: 1,
    app: 'lismumidia-pc-favorites',
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    data: { favorites: songs },
  };
}

export class ImportExportService {
  async buildBackup(): Promise<LismumidiaBackup> {
    const [snapshot, queue, settings] = await Promise.all([
      playlistService.snapshot(),
      playlistService.getQueue(),
      preferencesStore.getSettings(),
    ]);
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      app: 'lismumidia-android',
      data: {
        playlists: snapshot.playlists,
        favorites: snapshot.favorites,
        recent: snapshot.recent,
        queue,
        settings: {
          theme: settings.theme,
          volume: settings.volume,
          playMode: settings.playMode,
          enabledSources: settings.enabledSources,
          bilibiliCookie: settings.bilibiliCookie,
        },
      },
    };
  }

  /** 导出为 Documents 目录下的 JSON 文件，返回文件名 */
  async writeBackupFile(): Promise<string> {
    const backup = await this.buildBackup();
    const fileName = `lismumidia-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    await Filesystem.writeFile({
      path: fileName,
      data: JSON.stringify(backup, null, 2),
      directory: Directory.Documents,
      encoding: undefined,
    });
    return fileName;
  }

  /**
   * 通过 SAF 选择文件并读取文本；原生读取失败时兜底从 Documents 目录按文件名读取。
   * json 导入用 openFiles(application/json)，避免被音频 MIME 过滤挡掉 JSON 文件。
   */
  private async readSelectedText(emptyMessage: string, mimeType = 'application/json'): Promise<string> {
    const uris = MediaStorePlugin
      ? (await MediaStorePlugin.openFiles({ type: mimeType, multiple: false })).uris
      : [];
    const uri = uris[0] ?? '';
    if (!uri) {
      throw new Error(emptyMessage);
    }
    try {
      if (!MediaStorePlugin) {
        throw new Error('原生文件读取插件不可用');
      }
      const result = await MediaStorePlugin.readText({ uri });
      return result.text;
    } catch {
      // 兜底：尝试从应用 Documents 目录按文件名读取
      const name = uri.split('/').pop()?.split('?')[0] ?? '';
      if (!name) {
        throw new Error('无法读取所选文件');
      }
      const result = await Filesystem.readFile({ path: name, directory: Directory.Documents });
      return String(result.data ?? '');
    }
  }

  /** 从用户选择的 JSON 文件导入（SAF），还原后由调用方刷新页面 */
  async importFromFile(): Promise<void> {
    const text = await this.readSelectedText('未选择备份文件');
    const backup = validateBackup(JSON.parse(text) as unknown);
    await playlistService.replaceAll({
      playlists: backup.data.playlists,
      favorites: backup.data.favorites,
      recent: backup.data.recent,
      queue: backup.data.queue,
    });
    await preferencesStore.setSettings({
      theme: backup.data.settings.theme,
      volume: backup.data.settings.volume,
      playMode: backup.data.settings.playMode,
      enabledSources: backup.data.settings.enabledSources,
      bilibiliCookie: backup.data.settings.bilibiliCookie,
    });
  }

  /** 直接从 JSON 文本导入（供文件选择器/测试使用） */
  async importFromJson(text: string): Promise<void> {
    const backup = validateBackup(JSON.parse(text) as unknown);
    await playlistService.replaceAll({
      playlists: backup.data.playlists,
      favorites: backup.data.favorites,
      recent: backup.data.recent,
      queue: backup.data.queue,
    });
  }

  /**
   * 安全合并 PC「我喜欢」：只改 favorites，歌单/历史/队列原样写回，设置完全不动。
   * replaceAll 只写 playlists/favorites/recent/queue 四个键，因此可安全复用而不影响设置。
   */
  async importPcFavoritesFromJson(text: string): Promise<PcFavoritesMergeResult> {
    const incoming = validatePcFavoritesImport(JSON.parse(text) as unknown);
    const [snapshot, queue] = await Promise.all([
      playlistService.snapshot(),
      playlistService.getQueue(),
    ]);
    const merged = mergeFavoriteSongs(snapshot.favorites, incoming.data.favorites);
    await playlistService.replaceAll({
      playlists: snapshot.playlists,
      favorites: merged.favorites,
      recent: snapshot.recent,
      queue,
    });
    return { added: merged.added, skipped: merged.skipped, total: merged.total };
  }

  /** 通过 SAF 选择 PC 收藏文件并安全合并（不覆盖安卓现有数据） */
  async importPcFavoritesFromFile(): Promise<PcFavoritesMergeResult> {
    const text = await this.readSelectedText('未选择 PC 收藏文件');
    return this.importPcFavoritesFromJson(text);
  }
}

export const importExportService = new ImportExportService();
