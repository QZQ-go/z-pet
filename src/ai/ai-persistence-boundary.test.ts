import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * ZP-2026-0084 静态边界检查：生产桌面路径不得隐式创建内存 / localStorage
 * AI 持久化实现。内存 credential store 与 storage-backed settings store 只允许出现在：
 * - `src/ai/` 本体（实现与统一 bootstrap：browser-local 是显式沙箱通道）；
 * - 测试（`.test.ts`）与浏览器 smoke fixture（`src/bootstrap/console-smoke-*`）。
 *
 * 生产 console / chat 消费者必须通过 `bootstrapAiPersistence` 或显式注入获得
 * store；degraded 时走只读失败表面，不允许“缺 store 就悄悄换内存实现”。
 */
const SRC_ROOT = join(__dirname, "..");
const ALLOWED_PATTERNS: Array<RegExp> = [
	/^ai\//,
	/\.test\.ts$/,
	/^bootstrap\/console-smoke-fixtures\.ts$/,
	/^bootstrap\/console-smoke-view\.ts$/,
];
const FORBIDDEN_MEMORY_IMPORT =
	/import\s*\{[^}]*\bcreateMemoryAiCredentialStore\b[^}]*\}\s*from\s*["'][^"']*ai-credential-store["']/;
const FORBIDDEN_STORAGE_STORE_IMPORT =
	/import\s*\{[^}]*\bcreateStorageAiSettingsStore\b[^}]*\}\s*from\s*["'][^"']*ai-settings-store["']/;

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

describe("AI persistence implicit fallback boundary", () => {
	it("keeps production consumers off implicit memory credential stores", () => {
		const violations: string[] = [];

		for (const file of walkTsFiles(SRC_ROOT)) {
			const relPath = relative(SRC_ROOT, file).split("\\").join("/");
			if (ALLOWED_PATTERNS.some((pattern) => pattern.test(relPath))) {
				continue;
			}

			const source = readFileSync(file, "utf8");
			if (FORBIDDEN_MEMORY_IMPORT.test(source)) {
				violations.push(relPath);
			}
		}

		expect(
			violations,
			"以下生产文件直接创建内存凭据 store；请改用 bootstrapAiPersistence / 显式注入（测试与浏览器 demo 走显式通道）：" +
				violations.join("、"),
		).toEqual([]);
	});

	it("keeps production consumers off implicit storage-backed AI settings stores", () => {
		const violations: string[] = [];

		for (const file of walkTsFiles(SRC_ROOT)) {
			const relPath = relative(SRC_ROOT, file).split("\\").join("/");
			if (ALLOWED_PATTERNS.some((pattern) => pattern.test(relPath))) {
				continue;
			}

			const source = readFileSync(file, "utf8");
			if (FORBIDDEN_STORAGE_STORE_IMPORT.test(source)) {
				violations.push(relPath);
			}
		}

		expect(
			violations,
			"以下生产文件直接创建 storage-backed AI 设置 store（localStorage fallback）；请改用 bootstrapAiPersistence / 显式注入：" +
				violations.join("、"),
		).toEqual([]);
	});
});
