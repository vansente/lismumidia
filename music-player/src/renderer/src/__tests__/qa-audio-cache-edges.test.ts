import { EventEmitter } from 'node:events';
import {
  closeSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    transports: { file: {}, console: {} },
  },
}));

interface MockResponseSpec {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  /** 使用不结束的 PassThrough，配合 errorAfterStart 模拟传输中途断开 */
  slow?: boolean;
  errorAfterStart?: boolean;
}

const mockState = vi.hoisted(() => ({
  userData: '',
  enabled: true,
  dir: '',
  responses: [] as MockResponseSpec[],
  requestHeaders: [] as Array<Record<string, string>>,
  requests: [] as Array<EventEmitter & { abort: () => void; end: () => void }>,
}));

vi.mock('electron', () => ({
  app: { getPath: () => mockState.userData },
  net: {
    request: vi.fn((options: { url: string; headers: Record<string, string> }) => {
      mockState.requestHeaders.push({ ...options.headers });
      const request = new EventEmitter() as EventEmitter & {
        abort: () => void;
        end: () => void;
      };
      request.abort = vi.fn(() => undefined);
      request.end = vi.fn(() => {
        setImmediate(() => {
          const spec = mockState.responses.shift() ?? {};
          const body = spec.body ?? 'AUDIO-BYTES';
          const status = spec.status ?? 200;
          const headers = spec.headers ?? {
            'content-type': 'audio/mpeg',
            'content-length': String(Buffer.byteLength(body)),
          };
          let response: Readable & { statusCode: number; headers: Record<string, string> };
          if (spec.slow) {
            const stream = new PassThrough() as PassThrough & {
              statusCode: number;
              headers: Record<string, string>;
            };
            stream.statusCode = status;
            stream.headers = headers;
            stream.write(Buffer.from(body));
            response = stream;
          } else {
            response = Readable.from([Buffer.from(body)]) as Readable & {
              statusCode: number;
              headers: Record<string, string>;
            };
            response.statusCode = status;
            response.headers = headers;
          }
          request.emit('response', response);
          if (spec.errorAfterStart) {
            setImmediate(() => response.emit('error', new Error('net::ERR_CONNECTION_RESET')));
          }
        });
      });
      mockState.requests.push(request);
      return request;
    }),
  },
}));

import type { Song } from '@shared/types/models';
import {
  audioCacheFileName,
  audioCacheKey,
  isAudioCacheFileName,
  isCacheableContentRange,
  isCacheableRange,
  sha256Hex,
} from '@shared/utils/audioCache';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { AudioCacheService, MAX_AUDIO_CACHE_BYTES } from '../../../main/services/AudioCacheService';
import { resolvePlaybackUrl } from '../../../main/services/PlaybackResolver';
import { SourceManager } from '../../../main/services/SourceManager';
import { StreamProxyService } from '../../../main/services/StreamProxyService';
import { defaultSettings } from '../utils/defaultSettings';

function makeSong(id: string, overrides: Partial<Song> = {}): Song {
  return {
    id,
    title: '测试歌曲',
    artist: '测试歌手',
    album: '测试专辑',
    duration: 120,
    source: 'bilibili',
    sourceId: 'bilibili',
    bvid: 'BV1xx411c7mD',
    addedAt: 1,
    ...overrides,
  };
}

