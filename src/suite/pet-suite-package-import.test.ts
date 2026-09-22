import { describe, expect, it, vi } from "vitest";

// Stable fixture identities keep these tests focused on suite content and UI.
// The production allocator and deletion isolation are covered in pet-suite-local-id.test.ts.
vi.mock('../state/pet-suite-local-id', () => ({
  createPetSuiteLocalId(existingIds: Iterable<string>) {
    const existing = new Set(existingIds);
    let index = 1;
    while (existing.has(`suite-${index}`)) index += 1;
    return `suite-${index}`;
  },
}));
import type { AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { sanitizePetPreferences, loadPetPreferences, savePetPreferences, exportActivePetSuitePackage } from "../state/pet-preferences";
import { createPetRuntimeProjectionFromPreferences } from "../pet-app/runtime-projection";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { serializePetSuitePackageArchive } from "./pet-suite-package-archive";
import type { PetSuitePackageBundle } from "./pet-suite-package-bundle";
import {
	importPetSuitePackageArchive,
	importPetSuitePackageArchiveWithResult,
	importPetSuitePackageBundleWithResult,
} from "./pet-suite-package-import";

function withPackageInstanceId(packageId: string) {
	return { createPackageInstanceId: () => packageId };
}

function createStorageStub(): Storage {
	const map = new Map<string, string>();

	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

function createDriver(): AppDataAssetStoreDriver & {
	assetWrites: { path: string; bytes: Uint8Array }[];
	assetDeletes: string[];
} {
	const assetWrites: { path: string; bytes: Uint8Array }[] = [];
	const assetDeletes: string[] = [];
	let indexJson: string | null = null;

	return {
		assetWrites,
		assetDeletes,
		async readIndexJson() {
			return indexJson;
		},
		async writeIndexJson(json) {
			indexJson = json;
		},
		async writeAssetFile(path, bytes) {
			assetWrites.push({ path, bytes });
			return path;
		},
		async deleteAssetFile(path) {
			assetDeletes.push(path);
		},
		assetPathToSrc(path) {
			return `asset://local/${path}`;
		},
	};
}

function expectActiveDefaultSuiteGalleryProjection(
	galleryItems: readonly { assetId?: string }[] | undefined,
): void {
	expect(galleryItems?.map((item) => item.assetId)).toEqual(
		Object.values(DEFAULT_SYSTEM_ASSET_IDS),
	);
}

function createFailingWriteDriver(): AppDataAssetStoreDriver {
	return {
		async readIndexJson() {
			return null;
		},
		async writeIndexJson() {
			throw new Error(
				"writeIndexJson should not be reached after asset write fails",
			);
		},
		async writeAssetFile() {
			throw new Error("disk full");
		},
		async deleteAssetFile() {},
		assetPathToSrc(path) {
			return `asset://local/${path}`;
		},
	};
}

function createTauriLikeDriver(): AppDataAssetStoreDriver {
	return {
		async readIndexJson() {
			return null;
		},
		async writeIndexJson() {},
		async writeAssetFile(path) {
			return `/Users/example/Library/Application Support/com.qzq.zpet/pet-images/${path}`;
		},
		async deleteAssetFile() {},
		assetPathToSrc(path) {
			return `asset://localhost/${encodeURIComponent(path)}`;
		},
	};
}

function createWebpBytes(width = 1, height = 1): Uint8Array {
	return new Uint8Array([
		0x52, 0x49, 0x46, 0x46,
		0x16, 0x00, 0x00, 0x00,
		0x57, 0x45, 0x42, 0x50,
		0x56, 0x50, 0x38, 0x58,
		0x0a, 0x00, 0x00, 0x00,
		0x00, 0x00, 0x00, 0x00,
		(width - 1) & 0xff,
		((width - 1) >> 8) & 0xff,
		((width - 1) >> 16) & 0xff,
		(height - 1) & 0xff,
		((height - 1) >> 8) & 0xff,
		((height - 1) >> 16) & 0xff,
	]);
}

function createBundle(): PetSuitePackageBundle {
	const idleBytes = createWebpBytes();

	return {
		manifest: {
			format: "zpet",
			version: 1,
			metadata: {
				id: "imported-archive-pet",
				name: "Imported Archive Pet",
				author: "",
				version: "",
				description: "",
			},
			suite: {
				name: "Imported Archive Pet",
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				appearanceRefs: {
					idle: { type: "package", assetId: "idle" },
					working: { type: "system", assetId: "default-pet/working" },
				},
				actionEditorActionGroupSettings: {},
				actionGroupMaterialPools: [
					{
						actionGroupId: "user-rest-phone-custom",
						coverAssetRef: { type: "package", assetId: "idle" },
						materialRefs: [
							{
								assetRef: { type: "package", assetId: "idle" },
								enabled: true,
								label: "Phone idle",
							},
						],
					},
				],
				createdActionGroups: [
					{
						id: "user-rest-phone-custom",
						stateGroupId: "free-activity",
						visualSlot: "rest-phone",
						assetRef: { type: "package", assetId: "idle" },
						durationMs: 7000,
						selectedAppliedActionId: null,
					},
				],
				galleryItems: [
					{
						id: "gallery-idle-candidate",
						name: "Idle candidate",
						originalImageName: "idle.webp",
						userImageName: "候选待机",
						assetRef: { type: "package", assetId: "idle" },
					},
				],
			},
			assets: {
				idle: {
					path: "assets/idle.webp",
					mime: "image/webp",
					size: idleBytes.byteLength,
				},
			},
		},
		assets: {
			idle: {
				path: "assets/idle.webp",
				mime: "image/webp",
				size: idleBytes.byteLength,
				bytes: idleBytes,
			},
		},
	};
}

function createPartiallyInvalidBundle(): PetSuitePackageBundle {
	const idleBytes = createWebpBytes();
	const invalidWorkingBytes = new Uint8Array([1, 2, 3, 4]);

	return {
		manifest: {
			format: "zpet",
			version: 1,
			metadata: {
				id: "partially-invalid-archive-pet",
				name: "Partially Invalid Archive Pet",
				author: "",
				version: "",
				description: "",
			},
			suite: {
				name: "Partially Invalid Archive Pet",
				restConfig: DEFAULT_PET_REST_CONFIG,
				appearanceSources: {},
				appearanceRefs: {
					idle: { type: "package", assetId: "idle" },
					working: { type: "package", assetId: "working" },
				},
				actionEditorActionGroupSettings: {},
				createdActionGroups: [],
				galleryItems: [],
			},
			assets: {
				idle: {
					path: "assets/idle.webp",
					mime: "image/webp",
					size: idleBytes.byteLength,
				},
				working: {
					path: "assets/working.webp",
					mime: "image/webp",
					size: invalidWorkingBytes.byteLength,
				},
			},
		},
		assets: {
			idle: {
				path: "assets/idle.webp",
				mime: "image/webp",
				size: idleBytes.byteLength,
				bytes: idleBytes,
			},
			working: {
				path: "assets/working.webp",
				mime: "image/webp",
				size: invalidWorkingBytes.byteLength,
				bytes: invalidWorkingBytes,
			},
		},
	};
}

describe("pet-suite-package-import", () => {
	it("installs package assets and imports the suite without changing the active suite", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		const importedPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		expect(importedPreferences).not.toBeNull();
		expect(importedPreferences?.suiteLibrary.activeSuiteId).toBe(
			preferences.suiteLibrary.activeSuiteId,
		);
		expect(importedPreferences?.suiteLibrary.suites).toHaveLength(2);
		expect(importedPreferences?.suiteLibrary.suites[1]).toMatchObject({
			id: "suite-1",
			name: "Imported Archive Pet",
			appearanceRefs: {
				idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
				working: { type: "system", assetId: "default-pet/working" },
			},
			createdActionGroups: [
				expect.objectContaining({
					id: "user-rest-phone-custom",
					assetRef: { type: "user", assetId: "user:imported/pkg-1/idle" },
					imageSrc: "asset://local/imported/pkg-1/idle.webp",
				}),
			],
		});
		expect(
			importedPreferences?.suiteLibrary.suites[1].actionGroups?.map(
				(group) => group.id,
			),
		).toEqual(["idle", "feedback-thinking", "user-rest-phone-custom"]);
		const importedActionGroupsV2 =
			importedPreferences?.suiteLibrary.suites[1].actionGroupsV2;
		const importedUserGroup = importedActionGroupsV2?.groups.find(
			(group) => group.id === "user-rest-phone-custom",
		);
		expect(importedActionGroupsV2?.version).toBe(2);
		expect(importedActionGroupsV2?.groups.map((group) => group.id)).toEqual([
			"idle",
			"feedback-thinking",
			"user-rest-phone-custom",
		]);
		expect(importedUserGroup).toMatchObject({
			id: "user-rest-phone-custom",
			source: "imported",
			visual: {
				slotRef: "rest-phone",
				materialPool: {
					materials: [
						{
							assetRef: {
								type: "user",
								assetId: "user:imported/pkg-1/idle",
							},
							enabled: true,
							label: "Phone idle",
						},
					],
				},
			},
		});
		expect(driver.assetWrites).toEqual([
			{ path: "imported/pkg-1/idle.webp", bytes: createWebpBytes() },
		]);
	});

	it("keeps pool-only installed assets playable with a stale registry and after reload", async () => {
		const bundle = createBundle();
		bundle.manifest.assets.variant = { ...bundle.manifest.assets.idle, path: 'assets/variant.webp' };
		bundle.assets.variant = { ...bundle.assets.idle, path: 'assets/variant.webp' };
		const pool = bundle.manifest.suite.actionGroupMaterialPools![0];
		pool.coverAssetRef = { type: 'package', assetId: 'variant' };
		pool.materialRefs = [{ assetRef: { type: 'package', assetId: 'variant' }, enabled: true }];
		const store = createStorageStub();
		const service = createPetPreferencesService({ storage: store, installedAssetRegistry: {} });
		const result = await importPetSuitePackageBundleWithResult(
			service.getSnapshot(), bundle, createDriver(), withPackageInstanceId('pool-only'),
		);
		expect(result.status).toBe('imported');
		if (result.status !== 'imported') throw new Error('import failed');
		const suite = result.preferences.suiteLibrary.suites.find(item => item.id === result.importedSuiteId)!;
		expect(suite.galleryItems).toHaveLength(1);
		service.appendImportedSuite(suite);
		service.setActiveSuiteId(suite.id);
		const active = service.getSnapshot();
		savePetPreferences(store, active);
		const loaded = loadPetPreferences(store);
		for (const preferences of [active, loaded]) {
			const group = createPetRuntimeProjectionFromPreferences(preferences).actionGroups.find(item => item.id === 'user-rest-phone-custom');
			expect(group?.materialPool.enabledMaterials).toEqual([
				expect.objectContaining({
					assetRef: { type: 'user', assetId: 'user:imported/pool-only/variant' },
					src: 'asset://local/imported/pool-only/variant.webp',
				}),
			]);
		}
		expect(JSON.stringify(exportActivePetSuitePackage(loaded).suite.actionGroupMaterialPools)).not.toContain('resolvedMaterialSources');
	});

	it("returns a low-sensitivity summary for imported packages", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		const result = await importPetSuitePackageArchiveWithResult(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		expect(result).toMatchObject({
			status: "imported",
			summary: {
				suiteName: "Imported Archive Pet",
				assetCount: 1,
				galleryItemCount: 1,
				materialPoolCount: 1,
				hasPreview: false,
			},
		});
	});

	it("imports an already parsed package bundle through the shared import service", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();

		const result = await importPetSuitePackageBundleWithResult(
			preferences,
			createBundle(),
			driver,
			withPackageInstanceId("pkg-1"),
		);

		expect(result).toMatchObject({
			status: "imported",
			summary: {
				suiteName: "Imported Archive Pet",
				assetCount: 1,
				galleryItemCount: 1,
				materialPoolCount: 1,
				hasPreview: false,
			},
			preferences: {
				suiteLibrary: {
					activeSuiteId: preferences.suiteLibrary.activeSuiteId,
					suites: [
						expect.any(Object),
						expect.objectContaining({
							id: "suite-1",
							appearanceRefs: {
								idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
								working: { type: "system", assetId: "default-pet/working" },
							},
						}),
					],
				},
			},
		});
		expect(driver.assetWrites).toEqual([
			{ path: "imported/pkg-1/idle.webp", bytes: createWebpBytes() },
		]);
	});

	it("drops the package persona unless the reviewed import explicitly trusts it", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const baseBundle = createBundle();
		const bundleWithPersona: PetSuitePackageBundle = {
			...baseBundle,
			manifest: {
				...baseBundle.manifest,
				suite: {
					...baseBundle.manifest.suite,
					aiPersona: {
						schemaVersion: 1,
						identity: { name: "小火花" },
						soul: { coreTraits: ["温柔"] },
						speechStyle: { tone: "元气" },
						memorySummary: "主人喜欢在深夜被提醒喝水。",
					},
				},
			},
		};

		const untrustedResult = await importPetSuitePackageBundleWithResult(
			preferences,
			bundleWithPersona,
			driver,
			withPackageInstanceId("pkg-1"),
		);
		const untrustedSuite = untrustedResult.status === "imported"
			? untrustedResult.preferences.suiteLibrary.suites.find(
					(suite) => suite.id === untrustedResult.importedSuiteId,
				)
			: undefined;

		expect(untrustedSuite).toMatchObject({ id: "suite-1" });
		expect(untrustedSuite).not.toHaveProperty("aiPersona");

		const trustedResult = await importPetSuitePackageBundleWithResult(
			preferences,
			bundleWithPersona,
			driver,
			{
				...withPackageInstanceId("pkg-2"),
				trustImportedPersona: true,
			},
		);
		const trustedSuite = trustedResult.status === "imported"
			? trustedResult.preferences.suiteLibrary.suites.find(
					(suite) => suite.id === trustedResult.importedSuiteId,
				)
			: undefined;

		expect(trustedSuite?.aiPersona).toMatchObject({
			identity: { name: "小火花" },
			soul: { coreTraits: ["温柔"] },
			speechStyle: { tone: "元气" },
		});
		expect(trustedSuite?.aiPersona).not.toHaveProperty("memorySummary");
	});

	it("reports when imported packages include a preview thumbnail", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const previewBytes = createWebpBytes();
		const archiveBytes = await serializePetSuitePackageArchive({
			...createBundle(),
			preview: {
				path: "thumbnails/preview.webp",
				mime: "image/webp",
				size: previewBytes.byteLength,
				bytes: previewBytes,
			},
		});

		const result = await importPetSuitePackageArchiveWithResult(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		expect(result).toMatchObject({
			status: "imported",
			summary: {
				suiteName: "Imported Archive Pet",
				assetCount: 1,
				galleryItemCount: 1,
				hasPreview: true,
			},
		});
	});

	it("can require package-backed appearance slots before installing assets", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		await expect(
			importPetSuitePackageArchiveWithResult(
				preferences,
				archiveBytes,
				driver,
				{
					...withPackageInstanceId("pkg-1"),
					requiredAppearanceSlots: ["idle", "rest-phone"],
				},
			),
		).resolves.toEqual({
			status: "failed",
			reason: "required-appearance-missing",
		});
		expect(driver.assetWrites).toEqual([]);

		await expect(
			importPetSuitePackageArchiveWithResult(
				preferences,
				archiveBytes,
				driver,
				{
					...withPackageInstanceId("pkg-1"),
					requiredAppearanceSlots: ["idle"],
				},
			),
		).resolves.toMatchObject({ status: "imported" });
	});

	it("precomputes transparent bounds for installed package assets", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());
		const precomputeTransparentBounds = vi.fn(async () => true);

		await importPetSuitePackageArchive(preferences, archiveBytes, driver, {
			...withPackageInstanceId("pkg-1"),
			precomputeTransparentBounds,
		});

		expect(precomputeTransparentBounds).toHaveBeenCalledWith(driver, {
			assetId: "user:imported/pkg-1/idle",
			src: "asset://local/imported/pkg-1/idle.webp",
		});
	});

	it("keeps package import successful when transparent bounds precompute fails", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());
		const precomputeTransparentBounds = vi.fn(async () => {
			throw new Error("geometry cache write failed");
		});

		const result = await importPetSuitePackageArchiveWithResult(
			preferences,
			archiveBytes,
			driver,
			{
				...withPackageInstanceId("pkg-1"),
				precomputeTransparentBounds,
			},
		);

		expect(result).toMatchObject({
			status: "imported",
			preferences: {
				suiteLibrary: {
					suites: [
						expect.any(Object),
						expect.objectContaining({
							id: "suite-1",
							name: "Imported Archive Pet",
						}),
					],
				},
			},
		});
		expect(driver.assetWrites).toEqual([
			{ path: "imported/pkg-1/idle.webp", bytes: createWebpBytes() },
		]);
	});

	it("adds imported package assets to the new suite-scoped gallery library", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		const importedPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		const importedSuite = importedPreferences?.suiteLibrary.suites.find(
			(suite) => suite.id === "suite-1",
		);

		expect(importedSuite?.galleryItems).toEqual([
			expect.objectContaining({
				id: "gallery-idle-candidate",
				name: "Idle candidate",
				userImageName: "候选待机",
				originalImageName: "idle.webp",
				src: "asset://local/imported/pkg-1/idle.webp",
				assetId: "user:imported/pkg-1/idle",
				suiteId: "suite-1",
			}),
		]);
		expectActiveDefaultSuiteGalleryProjection(importedPreferences?.galleryItems);
		expectActiveDefaultSuiteGalleryProjection(importedPreferences?.localAppState.galleryItems);
	});

	it("creates a new suite copy when importing the same package again", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		const firstImportPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		if (!firstImportPreferences) {
			throw new Error("Expected first suite package import to succeed");
		}

		const secondImportPreferences = await importPetSuitePackageArchive(
			firstImportPreferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-2"),
		);

		expect(secondImportPreferences?.suiteLibrary.activeSuiteId).toBe(
			firstImportPreferences.suiteLibrary.activeSuiteId,
		);
		expect(driver.assetWrites).toEqual([
			{ path: "imported/pkg-1/idle.webp", bytes: createWebpBytes() },
			{ path: "imported/pkg-2/idle.webp", bytes: createWebpBytes() },
		]);
		expect(secondImportPreferences?.suiteLibrary.suites).toHaveLength(3);
		expect(
			secondImportPreferences?.suiteLibrary.suites[2].galleryItems,
		).toHaveLength(1);
		expect(secondImportPreferences?.suiteLibrary.suites[2].appearanceRefs.idle).toEqual({
			type: "user",
			assetId: "user:imported/pkg-2/idle",
		});
		expectActiveDefaultSuiteGalleryProjection(secondImportPreferences?.galleryItems);
		expectActiveDefaultSuiteGalleryProjection(secondImportPreferences?.localAppState.galleryItems);
	});

	it("returns a low-sensitivity summary for repeated package imports", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		const firstImportResult = await importPetSuitePackageArchiveWithResult(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		if (firstImportResult.status !== "imported") {
			throw new Error("Expected first suite package import to succeed");
		}

		const secondImportResult = await importPetSuitePackageArchiveWithResult(
			firstImportResult.preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-2"),
		);

		expect(secondImportResult).toMatchObject({
			status: "imported",
			summary: {
				suiteName: "Imported Archive Pet",
				assetCount: 1,
				galleryItemCount: 1,
				hasPreview: false,
			},
		});
		expect(driver.assetWrites).toEqual([
			{ path: "imported/pkg-1/idle.webp", bytes: createWebpBytes() },
			{ path: "imported/pkg-2/idle.webp", bytes: createWebpBytes() },
		]);
	});

	it("keeps imported package assets resolvable after saving and switching to the imported suite", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createTauriLikeDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());
		const expectedImportedSrc =
			"asset://localhost/%2FUsers%2Fexample%2FLibrary%2FApplication%20Support%2Fcom.qzq.zpet%2Fpet-images%2Fimported%2Fpkg-1%2Fidle.webp";

		const importedPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-1"),
		);

		if (!importedPreferences) {
			throw new Error("Expected suite package import to succeed");
		}

		const importedSuite = importedPreferences.suiteLibrary.suites[1];
		expect(importedSuite.appearanceSources.idle).toBe(expectedImportedSrc);

		const service = createPetPreferencesService({
			storage: createStorageStub(),
		});
		service.replacePreferences(importedPreferences);
		const switchedPreferences = service.setActiveSuiteId("suite-1");
		const activeSuite = switchedPreferences.suiteLibrary.suites.find(
			(suite) => suite.id === "suite-1",
		);

		expect(activeSuite?.appearanceSources.idle).toBe(expectedImportedSrc);
		expect(switchedPreferences.appearanceSources.idle).toBe(
			expectedImportedSrc,
		);
		expect(switchedPreferences.galleryItems).toEqual([
			expect.objectContaining({
				id: "gallery-idle-candidate",
				src: expectedImportedSrc,
				suiteId: "suite-1",
			}),
		]);
		expect(switchedPreferences.localAppState.galleryItems).toEqual(
			switchedPreferences.galleryItems,
		);
	});

	it("rejects invalid archives before installing assets or appending suites", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();

		await expect(
			importPetSuitePackageArchive(
				preferences,
				new Uint8Array([1, 2, 3]),
				driver,
				withPackageInstanceId("pkg-1"),
			),
		).resolves.toBeNull();

		expect(driver.assetWrites).toEqual([]);
	});

	it("rejects unsafe package ids before installing assets or appending suites", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		await expect(
			importPetSuitePackageArchive(preferences, archiveBytes, driver, {
				createPackageInstanceId: () => "../pkg-1",
			}),
		).resolves.toBeNull();

		expect(driver.assetWrites).toEqual([]);
	});

	it("returns null when asset installation fails before appending suites", async () => {
		const preferences = sanitizePetPreferences({});
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		await expect(
			importPetSuitePackageArchive(
				preferences,
				archiveBytes,
				createFailingWriteDriver(),
				withPackageInstanceId("pkg-1"),
			),
		).resolves.toBeNull();
	});

	it("rejects invalid package assets before installing any archive payload", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(
			createPartiallyInvalidBundle(),
		);

		await expect(
			importPetSuitePackageArchive(preferences, archiveBytes, driver, {
				...withPackageInstanceId("pkg-1"),
			}),
		).resolves.toBeNull();

		expect(driver.assetWrites).toEqual([]);
		expect(driver.assetDeletes).toEqual([]);
	});
});
