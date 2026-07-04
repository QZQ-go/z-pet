import { describe, expect, it } from "vitest";
import {
	buildMeasureArgs,
	buildValidationCases,
	calculateMeasureTimeoutMs,
	defaultOutputDir,
	findMatchingWindowProcess,
	parseArgs,
	renderRunPlan,
} from "./run-native-renderer-validation.mjs";

describe("native renderer validation runner", () => {
	it("builds the short native smoke plan by default", () => {
		const options = parseArgs([]);
		const cases = buildValidationCases(options);

		expect(options.matrix).toBe("smoke");
		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-dev-smoke",
			rendererBackend: "windows-native-layered",
			durationSeconds: 10,
			repeatRuns: 2,
			windowSize: "native-surface-640",
			expectedWindowTitle: "z-pet native pet surface spike",
			env: {
				VITE_ZPET_NATIVE_SURFACE_SPIKE: "idle",
				VITE_ZPET_NATIVE_SURFACE_FPS: "30",
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
			},
		});
	});

	it("builds the formal idle dev matrix with overrideable sample settings", () => {
		const options = parseArgs([
			"--matrix",
			"idle-dev",
			"--duration-seconds",
			"45",
			"--repeat-runs",
			"4",
			"--repeat-gap-seconds",
			"7",
		]);
		const cases = buildValidationCases(options);

		expect(cases.map((validationCase) => validationCase.id)).toEqual([
			"webview-default-dev",
			"native-30fps-320-dev",
			"native-30fps-640-dev",
		]);
		expect(cases.every((validationCase) => validationCase.durationSeconds === 45)).toBe(true);
		expect(cases.every((validationCase) => validationCase.repeatRuns === 4)).toBe(true);
		expect(cases.every((validationCase) => validationCase.repeatGapSeconds === 7)).toBe(true);
		expect(cases[0].env).toEqual({});
		expect(cases[1].env.VITE_ZPET_NATIVE_SURFACE_SIZE).toBe("320");
		expect(cases[2].env.VITE_ZPET_NATIVE_SURFACE_SIZE).toBe("640");
		expect(cases.every((validationCase) => validationCase.tauriDevArgs.length === 0)).toBe(true);
	});

	it("builds the release-profile dev idle matrix", () => {
		const options = parseArgs(["--matrix", "idle-release-dev"]);
		const cases = buildValidationCases(options);
		const plan = renderRunPlan({
			cases,
			outputDir: "C:/repo/local/performance/visible-pet/native-renderer-validation/release",
		});

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-release-dev",
			rendererBackend: "windows-native-layered",
			mode: "release-profile-dev",
			windowSize: "native-surface-640",
			idleExperiment: "native-30fps-640-release-profile",
			tauriDevArgs: ["--release"],
			env: {
				VITE_ZPET_NATIVE_SURFACE_SIZE: "640",
			},
		});
		expect(plan).toContain("Tauri dev args: --release");
	});

	it("builds the packaged smoke matrix with explicit app exe metadata", () => {
		const options = parseArgs([
			"--matrix",
			"packaged-smoke",
			"--app-exe",
			"C:/Program Files/z-pet/z-pet.exe",
		]);
		const cases = buildValidationCases(options);
		const plan = renderRunPlan({
			cases,
			outputDir: "C:/repo/local/performance/visible-pet/native-renderer-validation/packaged",
			scriptCommit: "abc1234",
			runtimeCommit: "abc1234",
			appVersion: "0.1.0",
		});

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-packaged-smoke",
			rendererBackend: "windows-native-layered",
			mode: "production",
			launchKind: "packaged-app",
			windowSize: "packaged-native-surface",
			idleExperiment: "packaged-explicit-renderer-preference",
			tauriDevArgs: [],
			env: {},
		});
		expect(cases[0].appExe).toMatch(/z-pet\.exe$/);
		expect(plan).toContain("Script commit: abc1234");
		expect(plan).toContain("Runtime commit: abc1234");
		expect(plan).toContain("App version: 0.1.0");
		expect(plan).toContain("Launch kind: packaged-app");
		expect(plan).toContain("Run mode: production");
		expect(plan).toContain("Expected process path:");
		expect(plan).toContain("--mode production");
		expect(plan).toContain("--idle-experiment packaged-explicit-renderer-preference");
	});

	it("filters a matrix by repeatable case ids", () => {
		const options = parseArgs([
			"--matrix",
			"idle-dev",
			"--case-id",
			"native-30fps-320-dev",
			"--case-id",
			"native-30fps-640-dev",
		]);
		const cases = buildValidationCases(options);

		expect(cases.map((validationCase) => validationCase.id)).toEqual([
			"native-30fps-320-dev",
			"native-30fps-640-dev",
		]);
	});

	it("rejects unknown case ids for the selected matrix", () => {
		const options = parseArgs([
			"--matrix",
			"idle-dev",
			"--case-id",
			"native-30fps-640-action-soak-dev",
		]);

		expect(() => buildValidationCases(options)).toThrow(
			"Unknown --case-id for idle-dev: native-30fps-640-action-soak-dev",
		);
	});

	it("builds the action-switch matrix with the dev validation sequence enabled", () => {
		const options = parseArgs(["--matrix", "action-switch-dev"]);
		const cases = buildValidationCases(options);

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-action-switch-dev",
			scenario: "action",
			rendererBackend: "windows-native-layered",
			startupSettleSeconds: 1,
			env: {
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-once-loop-idle",
			},
		});
		expect(buildMeasureArgs(cases[0], "local/action.md")).toEqual(
			expect.arrayContaining(["--scenario", "action"]),
		);
	});

	it("builds the repeated action-switch soak matrix", () => {
		const options = parseArgs(["--matrix", "action-soak-dev"]);
		const cases = buildValidationCases(options);

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-action-soak-dev",
			scenario: "action",
			rendererBackend: "windows-native-layered",
			durationSeconds: 90,
			repeatRuns: 3,
			repeatGapSeconds: 5,
			startupSettleSeconds: 1,
			env: {
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-once-loop-idle-repeat",
			},
		});
		expect(buildMeasureArgs(cases[0], "local/action-soak.md")).toEqual(
			expect.arrayContaining([
				"--scenario",
				"action",
				"--duration-seconds",
				"90",
				"--repeat-runs",
				"3",
			]),
		);
	});

	it("builds the flip parity dev matrix with working handoff validation", () => {
		const options = parseArgs(["--matrix", "flip-parity-dev"]);
		const cases = buildValidationCases(options);

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-flip-parity-dev",
			scenario: "action",
			rendererBackend: "windows-native-layered",
			mode: "dev",
			startupSettleSeconds: 1,
			env: {
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-working-idle-once-loop-idle",
			},
		});
		expect(buildMeasureArgs(cases[0], "local/flip.md")).toEqual(
			expect.arrayContaining(["--scenario", "action"]),
		);
	});

	it("builds the release-profile flip parity dev matrix", () => {
		const options = parseArgs(["--matrix", "flip-parity-release-dev"]);
		const cases = buildValidationCases(options);
		const plan = renderRunPlan({
			cases,
			outputDir: "C:/repo/local/performance/visible-pet/native-renderer-validation/flip-release",
		});

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-flip-parity-release-dev",
			scenario: "action",
			rendererBackend: "windows-native-layered",
			mode: "release-profile-dev",
			tauriDevArgs: ["--release"],
			env: {
				VITE_ZPET_NATIVE_RENDERER_VALIDATION_SEQUENCE:
					"idle-working-idle-once-loop-idle",
			},
		});
		expect(plan).toContain("Tauri dev args: --release");
		expect(plan).toContain("idle-working-idle-once-loop-idle");
	});

	it("builds the packaged manual flip parity smoke matrix", () => {
		const options = parseArgs([
			"--matrix",
			"flip-parity-packaged-smoke",
			"--app-exe",
			"C:/Program Files/z-pet/z-pet.exe",
		]);
		const cases = buildValidationCases(options);
		const plan = renderRunPlan({
			cases,
			outputDir: "C:/repo/local/performance/visible-pet/native-renderer-validation/flip-packaged",
		});

		expect(cases).toHaveLength(1);
		expect(cases[0]).toMatchObject({
			id: "native-30fps-640-flip-parity-packaged-smoke",
			scenario: "action",
			rendererBackend: "windows-native-layered",
			mode: "production",
			launchKind: "packaged-app",
			env: {},
			repeatRuns: 1,
			repeatGapSeconds: 0,
		});
		expect(cases[0].appExe).toMatch(/z-pet\.exe$/);
		expect(plan).toContain("Launch kind: packaged-app");
		expect(plan).toContain("manual flip parity smoke");
		expect(plan).toContain("--mode production");
	});

	it("renders the npm measurement command in the run plan", () => {
		const options = parseArgs(["--matrix", "smoke", "--pet-scale", "0.9"]);
		const cases = buildValidationCases(options);
		const outputDir = "C:/repo/local/performance/visible-pet/native-renderer-validation/run";
		const plan = renderRunPlan({ cases, outputDir });

		expect(plan).toContain("# Native Renderer Validation Run Plan");
		expect(plan).toContain("VITE_ZPET_NATIVE_SURFACE_SPIKE=idle");
		expect(plan).toContain("--renderer-backend windows-native-layered");
		expect(plan).toContain("--pet-scale 0.9");
		expect(plan).toContain("native-30fps-640-dev-smoke.md");
	});

	it("passes through measurement metadata and output path", () => {
		const validationCase = buildValidationCases(parseArgs([]))[0];
		const args = buildMeasureArgs(validationCase, "local/report.md");

		expect(args).toContain("ops:measure-visible-pet-performance");
		expect(args).toContain("--renderer-backend");
		expect(args).toContain("windows-native-layered");
		expect(args).toContain("--output");
		expect(args).toContain("local/report.md");
	});

	it("budgets measurement timeout for repeated Windows counter collection", () => {
		const validationCase = buildValidationCases(parseArgs([
			"--matrix",
			"idle-dev",
			"--case-id",
			"native-30fps-320-dev",
		]))[0];

		expect(calculateMeasureTimeoutMs(validationCase)).toBe(
			((30 + 30 * 3 + 180) * 3 + 5 * 2 + 180) * 1000,
		);
	});

	it("matches native windows discovered outside MainWindowTitle", () => {
		expect(
			findMatchingWindowProcess(
				[
					{ Id: 1, MainWindowTitle: "", Windows: null },
					{
						Id: 2,
						MainWindowTitle: "",
						Windows: [
							{ Title: "z-pet native pet surface spike", Visible: true },
						],
					},
				],
				"native pet surface",
			),
		).toMatchObject({ Id: 2 });
	});

	it("rejects unsupported matrices", () => {
		expect(() => parseArgs(["--matrix", "release-ish"])).toThrow(
			"Unsupported --matrix: release-ish",
		);
	});

	it("requires app exe only for packaged matrices", () => {
		expect(() => parseArgs(["--matrix", "packaged-smoke"])).toThrow(
			"--app-exe is required for --matrix packaged-smoke",
		);
		expect(() =>
			parseArgs([
				"--matrix",
				"idle-dev",
				"--app-exe",
				"C:/Program Files/z-pet/z-pet.exe",
			]),
		).toThrow("--app-exe is only supported for packaged validation matrices");
	});

	it("creates a local performance output directory by default", () => {
		const outputDir = defaultOutputDir("C:/repo", "smoke");

		expect(outputDir.replaceAll("\\", "/")).toContain(
			"C:/repo/local/performance/visible-pet/native-renderer-validation",
		);
		expect(outputDir).toContain("smoke");
	});
});
