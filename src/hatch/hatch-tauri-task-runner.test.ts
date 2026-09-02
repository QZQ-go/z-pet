import { describe, expect, it, vi } from "vitest";
import {
	HATCH_TAURI_CANCEL_COMMAND,
	HATCH_TAURI_CLEANUP_COMMAND,
	HATCH_TAURI_CREATE_COMMAND,
	HATCH_TAURI_EXECUTE_COMMAND,
	HATCH_TAURI_GET_STATUS_COMMAND,
	HATCH_TAURI_RETRY_COMMAND,
	HATCH_TAURI_START_PIPELINE_COMMAND,
	assertLoadedHatchTaskStatus,
	cancelHatchTask,
	cleanupHatchTask,
	createHatchTask,
	createTauriHatchGenerationTaskRunner,
	executeHatchTask,
	loadHatchTaskStatus,
	retryHatchTask,
	startHatchTaskPipeline,
	type HatchTauriTaskInvoker,
} from "./hatch-tauri-task-runner";

function createToolSnapshot(overrides: Record<string, unknown> = {}) {
	return {
		format: "z-pet-hatch-task-snapshot",
		version: 1,
		taskId: "hatch-abc123",
		status: "needs-review",
		phase: "package",
		profileId: "single-image-suite",
		petName: "Hatch 小Z",
		progress: {
			requiredCovered: 17,
			requiredTotal: 17,
			assetOk: 17,
			assetTotal: 18,
		},
		retryActions: [],
		artifact: {
			kind: "zpet-package",
			available: true,
			packageId: "hatch-package-abc123",
			hasPreview: true,
		},
		cleanup: {
			canCleanIntermediates: true,
			canDeleteTask: true,
			retention: "delete-transient-artifacts",
		},
		...overrides,
	};
}

