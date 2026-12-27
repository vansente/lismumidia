import type { Song, SourceDescriptor } from '../../shared/types/models';
import { SourceError, type MusicSource } from '../../shared/types/source';
import log from '../utils/logger';
import type { SettingsService } from './SettingsService';
import type { StreamProxyService } from './StreamProxyService';

/** 音源插件注册表：统一执行启用检查、搜索聚合与代理地址注册 */
export class SourceManager {
  private readonly sources = new Map<string, MusicSource>();

  constructor(
    private readonly settings: SettingsService,
    private readonly proxy: StreamProxyService,
  ) {}

  register(source: MusicSource): void {
    if (this.sources.has(source.id)) {
      log.warn(`音源 id 重复注册：${source.id}`);
      return;
    }
    this.sources.set(source.id, source);
  }

  list(): SourceDescriptor[] {
    const enabledSources = this.settings.get().enabledSources;
    return Array.from(this.sources.values()).map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      enabled: enabledSources[source.id] !== false,
    }));
  }

  getSource(id: string): MusicSource | undefined {
    return this.sources.get(id);
  }

  /**
   * 并行搜索所有已启用音源：单个音源超时/失败不影响其他音源，
   * 总耗时由「各源之和」降为「最慢的源」。结果按音源注册顺序稳定聚合。
   */
  async search(keyword: string, sourceId?: string): Promise<Song[]> {
    const targets = sourceId
      ? [this.sources.get(sourceId)].filter((source): source is MusicSource => Boolean(source))
      : Array.from(this.sources.values());
    const enabled = targets.filter((source) => this.isEnabled(source));
    // async 包裹：即便某插件 search 同步抛错，也只归一化为该源的 rejected，不中断其他源
    const settled = await Promise.allSettled(enabled.map(async (source) => source.search(keyword)));
    const results: Song[] = [];
    settled.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') {
        results.push(...outcome.value);
        return;
      }
      log.warn(`音源搜索失败：${enabled[index].id}`, outcome.reason);
    });
    return results;
  }

  /** 解析真实播放地址并注册到流代理，返回可播放的代理 URL */
  async resolve(song: Song): Promise<string> {
    const source = song.sourceId ? this.sources.get(song.sourceId) : undefined;
    if (!source) {
      throw new SourceError('NOT_FOUND', '未找到对应音源插件，无法播放该歌曲');
    }
    if (!this.isEnabled(source)) {
      throw new SourceError('DISABLED', '该音源已在设置中禁用，请先启用后重试');
    }
    try {
      const track = await source.resolve(song);
      if (!track?.url) {
        throw new SourceError('NOT_FOUND', '未获取到音频播放地址');
      }
      // 仅在用户开启缓存时传入歌曲快照：StreamProxyService 据此计算稳定缓存键；
      // 关闭时保持单参数调用，兼容既有代理注册契约。
      return this.settings.get().playbackCacheEnabled === true
        ? this.proxy.register(track, song)
        : this.proxy.register(track);
    } catch (error) {
      if (error instanceof SourceError) {
        throw error;
      }
      log.warn(`音源解析失败：${source.id}`, error);
      throw new SourceError('NETWORK', '音频地址解析失败，请稍后重试');
    }
  }

  /** 依次询问实现 parseUrl 的已启用音源，返回首个成功解析的歌曲 */
  async parseUrl(input: string): Promise<Song | null> {
    for (const source of this.sources.values()) {
      if (!source.parseUrl || !this.isEnabled(source)) {
        continue;
      }
      try {
        const song = await source.parseUrl(input);
        if (song) {
          return song;
        }
      } catch (error) {
        // VIP/付费提示需要直达用户，不能被「继续询问下一个音源」吞掉
        if (error instanceof SourceError && error.code === 'VIP_OR_PAID') {
          throw error;
        }
        log.warn(`链接解析失败：${source.id}`, error);
      }
    }
    return null;
  }

  toggle(id: string, enabled: boolean): void {
    if (!this.sources.has(id)) {
      throw new Error('音源不存在');
    }
    this.settings.set({ enabledSources: { [id]: enabled } });
  }

  private isEnabled(source: MusicSource): boolean {
    return this.settings.get().enabledSources[source.id] !== false && source.isEnabled();
  }
}