/** 创建稀疏大文件，避免真实写入 2GB 数据拖慢测试 */
function createSparseFile(path: string, size: number, mtimeMs: number): void {
  const fd = openSync(path, 'w');
  try {
    ftruncateSync(fd, size);
  } finally {
    closeSync(fd);
  }
  utimesSync(path, new Date(mtimeMs), new Date(mtimeMs));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('QA - 缓存身份 / Range / 文件名边界', () => {
  it('SHA-256 多向量正确（含 UTF-8 多字节）', () => {
    expect(sha256Hex('hello world')).toBe('b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9');
    expect(sha256Hex('中文')).toBe('72726d8818f693066ceb69afa364218b692e62ea92b385782363780f47529c21');
  });

  it('三类平台 id 与无平台 id 的退化路径均能生成稳定 key', () => {
    const byBvid = makeSong('search-1', { remoteUrl: 'http://127.0.0.1:1/a', rawUrl: 'https://cdn/a?sign=1' });
    const byBvidAgain = makeSong('search-2', { remoteUrl: 'http://127.0.0.1:2/b', rawUrl: 'https://cdn/b?sign=2' });
    expect(audioCacheKey(byBvid)).toBe(audioCacheKey(byBvidAgain));

    const byDouyin = makeSong('d-1', { source: 'network', sourceId: 'douyin', bvid: undefined, douyinId: '视频-1' });
    const byDouyinAgain = makeSong('d-2', { source: 'network', sourceId: 'douyin', bvid: undefined, douyinId: '视频-1', title: '改过的标题' });
    expect(audioCacheKey(byDouyin)).toBe(audioCacheKey(byDouyinAgain));
    expect(audioCacheKey(byDouyin)).not.toBe(audioCacheKey(makeSong('d-3', { source: 'network', sourceId: 'douyin', bvid: undefined, douyinId: '视频-2' })));

    const noId = makeSong('p-1', { source: 'public', sourceId: 'public-api', bvid: undefined, title: ' Song ', artist: 'Artist', album: 'Album' });
    const noIdAgain = makeSong('p-2', { source: 'public', sourceId: 'public-api', bvid: undefined, title: 'song', artist: 'ARTIST', album: 'album', remoteUrl: 'http://other' });
    expect(audioCacheKey(noId)).toBe(audioCacheKey(noIdAgain));
    expect(audioCacheKey(noId)).not.toBe(audioCacheKey(makeSong('p-3', { source: 'public', sourceId: 'public-api', bvid: undefined, title: 'Other' })));
  });

  it('Range 与 Content-Range 判定矩阵：只有完整响应可落盘', () => {
    expect(isCacheableRange(undefined)).toBe(true);
    expect(isCacheableRange(null)).toBe(true);
    expect(isCacheableRange('')).toBe(true);
    expect(isCacheableRange('bytes=0-')).toBe(true);
    expect(isCacheableRange(' BYTES=0- ')).toBe(true);
    expect(isCacheableRange('bytes=100-200')).toBe(false);
    expect(isCacheableRange('bytes=0-100')).toBe(false);
    expect(isCacheableRange('bytes=-500')).toBe(false);
    expect(isCacheableRange('items=0-')).toBe(false);

    expect(isCacheableContentRange(null)).toBe(true);
    expect(isCacheableContentRange('bytes 0-9/10')).toBe(true);
    expect(isCacheableContentRange(' BYTES 0-9/10 ')).toBe(true);
    expect(isCacheableContentRange('bytes 0-4/10')).toBe(false);
    expect(isCacheableContentRange('bytes 5-9/10')).toBe(false);
    expect(isCacheableContentRange('bytes 0-9/*')).toBe(false);
    expect(isCacheableContentRange('bytes 0-9')).toBe(false);
    expect(isCacheableContentRange('garbage')).toBe(false);
  });

  it('文件名白名单拒绝路径穿越与大小写变体', () => {
    const song = makeSong('whitelist');
    expect(audioCacheFileName(song, '../../escape')).toMatch(/^[a-f0-9]{32}\.bin$/);
    expect(isAudioCacheFileName(audioCacheFileName(song, 'm4a'))).toBe(true);
    expect(isAudioCacheFileName(`.${audioCacheKey(song)}.2f1c-4a.part`)).toBe(true);
    expect(isAudioCacheFileName('notes.txt')).toBe(false);
    expect(isAudioCacheFileName(`${audioCacheKey(song).toUpperCase()}.m4a`)).toBe(false);
    expect(isAudioCacheFileName(`${audioCacheKey(song)}.exe`)).toBe(false);
    expect(isAudioCacheFileName(`${audioCacheKey(song)}.m4a.bak`)).toBe(false);
  });
});

describe('QA - AudioCacheService 目录 / 清理 / 异常边界', () => {
  let root = '';
  let cache: AudioCacheService;

  beforeEach(() => {
    root = mkdtemp();
    mockState.userData = join(root, 'userData');
    mockState.enabled = true;
    mockState.dir = '';
    mockState.responses.length = 0;
    mockState.requestHeaders.length = 0;
    mockState.requests.length = 0;
    cache = new AudioCacheService({ get: () => ({ playbackCacheEnabled: mockState.enabled, playbackCacheDir: mockState.dir }) } as never);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('相对路径配置回退默认目录，绝对路径配置优先生效', () => {
    expect(cache.getCacheDir()).toBe(join(mockState.userData, 'audio-cache'));
    mockState.dir = 'relative/cache';
    expect(cache.getCacheDir()).toBe(join(mockState.userData, 'audio-cache'));
    mockState.dir = join(root, 'custom');
    expect(cache.getCacheDir()).toBe(join(root, 'custom'));
    expect(existsSync(join(root, 'custom'))).toBe(true);
  });

  it('旧配置（缺新增字段）迁移后缓存默认关闭且目录为空，不崩溃', () => {
    const legacy = { volume: 33, lyric: { fontSize: 20 }, enabledSources: { bilibili: false } } as never;
    const merged = mergeSettingsWithDefaults(defaultSettings(), legacy);
    expect(merged.playbackCacheEnabled).toBe(false);
    expect(merged.playbackCacheDir).toBe('');
    expect(merged.enabledSources.bilibili).toBe(false);
    expect(merged.enabledSources.douyin).toBe(true);
    expect(merged.lyric.color).toBe('#ffffff');

    mockState.enabled = false;
    const song = makeSong('legacy');
    expect(cache.getInfo(song)).toBeNull();
    expect(cache.createCacheSink(song, 'audio/mpeg')).toBeNull();
  });

  it('清空只删除本服务生成的 <hash>.<ext> 与 .part，用户文件与其他文件保留', async () => {
    const song = makeSong('clear');
    await cache.writeFromStream(song, Readable.from([Buffer.from('CACHE')]), 'audio/mpeg');
    const dir = cache.getCacheDir();
    const partName = `.${audioCacheKey(song)}.1234-5678.part`;
    writeFileSync(join(dir, partName), 'partial');
    writeFileSync(join(dir, 'notes.txt'), 'user data');
    writeFileSync(join(dir, `${audioCacheKey(song)}.m4a.bak`), 'backup');
    // 注意：Windows 文件系统大小写不敏感，不能用「大写 hash.m4a」模拟用户文件，
    // 否则它等价于缓存命中路径；白名单大小写校验已在纯函数用例中覆盖。
    writeFileSync(join(dir, 'MyFavorite.m4a'), 'user music');

    expect(cache.clear()).toBe(2);
    const remaining = readdirSync(dir).sort();
    const expected = ['MyFavorite.m4a', 'notes.txt', `${audioCacheKey(song)}.m4a.bak`].sort();
    expect(remaining).toEqual(expected);
    expect(remaining).toContain('notes.txt');
    expect(cache.has(song)).toBe(false);
  });

  it('统计忽略 .part 与用户文件，只计入完整缓存', async () => {
    const song = makeSong('stats');
    await cache.writeFromStream(song, Readable.from([Buffer.from('STATS')]), 'audio/mpeg');
    const dir = cache.getCacheDir();
    writeFileSync(join(dir, `.${audioCacheKey(song)}.aaaa.part`), 'partial');
    writeFileSync(join(dir, 'my-music.mp3'), 'user');
    const stats = cache.stats();
    expect(stats.fileCount).toBe(1);
    expect(stats.totalBytes).toBe(Buffer.byteLength('STATS'));
    expect(stats.dir).toBe(dir);
  });

  it('写入中途上游出错：删除 .part，不留残缺缓存，不向调用方抛错', async () => {
    const song = makeSong('broken');
    const broken = new Readable({
      read() {
        this.push(Buffer.from('PARTIAL-DATA'));
        this.destroy(new Error('upstream reset'));
      },
    });
    await expect(cache.writeFromStream(song, broken, 'audio/mpeg')).resolves.toBeUndefined();
    expect(cache.has(song)).toBe(false);
    expect(readdirSync(cache.getCacheDir()).filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  it('显式 abort 写入句柄：done=false 且临时文件被清理', async () => {
    const song = makeSong('aborted');
    const sink = cache.createCacheSink(song, 'audio/mpeg');
    expect(sink).not.toBeNull();
    sink?.writable.write(Buffer.from('HALF'));
    sink?.abort();
    await expect(sink?.done).resolves.toBe(false);
    expect(cache.has(song)).toBe(false);
    expect(readdirSync(cache.getCacheDir()).filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  it('sink 创建后立即 abort（写流尚未 open）不得残留 .part', async () => {
    const song = makeSong('early-abort');
    const sink = cache.createCacheSink(song, 'audio/mpeg');
    expect(sink).not.toBeNull();
    // 不写任何数据：createWriteStream 的 open 回调尚未完成，最容易暴露清理竞态
    sink?.abort();
    await expect(sink?.done).resolves.toBe(false);
    await wait(200);
    expect(readdirSync(cache.getCacheDir()).filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  it('超过 2GB 按 mtime 删除最旧缓存，不误删新缓存与用户文件', () => {
    const dir = cache.getCacheDir();
    const oldSong = makeSong('old', { bvid: 'BVold' });
    const newSong = makeSong('new', { bvid: 'BVnew' });
    const oldPath = join(dir, audioCacheFileName(oldSong, 'm4a'));
    const newPath = join(dir, audioCacheFileName(newSong, 'm4a'));
    const each = Math.floor(MAX_AUDIO_CACHE_BYTES / 2) + 1024;
    const now = Date.now();
    createSparseFile(oldPath, each, now - 100_000);
    createSparseFile(newPath, each, now - 1_000);
    writeFileSync(join(dir, 'notes.txt'), 'user data');

    (cache as unknown as { enforceSizeLimit: () => void }).enforceSizeLimit();

    expect(existsSync(oldPath)).toBe(false);
    expect(existsSync(newPath)).toBe(true);
    expect(readFileSync(join(dir, 'notes.txt'), 'utf8')).toBe('user data');
    expect(cache.stats().totalBytes).toBe(each);
  });

  it('残留 .part 超过 1 小时被清理，新鲜 .part 保留', () => {
    const dir = cache.getCacheDir();
    const stale = join(dir, `.${audioCacheKey(makeSong('stale'))}.aaaa.part`);
    const fresh = join(dir, `.${audioCacheKey(makeSong('fresh'))}.bbbb.part`);
    const now = Date.now();
    createSparseFile(stale, 128, now - 2 * 60 * 60 * 1000);
    createSparseFile(fresh, 128, now - 1000);

    (cache as unknown as { enforceSizeLimit: () => void }).enforceSizeLimit();

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it('关闭缓存后 getInfo 返回 null，避免把 file:// 回写数据库', async () => {
    const song = makeSong('toggle');
    await cache.writeFromStream(song, Readable.from([Buffer.from('ON')]), 'audio/mpeg');
    expect(cache.getInfo(song)?.url).toMatch(/^file:\/\//);

    mockState.enabled = false;
    expect(cache.getInfo(song)).toBeNull();

    const db = { upsertSong: vi.fn() };
    const sources = { resolve: vi.fn().mockRejectedValue(new Error('音源失效')) };
    await expect(resolvePlaybackUrl(song, { sources, cache, db } as never)).rejects.toThrow('音源失效');
    expect(db.upsertSong).not.toHaveBeenCalled();
  });
});

describe('QA - StreamProxy 注入缓存后的回归', () => {
  let root = '';
  let cache: AudioCacheService;
  let proxy: StreamProxyService;

  beforeEach(async () => {
    root = mkdtemp();
    mockState.userData = join(root, 'userData');
    mockState.enabled = true;
    mockState.dir = '';
    mockState.responses.length = 0;
    mockState.requestHeaders.length = 0;
    mockState.requests.length = 0;
    cache = new AudioCacheService({ get: () => ({ playbackCacheEnabled: mockState.enabled, playbackCacheDir: mockState.dir }) } as never);
    proxy = new StreamProxyService(cache);
    await proxy.start();
  });

  afterEach(() => {
    proxy.stop();
    rmSync(root, { recursive: true, force: true });
  });

  it('无 Range / bytes=0- 完整响应落盘；bytes=100-200 拖动分片不落盘', async () => {
    const song1 = makeSong('no-range', { bvid: 'BV-no-range' });
    mockState.responses.push({ body: 'FULL-1' });
    const url1 = proxy.register({ url: 'https://cdn.example.com/1.m4a' }, song1);
    await expect(fetch(url1).then((res) => res.text())).resolves.toBe('FULL-1');
    await vi.waitFor(() => expect(cache.has(song1)).toBe(true), { timeout: 2000 });

    const song2 = makeSong('range-partial', { bvid: 'BV-range-partial' });
    mockState.responses.push({ body: 'CHUNK' });
    const url2 = proxy.register({ url: 'https://cdn.example.com/2.m4a' }, song2);
    await expect(fetch(url2, { headers: { Range: 'bytes=100-200' } }).then((res) => res.text())).resolves.toBe('CHUNK');
    await wait(50);
    expect(cache.has(song2)).toBe(false);

    const song3 = makeSong('range-zero', { bvid: 'BV-range-zero' });
    mockState.responses.push({
      body: 'FULL-3',
      headers: { 'content-type': 'audio/mpeg', 'content-range': 'bytes 0-5/6', 'content-length': '6' },
    });
    const url3 = proxy.register({ url: 'https://cdn.example.com/3.m4a' }, song3);
    await expect(fetch(url3, { headers: { Range: 'bytes=0-' } }).then((res) => res.text())).resolves.toBe('FULL-3');
    await vi.waitFor(() => expect(cache.has(song3)).toBe(true), { timeout: 2000 });
  });

  it('bytes=0- 但 Content-Range 只覆盖部分长度时不落盘', async () => {
    const song = makeSong('partial-content-range', { bvid: 'BV-partial-cr' });
    mockState.responses.push({
      body: 'PART',
      headers: { 'content-type': 'audio/mpeg', 'content-range': 'bytes 0-3/100', 'content-length': '4' },
    });
    const url = proxy.register({ url: 'https://cdn.example.com/4.m4a' }, song);
    await expect(fetch(url, { headers: { Range: 'bytes=0-' } }).then((res) => res.text())).resolves.toBe('PART');
    await wait(50);
    expect(cache.has(song)).toBe(false);
  });

  it('关闭缓存开关时 register 仍兼容单参数，代理不落盘', async () => {
    mockState.enabled = false;
    const song = makeSong('proxy-disabled', { bvid: 'BV-proxy-disabled' });
    mockState.responses.push({ body: 'NO-CACHE' });
    const url = proxy.register({ url: 'https://cdn.example.com/5.m4a' }, song);
    await expect(fetch(url).then((res) => res.text())).resolves.toBe('NO-CACHE');
    await wait(50);
    expect(cache.has(song)).toBe(false);
    // getCacheDir() 自身会确保目录存在，因此断言「目录内没有任何缓存文件」
    expect(readdirSync(cache.getCacheDir())).toEqual([]);
  });

  it('上游传输中途断开：不残留 .part，且后续请求仍可正常转发', async () => {
    const song = makeSong('upstream-reset', { bvid: 'BV-reset' });
    mockState.responses.push({ body: 'HALF', slow: true, errorAfterStart: true });
    const url = proxy.register({ url: 'https://cdn.example.com/6.m4a' }, song);
    void fetch(url).catch(() => undefined);
    await wait(80);

    const dir = cache.getCacheDir();
    expect(readdirSync(dir).filter((name) => name.endsWith('.part'))).toEqual([]);
    expect(cache.has(song)).toBe(false);

    mockState.responses.push({ body: 'STILL-ALIVE' });
    await expect(fetch(proxy.register({ url: 'https://cdn.example.com/7.m4a' })).then((res) => res.text()))
      .resolves.toBe('STILL-ALIVE');
  });

  it('缓存注入后不同曲目 headers 仍按 track 隔离，不串扰', async () => {
    const song = makeSong('headers', { bvid: 'BV-headers' });
    mockState.responses.push({ body: 'A' });
    const urlA = proxy.register({
      url: 'https://cdn.example.com/a.m4a',
      headers: { Referer: 'https://www.bilibili.com/', Cookie: 'A=1' },
    }, song);
    mockState.responses.push({ body: 'B' });
    const urlB = proxy.register({
      url: 'https://cdn.example.com/b.m4a',
      headers: { Referer: 'https://www.douyin.com/', Cookie: 'B=2' },
    }, song);

    await fetch(urlA).then((res) => res.text());
    await fetch(urlB).then((res) => res.text());
    await wait(50);

    expect(mockState.requestHeaders).toHaveLength(2);
    expect(mockState.requestHeaders[0]).toMatchObject({ Referer: 'https://www.bilibili.com/', Cookie: 'A=1' });
    expect(mockState.requestHeaders[1]).toMatchObject({ Referer: 'https://www.douyin.com/', Cookie: 'B=2' });
  });
});

describe('QA - SourceManager 缓存开关契约', () => {
  it('关闭缓存时以单参数注册 proxy，开启时把歌曲快照作为第二参数传入', async () => {
    mockState.enabled = false;
    const settings = {
      get: () => ({ playbackCacheEnabled: mockState.enabled, enabledSources: { bilibili: true } }),
    };
    const proxy = { register: vi.fn().mockReturnValue('http://127.0.0.1:1/stream/x') };
    const sources = new SourceManager(settings as never, proxy as never);
    const song = makeSong('source-toggle');
    sources.register({
      id: 'bilibili',
      name: 'B站',
      description: 'test',
      isEnabled: () => true,
      search: vi.fn().mockResolvedValue([]),
      resolve: vi.fn().mockResolvedValue({ url: 'https://cdn.example.com/a.m4a' }),
    } as never);

    await expect(sources.resolve(song)).resolves.toBe('http://127.0.0.1:1/stream/x');
    expect(proxy.register).toHaveBeenCalledTimes(1);
    expect(proxy.register.mock.calls[0]).toHaveLength(1);

    mockState.enabled = true;
    await expect(sources.resolve(song)).resolves.toBe('http://127.0.0.1:1/stream/x');
    expect(proxy.register.mock.calls[1]).toHaveLength(2);
    expect(proxy.register.mock.calls[1][1]).toMatchObject({ id: 'source-toggle', bvid: 'BV1xx411c7mD' });
  });
});

function mkdtemp(): string {
  const base = join(tmpdir(), `qa-audio-cache-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  mkdirSync(base, { recursive: true });
  return base;
}
