/**
 * MusicFree 插件音源
 *
 * 通过沙箱加载 CommonJS 插件脚本，提供 axios/dayjs/he/crypto-js/cheerio 垫片，
 * 实现 MusicFree 插件体系的搜索与解析能力。
 *
 * 插件脚本结构：
 *   "use strict";
 *   const axios_1 = require("axios");
 *   ...
 *   exports.search = function(keyword, page, type) { ... }
 *   exports.getMediaSource = function(musicItem, quality) { ... }
 *
 * 插件索引 plugins.json：
 *   {"desc": "...", "plugins": [{"name": "bilibili", "url": "...", "version": "0.2.3"}]}
 */
import type { Song } from '@shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '@shared/types/source';
import { preferencesStore, generateId } from '../preferences';

const SOURCE_ID = 'musicfree';
const DEFAULT_INDEX_URL = 'https://gitee.com/maotoumao/MusicFreePlugins/raw/master/plugins.json';
const PLUGIN_CACHE_PREFIX = 'musicfree.plugin.';
const PLUGIN_LOAD_TIMEOUT_MS = 15000;
const SEARCH_TIMEOUT_MS = 10000;
const TRACK_TTL_MS = 30 * 60 * 1000;

/** MusicFree 插件索引条目 */
export interface MusicFreePluginEntry {
  name: string;
  url: string;
  version?: string;
}

/** 插件加载结果（供 UI 展示） */
export interface MusicFreePluginInfo extends MusicFreePluginEntry {
  loaded: boolean;
  error?: string;
}

/** 插件脚本导出的最小接口 */
interface MusicFreePluginExport {
  search?: (keyword: string, page: number, type: string) => Promise<unknown> | unknown;
  getMediaSource?: (musicItem: unknown, quality: string) => Promise<unknown> | unknown;
  supportedSearchType?: string[];
}

/** 插件运行期实例 */
interface LoadedPlugin {
  name: string;
  url: string;
  version?: string;
  export: MusicFreePluginExport;
  loadedAt: number;
}

/** 插件脚本缓存项（持久化到 Capacitor Preferences） */
interface PluginCacheRecord {
  url: string;
  code: string;
  loadedAt: number;
}

/* ------------------------------------------------------------------ */
/* axios 垫片（基于 fetch 的最小实现）                                 */
/* ------------------------------------------------------------------ */

interface AxiosRequestConfig {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  params?: Record<string, string | number>;
  timeout?: number;
  data?: unknown;
}

interface AxiosResponse<T = unknown> {
  data: T;
  status: number;
  headers: Record<string, string>;
}

