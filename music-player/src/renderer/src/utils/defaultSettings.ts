import type { Settings } from '@shared/types/models';

/** 渲染首帧的保守默认值，随后由主进程设置服务覆盖 */
export function defaultSettings(): Settings {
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
    // UPGRADE4 REQ-1：四平台内置聚合默认启用（网易云/QQ/酷狗/B站）
    enabledSources: {
      'public-api': true, bilibili: true, ccmixter: true, douyin: true,
      'netease-search': true, qq: true, kugou: true,
    },
    shortcuts: {
      playPause: 'Ctrl+Alt+P',
      next: 'Ctrl+Alt+Right',
      prev: 'Ctrl+Alt+Left',
      volumeUp: 'Ctrl+Alt+Up',
      volumeDown: 'Ctrl+Alt+Down',
    },
    bilibiliCookie: '',
    douyinCookie: '',
    playbackCacheEnabled: false,
    playbackCacheDir: '',
    // UPGRADE5 REQ-6：淡蓝立体主题设为默认（与 SettingsService.getDefault 同步）
    theme: 'lightblue',
    language: 'zh-CN',
    backgroundImagePath: '',
    // Q-1 最终裁决：天气特效默认开启，用户可在设置中关闭
    weatherEffectsEnabled: true,
    equalizerPreset: 'off',
    equalizerCustomGains: { low: 0, mid: 0, high: 0 },
    // UPGRADE4 REQ-8：迷你窗律动默认开启
    miniRhythmMotionEnabled: true,
    autoLibraryEnabled: true,
    hideBackgroundWhenEffectsOn: false,
  };
}
