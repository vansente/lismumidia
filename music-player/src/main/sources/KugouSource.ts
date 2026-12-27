import type { Song } from '../../shared/types/models';
import {
  SourceError,
  type MusicSource,
  type ResolvedTrack,
  type SearchOptions,
} from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpJson } from '../utils/http';
import log from '../utils/logger';
import type { SettingsService } from '../services/SettingsService';

/** 酷狗音乐 sourceId（四平台内置聚合） */
export const KUGOU_SOURCE_ID = 'kugou';

const SEARCH_ENDPOINT = 'https://songsearch.kugou.com/song_search_v2';
const PLAY_INFO_ENDPOINT = 'https://m.kugou.com/app/i/getSongInfo.php';
const REFERER = 'https://www.kugou.com/';
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 30;
const TIMEOUT_MS = 8000;

export interface KugouSongPayload {
  SongName?: string;
  SingerName?: string;
  FileHash?: string;
  AlbumName?: string;
  Duration?: number;
  Bitrate?: number;
  ExtName?: string;
  /** 付费标记：>0 为付费/特权曲，跳过不碰 */
  PayType?: number;
  /** 搜索接口可能返回的备用付费字段（大小写两种形态） */
  Privilege?: number;
  privilege?: number;
}

/**
 * 酷狗付费判定（UPGRADE5 REQ-5）：PayType / Privilege / privilege 任一 >0 即跳过。
 * 只做只读过滤，不解密、不碰 VIP。
 */
export function isKugouPaidPayload(item: KugouSongPayload): boolean {
  if (!item) {
    return false;
  }
  return (Number(item.PayType ?? 0) > 0)
    || (Number(item.Privilege ?? 0) > 0)
    || (Number(item.privilege ?? 0) > 0);
}

interface KugouSearchResponse {
  status?: number;
  data?: { lists?: KugouSongPayload[] };
}

interface KugouPlayInfoResponse {
  status?: number;
  errcode?: number;
  pay_type?: number;
  privilege?: number;
  url?: string;
  backup_url?: string[];
}

/**
 * 酷狗搜索项 → 统一 Song（纯函数）。无 FileHash 或付费曲返回 null。
 * 实测样例：SongName='难却 (DJ0.8X版)'、SingerName='云南权妹'、FileHash='9B58...'。
 */
export function mapKugouSong(item: KugouSongPayload, addedAt = Date.now()): Song | null {
  const fileHash = (item?.FileHash ?? '').trim();
  const title = (item?.SongName ?? '').trim();
  if (!fileHash || !title || isKugouPaidPayload(item)) {
    return null;
  }
  const duration = Number(item.Duration ?? 0);
  return {
    id: `${KUGOU_SOURCE_ID}:${fileHash}`,
    title,
    artist: (item.SingerName ?? '').trim() || '酷狗音乐',
    album: (item.AlbumName ?? '').trim() || '酷狗音乐',
    duration: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 0,
    bitrate: Number.isFinite(Number(item.Bitrate)) ? Number(item.Bitrate) : undefined,
    source: 'network',
    sourceId: KUGOU_SOURCE_ID,
    kugouFileHash: fileHash,
    rawUrl: `${REFERER}song/#hash=${fileHash}`,
    addedAt,
  };
}

export interface KugouSourceDeps {
  settings: SettingsService;
}

/**
 * 酷狗「公开搜索源」：song_search_v2 只读公开搜索；
 * resolve 用公开播放信息接口按 FileHash 拼公开直链（实测 m.kugou.com/app/i/getSongInfo.php
 * 返回 url/backup_url，Range 206 + ID3 真实 MP3），拿不到即中文降级，不解密、不碰 VIP。
 */
export function createKugouSource(deps: KugouSourceDeps): MusicSource {
  const { settings } = deps;

  return {
    id: KUGOU_SOURCE_ID,
    name: '酷狗音乐',
    description: '只读酷狗公开搜索接口补充中文歌曲；公开直链可播，无解密/VIP 破解',
    isEnabled: () => settings.get().enabledSources[KUGOU_SOURCE_ID] !== false,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const pagesize = Math.max(1, Math.min(MAX_SEARCH_LIMIT, options.pageSize ?? DEFAULT_SEARCH_LIMIT));
      const query = new URLSearchParams({
        keyword: keyword.trim(),
        page: String(options.page ?? 1),
        pagesize: String(pagesize),
      });
      try {
        const payload = await httpJson<KugouSearchResponse>(`${SEARCH_ENDPOINT}?${query.toString()}`, {
          headers: { Referer: REFERER, 'User-Agent': DEFAULT_USER_AGENT },
          timeoutMs: TIMEOUT_MS,
        });
        return (payload?.data?.lists ?? [])
          .map((item) => mapKugouSong(item))
          .filter((song): song is Song => song !== null);
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('酷狗搜索失败', error);
        throw new SourceError('NETWORK', '酷狗音乐搜索失败，请检查网络或稍后重试');
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      const fileHash = (song.kugouFileHash ?? '').trim()
        || (song.id.startsWith(`${KUGOU_SOURCE_ID}:`) ? song.id.slice(KUGOU_SOURCE_ID.length + 1) : '');
      if (!fileHash) {
        throw new SourceError('PARSE', '缺少酷狗歌曲标识，无法解析播放地址');
      }
      const query = new URLSearchParams({ cmd: 'playInfo', hash: fileHash });
      try {
        const info = await httpJson<KugouPlayInfoResponse>(`${PLAY_INFO_ENDPOINT}?${query.toString()}`, {
          headers: { Referer: REFERER, 'User-Agent': DEFAULT_USER_AGENT },
          timeoutMs: TIMEOUT_MS,
        });
        // 付费/受限曲一律中文降级，不碰 VIP
        if (
          info?.status !== 1
          || info.errcode !== 0
          || (info.pay_type ?? 0) > 0
          || (info.privilege ?? 0) > 0
        ) {
          throw new SourceError('VIP_OR_PAID', '该酷狗歌曲暂无法免费播放，请更换其他歌曲或音源');
        }
        const url = (info.url ?? '').trim() || (info.backup_url ?? []).find((entry) => Boolean(entry?.trim())) || '';
        if (!url) {
          throw new SourceError('VIP_OR_PAID', '该酷狗歌曲暂无法免费播放，请更换其他歌曲或音源');
        }
        return { url, headers: { Referer: REFERER } };
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('酷狗播放地址解析失败', error);
        throw new SourceError('NETWORK', '酷狗播放地址解析失败，请检查网络或稍后重试');
      }
    },
  };
}