describe("hatch tauri task runner", () => {
	it("creates a prepared hatch task through the native create command", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "queued",
				phase: "prepare",
				progress: {
					requiredCovered: 0,
					requiredTotal: 17,
					assetOk: 0,
					assetTotal: 18,
				},
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);
		const request = {
			profileId: "single-image-suite" as const,
			petName: "Hatch 小Z",
			description: "会提醒我休息",
			style: "Q版动漫",
		};

		const snapshot = await createHatchTask({ invoke, request });

		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CREATE_COMMAND, { request });
		expect(snapshot).toMatchObject({
			taskId: "hatch-abc123",
			status: "queued",
			progress: {
				stage: "prepare",
				completedSlots: 0,
				totalSlots: 17,
			},
			packageResult: undefined,
		});
	});

	it("wires createTask on the tauri runner", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "queued",
				phase: "prepare",
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const snapshot = await runner.createTask({
			profileId: "single-image-suite",
			petName: "Hatch 小Z",
		});

		expect(snapshot.status).toBe("queued");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CREATE_COMMAND, {
			request: {
				profileId: "single-image-suite",
				petName: "Hatch 小Z",
			},
		});
	});

	it("executes a hatch task stage through the native execute command", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "running",
				phase: "generate",
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);

		const result = await executeHatchTask({
			invoke,
			taskId: "hatch-abc123",
			stage: "generate",
		});

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_EXECUTE_COMMAND, {
			taskId: "hatch-abc123",
			stage: "generate",
		});
		expect(assertLoadedHatchTaskStatus(result)).toMatchObject({
			taskId: "hatch-abc123",
			status: "running",
			progress: {
				stage: "generate",
			},
		});
	});

	it("wires executeTask on the tauri runner", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "running",
				phase: "qa",
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const result = await runner.executeTask("hatch-abc123", { stage: "bgremove" });

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_EXECUTE_COMMAND, {
			taskId: "hatch-abc123",
			stage: "bgremove",
		});
	});

	it("starts a hatch pipeline through the native background command", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "running",
				phase: "generate",
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);

		const result = await startHatchTaskPipeline({
			invoke,
			taskId: "hatch-abc123",
		});

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_START_PIPELINE_COMMAND, {
			taskId: "hatch-abc123",
		});
		expect(assertLoadedHatchTaskStatus(result).status).toBe("running");
	});

	it("wires startPipeline on the tauri runner", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "running",
				phase: "generate",
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const result = await runner.startPipeline?.("hatch-abc123");

		expect(result?.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_START_PIPELINE_COMMAND, {
			taskId: "hatch-abc123",
		});
	});

	it("returns a low-detail failure when native execute rejects", async () => {
		const result = await executeHatchTask({
			invoke: async () => {
				throw new Error("tool stderr /Users/example/private/run");
			},
			taskId: "hatch-abc123",
			stage: "package",
		});

		expect(result).toEqual({
			status: "failed",
			reason: "native-command-failed",
		});
	});

	it("rejects invalid native create snapshots", async () => {
		await expect(
			createHatchTask({
				invoke: async () => createToolSnapshot({ version: 2 }),
				request: {
					profileId: "single-image-suite",
					petName: "Hatch 小Z",
				},
			}),
		).rejects.toThrow("version-unsupported");
	});

	it("retries a failed slot through the native retry command", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "queued",
				phase: "prepare",
				progress: {
					requiredCovered: 1,
					requiredTotal: 17,
					assetOk: 1,
					assetTotal: 18,
				},
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);

		const snapshot = await retryHatchTask({
			invoke,
			taskId: "hatch-abc123",
			slotId: "working",
		});

		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_RETRY_COMMAND, {
			taskId: "hatch-abc123",
			retryKind: "retry-slot",
			slotId: "working",
		});
		expect(snapshot.status).toBe("queued");
	});

	it("wires retryTask on the tauri runner", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "queued",
				phase: "prepare",
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const snapshot = await runner.retryTask("hatch-abc123", { slotId: "working" });

		expect(snapshot.status).toBe("queued");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_RETRY_COMMAND, {
			taskId: "hatch-abc123",
			retryKind: "retry-slot",
			slotId: "working",
		});
	});

	it("cancels a hatch task through the native cancel command", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "cancelled",
				phase: "cleanup",
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);

		const snapshot = await cancelHatchTask({
			invoke,
			taskId: "hatch-abc123",
		});

		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CANCEL_COMMAND, {
			taskId: "hatch-abc123",
		});
		expect(snapshot.status).toBe("cancelled");
	});

	it("wires cancelTask on the tauri runner", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "cancelled",
				phase: "cleanup",
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const snapshot = await runner.cancelTask("hatch-abc123");

		expect(snapshot.status).toBe("cancelled");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CANCEL_COMMAND, {
			taskId: "hatch-abc123",
		});
	});

	it("retries QA without exposing a renderer run path", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "running",
				phase: "package",
			}),
		);

		const snapshot = await retryHatchTask({
			invoke,
			taskId: "hatch-abc123",
			retryKind: "rerun-qa",
		});

		expect(snapshot.status).toBe("running");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_RETRY_COMMAND, {
			taskId: "hatch-abc123",
			retryKind: "rerun-qa",
		});
	});

	it("loads task status through the native status command and parses the app contract", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () => createToolSnapshot());

		const result = await loadHatchTaskStatus({
			invoke,
			runDir: "/tmp/hatch-run",
			packageOutput: "/tmp/hatch-run/output.zpet",
		});

		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_GET_STATUS_COMMAND, {
			runDir: "/tmp/hatch-run",
			packageOutput: "/tmp/hatch-run/output.zpet",
		});
		expect(result.status).toBe("loaded");
		expect(assertLoadedHatchTaskStatus(result)).toMatchObject({
			taskId: "hatch-abc123",
			status: "needs-review",
			request: {
				petName: "Hatch 小Z",
			},
			progress: {
				stage: "package",
				completedSlots: 17,
				totalSlots: 17,
			},
			packageResult: {
				kind: "zpet-package",
				packageId: "hatch-package-abc123",
				hasPreview: true,
			},
		});
	});

	it("omits packageOutput when no package artifact is known yet", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "queued",
				phase: "prepare",
				artifact: {
					kind: "zpet-package",
					available: false,
					hasPreview: false,
				},
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const result = await runner.getTaskStatus({ runDir: "/tmp/hatch-run" });

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_GET_STATUS_COMMAND, {
			runDir: "/tmp/hatch-run",
		});
	});

	it("loads task status by opaque task id without a renderer run path", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				status: "queued",
				phase: "prepare",
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const result = await runner.getTaskStatus({ taskId: "hatch-abc123" });

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_GET_STATUS_COMMAND, {
			taskId: "hatch-abc123",
		});
	});

	it("returns a failed result when native returns an unsupported snapshot", async () => {
		const result = await loadHatchTaskStatus({
			invoke: async () => createToolSnapshot({ version: 2 }),
			runDir: "/tmp/hatch-run",
		});

		expect(result).toEqual({
			status: "failed",
			reason: "version-unsupported",
		});
	});

	it("returns a low-detail failure when the native command rejects", async () => {
		const result = await loadHatchTaskStatus({
			invoke: async () => {
				throw new Error("Hatch task run directory must be absolute");
			},
			runDir: "relative-run",
		});

		expect(result).toEqual({
			status: "failed",
			reason: "native-command-failed",
		});
	});

	it("cleans hatch task intermediates through the native cleanup command", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				cleanup: {
					canCleanIntermediates: true,
					canDeleteTask: true,
					retention: "delete-transient-artifacts",
					status: "completed",
				},
				artifact: {
					kind: "zpet-package",
					available: true,
					hasPreview: false,
				},
			}),
		);

		const result = await cleanupHatchTask({
			invoke,
			runDir: "/tmp/hatch-run",
			packageOutput: "/tmp/hatch-run/output.zpet",
		});

		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CLEANUP_COMMAND, {
			runDir: "/tmp/hatch-run",
			packageOutput: "/tmp/hatch-run/output.zpet",
		});
		expect(result.status).toBe("loaded");
		expect(assertLoadedHatchTaskStatus(result)).toMatchObject({
			cleanup: {
				status: "completed",
				retention: "delete-transient-artifacts",
			},
			packageResult: {
				hasPreview: false,
			},
		});
	});

	it("wires cleanupTask on the tauri runner", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				cleanup: {
					status: "completed",
					retention: "delete-transient-artifacts",
				},
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const result = await runner.cleanupTask({ runDir: "/tmp/hatch-run" });

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CLEANUP_COMMAND, {
			runDir: "/tmp/hatch-run",
		});
	});

	it("cleans hatch task intermediates by opaque task id", async () => {
		const invoke = vi.fn<HatchTauriTaskInvoker>(async () =>
			createToolSnapshot({
				cleanup: {
					status: "completed",
					retention: "delete-transient-artifacts",
				},
			}),
		);
		const runner = createTauriHatchGenerationTaskRunner({ invoke });

		const result = await runner.cleanupTask({ taskId: "hatch-abc123" });

		expect(result.status).toBe("loaded");
		expect(invoke).toHaveBeenCalledWith(HATCH_TAURI_CLEANUP_COMMAND, {
			taskId: "hatch-abc123",
		});
	});
});
