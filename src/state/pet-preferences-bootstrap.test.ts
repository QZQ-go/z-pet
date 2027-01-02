import { createEditablePetPreferences } from './editable-pet-test-fixture';
import { describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
	invoke: (...args: unknown[]) => invokeMock(...(args as [])),
}));

import { bootstrapPetPreferences } from "./pet-preferences-bootstrap";
import { desktopPetSettings } from "./pet-interaction-settings";
import { resolvePetTouchBouncePreferences } from "./pet-touch-bounce-preferences";
import { countInlineImages } from "./pet-preferences-inline-image-migration";
import { createDefaultPetPreferences } from "./pet-preferences-defaults";
import { createFakePreferencesRepository } from "./pet-preferences-repository-fake";
import { createPetPreferencesRepositoryService } from "./pet-preferences-repository-service";
import { createPetPreferencesOperations } from "./pet-preferences-service-operations";
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import type { PetPreferences } from "./pet-preferences-types";
import type {
	PetPreferencesRepository,
	PreferencesCommitReceipt,
	PreferencesCommitRequest,
	PreferencesSnapshot,
} from "./pet-preferences-repository";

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
	const preferences = createEditablePetPreferences();
	const activeSuite = preferences.suiteLibrary.suites.find(
		(suite) => suite.id === preferences.suiteLibrary.activeSuiteId,
	)!;
	activeSuite.appearanceRefs.idle = { type: "user", assetId: "user:upload/orphan-idle" };
	delete activeSuite.appearanceSources.idle;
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

describe("bundled pet cache at startup", () => {
	it.each([true, false])("refreshes official content once and preserves the active user pet and local memory (registry %s)", async withRegistry => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const envelope = repository.readDecodedEnvelope()!;
		const preferences = createEditablePetPreferences({ name: "用户的小 Z" });
		const [cached, user] = preferences.suiteLibrary.suites;
		cached.name = "旧版";
		cached.clips = {};
		cached.aiPersona!.identity.name = "旧版";
		cached.aiPersona!.memorySummary = "待转存到 MEMORY.md";
		preferences.petInteractions = { [cached.id]: { touchAi: true, activityContext: false } };
		repository.writeCanonicalRaw(JSON.stringify({ ...envelope, preferences }));
		const options = { repository, assetStoreDriver: null, installedAssetRegistry: withRegistry ? {} : undefined };
		const current = createDefaultPetPreferences().suiteLibrary.suites[0];
		for (let start = 0; start < 2; start++) {
			const opened = await bootstrapPetPreferences(options);
			if (opened.status !== "ready") throw new Error(opened.status);
			const snapshot = opened.service.getSnapshot()!;
			expect(snapshot.suiteLibrary.activeSuiteId).toBe(user.id);
			expect(snapshot.petInteractions).toEqual(preferences.petInteractions);
			const [builtin] = snapshot.suiteLibrary.suites;
			expect(builtin.id).toBe(cached.id);
			expect(builtin.name).toBe(current.name);
			expect(builtin.clips).toEqual(current.clips);
			expect(builtin.aiPersona).toEqual({ ...current.aiPersona, memorySummary: cached.aiPersona!.memorySummary });
			const stored = repository.readDecodedEnvelope()!;
			expect(stored.revision).toBe(envelope.revision + 1);
			expect(stored.preferences.suiteLibrary.suites[1]).toEqual(user);
			opened.service.unmount();
		}
	});

	it.each([true, false])("corrects stale active fields even if the cached record is current (missing %s)", async missing => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const envelope = repository.readDecodedEnvelope()!;
		const preferences = envelope.preferences;
		if (missing) preferences.suiteLibrary.suites = [];
		preferences.appearanceSources = { idle: "forged" };
		preferences.galleryItems = [];
		preferences.aiPersona!.identity.name = "旧版";
		preferences.petInteractions = { "default-suite": { touchAi: true, activityContext: true } };
		repository.writeCanonicalRaw(JSON.stringify(envelope));
		const opened = await bootstrapPetPreferences({ repository, assetStoreDriver: null });
		if (opened.status !== "ready") throw new Error(opened.status);
		const snapshot = opened.service.getSnapshot()!;
		expect(snapshot.suiteLibrary.suites).toHaveLength(1);
		expect(snapshot.appearanceSources).toEqual({});
		expect(snapshot.petInteractions).toEqual(preferences.petInteractions);
		expect(snapshot.aiPersona).toEqual(createDefaultPetPreferences().aiPersona);
		expect(snapshot.galleryItems).toEqual(snapshot.suiteLibrary.suites[0].galleryItems);
		expect(repository.readDecodedEnvelope()!.preferences.appearanceSources).toEqual({});
		opened.service.unmount();
	});
});

