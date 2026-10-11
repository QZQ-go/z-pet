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

describe("bootstrapPetPreferences installed asset registry refresh", () => {
	it("merges assets installed after the registry snapshot on every load", async () => {
		const defaultPreferences = createDefaultPetPreferences();
		expect(countInlineImages(defaultPreferences)).toBe(0);
		invokeMock.mockImplementation((command: string) => {
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([]);
			}
			return Promise.resolve(undefined);
		});

		// 模拟套组导入后磁盘 index 新增头像资产、而窗口 registry 快照缺失的场景：
		// wrapper 的读取路径必须先补齐 registry，再投影 asset ref。
		let indexJson = JSON.stringify({
			version: 1,
			assets: [
				{
					assetId: "user:imported/pkg-1/avatar",
					src: "asset://localhost/imported/pkg-1/avatar.png",
					mime: "image/png",
					size: 4,
					source: "imported",
					packageId: "pkg-1",
				},
			],
		});
		const registry: Record<string, { type: "user"; assetId: string; src: string; hitTestSrc: string }> = {};
		const refreshDriver = {
			readIndexJson: async () => indexJson,
			async resolveAssetFilePath(path: string) {
				return `/abs/${path}`;
			},
			assetPathToSrc: (path: string) => `asset://resolved${path}`,
		};

		const bootstrap = await bootstrapPetPreferences({
			repository: createReadyRepository({ revision: 1, preferences: defaultPreferences }),
			installedAssetRegistry: registry,
			assetStoreDriver: refreshDriver as unknown as AppDataAssetStoreDriver,
		});
		expect(bootstrap.status).toBe("ready");
		if (bootstrap.status !== "ready") return;

		expect(registry["user:imported/pkg-1/avatar"]?.src).toBe(
			"asset://resolved/abs/imported/pkg-1/avatar.png",
		);

		// reload（revision 事件追平）再次刷新：新安装的资产继续合并。
		indexJson = JSON.stringify({
			version: 1,
			assets: [
				{
					assetId: "user:imported/pkg-1/avatar",
					src: "asset://localhost/imported/pkg-1/avatar.png",
					mime: "image/png",
					size: 4,
					source: "imported",
					packageId: "pkg-1",
				},
				{
					assetId: "user:upload/avatar-2",
					src: "asset://localhost/uploads/avatar-2.png",
					mime: "image/png",
					size: 4,
					source: "upload",
				},
			],
		});
		await bootstrap.service.reload();

		expect(registry["user:upload/avatar-2"]?.src).toBe(
			"asset://resolved/abs/uploads/avatar-2.png",
		);
	});

	it("skips the refresh for drivers without absolute path resolution", async () => {
		const defaultPreferences = createDefaultPetPreferences();
		invokeMock.mockImplementation((command: string) => {
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([]);
			}
			return Promise.resolve(undefined);
		});

		const registry: Record<string, unknown> = {
			"user:upload/existing": {
				type: "user",
				assetId: "user:upload/existing",
				src: "asset://localhost/uploads/existing.webp",
				hitTestSrc: "asset://localhost/uploads/existing.webp",
			},
		};

		const bootstrap = await bootstrapPetPreferences({
			repository: createReadyRepository({ revision: 1, preferences: defaultPreferences }),
			installedAssetRegistry: registry as never,
			assetStoreDriver: {} as AppDataAssetStoreDriver,
		});

		expect(bootstrap.status).toBe("ready");
		expect(Object.keys(registry)).toEqual(["user:upload/existing"]);
	});
});
