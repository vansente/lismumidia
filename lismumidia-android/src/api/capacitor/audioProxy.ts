import { Capacitor, registerPlugin } from '@capacitor/core';

interface AudioProxyPluginInterface {
  start(): Promise<{ port: number }>;
  register(args: {
    url: string;
    headers: Record<string, string>;
    cacheKey?: string;
    cacheExt?: string;
    cacheMime?: string;
    cacheTitle?: string;
    cacheArtist?: string;
  }): Promise<{ url: string }>;
}

/** 原生回环代理：为 WebView <audio> 补充 Referer/UA/Cookie 并透传 Range */
const nativePlugin = Capacitor.isNativePlatform()
  ? registerPlugin<AudioProxyPluginInterface>('AudioProxyPlugin')
  : null;

let cachedPort: Promise<number | null> | null = null;

/** 懒启动本地代理并缓存端口；非原生或插件不可用时返回 null */
async function ensurePort(): Promise<number | null> {
  if (!nativePlugin) {
    return null;
  }
  if (!cachedPort) {
    cachedPort = nativePlugin
      .start()
      .then((result) => (typeof result?.port === 'number' && result.port > 0 ? result.port : null))
      .catch(() => null);
  }
  return cachedPort;
}

export interface AudioProxyRegisterOptions {
  url: string;
  headers: Record<string, string>;
  /** mushc 缓存键（传入且流完整时旁路写入 mushc 容器） */
  cacheKey?: string;
  cacheExt?: string;
  cacheMime?: string;
  cacheTitle?: string;
  cacheArtist?: string;
}

export const audioProxy = {
  start: ensurePort,

  /**
   * 注册上游直链与请求头，返回 http://127.0.0.1:<port>/stream/<id>；失败时返回 null 供调用方降级。
   * 传入 cacheKey 时，完整流（200、无 Range）会旁路写入 mushc 缓存容器。
   */
  async register(options: AudioProxyRegisterOptions): Promise<string | null> {
    try {
      const port = await ensurePort();
      if (port === null || !nativePlugin) {
        return null;
      }
      const result = await nativePlugin.register(options);
      return typeof result?.url === 'string' && result.url ? result.url : null;
    } catch {
      return null;
    }
  },
};
