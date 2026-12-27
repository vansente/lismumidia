import { createHash, randomUUID } from 'node:crypto';
import type { Song } from '../../shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpRequest } from '../utils/http';
import log from '../utils/logger';
import type { SettingsService } from '../services/SettingsService';

const SOURCE_ID = 'bilibili';
const API_BASE = 'https://api.bilibili.com';
const REFERER = 'https://www.bilibili.com/';
const WBI_CACHE_TTL_MS = 30 * 60 * 1000;
const RISK_CONTROL_MESSAGE = 'B站接口触发风控（412），请稍后重试或在设置中填写 Cookie（SESSDATA）';

/** B站 WBI 签名固定重排表 */
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 57, 11, 56, 36, 44, 20, 34, 52, 6, 59, 62, 63,
];

const BV_ALPHABET = 'fZodR9XQDSUm21yCkr6zBqiveYah8bt4xsWpHnJE7jL5VG3guMTKNPAwcF';
const BV_POSITIONS = [11, 10, 3, 8, 4, 6];

interface BiliResponse<T> {
  code?: number;
  message?: string;
  data?: T;
}

interface ViewData {
  bvid?: string;
  cid?: number;
  title?: string;
  duration?: number;
  pic?: string;
  owner?: { name?: string };
}

interface SearchItem {
  bvid?: string;
  title?: string;
  author?: string;
  duration?: string;
  pic?: string;
}

interface PlayUrlData {
  dash?: { audio?: Array<{ baseUrl?: string; backupUrl?: string[] }> };
  durl?: Array<{ url?: string }>;
}

interface BiliContext {
  buvid3: string;
  buvid4: string;
  mixinKey: string;
  expiresAt: number;
}

export interface BilibiliSourceDeps {
  settings: SettingsService;
}

/** av 号转换为 BV 号（社区标准算法） */
function avToBv(aid: number): string {
  let value = (aid ^ 177451812) + 8728348608;
  const chars = 'BV1  4 1 7  '.split('');
  for (let i = 0; i < 6; i += 1) {
    chars[BV_POSITIONS[i]] = BV_ALPHABET[value % 58];
    value = Math.floor(value / 58);
  }
  return chars.join('');
}

/** 从 BV 号、av 号或完整链接中提取 BV 号，无法识别返回空串 */
export function extractBv(input: string): string {
  const text = input.trim();
  const bvMatch = /BV[0-9A-Za-z]{10}/.exec(text);
  if (bvMatch) {
    return bvMatch[0];
  }
  const avMatch = /(?:av)(\d{1,12})/i.exec(text);
  if (avMatch) {
    const aid = Number(avMatch[1]);
    return Number.isFinite(aid) && aid > 0 ? avToBv(aid) : '';
  }
  return '';
}

function durationToSeconds(text: string | undefined): number {
  if (!text) {
    return 0;
  }
  return text.split(':').map((part) => Number(part) || 0).reduce((total, part) => total * 60 + part, 0);
}

