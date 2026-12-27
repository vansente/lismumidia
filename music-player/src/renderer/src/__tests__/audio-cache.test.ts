import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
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

const state = vi.hoisted(() => ({
  userData: '',
  enabled: true,
  dir: '',
  streamBody: 'STREAM-AUDIO',
}));

vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  net: {
    request: vi.fn(() => {
      const request = new EventEmitter() as EventEmitter & {
        abort: () => void;
        end: () => void;
      };
      request.abort = vi.fn(() => undefined);
      request.end = vi.fn(() => {
        setImmediate(() => {
          const response = Readable.from([Buffer.from(state.streamBody)]) as Readable & {
            statusCode: number;
            headers: Record<string, string>;
          };
          response.statusCode = 200;
          response.headers = {
            'content-type': 'audio/mpeg',
            'content-length': String(Buffer.byteLength(state.streamBody)),
          };
          request.emit('response', response);
        });
      });
      return request;
    }),
  },
}));

import type { Song } from '@shared/types/models';
import {
  audioCacheExtensionFromMime,
  audioCacheKey,
  isCacheableContentRange,
  isCacheableRange,
  isCacheableSong,
  sha256Hex,
} from '@shared/utils/audioCache';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { AudioCacheService } from '../../../main/services/AudioCacheService';
import { resolvePlaybackUrl } from '../../../main/services/PlaybackResolver';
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

describe('播放缓存 - 纯函数', () => {
  it('sha256 实现与标准向量一致', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('缓存键稳定：搜索 id / 临时地址变化不影响键，曲目身份变化则键变化', () => {
    const first = makeSong('search-id-1', { remoteUrl: 'http://127.0.0.1:1234/stream/a' });
    const second = makeSong('search-id-2', { remoteUrl: 'http://127.0.0.1:1234/stream/b', rawUrl: 'https://cdn.example.com/new-sign' });
    expect(audioCacheKey(first)).toBe(audioCacheKey(second));
    expect(audioCacheKey(first)).toMatch(/^[a-f0-9]{32}$/);
    expect(audioCacheKey(makeSong('id-3', { bvid: 'BV1different' }))).not.toBe(audioCacheKey(first));
    expect(audioCacheKey(makeSong('id-4', { sourceId: 'douyin', bvid: undefined, douyinId: '12345' })))
      .toBe(audioCacheKey(makeSong('id-5', { sourceId: 'douyin', bvid: undefined, douyinId: '12345' })));
  });

  it('仅网络歌曲可缓存，Range 分片不写缓存', () => {
    expect(isCacheableSong(makeSong('a'))).toBe(true);
    expect(isCacheableSong(makeSong('b', { source: 'local', filePath: 'D:/music/a.mp3' }))).toBe(false);
    expect(isCacheableRange(null)).toBe(true);
    expect(isCacheableRange('bytes=0-')).toBe(true);
    expect(isCacheableRange('bytes=100-200')).toBe(false);
    expect(isCacheableContentRange('bytes 0-2047/2048')).toBe(true);
    expect(isCacheableContentRange('bytes 0-1023/2048')).toBe(false);
    expect(isCacheableContentRange('bytes 1024-2047/2048')).toBe(false);
  });

  it('Content-Type → 扩展名推断', () => {
    expect(audioCacheExtensionFromMime('audio/mpeg')).toBe('mp3');
    expect(audioCacheExtensionFromMime('audio/mp4; codecs=mp4a')).toBe('m4a');
    expect(audioCacheExtensionFromMime('audio/flac')).toBe('flac');
    expect(audioCacheExtensionFromMime('application/octet-stream')).toBe('bin');
  });

  it('旧配置缺字段时平滑迁移默认值', () => {
    const legacy = { volume: 33, lyric: { fontSize: 20 } } as never;
    const merged = mergeSettingsWithDefaults(defaultSettings(), legacy);
    expect(merged.volume).toBe(33);
    expect(merged.lyric.fontSize).toBe(20);
    expect(merged.lyric.color).toBe('#ffffff');
    expect(merged.playbackCacheEnabled).toBe(false);
    expect(merged.playbackCacheDir).toBe('');
  });
});

describe('播放缓存 - AudioCacheService', () => {
  let root = '';
  let cache: AudioCacheService;
  let settings: { get: () => Record<string, unknown> };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'audio-cache-test-'));
    state.userData = join(root, 'userData');
    state.enabled = true;
    state.dir = '';
    settings = {
      get: () => ({ playbackCacheEnabled: state.enabled, playbackCacheDir: state.dir }),
    };
    cache = new AudioCacheService(settings as never);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('默认目录为 userData/audio-cache；边写边落盘后可命中并读取完整内容', async () => {
    const song = makeSong('song-1');
    await cache.writeFromStream(song, Readable.from([Buffer.from('AUDIO-')]), 'audio/mpeg');
    // 分块写入同样可完整拼接
    const second = makeSong('song-2', { bvid: 'BV2second' });
    await cache.writeFromStream(second, Readable.from([Buffer.from('PART-1'), Buffer.from('PART-2')]), 'audio/mp4');

    expect(cache.getCacheDir()).toBe(join(state.userData, 'audio-cache'));
    expect(cache.has(song)).toBe(true);
    const info = cache.getInfo(song);
    expect(info?.url).toMatch(/^file:\/\//);
    expect(readFileSync(info?.path ?? '', 'utf8')).toBe('AUDIO-');
    expect(readFileSync(cache.getInfo(second)?.path ?? '', 'utf8')).toBe('PART-1PART-2');
    expect(cache.stats().fileCount).toBe(2);
    expect(cache.stats().totalBytes).toBeGreaterThan(0);
  });

  it('写入失败静默降级：抛错流不会产生缓存，也不向调用方传播', async () => {
    const failing = new Readable({
      read() {
        this.destroy(new Error('disk full'));
      },
    });
    await expect(cache.writeFromStream(makeSong('fail'), failing, 'audio/mpeg')).resolves.toBeUndefined();
    expect(cache.has(makeSong('fail'))).toBe(false);
  });

  it('关闭缓存时不落盘，输入流仍被消费', async () => {
    state.enabled = false;
    const song = makeSong('disabled');
    await cache.writeFromStream(song, Readable.from([Buffer.from('NO-CACHE')]), 'audio/mpeg');
    expect(cache.has(song)).toBe(false);
    expect(cache.getInfo(song)).toBeNull();
  });

  it('sink 创建后立即 abort（写流尚未 open）不残留 .part', async () => {
    const song = makeSong('abort-immediately');
    const sink = cache.createCacheSink(song, 'audio/mpeg');
    expect(sink).not.toBeNull();
    sink?.abort();
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    const leftovers = readdirSync(cache.getCacheDir()).filter((name) => name.endsWith('.part'));
    expect(leftovers).toEqual([]);
    await expect(sink?.done).resolves.toBe(false);
  });

  it('流代理转发字节的同时旁路落盘，且不影响客户端收到的音频内容', async () => {
    const proxy = new StreamProxyService(cache);
    await proxy.start();
    try {
      const song = makeSong('stream-song');
      const url = proxy.register({ url: 'https://cdn.example.com/a.mp3' }, song);
      const response = await fetch(url);
      await expect(response.text()).resolves.toBe('STREAM-AUDIO');
      await vi.waitFor(() => expect(cache.has(song)).toBe(true), { timeout: 2000 });
      expect(readFileSync(cache.getInfo(song)?.path ?? '', 'utf8')).toBe('STREAM-AUDIO');
    } finally {
      proxy.stop();
    }
  });

  it('用户配置目录优先生效，清空只删除本服务生成的文件', async () => {
    const customDir = join(root, 'my-cache');
    state.dir = customDir;
    const song = makeSong('custom');
    await cache.writeFromStream(song, Readable.from([Buffer.from('CUSTOM')]), 'audio/mpeg');
    expect(cache.getCacheDir()).toBe(customDir);
    expect(cache.getInfo(song)?.path.startsWith(customDir)).toBe(true);

    writeFileSync(join(customDir, 'notes.txt'), 'user data');
    expect(cache.clear()).toBe(1);
    expect(cache.has(song)).toBe(false);
    expect(readFileSync(join(customDir, 'notes.txt'), 'utf8')).toBe('user data');
  });
});

