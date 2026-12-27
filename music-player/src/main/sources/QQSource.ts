import type { Song } from '../../shared/types/models';
import {
  SourceError,
  type MusicSource,
  type ResolvedTrack,
  type SearchOptions,
} from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpJson, httpRequest } from '../utils/http';
import log from '../utils/logger';
import type { SettingsService } from '../services/SettingsService';

/** QQ 音乐 sourceId（四平台内置聚合） */
export const QQ_SOURCE_ID = 'qq';

const REFERER = 'https://y.qq.com/';
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 30;
const SEARCH_TIMEOUT_MS = 8000;
const RESOLVE_TIMEOUT_MS = 8000;

/**
 * QQ 搜索候选端点（逐个尝试，首个返回非空 songlist 即采用）。
 * 主理人实测：client_search_cp 已失效；v8/fcg-bin/search_cp 当前返回 404；
 * **实测可用** 的是 soso/fcgi-bin/music_search_new_platform（HTTP 200，data.song.list[]）。
 * 保留 v8 端点作为候选，便于其恢复后自动生效，不伪造签名、不碰 VIP。
 */
export const QQ_SEARCH_ENDPOINTS: readonly string[] = [
  'https://c.y.qq.com/soso/fcgi-bin/music_search_new_platform',
  'https://c.y.qq.com/v8/fcg-bin/search_cp',
];

/** 公开播放直链拼装候选（不解密、不伪造签名）；实测公开 stream 需 vkey，取不到即中文降级 */
export const QQ_PLAY_URL_BUILDERS: readonly ((songmid: string) => string)[] = [
  (songmid) => `https://ws.stream.qqmusic.qq.com/C100${songmid}.m4a?fromtag=0&guid=0`,
  (songmid) => `https://ws.stream.qqmusic.qq.com/M500${songmid}.mp3?fromtag=0&guid=0`,
];

/** QQ songmid 形如 003BgwNZ3gUjR2（14 位，以 0 开头） */
const SONGMID_PATTERN = /^0[0-9A-Za-z]{13}$/;

/** songlist[] 直接字段 与 data 子结构 两种响应兼容（参照 RankingService QqPayload） */
export interface QqSongPayload {
  songname?: string;
  songname_hilight?: string;
  singer?: Array<{ name?: string }>;
  songmid?: string;
  interval?: number;
  albumname?: string;
  /** music_search_new_platform 结构：f 为竖线分隔字段，songmid 在索引 20 */
  fsong?: string;
  fsinger?: string;
  f?: string;
  singerMID?: string;
  /** 直接付费标记（只读公开搜索响应中的明确字段，不臆造 f 竖线索引） */
  fee?: number;
  pay_type?: number;
  privilege?: number;
  /** data 子结构包装（榜单/部分搜索端点） */
  data?: QqSongPayload;
}

/**
 * QQ 付费判定（UPGRADE5 REQ-5）：只读取真实响应中的直接字段 >0。
 * 绝不从 f 竖线字段猜测付费位——拿不到可靠标记时宁可漏过滤，由 resolve 阶段
 * SourceError('VIP_OR_PAID') 中文兜底，避免误杀可免费播放的歌曲。
 */
export function isQqPaidPayload(item: QqSongPayload): boolean {
  if (!item) {
    return false;
  }
  return (Number(item.fee ?? 0) > 0)
    || (Number(item.pay_type ?? 0) > 0)
    || (Number(item.privilege ?? 0) > 0);
}

export interface QqSearchResponse {
  code?: number;
  data?: {
    song?: { list?: QqSongPayload[] };
    songlist?: QqSongPayload[];
  };
  songlist?: QqSongPayload[];
}

/** 从 f 字段（竖线分隔，索引 20）提取 songmid；兼容直接字段 songmid */
function extractSongmid(item: QqSongPayload): string {
  const direct = (item.songmid ?? '').trim();
  if (SONGMID_PATTERN.test(direct)) {
    return direct;
  }
  if (item.f) {
    const parts = item.f.split('|');
    // 实测 music_search_new_platform：索引 20=songmid、21=singerMID、22=albummid
    const candidate = (parts[20] ?? '').trim();
    if (SONGMID_PATTERN.test(candidate)) {
      return candidate;
    }
  }
  return '';
}

/** 去掉 <span class="c_tx_highlight"> 等高亮标签 */
function stripHighlight(text: string | undefined): string {
  return (text ?? '').replace(/<[^>]+>/g, '').trim();
}

/**
 * QQ 搜索项 → 统一 Song（纯函数）：兼容 songlist[] 直接字段 / data 子结构 /
 * music_search_new_platform 的 f 竖线字段三种形态。无合法 songmid 返回 null。
 */
