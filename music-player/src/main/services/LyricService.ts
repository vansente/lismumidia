import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { Lyric, LyricCandidate, Song } from '../../shared/types/models';
import { parseLrc } from '../../shared/utils/lrc';
import {
  mergeCandidates,
  rankLyricCandidates,
  toLrclibCandidate,
  toNeteaseCandidate,
} from '../../shared/utils/lyricCandidates';
import { songIdentityKey } from '../../shared/utils/libraryIdentity';
import { cleanTitleForLyricSearch } from '../../shared/utils/lyricTitle';
import { httpJson, httpText } from '../utils/http';
import log from '../utils/logger';
import type { DatabaseService } from './DatabaseService';

interface LrclibResponse {
  syncedLyrics?: string;
  plainLyrics?: string;
  instrumental?: boolean;
}

/** LRCLIB /api/search 返回的单条结果（比 /api/get 多 trackName/duration 等字段） */
interface LrclibSearchResult extends LrclibResponse {
  trackName?: string;
  artistName?: string;
  duration?: number;
}

/** 网易云公开歌词接口响应：仅读取歌名搜索元数据与 lrc.lyric，不涉及播放音源/鉴权 */
interface NeteaseSearchResponse {
  result?: {
    songs?: Array<{
      id?: number;
      name?: string;
      artists?: Array<{ name?: string }>;
      album?: { name?: string };
      /** 毫秒 */
      duration?: number;
    }>;
  };
}

interface NeteaseLyricResponse {
  lrc?: { lyric?: string };
}

/** 国内可达的歌词源（网易云公开接口）；LRCLIB 仅作为国外网络环境的最后兜底 */
const NETEASE_BASE = 'https://music.163.com';
const LRCLIB_BASE = 'https://lrclib.net';

/**
 * 自动/手动两套超时预算（Q-3）：
 * - auto（切歌自动拉取）：网易云 4s，总预算 4s，不自动等待国外 LRCLIB 的长预算；
 *   LRCLIB 仅在网易云快速返回空结果且总预算仍有剩余时才尝试，并由总预算统一中止。
 * - manual（按钮强制检索）：保留网易云 7s / LRCLIB 8s 的宽预算以保证命中率。
 */
export interface LyricTimeoutProfile {
  netease: number;
  lrclib: number;
  allowLrclib: boolean;
  /** 整条自动链路的总预算；0 表示不设总预算（手动路径沿用旧行为） */
  totalBudgetMs: number;
}

export const LYRIC_TIMEOUT_PROFILES = {
  auto: { netease: 4000, lrclib: 8000, allowLrclib: false, totalBudgetMs: 4000 },
  manual: { netease: 7000, lrclib: 8000, allowLrclib: true, totalBudgetMs: 0 },
} as const;

/** 兼容旧导出：旧测试/旧调用方引用 manual 的 7s/8s 预算 */
export const LYRIC_SOURCE_TIMEOUTS = LYRIC_TIMEOUT_PROFILES.manual;

/** 自动路径在总预算耗尽前至少保留这么多毫秒才值得再试兜底源 */
const MIN_AUTO_FALLBACK_BUDGET_MS = 300;

/** 网易云搜索取多条候选：个别热门歌曲首个 id 的 lrc.lyric 为空，需换候选再试 */
const NETEASE_SEARCH_LIMIT = 5;
const NETEASE_MAX_LYRIC_CANDIDATES = 3;

/** 多候选检索：网易云搜索 limit=10、逐条取前 5 个 id；合并后候选上限 8 */
const NETEASE_CANDIDATE_SEARCH_LIMIT = 10;
const NETEASE_MAX_CANDIDATE_IDS = 5;
const LYRIC_CANDIDATE_LIMIT = 8;

/** 时长差值小于 5 秒视为同一条目（用于 LRCLIB /api/search 最优结果挑选） */
const DURATION_MATCH_TOLERANCE_SECONDS = 5;

/**
 * 从 LRCLIB /api/search 模糊搜索结果中挑选最优条目（纯函数，便于单测）：
 * 优先 syncedLyrics 非空的条目，其次 plainLyrics 非空；
 * 每一优先级内，若歌曲有时长则优先挑 duration 差值 < 5 秒的条目，否则取首个。
 */
