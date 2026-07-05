import { describe, expect, it } from "vitest";
import {
	buildLaunchCommand,
	buildProfileCases,
	parseArgs,
	parseProcessDiscovery,
	parseTopSamples,
	renderMatrixReport,
	renderRunPlan,
	selectProfileProcesses,
	summarizeTopSamples,
} from "./run-mac-idle-profile-matrix.mjs";

describe("mac idle profile matrix runner", () => {
	it("builds the default three-case matrix", () => {
		const options = parseArgs([]);
		const cases = buildProfileCases(options);

		expect(cases.map((profileCase) => profileCase.id)).toEqual([
			"default-60fps",
			"low-power-30fps",
			"low-power-24fps",
		]);
		expect(cases[0].env).toEqual({});
		expect(cases[1].env).toEqual({
			Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE: "low-power",
		});
		expect(cases[2].env).toEqual({
			Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE: "low-power",
			VITE_ZPET_IDLE_EXPERIMENT: "continuous-24fps",
		});
	});

	it("filters selected case ids and rejects unknown ids", () => {
		const options = parseArgs([
			"--case-id",
			"low-power-30fps",
			"--case-id",
			"low-power-24fps",
		]);

		expect(buildProfileCases(options).map((profileCase) => profileCase.id)).toEqual([
			"low-power-30fps",
			"low-power-24fps",
		]);
		expect(() =>
			buildProfileCases(parseArgs(["--case-id", "mystery-profile"])),
		).toThrow("Unknown --case-id: mystery-profile");
	});

	it("renders launch commands with mac idle profile env", () => {
		const profileCase = buildProfileCases(parseArgs([
			"--case-id",
			"low-power-24fps",
		]))[0];

		expect(buildLaunchCommand(profileCase)).toBe(
			"Z_PET_PERFORMANCE_POWER_MODE_OVERRIDE=low-power VITE_ZPET_IDLE_EXPERIMENT=continuous-24fps npm run tauri dev",
		);
	});

	it("parses process discovery and selects new z-pet/WebKit processes", () => {
		const before = [
			{ pid: 10 },
			{ pid: 11 },
		];
		const after = parseProcessDiscovery(`  PID  PPID  %CPU %MEM    RSS STARTED                  COMMAND
  10     1   0.0  0.0   4600 Wed Jul  1 19:32:16 2026 /System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.GPU.xpc/Contents/MacOS/com.apple.WebKit.GPU
 100    90   8.2  0.7 118912 Sun Jul  5 16:44:34 2026 target/debug/z-pet
 101     1   2.5  0.6  99136 Sun Jul  5 16:44:36 2026 /System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.GPU.xpc/Contents/MacOS/com.apple.WebKit.GPU
 102     1   9.5  1.2 203104 Sun Jul  5 16:44:36 2026 /System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent
 103     1   0.0  0.2  39472 Sun Jul  5 16:44:36 2026 /System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.Networking.xpc/Contents/MacOS/com.apple.WebKit.Networking`);
		const selected = selectProfileProcesses(before, after, new Date("2026-07-05T08:44:33Z"));

		expect(selected.zPet?.pid).toBe(100);
		expect(selected.webKitGpu?.pid).toBe(101);
		expect(selected.webContent?.pid).toBe(102);
		expect(selected.webKitNetworking?.pid).toBe(103);
	});

	it("parses top output and drops the first warmup sample", () => {
		const samples = parseTopSamples(`PID    COMMAND          %CPU MEM   MEM   #TH STATE
100    z-pet            0.0  32M   32M   15  sleeping
102    com.apple.WebKit 0.0  200M  200M  11  sleeping
101    com.apple.WebKit 0.0  18M   18M   10  sleeping
100    z-pet            10.0 32M   32M   15  sleeping
102    com.apple.WebKit 12.0 220M  220M  11  sleeping
101    com.apple.WebKit 6.0  20M   20M   10  sleeping
100    z-pet            8.0  32M   32M   15/1 running
102    com.apple.WebKit 10.0 210M  210M  11  sleeping
101    com.apple.WebKit 4.0  19M   19M   10  sleeping`);
		const summary = summarizeTopSamples(samples, [100, 102, 101]);

		expect(summary.sampleCount).toBe(3);
		expect(summary.usedSampleCount).toBe(2);
		expect(summary.processSummaries.get(100)?.cpu.average).toBe(9);
		expect(summary.processSummaries.get(102)?.cpu.average).toBe(11);
		expect(summary.processSummaries.get(101)?.cpu.average).toBe(5);
		expect(summary.totalCpu.average).toBe(25);
	});

	it("renders a dry-run plan and summary table", () => {
		const options = parseArgs(["--dry-run", "--duration-seconds", "10"]);
		const cases = buildProfileCases(options);
		const plan = renderRunPlan({
			cases,
			outputDir: "/repo/local/performance/run",
			options,
		});

		expect(plan).toContain("# macOS Idle Profile Matrix Run Plan");
		expect(plan).toContain("low-power-24fps");
		expect(plan).toContain("VITE_ZPET_IDLE_EXPERIMENT=continuous-24fps");

		const report = renderMatrixReport({
			cases: [cases[0]],
			results: [
				{
					profileCase: cases[0],
					caseReportPath: "/repo/local/performance/run/default-60fps.md",
					selected: {
						zPet: { pid: 100 },
						webContent: { pid: 102 },
						webKitGpu: { pid: 101 },
						webKitNetworking: { pid: 103 },
					},
					summary: {
						processSummaries: new Map([
							[100, { cpu: { average: 8.3 } }],
							[102, { cpu: { average: 10.4 } }],
							[101, { cpu: { average: 6.2 } }],
							[103, { cpu: { average: 0 } }],
						]),
						totalCpu: { average: 24.9 },
					},
				},
			],
			repoRoot: "/repo",
			commit: "abc1234",
			outputDir: "/repo/local/performance/run",
			options,
		});

		expect(report).toContain("| default-60fps | 8.3 | 10.4 | 6.2 | 0 | 24.9 | default-60fps.md |");
	});
});
