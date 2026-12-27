import type { Song } from '../../shared/types/models';
import {
  SourceError,
  type MusicSource,
  type ResolvedTrack,
  type SearchOptions,
} from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpJson } from '../utils/http';
import log from '../utils/logger';

/** 搜索专用 sourceId：不是音源 Tab，也不引入任何 Cookie/VIP 配置 */
export const NETEASE_SEARCH_SOURCE_ID = 'netease-search';

const API_BASE = 'https://music.163.com';
const REFERER = `${API_BASE}/`;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 30;
const SEARCH_TIMEOUT_MS = 8000;
const RESOLVE_TIMEOUT_MS = 8000;

/** 免费音频 CDN 域名；只接受公开直链，不解析任何加密/签名地址 */
const FREE_AUDIO_HOST = /(^|\.)music\.126\.net$/i;

interface NeteaseArtist {
  name?: string;
}

interface NeteaseAlbum {
  name?: string;
  picUrl?: string;
}

interface NeteaseSearchSong {
  id?: number;
  name?: string;
  artists?: NeteaseArtist[];
  album?: NeteaseAlbum;
  /** 毫秒 */
  duration?: number;
  /** 1=仅 VIP/付费可听，直接跳过，不尝试任何绕过 */
  fee?: number;
}

interface NeteaseSearchResponse {
  result?: { songs?: NeteaseSearchSong[] };
}

/** 判断公开 outer/url 重定向目标是否为免费音频 CDN 直链 */
export function isNeteaseFreeAudioUrl(location: string): boolean {
  try {
    const url = new URL(location, API_BASE);
    return (url.protocol === 'https:' || url.protocol === 'http:') && FREE_AUDIO_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * 公开搜索结果 → 统一 Song。
 * id 使用稳定身份键（而非随机 UUID），使聚合搜索与历史/曲库能按同一首歌去重。
 * fee=1 的付费歌曲直接跳过，不展示、不尝试破解。
 */
export function mapNeteaseSearchSong(item: NeteaseSearchSong, addedAt = Date.now()): Song | null {
  if (typeof item.id !== 'number' || !Number.isFinite(item.id) || item.id <= 0 || item.fee === 1) {
    return null;
  }
  const title = (item.name ?? '').trim();
  if (!title) {
    return null;
  }
  const id = String(item.id);
  const artist = (item.artists ?? []).map((entry) => (entry.name ?? '').trim()).filter(Boolean).join(' / ');
  const cover = (item.album?.picUrl ?? '').trim();
  return {
    id: `${NETEASE_SEARCH_SOURCE_ID}:${id}`,
    title,
    artist: artist || '网易云音乐',
    album: (item.album?.name ?? '').trim() || '网易云音乐',
    duration: Math.max(0, Math.round((item.duration ?? 0) / 1000)),
    source: 'network',
    sourceId: NETEASE_SEARCH_SOURCE_ID,
    neteaseSearchId: id,
    rawUrl: `${API_BASE}/song?id=${id}`,
    coverPath: /^https?:\/\//i.test(cover) ? cover : undefined,
    addedAt,
  };
}

/**
 * 网易云「搜索源」：只读公开 /api/search/get/web 让中文歌进入聚合搜索；
 * resolve 仅使用公开 outer/url 的免费直链，拿不到就返回中文 SourceError。
 * 未恢复音源 Tab、未引入任何 Cookie 配置、未调用任何签名/VIP 接口。
 */
export function createNeteaseSearchSource(): MusicSource {
  return {
    id: NETEASE_SEARCH_SOURCE_ID,
    name: '网易云搜索',
    description: '只读公开搜索接口，补充中文歌曲；仅免费直链可播放，无音源 Tab / Cookie / VIP 配置',
    // 启用开关统一由 SourceManager 读取 settings.enabledSources；无独立 Cookie 配置
    isEnabled: () => true,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, options.pageSize ?? DEFAULT_SEARCH_LIMIT));
      const page = Math.max(1, options.page ?? 1);
      const query = new URLSearchParams({
        s: keyword.trim(),
        type: '1',
        offset: String((page - 1) * limit),
        limit: String(limit),
      });
      try {
        const payload = await httpJson<NeteaseSearchResponse>(
          `${API_BASE}/api/search/get/web?${query.toString()}`,
          { headers: { Referer: REFERER, 'User-Agent': DEFAULT_USER_AGENT }, timeoutMs: SEARCH_TIMEOUT_MS },
        );
        const songs = (payload?.result?.songs ?? [])
          .map((item) => mapNeteaseSearchSong(item))
          .filter((song): song is Song => song !== null);
        return songs;
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('网易云搜索失败', error);
        throw new SourceError('NETWORK', '网易云搜索失败，请检查网络或稍后重试');
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      const id = song.neteaseSearchId ?? (song.id.startsWith(`${NETEASE_SEARCH_SOURCE_ID}:`)
        ? song.id.slice(NETEASE_SEARCH_SOURCE_ID.length + 1)
        : '');
      if (!id) {
        throw new SourceError('PARSE', '缺少网易云歌曲标识，无法解析播放地址');
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), RESOLVE_TIMEOUT_MS);
      try {
        const response = await fetch(`${API_BASE}/song/media/outer/url?id=${encodeURIComponent(id)}.mp3`, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': DEFAULT_USER_AGENT,
            Referer: REFERER,
            Accept: '*/*',
          },
          signal: controller.signal,
        });
        const location = response.headers.get('location') ?? '';
        if (response.status >= 300 && response.status < 400 && isNeteaseFreeAudioUrl(location)) {
          // REQ-4 排查点 1/2：302 目标为 http CDN（如 m701.music.126.net），
          // 绝不可直接交给渲染层 <audio>（file:// / https 下混合内容拦截）；
          // 这里只返回给主进程 StreamProxyService，由 net.request 注入 Referer 后回环代理。
          log.info(`[网易云] 免费直链解析成功 id=${id}，上游 CDN=${new URL(location, API_BASE).hostname}，Referer 已注入代理请求头`);
          return { url: location, headers: { Referer: REFERER } };
        }
        // 付费/受限/无地址一律中文降级，不碰 VIP、不伪造签名
        throw new SourceError('VIP_OR_PAID', '该歌曲暂无法免费播放，请更换其他歌曲或音源');
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('网易云免费播放地址解析失败', error);
        throw new SourceError('NETWORK', '网易云播放地址解析失败，请检查网络或稍后重试');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
