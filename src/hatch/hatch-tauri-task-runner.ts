import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import {
	parseHatchGenerationTaskSnapshot,
	type HatchGenerationTaskRunner,
	type HatchGenerationTaskRunnerResult,
	type HatchGenerationTaskRequest,
	type HatchGenerationTaskSnapshot,
} from "./hatch-generation-task";

export const HATCH_TAURI_CREATE_COMMAND = "hatch_task_create";
export const HATCH_TAURI_GET_STATUS_COMMAND = "hatch_task_get_status";
export const HATCH_TAURI_CLEANUP_COMMAND = "hatch_task_cleanup";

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
		async getTaskStatus(statusInput) {
			return loadHatchTaskStatus({
				invoke,
				runDir: statusInput.runDir,
				taskId: statusInput.taskId,
				packageOutput: statusInput.packageOutput,
			});
		},
		async cancelTask() {
			throw new Error("Hatch task cancellation is not connected yet");
		},
		async retryTask() {
			throw new Error("Hatch task retry is not connected yet");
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

export async function createHatchTask({
	invoke,
	request,
}: {
	invoke: HatchTauriTaskInvoker;
	request: HatchGenerationTaskRequest;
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
