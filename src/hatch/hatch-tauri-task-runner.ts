import { invokeTauriCommand as tauriInvoke } from "../shell/tauri-command-policy";
import {
	parseHatchGenerationTaskSnapshot,
	type HatchGenerationTaskRunner,
	type HatchGenerationTaskRunnerResult,
	type HatchGenerationTaskExecutionStage,
	type HatchGenerationTaskCreateRequest,
	type HatchGenerationTaskSnapshot,
} from "./hatch-generation-task";

export const HATCH_TAURI_CREATE_COMMAND = "hatch_task_create";
export const HATCH_TAURI_EXECUTE_COMMAND = "hatch_task_execute";
export const HATCH_TAURI_START_PIPELINE_COMMAND = "hatch_task_start_pipeline";
export const HATCH_TAURI_GET_STATUS_COMMAND = "hatch_task_get_status";
export const HATCH_TAURI_CLEANUP_COMMAND = "hatch_task_cleanup";
export const HATCH_TAURI_RETRY_COMMAND = "hatch_task_retry";
export const HATCH_TAURI_CANCEL_COMMAND = "hatch_task_cancel";

export type HatchTauriTaskInvoker = (
	command: string,
	args?: Record<string, unknown>,
) => Promise<unknown>;

export type CreateTauriHatchGenerationTaskRunnerInput = {
	invoke?: HatchTauriTaskInvoker;
};

export function createTauriHatchGenerationTaskRunner(
	input: CreateTauriHatchGenerationTaskRunnerInput = {},
): HatchGenerationTaskRunner {
	const invoke = input.invoke ?? ((command, args) => tauriInvoke(command, args));

	return {
		async createTask(request) {
			return createHatchTask({
				invoke,
				request,
			});
		},
		async executeTask(taskId, options) {
			return executeHatchTask({
				invoke,
				taskId,
				stage: options.stage,
			});
		},
		async startPipeline(taskId) {
			return startHatchTaskPipeline({ invoke, taskId });
		},
		async getTaskStatus(statusInput) {
			return loadHatchTaskStatus({
				invoke,
				runDir: statusInput.runDir,
				taskId: statusInput.taskId,
				packageOutput: statusInput.packageOutput,
			});
		},
		async cancelTask(taskId) {
			return cancelHatchTask({ invoke, taskId });
		},
		async retryTask(taskId, options) {
			return retryHatchTask({
				invoke,
				taskId,
				slotId: options?.slotId,
				retryKind: options?.retryKind,
			});
		},
		async cleanupTask(cleanupInput) {
			return cleanupHatchTask({
				invoke,
				runDir: cleanupInput.runDir,
				taskId: cleanupInput.taskId,
				packageOutput: cleanupInput.packageOutput,
			});
		},
	};
}

export async function startHatchTaskPipeline({
	invoke,
	taskId,
}: {
	invoke: HatchTauriTaskInvoker;
	taskId: string;
}): Promise<HatchGenerationTaskRunnerResult> {
	try {
		const result = await invoke(HATCH_TAURI_START_PIPELINE_COMMAND, { taskId });
		const parsed = parseHatchGenerationTaskSnapshot(result);
		if (parsed.status === "invalid") {
			return {
				status: "failed",
				reason: parsed.reason,
			};
		}

		return {
			status: "loaded",
			snapshot: parsed.snapshot,
		};
	} catch {
		return {
			status: "failed",
			reason: "native-command-failed",
		};
	}
}

export async function executeHatchTask({
	invoke,
	taskId,
	stage,
}: {
	invoke: HatchTauriTaskInvoker;
	taskId: string;
	stage: HatchGenerationTaskExecutionStage;
}): Promise<HatchGenerationTaskRunnerResult> {
	try {
		const result = await invoke(HATCH_TAURI_EXECUTE_COMMAND, { taskId, stage });
		const parsed = parseHatchGenerationTaskSnapshot(result);
		if (parsed.status === "invalid") {
			return {
				status: "failed",
				reason: parsed.reason,
			};
		}

		return {
			status: "loaded",
			snapshot: parsed.snapshot,
		};
	} catch {
		return {
			status: "failed",
			reason: "native-command-failed",
		};
	}
}

