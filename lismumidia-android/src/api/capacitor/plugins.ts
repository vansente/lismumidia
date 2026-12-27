import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { MiniCommand, PlayerStateSnapshot } from '@shared/types/ipc';

/** 本地音频元数据（由 MediaStorePlugin 原生查询返回） */
export interface NativeAudioItem {
  id: string;
  uri: string;
  displayName: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  size: number;
  mimeType: string;
  relativePath: string;
}

export interface MediaStorePluginInterface {
  requestAudioPermission(): Promise<{ granted: boolean }>;
  queryAudio(): Promise<{ items: NativeAudioItem[] }>;
  openDocuments(): Promise<{ uris: string[] }>;
  openFiles(options: { type?: string; multiple?: boolean }): Promise<{ uris: string[] }>;
  openDirectory(): Promise<{ uri: string | null }>;
  openImages(): Promise<{ uris: string[] }>;
  readLrc(options: { uri: string }): Promise<{ text: string }>;
  readText(options: { uri: string }): Promise<{ text: string }>;
  getDisplayName(options: { uri: string }): Promise<{ name: string }>;
}

export interface MediaSessionPluginInterface {
  updateState(options: { snapshot: PlayerStateSnapshot }): Promise<void>;
  addListener(eventName: 'command', listenerFunc: (command: MiniCommand) => void): Promise<PluginListenerHandle> & PluginListenerHandle;
}

export interface MushcCachePluginInterface {
  ensure(): Promise<{ path: string; exists: boolean; containerBytes: number; fileCount: number; totalBytes: number }>;
  commit(options: {
    key: string;
    filePath: string;
    ext: string;
    mime: string;
    title: string;
    artist: string;
  }): Promise<{ key: string; bytes: number }>;
  materialize(options: { key: string }): Promise<{ path: string; url: string; size: number }>;
  clear(): Promise<{ removed: number }>;
  stats(): Promise<{ dir: string; fileCount: number; totalBytes: number }>;
}

/** 自定义原生插件代理；非原生环境下安全降级为 null */
export const MediaStorePlugin = Capacitor.isNativePlatform()
  ? registerPlugin<MediaStorePluginInterface>('MediaStorePlugin')
  : null;

export const MediaSessionPlugin = Capacitor.isNativePlatform()
  ? registerPlugin<MediaSessionPluginInterface>('MediaSessionPlugin')
  : null;

export const MushcCachePlugin = Capacitor.isNativePlatform()
  ? registerPlugin<MushcCachePluginInterface>('MushcCachePlugin')
  : null;
