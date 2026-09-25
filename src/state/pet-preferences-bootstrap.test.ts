import { describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

import { bootstrapPetPreferences } from "./pet-preferences-bootstrap";
import { countInlineImages } from "./pet-preferences-inline-image-migration";
import { createDefaultPetPreferences } from "./pet-preferences-defaults";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetPreferencesRepository, PreferencesSnapshot } from "./pet-preferences-repository";

function createReadyRepository(snapshot: PreferencesSnapshot): PetPreferencesRepository {
	return {
		kind: "test-fake",
		load: async () => ({ status: "ready", snapshot }),
		initializeDefault: async () => ({ status: "ready", snapshot }),
		commit: async () => ({ status: "committed", receipt: {
			operationId: "op-test",
			mutation: { kind: "app-field", fingerprint: "fnv1a64:0" },
			committedRevision: snapshot.revision,
			committedAt: "2026-09-25T00:00:00.000Z",
		}, snapshot }),
		loadAndSubscribe: async (listener) => ({
			status: "ready" as const,
			snapshot,
			unsubscribe: () => {
				listener({ revision: snapshot.revision });
			},
		}),
	};
}

describe("bootstrapPetPreferences reconciliation guard", () => {
	it("keeps mount ready when a reconciliation outcome has an unexpected shape", async () => {
		const defaultPreferences = createDefaultPetPreferences();
		expect(countInlineImages(defaultPreferences)).toBe(0);

		// 回归场景：native 返回 snake_case 字段（assetIds 缺失）时，
		// 单条 outcome 处理不得把整个 preferences bootstrap 拖挂。
		invokeMock.mockImplementation((command: string) => {
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([
					{ outcome: "stale-with-assets", transactionId: "txn-malformed" },
				]);
			}
			return Promise.resolve(undefined);
		});

		const onDiagnostic = vi.fn();
		const driver = {} as AppDataAssetStoreDriver;

		const bootstrap = await bootstrapPetPreferences({
			repository: createReadyRepository({ revision: 3, preferences: defaultPreferences }),
			assetStoreDriver: driver,
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("ready");
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			category: "preferences-repository",
			message: "preferences imports reconciliation outcome handling failed",
		}));
	});

	it("still finishes well-formed stale transactions with empty asset lists", async () => {
		const defaultPreferences = createDefaultPetPreferences();
		const finishCalls: string[] = [];
		invokeMock.mockImplementation((command: string, payload?: { transactionId?: string }) => {
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([
					{ outcome: "stale-with-assets", transactionId: "txn-ok", assetIds: [] },
				]);
			}
			if (command === "preferences_imports_finish") {
				finishCalls.push(payload?.transactionId ?? "");
				return Promise.resolve(undefined);
			}
			return Promise.resolve(undefined);
		});

		const bootstrap = await bootstrapPetPreferences({
			repository: createReadyRepository({ revision: 3, preferences: defaultPreferences }),
			assetStoreDriver: {} as AppDataAssetStoreDriver,
		});

		expect(bootstrap.status).toBe("ready");
		expect(finishCalls).toEqual(["txn-ok"]);
	});
});