export async function retryHatchTask({
	invoke,
	taskId,
	slotId,
	retryKind,
	packageOutput,
}: {
	invoke: HatchTauriTaskInvoker;
	taskId: string;
	slotId?: string;
	retryKind?: "retry-slot" | "resume-submission" | "rerun-qa" | "repackage";
	packageOutput?: string;
}): Promise<HatchGenerationTaskSnapshot> {
	const resolvedRetryKind = retryKind ?? (slotId ? "retry-slot" : "rerun-qa");
	const result = await invoke(HATCH_TAURI_RETRY_COMMAND, {
		taskId,
		retryKind: resolvedRetryKind,
		...(slotId ? { slotId } : {}),
		...(packageOutput ? { packageOutput } : {}),
	});
	const parsed = parseHatchGenerationTaskSnapshot(result);
	if (parsed.status === "invalid") {
		throw new Error(`Hatch task retry returned an invalid snapshot: ${parsed.reason}`);
	}

	return parsed.snapshot;
}

export async function cancelHatchTask({
	invoke,
	taskId,
}: {
	invoke: HatchTauriTaskInvoker;
	taskId: string;
}): Promise<HatchGenerationTaskSnapshot> {
	const result = await invoke(HATCH_TAURI_CANCEL_COMMAND, { taskId });
	const parsed = parseHatchGenerationTaskSnapshot(result);
	if (parsed.status === "invalid") {
		throw new Error(`Hatch task cancellation returned an invalid snapshot: ${parsed.reason}`);
	}

	return parsed.snapshot;
}

export async function createHatchTask({
	invoke,
	request,
}: {
	invoke: HatchTauriTaskInvoker;
	request: HatchGenerationTaskCreateRequest;
}): Promise<HatchGenerationTaskSnapshot> {
	const result = await invoke(HATCH_TAURI_CREATE_COMMAND, { request });
	const parsed = parseHatchGenerationTaskSnapshot(result);
	if (parsed.status === "invalid") {
		throw new Error(`Hatch task creation returned an invalid snapshot: ${parsed.reason}`);
	}

	return parsed.snapshot;
}

export async function loadHatchTaskStatus({
	invoke,
	runDir,
	taskId,
	packageOutput,
}: {
	invoke: HatchTauriTaskInvoker;
	runDir?: string;
	taskId?: string;
	packageOutput?: string;
}): Promise<HatchGenerationTaskRunnerResult> {
	try {
		const result = await invoke(HATCH_TAURI_GET_STATUS_COMMAND, {
			...(runDir ? { runDir } : {}),
			...(taskId ? { taskId } : {}),
			...(packageOutput ? { packageOutput } : {}),
		});
		const parsed = parseHatchGenerationTaskSnapshot(result);
		if (parsed.status === "invalid") {
			return {
				status: "failed",
				reason: parsed.reason,
			};
		}

		return {
			status: "loaded",
			snapshot: parsed.snapshot,
		};
	} catch {
		return {
			status: "failed",
			reason: "native-command-failed",
		};
	}
}

export async function cleanupHatchTask({
	invoke,
	runDir,
	taskId,
	packageOutput,
}: {
	invoke: HatchTauriTaskInvoker;
	runDir?: string;
	taskId?: string;
	packageOutput?: string;
}): Promise<HatchGenerationTaskRunnerResult> {
	try {
		const result = await invoke(HATCH_TAURI_CLEANUP_COMMAND, {
			...(runDir ? { runDir } : {}),
			...(taskId ? { taskId } : {}),
			...(packageOutput ? { packageOutput } : {}),
		});
		const parsed = parseHatchGenerationTaskSnapshot(result);
		if (parsed.status === "invalid") {
			return {
				status: "failed",
				reason: parsed.reason,
			};
		}

		return {
			status: "loaded",
			snapshot: parsed.snapshot,
		};
	} catch {
		return {
			status: "failed",
			reason: "native-command-failed",
		};
	}
}

export function assertLoadedHatchTaskStatus(
	result: HatchGenerationTaskRunnerResult,
): HatchGenerationTaskSnapshot {
	if (result.status !== "loaded") {
		throw new Error(`Hatch task status was not loaded: ${result.reason}`);
	}

	return result.snapshot;
}
