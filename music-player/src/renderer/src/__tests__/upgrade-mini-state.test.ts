import { describe, expect, it } from 'vitest';
import type { PlayerStateSnapshot } from '@shared/types/ipc';
import {
  createEmptySnapshot,
  isNewerSnapshot,
  sameVisibleStateExceptProgress,
  shouldPushSnapshot,
} from '@shared/utils/miniState';

function snapshot(sequence: number, overrides: Partial<PlayerStateSnapshot> = {}): PlayerStateSnapshot {
  return { ...createEmptySnapshot(), sequence, ...overrides };
}

describe('升级 REQ-6 - 迷你窗状态镜像', () => {
  it('初始快照为空且 sequence=0', () => {
    const state = createEmptySnapshot();
    expect(state.current).toBeNull();
    expect(state.playing).toBe(false);
    expect(state.sequence).toBe(0);
    expect(state.equalizerPreset).toBe('off');
  });

  it('仅接受严格递增的 sequence，丢弃乱序/重复旧快照', () => {
    expect(isNewerSnapshot(snapshot(1), null)).toBe(true);
    expect(isNewerSnapshot(snapshot(2), snapshot(1))).toBe(true);
    expect(isNewerSnapshot(snapshot(1), snapshot(2))).toBe(false);
    expect(isNewerSnapshot(snapshot(2), snapshot(2))).toBe(false);
  });

  it('非进度字段变化立即推送；纯进度变化 100ms 节流', () => {
    const first = snapshot(1, { playing: false, progress: 0 });
    expect(shouldPushSnapshot(snapshot(2, { playing: true, progress: 0 }), first, 1_000, 0)).toBe(true);
    expect(sameVisibleStateExceptProgress(first, snapshot(2, { progress: 1 }))).toBe(true);
    expect(shouldPushSnapshot(snapshot(2, { progress: 1 }), first, 1_050, 1_000)).toBe(false);
    expect(shouldPushSnapshot(snapshot(3, { progress: 2 }), first, 1_150, 1_000)).toBe(true);
  });

  it('音量/静音/模式/音效变化均视为非进度变化', () => {
    const base = snapshot(1);
    expect(sameVisibleStateExceptProgress(base, snapshot(2, { volume: 80 }))).toBe(false);
    expect(sameVisibleStateExceptProgress(base, snapshot(2, { muted: true }))).toBe(false);
    expect(sameVisibleStateExceptProgress(base, snapshot(2, { mode: 'random' }))).toBe(false);
    expect(sameVisibleStateExceptProgress(base, snapshot(2, { equalizerPreset: 'rock' }))).toBe(false);
  });
});