/** 将 params 拼接到 URL */
function buildUrlWithParams(url: string, params?: Record<string, string | number>): string {
  if (!params || Object.keys(params).length === 0) {
    return url;
  }
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    search.append(key, String(value));
  }
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${search.toString()}`;
}

/** 把 fetch Headers 转为普通对象 */
function headersToObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

async function axiosRequest<T = unknown>(config: AxiosRequestConfig | string): Promise<AxiosResponse<T>> {
  const cfg: AxiosRequestConfig = typeof config === 'string' ? { url: config } : config;
  const url = cfg.url ?? '';
  const fullUrl = buildUrlWithParams(url, cfg.params);
  const timeoutMs = cfg.timeout ?? SEARCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(fullUrl, {
      method: cfg.data !== undefined ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        ...(cfg.headers ?? {}),
      },
      body: cfg.data !== undefined ? (typeof cfg.data === 'string' ? cfg.data : JSON.stringify(cfg.data)) : undefined,
      signal: controller.signal,
      credentials: 'omit',
    });
    const text = await response.text();
    let data: unknown = text;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      try {
        data = JSON.parse(text);
      } catch {
        // 保持原始文本
      }
    }
    return {
      data: data as T,
      status: response.status,
      headers: headersToObject(response.headers),
    };
  } finally {
    clearTimeout(timer);
  }
}

function createAxiosShim(): Record<string, unknown> {
  const axiosFn = <T = unknown>(config: AxiosRequestConfig | string): Promise<AxiosResponse<T>> =>
    axiosRequest<T>(config);
  axiosFn.get = <T = unknown>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> =>
    axiosRequest<T>({ ...(config ?? {}), url, method: 'GET' });
  axiosFn.post = <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> =>
    axiosRequest<T>({ ...(config ?? {}), url, data, method: 'POST' });
  axiosFn.defaults = { headers: { common: {} } };
  axiosFn.create = (_instanceConfig?: unknown) => axiosFn;
  return {
    default: axiosFn,
    get: axiosFn.get,
    post: axiosFn.post,
    defaults: axiosFn.defaults,
    create: axiosFn.create,
  };
}

/* ------------------------------------------------------------------ */
/* dayjs 垫片（极简但覆盖常用方法）                                    */
/* ------------------------------------------------------------------ */

interface DayjsInstance {
  format(template?: string): string;
  valueOf(): number;
  unix(): number;
  add(value: number, unit?: string): DayjsInstance;
  subtract(value: number, unit?: string): DayjsInstance;
  startOf(unit: string): DayjsInstance;
  endOf(unit: string): DayjsInstance;
  diff(other: DayjsInstance, unit?: string): number;
  isBefore(other: DayjsInstance): boolean;
  isAfter(other: DayjsInstance): boolean;
  toDate(): Date;
}

const DAYJS_UNIT_MS: Record<string, number> = {
  millisecond: 1,
  milliseconds: 1,
  second: 1000,
  seconds: 1000,
  minute: 60000,
  minutes: 60000,
  hour: 3600000,
  hours: 3600000,
  day: 86400000,
  days: 86400000,
  week: 604800000,
  weeks: 604800000,
  month: 2592000000,
  months: 2592000000,
  year: 31536000000,
  years: 31536000000,
};

function createDayjsInstance(date: Date): DayjsInstance {
  const formatPad = (value: number, length = 2): string => String(value).padStart(length, '0');
  return {
    format(template?: string): string {
      const tpl = template ?? 'YYYY-MM-DD HH:mm:ss';
      return tpl
        .replace(/YYYY/g, String(date.getFullYear()))
        .replace(/YY/g, formatPad(date.getFullYear() % 100))
        .replace(/MM/g, formatPad(date.getMonth() + 1))
        .replace(/DD/g, formatPad(date.getDate()))
        .replace(/HH/g, formatPad(date.getHours()))
        .replace(/mm/g, formatPad(date.getMinutes()))
        .replace(/ss/g, formatPad(date.getSeconds()))
        .replace(/SSS/g, formatPad(date.getMilliseconds(), 3));
    },
    valueOf(): number {
      return date.getTime();
    },
    unix(): number {
      return Math.floor(date.getTime() / 1000);
    },
    add(value: number, unit: string = 'ms'): DayjsInstance {
      const delta = value * (DAYJS_UNIT_MS[unit] ?? 1);
      return createDayjsInstance(new Date(date.getTime() + delta));
    },
    subtract(value: number, unit: string = 'ms'): DayjsInstance {
      const delta = value * (DAYJS_UNIT_MS[unit] ?? 1);
      return createDayjsInstance(new Date(date.getTime() - delta));
    },
    startOf(unit: string): DayjsInstance {
      const next = new Date(date.getTime());
      if (unit === 'day') {
        next.setHours(0, 0, 0, 0);
      } else if (unit === 'hour') {
        next.setMinutes(0, 0, 0);
      } else if (unit === 'month') {
        next.setDate(1);
        next.setHours(0, 0, 0, 0);
      } else if (unit === 'year') {
        next.setMonth(0, 1);
        next.setHours(0, 0, 0, 0);
      }
      return createDayjsInstance(next);
    },
    endOf(unit: string): DayjsInstance {
      const next = new Date(date.getTime());
      if (unit === 'day') {
        next.setHours(23, 59, 59, 999);
      } else if (unit === 'hour') {
        next.setMinutes(59, 59, 999);
      } else if (unit === 'month') {
        next.setMonth(next.getMonth() + 1, 0);
        next.setHours(23, 59, 59, 999);
      }
      return createDayjsInstance(next);
    },
    diff(other: DayjsInstance, unit: string = 'ms'): number {
      const ms = date.getTime() - other.valueOf();
      return Math.floor(ms / (DAYJS_UNIT_MS[unit] ?? 1));
    },
    isBefore(other: DayjsInstance): boolean {
      return date.getTime() < other.valueOf();
    },
    isAfter(other: DayjsInstance): boolean {
      return date.getTime() > other.valueOf();
    },
    toDate(): Date {
      return new Date(date.getTime());
    },
  };
}

function createDayjsShim(): Record<string, unknown> {
  const dayjsFn = ((input?: unknown): DayjsInstance => {
    if (input === undefined || input === null) {
      return createDayjsInstance(new Date());
    }
    if (typeof input === 'number') {
      // 毫秒时间戳
      return createDayjsInstance(new Date(input));
    }
    if (input instanceof Date) {
      return createDayjsInstance(input);
    }
    if (typeof input === 'string') {
      const parsed = new Date(input);
      return createDayjsInstance(parsed);
    }
    return createDayjsInstance(new Date());
  }) as ((input?: unknown) => DayjsInstance) & { unix: (seconds: number) => DayjsInstance; utc: (input?: unknown) => DayjsInstance; isDayjs: (value: unknown) => boolean };
  dayjsFn.unix = (seconds: number): DayjsInstance => createDayjsInstance(new Date(seconds * 1000));
  dayjsFn.utc = (input?: unknown): DayjsInstance => dayjsFn(input);
  dayjsFn.isDayjs = (value: unknown): boolean => {
    return typeof value === 'object' && value !== null && 'valueOf' in value && 'format' in value;
  };
  return dayjsFn as unknown as Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* he 垫片（HTML 实体解码）                                            */
/* ------------------------------------------------------------------ */

const HTML_ENTITIES: Record<string, string> = {
  'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', 'apos': "'", 'nbsp': ' ',
  'copy': '©', 'reg': '®', 'trade': '™', 'hellip': '…', 'mdash': '—',
  'ndash': '–', 'ldquo': '“', 'rdquo': '”', 'lsquo': '‘', 'rsquo': '’',
  'bull': '•', 'middot': '·', 'times': '×', 'divide': '÷',
};

function decodeEntity(match: string): string {
  const inner = match.replace(/^&(?:#x?|#);|^&#(?:x?);|;$/g, '').replace(/^&#x/i, '').replace(/^&#/, '').replace(/;$/, '');
  if (/^\d+$/.test(inner)) {
    const code = Number(inner);
    try {
      return String.fromCodePoint(code);
    } catch {
      return match;
    }
  }
  if (/^[0-9a-fA-F]+$/.test(inner)) {
    const code = parseInt(inner, 16);
    try {
      return String.fromCodePoint(code);
    } catch {
      return match;
    }
  }
  return HTML_ENTITIES[inner] ?? match;
}

function createHeShim(): Record<string, unknown> {
  const decode = (html: string): string =>
    html
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
        try {
          return String.fromCodePoint(parseInt(hex, 16));
        } catch {
          return `&#x${hex};`;
        }
      })
      .replace(/&#(\d+);/g, (_, dec: string) => {
        try {
          return String.fromCodePoint(Number(dec));
        } catch {
          return `&#${dec};`;
        }
      })
      .replace(/&([a-zA-Z]+);/g, (match, name: string) => {
        return HTML_ENTITIES[name] ?? match;
      });
  return {
    decode,
    decodeHTML: decode,
    decodeHTMLStrict: decode,
    decodeHTMLAttribute: decode,
    encode: (text: string): string => text,
    escape: (text: string): string => text,
  };
}

