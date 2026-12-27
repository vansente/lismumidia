// @vitest-environment jsdom
/**
 * QA 独立回归（UPGRADE5 REQ-1 防假绿）：
 * 证明 MiniControlBar 的 16 根柱子**真的随各频段数据独立变化**，
 * 而不是只断言「16 个元素存在」。同时验证暂停归零、光点联动、pointer-events:none。
 */
import { createElement, type MutableRefObject } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerStateSnapshot } from '@shared/types/ipc';
import { createEmptySnapshot } from '@shared/utils/miniState';
import MiniControlBar from '../components/mini/MiniControlBar';

function stateWith(playing: boolean): PlayerStateSnapshot {
  return {
    ...createEmptySnapshot(),
    playing,
    current: {
      id: 'qa-spectrum', title: '频谱验证曲', artist: 'QA', album: '',
      duration: 100, source: 'local', filePath: 'D:\\q.mp3', addedAt: 1,
    },
  };
}

function installRaf(): { frames: FrameRequestCallback[]; last: () => FrameRequestCallback } {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  return { frames, last: () => frames[frames.length - 1] };
}

/** 取频谱容器下每根柱子的 DOM（每列 wrapper 的第一个子 div） */
function bars(container: HTMLElement): HTMLElement[] {
  const spectrum = container.querySelector('[data-spectrum="true"]') as HTMLElement;
  return Array.from(spectrum.children).map((col) => col.children[0] as HTMLElement);
}

/** 取每根柱底光点 DOM（每列 wrapper 的第二个子 div） */
function dots(container: HTMLElement): HTMLElement[] {
  const spectrum = container.querySelector('[data-spectrum="true"]') as HTMLElement;
  return Array.from(spectrum.children).map((col) => col.children[1] as HTMLElement);
}

describe('QA UPGRADE5 频谱柱防假绿：柱子随频段数据独立变化', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('16 根柱高严格跟随各自频段能量（非整体同步、非仅存在）', () => {
    const { last } = installRaf();
    // 每柱给一个严格递增且互不相同的能量，低/中/高频差异明显
    const levels = Array.from({ length: 16 }, (_, i) => i / 15);
    const spectrumRef: MutableRefObject<number[]> = { current: levels };
    const { container } = render(createElement(MiniControlBar, {
      state: stateWith(true), command: vi.fn(), close: vi.fn(), spectrumRef,
    }));

    expect(bars(container)).toHaveLength(16);
    // 驱动 rAF 渲染一帧
    last()(16);

    const heights = bars(container).map((bar) => parseFloat(bar.style.height));
    // height = 2 + level*40；逐柱断言数值，证明频段与柱高一一对应
    heights.forEach((h, i) => {
      expect(h).toBeCloseTo(2 + levels[i] * 40, 5);
    });
    // 高低频柱高必须不同——杜绝「整体同步缩放」的假绿
    expect(heights[0]).toBeLessThan(heights[8]);
    expect(heights[8]).toBeLessThan(heights[15]);
    expect(new Set(heights).size).toBe(16);
  });

  it('频段数据变化后同一批柱子节点高度更新（rAF 直改 DOM，非静态）', () => {
    const { last } = installRaf();
    const spectrumRef: MutableRefObject<number[]> = { current: Array(16).fill(0) };
    const { container } = render(createElement(MiniControlBar, {
      state: stateWith(true), command: vi.fn(), close: vi.fn(), spectrumRef,
    }));
    const barEls = bars(container);
    last()(16);
    expect(parseFloat(barEls[3].style.height)).toBeCloseTo(2, 5);

    // 只改第 3 段的能量，其余保持 0
    spectrumRef.current = Array(16).fill(0);
    spectrumRef.current[3] = 1;
    last()(32);
    expect(parseFloat(barEls[3].style.height)).toBeCloseTo(42, 5);
    expect(parseFloat(barEls[2].style.height)).toBeCloseTo(2, 5);
    expect(parseFloat(barEls[4].style.height)).toBeCloseTo(2, 5);
  });

  it('光点透明度随同段能量变化；暂停时柱与光点全部归零', () => {
    const { last } = installRaf();
    const spectrumRef: MutableRefObject<number[]> = { current: Array(16).fill(0.8) };
    const { container, rerender } = render(createElement(MiniControlBar, {
      state: stateWith(true), command: vi.fn(), close: vi.fn(), spectrumRef,
    }));
    last()(16);
    const dotEls = dots(container);
    expect(parseFloat(dotEls[5].style.opacity)).toBeCloseTo(0.15 + 0.8 * 0.85, 5);

    rerender(createElement(MiniControlBar, {
      state: stateWith(false), command: vi.fn(), close: vi.fn(), spectrumRef,
    }));
    last()(32);
    bars(container).forEach((bar) => expect(parseFloat(bar.style.height)).toBeCloseTo(2, 5));
    dots(container).forEach((dot) => expect(parseFloat(dot.style.opacity)).toBeCloseTo(0.15, 5));
  });

  it('频谱区与柱/光点均为 pointer-events:none，不遮挡交互', () => {
    installRaf();
    const spectrumRef: MutableRefObject<number[]> = { current: Array(16).fill(0.5) };
    const { container } = render(createElement(MiniControlBar, {
      state: stateWith(true), command: vi.fn(), close: vi.fn(), spectrumRef,
    }));
    const spectrum = container.querySelector('[data-spectrum="true"]') as HTMLElement;
    expect(spectrum.className).toContain('pointer-events-none');
    bars(container).forEach((bar) => expect(bar.className).toContain('pointer-events-none'));
    dots(container).forEach((dot) => expect(dot.className).toContain('pointer-events-none'));
    // 控制键仍可点击查询到
    expect(container.querySelector('input[aria-label="播放进度"]')).toBeTruthy();
  });
});
