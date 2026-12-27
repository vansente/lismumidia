import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** QA 补充：REQ-6 远程流代理 CORS 头（Web Audio 开启后不静音） */

vi.mock('electron-log', () => {
  const log = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
    transports: { file: {}, console: {} }, initialize: vi.fn(),
  };
  return { default: log };
});

const mockState = vi.hoisted(() => ({
  status: 200,
  headers: { 'content-type': 'audio/mpeg', 'content-length': '11' } as Record<string, string>,
}));

vi.mock('electron', () => ({
  net: {
    request: vi.fn(() => {
      const request = new EventEmitter() as EventEmitter & { end: () => void; abort: () => void };
      request.end = vi.fn(() => {
        setImmediate(() => {
          const response = Readable.from([Buffer.from('AUDIO-BYTES')]) as Readable & {
            statusCode: number;
            headers: Record<string, string>;
          };
          response.statusCode = mockState.status;
          response.headers = { ...mockState.headers };
          request.emit('response', response);
        });
      });
      request.abort = vi.fn();
      return request;
    }),
  },
}));

import type { ResolvedTrack } from '@shared/types/source';
import { StreamProxyService } from '../../../main/services/StreamProxyService';

const TRACK: ResolvedTrack = { url: 'https://cdn.example.com/audio.mp3' };

describe('QA 补充 REQ-6 - StreamProxy CORS 回归', () => {
  let proxy: StreamProxyService;

  beforeEach(async () => {
    mockState.status = 200;
    mockState.headers = { 'content-type': 'audio/mpeg', 'content-length': '11' };
    proxy = new StreamProxyService();
    await proxy.start();
  });

  afterEach(() => {
    proxy.stop();
  });

  it('OPTIONS 预检返回 204 且带完整 CORS 头', async () => {
    const response = await fetch(proxy.register(TRACK), { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-methods')).toContain('GET');
    expect(response.headers.get('access-control-expose-headers')).toContain('Accept-Ranges');
  });

  it('正常音频响应带 Access-Control-Allow-Origin 与 Range 暴露头', async () => {
    const response = await fetch(proxy.register(TRACK), { headers: { Range: 'bytes=0-' } });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('AUDIO-BYTES');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-expose-headers')).toContain('Content-Range');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
  });

  it('404 与上游错误路径同样带 CORS 头，避免 Web Audio 静音', async () => {
    const missing = await fetch(proxy.register(TRACK).replace(/\/stream\/[^/?]+/, '/stream/not-registered'));
    expect(missing.status).toBe(404);
    expect(missing.headers.get('access-control-allow-origin')).toBe('*');

    mockState.status = 403;
    mockState.headers = { 'content-type': 'text/html' };
    const forbidden = await fetch(proxy.register(TRACK));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('access-control-allow-origin')).toBe('*');
  });
});
