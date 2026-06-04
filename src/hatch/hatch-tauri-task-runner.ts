import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import {
	parseHatchGenerationTaskSnapshot,
	type HatchGenerationTaskRunner,
	type HatchGenerationTaskRunnerResult,
	type HatchGenerationTaskSnapshot,
} from "./hatch-generation-task";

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
		async createTask() {
			throw new Error("Hatch task creation is not connected yet");
		},
		async getTaskStatus(statusInput) {
			return loadHatchTaskStatus({
				invoke,
				runDir: statusInput.runDir,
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
				packageOutput: cleanupInput.packageOutput,
			});
		},
	};
}

export async function loadHatchTaskStatus({
	invoke,
	runDir,
	packageOutput,
}: {
	invoke: HatchTauriTaskInvoker;
	runDir: string;
	packageOutput?: string;
}): Promise<HatchGenerationTaskRunnerResult> {
	try {
		const result = await invoke(HATCH_TAURI_GET_STATUS_COMMAND, {
			runDir,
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
	packageOutput,
}: {
	invoke: HatchTauriTaskInvoker;
	runDir: string;
	packageOutput?: string;
}): Promise<HatchGenerationTaskRunnerResult> {
	try {
		const result = await invoke(HATCH_TAURI_CLEANUP_COMMAND, {
			runDir,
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
