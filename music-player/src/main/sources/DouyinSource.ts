import { randomUUID } from 'node:crypto';
import type { Song } from '../../shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpRequest, httpText } from '../utils/http';
import log from '../utils/logger';
import type { SettingsService } from '../services/SettingsService';

const SOURCE_ID = 'douyin';
const REFERER = 'https://www.douyin.com/';
const VIDEO_PAGE_BASE = 'https://www.douyin.com/video/';
const SEARCH_PAGE_BASE = 'https://www.douyin.com/search/';
/** 公开页面请求超时：失败快速降级，不阻塞聚合搜索 */
const REQUEST_TIMEOUT_MS = 10000;
/** 解析出的音频地址缓存时间（上游签名地址有时效） */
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

interface DouyinStatistics {
  duration?: number;
}

/** 抖音公开页面内嵌的视频对象（字段均可选，按实际返回容错） */
export interface DouyinAweme {
  aweme_id?: string | number;
  desc?: string;
  author?: DouyinAuthor;
  music?: DouyinMusic;
  video?: DouyinVideo;
  duration?: number;
  statistics?: DouyinStatistics;
}

export interface DouyinSourceDeps {
  settings: SettingsService;
}

/** 文本中出现的无协议域名写法（www./m./裸域名） */
const URL_HOST_PATTERN = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|cn|net|org|tv|me|io|cc|info))\b/gi;
/** 带协议的 URL 片段，用于按 URL 标准解析 hostname */
const ABSOLUTE_URL_PATTERN = /https?:\/\/[^\s<>"'，。；]+/gi;

function isDouyinHost(host: string): boolean {
  return /(^|\.)(douyin\.com|iesdouyin\.com)$/i.test(host);
}

/** 收集文本中所有主机名：带协议的用 URL 解析，无协议的用正则兜底 */
function collectHosts(text: string): string[] {
  const hosts: string[] = [];
  let match: RegExpExecArray | null = ABSOLUTE_URL_PATTERN.exec(text);
  while (match !== null) {
    try {
      hosts.push(new URL(match[0]).hostname.toLowerCase());
    } catch {
      // 不完整的 URL 片段忽略，由下方正则兜底
    }
    match = ABSOLUTE_URL_PATTERN.exec(text);
  }
  for (const found of text.matchAll(URL_HOST_PATTERN)) {
    hosts.push(found[1].toLowerCase());
  }
  return Array.from(new Set(hosts));
}

/**
 * 从分享文本、完整链接或纯视频 ID 中提取抖音 aweme_id。
 * 含外部站点域名（如 bilibili.com）的文本一律不认领，避免抢走其他音源的链接；
 * 短链（v.douyin.com/xxx）本身不含 ID，返回空串，由 parseUrl 跟随公开跳转后再提取。
 */
export function extractAwemeId(input: string): string {
  const text = (input ?? '').trim();
  if (!text) {
    return '';
  }
  const hosts = collectHosts(text);
  const hasUrl = hosts.length > 0;
  if (hasUrl && !hosts.some(isDouyinHost)) {
    // 明确的外部站点链接：即使包含 19 位数字也不是抖音视频，交回 SourceManager
    return '';
  }

  // 支持 www./m./www.iesdouyin.com 等子域，以及 /share/video/<id> 分享页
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
    // 含抖音链接但结构中无 ID（短链/分享页），留给 parseUrl 跟随公开跳转
    return '';
  }
  // 无链接的纯文案中出现裸 ID（前后均为非数字）
  const looseMatch = /(?<!\d)(\d{17,22})(?!\d)/.exec(text);
  return looseMatch ? looseMatch[1] : '';
}

/**
 * 从起始花/方括号处扫描配对结束位置，正确跳过字符串内的括号，
 * 避免非贪婪正则在内嵌对象处提前截断。
 */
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

/**
 * 解析抖音公开页面 HTML 中内嵌的 JSON，收集所有视频对象。
 * 支持 window._ROUTER_DATA / window.__INITIAL_STATE__ / RENDER_DATA(base64) 三种常见结构；
 * 页面结构变化或触发风控时返回空数组，由调用方优雅降级。
 */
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
    // 抖音通常对 base64 解码结果再做 URI 编码；未编码时直接 JSON.parse，避免字面量 % 触发 URIError
    const decoded = Buffer.from(renderMatch[1].trim(), 'base64').toString('utf8');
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

