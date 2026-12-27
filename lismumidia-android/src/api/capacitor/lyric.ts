import type { Lyric, LyricCandidate, Song } from '@shared/types/models';
import { parseLrc } from '@shared/utils/lrc';
import { songIdentityKey } from '@shared/utils/libraryIdentity';
import {
  mergeCandidates,
  rankLyricCandidates,
  toLrclibCandidate,
  toNeteaseCandidate,
} from '@shared/utils/lyricCandidates';
import { cleanTitleForLyricSearch } from '@shared/utils/lyricTitle';
import { httpGateway } from './http';
import { preferencesStore } from './preferences';
import { MediaStorePlugin } from './plugins';

interface LrclibResponse {
  syncedLyrics?: string;
  plainLyrics?: string;
  instrumental?: boolean;
}

interface LrclibSearchResult extends LrclibResponse {
  trackName?: string;
  artistName?: string;
  duration?: number;
}

interface NeteaseSearchResponse {
  result?: {
    songs?: Array<{
      id?: number;
      name?: string;
      artists?: Array<{ name?: string }>;
      album?: { name?: string };
      duration?: number;
    }>;
  };
}

interface NeteaseLyricResponse {
  lrc?: { lyric?: string };
}

const NETEASE_BASE = 'https://music.163.com';
const LRCLIB_BASE = 'https://lrclib.net';
const NETEASE_SEARCH_LIMIT = 5;
const NETEASE_MAX_LYRIC_CANDIDATES = 3;
const NETEASE_CANDIDATE_SEARCH_LIMIT = 10;
const NETEASE_MAX_CANDIDATE_IDS = 5;
const LYRIC_CANDIDATE_LIMIT = 8;
const DURATION_MATCH_TOLERANCE_SECONDS = 5;

export interface LyricTimeoutProfile {
  netease: number;
  lrclib: number;
  allowLrclib: boolean;
  totalBudgetMs: number;
}

export const LYRIC_TIMEOUT_PROFILES = {
  auto: { netease: 4000, lrclib: 8000, allowLrclib: false, totalBudgetMs: 4000 },
  manual: { netease: 7000, lrclib: 8000, allowLrclib: true, totalBudgetMs: 0 },
} as const;

/** 歌词缓存身份键：网络歌曲每次搜索 song.id 变化仍能跨搜索复用 */
export function lyricIdentityCacheKey(song: Song): string {
  return `key:${songIdentityKey(song)}`;
}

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
 * 歌词服务：Preferences 缓存（不落磁盘缓存文件）→ 本地同名 .lrc → 在线网易云公开接口 → LRCLIB 兜底。
 */
export class LyricService {
  private readonly candidateById = new Map<string, LyricCandidate>();

  private async saveBoth(song: Song, lyric: Lyric): Promise<void> {
    await preferencesStore.saveLyric(song.id, lyric);
    const identityKey = lyricIdentityCacheKey(song);
    if (identityKey !== song.id) {
      try {
        await preferencesStore.saveLyric(identityKey, { ...lyric, songId: identityKey });
      } catch {
        // 身份键缓存写入失败不影响按 id 的缓存
      }
    }
  }

  async getForSong(song: Song): Promise<Lyric> {
    const cached = await preferencesStore.getLyric(song.id);
    if (cached) {
      return cached;
    }
    const identityKey = lyricIdentityCacheKey(song);
    if (identityKey !== song.id) {
      const byIdentity = await preferencesStore.getLyric(identityKey);
      if (byIdentity) {
        return { ...byIdentity, songId: song.id };
      }
    }
    const local = await this.readLocalLrc(song);
    if (local && local.lines.length > 0) {
      await this.saveBoth(song, local);
      return local;
    }
    const online = await this.fetchOnline(song, LYRIC_TIMEOUT_PROFILES.auto);
    if (online && online.lines.length > 0) {
      await this.saveBoth(song, online);
      return online;
    }
    return { songId: song.id, lines: [], offsetMs: 0, source: 'none' };
  }

  async searchOnline(song: Song): Promise<Lyric> {
    const online = await this.fetchOnline(song, LYRIC_TIMEOUT_PROFILES.manual);
    if (online && online.lines.length > 0) {
      await this.saveBoth(song, online);
      return online;
    }
    return { songId: song.id, lines: [], offsetMs: 0, source: 'none' };
  }

