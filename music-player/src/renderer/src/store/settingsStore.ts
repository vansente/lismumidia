import { create } from 'zustand';
import type { Settings, SettingsPatch } from '@shared/types/models';
import { api, isBridgeAvailable } from '../api';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import { defaultSettings } from '../utils/defaultSettings';

export interface SettingsState {
  settings: Settings;
  ready: boolean;
  dialogOpen: boolean;
  load: () => Promise<void>;
  patch: (patch: SettingsPatch) => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
}

/** 设置镜像：主进程 electron-store 是持久化唯一来源 */
export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: defaultSettings(),
  ready: false,
  dialogOpen: false,

  load: async () => {
    if (!isBridgeAvailable()) {
      set({ ready: true });
      return;
    }
    const settings = await api.settings.get();
    set({ settings, ready: true });
  },

  patch: async (patch) => {
    const previous = get().settings;
    const next: Settings = mergeSettingsWithDefaults(previous, patch);
    set({ settings: next });
    if (!isBridgeAvailable()) {
      return;
    }
    try {
      const persisted = await api.settings.set(patch);
      set({ settings: persisted });
    } catch (error) {
      set({ settings: get().settings });
      throw error;
    }
  },

  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),
}));