describe("profile-only desktop interaction settings", () => {
	const options = { convergeSuiteGalleryOnLoad: false, assetStoreDriver: null };
	async function open(repository: PetPreferencesRepository) {
		const result = await bootstrapPetPreferences({ ...options, repository });
		if (result.status !== "ready") throw new Error(result.status);
		return result;
	}

	it("keeps offline lines on and both model features off for a legacy profile, and synchronizes only confirmed fields", async () => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const legacy = repository.readDecodedEnvelope()!;
		delete legacy.preferences.petInteractions;
		delete legacy.preferences.actionLinesEnabled;
		delete legacy.preferences.freeActivityLineChancePercent;
		repository.writeCanonicalRaw(JSON.stringify(legacy));
		const pet = await open(repository);
		const console = await open(repository);
		const suiteId = legacy.preferences.suiteLibrary.activeSuiteId;
		expect(desktopPetSettings(pet.service.getSnapshot()!)).toEqual({
			suiteId, actionLinesEnabled: true, freeActivityLineChancePercent: 25, touchAi: false, activityContext: false,
		});
		expect(repository.readDecodedEnvelope()!.revision).toBe(legacy.revision);
		expect((await console.operations.setPetInteraction(suiteId, "activityContext", true)).status).toBe("committed");
		expect((await console.operations.setActionLinesEnabled(false)).status).toBe("committed");
		await vi.waitFor(() => expect(desktopPetSettings(pet.service.getSnapshot()!)).toEqual({
			suiteId, actionLinesEnabled: false, freeActivityLineChancePercent: 25, touchAi: false, activityContext: true,
		}));
		expect(repository.readDecodedEnvelope()!.preferences).toEqual({
			...legacy.preferences, actionLinesEnabled: false, petInteractions: { [suiteId]: { touchAi: false, activityContext: true } },
		});
		console.service.unmount();
		pet.service.unmount();
		const reopened = await open(repository);
		expect((await reopened.operations.setPetInteraction(suiteId, "activityContext", true)).status).toBe("unchanged");
		expect((await reopened.operations.setPetInteraction(suiteId, "activityContext", false)).status).toBe("committed");
		expect(desktopPetSettings(reopened.service.getSnapshot()!).activityContext).toBe(false);
		reopened.service.unmount();
	});

	it("discards malformed opt-ins and never transfers a choice to a duplicate, import or reinstalled ID", async () => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const legacy = repository.readDecodedEnvelope()!;
		const suite = legacy.preferences.suiteLibrary.suites[0];
		repository.writeCanonicalRaw(JSON.stringify({ ...legacy, preferences: { ...legacy.preferences, petInteractions: {
			[suite.id]: { touchAi: "true", activityContext: 1 }, future: { touchAi: true, activityContext: true },
		} } }));
		const { service, operations } = await open(repository);
		const settings = () => desktopPetSettings(service.getSnapshot()!);
		expect(settings()).toMatchObject({ touchAi: false, activityContext: false });
		await operations.appendImportedSuite({ ...suite, id: "future" });
		await operations.setActiveSuiteId("future");
		expect(settings()).toMatchObject({ suiteId: "future", touchAi: false, activityContext: false });
		await operations.setPetInteraction("future", "touchAi", true);
		await operations.duplicateActiveSuite("本机副本");
		expect(settings().suiteId).not.toBe("future");
		expect(settings()).toMatchObject({ touchAi: false, activityContext: false });
		await operations.setActiveSuiteId("future");
		expect(settings().touchAi).toBe(true);
		await operations.deleteSuite("future");
		expect(repository.readDecodedEnvelope()!.preferences.petInteractions).not.toHaveProperty("future");
		await operations.appendImportedSuite({ ...suite, id: "future" });
		await operations.setActiveSuiteId("future");
		expect(settings()).toMatchObject({ suiteId: "future", touchAi: false, activityContext: false });
		service.unmount();
	});

	it("merges concurrent field writes, rejects a stale suite switch and keeps confirmed choices after disk failure", async () => {
		const preferences = createDefaultPetPreferences();
		const suiteId = preferences.suiteLibrary.activeSuiteId;
		const initial = { revision: 7, preferences };
		const other = { ...preferences.suiteLibrary.suites[0], id: "other" };
		const updated = { ...preferences, petInteractions: { [suiteId]: { touchAi: false, activityContext: true } } };
		const concurrent = createConvergenceRepository(initial, { conflictOnceWith: { revision: 8, preferences: updated } });
		const writer = await open(concurrent.repository);
		expect((await writer.operations.setPetInteraction(suiteId, "touchAi", true)).status).toBe("committed");
		expect(desktopPetSettings(writer.service.getSnapshot()!)).toMatchObject({ touchAi: true, activityContext: true });
		expect(concurrent.commits.map(request => request.expectedRevision)).toEqual([7, 8]);
		writer.service.unmount();
		const switched = createConvergenceRepository(initial, { conflictOnceWith: { revision: 8, preferences: {
			...updated, suiteLibrary: { activeSuiteId: other.id, suites: [...preferences.suiteLibrary.suites, other] },
		} } });
		const stale = await open(switched.repository);
		expect(await stale.operations.setPetInteraction(suiteId, "touchAi", true)).toMatchObject({
			status: "conflict", reason: "active-suite-changed",
		});
		expect(switched.commits).toHaveLength(1);
		stale.service.unmount();
		const failed = await open(createConvergenceRepository(initial, { failCommit: true }).repository);
		expect((await failed.operations.setPetInteraction(suiteId, "touchAi", true)).status).toBe("storage-failure");
		expect(desktopPetSettings(failed.service.getSnapshot()!).touchAi).toBe(false);
		failed.service.unmount();
	});
});

