/** 平台检测与安卓端能力开关（出声红线唯一来源） */
export type AppPlatform = 'electron' | 'capacitor' | 'web';

export function detectPlatform(): AppPlatform {
  if (typeof window !== 'undefined' && (window as unknown as { electronAPI?: unknown }).electronAPI) {
    return 'electron';
  }
  if (typeof window !== 'undefined'
    && (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
    return 'capacitor';
  }
  return 'web';
}

export const PLATFORM: AppPlatform = detectPlatform();
export const IS_ANDROID = PLATFORM === 'capacitor';
/** 安卓端强制关闭 Web Audio EQ，audio.play() 为唯一出声路径 */
export const USE_WEB_AUDIO = false;
/** 频谱降级为静态占位 */
export const USE_SPECTRUM = false;
