/// <reference types="vitest/config" />
import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

const rootDir = __dirname;

export default defineConfig({
  main: {
    // music-metadata@9 及其依赖（strtok3/token-types/file-type）均为 ESM-only。
    // 若被 externalize，主进程 CJS 产物会生成 require("music-metadata")，启动时抛 ERR_REQUIRE_ESM。
    // 通过 exclude 让其进入 bundle，由 Rollup 转译为 CJS，彻底消除运行时对 ESM 的外部 require。
    plugins: [externalizeDepsPlugin({ exclude: ['music-metadata'] })],
    build: {
      rollupOptions: {
        input: { index: resolve(rootDir, 'src/main/index.ts') },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(rootDir, 'src/preload/index.ts') },
      },
    },
  },
  renderer: {
    // index.html 位于项目根目录，渲染进程直接以项目根为 Vite root
    root: rootDir,
    plugins: [react()],
    resolve: {
      alias: {
        '@': resolve(rootDir, 'src/renderer/src'),
        '@shared': resolve(rootDir, 'src/shared'),
      },
    },
    build: {
      rollupOptions: {
        input: { index: resolve(rootDir, 'index.html') },
      },
    },
    test: {
      environment: 'node',
      include: ['src/renderer/src/__tests__/**/*.test.ts'],
      globals: true,
    },
  },
});