describe("global free-activity settings", () => {
	it("defaults missing line settings and saves the field across windows and restarts", async () => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const legacy = repository.readDecodedEnvelope()!;
		const preferences = {
			...createEditablePetPreferences(), freeActivityLineChancePercent: undefined,
			freeActivityIntervalSeconds: 27,
		};
		preferences.suiteLibrary.suites[1].triggerBindings!["scheduler.free-activity"] = null;
		repository.writeCanonicalRaw(JSON.stringify({ ...legacy, preferences }));
		const options = { repository, convergeSuiteGalleryOnLoad: false, assetStoreDriver: null };
		const pet = await bootstrapPetPreferences(options);
		const settings = await bootstrapPetPreferences({ ...options, installedAssetRegistry: {} });
		if (settings.status !== "ready" || pet.status !== "ready") throw new Error("Failed to load settings");
		expect(pet.service.getSnapshot()?.freeActivityLineChancePercent).toBe(25);
		expect(settings.service.getSnapshot()?.freeActivityLineChancePercent).toBe(25);
		expect(repository.readDecodedEnvelope()!.revision).toBe(legacy.revision);

		expect((await settings.operations.setFreeActivityLineChancePercent(100)).status).toBe("committed");
		await vi.waitFor(() => expect(pet.service.getSnapshot()?.freeActivityLineChancePercent).toBe(100));
		expect(repository.readDecodedEnvelope()!.preferences).toEqual({ ...preferences, freeActivityLineChancePercent: 100 });
		settings.service.unmount();
		pet.service.unmount();

		const reopened = await bootstrapPetPreferences(options);
		if (reopened.status !== "ready") throw new Error(reopened.status);
		expect(reopened.service.getSnapshot()?.freeActivityLineChancePercent).toBe(100);
		reopened.service.unmount();
	});

	it("commits the old active suite interval once without touching raw suite data", async () => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const legacy = repository.readDecodedEnvelope()!;
		const originalSuite = legacy.preferences.suiteLibrary.suites[0];
		const secondSuite = {
			...originalSuite,
			id: "second-suite",
			provenance: { type: "user" as const },
			name: "Second suite",
			schedulerConfig: { freeActivityDelayMs: 37_000, freeActivityDelayJitterMs: 4_000 },
			galleryItems: [],
		};
		const suiteLibrary = { activeSuiteId: secondSuite.id, suites: [originalSuite, secondSuite] };
		const legacyPreferences = { ...legacy.preferences, freeActivityIntervalSeconds: undefined, suiteLibrary };
		repository.writeCanonicalRaw(JSON.stringify({ ...legacy, preferences: legacyPreferences }));

		const options = { repository, convergeSuiteGalleryOnLoad: false, assetStoreDriver: null };
		const upgraded = await bootstrapPetPreferences(options);
		expect(upgraded.status).toBe("ready");
		if (upgraded.status !== "ready") throw new Error(upgraded.status);
		const migrated = repository.readDecodedEnvelope()!;
		expect(migrated.preferences).toEqual({ ...legacyPreferences, freeActivityIntervalSeconds: 37 });
		expect(upgraded.service.getSnapshot()?.freeActivityIntervalSeconds).toBe(37);
		expect((await upgraded.operations.setActiveSuiteId(originalSuite.id)).status).toBe("committed");
		upgraded.service.unmount();

		const revisionAfterSwitch = repository.readDecodedEnvelope()!.revision;
		const reopened = await bootstrapPetPreferences(options);
		expect(reopened.status).toBe("ready");
		if (reopened.status !== "ready") throw new Error(reopened.status);
		expect(reopened.service.getSnapshot()?.freeActivityIntervalSeconds).toBe(37);
		expect(repository.readDecodedEnvelope()?.revision).toBe(revisionAfterSwitch);
		reopened.service.unmount();
	});

	it("retries an interval write against a newer canonical shortcut revision", async () => {
		const preferences = createDefaultPetPreferences();
		const nativeShortcutChange = { ...preferences.globalShortcuts, quickInput: "Ctrl+Alt+KeyI" };
		const { repository, commits } = createConvergenceRepository(
			{ revision: 4, preferences },
			{ conflictOnceWith: { revision: 5, preferences: { ...preferences, globalShortcuts: nativeShortcutChange } } },
		);
		const bootstrapped = await bootstrapPetPreferences({ repository, convergeSuiteGalleryOnLoad: false, assetStoreDriver: null });
		expect(bootstrapped.status).toBe("ready");
		if (bootstrapped.status !== "ready") throw new Error(bootstrapped.status);
		const saved = await bootstrapped.operations.setFreeActivityIntervalSeconds(60);
		expect(saved.status).toBe("committed");
		expect(commits.map((commit) => commit.expectedRevision)).toEqual([4, 5]);
		expect(commits[1]?.nextPreferences).toEqual({ ...preferences, freeActivityIntervalSeconds: 60, globalShortcuts: nativeShortcutChange });
		expect(bootstrapped.service.getSnapshot()?.freeActivityIntervalSeconds).toBe(60);
		bootstrapped.service.unmount();
	});
});

describe("global touch bounce settings", () => {
	it("reads prior profiles, updates the other window, and survives a suite switch and a restart", async () => {
		const repository = createFakePreferencesRepository();
		await repository.initializeDefault();
		const envelope = repository.readDecodedEnvelope()!;
		const original = createEditablePetPreferences();
		const preferences = { ...original, touchBounceStrengthPercent: undefined, touchBounceDurationMs: 145 };
		repository.writeCanonicalRaw(JSON.stringify({ ...envelope, preferences }));
		const options = { repository, convergeSuiteGalleryOnLoad: false, assetStoreDriver: null };
		const pet = await bootstrapPetPreferences(options);
		const console = await bootstrapPetPreferences(options);
		if (pet.status !== "ready" || console.status !== "ready") throw new Error("Preferences did not load");
		const read = () => resolvePetTouchBouncePreferences(pet.service.getSnapshot()!);
		expect(read()).toEqual({ strengthPercent: 100, durationMs: 260 });
		expect(repository.readDecodedEnvelope()?.revision).toBe(envelope.revision);

		const patch = { touchBounceStrengthPercent: 155, touchBounceDurationMs: 180 };
		expect((await console.operations.setTouchBouncePreferences(patch)).status).toBe("committed");
		await vi.waitFor(() => expect(read()).toEqual({ strengthPercent: 155, durationMs: 180 }));
		expect(repository.readDecodedEnvelope()?.preferences).toEqual({ ...original, ...patch });
		expect((await console.operations.setActiveSuiteId(original.suiteLibrary.suites[0].id)).status).toBe("committed");
		pet.service.unmount();
		console.service.unmount();

		const reopened = await bootstrapPetPreferences(options);
		if (reopened.status !== "ready") throw new Error(reopened.status);
		expect(reopened.service.getSnapshot()).toMatchObject({
			...patch,
			suiteLibrary: { activeSuiteId: original.suiteLibrary.suites[0].id },
		});
		reopened.service.unmount();
	});

	it("rebases a single slider edit over a concurrent edit to the other field", async () => {
		const preferences = createDefaultPetPreferences();
		const { repository, commits } = createConvergenceRepository(
			{ revision: 4, preferences },
			{ conflictOnceWith: { revision: 5, preferences: { ...preferences, touchBounceStrengthPercent: 125 } } },
		);
		const opened = await bootstrapPetPreferences({ repository, convergeSuiteGalleryOnLoad: false, assetStoreDriver: null });
		if (opened.status !== "ready") throw new Error(opened.status);
		expect((await opened.operations.setTouchBouncePreferences({ touchBounceDurationMs: 460 })).status).toBe("committed");
		expect(commits.map((commit) => commit.expectedRevision)).toEqual([4, 5]);
		expect(opened.service.getSnapshot()).toMatchObject({ touchBounceStrengthPercent: 125, touchBounceDurationMs: 460 });
		opened.service.unmount();
	});
});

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

