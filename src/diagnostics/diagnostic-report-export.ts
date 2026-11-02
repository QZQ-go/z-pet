import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { save as saveFileDialog } from "@tauri-apps/plugin-dialog";

import type { NativeDiagnosticInvoke } from "./local-diagnostics";

export type SaveDiagnosticReportResult =
	| { status: "saved"; path: string }
	| { status: "cancelled" }
	| { status: "failed"; reason: string };

export interface SaveDiagnosticReportOptions {
	saveDialog?: (options: {
		defaultPath: string;
		filters: Array<{ name: string; extensions: string[] }>;
	}) => Promise<string | null>;
	invoke?: NativeDiagnosticInvoke;
}

/**
 * Save the already-assembled report JSON to a user-chosen `.json` file.
 * Cancelling the dialog is a normal cancel with no side effects; a failed
 * write keeps the report copyable and returns a machine-code reason
 * (ZP-2026-0162 §7.2).
 */
export async function saveDiagnosticReportFile(
	reportJson: string,
	{
		saveDialog = saveFileDialog,
		invoke = tauriInvoke,
	}: SaveDiagnosticReportOptions = {},
): Promise<SaveDiagnosticReportResult> {
	let path: string | null;
	try {
		path = await saveDialog({
			defaultPath: "z-pet-diagnostic-report.json",
			filters: [{ name: "JSON", extensions: ["json"] }],
		});
	} catch {
		// Browser-only or dialog unavailable: copying stays available, saving
		// is explicitly unavailable — never a fake success.
		return { status: "failed", reason: "save-dialog-unavailable" };
	}

	if (path === null) {
		return { status: "cancelled" };
	}

	try {
		const outcome = await invoke<{ saved: boolean; warning?: string | null }>(
			"diagnostics_save_report",
			{ path, content: reportJson },
		);
		if (outcome.saved) {
			return { status: "saved", path };
		}

		return {
			status: "failed",
			reason: outcome.warning ?? "save-failed",
		};
	} catch {
		return { status: "failed", reason: "save-native-unavailable" };
	}
}

/** Prepared snapshot for the shared confirmation panel: one frozen JSON
 *  document plus the low-sensitivity metadata the panel shows. Copy and
 *  save both consume this same snapshot; it is not silently refreshed. */
export interface DiagnosticReportSnapshotPreview {
	json: string;
	byteLength: number;
	generatedAt: string;
	schemaVersion: number;
	sourceSummary: Array<{
		source: string;
		available: boolean;
		returnedCount: number | null;
		reason?: string;
	}>;
	noteCount: number;
	omissionCount: number;
}

export function buildSnapshotPreview(
	json: string,
): DiagnosticReportSnapshotPreview {
	let parsed: {
		schemaVersion?: number;
		generatedAt?: string;
		coverage?: {
			sources?: Array<{
				source: string;
				available: boolean;
				returnedCount?: number;
				reason?: string;
			}>;
			omissions?: unknown[];
		};
		notes?: unknown[];
	} | null = null;

	try {
		parsed = JSON.parse(json);
	} catch {
		parsed = null;
	}

	return {
		json,
		byteLength: new TextEncoder().encode(json).length,
		generatedAt: parsed?.generatedAt ?? "",
		schemaVersion: parsed?.schemaVersion ?? 0,
		sourceSummary: (parsed?.coverage?.sources ?? []).map((source) => ({
			source: source.source,
			available: source.available,
			returnedCount: source.returnedCount ?? null,
			reason: source.reason,
		})),
		noteCount: parsed?.notes?.length ?? 0,
		omissionCount: parsed?.coverage?.omissions?.length ?? 0,
	};
}

export interface PreviousRunNotice {
	classification: "panic-evidence" | "unclean";
	previousRunId: string | null;
	panicDigest: string | null;
}

const PREVIOUS_RUN_NOTICE_STORAGE_KEY = "z-pet:diagnostics-previous-run-notice";

function readNoticedRunIds(storage: Storage | null): Set<string> {
	if (!storage) {
		return new Set();
	}

	try {
		const raw = storage.getItem(PREVIOUS_RUN_NOTICE_STORAGE_KEY);
		const parsed = raw ? (JSON.parse(raw) as unknown) : [];
		return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
	} catch {
		return new Set();
	}
}

function writeNoticedRunIds(storage: Storage | null, runIds: ReadonlySet<string>): void {
	if (!storage) {
		return;
	}

	try {
		storage.setItem(
			PREVIOUS_RUN_NOTICE_STORAGE_KEY,
			JSON.stringify([...runIds].slice(-20)),
		);
	} catch {
		// Best effort: deduplication only degrades for this window.
	}
}

/**
 * Non-blocking previous-run notice (§6.3): abnormal classifications surface
 * once per previous run id, deduplicated across windows and restarts.
 */
export async function readPreviousRunNotice(
	invoke: NativeDiagnosticInvoke = tauriInvoke,
	storage: Storage | null = resolveBrowserStorage(),
): Promise<PreviousRunNotice | null> {
	try {
		const summary = await invoke<{
			previousRun?: {
				classification?: string;
				runId?: string | null;
				panicDigest?: string | null;
			} | null;
		}>("diagnostics_get_runtime_summary");

		const previous = summary.previousRun;
		if (
			!previous ||
			(previous.classification !== "panic-evidence" &&
				previous.classification !== "unclean")
		) {
			return null;
		}

		const previousRunId = previous.runId ?? null;
		if (previousRunId && readNoticedRunIds(storage).has(previousRunId)) {
			return null;
		}

		return {
			classification: previous.classification,
			previousRunId,
			panicDigest: previous.panicDigest ?? null,
		};
	} catch {
		return null;
	}
}

/** Mark a notice as shown so it will not repeat for the same run. */
export function acknowledgePreviousRunNotice(
	notice: PreviousRunNotice,
	storage: Storage | null = resolveBrowserStorage(),
): void {
	if (!notice.previousRunId) {
		return;
	}

	const runIds = readNoticedRunIds(storage);
	runIds.add(notice.previousRunId);
	writeNoticedRunIds(storage, runIds);
}

function resolveBrowserStorage(): Storage | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}
