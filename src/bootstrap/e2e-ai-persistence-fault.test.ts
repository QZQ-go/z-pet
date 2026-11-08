import { describe, expect, it, vi } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import {
	createFaultedAiPersistenceBootstrap,
	parseAiPersistenceE2eFault,
} from "./e2e-ai-persistence-fault";

function fakeStores() {
	return {
		settings: Promise.resolve(createMemoryAiSettingsStore()),
		credentials: Promise.resolve(createMemoryAiCredentialStore()),
	};
}

const TICK = 20;

describe("AI 持久化 E2E 故障参数", () => {
	it("空值表示无故障", () => {
		expect(parseAiPersistenceE2eFault(undefined)).toEqual({ kind: "none" });
		expect(parseAiPersistenceE2eFault("")).toEqual({ kind: "none" });
		expect(parseAiPersistenceE2eFault("   ")).toEqual({ kind: "none" });
	});

	it("解析挂起与延迟两种注入", () => {
		expect(parseAiPersistenceE2eFault("load-hang")).toEqual({ kind: "load-hang" });
		expect(parseAiPersistenceE2eFault("load-timeout:2200")).toEqual({ kind: "load-delay", delayMs: 2200 });
	});

	it("未知或越界参数必须报错，不能静默当成无注入", () => {
		for (const value of ["load-timeout", "load-timeout:0", "load-timeout:abc", "load-timeout:600000", "timeout", "load-timeout:2200x"]) {
			expect(() => parseAiPersistenceE2eFault(value), value).toThrow(/AI persistence fault/);
		}
	});
});

describe("AI 持久化故障注入 seam", () => {
	it("无注入时首个 attempt 直接 ready", async () => {
		const faulted = createFaultedAiPersistenceBootstrap({ kind: "none" }, {
			isTauri: () => true, createStores: fakeStores,
		});
		await expect(faulted.handle.whenSettled()).resolves.toMatchObject({ status: "ready" });
		expect(faulted.transitions).toEqual(["ready"]);
		expect(faulted.attempts()).toBe(1);
	});

	it("首个 attempt 延迟超过超时窗口：先 degraded(timeout)，晚到后 ready", async () => {
		const faulted = createFaultedAiPersistenceBootstrap({ kind: "load-delay", delayMs: TICK * 4 }, {
			isTauri: () => true, createStores: fakeStores, timeoutMs: TICK,
		});
		const settled = await faulted.handle.whenSettled();
		expect(settled).toMatchObject({ status: "degraded", reason: "timeout", origin: "app-local-data" });
		expect(faulted.transitions).toEqual(["degraded:timeout"]);

		const late = await faulted.handle.whenReady();
		expect(late.status).toBe("ready");
		expect(faulted.transitions).toEqual(["degraded:timeout", "ready"]);
		// 晚到结果是同一个 attempt 的产物，没有额外构造第二份 store。
		expect(faulted.attempts()).toBe(1);
		expect(faulted.readyOutcomes).toHaveLength(1);
	});

	it("挂起后 retry 恢复，晚到的旧 attempt 不覆盖已就绪实例", async () => {
		const faulted = createFaultedAiPersistenceBootstrap({ kind: "load-hang" }, {
			isTauri: () => true, createStores: fakeStores, timeoutMs: TICK,
		});
		await expect(faulted.handle.whenSettled()).resolves.toMatchObject({ status: "degraded", reason: "timeout" });

		faulted.handle.retry();
		const ready = await faulted.handle.whenReady();
		expect(faulted.transitions).toEqual(["degraded:timeout", "ready"]);
		expect(faulted.attempts()).toBe(2);

		// 故障恢复后底层最后才返回；它属于已过期的 attempt。
		faulted.releaseHangingLoad();
		await new Promise((resolve) => setTimeout(resolve, TICK * 2));
		expect(faulted.transitions).toEqual(["degraded:timeout", "ready"]);
		expect(faulted.readyOutcomes).toHaveLength(1);
		expect(faulted.handle.getOutcome()).toBe(ready);
		expect(faulted.attempts()).toBe(2);
	});

	it("retry 在故障未恢复时保持 degraded，不假装成功", async () => {
		const failing = vi.fn(() => ({ settings: Promise.reject(new Error("EACCES")), credentials: Promise.reject(new Error("EACCES")) }));
		const faulted = createFaultedAiPersistenceBootstrap({ kind: "none" }, { isTauri: () => true, createStores: failing });
		await expect(faulted.handle.whenSettled()).resolves.toMatchObject({ status: "degraded", reason: "load-failed" });
		faulted.handle.retry();
		await new Promise((resolve) => setTimeout(resolve, TICK));
		expect(faulted.handle.getOutcome()).toMatchObject({ status: "degraded", reason: "load-failed" });
		expect(faulted.transitions).toEqual(["degraded:load-failed"]);
		expect(faulted.attempts()).toBe(2);
	});
});
