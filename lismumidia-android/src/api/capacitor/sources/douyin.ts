import type { Song } from '@shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '@shared/types/source';
import { httpGateway, DEFAULT_USER_AGENT } from '../http';
import { preferencesStore } from '../preferences';
import { generateId } from '../preferences';

const SOURCE_ID = 'douyin';
const REFERER = 'https://www.douyin.com/';
const VIDEO_PAGE_BASE = 'https://www.douyin.com/video/';
const SEARCH_PAGE_BASE = 'https://www.douyin.com/search/';
const REQUEST_TIMEOUT_MS = 10000;
const TRACK_TTL_MS = 30 * 60 * 1000;

interface DouyinUrlList {
  url_list?: string[];
}

interface DouyinCover {
  url_list?: string[];
}

interface DouyinMusic {
  title?: string;
  author?: string;
  play_url?: DouyinUrlList;
}

interface DouyinVideo {
  duration?: number;
  cover?: DouyinCover;
  origin_cover?: DouyinCover;
  play_addr?: DouyinUrlList;
}

interface DouyinAuthor {
  nickname?: string;
}

/** 抖音公开页面内嵌的视频对象（字段均可选，按实际返回容错） */
export interface DouyinAweme {
  aweme_id?: string | number;
  desc?: string;
  author?: DouyinAuthor;
  music?: DouyinMusic;
  video?: DouyinVideo;
  duration?: number;
}

const URL_HOST_PATTERN = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|cn|net|org|tv|me|io|cc|info))\b/gi;
const ABSOLUTE_URL_PATTERN = /https?:\/\/[^\s<>"'，。；]+/gi;

/** Base64 解码为 UTF-8 字符串（WebView 无 Buffer，使用 atob + TextDecoder） */
function base64Decode(input: string): string {
  try {
    const binary = atob(input);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function isDouyinHost(host: string): boolean {
  return /(^|\.)(douyin\.com|iesdouyin\.com)$/i.test(host);
}

function collectHosts(text: string): string[] {
  const hosts: string[] = [];
  let match: RegExpExecArray | null = ABSOLUTE_URL_PATTERN.exec(text);
  while (match !== null) {
    try {
      hosts.push(new URL(match[0]).hostname.toLowerCase());
    } catch {
      // 不完整的 URL 片段忽略
    }
    match = ABSOLUTE_URL_PATTERN.exec(text);
  }
  for (const found of text.matchAll(URL_HOST_PATTERN)) {
    hosts.push(found[1].toLowerCase());
  }
  return Array.from(new Set(hosts));
}

/** 从分享文本、完整链接或纯视频 ID 中提取抖音 aweme_id */
export function extractAwemeId(input: string): string {
  const text = (input ?? '').trim();
  if (!text) {
    return '';
  }
  const hosts = collectHosts(text);
  const hasUrl = hosts.length > 0;
  if (hasUrl && !hosts.some(isDouyinHost)) {
    return '';
  }
  const pathMatch = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)?(?:douyin\.com|iesdouyin\.com)\/(?:share\/)?(?:video|note|modal_id)\/(\d{15,22})/i.exec(text);
  if (pathMatch) {
    return pathMatch[1];
  }
  const queryMatch = /(?:modal_id|aweme_id|vid)=(\d{15,22})/i.exec(text);
  if (queryMatch) {
    return queryMatch[1];
  }
  if (/^\d{15,22}$/.test(text)) {
    return text;
  }
  if (hasUrl) {
    return '';
  }
  const looseMatch = /(?<!\d)(\d{17,22})(?!\d)/.exec(text);
  return looseMatch ? looseMatch[1] : '';
}

/** 从起始花/方括号处扫描配对结束位置，正确跳过字符串内的括号 */
function extractBalancedJson(source: string, start: number): string | null {
  if (source[start] !== '{' && source[start] !== '[') {
    return null;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === '{' || character === '[') {
      depth += 1;
    } else if (character === '}' || character === ']') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, index + 1);
      }
    }
  }
  return null;
}

function isAwemeRecord(value: Record<string, unknown>): boolean {
  const id = value.aweme_id;
  const validId = (typeof id === 'string' || typeof id === 'number') && /^\d{15,22}$/.test(String(id));
  return validId && ('desc' in value || 'video' in value || 'music' in value || 'author' in value);
}

