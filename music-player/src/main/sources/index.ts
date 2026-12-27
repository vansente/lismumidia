import type { SourceManager } from '../services/SourceManager';
import type { SettingsService } from '../services/SettingsService';
import { createPublicApiSource } from './PublicApiSource';
import { createBilibiliSource } from './BilibiliSource';
import { createCcmixterSource } from './CcmixterSource';
import { createDouyinSource } from './DouyinSource';
import { createNeteaseSearchSource } from './NeteaseSearchSource';
import { createQQSource } from './QQSource';
import { createKugouSource } from './KugouSource';

/** 集中注册内置音源插件；新增音源只需在此追加一行 */
export function registerBuiltInSources(
  sourceManager: SourceManager,
  settings: SettingsService,
): void {
  sourceManager.register(createPublicApiSource({ settings }));
  sourceManager.register(createBilibiliSource({ settings }));
  sourceManager.register(createCcmixterSource({ settings }));
  sourceManager.register(createDouyinSource({ settings }));
  // 搜索专用源：只补中文搜索结果，不是音源 Tab，也不读取任何 Cookie 设置
  sourceManager.register(createNeteaseSearchSource());
  // UPGRADE4 REQ-1：QQ/酷狗内置聚合，默认启用、只读公开接口
  sourceManager.register(createQQSource({ settings }));
  sourceManager.register(createKugouSource({ settings }));
}