export function mapQqSong(item: QqSongPayload, addedAt = Date.now()): Song | null {
  const payload = item?.data ?? item;
  if (!payload) {
    return null;
  }
  // 搜索阶段只过滤明确的直接付费标记；拿不到标记的付费曲由 resolve 中文兜底
  if (isQqPaidPayload(payload) || isQqPaidPayload(item)) {
    return null;
  }
  const songmid = extractSongmid(payload);
  if (!songmid) {
    return null;
  }
  const parts = payload.f ? payload.f.split('|') : [];
  const title = stripHighlight(payload.songname ?? payload.songname_hilight)
    || stripHighlight(payload.fsong)
    || stripHighlight(parts[1]);
  if (!title) {
    return null;
  }
  const artist = (payload.singer ?? [])
    .map((entry) => (entry.name ?? '').trim())
    .filter(Boolean)
    .join(' / ')
    || stripHighlight(payload.fsinger)
    || stripHighlight(parts[3])
    || 'QQ音乐';
  const album = (payload.albumname ?? '').trim() || stripHighlight(parts[5]) || 'QQ音乐';
  const interval = Number(payload.interval ?? parts[7] ?? 0);
  return {
    id: `${QQ_SOURCE_ID}:${songmid}`,
    title,
    artist,
    album,
    duration: Number.isFinite(interval) && interval > 0 ? Math.round(interval) : 0,
    source: 'network',
    sourceId: QQ_SOURCE_ID,
    qqSongId: songmid,
    rawUrl: `${REFERER}n/ryqq/songDetail/${songmid}`,
    addedAt,
  };
}

/** 从任意候选响应结构中提取 songlist 数组 */
function extractSonglist(payload: QqSearchResponse): QqSongPayload[] {
  const list = payload?.data?.song?.list ?? payload?.data?.songlist ?? payload?.songlist ?? [];
  return Array.isArray(list) ? list : [];
}

export interface QQSourceDeps {
  settings: SettingsService;
}

/**
 * QQ 音乐「公开搜索源」：只读公开搜索接口补充中文歌；
 * resolve 仅尝试公开直链拼接口，拿不到即 SourceError('VIP_OR_PAID') 中文降级，
 * 不碰 VIP、不解密、不伪造签名。
 */
export function createQQSource(deps: QQSourceDeps): MusicSource {
  const { settings } = deps;

  /** 逐个候选端点尝试，首个返回非空结果即采用；全部失败抛 NETWORK */
  const searchWithCandidates = async (keyword: string, limit: number): Promise<Song[]> => {
    let lastError: unknown = null;
    for (const endpoint of QQ_SEARCH_ENDPOINTS) {
      try {
        const query = new URLSearchParams({
          w: keyword,
          format: 'json',
          n: String(limit),
          p: '1',
        });
        const payload = await httpJson<QqSearchResponse>(`${endpoint}?${query.toString()}`, {
          headers: { Referer: REFERER, 'User-Agent': DEFAULT_USER_AGENT },
          timeoutMs: SEARCH_TIMEOUT_MS,
        });
        const songs = extractSonglist(payload)
          .map((item) => mapQqSong(item))
          .filter((song): song is Song => song !== null);
        if (songs.length > 0) {
          return songs;
        }
      } catch (error) {
        lastError = error;
        log.warn(`QQ 搜索端点暂不可用：${endpoint}`, error);
      }
    }
    if (lastError) {
      throw new SourceError('NETWORK', 'QQ 音乐搜索暂不可用，请稍后重试');
    }
    return [];
  };

  /** 逐个候选直链尝试（Range 探测），首个返回 200/206 即采用；全部失败中文降级 */
  const resolvePlayableUrl = async (songmid: string): Promise<string> => {
    let lastError: unknown = null;
    for (const build of QQ_PLAY_URL_BUILDERS) {
      const url = build(songmid);
      try {
        await httpRequest(url, {
          headers: { Referer: REFERER, Range: 'bytes=0-1023' },
          timeoutMs: RESOLVE_TIMEOUT_MS,
        });
        return url;
      } catch (error) {
        lastError = error;
        log.warn(`QQ 公开直链不可用：${url}`, error);
      }
    }
    if (lastError) {
      log.warn('QQ 公开直链均不可用，已中文降级', lastError);
    }
    throw new SourceError('VIP_OR_PAID', '该 QQ 歌曲暂无法免费播放，请更换其他歌曲或音源');
  };

  return {
    id: QQ_SOURCE_ID,
    name: 'QQ音乐',
    description: '只读 QQ 公开搜索接口补充中文歌曲；仅公开直链可播，无 VIP/签名破解',
    isEnabled: () => settings.get().enabledSources[QQ_SOURCE_ID] !== false,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, options.pageSize ?? DEFAULT_SEARCH_LIMIT));
      try {
        return await searchWithCandidates(keyword.trim(), limit);
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('QQ 音乐搜索失败', error);
        throw new SourceError('NETWORK', 'QQ 音乐搜索失败，请检查网络或稍后重试');
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      const songmid = (song.qqSongId ?? '').trim()
        || (song.id.startsWith(`${QQ_SOURCE_ID}:`) ? song.id.slice(QQ_SOURCE_ID.length + 1) : '');
      if (!SONGMID_PATTERN.test(songmid)) {
        throw new SourceError('PARSE', '缺少 QQ 歌曲标识，无法解析播放地址');
      }
      const url = await resolvePlayableUrl(songmid);
      return { url, headers: { Referer: REFERER } };
    },
  };
}