/** 判断页面是否为安全验证/风控页（且不含任何可解析数据） */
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

/** 优先取背景音乐直链，其次取视频音轨（缺少音乐轨时的兜底） */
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
    id: randomUUID(),
    title: cleanText(aweme.desc) || cleanText(aweme.music?.title) || `抖音视频 ${id}`,
    artist: cleanText(aweme.author?.nickname) || cleanText(aweme.music?.author) || '抖音用户',
    album: '抖音视频音乐',
    duration: douyinDurationSeconds(aweme.video?.duration ?? aweme.duration ?? aweme.statistics?.duration),
    source: 'network' as const,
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
 * 遇到风控/结构变化统一给出中文提示并降级为空结果，绝不阻塞其他音源。
 * Cookie 为可选项，仅从本机设置读取并通过 StreamProxy 注入，不会上传。
 */
export function createDouyinSource(deps: DouyinSourceDeps): MusicSource {
  const { settings } = deps;

  const requestHeaders = (): Record<string, string> => {
    const cookie = settings.get().douyinCookie?.trim() ?? '';
    return {
      Referer: REFERER,
      'User-Agent': DEFAULT_USER_AGENT,
      ...(cookie ? { Cookie: cookie } : {}),
    };
  };

  const fetchAwemes = async (url: string): Promise<DouyinAweme[]> => {
    const html = await httpText(url, { headers: requestHeaders(), timeoutMs: REQUEST_TIMEOUT_MS });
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
    isEnabled: () => settings.get().enabledSources[SOURCE_ID] !== false,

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
        // 聚合搜索：单个音源失败只记录中文日志并降级为空，不影响其他音源
        log.warn('抖音搜索失败，已降级为空结果（可能需要 Cookie 或稍后重试）', error);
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
        log.warn('抖音音频地址获取失败', error);
        throw new SourceError('NETWORK', '抖音音频地址获取失败，请检查网络或稍后重试');
      }
      if (awemes.length === 0) {
        throw new SourceError(
          'RISK_CONTROL',
          '抖音页面未返回可解析的音频数据（可能需要 Cookie），请在设置中填写本机 Cookie 或稍后重试',
        );
      }
      // 严格按目标 ID 匹配：绝不回退到页面中的相关推荐视频
      const aweme = awemes.find((item) => String(item.aweme_id) === id);
      if (!aweme) {
        throw new SourceError(
          'NOT_FOUND',
          '未找到该抖音视频的音频信息，可能已删除或需要登录，请更换视频或稍后重试',
        );
      }
      const url = extractAudioUrl(aweme);
      if (!url) {
        throw new SourceError('NOT_FOUND', '该抖音视频没有可播放的音频地址，请更换视频重试');
      }
      return { url, headers: requestHeaders(), expiresAt: Date.now() + TRACK_TTL_MS };
    },

    async parseUrl(input: string): Promise<Song | null> {
      const text = (input ?? '').trim();
      if (!text) {
        return null;
      }
      // 入口域名白名单：外部站点链接一律不认领，避免抢走其他音源的链接
      const hosts = collectHosts(text);
      if (hosts.length > 0 && !hosts.some(isDouyinHost)) {
        return null;
      }
      let id = extractAwemeId(text);
      if (!id && hosts.some(isDouyinHost) && /v\.douyin\.com|douyin\.com\/(?:share|note)/i.test(text)) {
        // 仅跟随公开分享短链的 HTTP 跳转读取最终 URL，不请求任何签名接口
        try {
          const response = await httpRequest(text, { headers: requestHeaders(), timeoutMs: REQUEST_TIMEOUT_MS });
          const finalHosts = collectHosts(response.url ?? '');
          // 跳转落地页同样校验域名，防止被外部站点重定向劫持
          id = finalHosts.some(isDouyinHost) ? extractAwemeId(response.url ?? '') : '';
        } catch (error) {
          log.warn('抖音短链展开失败', error);
          throw new SourceError('PARSE', '无法展开抖音短链接，请粘贴完整视频链接或 19 位视频 ID');
        }
      }
      if (!id) {
        // 非抖音内容返回 null，交由 SourceManager 继续询问其他音源
        return null;
      }
      const awemes = await fetchAwemes(`${VIDEO_PAGE_BASE}${id}`);
      // 页面中的相关推荐不能当作目标视频；无匹配则返回 null，由 SourceManager 继续询问其他音源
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
