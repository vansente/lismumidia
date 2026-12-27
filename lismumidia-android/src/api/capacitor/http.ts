import { CapacitorHttp, type HttpResponse } from '@capacitor/core';
import { SourceError } from '@shared/types/source';

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

export interface HttpRequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  disableRedirects?: boolean;
  /** 允许原样返回的 HTTP 错误码（如 B站风控 412 需读取 JSON body） */
  allowStatuses?: number[];
}

export interface HttpGateway {
  get<T>(url: string, opts?: HttpRequestOptions): Promise<T>;
  post<T>(url: string, body: unknown, opts?: HttpRequestOptions): Promise<T>;
  getText(url: string, opts?: HttpRequestOptions): Promise<string>;
  getResponse(url: string, opts?: HttpRequestOptions): Promise<HttpResponse>;
}

function normalizeHeaders(headers?: Record<string, string>): Record<string, string> {
  return {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    ...(headers ?? {}),
  };
}

function mapHttpError(error: unknown): never {
  if (error instanceof SourceError) {
    throw error;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout|timed out/i.test(message)) {
    throw new SourceError('NETWORK', '网络请求超时，请检查网络连接后重试');
  }
  throw new SourceError('NETWORK', '无法连接网络服务，请检查网络连接后重试');
}

/**
 * CapacitorHttp 原生层网关：所有搜索/音源解析/歌词请求经此发出，绕过 WebView CORS。
 * 支持 disableRedirects 读取 302 Location（网易云免费直链解析必需）。
 */
export const httpGateway: HttpGateway = {
  async getResponse(url: string, opts: HttpRequestOptions = {}): Promise<HttpResponse> {
    try {
      const timeoutMs = opts.timeoutMs ?? 12000;
      const response = await CapacitorHttp.get({
        url,
        headers: normalizeHeaders(opts.headers),
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        disableRedirects: opts.disableRedirects ?? false,
        responseType: 'text',
      });
      if (response.status < 200 || (response.status >= 400 && !(opts.allowStatuses ?? []).includes(response.status))) {
        throw new SourceError('NETWORK', `网络请求失败（HTTP ${response.status}），请稍后重试`);
      }
      return response;
    } catch (error) {
      return mapHttpError(error);
    }
  },

  async get<T>(url: string, opts: HttpRequestOptions = {}): Promise<T> {
    const text = await httpGateway.getText(url, opts);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new SourceError('PARSE', '网络服务返回的数据格式异常，请稍后重试');
    }
  },

  async post<T>(url: string, body: unknown, opts: HttpRequestOptions = {}): Promise<T> {
    try {
      const timeoutMs = opts.timeoutMs ?? 12000;
      const data = typeof body === 'string' ? body : JSON.stringify(body);
      const response = await CapacitorHttp.post({
        url,
        data,
        headers: normalizeHeaders({
          'Content-Type': 'application/json; charset=UTF-8',
          ...(opts.headers ?? {}),
        }),
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: 'text',
      });
      if (response.status < 200 || response.status >= 400) {
        throw new SourceError('NETWORK', `网络请求失败（HTTP ${response.status}），请稍后重试`);
      }
      return JSON.parse(String(response.data ?? '{}')) as T;
    } catch (error) {
      if (error instanceof SourceError) {
        throw error;
      }
      if (error instanceof SyntaxError) {
        throw new SourceError('PARSE', '网络服务返回的数据格式异常，请稍后重试');
      }
      return mapHttpError(error);
    }
  },

  async getText(url: string, opts: HttpRequestOptions = {}): Promise<string> {
    const response = await httpGateway.getResponse(url, opts);
    return typeof response.data === 'string'
      ? response.data
      : JSON.stringify(response.data ?? '');
  },
};

/** 按大小写不敏感方式读取响应头 */
export function headerValue(headers: Record<string, string> | undefined, name: string): string {
  if (!headers) {
    return '';
  }
  const lower = name.toLowerCase();
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === lower);
  return entry?.[1] ?? '';
}
