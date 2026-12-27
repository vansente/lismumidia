import { Preferences } from '@capacitor/preferences';
import type { Settings, SettingsPatch } from '@shared/types/models';
import type { Lyric } from '@shared/types/models';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';

/** 存储 key 规划（共享知识 #8） */
export const PREF_KEYS = {
  librarySongs: 'library.songs',
  playlists: 'playlists',
  favorites: 'favorites',
  recent: 'recent',
  queue: 'queue',
  settings: 'settings',
  lyricPrefix: 'lyric:',
  playbackState: 'playback.state',
} as const;

/** 安卓端默认设置：与桌面 defaultSettings 保持相同语义，裁剪项保留字段但不使用 */
export function defaultAndroidSettings(): Settings {
  return {
    musicFolders: [],
    autoStart: false,
    minimizeToTray: false,
    volume: 70,
    playMode: 'sequence',
    lyric: {
      enabled: false,
      fontSize: 24,
      color: '#ffffff',
      activeColor: '#4fd1c5',
      lineHeight: 1.6,
      alwaysOnTop: false,
      opacity: 0.85,
    },
    enabledSources: {
      bilibili: true,
      douyin: true,
      musicfree: true,
    },
    shortcuts: {
      playPause: '',
      next: '',
      prev: '',
      volumeUp: '',
      volumeDown: '',
    },
    bilibiliCookie: '',
    douyinCookie: '',
    musicFreeIndexUrl: 'https://gitee.com/maotoumao/MusicFreePlugins/raw/master/plugins.json',
    musicFreeEnabledPlugins: [],
    playbackCacheEnabled: false,
    playbackCacheDir: '',
    theme: 'lightblue',
    language: 'zh-CN',
    backgroundImagePath: '',
    weatherEffectsEnabled: false,
    equalizerPreset: 'off',
    equalizerCustomGains: { low: 0, mid: 0, high: 0 },
    miniRhythmMotionEnabled: false,
    autoLibraryEnabled: true,
    hideBackgroundWhenEffectsOn: false,
  };
}

/** 生成稳定随机 id（WebView 无 node:crypto，使用 Web Crypto 并带兜底） */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Capacitor Preferences 键值封装：所有值统一 JSON.stringify，读时容错解析。
 * 歌词缓存只写 KV，不落磁盘缓存文件（出声红线 / AC-3.3）。
 */
export class PreferencesStore {
  private readonly memory = new Map<string, string>();

  async get<T>(key: string): Promise<T | null> {
    try {
      const { value } = await Preferences.get({ key });
      const raw = value ?? this.memory.get(key) ?? null;
      if (raw === null) {
        return null;
      }
      return JSON.parse(raw) as T;
    } catch {
      const fallback = this.memory.get(key);
      if (!fallback) {
        return null;
      }
      try {
        return JSON.parse(fallback) as T;
      } catch {
        return null;
      }
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    const raw = JSON.stringify(value);
    this.memory.set(key, raw);
    await Preferences.set({ key, value: raw });
  }

  async remove(key: string): Promise<void> {
    this.memory.delete(key);
    await Preferences.remove({ key });
  }

  async getSettings(): Promise<Settings> {
    const saved = await this.get<Partial<Settings>>(PREF_KEYS.settings);
    return mergeSettingsWithDefaults(defaultAndroidSettings(), saved ?? {});
  }

  async setSettings(patch: SettingsPatch): Promise<Settings> {
    const current = await this.getSettings();
    const next: Settings = {
      ...current,
      ...patch,
      lyric: { ...current.lyric, ...(patch.lyric ?? {}) },
      enabledSources: { ...current.enabledSources, ...(patch.enabledSources ?? {}) },
      shortcuts: { ...current.shortcuts, ...(patch.shortcuts ?? {}) },
    };
    await this.set(PREF_KEYS.settings, next);
    return next;
  }

  async saveLyric(key: string, lyric: Lyric): Promise<void> {
    await this.set(`${PREF_KEYS.lyricPrefix}${key}`, lyric);
  }

  async getLyric(key: string): Promise<Lyric | null> {
    return this.get<Lyric>(`${PREF_KEYS.lyricPrefix}${key}`);
  }
}

export const preferencesStore = new PreferencesStore();
