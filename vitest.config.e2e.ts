import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    exclude: ['node_modules/**', 'dist/**'],
    // Mỗi file tạo schema riêng và chạy migration: cần nhiều thời gian hơn mặc định.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
