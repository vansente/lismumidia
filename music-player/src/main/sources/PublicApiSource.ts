import { randomUUID } from 'node:crypto';
import type { Song } from '../../shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpJson } from '../utils/http';
import log from '../utils/logger';
import type { SettingsService } from '../services/SettingsService';

const SOURCE_ID = 'public-api';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const COMMONS_REFERER = 'https://commons.wikimedia.org/';

/** Wikimedia 实测可达性差：缩短超时并静默降级，作为聚合搜索中的兜底，不阻塞其他免费源 */
export const PUBLIC_API_SEARCH_TIMEOUT_MS = 5000;

interface CommonsPage {
  title: string;
  imageinfo?: Array<{ url: string; size?: number; mime?: string }>;
}

interface CommonsResponse {
  query?: { pages?: Record<string, CommonsPage> };
}

export interface PublicApiSourceDeps {
  settings: SettingsService;
}

/**
 * 公开接口音源：使用 Wikimedia Commons 免鉴权公开 API，
 * 只收录公共领域/开源许可音频，规避版权争议。接口不可用时返回空列表。
 */
export function createPublicApiSource(deps: PublicApiSourceDeps): MusicSource {
  const { settings } = deps;

  return {
    id: SOURCE_ID,
    name: '公开音源',
    description: '来自 Wikimedia Commons 的公共领域/开放许可音频，免登录可用',
    isEnabled: () => settings.get().enabledSources[SOURCE_ID] !== false,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const query = new URLSearchParams({
        action: 'query',
        format: 'json',
        generator: 'search',
        gsrsearch: `filetype:audio ${keyword}`,
        gsrnamespace: '6',
        gsrlimit: String(Math.min(options.pageSize ?? 20, 50)),
        prop: 'imageinfo',
        iiprop: 'url|size|mime',
      });
      try {
        const payload = await httpJson<CommonsResponse>(
          `${COMMONS_API}?${query.toString()}`,
          { timeoutMs: PUBLIC_API_SEARCH_TIMEOUT_MS },
        );
        const pages = Object.values(payload.query?.pages ?? {});
        return pages
          .filter((page) => Boolean(page.imageinfo?.[0]?.url))
          .map((page) => {
            const info = page.imageinfo as Array<{ url: string; size?: number; mime?: string }>;
            return {
              id: randomUUID(),
              title: page.title.replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
              artist: 'Wikimedia Commons',
              album: '公开音源',
              duration: 0,
              source: 'public' as const,
              sourceId: SOURCE_ID,
              rawUrl: info[0].url,
              size: info[0].size,
              addedAt: Date.now(),
            };
          });
      } catch (error) {
        log.warn('公开音源搜索失败，已降级为空结果', error);
        return [];
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      if (!song.rawUrl) {
        throw new SourceError('NOT_FOUND', '该公开音频缺少播放地址，请重新搜索');
      }
      return {
        url: song.rawUrl,
        headers: {
          Referer: COMMONS_REFERER,
          'User-Agent': DEFAULT_USER_AGENT,
        },
      };
    },
  };
}
