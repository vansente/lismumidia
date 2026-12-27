import { create } from 'zustand';

export interface SearchState {
  /** 标题栏提交的全局搜索关键词（跨页面共享，供搜索结果页读取） */
  keyword: string;
  /**
   * 每次提交自增（含相同关键词的重复提交），是搜索结果页判重的唯一依据。
   * REQ-6：结果页只按 version 判重，保证「同词二次提交」也重新搜索，杜绝漏触发。
   */
  version: number;
  setKeyword: (keyword: string) => void;
  /** 在线音乐页搜索提交：仅更新在线搜索，不触碰 libraryStore.filter（Q-3） */
  submit: (keyword: string) => void;
}

/** 在线音乐页搜索关键词的跨页面共享状态，同时通知各音源视图刷新 */
export const useSearchStore = create<SearchState>((set) => ({
  keyword: '',
  version: 0,
  setKeyword: (keyword) => set((state) => ({ keyword, version: state.version + 1 })),
  submit: (keyword) => {
    set((state) => ({ keyword, version: state.version + 1 }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('global-search', { detail: keyword }));
    }
  },
}));
