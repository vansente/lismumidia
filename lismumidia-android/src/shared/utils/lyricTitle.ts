/** 标题噪声关键词（大小写不敏感）：画质/版本/来源类常见噪声 */
const NOISE_KEYWORDS: string[] = [
  '高清', '标清', '超清', '蓝光', '无损', 'Hi-Res', 'HiRes', '无损音质', '高音质',
  '完整版', '完整', '纯享', '纯音乐', '字幕', '歌词版', '歌词', '现场版',
  'MV', 'LIVE', 'Live', '翻唱', 'Cover', '翻自', '原唱', '伴奏', 'Karaoke',
  'Official', 'Audio', 'Video', 'Visualizer', 'Lyrics', 'MV版',
  '4K', '8K', '1080P', '720P', '480P', '360P',
];

/** 正则元字符转义，避免关键词包含 - 等字符时构造 RegExp 出错 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 清理歌曲标题，便于在歌词库中检索（纯函数，便于单测）：
 * - 《》书名号去掉符号保留内文
 * - 整段删除【】〔〕()[]（）内噪声（高清/MV/无损/4K 等来源与画质标注）
 * - 删除 feat./Feat./ft. 及其后的合作者尾巴
 * - 删除残留的孤立「版/版本」标记并压缩多余空白
 * 网络音源（B站等）的 title 是原始视频标题，必须清理后才能命中歌词库。
 * 示例：「【高清】《用情》张信哲 Live 版」→「用情 张信哲」
 */
export function cleanTitleForLyricSearch(raw: string): string {
  const original = (raw ?? '').toString();
  let text = original;

  // 书名号：保留内文，两侧补空格避免与相邻文字粘连
  text = text.replace(/《([^》]*)》/g, ' $1 ');
  // 各种括号内的内容按噪声整段删除
  text = text.replace(/【[^【】]*】/g, ' ');
  text = text.replace(/〔[^〔〕]*〕/g, ' ');
  text = text.replace(/（[^（]*）/g, ' ');
  text = text.replace(/\([^)]*\)/g, ' ');
  text = text.replace(/\[[^\]]*\]/g, ' ');
  // feat./ft. 尾巴（含其后的合作者名）
  text = text.replace(/\s*(?:feat\.?|ft\.?|featuring)\s*[^\s].*$/i, ' ');
  // 噪声关键词逐个移除：长词优先（避免「无损音质」被「无损」拆剩「音质」）；
  // 每个词含紧随其后的「版」字，如「Live 版」「完整版」
  const sortedKeywords = [...NOISE_KEYWORDS].sort((a, b) => b.length - a.length);
  for (const keyword of sortedKeywords) {
    text = text.replace(new RegExp(`${escapeRegExp(keyword)}\\s*版?`, 'gi'), ' ');
  }
  // 残留的孤立「版/版本」token
  text = text.replace(/(^|\s)(版|版本)(?=\s|$)/g, ' ');
  // 压缩空白
  text = text.replace(/\s+/g, ' ').trim();

  // 全部被清空时回退原始标题，避免丢掉唯一信息
  if (!text) {
    return original.trim();
  }
  return text;
}
