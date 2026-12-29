import { availableParallelism } from "node:os";
import { configDefaults, defineConfig } from "vitest/config";

// ZP-2026-0160：本地全测的 worker 并发预算。15 核开发机默认 forks 池会拿满
// 14 workers，与日常桌面交互争用 CPU；本地最多同时 10 个 worker，低核宿主仍
// 随可用并行能力收敛，不会超过 Vitest 自身默认。CI 环境保持 runner 感知默认，
// 不把本地预算外溢成固定值；手动 `npm test -- --maxWorkers=N` 始终可覆盖这里。
const LOCAL_MAX_WORKERS = 10;

export function resolveLocalMaxWorkers(
	isCi: boolean = Boolean(process.env.CI),
	parallelism: number = availableParallelism(),
): number | undefined {
	if (isCi) {
		return undefined;
	}

	return Math.min(LOCAL_MAX_WORKERS, Math.max(1, parallelism - 1));
}

const localMaxWorkers = resolveLocalMaxWorkers();

export default defineConfig({
  test: {
    exclude: ['.worktrees/**', 'local/**', ...configDefaults.exclude],
    setupFiles: ['./vitest.setup.ts', './src/asset-store/pet-clip-assets.test-setup.ts'],
    ...(localMaxWorkers ? { maxWorkers: localMaxWorkers } : {}),
  },
});
