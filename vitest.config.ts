import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: ['.worktrees/**', 'local/**', ...configDefaults.exclude],
    setupFiles: ['./vitest.setup.ts'],
  },
});
