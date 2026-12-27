import {
  PRESET_SECTIONS,
  RANKING_CACHE_TTL_MS,
  RANKING_REQUEST_TIMEOUT_MS,
  RANKING_SOURCE_CONFIG,
  type RecommendSection,
  type RecommendTrack,
  type SourceConfig,
} from '../../shared/config/rankings';
import { httpJson, type HttpOptions } from '../utils/http';
import log from '../utils/logger';

/** 可注入的 JSON 抓取器：默认使用主进程 httpJson（Node fetch，无 CORS） */
type JsonFetcher = <T>(url: string, options?: HttpOptions) => Promise<T>;

interface CachedRanking {
  tracks: RecommendTrack[];
  fetchedAt: number;
  source: 'netease' | 'qq';
}

interface NeteaseTrackPayload {
  id?: number | string;
  name?: string;
  artists?: Array<{ name?: string }>;
}

interface NeteasePayload {
  result?: { tracks?: NeteaseTrackPayload[] };
}

interface QqSongPayload {
  songid?: number | string;
  songname?: string;
  singer?: Array<{ name?: string }>;
}

interface QqPayload {
  songlist?: Array<{ data?: QqSongPayload }>;
}

/** 单板块抓取结果：成功带真实榜单来源，失败保留旧缓存或回退预置 */
interface SectionResult {
  tracks: RecommendTrack[];
  source: RecommendSection['source'];
}

/**
 * 真实榜单服务（主进程）：
 * - 按板块配置拉取网易云 / QQ 公开榜单，解析为统一 RecommendTrack；
 * - 内存缓存 30 分钟，失败按板块独立回退预置数据，不写新缓存且保留旧缓存；
 * - 任何网络/解析异常都归一化为中文 warn 日志，不弹错、不阻塞首页。
 */
export class RankingService {
  /** 纯内存缓存，不落盘（Q-7） */
  private readonly cache = new Map<string, CachedRanking>();

  constructor(
    private readonly fetchJson: JsonFetcher = httpJson,
    private readonly now: () => number = Date.now,
    private readonly config: Record<string, SourceConfig> = RANKING_SOURCE_CONFIG,
    private readonly presets: RecommendSection[] = PRESET_SECTIONS,
  ) {}

  /**
   * 聚合四个板块。签名带 options 用于 P2 强制刷新；返回 Promise 是网络抓取的必然要求
   * （架构类图写作同步方法，此处按 IPC 实际链路调整为异步，接口名/语义不变）。
   */
  async getRankings(options: { force?: boolean } = {}): Promise<RecommendSection[]> {
    const force = options.force === true;
    if (force) {
      this.cache.clear();
    }
    return Promise.all(this.presets.map(async (preset) => {
      const sourceConfig = this.config[preset.id];
      if (!sourceConfig) {
        return { ...preset, source: 'preset' as const };
      }
      const result = await this.getSection(preset.id, sourceConfig, preset);
      return { ...preset, tracks: result.tracks, source: result.source };
    }));
  }

  /** P2：强制刷新入口（清空缓存后立即重拉） */
  refresh(): Promise<RecommendSection[]> {
    return this.getRankings({ force: true });
  }

  /** 缓存命中直接返回；未命中/过期才联网，失败不写新缓存 */
  private async getSection(
    id: string,
    sourceConfig: SourceConfig,
    preset: RecommendSection,
  ): Promise<SectionResult> {
    const cached = this.cache.get(id);
    if (cached && cached.tracks.length > 0 && this.now() - cached.fetchedAt < RANKING_CACHE_TTL_MS) {
      return { tracks: cached.tracks, source: cached.source };
    }
    return this.fetchWithFallback(id, sourceConfig, preset, cached);
  }

  /** 单板块抓取 + 失败回退；旧缓存存在时优先保留旧数据，否则用预置 */
  private async fetchWithFallback(
    id: string,
    sourceConfig: SourceConfig,
    preset: RecommendSection,
    cached?: CachedRanking,
  ): Promise<SectionResult> {
    try {
      const url = sourceConfig.provider === 'netease'
        ? `https://music.163.com/api/playlist/detail?id=${encodeURIComponent(String(sourceConfig.listId))}`
        : `https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=${encodeURIComponent(String(sourceConfig.listId))}&format=json`;
      const payload = await this.fetchJson<unknown>(url, {
        headers: { Referer: sourceConfig.referer },
        timeoutMs: RANKING_REQUEST_TIMEOUT_MS,
      });
      const tracks = sourceConfig.provider === 'netease'
        ? this.parseNetease(payload, id, sourceConfig.limit)
        : this.parseQq(payload, id, sourceConfig.limit);
      if (tracks.length === 0) {
        throw new Error('榜单返回空数据');
      }
      this.cache.set(id, { tracks, fetchedAt: this.now(), source: sourceConfig.provider });
      log.info(`[榜单] ${preset.title} 拉取成功：${tracks.length} 首（${sourceConfig.label}）`);
      return { tracks, source: sourceConfig.provider };
    } catch (error) {
      log.warn(`[榜单] ${preset.title} 拉取失败，已回退${cached ? '旧缓存' : '预置数据'}（${sourceConfig.label}）`, error);
      if (cached && cached.tracks.length > 0) {
        return { tracks: cached.tracks, source: cached.source };
      }
      return { tracks: preset.tracks, source: 'preset' };
    }
  }

  /** 网易云 playlist/detail → RecommendTrack */
  parseNetease(payload: unknown, sectionId: string, limit: number): RecommendTrack[] {
    const tracks = (payload as NeteasePayload | null)?.result?.tracks ?? [];
    const result: RecommendTrack[] = [];
    for (const [index, item] of tracks.entries()) {
      if (result.length >= limit) {
        break;
      }
      const title = String(item?.name ?? '').trim();
      if (!title) {
        continue;
      }
      const artist = String(item?.artists?.[0]?.name ?? '').trim() || '未知歌手';
      result.push({ id: `${sectionId}-netease-${index + 1}`, title, artist });
    }
    return result;
  }

  /** QQ fcg_v8_toplist_cp → RecommendTrack */
  parseQq(payload: unknown, sectionId: string, limit: number): RecommendTrack[] {
    const entries = (payload as QqPayload | null)?.songlist ?? [];
    const result: RecommendTrack[] = [];
    for (const [index, entry] of entries.entries()) {
      if (result.length >= limit) {
        break;
      }
      const title = String(entry?.data?.songname ?? '').trim();
      if (!title) {
        continue;
      }
      const artist = String(entry?.data?.singer?.[0]?.name ?? '').trim() || '未知歌手';
      result.push({ id: `${sectionId}-qq-${index + 1}`, title, artist });
    }
    return result;
  }
}
