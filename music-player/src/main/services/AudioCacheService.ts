import { randomUUID } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  type WriteStream,
} from 'node:fs';
import { isAbsolute, join, resolve as resolvePath } from 'node:path';
import { Writable, type Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import type { AudioCacheStats, CachedAudioInfo } from '../../shared/types/ipc';
import type { Song } from '../../shared/types/models';
import {
  audioCacheCandidateNames,
  audioCacheExtensionFromMime,
  audioCacheFileName,
  audioCacheKey,
  isAudioCacheFileName,
  isCacheableSong,
} from '../../shared/utils/audioCache';
import log from '../utils/logger';
import type { SettingsService } from './SettingsService';

/** 缓存总上限：超过后按最旧文件删除，避免长期占用用户磁盘 */
export const MAX_AUDIO_CACHE_BYTES = 2 * 1024 * 1024 * 1024;

/** 流式写入句柄：StreamProxyService 把上游字节 pipe 到 writable，异常时调用 abort */
export interface CacheSink {
  writable: Writable;
  abort: () => void;
  /** 文件最终落盘（true）或写入中止（false）；resolve 后才可查询缓存命中 */
  done: Promise<boolean>;
}

interface CacheFileEntry {
  path: string;
  size: number;
  mtimeMs: number;
}

/**
 * 音频缓存服务：只管理自己生成的 <sha256>.<ext> 文件，
 * 任何磁盘/权限异常都静默降级，绝不影响播放主链路。
 */
export class AudioCacheService {
  /** 缓存文件成功落盘后的回调：主进程绑定 DatabaseService.upsertLibraryAuto（缓存即入库） */
  onCommitted: ((song: Song) => void) | null = null;

  constructor(private readonly settings: SettingsService) {}

  /** 用户配置优先；空串或相对路径回退到 userData/audio-cache，并确保目录存在 */
  getCacheDir(): string {
    const configured = (this.settings.get().playbackCacheDir ?? '').trim();
    const fallback = join(app.getPath('userData'), 'audio-cache');
    const dir = configured && isAbsolute(configured) ? resolvePath(configured) : fallback;
    try {
      mkdirSync(dir, { recursive: true });
    } catch (error) {
      log.warn(`播放缓存目录不可用：${dir}`, error);
    }
    return dir;
  }

  /** 当前配置是否允许把这首歌写入/读取缓存 */
  canUse(song: Song): boolean {
    return this.settings.get().playbackCacheEnabled === true && isCacheableSong(song);
  }

  /** 命中缓存的本地路径；未开启缓存、未命中或文件损坏时返回 null */
  getCachePath(song: Song): string | null {
    if (!this.canUse(song)) {
      return null;
    }
    const dir = this.getCacheDir();
    for (const name of audioCacheCandidateNames(song)) {
      const candidate = join(dir, name);
      try {
        const stat = statSync(candidate);
        if (stat.isFile() && stat.size > 0) {
          return candidate;
        }
      } catch {
        // 文件不存在或不可读：继续查找下一扩展名
      }
    }
    return null;
  }

  has(song: Song): boolean {
    return this.getCachePath(song) !== null;
  }

  /** 命中信息（含 file:// URL），供回退播放与 IPC 查询 */
  getInfo(song: Song): CachedAudioInfo | null {
    const path = this.getCachePath(song);
    if (!path) {
      return null;
    }
    try {
      const stat = statSync(path);
      if (stat.size <= 0) {
        return null;
      }
      return { path, url: pathToFileURL(path).href, size: stat.size };
    } catch (error) {
      log.warn(`读取播放缓存信息失败：${path}`, error);
      return null;
    }
  }

  /**
   * 创建流式写入句柄，供 StreamProxyService 在转发音频时旁路落盘。
   * 返回 null 表示不缓存；调用方必须自行 pipe 到 writable 并在异常时 abort。
   */
  createCacheSink(song: Song, mime?: string | null): CacheSink | null {
    if (!this.canUse(song)) {
      return null;
    }
    const dir = this.getCacheDir();
    const tmpPath = join(dir, `.${audioCacheKey(song)}.${randomUUID()}.part`);
    const finalPath = join(dir, audioCacheFileName(song, audioCacheExtensionFromMime(mime)));
    let resolveDone: (committed: boolean) => void = () => undefined;
    const done = new Promise<boolean>((resolve) => { resolveDone = resolve; });
    try {
      const writer = new CacheFileWriter(this, tmpPath, finalPath, resolveDone, song);
      return { writable: writer, abort: () => writer.abort(), done };
    } catch (error) {
      log.warn('创建播放缓存写入流失败（已忽略，不影响播放）', error);
      this.removeFileQuietly(tmpPath);
      resolveDone(false);
      return null;
    }
  }

  /**
   * 完整可读流写入缓存（单测与其他调用方使用）。
   * 任何失败都只记录日志，不向调用方抛出，保证播放不受影响。
   */
  async writeFromStream(song: Song, readable: Readable, mime?: string | null): Promise<void> {
    const sink = this.createCacheSink(song, mime);
    if (!sink) {
      // 不缓存时仍消费输入流，避免调用方等待 backpressure
      readable.resume();
      return;
    }
    let finished = false;
    try {
      await new Promise<void>((done) => {
        let settled = false;
        const settle = (): void => {
          if (!settled) {
            settled = true;
            done();
          }
        };
        const onFailure = (): void => {
          sink.abort();
          settle();
        };
        sink.writable.on('finish', () => {
          finished = true;
          settle();
        });
        sink.writable.on('error', onFailure);
        readable.once('error', onFailure);
        readable.pipe(sink.writable);
      });
    } catch (error) {
      log.warn('写入播放缓存失败（已忽略，不影响播放）', error);
    }
    const committed = await sink.done;
    if (!finished || !committed) {
      sink.abort();
    }
  }

  /** 统计当前缓存目录占用；统计失败返回空结果，不抛异常到 UI */
  stats(): AudioCacheStats {
    const dir = this.getCacheDir();
    let fileCount = 0;
    let totalBytes = 0;
    for (const entry of this.listCacheFiles(dir)) {
      fileCount += 1;
      totalBytes += entry.size;
    }
    return { dir, fileCount, totalBytes };
  }

  /** 只删除本服务管理的缓存文件，返回删除数量；用户自行放入的其他文件保持不动 */
  clear(): number {
    const dir = this.getCacheDir();
    let deleted = 0;
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch (error) {
      log.warn(`读取播放缓存目录失败：${dir}`, error);
      return 0;
    }
    for (const name of names) {
      if (!isAudioCacheFileName(name)) {
        continue;
      }
      try {
        rmSync(join(dir, name), { force: true });
        deleted += 1;
      } catch (error) {
        log.warn(`删除缓存文件失败：${name}`, error);
      }
    }
    return deleted;
  }

  /** 写入完成后执行：落盘最终文件、容量治理，并通知曲库并库 */
  commitFile(tmpPath: string, finalPath: string, song?: Song): void {
    try {
      // Windows 下 rename 不会覆盖已存在文件；先移除旧的完整缓存再原子改名
      if (existsSync(finalPath)) {
        rmSync(finalPath, { force: true });
      }
      renameSync(tmpPath, finalPath);
      this.enforceSizeLimit();
      if (song) {
        this.onCommitted?.(song);
      }
    } catch (error) {
      log.warn(`提交播放缓存失败（已忽略，不影响播放）：${finalPath}`, error);
      this.removeFileQuietly(tmpPath);
    }
  }

  /** 供内部与单测使用：静默删除单个临时/缓存文件 */
  removeFileQuietly(path: string): void {
    try {
      rmSync(path, { force: true });
    } catch (error) {
      log.warn(`清理播放缓存文件失败：${path}`, error);
    }
  }

  private listCacheFiles(dir: string): CacheFileEntry[] {
    const entries: CacheFileEntry[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch (error) {
      log.warn(`读取播放缓存目录失败：${dir}`, error);
      return entries;
    }
    for (const name of names) {
      if (!isAudioCacheFileName(name) || name.endsWith('.part')) {
        continue;
      }
      try {
        const stat = statSync(join(dir, name));
        if (stat.isFile()) {
          entries.push({ path: join(dir, name), size: stat.size, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // 单个文件不可读不影响统计
      }
    }
    return entries;
  }

  /** 超过 2GB 时删除最旧缓存；顺带清理超过 1 小时的残留 .part 文件 */
  private enforceSizeLimit(): void {
    const dir = this.getCacheDir();
    const now = Date.now();
    try {
      for (const name of readdirSync(dir)) {
        if (!name.startsWith('.') || !name.endsWith('.part') || !isAudioCacheFileName(name)) {
          continue;
        }
        try {
          const stat = statSync(join(dir, name));
          if (now - stat.mtimeMs > 60 * 60 * 1000) {
            rmSync(join(dir, name), { force: true });
          }
        } catch {
          // 残留文件清理失败可忽略，下次启动再试
        }
      }
    } catch (error) {
      log.warn(`清理缓存临时文件失败：${dir}`, error);
    }

    const entries = this.listCacheFiles(dir);
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (total <= MAX_AUDIO_CACHE_BYTES) {
      return;
    }
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const entry of entries) {
      this.removeFileQuietly(entry.path);
      total -= entry.size;
      if (total <= MAX_AUDIO_CACHE_BYTES) {
        break;
      }
    }
  }
}

/**
 * 自定义 Writable：把上游字节写入临时文件，写入失败只影响自身，
 * 由 Readable.pipe 自动 unpipe，不会破坏同时进行的音频转发。
 */
class CacheFileWriter extends Writable {
  private readonly file: WriteStream;
  private bytes = 0;
  private aborted = false;
  private committed = false;
  private drainCallback: (() => void) | null = null;
  private notified = false;
  /** createWriteStream 的 open 是异步的：abort 可能早于文件真正创建 */
  private fileOpened = false;
  private readonly handleDrain = (): void => {
    const callback = this.drainCallback;
    this.drainCallback = null;
    callback?.();
  };

  constructor(
    private readonly service: AudioCacheService,
    private readonly tmpPath: string,
    private readonly finalPath: string,
    private readonly notify: (committed: boolean) => void,
    private readonly song: Song,
  ) {
    super();
    this.file = createWriteStream(tmpPath, { flags: 'wx' });
    // open 异步完成：若此时已 abort，必须在 open 后再次删除，否则残留 0 字节 .part
    this.file.on('open', () => {
      this.fileOpened = true;
      if (this.aborted) {
        this.service.removeFileQuietly(this.tmpPath);
      }
    });
    this.file.on('error', (error: unknown) => {
      // 无论是否 abort 都先清理，避免 open 失败前已创建的空文件残留
      this.service.removeFileQuietly(this.tmpPath);
      if (this.aborted) {
        return;
      }
      this.aborted = true;
      log.warn('播放缓存写入失败（已忽略，不影响播放）', error);
      this.releaseDrain();
      this.notifyResult(false);
      this.emit('error', error instanceof Error ? error : new Error('播放缓存写入失败'));
    });
    this.file.on('close', () => {
      if (this.committed) {
        return;
      }
      if (this.aborted) {
        // destroy-before-open 时 open 仍可能在此前完成并创建文件，close 时兜底清理
        this.service.removeFileQuietly(this.tmpPath);
        return;
      }
      if (this.bytes <= 0) {
        this.service.removeFileQuietly(tmpPath);
        this.notifyResult(false);
        return;
      }
      this.committed = true;
      this.service.commitFile(tmpPath, finalPath, this.song);
      this.notifyResult(existsSync(finalPath));
    });
  }

  override _write(
    chunk: Buffer | string,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    if (this.aborted) {
      callback();
      return;
    }
    this.bytes += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
    if (this.bytes > MAX_AUDIO_CACHE_BYTES) {
      log.warn('单曲缓存超过上限，已跳过缓存');
      this.abort();
      callback();
      return;
    }
    if (!this.file.write(chunk)) {
      this.drainCallback = callback;
      this.file.once('drain', this.handleDrain);
      return;
    }
    callback();
  }

  override _final(callback: (error?: Error | null) => void): void {
    if (this.aborted) {
      callback();
      return;
    }
    this.file.end(() => callback());
  }

  /** 中止写入并清理临时文件；可安全重复调用 */
  abort(): void {
    if (this.aborted) {
      return;
    }
    this.aborted = true;
    this.releaseDrain();
    // 立即删除（open 已完成时）；open 未完成则注册一次性兜底，防止随后创建空文件
    this.service.removeFileQuietly(this.tmpPath);
    if (!this.fileOpened) {
      this.file.once('open', () => this.service.removeFileQuietly(this.tmpPath));
    }
    this.file.destroy();
    this.notifyResult(false);
    this.destroy();
  }

  private notifyResult(committed: boolean): void {
    if (this.notified) {
      return;
    }
    this.notified = true;
    this.notify(committed);
  }

  private releaseDrain(): void {
    this.handleDrain();
  }
}
