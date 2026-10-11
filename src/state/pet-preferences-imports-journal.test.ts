import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

import {
	beginImportTransaction,
	finishImportTransaction,
	markImportAssetsInstalled,
	markImportPreferencesCommitted,
	reconcileImportTransactions,
} from "./pet-preferences-imports-journal";

describe("preferences imports journal commands", () => {
	beforeEach(() => {
		invokeMock.mockReset();
	});

	it("begins a transaction with the documented payload shape", async () => {
		invokeMock.mockResolvedValueOnce(undefined);

		await beginImportTransaction({
			transactionId: "backup-uuid-1",
			operationId: "import:backup-uuid-1",
			kind: "backup-restore",
			packageIds: ["pkg-1"],
		});

		expect(invokeMock).toHaveBeenCalledWith("preferences_imports_begin", {
			input: {
				transactionId: "backup-uuid-1",
				operationId: "import:backup-uuid-1",
				kind: "backup-restore",
				packageIds: ["pkg-1"],
			},
		});
	});

	it("defaults package ids to an empty list", async () => {
		invokeMock.mockResolvedValueOnce(undefined);

		await beginImportTransaction({
			transactionId: "legacy-inline-image-1",
			operationId: "import:legacy-inline-image-1",
			kind: "legacy-inline-image",
		});

		expect(invokeMock).toHaveBeenCalledWith("preferences_imports_begin", {
			input: expect.objectContaining({ packageIds: [] }),
		});
	});

	it("marks stages and finishes by transaction id", async () => {
		invokeMock.mockResolvedValue(undefined);

		await markImportAssetsInstalled("txn-1", ["user:imported/pkg/a"]);
		expect(invokeMock).toHaveBeenCalledWith("preferences_imports_mark_assets_installed", {
			transactionId: "txn-1",
			assetIds: ["user:imported/pkg/a"],
		});

		await markImportPreferencesCommitted("txn-1");
		expect(invokeMock).toHaveBeenCalledWith("preferences_imports_mark_preferences_committed", {
			transactionId: "txn-1",
		});

		await finishImportTransaction("txn-1");
		expect(invokeMock).toHaveBeenCalledWith("preferences_imports_finish", {
			transactionId: "txn-1",
		});
	});

	it("maps reconciliation outcomes from the native command", async () => {
		invokeMock.mockResolvedValueOnce([
			{ outcome: "committed", transactionId: "txn-a", operationId: "op-a" },
			{ outcome: "stale-with-assets", transactionId: "txn-b", assetIds: ["user:imported/x"] },
			{ outcome: "recovery-required", transactionId: "txn-c", reason: "assets-referenced-without-commit" },
		]);

		const outcomes = await reconcileImportTransactions();

		expect(outcomes).toEqual([
			{ outcome: "committed", transactionId: "txn-a", operationId: "op-a" },
			{ outcome: "stale-with-assets", transactionId: "txn-b", assetIds: ["user:imported/x"] },
			{ outcome: "recovery-required", transactionId: "txn-c", reason: "assets-referenced-without-commit" },
		]);
	});
});