export function pickBestLrclibResult(
  results: LrclibSearchResult[] | undefined,
  durationSeconds: number,
): LrclibResponse | null {
  const list = (results ?? []).filter(
    (item) => Boolean(item.syncedLyrics?.trim()) || Boolean(item.plainLyrics?.trim()),
  );
  if (list.length === 0) {
    return null;
  }
  const withSynced = list.filter((item) => Boolean(item.syncedLyrics?.trim()));
  const withPlain = list.filter((item) => !item.syncedLyrics?.trim() && Boolean(item.plainLyrics?.trim()));

  const pick = (pool: LrclibSearchResult[]): LrclibSearchResult | null => {
    if (pool.length === 0) {
      return null;
    }
    if (durationSeconds > 0) {
      const near = pool.find(
        (item) => Math.abs((item.duration ?? 0) - durationSeconds) < DURATION_MATCH_TOLERANCE_SECONDS,
      );
      if (near) {
        return near;
      }
    }
    return pool[0];
  };

  return pick(withSynced) ?? pick(withPlain);
}

/**
 * 歌词缓存身份键：网络歌曲每次搜索 song.id 都会变化，按 id 缓存无法跨搜索复用。
 * 用全应用统一的曲目身份键（平台稳定 id / 音源+标题+歌手+专辑）生成独立缓存 key，
 * 使「下次播放同一首歌」能直接命中，无需重复联网检索。
 */
export function lyricIdentityCacheKey(song: Song): string {
  return `key:${songIdentityKey(song)}`;
}

/**
 * 歌词服务：本地同名 lrc → 联网多源降级 → 缓存。
 * 联网顺序：网易云公开歌词 API（国内可达） → LRCLIB（国外兜底）；
 * 任何单一源失败都静默尝试下一个，全部失败才返回 source='none'。
 */
export class LyricService {
  /** 候选会话缓存：每次 searchOnlineCandidates 前重置，选中时据此重建 Lyric（避免 lines 二次过 IPC） */
  private readonly candidateById = new Map<string, LyricCandidate>();

  constructor(private readonly db: DatabaseService) {}

  async getForSong(song: Song): Promise<Lyric> {
    // 1) 按 songId 命中（原有行为）
    const cached = this.db.getLyric(song.id);
    if (cached) {
      return cached;
    }
    // 2) 按曲目身份键命中（网络歌曲 song.id 变化后仍能复用）
    const identityKey = lyricIdentityCacheKey(song);
    if (identityKey !== song.id) {
      const byIdentity = this.db.getLyric(identityKey);
      if (byIdentity) {
        // 把 songId 换回当前曲目的 id，保证 UI 与桌面歌词按当前 id 匹配
        return { ...byIdentity, songId: song.id };
      }
    }

    const local = await this.readLocalLrc(song);
    if (local && local.lines.length > 0) {
      this.saveBoth(song, local);
      return local;
    }

    const online = await this.fetchOnline(song, LYRIC_TIMEOUT_PROFILES.auto);
    if (online && online.lines.length > 0) {
      this.saveBoth(song, online);
      return online;
    }

    return { songId: song.id, lines: [], offsetMs: 0, source: 'none' };
  }

  /**
   * 用户主动「联网检索歌词」：忽略现有缓存直接联网检索并缓存。
   * 失败时返回 source='none'，不抛错，由调用方提示用户。
   */
  async searchOnline(song: Song): Promise<Lyric> {
    const online = await this.fetchOnline(song, LYRIC_TIMEOUT_PROFILES.manual);
    if (online && online.lines.length > 0) {
      this.saveBoth(song, online);
      return online;
    }
    return { songId: song.id, lines: [], offsetMs: 0, source: 'none' };
  }

  /**
   * 手动「检索歌词」专用多候选流（忽略缓存）：
   * 网易云 search limit=10 → 取前 5 个 id 逐取 lrc → 合并 LRCLIB /api/search → 去重上限 8 → 排序。
   * 每次检索前重置候选会话缓存，并把排序后的候选存入 candidateById 供 selectCandidate 重建 Lyric。
   */
  async searchOnlineCandidates(song: Song): Promise<LyricCandidate[]> {
    this.candidateById.clear();
    if (!song?.title) {
      return [];
    }
    const trackName = cleanTitleForLyricSearch(song.title);
    const netease = await this.fetchNeteaseCandidates(song, trackName);
    const lrclib = await this.fetchLrclibCandidates(song, trackName);
    const merged = mergeCandidates(netease, lrclib, LYRIC_CANDIDATE_LIMIT);
    const ranked = rankLyricCandidates(merged, song);
    for (const candidate of ranked) {
      this.candidateById.set(candidate.id, candidate);
    }
    return ranked;
  }

