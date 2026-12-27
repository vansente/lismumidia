import type { Song } from '../types/models';
import { songIdentityKey } from './libraryIdentity';

/**
 * 播放缓存的纯函数集合：不依赖 Electron / Node，渲染层与单测均可直接引用。
 * 歌曲 id 每次搜索都会变化，缓存键必须来自「音源 + 曲目身份」。
 */

/** 缓存文件名中允许使用的扩展名（顺序即查找优先级） */
export const AUDIO_CACHE_EXTENSIONS = ['m4a', 'mp3', 'flac', 'ogg', 'wav', 'webm', 'aac', 'bin'] as const;

/** 缓存键长度：sha256 取前 32 位十六进制（128 bit），碰撞概率可忽略 */
const CACHE_KEY_LENGTH = 32;

/** SHA-256 轮常量 */
const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0;
}

/**
 * 纯 TypeScript SHA-256（避免在 shared 中引入 node:crypto，保证渲染层类型检查通过）。
 * 对同一字符串在 Node / Chromium 中输出一致，用于缓存键计算与单测校验。
 */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const length = bytes.length;
  const zeroPadding = (56 - ((length + 1) % 64) + 64) % 64;
  const paddedLength = length + 1 + zeroPadding + 8;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes, 0);
  padded[length] = 0x80;
  const bitLength = length * 8;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const words = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      words[i] = view.getUint32(offset + i * 4);
    }
    for (let i = 16; i < 64; i += 1) {
      const x = words[i - 15];
      const y = words[i - 2];
      const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
      const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
      words[i] = (words[i - 16] + s0 + words[i - 7] + s1) >>> 0;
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
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + choose + SHA256_K[i] + words[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((value) => value.toString(16).padStart(8, '0'))
    .join('');
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * 稳定的曲目身份串：优先使用平台侧稳定 id（bvid / douyinId），
 * 否则退化为「音源 + 标题 + 歌手 + 专辑」；与 historyDedupeKey 思路一致。
 */
export function audioCacheIdentity(song: Song): string {
  return songIdentityKey(song);
}

/** 缓存键：对稳定身份串做 sha256 并截断，避免超长/非法文件名 */
export function audioCacheKey(song: Song): string {
  return sha256Hex(audioCacheIdentity(song)).slice(0, CACHE_KEY_LENGTH);
}

/** 由 Content-Type 推断扩展名，保证 file:// 播放时 Chromium 能识别媒体类型 */
export function audioCacheExtensionFromMime(mime?: string | null): string {
  const value = normalize(mime).split(';')[0];
  switch (value) {
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'audio/aac':
      return 'm4a';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'audio/webm':
      return 'webm';
    case 'audio/flac':
    case 'audio/x-flac':
      return 'flac';
    default:
      return 'bin';
  }
}

/** 缓存文件名：<稳定键>.<扩展名> */
export function audioCacheFileName(song: Song, extension = 'bin'): string {
  const ext = AUDIO_CACHE_EXTENSIONS.includes(extension as typeof AUDIO_CACHE_EXTENSIONS[number])
    ? extension
    : 'bin';
  return `${audioCacheKey(song)}.${ext}`;
}

/** 同一首歌可能因 Content-Type 推断差异生成不同扩展名，命中时逐一查找 */
export function audioCacheCandidateNames(song: Song): string[] {
  return AUDIO_CACHE_EXTENSIONS.map((ext) => audioCacheFileName(song, ext));
}

/** 是否为本服务管理的缓存文件；清空缓存时只删这些，保护用户放在同目录的其他文件 */
export function isAudioCacheFileName(fileName: string): boolean {
  return /^[a-f0-9]{32}\.(m4a|mp3|flac|ogg|wav|webm|aac|bin)$/.test(fileName)
    || /^\.[a-f0-9]{32}\.[a-f0-9-]+\.part$/.test(fileName);
}

/**
 * 只缓存完整（或从 0 开始）的响应，避免分片请求写坏缓存。
 * 无 Range 头与 bytes=0- 均可；bytes=100-200 等拖动请求直接跳过。
 */
export function isCacheableRange(range?: string | null): boolean {
  if (!range) {
    return true;
  }
  return /^bytes=0-\s*$/.test(range.trim().toLowerCase());
}

/** Content-Range 必须从头开始，否则该响应只是一段分片，不能作为完整缓存 */
export function isCacheableContentRange(contentRange?: string | null): boolean {
  if (!contentRange) {
    return true;
  }
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/.exec(contentRange.trim().toLowerCase());
  if (!match) {
    return false;
  }
  // 必须从 0 开始且覆盖完整长度；服务端自行截断的分片不能当成完整缓存
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? Number.NaN : Number(match[3]);
  return start === 0 && Number.isFinite(total) && end === total - 1;
}

/** 本地歌曲本身就在磁盘上，无需缓存 */
export function isCacheableSong(song: Song): boolean {
  return song.source !== 'local' && Boolean(song.title || song.bvid || song.douyinId);
}