  async searchOnlineCandidates(song: Song): Promise<LyricCandidate[]> {
    this.candidateById.clear();
    if (!song?.title) {
      return [];
    }
    const trackName = cleanTitleForLyricSearch(song.title);
    const [netease, lrclib] = await Promise.all([
      this.fetchNeteaseCandidates(song, trackName),
      this.fetchLrclibCandidates(song, trackName),
    ]);
    const merged = mergeCandidates(netease, lrclib, LYRIC_CANDIDATE_LIMIT);
    const ranked = rankLyricCandidates(merged, song);
    for (const candidate of ranked) {
      this.candidateById.set(candidate.id, candidate);
    }
    return ranked;
  }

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
    await this.saveBoth(song, lyric);
    return lyric;
  }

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

  private lyricFromLrclib(song: Song, payload: LrclibResponse): Lyric | null {
    let text = payload.syncedLyrics ?? '';
    if (!text && payload.plainLyrics) {
      text = `[00:00.00]${payload.plainLyrics.replace(/\n/g, ' ')}`;
    }
    return this.lyricFromText(song, text);
  }

  private async fetchNetease(song: Song, trackName: string, budgetMs: number): Promise<Lyric | null> {
    const headers = { Referer: `${NETEASE_BASE}/` };
    const deadline = Date.now() + budgetMs;
    let firstRequest = true;
    const remainingTimeout = (): number => {
      if (firstRequest) {
        firstRequest = false;
        return budgetMs;
      }
      return Math.max(1000, Math.min(budgetMs, deadline - Date.now()));
    };
    try {
      const query = new URLSearchParams({ s: trackName, type: '1', offset: '0', limit: String(NETEASE_SEARCH_LIMIT) });
      const search = await httpGateway.get<NeteaseSearchResponse>(
        `${NETEASE_BASE}/api/search/get/web?${query.toString()}`,
        { timeoutMs: remainingTimeout(), headers },
      );
      const candidates = (search?.result?.songs ?? [])
        .map((item) => item.id)
        .filter((id): id is number => typeof id === 'number')
        .slice(0, NETEASE_MAX_LYRIC_CANDIDATES);
      for (const songId of candidates) {
        if (Date.now() >= deadline) {
          break;
        }
        try {
          const lyricUrl = `${NETEASE_BASE}/api/song/lyric?id=${encodeURIComponent(String(songId))}&lv=1&kv=1&tv=-1`;
          const payload = await httpGateway.get<NeteaseLyricResponse>(lyricUrl, {
            timeoutMs: remainingTimeout(),
            headers,
          });
          const lyric = this.lyricFromText(song, payload?.lrc?.lyric ?? '');
          if (lyric) {
            return lyric;
          }
        } catch {
          // 单候选失败静默换下一个
        }
      }
      return null;
    } catch {
      return null;
    }
  }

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
      const search = await httpGateway.get<NeteaseSearchResponse>(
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
          const payload = await httpGateway.get<NeteaseLyricResponse>(lyricUrl, { timeoutMs, headers });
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
        } catch {
          // 单条候选失败跳过
        }
      }
      return candidates;
    } catch {
      return [];
    }
  }

  private async fetchLrclibCandidates(song: Song, trackName: string): Promise<LyricCandidate[]> {
    try {
      const query = new URLSearchParams({ track_name: trackName });
      const results = await httpGateway.get<LrclibSearchResult[]>(
        `${LRCLIB_BASE}/api/search?${query.toString()}`,
        { timeoutMs: LYRIC_TIMEOUT_PROFILES.manual.lrclib },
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
    } catch {
      return [];
    }
  }

  private async fetchLrclib(
    song: Song,
    trackName: string,
    artistName: string,
    albumName: string,
    budgetMs: number,
  ): Promise<Lyric | null> {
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
        const payload = await httpGateway.get<LrclibResponse>(
          `${LRCLIB_BASE}/api/get?${new URLSearchParams(params).toString()}`,
          { timeoutMs: budgetMs },
        );
        const lyric = this.lyricFromLrclib(song, payload);
        if (lyric) {
          return lyric;
        }
      } catch {
        // 尝试下一个策略
      }
    }
    try {
      const query = new URLSearchParams({ track_name: trackName });
      const results = await httpGateway.get<LrclibSearchResult[]>(
        `${LRCLIB_BASE}/api/search?${query.toString()}`,
        { timeoutMs: budgetMs },
      );
      const best = pickBestLrclibResult(results, song.duration);
      return best ? this.lyricFromLrclib(song, best) : null;
    } catch {
      return null;
    }
  }

  private async fetchOnline(song: Song, profile: LyricTimeoutProfile): Promise<Lyric | null> {
    if (!song.title) {
      return null;
    }
    const trackName = cleanTitleForLyricSearch(song.title);
    const artistName = song.artist?.trim() ?? '';
    const albumName = song.album?.trim() ?? '';
    const deadline = Date.now() + profile.totalBudgetMs;
    const netease = await this.fetchNetease(song, trackName, profile.netease);
    if (netease) {
      return netease;
    }
    if (!profile.allowLrclib && (profile.totalBudgetMs > 0 && Date.now() >= deadline - 300)) {
      return null;
    }
    return this.fetchLrclib(song, trackName, artistName, albumName, profile.lrclib);
  }

  /** 读取本地同名 .lrc：MediaStorePlugin 按 URI 读取，失败静默返回 null */
  private async readLocalLrc(song: Song): Promise<Lyric | null> {
    if (!song.filePath || !MediaStorePlugin) {
      return null;
    }
    try {
      const { text } = await MediaStorePlugin.readLrc({ uri: song.filePath });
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
}

export const lyricService = new LyricService();