  /**
   * 选中候选：从当次检索会话缓存取候选 → 重建 Lyric → 双写缓存（songId + 身份键）→ 返回。
   * 仅当次检索会话有效；失效抛中文错误由前端提示重新检索。
   */
  async selectCandidate(song: Song, candidateId: string): Promise<Lyric> {
    const candidate = this.candidateById.get(candidateId);
    if (!candidate) {
      throw new Error('候选歌词已失效，请重新检索');
    }
    const lyric: Lyric = {
      songId: song.id,
      lines: candidate.lines,
      offsetMs: candidate.offsetMs,
      source: 'online',
    };
    this.saveBoth(song, lyric);
    return lyric;
  }

  /** 网易云多候选：search limit=10 保留完整元数据，按 id 去重取前 5 个，逐个取 lrc 映射为候选 */
  private async fetchNeteaseCandidates(song: Song, trackName: string): Promise<LyricCandidate[]> {
    const headers = { Referer: `${NETEASE_BASE}/` };
    const timeoutMs = LYRIC_TIMEOUT_PROFILES.manual.netease;
    try {
      const query = new URLSearchParams({
        s: trackName,
        type: '1',
        offset: '0',
        limit: String(NETEASE_CANDIDATE_SEARCH_LIMIT),
      });
      const search = await httpJson<NeteaseSearchResponse>(
        `${NETEASE_BASE}/api/search/get/web?${query.toString()}`,
        { timeoutMs, headers },
      );
      const songs = search?.result?.songs ?? [];
      const seen = new Set<number>();
      const ids: number[] = [];
      for (const item of songs) {
        if (typeof item.id === 'number' && !seen.has(item.id)) {
          seen.add(item.id);
          ids.push(item.id);
          if (ids.length >= NETEASE_MAX_CANDIDATE_IDS) {
            break;
          }
        }
      }
      const candidates: LyricCandidate[] = [];
      for (const id of ids) {
        try {
          const lyricUrl = `${NETEASE_BASE}/api/song/lyric?id=${encodeURIComponent(String(id))}&lv=1&kv=1&tv=-1`;
          const payload = await httpJson<NeteaseLyricResponse>(lyricUrl, { timeoutMs, headers });
          const meta = songs.find((item) => item.id === id) ?? {};
          const candidate = toNeteaseCandidate({
            id,
            title: meta.name ?? '',
            artist: (meta.artists ?? []).map((entry) => (entry.name ?? '').trim()).filter(Boolean).join(' / '),
            album: meta.album?.name ?? '',
            durationMs: meta.duration ?? 0,
            lrcText: payload?.lrc?.lyric ?? '',
          });
          if (candidate) {
            candidates.push(candidate);
          }
        } catch (error) {
          log.warn(`网易云候选 id=${id} 歌词获取失败（track=${trackName}），跳过`, error);
        }
      }
      return candidates;
    } catch (error) {
      log.warn(`网易云候选搜索失败（track=${trackName}），降级为空`, error);
      return [];
    }
  }

  /** LRCLIB 多候选：/api/search 已含 trackName/artistName/duration，映射为补充候选 */
  private async fetchLrclibCandidates(song: Song, trackName: string): Promise<LyricCandidate[]> {
    const timeoutMs = LYRIC_TIMEOUT_PROFILES.manual.lrclib;
    try {
      const query = new URLSearchParams({ track_name: trackName });
      const results = await httpJson<LrclibSearchResult[]>(
        `${LRCLIB_BASE}/api/search?${query.toString()}`,
        { timeoutMs },
      );
      const candidates: LyricCandidate[] = [];
      for (const item of results ?? []) {
        const text = item.syncedLyrics?.trim()
          ? item.syncedLyrics
          : (item.plainLyrics ? `[00:00.00]${item.plainLyrics.replace(/\n/g, ' ')}` : '');
        const candidate = toLrclibCandidate({
          trackName: item.trackName ?? '',
          artistName: item.artistName ?? '',
          duration: item.duration ?? 0,
          text,
        });
        if (candidate) {
          candidates.push(candidate);
          if (candidates.length >= LYRIC_CANDIDATE_LIMIT) {
            break;
          }
        }
      }
      return candidates;
    } catch (error) {
      log.warn(`LRCLIB 候选搜索失败（track=${trackName}），降级为空`, error);
      return [];
    }
  }

