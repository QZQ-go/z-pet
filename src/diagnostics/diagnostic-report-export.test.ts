import { describe, expect, it, vi } from "vitest";

import {
	acknowledgePreviousRunNotice,
	buildSnapshotPreview,
	readPreviousRunNotice,
	saveDiagnosticReportFile,
} from "./diagnostic-report-export";
import type { NativeDiagnosticInvoke } from "./local-diagnostics";

class MemoryStorage implements Storage {
	private values = new Map<string, string>();

	get length(): number {
		return this.values.size;
	}

	clear(): void {
		this.values.clear();
	}

	getItem(key: string): string | null {
		return this.values.get(key) ?? null;
	}

	key(index: number): string | null {
		return [...this.values.keys()][index] ?? null;
	}

	removeItem(key: string): void {
		this.values.delete(key);
	}

	setItem(key: string, value: string): void {
		this.values.set(key, value);
	}
}

describe("diagnostic report export", () => {
	it("saves through the dialog and the native command", async () => {
		const invoke = vi.fn(async () => ({ saved: true, warning: null }));

		const result = await saveDiagnosticReportFile('{"kind":"z-pet-diagnostic-report"}', {
			saveDialog: async () => "/tmp/report.json",
			invoke: invoke as unknown as NativeDiagnosticInvoke,
		});

		expect(result).toEqual({ status: "saved", path: "/tmp/report.json" });
		expect(invoke).toHaveBeenCalledWith("diagnostics_save_report", {
			path: "/tmp/report.json",
			content: '{"kind":"z-pet-diagnostic-report"}',
		});
	});

	it("treats dialog cancel as a normal cancel without invoking save", async () => {
		const invoke = vi.fn(async () => ({ saved: true, warning: null }));

		const result = await saveDiagnosticReportFile("{}", {
			saveDialog: async () => null,
			invoke: invoke as unknown as NativeDiagnosticInvoke,
		});

		expect(result).toEqual({ status: "cancelled" });
		expect(invoke).not.toHaveBeenCalled();
	});

	it("reports failure with a machine-code reason and no fake success", async () => {
		const result = await saveDiagnosticReportFile("{}", {
			saveDialog: async () => "/tmp/report.json",
			invoke: (async () => ({ saved: false, warning: "save-rename-failed" })) as unknown as NativeDiagnosticInvoke,
		});

		expect(result).toEqual({ status: "failed", reason: "save-rename-failed" });
	});

	it("marks saving unavailable when the native dialog cannot open", async () => {
		const result = await saveDiagnosticReportFile("{}", {
			saveDialog: async () => {
				throw new Error("browser only");
			},
			invoke: (async () => {
				throw new Error("no native");
			}) as unknown as NativeDiagnosticInvoke,
		});

		expect(result).toEqual({ status: "failed", reason: "save-dialog-unavailable" });
	});

	it("builds a frozen snapshot preview from the serialized report", () => {
		const json = JSON.stringify({
			kind: "z-pet-diagnostic-report",
			schemaVersion: 2,
			generatedAt: "2026-11-03T00:00:00Z",
			coverage: {
				sources: [{ source: "renderer-recent-buffer", available: true, returnedCount: 3 }],
				omissions: [{ group: "events.native", droppedCount: 2, reason: "report-size-budget" }],
			},
			notes: ["n1"],
		});

		const preview = buildSnapshotPreview(json);

		expect(preview.schemaVersion).toBe(2);
		expect(preview.generatedAt).toBe("2026-11-03T00:00:00Z");
		expect(preview.sourceSummary).toEqual([
			{ source: "renderer-recent-buffer", available: true, returnedCount: 3, reason: undefined },
		]);
		expect(preview.omissionCount).toBe(1);
		expect(preview.noteCount).toBe(1);
	});

	it("deduplicates previous-run notices per run id", async () => {
		const storage = new MemoryStorage();
		const summaryInvoke = (async () => ({
			previousRun: {
				classification: "panic-evidence",
				runId: "run-prev-1",
				panicDigest: "index out of bounds",
			},
		})) as unknown as NativeDiagnosticInvoke;

		const first = await readPreviousRunNotice(summaryInvoke, storage);
		expect(first).toMatchObject({ classification: "panic-evidence", previousRunId: "run-prev-1" });

		acknowledgePreviousRunNotice(first!, storage);

		const second = await readPreviousRunNotice(summaryInvoke, storage);
		expect(second).toBeNull();

		// A new abnormal run surfaces again.
		const nextInvoke = (async () => ({
			previousRun: {
				classification: "unclean",
				runId: "run-prev-2",
				panicDigest: null,
			},
		})) as unknown as NativeDiagnosticInvoke;
		const third = await readPreviousRunNotice(nextInvoke, storage);
		expect(third).toMatchObject({ classification: "unclean", previousRunId: "run-prev-2" });
	});

	it("returns no notice for normal or first runs", async () => {
		const storage = new MemoryStorage();
		for (const previousRun of [
			{ classification: "normal", runId: "run-a", panicDigest: null },
			null,
			{ classification: "first-run", runId: null, panicDigest: null },
		]) {
			const invoke = (async () => ({ previousRun })) as unknown as NativeDiagnosticInvoke;
			expect(await readPreviousRunNotice(invoke, storage)).toBeNull();
		}
	});
});