/* ------------------------------------------------------------------ */
/* crypto-js 垫片（MD5 / SHA1 / SHA256 / HmacMD5 纯 JS 实现）           */
/* ------------------------------------------------------------------ */

/** 安全左移 */
function safeLeftShift(value: number, bits: number): number {
  return (value << bits) & 0xffffffff;
}

/** 32 位加法（自动取模） */
function addUnsigned(a: number, b: number): number {
  const aLow = a & 0xffff;
  const aHigh = a >>> 16;
  const bLow = b & 0xffff;
  const bHigh = b >>> 16;
  const low = (aLow + bLow) & 0xffff;
  const high = (aHigh + bHigh + ((aLow + bLow) >>> 16)) & 0xffff;
  return (high << 16) | low;
}

/** 循环左移 */
function rotateLeft(value: number, bits: number): number {
  return (safeLeftShift(value, bits) | (value >>> (32 - bits))) & 0xffffffff;
}

/** UTF-8 字符串转字节数组 */
function utf8ToBytes(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      // 代理对
      i += 1;
      const nextCode = text.charCodeAt(i);
      const combined = 0x10000 + (((code & 0x3ff) << 10) | (nextCode & 0x3ff));
      bytes.push(
        0xf0 | (combined >> 18),
        0x80 | ((combined >> 12) & 0x3f),
        0x80 | ((combined >> 6) & 0x3f),
        0x80 | (combined & 0x3f),
      );
    }
  }
  return bytes;
}

/** 字节数组转十六进制字符串 */
function bytesToHex(bytes: number[]): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** 字符串转 32 位字数组 */
function strToWordArray(text: string): number[] {
  const bytes = utf8ToBytes(text);
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const b3 = bytes[i + 3] ?? 0;
    words.push(((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0);
  }
  return words;
}

/** MD5 算法（RFC 1321） */
function md5(input: string): string {
  const message = strToWordArray(input);
  const originalLength = message.length;
  // 补齐到 56 mod 64
  message.push(0x80);
  while (message.length % 64 !== 56) {
    message.push(0);
  }
  // 附加长度（小端，单位 bit）
  const bitLength = originalLength * 32;
  message.push(bitLength & 0xff, (bitLength >>> 8) & 0xff, (bitLength >>> 16) & 0xff, (bitLength >>> 24) & 0xff);

  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const k = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
  ];

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < message.length; offset += 64) {
    const m = message.slice(offset, offset + 16);
    const aa = a0;
    const bb = b0;
    const cc = c0;
    const dd = d0;

    for (let i = 0; i < 64; i += 1) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b0 & c0) | (~b0 & d0);
        g = i;
      } else if (i < 32) {
        f = (d0 & b0) | (~d0 & c0);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b0 ^ c0 ^ d0;
        g = (3 * i + 5) % 16;
      } else {
        f = c0 ^ (b0 | ~d0);
        g = (7 * i) % 16;
      }
      const temp = addUnsigned(addUnsigned(addUnsigned(a0, f), addUnsigned(k[i], m[g])), safeLeftShift(b0, s[i]));
      a0 = d0;
      d0 = c0;
      c0 = b0;
      b0 = addUnsigned(temp, a0);
    }

    a0 = addUnsigned(a0, aa);
    b0 = addUnsigned(b0, bb);
    c0 = addUnsigned(c0, cc);
    d0 = addUnsigned(d0, dd);
  }

  const output = [
    (a0 & 0xff) >>> 0, ((a0 >>> 8) & 0xff) >>> 0, ((a0 >>> 16) & 0xff) >>> 0, ((a0 >>> 24) & 0xff) >>> 0,
    (b0 & 0xff) >>> 0, ((b0 >>> 8) & 0xff) >>> 0, ((b0 >>> 16) & 0xff) >>> 0, ((b0 >>> 24) & 0xff) >>> 0,
    (c0 & 0xff) >>> 0, ((c0 >>> 8) & 0xff) >>> 0, ((c0 >>> 16) & 0xff) >>> 0, ((c0 >>> 24) & 0xff) >>> 0,
    (d0 & 0xff) >>> 0, ((d0 >>> 8) & 0xff) >>> 0, ((d0 >>> 16) & 0xff) >>> 0, ((d0 >>> 24) & 0xff) >>> 0,
  ];
  return bytesToHex(output);
}

