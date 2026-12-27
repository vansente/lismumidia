import { randomUUID } from 'node:crypto';
import type { Song } from '../../shared/types/models';
import { SourceError, type MusicSource, type ResolvedTrack, type SearchOptions } from '../../shared/types/source';
import { DEFAULT_USER_AGENT, httpJson } from '../utils/http';
import log from '../utils/logger';
import type { SettingsService } from '../services/SettingsService';

const SOURCE_ID = 'ccmixter';
const SEARCH_API = 'https://ccmixter.org/api/query';
/** 实测：不带 Referer 请求 ccmixter.org/content 音频直链返回 403，带该头返回 200 audio/mpeg */
const AUDIO_REFERER = 'https://ccmixter.org/';
/** 不可达时快速降级，不阻塞聚合搜索 */
const REQUEST_TIMEOUT_MS = 8000;

/** /api/query?f=json 返回的单个文件条目 */
interface CcmixterFile {
  file_name?: string;
  download_url?: string;
  file_rawsize?: string | number;
  file_format_info?: {
    'media-type'?: string;
    'format-name'?: string;
    /** 时长文本，如 "3:34" */
    ps?: string;
  };
}

/** /api/query?f=json 返回的单个上传条目 */
interface CcmixterUpload {
  upload_id?: string | number;
  upload_name?: string;
  user_name?: string;
  user_real_name?: string;
  license_name?: string;
  file_page_url?: string;
  files?: CcmixterFile[];
}

export interface CcmixterSourceDeps {
  settings: SettingsService;
}

/** 字段可能为数字/字符串/缺失，统一取首个非空字符串 */
function firstText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return '';
}

/** 解析 file_format_info.ps："3:34" → 214 秒，纯秒字符串/数字亦支持，非法值回退 0 */
export function parseCcmixterDuration(value: unknown): number {
  const raw = firstText(value);
  if (!raw) {
    return 0;
  }
  if (raw.includes(':')) {
    const parts = raw.split(':').map((part) => Number(part) || 0);
    if (parts.some((part) => !Number.isFinite(part))) {
      return 0;
    }
    return parts.reduce((total, part) => total * 60 + part, 0);
  }
  const seconds = Math.round(Number(raw) || 0);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

/** 优先挑选 mp3（兼容性最好、体积最小），其次 ogg 等音频文件；跳过 flac 大文件与无直链条目 */
function pickAudioFile(files: CcmixterFile[]): CcmixterFile | null {
  const audioFiles = files.filter((file) => {
    const name = (file.file_name ?? '').toLowerCase();
    const mediaType = (file.file_format_info?.['media-type'] ?? '').toLowerCase();
    return Boolean(file.download_url)
      && (mediaType === 'audio' || /\.(mp3|ogg|oga|m4a|wav)$/.test(name));
  });
  const mp3 = audioFiles.find((file) => (file.file_name ?? '').toLowerCase().endsWith('.mp3'));
  return mp3 ?? audioFiles.find((file) => /\.(ogg|oga|m4a|wav)$/.test((file.file_name ?? '').toLowerCase())) ?? null;
}

/** 将单条上传映射为候选 Song；字段缺失时兜底，无法映射返回 null */
function toSong(upload: CcmixterUpload): Song | null {
  const file = pickAudioFile(upload.files ?? []);
  if (!file?.download_url) {
    return null;
  }
  const fileName = firstText(file.file_name);
  return {
    id: randomUUID(),
    title: firstText(upload.upload_name) || fileName.replace(/\.[^.]+$/, '') || '未命名曲目',
    artist: firstText(upload.user_real_name) || firstText(upload.user_name) || 'ccMixter 音乐人',
    album: 'ccMixter 开放音乐',
    duration: parseCcmixterDuration(file.file_format_info?.ps),
    source: 'network' as const,
    sourceId: SOURCE_ID,
    rawUrl: file.download_url,
    size: Number(file.file_rawsize) || undefined,
    addedAt: Date.now(),
  };
}

/**
 * ccMixter 开放音乐音源：Creative Commons 授权社区音乐，免 Key、免登录。
 * 实测契约：`/api/query?f=json&limit=N&q=<关键词>` 返回上传数组，
 * 每项含 upload_name / user_name / user_real_name / files[].download_url /
 * files[].file_format_info.ps 等字段（any 参数被服务端忽略，故使用 q）。
 * 音频直链必须带 Referer 才能播放，由 ResolvedTrack.headers 交给 StreamProxy 注入，
 * 渲染层不接触任何请求头；失败一律 log.warn + 空结果，绝不阻塞聚合搜索。
 */
export function createCcmixterSource(deps: CcmixterSourceDeps): MusicSource {
  const { settings } = deps;

  return {
    id: SOURCE_ID,
    name: 'ccMixter 开放音乐',
    description: 'Creative Commons 授权社区音乐，免 Key 免登录（搜索直连 ccMixter 公开 API）',
    isEnabled: () => settings.get().enabledSources[SOURCE_ID] !== false,

    async search(keyword: string, options: SearchOptions = {}): Promise<Song[]> {
      const cleaned = keyword.trim();
      if (!cleaned) {
        return [];
      }
      const limit = Math.max(1, Math.min(options.pageSize ?? 20, 50));
      const url = `${SEARCH_API}?f=json&limit=${limit}&q=${encodeURIComponent(cleaned)}`;
      try {
        const payload = await httpJson<unknown>(url, { timeoutMs: REQUEST_TIMEOUT_MS });
        if (!Array.isArray(payload)) {
          return [];
        }
        return (payload as CcmixterUpload[])
          .map((upload) => toSong(upload))
          .filter((song): song is Song => song !== null);
      } catch (error) {
        log.warn('ccMixter 搜索失败，已降级为空结果', error);
        return [];
      }
    },

    async resolve(song: Song): Promise<ResolvedTrack> {
      const url = song.rawUrl;
      if (!url) {
        throw new SourceError('NOT_FOUND', '该 ccMixter 曲目缺少播放地址，请重新搜索');
      }
      return {
        url,
        headers: {
          Referer: AUDIO_REFERER,
          'User-Agent': DEFAULT_USER_AGENT,
        },
      };
    },
  };
}
