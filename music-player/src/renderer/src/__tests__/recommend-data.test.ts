import { describe, expect, it } from 'vitest';
import { RECOMMEND_SECTIONS, recommendSearchQuery } from '../utils/recommendData';

describe('推荐音乐 - 预置数据', () => {
  it('包含四大板块：热门金曲榜/新歌榜/怀旧专区/热门歌单分享', () => {
    const titles = RECOMMEND_SECTIONS.map((section) => section.title);
    expect(titles).toContain('热门金曲榜');
    expect(titles).toContain('新歌榜');
    expect(titles).toContain('怀旧歌曲专区');
    expect(titles).toContain('热门歌单分享');
  });

  it('每个板块都有曲目且 id 唯一', () => {
    const ids = RECOMMEND_SECTIONS.flatMap((section) => section.tracks.map((track) => track.id));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每首曲目都有歌名与歌手', () => {
    for (const section of RECOMMEND_SECTIONS) {
      for (const track of section.tracks) {
        expect(track.title.trim()).not.toBe('');
        expect(track.artist.trim()).not.toBe('');
      }
    }
  });

  it('检索关键词为歌名 + 歌手', () => {
    expect(recommendSearchQuery({ id: 'x', title: '晴天', artist: '周杰伦' })).toBe('晴天 周杰伦');
  });
});
