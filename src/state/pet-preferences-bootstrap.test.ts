import { describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

import { bootstrapPetPreferences } from "./pet-preferences-bootstrap";
import { countInlineImages } from "./pet-preferences-inline-image-migration";
import { createDefaultPetPreferences } from "./pet-preferences-defaults";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetPreferencesRepository, PreferencesCommitRequest, PreferencesSnapshot } from "./pet-preferences-repository";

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

function createOrphanAppearanceSnapshot(revision = 3): PreferencesSnapshot {
	const preferences = createDefaultPetPreferences();
	const activeSuite = preferences.suiteLibrary.suites.find(
		(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
	)!;
	activeSuite.appearanceRefs.idle = { type: "user", assetId: "user:upload/orphan-idle" };
	preferences.appearanceRefs = { ...activeSuite.appearanceRefs };
	return { revision, preferences };
}

function createConvergenceRepository(
	initial: PreferencesSnapshot,
	options: { failCommit?: boolean; conflictOnceWith?: PreferencesSnapshot } = {},
): { repository: PetPreferencesRepository; commits: PreferencesCommitRequest[] } {
	let current = initial;
	let conflictSnapshot = options.conflictOnceWith;
	const commits: PreferencesCommitRequest[] = [];
	const repository: PetPreferencesRepository = {
		kind: "test-fake",
		load: async () => ({ status: "ready", snapshot: current }),
		initializeDefault: async () => ({ status: "ready", snapshot: current }),
		commit: async (request) => {
			commits.push(request);
			if (conflictSnapshot) {
				current = conflictSnapshot;
				conflictSnapshot = undefined;
				return { status: "revision-conflict", currentRevision: current.revision };
			}
			if (options.failCommit) return { status: "storage-failure" };
			current = { revision: current.revision + 1, preferences: request.nextPreferences };
			return {
				status: "committed",
				receipt: {
					operationId: request.operationId,
					mutation: request.mutation,
					committedRevision: current.revision,
					committedAt: "2026-10-12T00:00:00.000Z",
				},
				snapshot: current,
			};
		},
		loadAndSubscribe: async () => ({ status: "ready", snapshot: current, unsubscribe: () => undefined }),
	};
	return { repository, commits };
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
	it("publishes a repaired catalog only after its CAS commit succeeds", async () => {
		invokeMock.mockResolvedValue([]);
		const { repository, commits } = createConvergenceRepository(createOrphanAppearanceSnapshot());
		const bootstrap = await bootstrapPetPreferences({ repository });

		expect(bootstrap.status).toBe("ready");
		expect(commits).toHaveLength(1);
		expect(commits[0].mutation.kind).toBe("library-restore");
		if (bootstrap.status !== "ready") return;
		const suite = bootstrap.service.getSnapshot()?.suiteLibrary.suites[0];
		expect(suite?.galleryItems).toContainEqual(expect.objectContaining({
			assetRef: { type: "user", assetId: "user:upload/orphan-idle" },
			src: "",
		}));
	});

	it("keeps the original snapshot active when convergence commit fails", async () => {
		invokeMock.mockResolvedValue([]);
		const { repository, commits } = createConvergenceRepository(createOrphanAppearanceSnapshot(), { failCommit: true });
		const onDiagnostic = vi.fn();
		const bootstrap = await bootstrapPetPreferences({ repository, onDiagnostic });

		expect(bootstrap.status).toBe("ready");
		expect(commits).toHaveLength(1);
		if (bootstrap.status !== "ready") return;
		expect(bootstrap.service.getSnapshot()?.suiteLibrary.suites[0].galleryItems).not.toEqual(
			expect.arrayContaining([expect.objectContaining({ assetId: "user:upload/orphan-idle" })]),
		);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: expect.stringContaining("previous snapshot remains active"),
		}));
	});

	it("recomputes convergence against the latest snapshot after a revision conflict", async () => {
		invokeMock.mockResolvedValue([]);
		const initial = createOrphanAppearanceSnapshot();
		const concurrent = createOrphanAppearanceSnapshot(4);
		concurrent.preferences.themePreference = "dark";
		const { repository, commits } = createConvergenceRepository(initial, { conflictOnceWith: concurrent });
		const bootstrap = await bootstrapPetPreferences({ repository });

		expect(bootstrap.status).toBe("ready");
		expect(commits).toHaveLength(2);
		expect(commits[1].expectedRevision).toBe(4);
		expect(commits[1].nextPreferences.themePreference).toBe("dark");
		if (bootstrap.status !== "ready") return;
		expect(bootstrap.service.getSnapshot()?.themePreference).toBe("dark");
		expect(bootstrap.service.getSnapshot()?.suiteLibrary.suites[0].galleryItems).toContainEqual(
			expect.objectContaining({ assetId: "user:upload/orphan-idle" }),
		);
	});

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