  /** 同时按 songId 与曲目身份键缓存，双写失败不影响主流程 */
  private saveBoth(song: Song, lyric: Lyric): void {
    this.db.saveLyric(lyric);
    const identityKey = lyricIdentityCacheKey(song);
    if (identityKey !== song.id) {
      try {
        this.db.saveLyric({ ...lyric, songId: identityKey });
      } catch {
        // 身份键缓存写入失败不影响按 id 的缓存
      }
    }
  }

  /** 读取同目录同名 .lrc 文件 */
  private async readLocalLrc(song: Song): Promise<Lyric | null> {
    if (!song.filePath) {
      return null;
    }
    const lrcPath = join(
      dirname(song.filePath),
      `${basename(song.filePath, extname(song.filePath))}.lrc`,
    );
    try {
      const text = await readFile(lrcPath, 'utf-8');
      const parsed = parseLrc(text);
      return {
        songId: song.id,
        lines: parsed.lines,
        offsetMs: parsed.offsetMs,
        source: parsed.lines.length > 0 ? 'local' : 'none',
      };
    } catch {
      return null;
    }
  }

  /** LRC 文本 → Lyric（复用统一解析器，任何源拿到的文本都走这里） */
  private lyricFromText(song: Song, text: string): Lyric | null {
    if (!text?.trim()) {
      return null;
    }
    const parsed = parseLrc(text);
    if (parsed.lines.length === 0) {
      return null;
    }
    return {
      songId: song.id,
      lines: parsed.lines,
      offsetMs: parsed.offsetMs,
      source: 'online',
    };
  }

  /**
   * 主源：网易云公开歌词 API（只读公开数据）。
   * 搜索拿多个候选 id → 依次取 lrc.lyric，首个为空/失败时静默换下一个；
   * 所有请求共享 budgetMs 预算，全部失败返回 null 由调用方降级到 LRCLIB。
   */
  private async fetchNetease(
    song: Song,
    trackName: string,
    budgetMs: number,
    signal?: AbortSignal,
  ): Promise<Lyric | null> {
    const headers = { Referer: `${NETEASE_BASE}/` };
    const deadline = Date.now() + budgetMs;
    // 首个请求始终拿到完整预算：避免同一毫秒边界上 deadline-Date.now() 变成 6999
    // 这类 1ms 抖动让「7s 预算」的既有断言偶发失败。
    let firstRequest = true;
    const remainingTimeout = (): number => {
      if (firstRequest) {
        firstRequest = false;
        return budgetMs;
      }
      return Math.max(1000, Math.min(budgetMs, deadline - Date.now()));
    };
    try {
      const query = new URLSearchParams({
        s: trackName,
        type: '1',
        offset: '0',
        limit: String(NETEASE_SEARCH_LIMIT),
      });
      const search = await httpJson<NeteaseSearchResponse>(
        `${NETEASE_BASE}/api/search/get/web?${query.toString()}`,
        { timeoutMs: remainingTimeout(), headers, ...(signal ? { signal } : {}) },
      );
      const candidates = (search?.result?.songs ?? [])
        .map((item) => item.id)
        .filter((id): id is number => typeof id === 'number')
        .slice(0, NETEASE_MAX_LYRIC_CANDIDATES);
      if (candidates.length === 0) {
        log.warn(`网易云公开歌词搜索无结果（track=${trackName}），降级到下一歌词源`);
        return null;
      }

      for (const songId of candidates) {
        if (Date.now() >= deadline) {
          break;
        }
        try {
          const lyricUrl = `${NETEASE_BASE}/api/song/lyric?id=${encodeURIComponent(String(songId))}&lv=1&kv=1&tv=-1`;
          const payload = await httpJson<NeteaseLyricResponse>(lyricUrl, {
            timeoutMs: remainingTimeout(),
            headers,
            ...(signal ? { signal } : {}),
          });
          const lyric = this.lyricFromText(song, payload?.lrc?.lyric ?? '');
          if (lyric) {
            return lyric;
          }
          log.warn(`网易云歌词 id=${songId} 为空（track=${trackName}），尝试下一候选`);
        } catch (error) {
          log.warn(`网易云歌词 id=${songId} 请求失败（track=${trackName}），尝试下一候选`, error);
        }
      }
      log.warn(`网易云公开歌词各候选均无可用歌词（track=${trackName}），降级到下一歌词源`);
      return null;
    } catch (error) {
      log.warn(`网易云公开歌词请求失败（track=${trackName}），降级到下一歌词源`, error);
      return null;
    }
  }

