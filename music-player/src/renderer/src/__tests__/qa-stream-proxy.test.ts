import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** 主进程 logger 依赖 electron-log，单测中以轻量 mock 替代 */
vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    transports: { file: {}, console: {} },
    initialize: vi.fn(),
  };
  return { default: log };
});

/**
 * 关键：Electron 的 net.request() 返回 Electron ClientRequest，只有 on/end/abort 等，
 * 没有 Node http.ClientRequest 的 setTimeout()。以前代理直接调用它导致每次请求同步抛错 → 502。
 * mock 刻意不实现 setTimeout，复现真实 Electron 28 行为。
 */
const mockState = vi.hoisted(() => ({
  status: 200,
  body: 'AUDIO-BYTES',
  headers: { 'content-type': 'audio/mp4', 'content-length': '11' } as Record<string, string>,
  calls: [] as Array<{ url: string; headers: Record<string, string> }>,
  /** 记录每次 net.request 创建的请求实例，用于断言 abort 清理 */
  requests: [] as Array<EventEmitter & { abort: () => void }>,
  /** 非 null 时：response 发出后立即在其上 emit error，模拟 CDN 传输中途连接重置 */
  streamError: null as Error | null,
  /** true 时：上游响应为一直不结束的 PassThrough（先推一个块），模拟慢速流 */
  slowStream: false,
}));

vi.mock('electron', () => ({
  net: {
    request: vi.fn((options: { url: string; headers: Record<string, string> }) => {
      mockState.calls.push({ url: options.url, headers: { ...options.headers } });
      const request = new EventEmitter() as EventEmitter & {
        end: () => void;
        abort: () => void;
      };
      request.abort = vi.fn(() => undefined);
      request.end = vi.fn(() => {
        setImmediate(() => {
          let response: Readable & { statusCode: number; headers: Record<string, string> };
          if (mockState.slowStream) {
            const stream = new PassThrough() as PassThrough & {
              statusCode: number;
              headers: Record<string, string>;
            };
            stream.statusCode = mockState.status;
            stream.headers = { ...mockState.headers };
            stream.write(Buffer.from(mockState.body));
            response = stream;
          } else {
            response = Readable.from([Buffer.from(mockState.body)]) as Readable & {
              statusCode: number;
              headers: Record<string, string>;
            };
            response.statusCode = mockState.status;
            response.headers = { ...mockState.headers };
          }
          request.emit('response', response);
          if (mockState.streamError) {
            const error = mockState.streamError;
            setImmediate(() => response.emit('error', error));
          }
        });
      });
      mockState.requests.push(request as EventEmitter & { abort: () => void });
      return request;
    }),
  },
}));

import type { ResolvedTrack } from '@shared/types/source';
import type { Mock } from 'vitest';
import log from 'electron-log';
import { StreamProxyService } from '../../../main/services/StreamProxyService';

const TRACK: ResolvedTrack = {
  url: 'https://cdn.example.com/audio.m4s?sign=abc',
  headers: {
    Referer: 'https://www.bilibili.com/',
    'User-Agent': 'Mozilla/5.0',
    Cookie: 'SESSDATA=fake%2C123',
  },
};

describe('QA - StreamProxyService 流代理回归', () => {
  let proxy: StreamProxyService;

  beforeEach(async () => {
    mockState.status = 200;
    mockState.body = 'AUDIO-BYTES';
    mockState.headers = { 'content-type': 'audio/mp4', 'content-length': '11' };
    mockState.calls.length = 0;
    mockState.requests.length = 0;
    mockState.streamError = null;
    mockState.slowStream = false;
    (log.warn as unknown as Mock).mockClear();
    proxy = new StreamProxyService();
    await proxy.start();
  });

  afterEach(() => {
    proxy.stop();
  });

  it('Regression: Electron ClientRequest 无 setTimeout 时仍能正常转发音频（不返回 502）', async () => {
    const url = proxy.register(TRACK);
    const response = await fetch(url, { headers: { Range: 'bytes=0-' } });
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toBe('AUDIO-BYTES');
    expect(response.headers.get('x-stream-proxy-error')).toBeNull();
  });

  it('透传 resolve 返回的 Referer / User-Agent / Cookie，并透传浏览器 Range', async () => {
    const url = proxy.register(TRACK);
    await fetch(url, { headers: { Range: 'bytes=100-199' } });
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(mockState.calls).toHaveLength(1);
    expect(mockState.calls[0].headers).toMatchObject({
      Referer: 'https://www.bilibili.com/',
      'User-Agent': 'Mozilla/5.0',
      Cookie: 'SESSDATA=fake%2C123',
      Range: 'bytes=100-199',
    });
  });

  it('上游 403 返回可诊断的结构化错误码而非非媒体响应体', async () => {
    mockState.status = 403;
    mockState.body = '<html>forbidden</html>';
    mockState.headers = { 'content-type': 'text/html' };
    const url = proxy.register(TRACK);
    const response = await fetch(url);
    const body = (await response.json()) as { code: string; message: string };

    expect(response.status).toBe(403);
    expect(response.headers.get('x-stream-proxy-error')).toBe('UPSTREAM_FORBIDDEN');
    expect(body.code).toBe('UPSTREAM_FORBIDDEN');
  });

  it('回归：上游传输中途连接重置（pipe 后 response emit error）不再产生未捕获异常', async () => {
    mockState.slowStream = true;
    const resetError = new Error('net::ERR_CONNECTION_RESET');
    mockState.streamError = resetError;
    const url = proxy.register(TRACK);
    const response = await fetch(url);
    const bodyPromise = response.text();

    // 等待 mock 在 pipe 进行中发出上游 error，并给代理时间走 destroy 路径
    await new Promise((resolve) => setTimeout(resolve, 30));
    // 客户端侧无论读到部分数据还是连接被销毁的错误，promise 必须落定且进程不崩溃
    const outcome = await bodyPromise.then(
      () => 'resolved' as const,
      () => 'rejected' as const,
    );
    expect(['resolved', 'rejected']).toContain(outcome);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('上游音频传输中断'), resetError);

    // 进程未被 uncaughtException 击穿：代理可继续服务后续请求
    mockState.slowStream = false;
    mockState.streamError = null;
    const retry = await fetch(proxy.register(TRACK));
    await expect(retry.text()).resolves.toBe('AUDIO-BYTES');
  });

  it('回归：客户端提前断开（切歌中止下载）时中止上游请求，避免连接与定时器泄漏', async () => {
    mockState.slowStream = true;
    // 不带 content-length：客户端只有等连接关闭才能拿到完整 body，才能模拟「下载中途切歌」
    mockState.headers = { 'content-type': 'audio/mp4' };
    const url = proxy.register(TRACK);
    const controller = new AbortController();
    const response = await fetch(url, { signal: controller.signal });
    const bodyPromise = response.text();

    // 等待代理完成 writeHead/pipe 后，模拟用户切歌触发 <audio> 连接中止
    await new Promise((resolve) => setTimeout(resolve, 30));
    controller.abort();
    await expect(bodyPromise).rejects.toThrow();

    // res 'close' 且未写完（writableEnded=false）→ 上游 request.abort() 被调用
    await new Promise((resolve) => setTimeout(resolve, 30));
    const lastRequest = mockState.requests[mockState.requests.length - 1] as unknown as { abort: Mock };
    expect(lastRequest.abort).toHaveBeenCalled();
  });
});
