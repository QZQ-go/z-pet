import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import {
	createOpenedPetSuitePackageReviewFromArchive,
	type PetSuitePackageOpenForReviewResult,
	type PetSuitePackageImportContext,
} from "../console/suite-package-actions";
import type { HatchTauriTaskInvoker } from "./hatch-tauri-task-runner";

export const HATCH_TAURI_OPEN_PACKAGE_COMMAND = "hatch_task_open_package";

interface HatchTaskPackageArchivePayload {
	packageId: string;
	bytes: Uint8Array;
}

export async function openHatchTaskPackageForReview({
	invoke = (command, args) => tauriInvoke(command, args),
	taskId,
	context,
}: {
	invoke?: HatchTauriTaskInvoker;
	taskId: string;
	context?: Pick<PetSuitePackageImportContext, "requiredAppearanceSlots">;
}): Promise<PetSuitePackageOpenForReviewResult> {
	const payload = parseHatchTaskPackageArchivePayload(
		await invoke(HATCH_TAURI_OPEN_PACKAGE_COMMAND, { taskId }),
	);
	if (!payload) {
		return { status: "failed", reason: "open-failed" };
	}

	return createOpenedPetSuitePackageReviewFromArchive(payload, context);
}

function parseHatchTaskPackageArchivePayload(
	value: unknown,
): HatchTaskPackageArchivePayload | null {
	if (!value || typeof value !== "object") {
		return null;
	}

	const packageId = (value as { packageId?: unknown }).packageId;
	if (typeof packageId !== "string" || !packageId.startsWith("hatch-package-")) {
		return null;
	}

	const bytes = normalizePackageBytes((value as { bytes?: unknown }).bytes);
	if (!bytes || bytes.byteLength === 0) {
		return null;
	}

	return { packageId, bytes };
}

function normalizePackageBytes(value: unknown): Uint8Array | null {
	if (value instanceof Uint8Array) {
		return value;
	}
	if (value instanceof ArrayBuffer) {
		return new Uint8Array(value);
	}
	if (
		Array.isArray(value) &&
		value.every(
			(item) =>
				Number.isInteger(item) &&
				Number.isFinite(item) &&
				item >= 0 &&
				item <= 255,
		)
	) {
		return Uint8Array.from(value);
	}

	return null;
}
