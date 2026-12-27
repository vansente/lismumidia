import type { PlayerStateSnapshot } from '../types/ipc';

/** 迷你窗初始空快照；sequence=0 保证任何真实推送（>=1）都会被接受 */
export function createEmptySnapshot(): PlayerStateSnapshot {
  return {
    current: null,
    playing: false,
    progress: 0,
    duration: 0,
    volume: 70,
    muted: false,
    mode: 'sequence',
    equalizerPreset: 'off',
    sequence: 0,
  };
}

/** sequence 严格递增才接受，防止 IPC 乱序导致迷你窗显示旧状态 */
export function isNewerSnapshot(candidate: PlayerStateSnapshot, last: PlayerStateSnapshot | null): boolean {
  return !last || candidate.sequence > last.sequence;
}

/** 除 progress 外的可见状态是否一致；用于进度节流推送判断 */
export function sameVisibleStateExceptProgress(
  left: PlayerStateSnapshot | null,
  right: PlayerStateSnapshot,
): boolean {
  if (!left) {
    return false;
  }
  return left.current?.id === right.current?.id
    && left.playing === right.playing
    && left.duration === right.duration
    && left.volume === right.volume
    && left.muted === right.muted
    && left.mode === right.mode
    && left.equalizerPreset === right.equalizerPreset;
}

/** 是否应当推送：非进度变化立即推；纯进度变化按 100ms 节流 */
export function shouldPushSnapshot(
  candidate: PlayerStateSnapshot,
  last: PlayerStateSnapshot | null,
  now: number,
  lastProgressPush: number,
): boolean {
  if (!last || candidate.sequence > last.sequence && !sameVisibleStateExceptProgress(last, candidate)) {
    return true;
  }
  if (sameVisibleStateExceptProgress(last, candidate)) {
    return now - lastProgressPush >= 100;
  }
  return false;
}