  /** LRCLIB payload（synced / plain）→ Lyric；plain 转单行 LRC 后复用 parseLrc */
  private lyricFromLrclib(song: Song, payload: LrclibResponse): Lyric | null {
    let text = payload.syncedLyrics ?? '';
    if (!text && payload.plainLyrics) {
      text = `[00:00.00]${payload.plainLyrics.replace(/\n/g, ' ')}`;
    }
    return this.lyricFromText(song, text);
  }

  /**
   * 兜底源：LRCLIB 公开歌词接口（国外网络可达）。
   * /api/get 精确匹配（先带 artist，再去掉）→ /api/search 模糊搜索。
   */
  private async fetchLrclib(
    song: Song,
    trackName: string,
    artistName: string,
    albumName: string,
    budgetMs: number,
    signal?: AbortSignal,
  ): Promise<Lyric | null> {
    const timeoutMs = budgetMs;
    const requestOptions = () => ({ timeoutMs, ...(signal ? { signal } : {}) });

    const getAttempts: Array<Record<string, string>> = [
      {
        track_name: trackName,
        ...(artistName ? { artist_name: artistName } : {}),
        ...(albumName ? { album_name: albumName } : {}),
      },
      { track_name: trackName },
    ];
    for (const params of getAttempts) {
      try {
        const payload = await httpJson<LrclibResponse>(
          `${LRCLIB_BASE}/api/get?${new URLSearchParams(params).toString()}`,
          requestOptions(),
        );
        const lyric = this.lyricFromLrclib(song, payload);
        if (lyric) {
          return lyric;
        }
        log.warn(`LRCLIB 精确匹配无歌词（track=${trackName}），尝试下一策略`);
      } catch (error) {
        log.warn(`LRCLIB /api/get 请求失败（track=${trackName}），尝试下一策略`, error);
      }
    }

    try {
      const query = new URLSearchParams({ track_name: trackName });
      const results = await httpJson<LrclibSearchResult[]>(
        `${LRCLIB_BASE}/api/search?${query.toString()}`,
        requestOptions(),
      );
      const best = pickBestLrclibResult(results, song.duration);
      const lyric = best ? this.lyricFromLrclib(song, best) : null;
      if (lyric) {
        return lyric;
      }
      log.warn(`LRCLIB 模糊搜索无可用歌词（track=${trackName}）`);
    } catch (error) {
      log.warn(`LRCLIB /api/search 模糊搜索失败（track=${trackName}）`, error);
    }
    return null;
  }

  /**
   * 联网多源降级：国内可达源在前，LRCLIB 兜底在后。
   * 单源任何异常/空结果都静默继续，全部失败返回 null（由调用方给出 source='none'）。
   */
  private async fetchOnline(song: Song, profile: LyricTimeoutProfile): Promise<Lyric | null> {
    if (!song.title) {
      return null;
    }
    // 网络音源标题是原始视频标题，必须清理噪声后才可能命中歌词库
    const trackName = cleanTitleForLyricSearch(song.title);
    const artistName = song.artist?.trim() ?? '';
    const albumName = song.album?.trim() ?? '';

    // 自动路径用总预算统一中止所有请求；手动路径不设总预算，沿用 7s/8s 宽松策略
    const controller = new AbortController();
    const deadline = Date.now() + profile.totalBudgetMs;
    const timer = profile.totalBudgetMs > 0
      ? setTimeout(() => controller.abort(), profile.totalBudgetMs)
      : null;
    try {
      const netease = await this.fetchNetease(song, trackName, profile.netease, controller.signal);
      if (netease) {
        return netease;
      }
      // 自动路径总预算耗尽即返回 none，不自动等待国外 LRCLIB 的长预算
      if (!profile.allowLrclib
        && (controller.signal.aborted || Date.now() >= deadline - MIN_AUTO_FALLBACK_BUDGET_MS)) {
        return null;
      }
      // 必须 await 后再返回：若直接 return promise，finally 会在 promise settle 前
      // 提前 clearTimeout 掉总预算定时器，使自动路径退化成等待 LRCLIB 的 8s 预算。
      const fallback = await this.fetchLrclib(
        song,
        trackName,
        artistName,
        albumName,
        profile.lrclib,
        controller.signal,
      );
      return fallback;
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  /** 保留 httpText 的引用，便于后续接入其他纯文本歌词源 */
  static readonly textFetcher = httpText;
}
