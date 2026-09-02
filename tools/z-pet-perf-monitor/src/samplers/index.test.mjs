import { describe, expect, it } from "vitest";
import { listPerfMonitorSamplers } from "./index.mjs";

describe("performance sampler registry", () => {
	it("lists available GPU and frame statistics samplers", () => {
		expect(listPerfMonitorSamplers()).toEqual(expect.arrayContaining([
			expect.objectContaining({ id: "gpu-engine-windows", status: "available" }),
			expect.objectContaining({ id: "dcomp-frame-statistics", status: "available" }),
		]));
	});

	it("keeps a planned memory sampler extension point", () => {
		expect(listPerfMonitorSamplers()).toEqual(expect.arrayContaining([
			expect.objectContaining({ id: "memory-windows", status: "planned" }),
		]));
	});
});
