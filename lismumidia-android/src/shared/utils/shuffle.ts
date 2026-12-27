/**
 * Fisher-Yates 洗牌纯函数：返回新数组，不修改入参。
 * 用于抖音热门随机播放——洗牌即随机性来源，无需改动 playerStore.mode。
 */
export function shuffleSongs<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    const current = result[index];
    result[index] = result[swapIndex];
    result[swapIndex] = current;
  }
  return result;
}
