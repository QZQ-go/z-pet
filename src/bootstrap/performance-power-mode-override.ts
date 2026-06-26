import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../pet-app/runtime-environment";
import type { PetPerformancePowerMode } from "../runtime/pet-performance-profile";

export function sanitizePerformancePowerModeOverride(
	value: unknown,
): PetPerformancePowerMode | undefined {
	return value === "low-power" ? "low-power" : undefined;
}

export async function readPerformancePowerModeOverride(): Promise<
	PetPerformancePowerMode | undefined
> {
	if (!isTauriRuntime()) {
		return undefined;
	}

	try {
		return sanitizePerformancePowerModeOverride(
			await invoke("read_performance_power_mode_override"),
		);
	} catch {
		return undefined;
	}
}