function collectAwemes(value: unknown, output: DouyinAweme[], seen: Set<string>, depth: number): void {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectAwemes(item, output, seen, depth + 1);
    }
    return;
  }
  const record = value as Record<string, unknown>;
  if (isAwemeRecord(record)) {
    const id = String(record.aweme_id);
    if (!seen.has(id)) {
      seen.add(id);
      output.push(record as unknown as DouyinAweme);
    }
  }
  for (const key of Object.keys(record)) {
    collectAwemes(record[key], output, seen, depth + 1);
  }
}

/** 解析抖音公开页面 HTML 中内嵌的 JSON，收集所有视频对象 */
export function parseDouyinHtml(html: string): DouyinAweme[] {
  if (!html) {
    return [];
  }
  const roots: unknown[] = [];
  const assignment = /window\.(?:_ROUTER_DATA|__INITIAL_STATE__)\s*=\s*/g;
  let match: RegExpExecArray | null = assignment.exec(html);
  while (match !== null) {
    const raw = extractBalancedJson(html, assignment.lastIndex);
    if (raw) {
      try {
        roots.push(JSON.parse(raw) as unknown);
      } catch {
        // 单个脚本块损坏不影响其他数据块
      }
    }
    match = assignment.exec(html);
  }
  const renderMatch = /<script[^>]*id=["']RENDER_DATA["'][^>]*>([^<]+)<\/script>/i.exec(html);
  if (renderMatch) {
    const decoded = base64Decode(renderMatch[1].trim());
    try {
      roots.push(JSON.parse(decoded) as unknown);
    } catch {
      try {
        roots.push(JSON.parse(decodeURIComponent(decoded)) as unknown);
      } catch {
        // RENDER_DATA 编码格式变化则忽略
      }
    }
  }
  const found: DouyinAweme[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    collectAwemes(root, found, seen, 0);
  }
  return found;
}

function isRiskPage(html: string): boolean {
  if (!html) {
    return false;
  }
  const risk = /滑块验证|安全验证|访问频繁|请验证|captcha|verify_center|__verify|antibot|risk_control/i.test(html);
  const hasData = /aweme_id|play_addr|__INITIAL_STATE__|_ROUTER_DATA|RENDER_DATA/.test(html);
  return risk && !hasData;
}

function firstHttpUrl(urls: string[] | undefined): string {
  return (urls ?? []).find((url) => /^https?:\/\//.test(url)) ?? '';
}

/** 优先取背景音乐直链，其次取视频音轨 */
export function extractAudioUrl(aweme: DouyinAweme): string {
  return firstHttpUrl(aweme.music?.play_url?.url_list)
    || firstHttpUrl(aweme.video?.play_addr?.url_list)
    || '';
}

function cleanText(value: string | undefined): string {
  return (value ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

/** 抖音时长字段通常以毫秒返回，少量接口返回秒；>10000 视为毫秒 */
export function douyinDurationSeconds(value: unknown): number {
  const raw = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.round(raw > 10000 ? raw / 1000 : raw);
}

function awemeToSong(aweme: DouyinAweme): Song | null {
  const id = String(aweme.aweme_id ?? '').trim();
  if (!/^\d{15,22}$/.test(id)) {
    return null;
  }
  const cover = firstHttpUrl(aweme.video?.origin_cover?.url_list)
    || firstHttpUrl(aweme.video?.cover?.url_list);
  return {
    id: generateId(),
    title: cleanText(aweme.desc) || cleanText(aweme.music?.title) || `抖音视频 ${id}`,
    artist: cleanText(aweme.author?.nickname) || cleanText(aweme.music?.author) || '抖音用户',
    album: '抖音视频音乐',
    duration: douyinDurationSeconds(aweme.video?.duration ?? aweme.duration),
    source: 'network',
    sourceId: SOURCE_ID,
    douyinId: id,
    rawUrl: `${VIDEO_PAGE_BASE}${id}`,
    coverPath: cover || undefined,
    addedAt: Date.now(),
  };
}

/**
 * 抖音视频音乐音源：仅读取公开分享页面与公开搜索页内嵌数据，
 * 不调用需要 a_bogus/X-Bogus 签名的接口，不破解、不伪造签名、不绕过风控。
 */
export function createDouyinSource(): MusicSource {
  // Cookie 需要异步读取，在每次调用时读取
  const readCookie = async (): Promise<Record<string, string>> => {
    const settings = await preferencesStore.getSettings();
    const cookie = (settings.douyinCookie ?? '').trim();
    return {
      Referer: REFERER,
      'User-Agent': DEFAULT_USER_AGENT,
      ...(cookie ? { Cookie: cookie } : {}),
    };
  };

  const fetchAwemes = async (url: string): Promise<DouyinAweme[]> => {
    const headers = await readCookie();
    const html = await httpGateway.getText(url, { headers, timeoutMs: REQUEST_TIMEOUT_MS });
    if (isRiskPage(html)) {
      throw new SourceError(
        'RISK_CONTROL',
        '抖音触发了安全验证，请稍后重试或在设置中填写本机 Cookie；本音源不会伪造签名或绕过风控',
      );
    }
    return parseDouyinHtml(html);
  };

  return {
    id: SOURCE_ID,
    name: '抖音视频音乐',
    description: '解析公开分享的抖音视频音频，支持分享链接/视频 ID 与关键词搜索；不伪造签名、不绕过风控',
    isEnabled: () => true,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const cleaned = keyword.trim();
      if (!cleaned) {
        return [];
      }
      try {
        const url = `${SEARCH_PAGE_BASE}${encodeURIComponent(cleaned)}?type=video`;
        const awemes = await fetchAwemes(url);
        const limit = Math.max(1, Math.min(options.pageSize ?? 20, 50));
        return awemes
          .map((aweme) => awemeToSong(aweme))
          .filter((song): song is Song => song !== null)
          .slice(0, limit);
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        return [];
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      const id = (song.douyinId || extractAwemeId(song.rawUrl ?? '')).trim();
      if (!id) {
        throw new SourceError('PARSE', '缺少抖音视频 ID，无法解析音频，请重新解析分享链接');
      }
      let awemes: DouyinAweme[];
      try {
        awemes = await fetchAwemes(`${VIDEO_PAGE_BASE}${id}`);
      } catch (error) {
        if (error instanceof SourceError) {
          throw error;
        }
        throw new SourceError('NETWORK', '抖音音频地址获取失败，请检查网络或稍后重试');
      }
      if (awemes.length === 0) {
        throw new SourceError(
          'RISK_CONTROL',
          '抖音页面未返回可解析的音频数据（可能需要 Cookie），请在设置中填写本机 Cookie 或稍后重试',
        );
      }
      const aweme = awemes.find((item) => String(item.aweme_id) === id);
      if (!aweme) {
        throw new SourceError('NOT_FOUND', '未找到该抖音视频的音频信息，可能已删除或需要登录，请更换视频或稍后重试');
      }
      const url = extractAudioUrl(aweme);
      if (!url) {
        throw new SourceError('NOT_FOUND', '该抖音视频没有可播放的音频地址，请更换视频重试');
      }
      const headers = await readCookie();
      return { url, headers, expiresAt: Date.now() + TRACK_TTL_MS };
    },

    async parseUrl(input: string): Promise<Song | null> {
      const text = (input ?? '').trim();
      if (!text) {
        return null;
      }
      const hosts = collectHosts(text);
      if (hosts.length > 0 && !hosts.some(isDouyinHost)) {
        return null;
      }
      let id = extractAwemeId(text);
      if (!id && hosts.some(isDouyinHost) && /v\.douyin\.com|douyin\.com\/(?:share|note)/i.test(text)) {
        try {
          const response = await httpGateway.getResponse(text, {
            headers: await readCookie(),
            timeoutMs: REQUEST_TIMEOUT_MS,
          });
          const finalHosts = collectHosts(response.url ?? '');
          id = finalHosts.some(isDouyinHost) ? extractAwemeId(response.url ?? '') : '';
        } catch (error) {
          if (error instanceof SourceError) {
            throw error;
          }
          throw new SourceError('PARSE', '无法展开抖音短链接，请粘贴完整视频链接或 19 位视频 ID');
        }
      }
      if (!id) {
        return null;
      }
      const awemes = await fetchAwemes(`${VIDEO_PAGE_BASE}${id}`);
      const aweme = awemes.find((item) => String(item.aweme_id) === id);
      if (!aweme) {
        return null;
      }
      const song = awemeToSong(aweme);
      if (!song) {
        throw new SourceError('PARSE', '抖音视频信息解析失败，请确认链接是否正确');
      }
      return song;
    },
  };
}
