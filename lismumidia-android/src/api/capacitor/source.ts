import type { Song, SourceDescriptor } from '@shared/types/models';
import { SourceError, type MusicSource } from '@shared/types/source';
import { preferencesStore } from './preferences';
import { createBilibiliSource } from './sources/bilibili';
import { createDouyinSource } from './sources/douyin';
import { createMusicFreeSource } from './sources/musicFree';

/** 音源注册表：统一启用检查、搜索聚合与直链解析（不注册 StreamProxy） */
export class SourceManager {
  private readonly sources = new Map<string, MusicSource>();

  constructor() {
    this.register(createBilibiliSource());
    this.register(createDouyinSource());
    this.register(createMusicFreeSource());
  }

  register(source: MusicSource): void {
    if (this.sources.has(source.id)) {
      return;
    }
    this.sources.set(source.id, source);
  }

  async list(): Promise<SourceDescriptor[]> {
    const settings = await preferencesStore.getSettings();
    return Array.from(this.sources.values()).map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      enabled: settings.enabledSources[source.id] !== false && source.isEnabled(),
    }));
  }

  private async isEnabled(source: MusicSource): Promise<boolean> {
    const settings = await preferencesStore.getSettings();
    return settings.enabledSources[source.id] !== false && source.isEnabled();
  }

  /** 并行搜索所有已启用音源；单源失败静默降级，结果按注册顺序稳定聚合 */
  async search(keyword: string, sourceId?: string): Promise<Song[]> {
    const targets = sourceId
      ? [this.sources.get(sourceId)].filter((source): source is MusicSource => Boolean(source))
      : Array.from(this.sources.values());
    const enabled: MusicSource[] = [];
    for (const source of targets) {
      if (await this.isEnabled(source)) {
        enabled.push(source);
      }
    }
    const settled = await Promise.allSettled(enabled.map(async (source) => source.search(keyword)));
    const results: Song[] = [];
    settled.forEach((outcome) => {
      if (outcome.status === 'fulfilled') {
        results.push(...outcome.value);
      }
    });
    return results;
  }

  /** 解析可播放直链并返回 http(s) URL；不注册本地代理，不设 crossOrigin */
  async resolve(song: Song): Promise<string> {
    const source = song.sourceId ? this.sources.get(song.sourceId) : undefined;
    if (!source) {
      // 回退：部分老快照仅有 rawUrl 且为 http(s) 直链
      if (song.rawUrl && /^https?:\/\//i.test(song.rawUrl)) {
        return song.rawUrl;
      }
      throw new SourceError('NOT_FOUND', '未找到对应音源插件，无法播放该歌曲');
    }
    if (!await this.isEnabled(source)) {
      throw new SourceError('DISABLED', '该音源已在设置中禁用，请先启用后重试');
    }
    try {
      const track = await source.resolve(song);
      if (!track?.url || !/^https?:\/\//i.test(track.url)) {
        throw new SourceError('NOT_FOUND', '未获取到音频播放地址');
      }
      return track.url;
    } catch (error) {
      if (error instanceof SourceError) {
        throw error;
      }
      throw new SourceError('NETWORK', '音频地址解析失败，请稍后重试');
    }
  }

  async parseUrl(input: string): Promise<Song | null> {
    for (const source of this.sources.values()) {
      if (!source.parseUrl || !await this.isEnabled(source)) {
        continue;
      }
      try {
        const song = await source.parseUrl(input);
        if (song) {
          return song;
        }
      } catch (error) {
        if (error instanceof SourceError && error.code === 'VIP_OR_PAID') {
          throw error;
        }
      }
    }
    return null;
  }

  async toggle(id: string, enabled: boolean): Promise<void> {
    if (!this.sources.has(id)) {
      throw new Error('音源不存在');
    }
    await preferencesStore.setSettings({ enabledSources: { [id]: enabled } });
  }
}

export const sourceManager = new SourceManager();