describe("bootstrap inline-image migration revision binding", () => {
	const PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
	const SECOND_PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

	function deferred<T>() {
		let resolve!: (value: T) => void;
		const promise = new Promise<T>((promiseResolve) => { resolve = promiseResolve; });
		return { promise, resolve };
	}

	for (const concurrentEdit of ["theme", "suite-name"] as const) {
		for (const deliverRevisionEvent of [true, false]) {
			it(`does not replace a concurrent ${concurrentEdit} edit when its install is released (event ${deliverRevisionEvent ? "delivered" : "missing"})`, async () => {
			invokeMock.mockImplementation((command: string) => command === "preferences_imports_reconcile"
				? Promise.resolve([])
				: Promise.resolve(undefined));

			const repository = createFakePreferencesRepository();
			const seedService = createPetPreferencesRepositoryService({ repository });
			expect((await seedService.mount()).status).toBe("ready");
			const seedOperations = createPetPreferencesOperations(seedService);
			const seed = { ...seedService.readSnapshot()!, preferences: createEditablePetPreferences() };
			const activeSuiteId = seed.preferences.suiteLibrary.activeSuiteId;
			const withInlineImage = {
				...seed.preferences,
				suiteLibrary: {
					...seed.preferences.suiteLibrary,
					suites: seed.preferences.suiteLibrary.suites.map((suite) => suite.id === activeSuiteId
						? {
							...suite,
							galleryItems: [...suite.galleryItems, {
								id: "inline-race-image",
								name: "inline.png",
								originalImageName: "inline.png",
								userImageName: "",
								src: PNG_DATA_URL,
								suiteId: suite.id,
							}],
						}
						: suite),
				},
			};
			expect((await seedOperations.replacePreferences(withInlineImage, { expectedRevision: seed.revision })).status).toBe("committed");
			seedService.unmount();

			const installStarted = deferred<void>();
			const releaseInstall = deferred<void>();
			const deletedPaths: string[] = [];
			const installedFiles = new Map<string, Uint8Array>();
			let indexJson: string | null = null;
			const assetStoreDriver: AppDataAssetStoreDriver = {
				async readIndexJson() { return indexJson; },
				async writeIndexJson(json) { indexJson = json; },
				async writeAssetFile(path, bytes) {
					installStarted.resolve();
					await releaseInstall.promise;
					installedFiles.set(path, bytes);
					return path;
				},
				async deleteAssetFile(path) { deletedPaths.push(path); installedFiles.delete(path); },
				assetPathToSrc(path) { return `http://asset.localhost/${path}`; },
			};

			const bootstrapRepository: PetPreferencesRepository = deliverRevisionEvent ? repository : {
				kind: repository.kind,
				load: () => repository.load(),
				initializeDefault: () => repository.initializeDefault(),
				commit: (request) => repository.commit(request),
				async loadAndSubscribe() {
					const subscription = await repository.loadAndSubscribe(() => undefined);
					return subscription;
				},
				dispose: () => repository.dispose?.(),
			};
			const bootstrapPromise = bootstrapPetPreferences({ repository: bootstrapRepository, assetStoreDriver });
			await installStarted.promise;

			const concurrentService = createPetPreferencesRepositoryService({ repository });
			expect((await concurrentService.mount()).status).toBe("ready");
			const concurrentOperations = createPetPreferencesOperations(concurrentService);
			const concurrentSnapshot = concurrentService.readSnapshot()!;
			if (concurrentEdit === "theme") {
				expect((await concurrentOperations.setThemePreference("dark")).status).toBe("committed");
			} else {
				const concurrentPreferences = JSON.parse(JSON.stringify(concurrentSnapshot.preferences)) as PetPreferences;
				const concurrentSuite = concurrentPreferences.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)!;
				concurrentSuite.name = `${concurrentSuite.name} 已更新`;
				expect((await concurrentOperations.replacePreferences(concurrentPreferences, {
					expectedRevision: concurrentSnapshot.revision,
				})).status).toBe("committed");
			}
			releaseInstall.resolve();

			const bootstrap = await bootstrapPromise;
			expect(bootstrap.status).toBe("ready");
			const canonical = repository.readDecodedEnvelope()!.preferences;
			const activeSuite = canonical.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)!;
			expect(canonical.themePreference).toBe(concurrentEdit === "theme" ? "dark" : concurrentSnapshot.preferences.themePreference);
			expect(activeSuite.name).toBe(concurrentEdit === "suite-name"
				? `${concurrentSnapshot.preferences.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)!.name} 已更新`
				: concurrentSnapshot.preferences.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)!.name);
			expect(activeSuite.galleryItems.find((item) => item.id === "inline-race-image")?.src).toBe(PNG_DATA_URL);
			expect(installedFiles.size).toBe(1);
			expect(deletedPaths).toEqual([]);
			concurrentService.unmount();
			});
		}
	}

	it("retries a failed install on the next bootstrap, reopens the committed assets, and skips an empty migration", async () => {
		invokeMock.mockImplementation((command: string) => command === "preferences_imports_reconcile"
			? Promise.resolve([])
			: Promise.resolve(undefined));

		const repository = createFakePreferencesRepository();
		const seedService = createPetPreferencesRepositoryService({ repository });
		expect((await seedService.mount()).status).toBe("ready");
		const seed = { ...seedService.readSnapshot()!, preferences: createEditablePetPreferences() };
		const activeSuiteId = seed.preferences.suiteLibrary.activeSuiteId;
		const seededPreferences = {
			...seed.preferences,
			suiteLibrary: {
				...seed.preferences.suiteLibrary,
				suites: seed.preferences.suiteLibrary.suites.map((suite) => suite.id === activeSuiteId
					? {
						...suite,
						galleryItems: [
							...suite.galleryItems,
							{ id: "retry-image-a", name: "a.png", originalImageName: "a.png", userImageName: "", src: PNG_DATA_URL, suiteId: suite.id },
							{ id: "retry-image-b", name: "b.png", originalImageName: "b.png", userImageName: "", src: SECOND_PNG_DATA_URL, suiteId: suite.id },
						],
					}
					: suite),
			},
		};
		const seedOperations = createPetPreferencesOperations(seedService);
		expect((await seedOperations.replacePreferences(seededPreferences, { expectedRevision: seed.revision })).status).toBe("committed");
		seedService.unmount();

		const installedFiles = new Map<string, Uint8Array>();
		const deletedPaths: string[] = [];
		let indexJson: string | null = null;
		let writeCount = 0;
		let failSecondWrite = true;
		const assetStoreDriver: AppDataAssetStoreDriver = {
			async readIndexJson() { return indexJson; },
			async writeIndexJson(json) { indexJson = json; },
			async writeAssetFile(path, bytes) {
				writeCount += 1;
				if (failSecondWrite && writeCount === 2) throw new Error("injected asset install failure");
				installedFiles.set(path, bytes);
				return path;
			},
			async deleteAssetFile(path) { deletedPaths.push(path); installedFiles.delete(path); },
			assetPathToSrc(path) { return `http://asset.localhost/${path}`; },
		};

		const first = await bootstrapPetPreferences({ repository, assetStoreDriver });
		expect(first.status).toBe("ready");
		if (first.status !== "ready") return;
		first.service.unmount();
		expect(installedFiles.size).toBe(0);
		expect(JSON.parse(indexJson!).assets).toEqual([]);
		expect(deletedPaths).toHaveLength(1);
		expect(countInlineImages(repository.readDecodedEnvelope()!.preferences)).toBe(2);

		failSecondWrite = false;
		writeCount = 0;
		const second = await bootstrapPetPreferences({ repository, assetStoreDriver });
		expect(second.status).toBe("ready");
		if (second.status !== "ready") return;
		const committed = repository.readDecodedEnvelope()!.preferences;
		const committedSuite = committed.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)!;
		expect(committedSuite.galleryItems.filter((item) => item.id.startsWith("retry-image-")).every((item) => item.src.startsWith("http://asset.localhost/"))).toBe(true);
		expect(installedFiles.size).toBe(2);
		const committedRevision = repository.readDecodedEnvelope()!.revision;
		second.service.unmount();

		const writesBeforeReopen = writeCount;
		const reopened = await bootstrapPetPreferences({ repository, assetStoreDriver });
		expect(reopened.status).toBe("ready");
		if (reopened.status !== "ready") return;
		expect(reopened.service.getSnapshot()!.suiteLibrary.suites.find((suite) => suite.id === activeSuiteId)!.galleryItems
			.filter((item) => item.id.startsWith("retry-image-")).map((item) => item.src))
			.toEqual(committedSuite.galleryItems.filter((item) => item.id.startsWith("retry-image-")).map((item) => item.src));
		expect(countInlineImages(reopened.service.getSnapshot()!)).toBe(0);
		expect(writeCount).toBe(writesBeforeReopen);
		expect(repository.readDecodedEnvelope()!.revision).toBe(committedRevision);
		reopened.service.unmount();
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
		const suite = bootstrap.service.getSnapshot()?.suiteLibrary.suites[1];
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
		expect(bootstrap.service.getSnapshot()?.suiteLibrary.suites[1].galleryItems).not.toEqual(
			expect.arrayContaining([expect.objectContaining({ assetId: "user:upload/orphan-idle" })]),
		);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: expect.stringContaining("previous snapshot remains active"),
		}));
	});

	it("skips gallery persistence while a lazy main-window registry is incomplete", async () => {
		invokeMock.mockResolvedValue([]);
		const { repository, commits } = createConvergenceRepository(createOrphanAppearanceSnapshot());
		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			refreshInstalledAssetsOnLoad: false,
			convergeSuiteGalleryOnLoad: false,
		});

		expect(bootstrap.status).toBe("ready");
		expect(commits).toHaveLength(0);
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
		expect(bootstrap.service.getSnapshot()?.suiteLibrary.suites[1].galleryItems).toContainEqual(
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

const REPAIR_AVATAR_REF = { type: "user" as const, assetId: "user:upload/avatar-fixture-0144" };
const REPAIR_SOURCE_REF = { type: "user" as const, assetId: "user:upload/avatar-source-fixture-0144" };

function createRepairMembers() {
	return [
		{
			id: REPAIR_AVATAR_REF.assetId,
			assetRef: { ...REPAIR_AVATAR_REF },
			assetId: REPAIR_AVATAR_REF.assetId,
			name: "Avatar",
			originalImageName: "avatar.png",
			userImageName: "",
			src: "/assets/avatar-fixture.webp",
		},
		{
			id: REPAIR_SOURCE_REF.assetId,
			assetRef: { ...REPAIR_SOURCE_REF },
			assetId: REPAIR_SOURCE_REF.assetId,
			name: "Avatar source",
			originalImageName: "avatar-source.png",
			userImageName: "",
			src: "/assets/avatar-source-fixture.webp",
		},
	];
}

function createRepairEvidence() {
	return createRepairMembers().map((member) => ({
		evidenceId: `evidence-${member.id}`,
		contaminatedSuiteId: "user-suite",
		ownerSuiteId: "suite-firefly",
		itemId: member.id,
		assetRef: { ...member.assetRef },
		expectedRevision: 7,
	}));
}

/** 真实形态：默认套组被旧写路径塞进了流萤的头像成品 / 裁切源成员。 */
function createContaminatedSnapshot(revision = 7): PreferencesSnapshot {
	const base = createEditablePetPreferences();
	const template = base.suiteLibrary.suites[1];
	const members = createRepairMembers();
	const preferences: PetPreferences = {
		...base,
		suiteLibrary: {
			activeSuiteId: "user-suite",
			suites: [
				base.suiteLibrary.suites[0],
				{
					...template,
					galleryItems: [...template.galleryItems, ...members.map((member) => ({ ...member }))],
				},
				{
					...template,
					id: "suite-firefly",
					name: "Q版流萤",
					provenance: { type: "user" },
					avatar: {
						schemaVersion: 1,
						assetRef: { ...REPAIR_AVATAR_REF },
						source: {
							assetRef: { ...REPAIR_SOURCE_REF },
							crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
						},
					},
					galleryItems: members.map((member) => ({ ...member })),
				},
			],
		},
		galleryItems: members.map((member) => ({ ...member })),
		localAppState: {
			...base.localAppState,
			galleryItems: members.map((member) => ({ ...member })),
		},
	};

	return { revision, preferences };
}

function createRepairRepository(
	initial: PreferencesSnapshot,
	options: {
		conflictOnceWith?: PreferencesSnapshot;
		failCommit?: boolean;
		unknownOnce?: boolean;
	} = {},
): {
	repository: PetPreferencesRepository;
	commits: PreferencesCommitRequest[];
	readSnapshot: () => PreferencesSnapshot;
} {
	let current = initial;
	let conflictSnapshot = options.conflictOnceWith;
	let unknownPending = options.unknownOnce === true;
	let commitCounter = 0;
	const commits: PreferencesCommitRequest[] = [];
	const receipts = new Map<string, PreferencesCommitReceipt>();

	const repository: PetPreferencesRepository = {
		kind: "test-fake",
		load: async () => ({ status: "ready", snapshot: current }),
		initializeDefault: async () => ({ status: "ready", snapshot: current }),
		commit: async (request) => {
			commits.push(request);
			const existing = receipts.get(request.operationId);
			if (existing) {
				return { status: "already-committed", receipt: existing, snapshot: current };
			}
			if (conflictSnapshot) {
				current = conflictSnapshot;
				conflictSnapshot = undefined;
				return { status: "revision-conflict", currentRevision: current.revision };
			}
			if (options.failCommit) return { status: "storage-failure" };
			if (request.expectedRevision !== current.revision) {
				return { status: "revision-conflict", currentRevision: current.revision };
			}

			commitCounter += 1;
			const receipt: PreferencesCommitReceipt = {
				operationId: request.operationId,
				mutation: request.mutation,
				committedRevision: current.revision + 1,
				committedAt: `2026-10-24T00:00:0${commitCounter}.000Z`,
			};
			current = { revision: receipt.committedRevision, preferences: request.nextPreferences };
			receipts.set(request.operationId, receipt);

			return unknownPending
				? ((unknownPending = false), { status: "commit-outcome-unknown" as const })
				: { status: "committed", receipt, snapshot: current };
		},
		loadAndSubscribe: async () => ({
			status: "ready",
			snapshot: current,
			unsubscribe: () => undefined,
		}),
	};

	return {
		repository,
		commits,
		readSnapshot: () => current,
	};
}

function repairCommits(commits: PreferencesCommitRequest[]): PreferencesCommitRequest[] {
	return commits.filter((commit) => commit.operationId.startsWith("suite-gallery-repair:"));
}

describe("bootstrapPetPreferences suite gallery contamination repair (ZP-2026-0144)", () => {
	it("repairs the persisted snapshot through the raw repository and publishes the removed diagnostics", async () => {
		const { repository, commits, readSnapshot } = createRepairRepository(createContaminatedSnapshot());
		const onDiagnostic = vi.fn();

		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("ready");
		const repair = repairCommits(commits);
		expect(repair).toHaveLength(1);
		expect(repair[0].expectedRevision).toBe(7);
		expect(repair[0].mutation.kind).toBe("library-restore");

		const stored = readSnapshot().preferences;
		const defaultSuite = stored.suiteLibrary.suites.find((suite) => suite.id === "user-suite")!;
		const ownerSuite = stored.suiteLibrary.suites.find((suite) => suite.id === "suite-firefly")!;
		expect(defaultSuite.galleryItems.some((item) => item.id === REPAIR_AVATAR_REF.assetId)).toBe(false);
		expect(defaultSuite.galleryItems.some((item) => item.id === REPAIR_SOURCE_REF.assetId)).toBe(false);
		// 真实归属套组仍保留当前头像与两条候选成员。
		expect(ownerSuite.avatar?.assetRef).toEqual(REPAIR_AVATAR_REF);
		expect(ownerSuite.galleryItems.map((item) => item.id)).toEqual([
			REPAIR_AVATAR_REF.assetId,
			REPAIR_SOURCE_REF.assetId,
		]);
		// 持久化投影同步，不含残留。
		expect(stored.galleryItems.some((item) => item.id === REPAIR_AVATAR_REF.assetId)).toBe(false);
		expect(stored.localAppState.galleryItems.some((item) => item.id === REPAIR_AVATAR_REF.assetId)).toBe(false);

		if (bootstrap.status !== "ready") return;
		expect(
			bootstrap.service.getSnapshot()!.suiteLibrary.suites
				.find((suite) => suite.id === "user-suite")!.galleryItems
				.some((item) => item.id === REPAIR_AVATAR_REF.assetId),
		).toBe(false);

		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-removed",
			detail: expect.objectContaining({
				evidenceId: `evidence-${REPAIR_AVATAR_REF.assetId}`,
				suiteId: "user-suite",
				ownerSuiteId: "suite-firefly",
				memberId: REPAIR_AVATAR_REF.assetId,
				committedRevision: 8,
			}),
		}));
		bootstrap.service.unmount();
	});

	it("does not submit the repair again on a later bootstrap", async () => {
		const { repository, commits } = createRepairRepository(createContaminatedSnapshot());
		const first = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
		});
		if (first.status !== "ready") return;
		first.service.unmount();
		expect(repairCommits(commits)).toHaveLength(1);

		const secondDiagnostics = vi.fn();
		const second = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
			onDiagnostic: secondDiagnostics,
		});
		expect(second.status).toBe("ready");
		expect(repairCommits(commits)).toHaveLength(1);
		expect(secondDiagnostics).toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-already-absent",
		}));
		expect(secondDiagnostics).not.toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-removed",
		}));
		if (second.status === "ready") second.service.unmount();
	});

	it("keeps the previous snapshot active when the repair commit fails", async () => {
		const { repository, commits, readSnapshot } = createRepairRepository(
			createContaminatedSnapshot(),
			{ failCommit: true },
		);
		const onDiagnostic = vi.fn();

		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("ready");
		expect(repairCommits(commits)).toHaveLength(1);
		expect(readSnapshot().revision).toBe(7);
		expect(
			readSnapshot().preferences.suiteLibrary.suites
				.find((suite) => suite.id === "user-suite")!.galleryItems
				.some((item) => item.id === REPAIR_AVATAR_REF.assetId),
		).toBe(true);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: expect.stringContaining("repair commit failed"),
		}));
		expect(onDiagnostic).not.toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-removed",
		}));
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});

	it("revalidates after a revision conflict and preserves concurrent unrelated edits", async () => {
		const concurrent = createContaminatedSnapshot(8);
		concurrent.preferences.themePreference = "dark";
		const { repository, commits, readSnapshot } = createRepairRepository(
			createContaminatedSnapshot(),
			{ conflictOnceWith: concurrent },
		);

		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
		});

		expect(bootstrap.status).toBe("ready");
		const repair = repairCommits(commits);
		expect(repair).toHaveLength(2);
		expect(repair[1].expectedRevision).toBe(8);
		expect(readSnapshot().revision).toBe(9);
		expect(readSnapshot().preferences.themePreference).toBe("dark");
		expect(
			readSnapshot().preferences.suiteLibrary.suites
				.find((suite) => suite.id === "user-suite")!.galleryItems
				.some((item) => item.id === REPAIR_AVATAR_REF.assetId),
		).toBe(false);
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});

	it("keeps members when a concurrent edit started referencing the asset", async () => {
		const concurrent = createContaminatedSnapshot(8);
		concurrent.preferences.suiteLibrary = {
			...concurrent.preferences.suiteLibrary,
			suites: concurrent.preferences.suiteLibrary.suites.map((suite) =>
				suite.id === "user-suite"
					? { ...suite, appearanceRefs: { ...suite.appearanceRefs, idle: { ...REPAIR_AVATAR_REF } } }
					: suite,
			),
		};
		const { repository, commits, readSnapshot } = createRepairRepository(
			createContaminatedSnapshot(),
			{ conflictOnceWith: concurrent },
		);
		const onDiagnostic = vi.fn();

		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("ready");
		// 两条证据独立复核：并发新增引用的成员保留，未受阻的裁切源成员仍被清理。
		expect(repairCommits(commits)).toHaveLength(2);
		expect(readSnapshot().revision).toBe(9);
		const concurrentDefaultSuite = readSnapshot().preferences.suiteLibrary.suites
			.find((suite) => suite.id === "user-suite")!;
		expect(concurrentDefaultSuite.galleryItems.some((item) => item.id === REPAIR_AVATAR_REF.assetId)).toBe(true);
		expect(concurrentDefaultSuite.galleryItems.some((item) => item.id === REPAIR_SOURCE_REF.assetId)).toBe(false);
		expect(concurrentDefaultSuite.appearanceRefs.idle).toEqual(REPAIR_AVATAR_REF);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-precondition-stale",
		}));
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});

	it("resolves an unknown commit outcome with the same operationId", async () => {
		const { repository, commits, readSnapshot } = createRepairRepository(
			createContaminatedSnapshot(),
			{ unknownOnce: true },
		);
		const onDiagnostic = vi.fn();

		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			suiteGalleryRepairPlan: createRepairEvidence(),
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("ready");
		const repair = repairCommits(commits);
		expect(repair).toHaveLength(2);
		expect(repair[1].operationId).toBe(repair[0].operationId);
		expect(readSnapshot().revision).toBe(8);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-removed",
			detail: expect.objectContaining({ committedRevision: 8 }),
		}));
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});

	it("only diagnoses suspected contamination when no evidence is supplied", async () => {
		const { repository, commits, readSnapshot } = createRepairRepository(createContaminatedSnapshot());
		const onDiagnostic = vi.fn();

		const bootstrap = await bootstrapPetPreferences({
			repository,
			installedAssetRegistry: {},
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("ready");
		expect(repairCommits(commits)).toHaveLength(0);
		expect(readSnapshot().revision).toBe(7);
		expect(
			readSnapshot().preferences.suiteLibrary.suites
				.find((suite) => suite.id === "user-suite")!.galleryItems
				.some((item) => item.id === REPAIR_AVATAR_REF.assetId),
		).toBe(true);
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			message: "suite gallery contamination contaminated-membership-suspected",
			detail: expect.objectContaining({
				suiteId: "user-suite",
				ownerSuiteId: "suite-firefly",
				memberId: REPAIR_AVATAR_REF.assetId,
			}),
		}));
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});
});