describe('播放缓存 - resolve 回退', () => {
  it('在线解析失败且命中缓存时返回 file:// 地址，且不写回过期代理地址', async () => {
    const song = makeSong('fallback');
    const sources = { resolve: vi.fn().mockRejectedValue(new Error('音源失效')) };
    const cached = { getInfo: vi.fn().mockReturnValue({ path: 'D:/cache/a.m4a', url: 'file:///D:/cache/a.m4a', size: 10 }) };
    const db = { upsertSong: vi.fn() };

    const url = await resolvePlaybackUrl(song, { sources, cache: cached, db } as never);
    expect(url).toBe('file:///D:/cache/a.m4a');
    expect(db.upsertSong).not.toHaveBeenCalled();
  });

  it('缓存未命中时继续抛出原错误；解析成功时写回代理地址', async () => {
    const song = makeSong('normal');
    const cached = { getInfo: vi.fn().mockReturnValue(null) };
    const sources = { resolve: vi.fn().mockRejectedValue(new Error('原始错误')) };
    await expect(resolvePlaybackUrl(song, { sources, cache: cached } as never)).rejects.toThrow('原始错误');

    const successSources = { resolve: vi.fn().mockResolvedValue('http://127.0.0.1:1234/stream/x') };
    const db = { upsertSong: vi.fn() };
    await expect(resolvePlaybackUrl(song, { sources: successSources, cache: cached, db } as never))
      .resolves.toBe('http://127.0.0.1:1234/stream/x');
    expect(db.upsertSong).toHaveBeenCalledWith(expect.objectContaining({ remoteUrl: 'http://127.0.0.1:1234/stream/x' }));
  });
});
