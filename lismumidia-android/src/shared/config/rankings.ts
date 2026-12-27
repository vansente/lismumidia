/**
 * 推荐榜单唯一配置源（UPGRADE2 / Q-1）。
 * 四板块的 provider / listId / referer / 展示标签只在此处定义：
 * 主进程 RankingService 消费它拉取真实榜单，渲染层预置数据由本文件 re-export。
 * 调整榜单 id / topid 只需改这里，UI 与 handler 均不硬编码。
 */

/** 榜单曲目只保留身份信息（歌名 + 歌手），不提供易失效的直链 */
export interface RecommendTrack {
  id: string;
  title: string;
  artist: string;
}

/** 推荐板块；source 用于 P2 来源标签展示与失败回退判定 */
export interface RecommendSection {
  id: string;
  title: string;
  description: string;
  tracks: RecommendTrack[];
  source?: 'netease' | 'qq' | 'preset';
}

export type RankingProvider = 'netease' | 'qq';

/** 单个板块的榜单映射配置 */
export interface SourceConfig {
  provider: RankingProvider;
  /** 网易云 playlist id 或 QQ topid */
  listId: number;
  /** 每板块曲目上限 */
  limit: number;
  /** 请求头 Referer（UA 由 http.ts 统一注入） */
  referer: string;
  /** P2 展示用来源标签 */
  label: string;
}

/**
 * 四板块映射（主理人裁决 Q-1）：
 * - hot 热门金曲榜 → 网易云飙升榜 19723756（主理人实测 200，含「伞 - 江辰」）
 * - new 新歌榜 → 网易云新歌榜 3779629（常见榜单 id，可按实测微调）
 * - classic 怀旧歌曲专区 → QQ 巅峰榜 topid=26（实测含「一眼万年 - 林俊杰」）
 * - playlists 热门歌单分享 → QQ topid=26 兜底
 */
export const RANKING_SOURCE_CONFIG: Record<string, SourceConfig> = {
  hot: {
    provider: 'netease',
    listId: 19723756,
    limit: 20,
    referer: 'https://music.163.com/',
    label: '网易云·热歌榜',
  },
  new: {
    provider: 'netease',
    listId: 3779629,
    limit: 20,
    referer: 'https://music.163.com/',
    label: '网易云·新歌榜',
  },
  classic: {
    provider: 'qq',
    listId: 26,
    limit: 20,
    referer: 'https://y.qq.com/',
    label: 'QQ·巅峰榜',
  },
  playlists: {
    provider: 'qq',
    listId: 26,
    limit: 20,
    referer: 'https://y.qq.com/',
    label: 'QQ·巅峰榜',
  },
};

/** 榜单请求超时：快速降级，不阻塞首页渲染 */
export const RANKING_REQUEST_TIMEOUT_MS = 8000;

/** 榜单缓存 TTL：30 分钟，纯内存（Q-2 / Q-7） */
export const RANKING_CACHE_TTL_MS = 30 * 60 * 1000;

/** 生成稳定的预置曲目 id，避免每次模块加载产生随机值 */
function presetTrack(sectionId: string, index: number, title: string, artist: string): RecommendTrack {
  return { id: `rec-${sectionId}-${index + 1}`, title, artist };
}

/**
 * 预置数据：断网 / 榜单接口异常 / 空数据时的按板块回退内容。
 * 与原 recommendData.ts 完全一致，保证既有引用与测试零改动。
 */
export const PRESET_SECTIONS: RecommendSection[] = [
  {
    id: 'hot',
    title: '热门金曲榜',
    description: '当下传唱度高的热门歌曲，点击即检索可播放资源',
    source: 'preset',
    tracks: [
      presetTrack('hot', 0, '晴天', '周杰伦'),
      presetTrack('hot', 1, '起风了', '买辣椒也用券'),
      presetTrack('hot', 2, '孤勇者', '陈奕迅'),
      presetTrack('hot', 3, '海底', '一支榴莲'),
      presetTrack('hot', 4, '可能性', '程响'),
      presetTrack('hot', 5, '半山腰', '曲肖冰'),
    ],
  },
  {
    id: 'new',
    title: '新歌榜',
    description: '近年新发行曲目，按歌名检索最新资源',
    source: 'preset',
    tracks: [
      presetTrack('new', 0, '向云端', '小霞/海洋Bo'),
      presetTrack('new', 1, '大展鸿图', '揽佬/刘夫阳'),
      presetTrack('new', 2, '小半', '陈粒'),
      presetTrack('new', 3, '罗刹海市', '刀郎'),
      presetTrack('new', 4, '奢香夫人', '凤凰传奇'),
      presetTrack('new', 5, '可能', '程响'),
    ],
  },
  {
    id: 'classic',
    title: '怀旧歌曲专区',
    description: '历久弥新的经典老歌，点击检索并重温',
    source: 'preset',
    tracks: [
      presetTrack('classic', 0, '月亮代表我的心', '邓丽君'),
      presetTrack('classic', 1, '海阔天空', 'Beyond'),
      presetTrack('classic', 2, '朋友', '谭咏麟'),
      presetTrack('classic', 3, '光阴的故事', '罗大佑'),
      presetTrack('classic', 4, '同桌的你', '老狼'),
      presetTrack('classic', 5, '那些花儿', '朴树'),
    ],
  },
  {
    id: 'playlists',
    title: '热门歌单分享',
    description: '按主题整理的精选歌单，点击任意曲目检索播放',
    source: 'preset',
    tracks: [
      presetTrack('playlists', 0, '夜空中最亮的星', '逃跑计划'),
      presetTrack('playlists', 1, '平凡之路', '朴树'),
      presetTrack('playlists', 2, '突然的自我', '伍佰'),
      presetTrack('playlists', 3, '蓝莲花', '许巍'),
      presetTrack('playlists', 4, '夜曲', '周杰伦'),
      presetTrack('playlists', 5, '稻香', '周杰伦'),
    ],
  },
];