describe("bootstrapPetPreferences imports stale cleanup (ZP-2026-0151 N2)", () => {
	/** 记录型 asset store：index 含一条 journal 待清理资产与一条无关资产。 */
	function createRecordingAssetStoreDriver() {
		let indexJson = JSON.stringify({
			version: 1,
			assets: [
				{
					assetId: "user:imported/pkg-1/asset",
					src: "asset://localhost/imported/pkg-1/asset.png",
					mime: "image/png",
					size: 4,
					source: "imported",
					packageId: "pkg-1",
				},
				{
					assetId: "user:upload/keeper",
					src: "asset://localhost/uploads/keeper.png",
					mime: "image/png",
					size: 4,
					source: "upload",
				},
			],
		});
		const deletedAssetFiles: string[] = [];
		const writtenIndexes: string[] = [];
		const driver = {
			readIndexJson: async () => indexJson,
			writeIndexJson: async (json: string) => {
				indexJson = json;
				writtenIndexes.push(json);
			},
			writeAssetFile: async () => {
				throw new Error("writeAssetFile is not used in these scenarios");
			},
			deleteAssetFile: async (path: string) => {
				deletedAssetFiles.push(path);
			},
			assetPathToSrc: (path: string) => `asset://localhost/${path}`,
		};
		const indexedAssetIds = () =>
			(JSON.parse(indexJson).assets as { assetId: string }[]).map((asset) => asset.assetId);
		return {
			driver: driver as unknown as AppDataAssetStoreDriver,
			deletedAssetFiles,
			writtenIndexes,
			indexedAssetIds,
		};
	}

	/** canonical 需要恢复（load 报 recovery-required）的 repository。 */
	function createRecoveryPendingRepository(): PetPreferencesRepository {
		return {
			kind: "test-fake",
			load: async () => ({ status: "recovery-required", snapshot: null }),
			initializeDefault: async () => ({ status: "storage-failure" }),
			commit: async () => ({ status: "storage-failure" }),
			loadAndSubscribe: async () => ({ status: "recovery-required", unsubscribe: () => undefined }),
		};
	}

	it("keeps journal assets untouched while the repository still needs recovery", async () => {
		const invokedCommands: string[] = [];
		// 即使 reconciliation 结果宣称 stale-with-assets（缺陷分类 / 分类后 canonical
		// 又损坏），repository 未 ready 前执行删除会毁掉 last-good 仍引用的素材。
		invokeMock.mockImplementation((command: string) => {
			invokedCommands.push(command);
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([
					{ outcome: "stale-with-assets", transactionId: "txn-recovery", assetIds: ["user:imported/pkg-1/asset"] },
				]);
			}
			return Promise.resolve(undefined);
		});

		const { driver, deletedAssetFiles, writtenIndexes, indexedAssetIds } = createRecordingAssetStoreDriver();
		const onDiagnostic = vi.fn();

		const bootstrap = await bootstrapPetPreferences({
			repository: createRecoveryPendingRepository(),
			assetStoreDriver: driver,
			onDiagnostic,
		});

		expect(bootstrap.status).toBe("recovery-required");
		// index / bytes 均未改写，journal 未 finish，清理链路整体未启动。
		expect(deletedAssetFiles).toEqual([]);
		expect(writtenIndexes).toEqual([]);
		expect(indexedAssetIds()).toEqual(["user:imported/pkg-1/asset", "user:upload/keeper"]);
		expect(invokedCommands).not.toContain("preferences_imports_reconcile");
		expect(invokedCommands).not.toContain("preferences_imports_finish");
		expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
			category: "preferences-repository",
			message: "preferences imports reconciliation deferred until the repository is ready",
			detail: { status: "recovery-required" },
		}));
	});

	it("still deletes confirmed stale assets and finishes the transaction once mounted ready", async () => {
		const finishCalls: string[] = [];
		invokeMock.mockImplementation((command: string, payload?: { transactionId?: string }) => {
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([
					{ outcome: "stale-with-assets", transactionId: "txn-stale", assetIds: ["user:imported/pkg-1/asset"] },
				]);
			}
			if (command === "preferences_imports_finish") {
				finishCalls.push(payload?.transactionId ?? "");
				return Promise.resolve(undefined);
			}
			return Promise.resolve(undefined);
		});

		const { driver, deletedAssetFiles, writtenIndexes, indexedAssetIds } = createRecordingAssetStoreDriver();

		const bootstrap = await bootstrapPetPreferences({
			repository: createReadyRepository({ revision: 3, preferences: createDefaultPetPreferences() }),
			assetStoreDriver: driver,
		});

		expect(bootstrap.status).toBe("ready");
		// 实际删除分支仍生效：bytes 删除、index 移除该条目并保留无关资产，再 finish。
		expect(deletedAssetFiles).toEqual(["imported/pkg-1/asset.png"]);
		expect(writtenIndexes).toHaveLength(1);
		expect(indexedAssetIds()).toEqual(["user:upload/keeper"]);
		expect(finishCalls).toEqual(["txn-stale"]);
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});

	it("closes recovered transactions as committed without touching their assets", async () => {
		const finishCalls: string[] = [];
		invokeMock.mockImplementation((command: string, payload?: { transactionId?: string }) => {
			if (command === "preferences_imports_reconcile") {
				return Promise.resolve([
					{ outcome: "committed", transactionId: "txn-recovered", operationId: "op-imports-n2" },
				]);
			}
			if (command === "preferences_imports_finish") {
				finishCalls.push(payload?.transactionId ?? "");
				return Promise.resolve(undefined);
			}
			return Promise.resolve(undefined);
		});

		const { driver, deletedAssetFiles, writtenIndexes, indexedAssetIds } = createRecordingAssetStoreDriver();

		const bootstrap = await bootstrapPetPreferences({
			repository: createReadyRepository({ revision: 3, preferences: createDefaultPetPreferences() }),
			assetStoreDriver: driver,
		});

		// 恢复 last-good 后（repository ready，native 依据回执分类 committed）：
		// journal 闭环，素材 index / bytes 原样保留。
		expect(bootstrap.status).toBe("ready");
		expect(finishCalls).toEqual(["txn-recovered"]);
		expect(deletedAssetFiles).toEqual([]);
		expect(writtenIndexes).toEqual([]);
		expect(indexedAssetIds()).toEqual(["user:imported/pkg-1/asset", "user:upload/keeper"]);
		if (bootstrap.status === "ready") bootstrap.service.unmount();
	});
});

