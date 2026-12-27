import type { Song } from './models';

/** 搜索分页参数 */
export interface SearchOptions {
  page?: number;
  pageSize?: number;
}

/** resolve 返回的可播放轨道，headers 交给 StreamProxy 注入 */
export interface ResolvedTrack {
  url: string;
  headers?: Record<string, string>;
  expiresAt?: number;         // Unix ms，可选过期时间
}

/** 可插拔音源插件契约（FR-14 核心） */
export interface MusicSource {
  readonly id: string;        // 唯一标识，如 'bilibili' / 'douyin' / 'musicfree'
  readonly name: string;
  readonly description: string;
  isEnabled(): boolean;
  /** 关键词搜索 → 候选歌曲列表（含 source/sourceId/rawUrl 等） */
  search(keyword: string, options?: SearchOptions): Promise<Song[]>;
  /** 候选歌曲 → 可播放轨道（含真实 URL 与所需请求头） */
  resolve(song: Song): Promise<ResolvedTrack>;
  /** URL/BV号解析（可选）：B站源实现，其他源可不实现 */
  parseUrl?(input: string): Promise<Song | null>;
}

/** 音源统一错误类型，携带可展示的中文信息 */
export class SourceError extends Error {
  constructor(
    public code: 'NETWORK' | 'RISK_CONTROL' | 'NOT_FOUND' | 'DISABLED' | 'PARSE' | 'VIP_OR_PAID',
    message: string,
  ) {
    super(message);
    this.name = 'SourceError';
    Object.setPrototypeOf(this, SourceError.prototype);
  }
}
