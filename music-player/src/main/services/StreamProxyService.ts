import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { net } from 'electron';
import type { Song } from '../../shared/types/models';
import type { ResolvedTrack } from '../../shared/types/source';
import { isCacheableContentRange, isCacheableRange } from '../../shared/utils/audioCache';
import type { AudioCacheService, CacheSink } from './AudioCacheService';
import log from '../utils/logger';

interface CachedTrack extends ResolvedTrack {
  createdAt: number;
  /** 对应的歌曲快照：仅在开启缓存且为网络歌曲时用于计算稳定缓存键 */
  song?: Song;
}

/**
 * 本地回环流代理：仅监听 127.0.0.1，为网络/B站音频注入 Referer 等请求头，
 * 并透传 Range 以支持 <audio> 进度拖动。渲染层只拿到代理地址。
 *
 * 开启播放缓存后，在转发字节的同时旁路写入 AudioCacheService；
 * 缓存写入失败永远不影响转发，Range 分片请求不写缓存以免文件损坏。
 */
export class StreamProxyService {
  private readonly tracks = new Map<string, CachedTrack>();
  private server: Server | null = null;
  private port = 0;
  private readyPromise: Promise<number> | null = null;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly cache?: AudioCacheService) {}

  /**
   * 启动 HTTP 服务并在监听就绪后返回随机端口。
   * 返回 Promise 避免同步读取 port 得到 0，导致紧邻启动的 register() 生成 :0 URL。
   */
  start(): Promise<number> {
    if (this.readyPromise) {
      return this.readyPromise;
    }
    this.readyPromise = new Promise<number>((resolve) => {
      this.server = createServer((req, res) => {
        void this.handleRequest(req, res);
      });
      this.server.listen(0, '127.0.0.1', () => {
        const address = this.server?.address();
        this.port = typeof address === 'object' && address ? address.port : 0;
        log.info(`流代理服务已启动：127.0.0.1:${this.port}`);
        resolve(this.port);
      });
    });
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 10 * 60 * 1000);
    this.cleanupTimer.unref?.();
    return this.readyPromise;
  }

  /** 仅返回已就绪端口；未就绪时显式报错，防止生成不可播放的 :0 地址 */
  getPort(): number {
    if (!this.port) {
      throw new Error('音频代理服务尚未就绪，请稍后重试');
    }
    return this.port;
  }

  /** 注册轨道并生成代理 URL，默认 2 小时后过期；song 可选，用于旁路缓存 */
  register(track: ResolvedTrack, song?: Song): string {
    const port = this.getPort();
    const id = randomUUID();
    this.tracks.set(id, {
      ...track,
      ...(song ? { song } : {}),
      createdAt: Date.now(),
      expiresAt: track.expiresAt ?? Date.now() + 2 * 60 * 60 * 1000,
    });
    return `http://127.0.0.1:${port}/stream/${id}`;
  }

  /** 清理过期轨道，避免长期播放后内存堆积 */
  cleanupExpired(): void {
    const now = Date.now();
    this.tracks.forEach((track, id) => {
      if (track.expiresAt && track.expiresAt <= now) {
        this.tracks.delete(id);
      }
    });
  }

  stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.server?.close();
    this.server = null;
    this.port = 0;
    this.readyPromise = null;
    this.tracks.clear();
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Web Audio createMediaElementSource 后跨域媒体必须带 CORS 头，否则会被 taint 而静音（Q-5）
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Range',
        'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range, Content-Length',
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }
    const match = /^\/stream\/([^/?]+)/.exec(req.url ?? '');
    if (!match) {
      res.writeHead(404, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({ message: '未找到音频资源' }));
      return;
    }
    const track = this.tracks.get(match[1]);
    if (!track) {
      res.writeHead(404, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({ message: '音频地址已过期，请重新解析' }));
      return;
    }

    const headers: Record<string, string> = { ...(track.headers ?? {}) };
    const range = req.headers.range;
    const rangeText = Array.isArray(range) ? range[0] : range;
    if (rangeText) {
      headers.Range = rangeText;
    }
    // REQ-4 排查点 1：诊断日志确认 track.headers（如网易云 Referer）被注入上游请求；
    // 仅打印头名称，不打印 Cookie 等敏感值。
    const injectedHeaderNames = Object.keys(headers).join(',') || '（无）';
    log.info(`[流代理] 上游请求头注入：${injectedHeaderNames}${rangeText ? `，Range=${rangeText}` : ''}，目标=${new URL(track.url).hostname}`);

    // 只缓存「完整响应」或 bytes=0-：拖动产生的分片不能作为完整文件落盘
    const cacheableRequest = Boolean(this.cache && track.song && isCacheableRange(rangeText));
    let cacheSink: CacheSink | null = null;
    const abortCache = (): void => {
      const sink = cacheSink;
      cacheSink = null;
      sink?.abort();
    };

    let responded = false;
    let settled = false;
    let timeoutTimer: NodeJS.Timeout | null = null;
    const clearTimeoutTimer = (): void => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };
    /** 统一错误出口：附带机器可读 code，便于日志与客户端区分失败原因 */
    const fail = (code: string, message: string, status: number): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeoutTimer();
      abortCache();
      log.warn(`流代理返回错误 [${code}] HTTP ${status}：${track.url}`);
      // res 已被销毁（客户端早已断开）时再 writeHead 可能同步抛错，统一走 destroy 兜底
      if (res.headersSent || res.destroyed) {
        res.destroy();
        return;
      }
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Stream-Proxy-Error': code,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({ code, message }));
    };

    try {
      const request = net.request({ url: track.url, headers, method: 'GET' });
      request.on('response', (response) => {
        responded = true;
        clearTimeoutTimer();
        // 上游响应对象（Electron net 底层为 SimpleURLLoader）必须挂 error 监听：
        // CDN 传输中途连接重置（net::ERR_CONNECTION_RESET）时 response 会发出 'error'，
        // 无人监听会升级为主进程 uncaughtException 弹崩溃框
        const upstream = response as unknown as import('node:stream').Readable;
        upstream.on('error', (error: unknown) => {
          clearTimeoutTimer();
          abortCache();
          log.warn(`流代理上游音频传输中断：${track.url}`, error);
          if (!settled && !responded) {
            fail('UPSTREAM_NETWORK', '音频源传输中断，请稍后重试', 502);
          } else {
            res.destroy();
          }
        });
        const status = response.statusCode ?? 200;
        // REQ-4 排查点 2/3：确认上游 206 分片响应正常透传、CORS 头已回给渲染层
        if (status === 206) {
          log.info('[流代理] 上游返回 HTTP 206，Range 分片与 CORS 头正常透传');
        }
        if (status >= 400) {
          // 上游 403/404/416 等直接写出流会给 <audio> 一个非媒体体，统一转成可诊断的 JSON 错误
          const code = status === 403 || status === 401
            ? 'UPSTREAM_FORBIDDEN'
            : status === 404
              ? 'UPSTREAM_NOT_FOUND'
              : status === 416
                ? 'UPSTREAM_RANGE_INVALID'
                : 'UPSTREAM_ERROR';
          fail(code, `音频源返回 HTTP ${status}，请稍后重试`, status);
          upstream.resume();
          return;
        }
        const responseHeaders: Record<string, string | string[]> = {};
        const contentType = response.headers['content-type'];
        const contentTypeText = Array.isArray(contentType) ? contentType[0] : contentType ?? 'audio/mpeg';
        responseHeaders['Content-Type'] = contentTypeText;
        responseHeaders['Accept-Ranges'] = 'bytes';
        // 渲染页 origin 与本地回环代理不同源，必须显式允许跨域读取媒体
        responseHeaders['Access-Control-Allow-Origin'] = '*';
        responseHeaders['Access-Control-Expose-Headers'] = 'Accept-Ranges, Content-Range, Content-Length';
        const contentRange = response.headers['content-range'];
        const contentRangeText = Array.isArray(contentRange) ? contentRange[0] : contentRange;
        if (contentRangeText) {
          responseHeaders['Content-Range'] = contentRangeText;
        }
        const contentLength = response.headers['content-length'];
        if (contentLength) {
          responseHeaders['Content-Length'] = Array.isArray(contentLength) ? contentLength[0] : contentLength;
        }
        responseHeaders['Cache-Control'] = 'no-store';

        // 旁路缓存：写流失败只中止自身，Readable.pipe 会自动 unpipe，转发链路不受影响
        if (cacheableRequest && status >= 200 && status < 300 && isCacheableContentRange(contentRangeText)) {
          const sink = this.cache?.createCacheSink(track.song as Song, contentTypeText);
          if (sink) {
            cacheSink = sink;
            sink.writable.on('error', () => {
              log.warn('流代理缓存写入异常，已忽略并继续转发音频');
              cacheSink = null;
              sink.abort();
            });
          }
        }

        res.writeHead(status, responseHeaders);
        // Electron 的 IncomingMessage 类型未声明 pipe，运行时实际为 Node 可读流
        upstream.pipe(res);
        if (cacheSink) {
          upstream.pipe(cacheSink.writable);
        }
      });
      request.on('error', (error) => {
        clearTimeoutTimer();
        abortCache();
        log.warn(`流代理请求失败：${track.url}`, error);
        if (settled) {
          return;
        }
        if (!responded) {
          fail('UPSTREAM_NETWORK', '音频源暂时不可用，请稍后重试', 502);
        } else {
          res.destroy();
        }
      });
      request.on('abort', () => {
        clearTimeoutTimer();
        abortCache();
      });
      // 浏览器侧响应同样可能发 error（写回失败等）：记日志并中止上游，防单向异常
      res.on('error', (error: unknown) => {
        clearTimeoutTimer();
        abortCache();
        log.warn(`流代理客户端连接异常：${track.url}`, error);
        request.abort();
      });
      res.on('close', () => {
        clearTimeoutTimer();
        // 用户提前断开（切歌/暂停导致 <audio> 中止下载）时 writableEnded 为 false：
        // 中止上游请求与缓存写入，避免连接、临时文件与定时器泄漏
        if (!res.writableEnded) {
          abortCache();
          request.abort();
        }
      });
      // Electron 的 net.ClientRequest 没有 setTimeout() 方法（Node http.ClientRequest 才有），
      // 必须在外层用 Node 定时器实现超时，否则每次代理请求都会同步抛错并返回 502。
      timeoutTimer = setTimeout(() => {
        if (!responded && !settled) {
          fail('UPSTREAM_TIMEOUT', '音频源响应超时，请稍后重试', 504);
          request.abort();
        }
      }, 30_000);
      timeoutTimer.unref?.();
      request.end();
    } catch (error) {
      log.warn(`流代理内部错误：${track.url}`, error);
      fail('PROXY_ERROR', '音频代理服务异常，请重试', 502);
    }
  }
}
