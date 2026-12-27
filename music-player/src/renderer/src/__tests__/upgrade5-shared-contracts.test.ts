// @vitest-environment jsdom
/**
 * UPGRADE5 T01 共享契约回归：16 段分桶纯函数 / IPC 载荷兼容 / 图标资源 / 主题默认。
 * 这些是 T02~T05 的公共底座，任何一处回退都会让频谱、托盘或淡蓝主题失效。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SPECTRUM_BAND_COUNT,
  SPECTRUM_FFT_SIZE,
  buildSpectrumBands,
  clampSpectrum,
  normalizeSpectrumPayload,
  shouldEmitLevel,
  spectrumBarColor,
} from '@shared/utils/audioLevel';
import { mergeSettingsWithDefaults } from '@shared/utils/settings';
import type { ElectronAPI } from '@shared/types/ipc';
import { api } from '../api';
import { defaultSettings } from '../utils/defaultSettings';

const root = resolve(__dirname, '../../../..');

describe('UPGRADE5 频谱纯函数：16 段对数分桶与载荷兼容', () => {
  it('分桶数量恒为 16，低频窄桶/高频宽桶各自独立跳动', () => {
    const bins = new Uint8Array(256);
    bins.fill(0);
    bins[1] = 255;
    bins[2] = 200;
    bins[200] = 120;
    const bands = buildSpectrumBands(bins);
    expect(SPECTRUM_BAND_COUNT).toBe(16);
    expect(SPECTRUM_FFT_SIZE).toBe(512);
    expect(bands).toHaveLength(16);
    expect(bands[0]).toBeGreaterThan(0);
    // 高频桶由 [181,256) 区间均值驱动（bin 200），不与低频桶同步
    expect(bands[15]).toBeGreaterThan(0);
    expect(bands[8]).toBe(0);
    expect(bands[0]).not.toBe(bands[15]);
  });

  it('增益后 clamp 到 0..1，满幅与空输入都安全', () => {
    const full = buildSpectrumBands(new Uint8Array(256).fill(255));
    expect(full).toHaveLength(16);
    for (const value of full) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(full.every((value) => value === 1)).toBe(true);
    expect(buildSpectrumBands(new Uint8Array(0))).toEqual(Array(16).fill(0));
    expect(buildSpectrumBands(new Uint8Array(128))).toHaveLength(16);
  });

  it('normalizeSpectrumPayload：旧单值均匀填充、数组截齐补零、异常全零', () => {
    expect(normalizeSpectrumPayload(0.5)).toEqual(Array(16).fill(0.5));
    expect(normalizeSpectrumPayload(2)).toEqual(Array(16).fill(1));
    expect(normalizeSpectrumPayload([0.1, 0.9])).toEqual([0.1, 0.9, ...Array(14).fill(0)]);
    expect(normalizeSpectrumPayload(Array(20).fill(0.3))).toEqual(Array(16).fill(0.3));
    expect(normalizeSpectrumPayload(null)).toEqual(Array(16).fill(0));
    expect(normalizeSpectrumPayload(NaN)).toEqual(Array(16).fill(0));
    expect(normalizeSpectrumPayload('bad')).toEqual(Array(16).fill(0));
    expect(clampSpectrum([-1, 5])).toEqual([0, 1, ...Array(14).fill(0)]);
  });

  it('柱色红→黄→绿，节流严格 30fps', () => {
    expect(spectrumBarColor(0)).toBe('hsl(0, 85%, 55%)');
    expect(spectrumBarColor(8)).toBe('hsl(64, 85%, 55%)'); // index 8/15 × 120° ≈ 64°（黄）
    expect(spectrumBarColor(15)).toBe('hsl(120, 85%, 55%)');
    expect(shouldEmitLevel(100, 0)).toBe(true);
    expect(shouldEmitLevel(100, 90)).toBe(false);
    expect(shouldEmitLevel(135, 100)).toBe(true);
  });
});

describe('UPGRADE5 IPC 桥兼容：缺方法/缺桥静默 noop', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('桥不可用时推送与订阅都不抛错', async () => {
    vi.stubGlobal('window', undefined);
    await expect(api.mini.pushAudioLevel(0.5)).resolves.toBeUndefined();
    const unsubscribe = api.on.miniAudioLevel(() => undefined);
    expect(typeof unsubscribe).toBe('function');
    expect(() => unsubscribe()).not.toThrow();
  });

  it('旧测试替身缺少 pushAudioLevel/miniAudioLevel 时静默 noop', async () => {
    vi.stubGlobal('window', { electronAPI: { mini: {}, on: {} } });
    await expect(api.mini.pushAudioLevel(0.5)).resolves.toBeUndefined();
    const unsubscribe = api.on.miniAudioLevel(() => undefined);
    expect(typeof unsubscribe).toBe('function');
  });

  it('新契约数组载荷原样透传', async () => {
    const push = vi.fn().mockResolvedValue({ code: 0, data: undefined });
    vi.stubGlobal('window', { electronAPI: { mini: { pushAudioLevel: push }, on: {} } });
    const bands = Array(16).fill(0.25);
    await api.mini.pushAudioLevel(bands);
    expect(push).toHaveBeenCalledWith(bands);
    expect((window as unknown as { electronAPI: ElectronAPI }).electronAPI).toBeTruthy();
  });
});

describe('UPGRADE5 托盘图标资源合法', () => {
  it('ICO 头合法且含 16/24/32/48/64/128/256 七个尺寸', () => {
    const bytes = readFileSync(resolve(root, 'build/icon.ico'));
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0, 0, 1, 0]);
    expect(bytes[4] | (bytes[5] << 8)).toBe(7);
    const sizes = [0, 1, 2, 3, 4, 5, 6].map((index) => bytes[6 + index * 16]);
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 0]); // 0 表示 256
    expect(bytes[12] | (bytes[13] << 8)).toBe(32); // 32bpp
    expect(bytes.length).toBeGreaterThan(1000);
  });
});

describe('UPGRADE5 默认主题与主题合并', () => {
  it('渲染层与主进程默认主题均为 lightblue', () => {
    expect(defaultSettings().theme).toBe('lightblue');
    const service = readFileSync(resolve(root, 'src/main/services/SettingsService.ts'), 'utf8');
    expect(service).toContain("theme: 'lightblue'");
  });

  it('老配置保留原主题，非法主题回退默认值 lightblue', () => {
    const merged = mergeSettingsWithDefaults(defaultSettings(), { theme: 'ocean' } as never);
    expect(merged.theme).toBe('ocean');
    const invalid = mergeSettingsWithDefaults(defaultSettings(), { theme: 'bogus' } as never);
    expect(invalid.theme).toBe('lightblue');
  });
});
