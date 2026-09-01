import { describe, expect, it } from "vitest";
import { parsePerfMonitorArgs } from "./args.mjs";

describe("z-pet perf monitor args", () => {
	it("uses CDP frame statistics defaults", () => {
		expect(parsePerfMonitorArgs(["framestats"])).toMatchObject({
			command: "framestats",
			cdpPort: 9223,
			targetUrl: "http://localhost:1420/",
			durationMs: 35_000,
			intervalMs: 100,
			snapshotCommand: "read_native_pet_dcomp_surface_spike_snapshot",
		});
	});

	it("parses custom frame statistics options and report passthrough", () => {
		const options = parsePerfMonitorArgs([
			"report",
			"--cdp-port", "9333",
			"--duration-ms", "5000",
			"--interval-ms", "50",
			"--gpu-output", "gpu.md",
			"--framestats-output", "frames.json",
			"--",
			"--scenario", "idle",
		]);

		expect(options).toMatchObject({
			command: "report",
			cdpPort: 9333,
			durationMs: 5000,
			intervalMs: 50,
			gpuOutput: "gpu.md",
			framestatsOutput: "frames.json",
			passthrough: ["--scenario", "idle"],
		});
	});

	it("rejects unknown options and invalid timing", () => {
		expect(() => parsePerfMonitorArgs(["framestats", "--wat"])).toThrow("Unknown option");
		expect(() => parsePerfMonitorArgs(["framestats", "--duration-ms", "0"])).toThrow("positive");
	});
});
