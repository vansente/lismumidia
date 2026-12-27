import type { LyricLine } from '@shared/types/models';
import {
  findLyricIndex as sharedFindLyricIndex,
  getActiveLyricIndex as sharedGetActiveLyricIndex,
  parseLrc as sharedParseLrc,
} from '@shared/utils/lrc';

/** 保持渲染层工具入口不变，解析与索引计算复用 shared 实现，杜绝两套逻辑漂移 */
const parseLrc = sharedParseLrc;
const findLyricIndex = sharedFindLyricIndex;
const getActiveLyricIndex = sharedGetActiveLyricIndex;

export { parseLrc, findLyricIndex, getActiveLyricIndex };

/** 显式类型导出，便于调用方按需引用 LyricLine 而不再从 shared 深层路径导入 */
export type { LyricLine };
