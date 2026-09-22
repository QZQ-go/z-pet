import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * ZP-2026-0067 静态边界检查：桌面消费者不得直接使用 Storage 版
 * `loadPetPreferences` / `savePetPreferences` 或 `PREFERENCES_KEY` 读写
 * legacy `z-pet:preferences`；读写必须经 repository / service。
 *
 * 白名单（任务文档「消费者清单与启用顺序」）：
 * - `src/state/` 下所有文件：codec、legacy adapter、browser sandbox、bootstrap 本体；
 * - 所有 `.test.ts`：codec 与迁移测试；
 * - `src/backup/` 下所有文件：Wave 4 备份适配时收敛（.zpetbackup 经 repository snapshot/CAS）；
 * - `src/bootstrap/console-smoke-fixtures.ts`：smoke 页面显式制造 legacy 候选种子；
 * - `src/console/test-helpers.ts`：测试共享 helper（仅测试引用）。
 */
const SRC_ROOT = join(__dirname, "..");
const ALLOWED_PATTERNS: Array<RegExp> = [
	/^state[\\/]/,
	/\.test\.ts$/,
	/^backup[\\/]/,
	/^bootstrap[\\/]console-smoke-fixtures\.ts$/,
	/^console[\\/]test-helpers\.ts$/,
];
const FORBIDDEN_IMPORT =
	/import\s*\{[^}]*\b(?:loadPetPreferences|savePetPreferences|PREFERENCES_KEY)\b[^}]*\}\s*from\s*["'][^"']*pet-preferences(?:-types)?["']/;

function* walkTsFiles(dir: string): Generator<string> {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			yield* walkTsFiles(fullPath);
			continue;
		}
		if (entry.isFile() && entry.name.endsWith(".ts")) {
			yield fullPath;
		}
	}
}

describe("preferences legacy boundary", () => {
	it("keeps desktop consumers off the legacy preferences storage API", () => {
		const violations: string[] = [];

		for (const file of walkTsFiles(SRC_ROOT)) {
			const relPath = relative(SRC_ROOT, file).split("\\").join("/");
			if (ALLOWED_PATTERNS.some((pattern) => pattern.test(relPath))) {
				continue;
			}

			const source = readFileSync(file, "utf8");
			if (FORBIDDEN_IMPORT.test(source)) {
				violations.push(relPath);
			}
		}

		expect(
			violations,
			"以下桌面消费者仍直接使用 legacy preferences storage API，请改为注入 repository/service：" +
				violations.join("、"),
		).toEqual([]);
	});
});
