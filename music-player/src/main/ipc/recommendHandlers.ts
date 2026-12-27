import { ipcMain } from 'electron';
import type { Song } from '../../shared/types/models';
import { IPC, wrapIpc } from '../../shared/types/ipc';
import { buildDouyinHotPool, DOUYIN_HOT_KEYWORDS, DOUYIN_HOT_LIMIT } from '../../shared/utils/douyinHot';
import log from '../utils/logger';
import type { RankingService } from '../services/RankingService';
import type { SourceManager } from '../services/SourceManager';

export interface RecommendHandlerDeps {
  ranking: RankingService;
  sources: SourceManager;
}

const DOUYIN_SOURCE_ID = 'douyin';

/**
 * 抖音热歌内容池：在主进程按关键词检索抖音公开搜索页（不使用热搜接口、不伪造签名）。
 * 关键词合并扩池；单个关键词触发风控/空结果只记录中文日志，不影响其他关键词。
 */
export async function fetchDouyinHotPool(sources: SourceManager): Promise<Song[]> {
  const descriptor = sources.list().find((item) => item.id === DOUYIN_SOURCE_ID);
  const source = sources.getSource(DOUYIN_SOURCE_ID);
  if (!descriptor || !source || !descriptor.enabled || !source.isEnabled()) {
    throw new Error('抖音音源已禁用，请在设置中启用后重试');
  }

  const collected: Song[] = [];
  for (const keyword of DOUYIN_HOT_KEYWORDS) {
    try {
      collected.push(...await sources.search(keyword, DOUYIN_SOURCE_ID));
    } catch (error) {
      log.warn(`抖音热歌关键词检索失败（${keyword}），已尝试下一关键词`, error);
    }
    // 池子已足够大时不再发起额外请求，降低触发风控的概率
    if (collected.length >= DOUYIN_HOT_LIMIT * 2) {
      break;
    }
  }

  const pool = buildDouyinHotPool(collected, DOUYIN_HOT_LIMIT);
  if (pool.length === 0) {
    throw new Error('暂未获取到抖音热门歌曲，请稍后重试或检查抖音音源设置');
  }
  return pool;
}

/** 推荐页两个 IPC 通道：真实榜单 + 抖音随机内容池 */
export function registerRecommendHandlers(deps: RecommendHandlerDeps): void {
  const { ranking, sources } = deps;

  ipcMain.handle(IPC.RECOMMEND_GET_RANKINGS, (_event, options?: { force?: boolean }) => wrapIpc(async () => {
    return ranking.getRankings({ force: options?.force === true });
  }));

  ipcMain.handle(IPC.RECOMMEND_DOUYIN_HOT, () => wrapIpc(async () => {
    return fetchDouyinHotPool(sources);
  }));
}
