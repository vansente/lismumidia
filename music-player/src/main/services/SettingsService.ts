import Store from 'electron-store';
import type { Settings, SettingsPatch, ShortcutAction } from '../../shared/types/models';
import { mergeSettingsWithDefaults } from '../../shared/utils/settings';

/** 偏好设置服务：electron-store 持久化，读取时与默认值合并以兼容旧版本配置 */
export class SettingsService {
  private readonly store: Store<Settings>;

  constructor() {
    this.store = new Store<Settings>({
      name: 'settings',
      defaults: this.getDefault(),
    });
  }

  getDefault(): Settings {
    const shortcuts: Record<ShortcutAction, string> = {
      playPause: 'Ctrl+Alt+P',
      next: 'Ctrl+Alt+Right',
      prev: 'Ctrl+Alt+Left',
      volumeUp: 'Ctrl+Alt+Up',
      volumeDown: 'Ctrl+Alt+Down',
    };
    return {
      musicFolders: [],
      autoStart: false,
      minimizeToTray: true,
      volume: 70,
      playMode: 'sequence',
      lyric: {
        enabled: false,
        fontSize: 24,
        color: '#ffffff',
        activeColor: '#4fd1c5',
        lineHeight: 1.6,
        alwaysOnTop: true,
        opacity: 0.85,
      },
      enabledSources: {
        'public-api': true,
        bilibili: true,
        ccmixter: true,
        douyin: true,
        'netease-search': true,
        // UPGRADE4 REQ-1：四平台内置聚合，QQ/酷狗默认启用
        qq: true,
        kugou: true,
      },
      shortcuts,
      bilibiliCookie: '',
      douyinCookie: '',
      playbackCacheEnabled: false,
      playbackCacheDir: '',
      // UPGRADE5 REQ-6：与渲染层 defaultSettings 同步，避免主进程持久化覆盖淡蓝默认
      theme: 'lightblue',
      language: 'zh-CN',
      backgroundImagePath: '',
      // Q-1 最终裁决：天气特效默认开启（覆盖 PRD 中 PM 的「默认关闭」建议）
      weatherEffectsEnabled: true,
      equalizerPreset: 'off',
      equalizerCustomGains: { low: 0, mid: 0, high: 0 },
      // UPGRADE4 REQ-8：迷你窗律动默认开启
      miniRhythmMotionEnabled: true,
      autoLibraryEnabled: true,
      hideBackgroundWhenEffectsOn: false,
    };
  }

  get(): Settings {
    return mergeSettingsWithDefaults(this.getDefault(), this.store.store as Partial<Settings>);
  }

  set(patch: SettingsPatch): Settings {
    const current = this.get();
    const next: Settings = {
      ...current,
      ...patch,
      lyric: { ...current.lyric, ...(patch.lyric ?? {}) },
      enabledSources: { ...current.enabledSources, ...(patch.enabledSources ?? {}) },
      shortcuts: { ...current.shortcuts, ...(patch.shortcuts ?? {}) },
    };
    this.store.set(next);
    return next;
  }
}
