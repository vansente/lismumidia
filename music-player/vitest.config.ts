import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

/** 单元测试独立配置：与主渲染构建共用别名，避免测试环境解析不到 @shared */
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@': resolve(__dirname, 'src/renderer/src'),
    },
  },
  test: {
    // Windows 上并行 worker 偶发临时目录 EPERM，测试量小，串行更稳定
    fileParallelism: false,
    environment: 'node',
    globals: true,
    include: ['src/renderer/src/__tests__/**/*.test.ts'],
  },
});
