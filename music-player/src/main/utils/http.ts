import { SourceError } from '../../shared/types/source';

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export interface HttpOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  method?: 'GET' | 'POST';
  body?: string;
  /** 外部总预算（如歌词自动检索 4s）：与内部 timeoutMs 取先到者 */
  signal?: AbortSignal;
  /** 允许原样返回的 HTTP 错误码（如 B站风控 412 需读取 JSON body） */
  allowStatuses?: number[];
}

/** 统一 fetch 封装：注入 UA、超时中止、错误归一化（中文提示） */
export async function httpRequest(url: string, options: HttpOptions = {}): Promise<Response> {
  const controller = new AbortController();
  const abortFromParent = (): void => controller.abort();
  if (options.signal?.aborted) {
    controller.abort();
  } else {
    options.signal?.addEventListener('abort', abortFromParent, { once: true });
  }
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 12000);
  try {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        ...(options.headers ?? {}),
      },
      body: options.body,
      signal: controller.signal,
    });
    if (!response.ok && !(options.allowStatuses ?? []).includes(response.status)) {
      throw new SourceError('NETWORK', `网络请求失败（HTTP ${response.status}），请稍后重试`);
    }
    return response;
  } catch (error) {
    if (error instanceof SourceError) {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new SourceError('NETWORK', '网络请求超时，请检查网络连接后重试');
    }
    throw new SourceError('NETWORK', '无法连接网络服务，请检查网络连接后重试');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortFromParent);
  }
}

/** 请求 JSON 并做结构校验 */
export async function httpJson<T>(url: string, options: HttpOptions = {}): Promise<T> {
  const response = await httpRequest(url, options);
  try {
    return (await response.json()) as T;
  } catch {
    throw new SourceError('PARSE', '网络服务返回的数据格式异常，请稍后重试');
  }
}

/** 请求纯文本（LRC 歌词等） */
export async function httpText(url: string, options: HttpOptions = {}): Promise<string> {
  const response = await httpRequest(url, options);
  return response.text();
}