function stripHtml(text: string | undefined): string {
  return (text ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
}

function md5Hex(input: string): string {
  return createHash('md5').update(input, 'utf8').digest('hex');
}

/** 从 wbi_img 图片链接提取 32 位密钥片段 */
function extractWbiKey(url: string | undefined): string {
  if (!url) {
    return '';
  }
  const tail = url.split('/').pop() ?? '';
  return tail.replace(/\.[^.]+$/, '').slice(0, 32);
}

/** 由 imgKey + subKey 生成 WBI mixinKey */
function buildMixinKey(imgKey: string, subKey: string): string {
  const rawKey = `${imgKey}${subKey}`.slice(0, 64);
  return MIXIN_KEY_ENC_TAB.slice(0, 32).map((index) => rawKey[index] ?? '').join('');
}

/** 字典序拼接参数并计算 w_rid 签名 */
function buildWbiQuery(params: Record<string, string | number>, mixinKey: string): string {
  const queryString = Object.keys(params)
    .sort()
    .map((key) => {
      const value = String(params[key]).replace(/[!'()*]/g, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');
  return `${queryString}&w_rid=${md5Hex(queryString + mixinKey)}`;
}

/**
 * 规范化用户填写的 B站 Cookie：
 * - 去掉首尾空白与可选的 `Cookie:` 前缀、换行；
 * - 裸 SESSDATA 值包装为 `SESSDATA=<raw>`（不做 URL 解码，保留 %2C 等编码）；
 * - 已含 `=` 的完整 Cookie 原样保留。
 */
export function normalizeUserCookie(raw: string): string {
  const trimmed = String(raw ?? '')
    .trim()
    .replace(/^cookie:\s*/i, '')
    .replace(/[\r\n]+/g, '')
    .trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.includes('=') ? trimmed : `SESSDATA=${trimmed}`;
}

/** 将自动获取的访客 buvid 合并进规范化后的 Cookie，用户已填则保留原值 */
function mergeCookie(userCookie: string, buvid3: string, buvid4: string): string {
  const parts = normalizeUserCookie(userCookie)
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean);
  const hasKey = (name: string): boolean => parts.some((item) => item.toLowerCase().startsWith(`${name}=`));
  if (buvid3 && !hasKey('buvid3')) {
    parts.push(`buvid3=${buvid3}`);
  }
  if (buvid4 && !hasKey('buvid4')) {
    parts.push(`buvid4=${buvid4}`);
  }
  return parts.join('; ');
}

function isRiskControl(body: BiliResponse<unknown> | null | undefined): boolean {
  return body?.code === -412 || body?.code === -403 || body?.code === 412;
}

/** 读取 B站 JSON，允许 412/403 状态原样返回以识别风控 */
async function requestBiliJson<T>(
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: BiliResponse<T> | null }> {
  const response = await httpRequest(url, { headers, allowStatuses: [412, 403] });
  if (response.status === 412 || response.status === 403) {
    return { status: response.status, body: null };
  }
  try {
    return { status: response.status, body: (await response.json()) as BiliResponse<T> };
  } catch {
    throw new SourceError('PARSE', 'B站接口返回的数据格式异常，请稍后重试');
  }
}

/** 请求 B站 view 接口获取 CID/标题/UP 主等信息 */
async function fetchView(bvid: string, headers: Record<string, string>): Promise<ViewData> {
  const { status, body } = await requestBiliJson<ViewData>(
    `${API_BASE}/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
    headers,
  );
  if (status === 412 || status === 403 || isRiskControl(body)) {
    throw new SourceError('RISK_CONTROL', RISK_CONTROL_MESSAGE);
  }
  if (body?.code !== 0 || !body.data) {
    throw new SourceError('NOT_FOUND', '未找到该视频，请检查 BV 号或链接是否正确');
  }
  return body.data;
}

function viewToSong(data: ViewData, bvid: string): Song {
  return {
    id: randomUUID(),
    title: stripHtml(data.title) || bvid,
    artist: stripHtml(data.owner?.name) || 'B站UP主',
    album: 'B站音频',
    duration: data.duration ?? 0,
    source: 'bilibili',
    sourceId: SOURCE_ID,
    bvid,
    rawUrl: `${REFERER}video/${bvid}`,
    coverPath: data.pic && /^https?:/.test(data.pic) ? data.pic : undefined,
    addedAt: Date.now(),
  };
}

function searchResultToSongs(result: SearchItem[]): Song[] {
  return result
    .filter((item) => Boolean(item.bvid))
    .map((item) => ({
      id: randomUUID(),
      title: stripHtml(item.title),
      artist: stripHtml(item.author) || 'B站UP主',
      album: 'B站音频',
      duration: durationToSeconds(item.duration),
      source: 'bilibili' as const,
      sourceId: SOURCE_ID,
      bvid: item.bvid,
      rawUrl: `${REFERER}video/${item.bvid}`,
      coverPath: item.pic && /^https?:/.test(item.pic) ? item.pic : undefined,
      addedAt: Date.now(),
    }));
}

/**
 * B站公开接口音源：自动获取 buvid3/buvid4 与 WBI 密钥并对搜索接口签名；
 * 公开搜索与播放优先仅用访客 buvid，避免无效登录态导致 code=0 空 result；
 * 仅访客请求失败（412/403 或空结果）时才用规范化后的用户 Cookie 重试一次。
 */
export function createBilibiliSource(deps: BilibiliSourceDeps): MusicSource {
  const { settings } = deps;
  let context: BiliContext | null = null;
  let pendingContext: Promise<BiliContext> | null = null;

  /** 并行拉取访客身份与 WBI 密钥，任一失败时保留上次缓存并降级 */
  const loadContext = async (): Promise<BiliContext> => {
    const [spiResult, navResult] = await Promise.allSettled([
      requestBiliJson<{ b_3?: string; b_4?: string }>(`${API_BASE}/x/frontend/finger/spi`, {
        Referer: REFERER,
        'User-Agent': DEFAULT_USER_AGENT,
      }),
      requestBiliJson<{ wbi_img?: { img_url?: string; sub_url?: string } }>(
        `${API_BASE}/x/web-interface/nav`,
        { Referer: REFERER, 'User-Agent': DEFAULT_USER_AGENT },
      ),
    ]);
    const spi = spiResult.status === 'fulfilled' ? spiResult.value.body : null;
    const nav = navResult.status === 'fulfilled' ? navResult.value.body : null;
    const imgKey = extractWbiKey(nav?.data?.wbi_img?.img_url);
    const subKey = extractWbiKey(nav?.data?.wbi_img?.sub_url);
    const mixinKey = imgKey && subKey ? buildMixinKey(imgKey, subKey) : '';
    return {
      buvid3: spi?.data?.b_3 ?? '',
      buvid4: spi?.data?.b_4 ?? '',
      mixinKey,
      expiresAt: Date.now() + (mixinKey ? WBI_CACHE_TTL_MS : 30_000),
    };
  };

  const ensureContext = async (forceRefresh = false): Promise<BiliContext> => {
    if (!forceRefresh && context && context.expiresAt > Date.now()) {
      return context;
    }
    if (!pendingContext) {
      pendingContext = loadContext()
        .then((next) => {
          context = {
            buvid3: next.buvid3 || context?.buvid3 || '',
            buvid4: next.buvid4 || context?.buvid4 || '',
            mixinKey: next.mixinKey || context?.mixinKey || '',
            expiresAt: Date.now() + (next.mixinKey || next.buvid3 ? WBI_CACHE_TTL_MS : 30_000),
          };
          return context;
        })
        .finally(() => {
          pendingContext = null;
        });
    }
    return pendingContext;
  };

  /** 注入公共请求头与自动访客 buvid；useUserCookie 为 true 时才合并规范化后的用户 Cookie */
  const requestHeaders = async (forceRefresh = false, useUserCookie = false): Promise<Record<string, string>> => {
    const ctx = await ensureContext(forceRefresh);
    const rawCookie = useUserCookie ? normalizeUserCookie(settings.get().bilibiliCookie ?? '') : '';
    const cookie = mergeCookie(rawCookie, ctx.buvid3, ctx.buvid4);
    return {
      Referer: REFERER,
      'User-Agent': DEFAULT_USER_AGENT,
      ...(cookie ? { Cookie: cookie } : {}),
    };
  };

  /** 用户已配置 Cookie 时，构造一份带用户 Cookie 的请求头；否则返回 null */
  const userHeaders = async (): Promise<Record<string, string> | null> => {
    if (!normalizeUserCookie(settings.get().bilibiliCookie ?? '')) {
      return null;
    }
    return requestHeaders(false, true);
  };

  /** 风控时强制刷新 WBI 密钥与 buvid 重试一次 */
  const withRiskRefresh = async <T>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action();
    } catch (error) {
      if (error instanceof SourceError && error.code === 'RISK_CONTROL') {
        await ensureContext(true);
        return await action();
      }
      throw error;
    }
  };

  /** 访客优先：仅 412/403 风控时，用规范化用户 Cookie 重试一次 */
  const withCookieFallback = async <T>(action: (headers: Record<string, string>) => Promise<T>): Promise<T> => {
    try {
      return await action(await requestHeaders(false));
    } catch (error) {
      if (!(error instanceof SourceError && error.code === 'RISK_CONTROL')) {
        throw error;
      }
      const fallback = await userHeaders();
      if (!fallback) {
        throw error;
      }
      return await action(fallback);
    }
  };

  return {
    id: SOURCE_ID,
    name: 'B站音源',
    description: '通过 B站公开接口解析视频音频流，自动签名免 Cookie，支持 BV 号/链接与关键词搜索',
    isEnabled: () => settings.get().enabledSources[SOURCE_ID] !== false,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const searchWithHeaders = async (headers: Record<string, string>): Promise<{ songs: Song[]; risk: boolean }> => {
        const ctx = await ensureContext();
        const query = buildWbiQuery(
          {
            search_type: 'video',
            keyword,
            page: String(options.page ?? 1),
            wts: Math.floor(Date.now() / 1000),
          },
          ctx.mixinKey,
        );
        const { status, body } = await requestBiliJson<{ result?: SearchItem[] }>(
          `${API_BASE}/x/web-interface/wbi/search/type?${query}`,
          headers,
        );
        if (status === 412 || status === 403 || isRiskControl(body)) {
          return { songs: [], risk: true };
        }
        if (body?.code !== 0 || !Array.isArray(body.data?.result)) {
          return { songs: [], risk: false };
        }
        return { songs: searchResultToSongs(body.data.result), risk: false };
      };

      try {
        return await withRiskRefresh(async () => {
          const visitor = await searchWithHeaders(await requestHeaders(false));
          if (visitor.songs.length === 0) {
            const fallback = await userHeaders();
            if (fallback) {
              const withUser = await searchWithHeaders(fallback);
              if (withUser.songs.length > 0) {
                return withUser.songs;
              }
              if (visitor.risk && withUser.risk) {
                throw new SourceError('RISK_CONTROL', RISK_CONTROL_MESSAGE);
              }
            } else if (visitor.risk) {
              throw new SourceError('RISK_CONTROL', RISK_CONTROL_MESSAGE);
            }
            if (visitor.risk) {
              log.warn('B站搜索访客请求触发风控，用户 Cookie 重试后仍无结果');
            }
          }
          return visitor.songs;
        });
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('B站搜索失败', error);
        throw new SourceError('NETWORK', 'B站搜索失败，请检查网络或稍后重试');
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      const bvid = song.bvid || extractBv(song.rawUrl ?? '');
      if (!bvid) {
        throw new SourceError('PARSE', '缺少 BV 号，无法解析音频');
      }
      return withRiskRefresh(() =>
        withCookieFallback(async (headers) => {
          const view = await fetchView(bvid, headers);
          if (view.cid == null) {
            throw new SourceError('PARSE', '未获取到视频 CID，请确认链接有效');
          }
          const query = new URLSearchParams({ bvid, cid: String(view.cid), fnval: '16', fourk: '0' });
          const { status, body } = await requestBiliJson<PlayUrlData>(
            `${API_BASE}/x/player/playurl?${query.toString()}`,
            headers,
          );
          if (status === 412 || status === 403 || isRiskControl(body)) {
            throw new SourceError('RISK_CONTROL', RISK_CONTROL_MESSAGE);
          }
          if (body?.code !== 0 || !body.data) {
            throw new SourceError('NOT_FOUND', '该视频暂不支持音频播放，请稍后重试');
          }
          const audio = body.data.dash?.audio?.[0];
          const url = audio?.baseUrl || audio?.backupUrl?.[0] || body.data.durl?.[0]?.url;
          if (!url) {
            throw new SourceError('NOT_FOUND', '该视频没有可播放的音频流');
          }
          return { url, headers };
        }),
      );
    },

    async parseUrl(input: string): Promise<Song | null> {
      const bvid = extractBv(input);
      if (!bvid) {
        return null;
      }
      try {
        return await withRiskRefresh(() =>
          withCookieFallback(async (headers) => viewToSong(await fetchView(bvid, headers), bvid)),
        );
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        log.warn('B站链接解析失败', error);
        throw new SourceError('PARSE', 'B站链接解析失败，请检查 BV 号或链接是否正确');
      }
    },
  };
}
