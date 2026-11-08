import { describe, expect, it } from "vitest";
import { resolveLocalMaxWorkers } from "../vitest.config";

// ZP-2026-0160：本地 10 worker 并发预算的解析契约。CI 与低核宿主的行为
// 由这里锁定，防止后续误把本地上限外溢成所有环境的固定值。
describe("resolveLocalMaxWorkers", () => {
	it("caps local workers at 10 on large hosts", () => {
		expect(resolveLocalMaxWorkers(false, 15)).toBe(10);
		expect(resolveLocalMaxWorkers(false, 12)).toBe(10);
		expect(resolveLocalMaxWorkers(false, 64)).toBe(10);
	});

	it("converges to available parallelism on smaller hosts", () => {
		expect(resolveLocalMaxWorkers(false, 8)).toBe(7);
		expect(resolveLocalMaxWorkers(false, 2)).toBe(1);
		expect(resolveLocalMaxWorkers(false, 1)).toBe(1);
	});

	it("keeps CI on the Vitest runner-aware default", () => {
		expect(resolveLocalMaxWorkers(true, 15)).toBeUndefined();
		expect(resolveLocalMaxWorkers(true, 4)).toBeUndefined();
	});
});
