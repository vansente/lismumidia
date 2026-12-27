/** 迷你窗律动（UPGRADE4）/ 16 段频谱（UPGRADE5）能量归一、分桶与节流纯函数。 */

/** 能量推送上限帧率：≤30fps，避免高频 IPC 与 React 重渲染 */
export const MINI_AUDIO_LEVEL_FPS = 30;

/**
 * 迷你窗重新打开时主窗口发布的自定义事件名（window CustomEvent）。
 * 用于 MINI_CLOSED 后恢复律动采样：api.mini.open 成功时发布，useAudioPlayer 订阅恢复。
 */
export const MINI_RESUME_EVENT = 'lismumidia:mini-resume';

/** 取低频前 8 个 bin 的均值作为节奏驱动量（fftSize=256 时约 0~344Hz） */
export const MINI_AUDIO_LEVEL_LOW_BINS = 8;

/** 能量放大系数：低频字节均值通常偏小，适度放大让律动更可见（仍 clamp 到 0..1） */
const LEVEL_GAIN = 1.6;

/** UPGRADE5 REQ-1：频谱柱数 / FFT 大小 / 各段增益 */
export const SPECTRUM_BAND_COUNT = 16;
export const SPECTRUM_FFT_SIZE = 512;
export const SPECTRUM_GAIN = 1.6;

/** 对数分桶最低 bin（跳过 DC 分量），最高 bin 由 buffer.length 决定 */
const SPECTRUM_MIN_BIN = 1;

/** 将任意数值钳制到 0..1；非有限值归零 */
export function clampLevel(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

/**
 * 频谱柱数归一：非法/非有限值回退 16，最小 1。
 * 避免异常 bandCount 造成无限循环或超大数组。
 */
function normalizeBandCount(bandCount: number): number {
  if (!Number.isFinite(bandCount)) {
    return SPECTRUM_BAND_COUNT;
  }
  return Math.max(1, Math.min(256, Math.floor(bandCount)));
}

/**
 * 频谱低频 bin 均值 → 0..1 能量值（旧单值契约，保留供既有调用方与测试）。
 * 空数组/无效输入返回 0（静默降级为静止动画）。
 */
export function normalizeAudioLevel(bins: Uint8Array, lowBinCount = MINI_AUDIO_LEVEL_LOW_BINS): number {
  if (!bins || bins.length === 0) {
    return 0;
  }
  const count = Math.max(1, Math.min(Math.floor(lowBinCount), bins.length));
  let sum = 0;
  for (let index = 0; index < count; index += 1) {
    sum += bins[index] || 0;
  }
  const average = sum / count;
  return clampLevel((average / 255) * LEVEL_GAIN);
}

/**
 * 构造 17 个严格递增的等比边界，把 256 个 bin 划成 16 桶：
 * 低频 1~2 bin 窄桶、高频数十 bin 宽桶（256 bins 时约 1,2,3,4,5,6,8,12,16,23,32,46,64,91,128,181,256）。
 * 对任意 buffer 长度都返回 bandCount+1 个边界；边界超出 buffer 的部分在读取时自然为 0，
 * 不会抛错，也不会让高频桶常年为空。
 */
function buildSpectrumEdges(bufferLength: number, bandCount: number): number[] {
  const maxBin = Math.max(1, bufferLength);
  const minBin = Math.min(SPECTRUM_MIN_BIN, maxBin);
  const ratio = (maxBin / minBin) ** (1 / bandCount);
  const edges: number[] = [minBin];
  for (let index = 1; index <= bandCount; index += 1) {
    const previous = edges[index - 1];
    // 严格递增 + 等比增长；最后一条边界至少覆盖整个 buffer
    const candidate = Math.max(previous + 1, Math.ceil(minBin * ratio ** index));
    edges.push(index === bandCount ? Math.max(candidate, maxBin) : candidate);
  }
  return edges;
}

/**
 * UPGRADE5 REQ-1：把 getByteFrequencyData 的频域 bin 聚合为 16 段 0..1 能量。
 * 各段取区间均值 /255 × 1.6 后 clamp；空/异常输入返回全零。
 * 只做纯计算，不触碰 AnalyserNode 与音频图。
 */
export function buildSpectrumBands(buffer: Uint8Array, bandCount = SPECTRUM_BAND_COUNT): number[] {
  const count = normalizeBandCount(bandCount);
  if (!buffer || buffer.length === 0) {
    return Array(count).fill(0);
  }
  const edges = buildSpectrumEdges(buffer.length, count);
  const bands: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const start = edges[index];
    const end = Math.max(start + 1, edges[index + 1]);
    let sum = 0;
    let samples = 0;
    for (let bin = start; bin < end && bin < buffer.length; bin += 1) {
      sum += buffer[bin] || 0;
      samples += 1;
    }
    const average = samples > 0 ? sum / samples : 0;
    bands.push(clampLevel((average / 255) * SPECTRUM_GAIN));
  }
  return bands;
}

/**
 * IPC 载荷统一归一化入口：数组逐项 clamp 并截齐/补零；
 * 旧单值降级为 16 段均匀能量；其余异常输入返回全零。绝不抛错影响播放。
 */
export function normalizeSpectrumPayload(payload: unknown, bandCount = SPECTRUM_BAND_COUNT): number[] {
  const count = normalizeBandCount(bandCount);
  if (Array.isArray(payload)) {
    const bands: number[] = [];
    for (let index = 0; index < count; index += 1) {
      bands.push(clampLevel(Number(payload[index]) || 0));
    }
    return bands;
  }
  if (typeof payload === 'number' && Number.isFinite(payload)) {
    return Array(count).fill(clampLevel(payload));
  }
  return Array(count).fill(0);
}

/** normalizeSpectrumPayload 的语义别名，供调用方表达「钳制频谱载荷」 */
export function clampSpectrum(payload: unknown, bandCount = SPECTRUM_BAND_COUNT): number[] {
  return normalizeSpectrumPayload(payload, bandCount);
}

/**
 * 柱色相映射：低频红(0°) → 中频黄(60°) → 高频绿(120°)。
 * 颜色计算留在 shared/utils，渲染组件不硬编码色值。
 */
export function spectrumBarColor(index: number, bandCount = SPECTRUM_BAND_COUNT): string {
  const count = normalizeBandCount(bandCount);
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.min(count - 1, Math.floor(index))) : 0;
  const hue = count <= 1 ? 0 : Math.round((safeIndex * 120) / (count - 1));
  return `hsl(${hue}, 85%, 55%)`;
}

/**
 * 30fps 节流判定：距上次推送 ≥ 1/fps 秒才允许。
 * lastEmit=0 视为从未推送，直接放行。
 */
export function shouldEmitLevel(now: number, lastEmit: number, fps = MINI_AUDIO_LEVEL_FPS): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(lastEmit)) {
    return false;
  }
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : MINI_AUDIO_LEVEL_FPS;
  const intervalMs = 1000 / safeFps;
  return lastEmit <= 0 || now - lastEmit >= intervalMs;
}