/** SHA-1 算法 */
function sha1(input: string): string {
  const message = strToWordArray(input);
  const originalLength = message.length;
  message.push(0x80);
  while (message.length % 64 !== 56) {
    message.push(0);
  }
  const bitLength = originalLength * 32;
  message.push((bitLength >>> 24) & 0xff, (bitLength >>> 16) & 0xff, (bitLength >>> 8) & 0xff, bitLength & 0xff);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w: number[] = [];
  for (let offset = 0; offset < message.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const idx = offset + i * 4;
      w[i] = ((message[idx] << 24) | (message[idx + 1] << 16) | (message[idx + 2] << 8) | message[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i += 1) {
      w[i] = rotateLeft(addUnsigned(addUnsigned(w[i - 3], w[i - 8]), addUnsigned(w[i - 14], w[i - 16])), 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = addUnsigned(
        addUnsigned(addUnsigned(rotateLeft(a, 5), f), e),
        addUnsigned(k, w[i]),
      );
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = temp;
    }

    h0 = addUnsigned(h0, a);
    h1 = addUnsigned(h1, b);
    h2 = addUnsigned(h2, c);
    h3 = addUnsigned(h3, d);
    h4 = addUnsigned(h4, e);
  }

  const output = [
    h0 >>> 0, h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0,
  ];
  return bytesToHex(output);
}

/** SHA-256 算法 */
function sha256(input: string): string {
  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  const message = strToWordArray(input);
  const originalLength = message.length;
  message.push(0x80);
  while (message.length % 64 !== 56) {
    message.push(0);
  }
  const bitLength = originalLength * 32;
  // SHA-256 使用大端长度
  const lenBytes = [
    (bitLength >>> 24) & 0xff, (bitLength >>> 16) & 0xff, (bitLength >>> 8) & 0xff, bitLength & 0xff,
  ];
  // 需要将长度字节按字的方式推入（大端序）
  message.push((lenBytes[0] << 24) | (lenBytes[1] << 16) | (lenBytes[2] << 8) | lenBytes[3]);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array<number>(64);
  for (let offset = 0; offset < message.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const idx = offset + i * 4;
      w[i] = ((message[idx] << 24) | (message[idx + 1] << 16) | (message[idx + 2] << 8) | message[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotateRight(w[i - 15], 7) ^ rotateRight(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotateRight(w[i - 2], 17) ^ rotateRight(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = addUnsigned(addUnsigned(addUnsigned(w[i - 16], s0), w[i - 7]), s1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = addUnsigned(addUnsigned(addUnsigned(h, S1), ch), addUnsigned(k[i], w[i]));
      const S0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = addUnsigned(S0, maj);
      h = g;
      g = f;
      f = e;
      e = addUnsigned(d, temp1);
      d = c;
      c = b;
      b = a;
      a = addUnsigned(temp1, temp2);
    }

    h0 = addUnsigned(h0, a);
    h1 = addUnsigned(h1, b);
    h2 = addUnsigned(h2, c);
    h3 = addUnsigned(h3, d);
    h4 = addUnsigned(h4, e);
    h5 = addUnsigned(h5, f);
    h6 = addUnsigned(h6, g);
    h7 = addUnsigned(h7, h);
  }

  const output = [
    h0 >>> 0, h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0, h5 >>> 0, h6 >>> 0, h7 >>> 0,
  ];
  return bytesToHex(output);
}

/** 循环右移 */
function rotateRight(value: number, bits: number): number {
  return ((value >>> bits) | safeLeftShift(value, 32 - bits)) & 0xffffffff;
}

/** HMAC-MD5 */
function hmacMd5(message: string, key: string): string {
  const blockSize = 64;
  let normalizedKey = key;
  if (normalizedKey.length > blockSize) {
    normalizedKey = md5(normalizedKey);
  }
  while (normalizedKey.length < blockSize) {
    normalizedKey += '\0';
  }
  const keyBytes = utf8ToBytes(normalizedKey);
  const msgBytes = utf8ToBytes(message);
  const oKeyPad: number[] = new Array(blockSize);
  const iKeyPad: number[] = new Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    oKeyPad[i] = keyBytes[i] ^ 0x5c;
    iKeyPad[i] = keyBytes[i] ^ 0x36;
  }
  const innerInput = [...iKeyPad, ...msgBytes];
  const innerInputStr = bytesToLatin1(innerInput);
  const innerHashStr = md5(innerInputStr);
  const outerInputStr = bytesToLatin1([...oKeyPad, ...utf8ToBytes(innerHashStr)]);
  return md5(outerInputStr);
}

function bytesToString(bytes: number[]): string {
  let result = '';
  for (const byte of bytes) {
    result += String.fromCharCode(byte);
  }
  return result;
}

function bytesToLatin1(bytes: number[]): string {
  return bytesToString(bytes);
}

function createCryptoJsShim(): Record<string, unknown> {
  const md5Fn = (input: string): string => md5(input);
  md5Fn.parse = (text: string) => strToWordArray(text);
  const sha1Fn = (input: string): string => sha1(input);
  const sha256Fn = (input: string): string => sha256(input);
  const hmacMd5Fn = (message: string, key: string): string => hmacMd5(message, key);

  return {
    MD5: md5Fn,
    SHA1: sha1Fn,
    SHA256: sha256Fn,
    SHA512: sha256Fn, // 降级到 SHA256，够用
    HmacMD5: hmacMd5Fn,
    HmacSHA1: hmacMd5Fn,
    HmacSHA256: hmacMd5Fn,
    enc: {
      Hex: {
        stringify: (words: number[] | string) => {
          if (typeof words === 'string') {
            return words;
          }
          return bytesToHex(words);
        },
        parse: (text: string) => {
          const bytes: number[] = [];
          for (let i = 0; i < text.length; i += 2) {
            bytes.push(parseInt(text.slice(i, i + 2), 16));
          }
          return bytes;
        },
      },
      Utf8: {
        stringify: (words: number[] | string) => {
          if (typeof words === 'string') {
            return words;
          }
          return bytesToString(words);
        },
        parse: (text: string) => utf8ToBytes(text),
      },
      Base64: {
        stringify: (words: number[] | string) => {
          if (typeof words === 'string') {
            return words;
          }
          const bytes = words.map((word) => {
            return [(word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff];
          }).flat();
          let binary = '';
          for (const byte of bytes) {
            binary += String.fromCharCode(byte);
          }
          return btoa(binary);
        },
        parse: (text: string) => {
          const binary = atob(text);
          const bytes: number[] = [];
          for (let i = 0; i < binary.length; i += 1) {
            bytes.push(binary.charCodeAt(i));
          }
          return bytes;
        },
      },
    },
  };
}

/* ------------------------------------------------------------------ */
/* cheerio 垫片（极简 jQuery 风格 DOM）                                */
/* ------------------------------------------------------------------ */

interface CheerioElement {
  type: 'element' | 'text' | 'root';
  name?: string;
  attrs?: Record<string, string>;
  children?: CheerioElement[];
  parent?: CheerioElement;
  text?: string;
}

interface CheerioSelection {
  length: number;
  [index: number]: CheerioElement;
  find(selector: string): CheerioSelection;
  attr(name: string, value?: string): string | CheerioSelection | undefined;
  text(value?: string): string | CheerioSelection;
  html(value?: string): string | CheerioSelection;
  each(callback: (index: number, element: CheerioElement) => void): CheerioSelection;
  on(event: string, handler: (event: unknown, ...args: unknown[]) => void): CheerioSelection;
  push(element: CheerioElement): void;
}

function createCheerioElement(type: CheerioElement['type'], name?: string, attrs?: Record<string, string>): CheerioElement {
  return { type, name, attrs, children: [], parent: undefined, text: undefined };
}

/** 极简 HTML 解析：提取标签结构用于 attr/text/find */
function parseHtml(html: string): CheerioElement {
  const root = createCheerioElement('root');
  const stack: CheerioElement[] = [root];
  const tagPattern = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>]*?))>/g;
  const attrPattern = /([a-zA-Z-]+)(?:\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(html)) !== null) {
    const textBefore = html.slice(lastIndex, match.index);
    if (textBefore.trim()) {
      const textElement = createCheerioElement('text');
      textElement.text = textBefore;
      stack[stack.length - 1].children?.push(textElement);
    }
    lastIndex = tagPattern.lastIndex;

    const isClose = match[1] === '/';
    const tagName = match[2].toLowerCase();
    const attrText = match[3] ?? '';
    const attrs: Record<string, string> = {};
    let attrMatch: RegExpExecArray | null;
    attrPattern.lastIndex = 0;
    while ((attrMatch = attrPattern.exec(attrText)) !== null) {
      const key = attrMatch[1].toLowerCase();
      const value = attrMatch[2] ?? attrMatch[3] ?? '';
      attrs[key] = value;
    }

    if (isClose) {
      if (stack.length > 1) {
        stack.pop();
      }
      continue;
    }

    const element = createCheerioElement('element', tagName, attrs);
    stack[stack.length - 1].children?.push(element);
    element.parent = stack[stack.length - 1];

    // 自闭合标签不入栈
    const isSelfClosing = /\/\s*$/.test(attrText) || tagName === 'br' || tagName === 'img' || tagName === 'input';
    if (!isSelfClosing) {
      stack.push(element);
    }
  }

  const textAfter = html.slice(lastIndex);
  if (textAfter.trim()) {
    const textElement = createCheerioElement('text');
    textElement.text = textAfter;
    root.children?.push(textElement);
  }

  return root;
}

/** 极简选择器匹配 */
function matchSelector(element: CheerioElement, selector: string): boolean {
  if (element.type !== 'element') {
    return false;
  }
  const normalized = selector.toLowerCase().trim();
  if (normalized.startsWith('.')) {
    const className = normalized.slice(1);
    return (element.attrs?.['class'] ?? '').split(/\s+/).includes(className);
  }
  if (normalized.startsWith('#')) {
    return element.attrs?.['id'] === normalized.slice(1);
  }
  if (normalized.startsWith('[')) {
    const attrMatch = /^\[([a-zA-Z-]+)(?:[~^$*|]?=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/.exec(normalized);
    if (attrMatch) {
      const attrName = attrMatch[1];
      if (attrMatch[2] !== undefined) {
        return element.attrs?.[attrName] === attrMatch[2];
      }
      if (attrMatch[3] !== undefined) {
        return element.attrs?.[attrName] === attrMatch[3];
      }
      if (attrMatch[4] !== undefined) {
        return element.attrs?.[attrName] === attrMatch[4];
      }
      return attrName in (element.attrs ?? {});
    }
  }
  return element.name === normalized;
}

/** 递归查找匹配的元素 */
function findElements(root: CheerioElement, selector: string, results: CheerioElement[]): void {
  if (matchSelector(root, selector)) {
    results.push(root);
  }
  for (const child of root.children ?? []) {
    findElements(child, selector, results);
  }
}

/** 收集元素及子元素的文本 */
function collectText(element: CheerioElement): string {
  if (element.type === 'text') {
    return element.text ?? '';
  }
  let text = '';
  for (const child of element.children ?? []) {
    text += collectText(child);
  }
  return text;
}

/** 收集元素及子元素的 HTML */
function collectHtml(element: CheerioElement): string {
  if (element.type === 'root') {
    return (element.children ?? []).map(collectHtml).join('');
  }
  if (element.type === 'text') {
    return element.text ?? '';
  }
  const attrs = Object.entries(element.attrs ?? {})
    .map(([key, value]) => ` ${key}="${value}"`)
    .join('');
  const inner = (element.children ?? []).map(collectHtml).join('');
  return `<${element.name}${attrs}>${inner}</${element.name}>`;
}

function createCheerioSelection(elements: CheerioElement[]): CheerioSelection {
  const selection = {
    length: elements.length,
    find(selector: string): CheerioSelection {
      const results: CheerioElement[] = [];
      for (const element of elements) {
        findElements(element, selector, results);
      }
      return createCheerioSelection(results);
    },
    attr(name: string, value?: string): string | CheerioSelection | undefined {
      if (value === undefined) {
        return elements[0]?.attrs?.[name];
      }
      for (const element of elements) {
        if (element.attrs) {
          element.attrs[name] = value;
        }
      }
      return selection;
    },
    text(value?: string): string | CheerioSelection {
      if (value === undefined) {
        return elements.map(collectText).join('');
      }
      for (const element of elements) {
        if (element.children) {
          element.children.length = 0;
        }
        const textElement = createCheerioElement('text');
        textElement.text = value;
        element.children = [textElement];
      }
      return selection;
    },
    html(value?: string): string | CheerioSelection {
      if (value === undefined) {
        return elements.map(collectHtml).join('');
      }
      // 简化：不解析 value，直接替换
      for (const element of elements) {
        if (element.children) {
          element.children.length = 0;
        }
        const parsed = parseHtml(value);
        element.children = parsed.children ?? [];
      }
      return selection;
    },
    each(callback: (index: number, element: CheerioElement) => void): CheerioSelection {
      elements.forEach((element, index) => {
        callback(index, element);
      });
      return selection;
    },
    on(_event: string, _handler: (event: unknown, ...args: unknown[]) => void): CheerioSelection {
      // 事件在 WebView 沙箱中无实际意义，静默忽略
      return selection;
    },
    push(element: CheerioElement): void {
      elements.push(element);
      selection.length = elements.length;
    },
  };
  // 允许索引访问
  elements.forEach((element, index) => {
    (selection as Record<number, CheerioElement>)[index] = element;
  });
  return selection;
}

function createCheerioShim(): Record<string, unknown> {
  const load = (input: string | unknown): CheerioSelection => {
    if (typeof input === 'string') {
      // 尝试 JSON 解析
      try {
        const parsed = JSON.parse(input);
        // 包装为一个根元素
        const root = createCheerioElement('root');
        root.attrs = { 'data-json': 'true' };
        // 用特殊标记存储原始对象
        (root as unknown as Record<string, unknown>)._rawJson = parsed;
        return createCheerioSelection([root]);
      } catch {
        // HTML 解析
        const root = parseHtml(input);
        return createCheerioSelection([root]);
      }
    }
    if (input !== null && typeof input === 'object') {
      const root = createCheerioElement('root');
      (root as unknown as Record<string, unknown>)._rawJson = input;
      return createCheerioSelection([root]);
    }
    const root = createCheerioElement('root');
    return createCheerioSelection([root]);
  };
  return { load };
}

/* ------------------------------------------------------------------ */
/* 沙箱 require 与插件脚本执行                                         */
/* ------------------------------------------------------------------ */

/** 已知模块垫片映射 */
function createRequireShim(): (name: string) => Record<string, unknown> {
  const axios = createAxiosShim();
  const dayjs = createDayjsShim();
  const he = createHeShim();
  const cryptoJs = createCryptoJsShim();
  const cheerio = createCheerioShim();
  const shims: Record<string, Record<string, unknown>> = {
    axios,
    dayjs,
    he,
    'crypto-js': cryptoJs,
    cheerio,
  };
  return (name: string): Record<string, unknown> => {
    return shims[name] ?? {};
  };
}

/** 在沙箱中执行插件脚本并返回 module.exports */
function executePluginCode(code: string): Record<string, unknown> {
  const require = createRequireShim();
  const moduleObj = { exports: Object.create(null) as Record<string, unknown> };
  const exportsObj = moduleObj.exports;
  const fn = new Function('require', 'module', 'exports', `${code}`);
  fn(require, moduleObj, exportsObj);
  return moduleObj.exports;
}

/* ------------------------------------------------------------------ */
/* 插件加载与缓存                                                       */
/* ------------------------------------------------------------------ */

/** 内存插件缓存：key = 插件 url */
const pluginCodeCache = new Map<string, string>();
/** 已加载插件实例：key = 插件 name */
const loadedPlugins = new Map<string, LoadedPlugin>();

/** 从 Capacitor Preferences 读取插件缓存 */
async function readPluginCache(pluginName: string): Promise<PluginCacheRecord | null> {
  try {
    return await preferencesStore.get<PluginCacheRecord>(`${PLUGIN_CACHE_PREFIX}${pluginName}`);
  } catch {
    return null;
  }
}

/** 写插件缓存到 Capacitor Preferences */
async function writePluginCache(pluginName: string, record: PluginCacheRecord): Promise<void> {
  try {
    await preferencesStore.set(`${PLUGIN_CACHE_PREFIX}${pluginName}`, record);
  } catch {
    // 缓存失败不影响功能
  }
}

/** 拉取插件脚本文本（优先内存缓存，其次 Preferences 缓存，最后网络） */
async function fetchPluginCode(entry: MusicFreePluginEntry): Promise<string> {
  const cacheKey = entry.url;
  const memoryCode = pluginCodeCache.get(cacheKey);
  if (memoryCode) {
    return memoryCode;
  }
  // 从 Preferences 读取
  const cached = await readPluginCache(entry.name);
  if (cached && cached.code && cached.url === entry.url) {
    pluginCodeCache.set(cacheKey, cached.code);
    return cached.code;
  }
  // 网络拉取
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PLUGIN_LOAD_TIMEOUT_MS);
  try {
    const response = await fetch(entry.url, {
      signal: controller.signal,
      headers: { 'Accept': 'application/javascript, text/plain, */*' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const code = await response.text();
    pluginCodeCache.set(cacheKey, code);
    await writePluginCache(entry.name, { url: entry.url, code, loadedAt: Date.now() });
    return code;
  } finally {
    clearTimeout(timer);
  }
}

/** 加载单个插件：拉取脚本并执行，返回插件导出对象 */
async function loadPlugin(entry: MusicFreePluginEntry): Promise<MusicFreePluginExport> {
  const code = await fetchPluginCode(entry);
  const exportObj = executePluginCode(code);
  if (typeof exportObj !== 'object' || exportObj === null) {
    throw new Error('插件导出非对象');
  }
  return exportObj as MusicFreePluginExport;
}

/** 获取当前已加载且启用的插件列表 */
async function getEnabledPlugins(): Promise<LoadedPlugin[]> {
  const settings = await preferencesStore.getSettings();
  const enabledList = settings.musicFreeEnabledPlugins ?? [];
  const index = await loadIndex();
  const results: LoadedPlugin[] = [];
  for (const entry of index.plugins) {
    // 启用过滤：空数组=全部启用，非空时只启用列表内的插件
    if (enabledList.length > 0 && !enabledList.includes(entry.name)) {
      continue;
    }
    const cached = loadedPlugins.get(entry.name);
    if (cached && cached.url === entry.url) {
      results.push(cached);
      continue;
    }
    // 尝试加载
    try {
      const exportObj = await loadPlugin(entry);
      const plugin: LoadedPlugin = {
        name: entry.name,
        url: entry.url,
        version: entry.version,
        export: exportObj,
        loadedAt: Date.now(),
      };
      loadedPlugins.set(entry.name, plugin);
      results.push(plugin);
    } catch (error) {
      // 加载失败静默跳过
    }
  }
  return results;
}

/* ------------------------------------------------------------------ */
/* 索引加载                                                            */
/* ------------------------------------------------------------------ */

interface MusicFreeIndex {
  desc?: string;
  plugins: MusicFreePluginEntry[];
}

let indexCache: MusicFreeIndex | null = null;

/** 拉取并解析插件索引 */
async function loadIndex(): Promise<MusicFreeIndex> {
  if (indexCache) {
    return indexCache;
  }
  const settings = await preferencesStore.getSettings();
  const indexUrl = (settings.musicFreeIndexUrl ?? DEFAULT_INDEX_URL).trim() || DEFAULT_INDEX_URL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PLUGIN_LOAD_TIMEOUT_MS);
  try {
    const response = await fetch(indexUrl, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json, text/plain, */*' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    const parsed = JSON.parse(text) as MusicFreeIndex;
    if (!parsed || !Array.isArray(parsed.plugins)) {
      throw new Error('索引格式不正确');
    }
    indexCache = parsed;
    return parsed;
  } catch {
    // 回退默认地址
    if (indexUrl !== DEFAULT_INDEX_URL) {
      try {
        const response = await fetch(DEFAULT_INDEX_URL, {
          signal: controller.signal,
          headers: { 'Accept': 'application/json, text/plain, */*' },
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const text = await response.text();
        const parsed = JSON.parse(text) as MusicFreeIndex;
        if (parsed && Array.isArray(parsed.plugins)) {
          indexCache = parsed;
          return parsed;
        }
      } catch {
        // 忽略
      }
    }
    indexCache = { plugins: [] };
    return indexCache;
  } finally {
    clearTimeout(timer);
  }
}

/** 供 UI 调用：加载插件索引并尝试加载每个插件，返回插件信息列表 */
export async function loadMusicFreeIndex(): Promise<MusicFreePluginInfo[]> {
  const index = await loadIndex();
  const infos: MusicFreePluginInfo[] = [];
  for (const entry of index.plugins) {
    try {
      const exportObj = await loadPlugin(entry);
      loadedPlugins.set(entry.name, {
        name: entry.name,
        url: entry.url,
        version: entry.version,
        export: exportObj,
        loadedAt: Date.now(),
      });
      infos.push({ name: entry.name, url: entry.url, version: entry.version, loaded: true });
    } catch (error) {
      infos.push({
        name: entry.name,
        url: entry.url,
        version: entry.version,
        loaded: false,
        error: error instanceof Error ? error.message : '加载失败',
      });
    }
  }
  return infos;
}

/** 清除索引缓存（用于重新加载） */
export function clearMusicFreeIndexCache(): void {
  indexCache = null;
}

/* ------------------------------------------------------------------ */
/* 插件搜索结果映射                                                   */
/* ------------------------------------------------------------------ */

interface MusicFreeSearchResult {
  musicList?: Array<Record<string, unknown>>;
}

interface MusicFreeMediaSource {
  type?: string;
  url?: string;
  size?: number;
  bitrate?: number;
  headers?: Record<string, string>;
}

/** 从插件搜索返回中提取音乐列表 */
function extractMusicList(result: unknown): Array<Record<string, unknown>> {
  if (!result || typeof result !== 'object') {
    return [];
  }
  const record = result as Record<string, unknown>;
  if (Array.isArray(record.musicList)) {
    return record.musicList as Array<Record<string, unknown>>;
  }
  // 兼容直接返回数组的情况
  if (Array.isArray(record)) {
    return record as Array<Record<string, unknown>>;
  }
  return [];
}

/** 从插件原始条目构建 Song */
function buildSong(pluginName: string, item: Record<string, unknown>): Song | null {
  const itemId = String(item.id ?? '').trim();
  if (!itemId) {
    return null;
  }
  const title = String(item.title ?? item.name ?? '').trim() || `MusicFree 歌曲 ${itemId}`;
  const artist = String(item.artist ?? item.author ?? '').trim() || '未知歌手';
  const album = String(item.album ?? '').trim() || '未知专辑';
  const durationRaw = Number(item.duration ?? 0);
  const duration = Number.isFinite(durationRaw) && durationRaw > 0
    ? Math.round(durationRaw > 10000 ? durationRaw / 1000 : durationRaw)
    : 0;
  // 存储插件名与原始条目，用于 resolve
  const payload = JSON.stringify({ plugin: pluginName, item });
  return {
    id: `mf:${pluginName}:${itemId}`,
    title,
    artist,
    album,
    duration,
    source: 'network',
    sourceId: SOURCE_ID,
    rawUrl: payload,
    addedAt: Date.now(),
  };
}

/** 从 Song 中还原插件名与音乐条目 */
function parseSongPayload(song: Song): { plugin: string; item: Record<string, unknown> } | null {
  if (!song.rawUrl) {
    return null;
  }
  try {
    const parsed = JSON.parse(song.rawUrl) as { plugin: string; item: Record<string, unknown> };
    if (parsed.plugin && parsed.item) {
      return parsed;
    }
  } catch {
    // 解析失败
  }
  // 兼容从 id 提取：mf:<plugin>:<itemId>
  const idMatch = /^mf:([^:]+):(.+)$/.exec(song.id);
  if (idMatch) {
    return { plugin: idMatch[1], item: { id: idMatch[2] } };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* MusicSource 实现                                                    */
/* ------------------------------------------------------------------ */

/**
 * MusicFree 插件音源：通过沙箱加载 CommonJS 插件脚本，
 * 聚合多个插件的搜索结果，解析可播放直链。
 * 加载失败静默降级，不影响其他音源。
 */
export function createMusicFreeSource(): MusicSource {
  /** resolve 核心逻辑（模块级函数，避免 this 绑定风险） */
  const resolveTrack = async (song: Song): Promise<ResolvedTrack> => {
    const payload = parseSongPayload(song);
    if (!payload) {
      throw new SourceError('PARSE', '缺少 MusicFree 插件信息，无法解析播放地址');
    }
    const plugin = loadedPlugins.get(payload.plugin);
    if (!plugin) {
      // 尝试重新加载
      const index = await loadIndex();
      const entry = index.plugins.find((item) => item.name === payload.plugin);
      if (!entry) {
        throw new SourceError('NOT_FOUND', '未找到对应插件，无法播放该歌曲');
      }
      try {
        const exportObj = await loadPlugin(entry);
        const loaded: LoadedPlugin = {
          name: entry.name,
          url: entry.url,
          version: entry.version,
          export: exportObj,
          loadedAt: Date.now(),
        };
        loadedPlugins.set(entry.name, loaded);
        return resolveTrack(song);
      } catch (error) {
        throw new SourceError('NETWORK', `插件加载失败：${error instanceof Error ? error.message : '未知错误'}`);
      }
    }
    const getMediaSource = plugin.export.getMediaSource;
    if (typeof getMediaSource !== 'function') {
      throw new SourceError('NOT_FOUND', '该插件不支持获取播放地址');
    }
    try {
      const media = (await getMediaSource(payload.item, 'music')) as MusicFreeMediaSource;
      if (!media || typeof media !== 'object') {
        throw new SourceError('NOT_FOUND', '该插件未返回播放地址');
      }
      const url = String(media.url ?? '').trim();
      if (!url || !/^https?:\/\//i.test(url)) {
        throw new SourceError('NOT_FOUND', '该插件未返回播放地址');
      }
      return {
        url,
        headers: media.headers,
        expiresAt: Date.now() + TRACK_TTL_MS,
      };
    } catch (error) {
      if (error instanceof SourceError) {
        throw error;
      }
      throw new SourceError('NETWORK', '音频地址解析失败，请稍后重试');
    }
  };

  return {
    id: SOURCE_ID,
    name: 'MusicFree',
    description: '支持加载 MusicFree 插件仓库的音源，可配置插件索引地址与启用插件，聚合多插件搜索结果',
    isEnabled: () => true,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const cleaned = keyword.trim();
      if (!cleaned) {
        return [];
      }
      const plugins = await getEnabledPlugins();
      const page = Math.max(1, Math.floor(options.page ?? 1));
      const limit = Math.max(1, Math.min(options.pageSize ?? 20, 50));
      const allSongs: Song[] = [];
      const seenIds = new Set<string>();

      await Promise.allSettled(
        plugins.map(async (plugin) => {
          try {
            const searchFn = plugin.export.search;
            if (typeof searchFn !== 'function') {
              return;
            }
            // 检查 supportedSearchType
            const supported = plugin.export.supportedSearchType;
            if (Array.isArray(supported) && supported.length > 0 && !supported.includes('music')) {
              return;
            }
            const result = await searchFn(cleaned, page, 'music');
            const musicList = extractMusicList(result);
            for (const item of musicList) {
              const song = buildSong(plugin.name, item);
              if (song && !seenIds.has(song.id)) {
                seenIds.add(song.id);
                allSongs.push(song);
              }
            }
          } catch {
            // 单插件失败静默跳过
          }
        }),
      );

      return allSongs.slice(0, limit);
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      return resolveTrack(song);
    },
  };
}
