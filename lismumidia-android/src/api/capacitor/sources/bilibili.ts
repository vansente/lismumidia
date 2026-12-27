import type { Song } from '@shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '@shared/types/source';
import { audioCacheExtensionFromMime, audioCacheKey } from '@shared/utils/audioCache';
import { httpGateway } from '../http';
import { audioProxy } from '../audioProxy';
import { preferencesStore } from '../preferences';
import { generateId } from '../preferences';

const SOURCE_ID = 'bilibili';
const API_BASE = 'https://api.bilibili.com';
const REFERER = 'https://www.bilibili.com/';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const WBI_CACHE_TTL_MS = 30 * 60 * 1000;
const RISK_CONTROL_MESSAGE = 'B站接口触发风控（412），请稍后重试或在设置中填写 Cookie（SESSDATA）';

/** B站 WBI 签名固定重排表 */
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 57, 11, 56, 36, 44, 20, 34, 52, 6, 59, 62, 63,
];

const MD5_SHIFT = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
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
  dash?: { audio?: Array<{ baseUrl?: string; backupUrl?: string[]; mimeType?: string }> };
  durl?: Array<{ url?: string }>;
}

interface BiliContext {
  buvid3: string;
  buvid4: string;
  mixinKey: string;
  expiresAt: number;
}

function avToBv(aid: number): string {
  let value = (aid ^ 177451812) + 8728348608;
  const chars = 'BV1  4 1 7  '.split('');
  for (let i = 0; i < 6; i += 1) {
    chars[BV_POSITIONS[i]] = BV_ALPHABET[value % 58];
    value = Math.floor(value / 58);
  }
  return chars.join('');
}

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

/** 轻量纯 JS MD5（UTF-8）：WebView 无 node:crypto，用于 WBI 签名 */
export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const byteLength = bytes.length;
  const bitLength = byteLength * 8;
  const paddedLength = (((byteLength + 8) >> 6) + 1) << 6;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(bytes);
  buffer[byteLength] = 0x80;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);

  const tableK = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) {
    tableK[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const block = new Uint32Array(16);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let j = 0; j < 16; j += 1) {
      block[j] = view.getUint32(offset + j * 4, true);
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f = 0;
      let g = 0;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const previousD = d;
      d = c;
      c = b;
      const shift = MD5_SHIFT[i];
      const sum = (a + f + tableK[i] + block[g]) >>> 0;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
      a = previousD;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const digest = new Uint8Array(16);
  const digestView = new DataView(digest.buffer);
  digestView.setUint32(0, a0, true);
  digestView.setUint32(4, b0, true);
  digestView.setUint32(8, c0, true);
  digestView.setUint32(12, d0, true);
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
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
  const response = await httpGateway.getResponse(url, {
    headers,
    timeoutMs: 10000,
    allowStatuses: [412, 403],
  });
  if (response.status === 412 || response.status === 403) {
    return { status: response.status, body: null };
  }
  const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data ?? '');
  try {
    return { status: response.status, body: JSON.parse(text) as BiliResponse<T> };
  } catch {
    throw new SourceError('PARSE', 'B站接口返回的数据格式异常，请稍后重试');
  }
}

async function requestHeaders(
  ensureContext: (forceRefresh?: boolean) => Promise<BiliContext>,
  forceRefresh = false,
  useUserCookie = false,
): Promise<Record<string, string>> {
  const [settings, ctx] = await Promise.all([preferencesStore.getSettings(), ensureContext(forceRefresh)]);
  const rawCookie = useUserCookie ? normalizeUserCookie(settings.bilibiliCookie ?? '') : '';
  const cookie = mergeCookie(rawCookie, ctx.buvid3, ctx.buvid4);
  return {
    Referer: REFERER,
    'User-Agent': USER_AGENT,
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

/** 用户已配置 Cookie 时，构造一份带用户 Cookie 的请求头；否则返回 null */
async function userHeaders(
  ensureContext: (forceRefresh?: boolean) => Promise<BiliContext>,
): Promise<Record<string, string> | null> {
  const settings = await preferencesStore.getSettings();
  if (!normalizeUserCookie(settings.bilibiliCookie ?? '')) {
    return null;
  }
  return requestHeaders(ensureContext, false, true);
}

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
    id: generateId(),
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
      id: generateId(),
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

/** B站公开接口音源：自动获取 buvid 与 WBI 密钥签名搜索；Cookie 仅本机 Preferences 保存 */
export function createBilibiliSource(): MusicSource {
  let context: BiliContext | null = null;
  let pendingContext: Promise<BiliContext> | null = null;

  /** 并行拉取访客身份与 WBI 密钥，任一失败时保留上次缓存并降级 */
  const loadContext = async (): Promise<BiliContext> => {
    const baseHeaders = { Referer: REFERER, 'User-Agent': USER_AGENT };
    const [spiResult, navResult] = await Promise.allSettled([
      requestBiliJson<{ b_3?: string; b_4?: string }>(`${API_BASE}/x/frontend/finger/spi`, baseHeaders),
      requestBiliJson<{ wbi_img?: { img_url?: string; sub_url?: string } }>(
        `${API_BASE}/x/web-interface/nav`,
        baseHeaders,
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
      return await action(await requestHeaders(ensureContext));
    } catch (error) {
      if (!(error instanceof SourceError && error.code === 'RISK_CONTROL')) {
        throw error;
      }
      const fallback = await userHeaders(ensureContext);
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
    isEnabled: () => true,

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
          const visitor = await searchWithHeaders(await requestHeaders(ensureContext));
          if (visitor.songs.length === 0) {
            const fallback = await userHeaders(ensureContext);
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
          }
          return visitor.songs;
        });
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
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
          const directUrl = audio?.baseUrl || audio?.backupUrl?.[0] || body.data.durl?.[0]?.url;
          if (!directUrl) {
            throw new SourceError('NOT_FOUND', '该视频没有可播放的音频流');
          }
          // B站音频 CDN 强制校验 Referer，WebView <audio> 无法自定义请求头；
          // 通过原生回环代理注入 Referer/UA/访客 buvid 并透传 Range。
          if (!/^https?:\/\//i.test(directUrl)) {
            return { url: directUrl };
          }
          const ctx = await ensureContext();
          const visitorCookie = mergeCookie('', ctx.buvid3, ctx.buvid4);
          // 携带 mushc 缓存键：完整流由原生代理旁路写入 mushc 容器
          const mime = audio?.mimeType ?? '';
          const cacheExt = audioCacheExtensionFromMime(mime);
          const proxiedUrl = await audioProxy.register({
            url: directUrl,
            headers: {
              Referer: REFERER,
              'User-Agent': USER_AGENT,
              ...(visitorCookie ? { Cookie: visitorCookie } : {}),
            },
            cacheKey: audioCacheKey(song),
            cacheExt,
            cacheMime: mime,
            cacheTitle: song.title,
            cacheArtist: song.artist,
          });
          return {
            url: proxiedUrl ?? directUrl,
            // 与 B站 dash 直链 e= 时效签名对齐（约 2 小时）
            expiresAt: Date.now() + 2 * 60 * 60 * 1000,
          };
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
        throw new SourceError('PARSE', 'B站链接解析失败，请检查 BV 号或链接是否正确');
      }
    },
  };
}
