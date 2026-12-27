import { describe, expect, it } from 'vitest';

import { cleanTitleForLyricSearch } from '../../../shared/utils/lyricTitle';

describe('cleanTitleForLyricSearch - 标题清理（歌词检索用）', () => {
  it('主理人实测样例：中文方头括号 + 书名号 + Live 版', () => {
    expect(cleanTitleForLyricSearch('【高清】《用情》张信哲 Live 版')).toBe('用情 张信哲');
  });

  it('B站视频标题：画质/无损/完整版等噪声全部清除', () => {
    const cleaned = cleanTitleForLyricSearch('【4K超清】《用情》张信哲 无损音质 完整版 MV');
    expect(cleaned).toBe('用情 张信哲');
  });

  it('英文括号噪声：Official Video / 1080P 整段删除', () => {
    expect(cleanTitleForLyricSearch('Song Name (Official Video) [1080P]')).toBe('Song Name');
  });

  it('feat./ft. 尾巴及其后的合作者名一并删除', () => {
    expect(cleanTitleForLyricSearch('用情 (feat. 张信哲)')).toBe('用情');
    expect(cleanTitleForLyricSearch('Track Name ft. Someone Live')).toBe('Track Name');
    expect(cleanTitleForLyricSearch('Song Feat. Another Artist')).toBe('Song');
  });

  it('书名号保留内文，括号内容按噪声删除', () => {
    expect(cleanTitleForLyricSearch('《用情》')).toBe('用情');
    expect(cleanTitleForLyricSearch('〔现场〕《用情》张信哲（翻唱）')).toBe('用情 张信哲');
  });

  it('纯本地文件名风格的干净标题保持不变', () => {
    expect(cleanTitleForLyricSearch('张信哲 - 用情')).toBe('张信哲 - 用情');
    expect(cleanTitleForLyricSearch('用情')).toBe('用情');
  });

  it('全噪声标题清空后回退原始标题，避免丢信息', () => {
    expect(cleanTitleForLyricSearch('【高清】')).toBe('【高清】');
    expect(cleanTitleForLyricSearch('  ')).toBe('');
    expect(cleanTitleForLyricSearch('')).toBe('');
  });

  it('大小写不敏感地清除英文噪声（live/MV/Official）', () => {
    expect(cleanTitleForLyricSearch('用情 live')).toBe('用情');
    expect(cleanTitleForLyricSearch('用情 mv')).toBe('用情');
  });
});
