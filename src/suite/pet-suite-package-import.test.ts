import { describe, expect, it, vi } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import "./pet-single-page-clips.test-setup";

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
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import { createAppDataAssetGeometryResolver, precomputeAppDataAssetTransparentBounds } from "../asset-store/pet-app-data-asset-geometry";
import { PET_ASSET_GEOMETRY_ALGORITHM_VERSION } from "../asset-store/pet-asset-geometry";
import {
	resolvePetVisiblePixelRatioFromImageData,
	resolvePetVisualBoundsFromImageData,
} from "../asset-store/pet-geometry";
import { buildInstalledUserAssetRegistry } from "../asset-store/pet-installed-asset-store";
import { sanitizePetPreferences, loadPetPreferences, savePetPreferences, exportActivePetSuitePackage, importPetSuitePackage } from "../state/pet-preferences";
import { createEditablePetPreferences } from "../state/editable-pet-test-fixture";
import { projectPetSuitePolicy } from "./pet-suite-policy";
import { createPetRuntimeProjectionFromPreferences } from "../pet-app/runtime-projection";
import { createPetPreferencesService } from "../state/pet-preferences-service";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	parsePetSuitePackageArchive,
	serializePetSuitePackageArchive,
} from "./pet-suite-package-archive";
import type { PetSuitePackageBundle } from "./pet-suite-package-bundle";
import type { PetSuitePackageManifest } from "./pet-suite-package-manifest";
import { createPetSuiteClipPackageFixture } from "./pet-suite-clip-package-fixture";
import {
	createFixtureActionGroup,
	createFixtureActionRoute,
	createPetSuitePackageManifestFixture,
	createSanitizedFixtureActionRoutes,
	createSingleMaterial,
} from "./pet-suite-package-manifest-fixture";
import {
	exportActivePetSuitePackageArchive,
	importPetSuitePackageArchive,
	importPetSuitePackageArchiveWithResult,
	importPetSuitePackageBundleWithResult,
} from "../state/pet-preferences-package-io";
import type { PetSuitePackageExportDriver } from "./pet-suite-package-export";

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

function createExportDriver(): PetSuitePackageExportDriver {
	return {
		async readIndexJson() {
			return JSON.stringify({
				version: 1,
				assets: [
					{
						assetId: "user:upload/custom-idle",
						src: "asset://local/uploads/custom-idle.webp",
						mime: "image/webp",
						size: createWebpBytes().byteLength,
						source: "upload",
					},
					{
						assetId: "user:upload/v2-rest",
						src: "asset://local/uploads/v2-rest.webp",
						mime: "image/webp",
						size: createWebpBytes(2, 2).byteLength,
						source: "upload",
					},
				],
			});
		},
		async readAssetBytes(asset) {
			return asset.assetId.endsWith("v2-rest") ? createWebpBytes(2, 2) : createWebpBytes();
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
		manifest: createPetSuitePackageManifestFixture({
			metadata: { id: "imported-archive-pet", name: "Imported Archive Pet" },
			suiteName: "Imported Archive Pet",
			actionGroups: {
				version: 2,
				groups: [
					createFixtureActionGroup({
						id: "idle",
						stateGroupId: "idle",
						slotRef: "idle",
						materials: [createSingleMaterial({ type: "package", assetId: "idle" })],
						source: "system",
						returnTarget: "idle",
						durationMs: 5_000,
					}),
					createFixtureActionGroup({
						id: "user-rest-phone-custom",
						stateGroupId: "free-activity",
						slotRef: "free-activity",
						materials: [createSingleMaterial({ type: "package", assetId: "idle" }, { label: "Phone idle" })],
						durationMs: 7_000,
					}),
				],
			},
			actionRoutes: createSanitizedFixtureActionRoutes([
				createFixtureActionRoute("scheduler.free-activity", { type: "single", actionGroupId: "user-rest-phone-custom" }, "idle"),
				createFixtureActionRoute("pet-click.body", { type: "single", actionGroupId: "idle" }, "previous"),
			]),
			galleryItems: [
				{
					id: "gallery-idle-candidate",
					name: "Idle candidate",
					originalImageName: "idle.webp",
					userImageName: "候选待机",
					assetRef: { type: "package", assetId: "idle" },
				},
			],
		}),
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
		manifest: createPetSuitePackageManifestFixture({
			metadata: { id: "partially-invalid-archive-pet", name: "Partially Invalid Archive Pet" },
			suiteName: "Partially Invalid Archive Pet",
			appearanceRefs: {
				idle: { type: "package", assetId: "idle" },
				working: { type: "package", assetId: "working" },
			},
			assets: {
				idle: { path: "assets/idle.webp", mime: "image/webp", size: idleBytes.byteLength },
				working: { path: "assets/working.webp", mime: "image/webp", size: invalidWorkingBytes.byteLength },
			},
		}),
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
	const examplePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=";
	const exampleCrop = { x: 0.2, y: 0.1, width: 0.4, height: 0.4 };

	it("installs the generated avatar in the package transaction and preserves its editable source on export", async () => {
		const driver = createDriver();
		const generate = vi.fn(async () => ({ dataUrl: examplePng, crop: exampleCrop }));
		const bundle = createBundle();
		// An author may already use the preferred derived asset name.
		bundle.assets["auto-avatar"] = { ...bundle.assets.idle, path: "assets/auto-avatar.webp" };
		bundle.manifest.assets["auto-avatar"] = { ...bundle.manifest.assets.idle, path: "assets/auto-avatar.webp" };
		bundle.manifest.suite.appearanceRefs.working = { type: "package", assetId: "auto-avatar" };
		const archive = await serializePetSuitePackageArchive(bundle);
		const result = await importPetSuitePackageArchiveWithResult(sanitizePetPreferences({}), archive, driver, {
			...withPackageInstanceId("generated"), generateMissingAvatar: generate,
		});
		if (result.status !== "imported") throw new Error("Expected the package to install");
		const suite = result.preferences.suiteLibrary.suites.find((candidate) => candidate.id === result.importedSuiteId)!;
		const assetId = "user:imported/generated/auto-avatar-2";
		expect(generate).toHaveBeenCalledWith(suite.appearanceSources.idle);
		expect(suite.avatar).toEqual({
			schemaVersion: 1, assetRef: { type: "user", assetId },
			source: { assetRef: suite.appearanceRefs.idle, crop: exampleCrop },
		});
		expect(suite.galleryItems.map((item) => item.assetId)).toContain(assetId);
		expect(JSON.parse((await driver.readIndexJson())!).assets).toContainEqual(expect.objectContaining({
			assetId, packageId: "generated", mime: "image/png",
		}));

		const exported = await exportActivePetSuitePackageArchive(result.preferences, {
			readIndexJson: driver.readIndexJson,
			async readAssetBytes(entry) {
				return driver.assetWrites.find((write) => write.path === entry.installedPath)?.bytes ?? null;
			},
		}, suite.id);
		expect(exported).not.toBeNull();
		const shared = (await parsePetSuitePackageArchive(exported!))!.manifest.suite;
		expect(shared.galleryItems.find(item => item.assetRef?.assetId === "auto-avatar-2")?.id)
			.toBe("gallery-auto-avatar-2");
		expect(JSON.stringify(shared)).not.toContain("user:imported/");
		expect(JSON.stringify(shared.galleryItems)).not.toContain(suite.id);
		const again = await importPetSuitePackageArchiveWithResult(sanitizePetPreferences({}), exported!, createDriver(), {
			...withPackageInstanceId("again"), generateMissingAvatar: generate,
		});
		if (again.status !== "imported") throw new Error("Expected the re-export to install");
		const reimported = again.preferences.suiteLibrary.suites.find((candidate) => candidate.id === again.importedSuiteId)!;
		expect(reimported.avatar?.source).toEqual({ assetRef: reimported.appearanceRefs.idle, crop: exampleCrop });
		expect(generate).toHaveBeenCalledTimes(1);
	});

	it("preserves a missing avatar for bundle restores and completes new installs when the crop cannot be generated", async () => {
		const generate = vi.fn(async () => { throw new Error("unreadable image"); });
		for (const options of [{}, { generateMissingAvatar: generate }]) {
			const driver = createDriver();
			const result = await importPetSuitePackageBundleWithResult(sanitizePetPreferences({}), createBundle(), driver, {
				...withPackageInstanceId("missing"), ...options,
			});
			if (result.status !== "imported") throw new Error("Expected the package to install");
			const suite = result.preferences.suiteLibrary.suites.find((candidate) => candidate.id === result.importedSuiteId)!;
			expect(suite.avatar).toBeUndefined();
			expect(driver.assetWrites).toHaveLength(1);
		}
		expect(generate).toHaveBeenCalledTimes(1);
	});

	it.each([
		[{ replaceSuiteId: "missing-suite" }, "suite-not-found"],
		[{ suiteId: "default-suite" }, "suite-protected"],
		[{ replaceSuiteId: " default-suite " }, "suite-protected"],
		[{ suiteId: "new-pet", replaceSuiteId: "default-suite" }, "suite-protected"],
		[{ suiteId: "default-suite", replaceSuiteId: "user-suite" }, "suite-protected"],
		[{ suiteId: "user-suite" }, "invalid-arguments"],
	])("rejects an invalid install target %j before staging assets", async (target, reason) => {
		const preferences = createEditablePetPreferences();
		const before = structuredClone(preferences);
		const driver = createDriver();
		const generate = vi.fn(async () => ({ dataUrl: examplePng, crop: exampleCrop }));
		const bundle = createBundle();
		const archive = await serializePetSuitePackageArchive(bundle);
		const options = { ...target, generateMissingAvatar: generate };
		const failure = { status: "failed", reason };
		expect(await importPetSuitePackageBundleWithResult(preferences, bundle, driver, options)).toEqual(failure);
		expect(await importPetSuitePackageArchiveWithResult(preferences, archive, driver, options)).toEqual(failure);
		expect(importPetSuitePackage(preferences, exportActivePetSuitePackage(preferences), target)).toBeNull();

		expect(driver.assetWrites).toEqual([]);
		expect(driver.assetDeletes).toEqual([]);
		expect(await driver.readIndexJson()).toBeNull();
		expect(generate).not.toHaveBeenCalled();
		expect(preferences).toEqual(before);
	});

	it("stages replacement of the active suite without restoring the old avatar or gallery projections", async () => {
		const preferences = createEditablePetPreferences({
			galleryItems: [{ id: 'previous', name: 'Previous', originalImageName: 'old.png', userImageName: '',
				assetId: 'user:upload/previous', src: 'asset://local/uploads/old.png' }],
		});
		const suiteId = preferences.suiteLibrary.activeSuiteId;
		expect(preferences.avatar).toBeDefined();
		expect(preferences.galleryItems.length).toBeGreaterThan(0);

		const result = await importPetSuitePackageBundleWithResult(preferences, createBundle(), createDriver(), {
			...withPackageInstanceId("replacement"),
			replaceSuiteId: suiteId,
		});
		if (result.status !== "imported") throw new Error("Expected the package to install");
		const suite = result.preferences.suiteLibrary.suites.find((candidate) => candidate.id === suiteId)!;
		expect(result.preferences.suiteLibrary.activeSuiteId).toBe(suiteId);
		expect(suite.avatar).toBeUndefined();
		expect(suite.galleryItems.map((item) => item.assetId)).toEqual(["user:imported/replacement/idle"]);
		expect(result.preferences.galleryItems).toEqual(suite.galleryItems);
	});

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
			importedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
			appearanceRefs: {
				idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
				working: { type: "system", assetId: "default-pet/working" },
			},
		});
		const importedActionGroupsV2 =
			importedPreferences?.suiteLibrary.suites[1].actionGroupsV2;
		const importedUserGroup = importedActionGroupsV2?.groups.find(
			(group) => group.id === "user-rest-phone-custom",
		);
		expect(importedActionGroupsV2?.version).toBe(2);
		expect(importedActionGroupsV2?.groups.map((group) => group.id)).toEqual([
			"idle",
			"user-rest-phone-custom",
		]);
		expect(importedUserGroup).toMatchObject({
			id: "user-rest-phone-custom",
			source: "imported",
			visual: {
				slotRef: "free-activity",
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
		// Canonical routes survive the import; the package asset rewrite only
		// touches material refs, never route relations.
		expect(
			importedPreferences?.suiteLibrary.suites[1].actionRoutes?.routes.map(
				(route) => [route.trigger.token, route.selection.type],
			),
		).toEqual([
			["scheduler.free-activity", "single"],
			["pet-click.body", "single"],
		]);
		expect(driver.assetWrites).toEqual([
			{ path: expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
		]);
	});

	it("keeps independent user identities for repeated same-name imports", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());

		const firstImport = await importPetSuitePackageArchiveWithResult(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-dup-1"),
		);
		const secondImport = await importPetSuitePackageArchiveWithResult(
			firstImport.status === "imported" ? firstImport.preferences : preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-dup-2"),
		);

		if (firstImport.status !== "imported" || secondImport.status !== "imported") {
			throw new Error("both duplicate imports should succeed");
		}
		expect(firstImport.summary.suiteName).toBe("Imported Archive Pet");
		expect(secondImport.summary.suiteName).toBe("Imported Archive Pet");
		expect(secondImport.importedSuiteId).not.toBe(firstImport.importedSuiteId);
		expect(
			secondImport.preferences.suiteLibrary.suites.map((suite) => suite.name),
		).toEqual(["猫娘小Z", "Imported Archive Pet", "Imported Archive Pet"]);
	});

	it("imports the official v4 artwork twice as independently editable pets despite ownership claims", async () => {
		const storage = createStorageStub();
		const service = createPetPreferencesService({ storage });
		const original = service.getSnapshot();
		const builtin = original.suiteLibrary.suites[0];
		const archive = await exportActivePetSuitePackageArchive(original, createExportDriver());
		const entries = unzipSync(archive!);
		const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
		expect(manifest.suite).not.toHaveProperty("provenance");
		manifest.metadata.id = builtin.id;
		const driver = createDriver();
		for (const provenance of [{ type: "builtin" }, { type: "template-seeded", templateId: "default-pet", templateVersion: 11 }]) {
			manifest.suite.provenance = provenance;
			entries["manifest.json"] = strToU8(JSON.stringify(manifest));
			const result = await importPetSuitePackageArchiveWithResult(service.getSnapshot(), zipSync(entries), driver, {
				...withPackageInstanceId(provenance.type), trustImportedPersona: true,
			});
			if (result.status !== "imported") throw new Error(JSON.stringify(result));
			const { suiteLibrary } = result.preferences;
			const imported = suiteLibrary.suites.find(item => item.id === result.importedSuiteId)!;
			expect(imported).toMatchObject({ name: builtin.name, provenance: { type: "imported" }, aiPersona: builtin.aiPersona });
			expect(projectPetSuitePolicy(imported, suiteLibrary)).toMatchObject({ canEdit: true, canDelete: true, canDuplicate: true });
			service.appendImportedSuite(imported);
		}
		const library = service.getSnapshot().suiteLibrary;
		expect(library.activeSuiteId).toBe(builtin.id);
		expect(library.suites.map(item => item.provenance?.type)).toEqual(["builtin", "imported", "imported"]);
		const [, first, second] = library.suites;
		expect(first.id).not.toBe(second.id);
		expect(first.clips!.ice.pages).not.toEqual(second.clips!.ice.pages);
		service.setActiveSuiteId(first.id);
		service.renameActiveSuite("定制副本");
		expect(service.getSnapshot().suiteLibrary.suites.map(suite => suite.name)).toEqual([builtin.name, "定制副本", builtin.name]);
		service.deleteSuite(first.id);
		service.deleteSuite(second.id);
		expect(loadPetPreferences(storage).suiteLibrary).toEqual(original.suiteLibrary);
	});

	it("restores the package chat stage profile on the imported suite", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		bundle.manifest.suite.chatStage = {
			schemaVersion: 1,
			scaleMultiplier: 1.25,
			offsetX: -0.15,
			offsetY: 0.1,
		};
		const archiveBytes = await serializePetSuitePackageArchive(bundle);

		const importedPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-chat-stage"),
		);

		expect(importedPreferences).not.toBeNull();
		const importedSuite = importedPreferences?.suiteLibrary.suites[1];
		expect(importedSuite?.chatStage).toEqual({
			schemaVersion: 1,
			scaleMultiplier: 1.25,
			offsetX: -0.15,
			offsetY: 0.1,
		});
		// Existing suites keep working without any chat stage override.
		expect(importedPreferences?.suiteLibrary.suites[0]).not.toHaveProperty("chatStage");
	});

	it("restores the package speech pose config on the imported suite", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		bundle.manifest.suite.speechPose = {
			version: 1,
			actionGroupIds: ["user-rest-phone-custom", "idle"],
			frequency: "paragraph",
		};
		const archiveBytes = await serializePetSuitePackageArchive(bundle);

		const importedPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-speech-pose"),
		);

		expect(importedPreferences).not.toBeNull();
		const importedSuite = importedPreferences?.suiteLibrary.suites[1];
		expect(importedSuite?.speechPose).toEqual({
			version: 1,
			actionGroupIds: ["user-rest-phone-custom", "idle"],
			frequency: "paragraph",
		});
		// The imported config is an independent copy, not the manifest's array.
		expect(importedSuite?.speechPose?.actionGroupIds).not.toBe(bundle.manifest.suite.speechPose?.actionGroupIds);
		// Existing suites keep working as if speaking was never configured.
		expect(importedPreferences?.suiteLibrary.suites[0]).not.toHaveProperty("speechPose");
	});

	it("keeps an explicitly unbound package speech pose after import", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		bundle.manifest.suite.speechPose = { version: 1, actionGroupIds: [], frequency: "reply" };
		const archiveBytes = await serializePetSuitePackageArchive(bundle);

		const importedPreferences = await importPetSuitePackageArchive(
			preferences,
			archiveBytes,
			driver,
			withPackageInstanceId("pkg-speech-unbound"),
		);

		// Unbound stays unbound; it never collapses back to "never configured".
		expect(importedPreferences?.suiteLibrary.suites[1]?.speechPose).toEqual({
			version: 1,
			actionGroupIds: [],
			frequency: "reply",
		});
	});

	it("refuses packages with a declared but invalid speech pose config", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		bundle.manifest.suite.speechPose = {
			version: 1,
			actionGroupIds: ["idle"],
			frequency: "sentence",
		} as never;
		const archiveBytes = await serializePetSuitePackageArchive(bundle);

		await expect(
			importPetSuitePackageArchiveWithResult(preferences, archiveBytes, driver, withPackageInstanceId("pkg-1")),
		).resolves.toEqual({
			status: "failed",
			reason: "invalid-speech-pose",
		});
		expect(driver.assetWrites).toEqual([]);
	});

	it("refuses packages whose speech pose candidates point at missing action groups", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		bundle.manifest.suite.speechPose = { version: 1, actionGroupIds: ["idle", "missing-group"], frequency: "reply" };
		const archiveBytes = await serializePetSuitePackageArchive(bundle);

		await expect(
			importPetSuitePackageArchiveWithResult(preferences, archiveBytes, driver, withPackageInstanceId("pkg-1")),
		).resolves.toEqual({
			status: "failed",
			reason: "invalid-speech-pose",
		});
		expect(driver.assetWrites).toEqual([]);
	});

	it("keeps pool-only installed assets playable with a stale registry and after reload", async () => {
		const bundle = createBundle();
		bundle.manifest.assets.variant = { ...bundle.manifest.assets.idle, path: 'assets/variant.webp' };
		bundle.assets.variant = { ...bundle.assets.idle, path: 'assets/variant.webp' };
		const poolOnlyGroups = bundle.manifest.suite.actionGroups.groups.map((group) =>
			group.id === 'user-rest-phone-custom'
				? {
						...group,
						visual: {
							...group.visual,
							materialPool: {
								materials: [createSingleMaterial({ type: 'package', assetId: 'variant' })],
							},
						},
					}
				: group,
		);
		bundle.manifest.suite.actionGroups = { version: 2, groups: poolOnlyGroups };
		const store = createStorageStub();
		const service = createPetPreferencesService({ storage: store, installedAssetRegistry: {} });
		const result = await importPetSuitePackageBundleWithResult(
			service.getSnapshot(), bundle, createDriver(), withPackageInstanceId('pool-only'),
		);
		expect(result.status).toBe('imported');
		if (result.status !== 'imported') throw new Error('import failed');
		const suite = result.preferences.suiteLibrary.suites.find(item => item.id === result.importedSuiteId)!;
		expect(suite.galleryItems).toHaveLength(2);
		expect(suite.galleryItems.map((item) => item.assetId)).toEqual(
		expect.arrayContaining([
			'user:imported/pool-only/idle',
			'user:imported/pool-only/variant',
		]),
		);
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
					src: expect.stringMatching(/^asset:\/\/local\/imported\/pool-only\/variant\.[a-f0-9]{32}\.webp$/),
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
				routeCount: 2,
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
				routeCount: 2,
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
			{ path: expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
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
						soul: { personality: "温柔" },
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
			soul: { personality: "温柔" },
			speechStyle: { tone: "元气" },
		});
		expect(trustedSuite?.aiPersona).not.toHaveProperty("memorySummary");
	});

	it.each([
		{ field: "atMs", cue: { atMs: 292, text: "太迟了。" } },
		{ field: "revealPoints[1].atMs", cue: { atMs: 10, text: "太迟了。", revealPoints: [
			{ graphemeIndex: 1, atMs: 11 }, { graphemeIndex: 2, atMs: 292 },
		] } },
		{ field: "bubblePlacement.tip.x", cue: { atMs: 10, text: "向右看。",
			bubblePlacement: { center: { x: 0.42, y: 0.40 }, tip: { x: 1.1, y: 0.48 } },
		} },
	])("locates a refused action cue $field before installing archive or bundle assets", async ({ field, cue }) => {
		const entries = createPetSuiteClipPackageFixture();
		const validBundle = await parsePetSuitePackageArchive(zipSync(entries));
		expect(validBundle).not.toBeNull();
		const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as PetSuitePackageManifest;
		manifest.suite.actionGroups.groups[1].lines = [{
			trigger: "scheduler.free-activity", materialId: "open-gift", clipId: "gift",
			cues: [cue],
		}];
		entries['manifest.json'] = strToU8(JSON.stringify(manifest));
		const driver = createDriver();
		const preferences = sanitizePetPreferences({});
		const expected = {
			status: "failed", reason: "invalid-manifest",
			issue: { code: "invalid-action-text", actionGroupId: "break", materialId: "open-gift", path: `suite.actionGroups.groups[1].lines[0].cues[0].${field}` },
		};
		expect(await importPetSuitePackageArchiveWithResult(preferences, zipSync(entries), driver, {})).toEqual(expected);
		expect(await importPetSuitePackageBundleWithResult(preferences, { ...validBundle!, manifest }, driver, {})).toEqual(expected);
		expect(driver.assetWrites).toEqual([]);
	});

	it("keeps v3 still lines readable and locates a misplaced bubble placement", async () => {
		const entries = createPetSuiteClipPackageFixture(3);
		const manifest = JSON.parse(strFromU8(entries["manifest.json"])) as PetSuitePackageManifest;
		const line = { trigger: "scheduler.free-activity" as const, materialId: "hold-gift", text: "开场" };
		const group = manifest.suite.actionGroups.groups[1];
		group.lines = [line];
		entries["manifest.json"] = strToU8(JSON.stringify(manifest));
		const parsed = await parsePetSuitePackageArchive(zipSync(entries));
		expect(parsed?.manifest.suite.actionGroups.groups[1].lines).toEqual([line]);

		Object.assign(line, { bubblePlacement: { center: { x: 0.42, y: 0.4 }, tip: { x: 0.64, y: 0.48 } } });
		entries["manifest.json"] = strToU8(JSON.stringify(manifest));
		const driver = createDriver();
		const result = await importPetSuitePackageArchiveWithResult(sanitizePetPreferences({}), zipSync(entries), driver, {});
		expect(result).toEqual({
			status: "failed", reason: "invalid-manifest",
			issue: { code: "invalid-action-text", actionGroupId: "break", materialId: "hold-gift", path: "suite.actionGroups.groups[1].lines[0].bubblePlacement" },
		});
		expect(driver.assetWrites).toEqual([]);
	});

	it("round-trips automatic, positioned and pinned cues through v4 export and import", async () => {
		const entries = createPetSuiteClipPackageFixture();
		const manifest = JSON.parse(strFromU8(entries["manifest.json"])) as PetSuitePackageManifest;
		const placement = { center: { x: 0.42, y: 0.4 }, tip: { x: 0.64, y: 0.48 } };
		manifest.suite.actionGroups.groups[1].lines = [{
			trigger: "scheduler.free-activity", materialId: "open-gift", clipId: "gift",
			cues: [
				{ atMs: 0, text: "开场" },
				{ atMs: 10, text: "抬起头", bubblePlacement: placement },
				{ atMs: 100, text: "抬起头", revealPoints: [{ graphemeIndex: 1, atMs: 125 }] },
				{ atMs: 200, text: "抬起头", revealPoints: [{ graphemeIndex: 2, atMs: 225 }],
					bubblePlacement: { center: { x: -1, y: 2 }, tip: { x: 1, y: 0 } } },
			],
		}];
		const expected = manifest.suite.actionGroups.groups[1].lines;
		entries["manifest.json"] = strToU8(JSON.stringify(manifest));
		const archive = zipSync(entries);
		const driver = createDriver();
		const imported = await importPetSuitePackageArchiveWithResult(
			sanitizePetPreferences({}), archive, driver, withPackageInstanceId("bubble-roundtrip"),
		);
		if (imported.status !== "imported") throw new Error("Expected bubble placement import");
		const suite = imported.preferences.suiteLibrary.suites.find((candidate) => candidate.id === imported.importedSuiteId)!;
		expect(suite.actionGroupsV2?.groups.find((group) => group.id === "break")?.lines).toEqual(expected);
		const exported = await exportActivePetSuitePackageArchive(imported.preferences, {
			readIndexJson: driver.readIndexJson,
			async readAssetBytes(asset) {
				return driver.assetWrites.find(({ path }) => driver.assetPathToSrc(path) === asset.src)?.bytes ?? null;
			},
		}, imported.importedSuiteId);
		if (!exported) throw new Error("Expected bubble placement export");
		const bundle = await parsePetSuitePackageArchive(exported);
		expect(bundle?.manifest.version).toBe(4);
		expect(bundle?.manifest.suite.actionGroups.groups.find((group) => group.id === "break")?.lines).toEqual(expected);
		const reimported = await importPetSuitePackageArchiveWithResult(
			imported.preferences, exported, driver, withPackageInstanceId("bubble-reimport"),
		);
		if (reimported.status !== "imported") throw new Error("Expected bubble placement reimport");
		const reimportedSuite = reimported.preferences.suiteLibrary.suites.find((candidate) => candidate.id === reimported.importedSuiteId);
		expect(reimportedSuite?.actionGroupsV2?.groups.find((group) => group.id === "break")?.lines).toEqual(expected);
	});

	it("preserves multiline personality through archive export and trusted import", async () => {
		const basePreferences = createEditablePetPreferences();
		const personality = "有点嘴硬；被夸会开心。\n\n忙时安静陪着，喜欢雨天。 🐈";
		const activeSuiteId = basePreferences.suiteLibrary.activeSuiteId;
		const preferences = {
			...basePreferences,
			suiteLibrary: {
				...basePreferences.suiteLibrary,
				suites: basePreferences.suiteLibrary.suites.map((suite) => suite.id === activeSuiteId
					? {
							...suite,
							aiPersona: {
								schemaVersion: 1 as const,
								identity: { name: "Synthetic Archive Pet" },
								soul: { personality },
								speechStyle: { tone: "轻快" },
								memorySummary: "Synthetic private memory stays local.",
							},
						}
						: suite),
			},
		};

		const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createExportDriver());
		expect(archiveBytes).not.toBeNull();
		if (archiveBytes === null) {
			throw new Error("Expected synthetic personality archive bytes");
		}

		const exportedBundle = await parsePetSuitePackageArchive(archiveBytes);
		expect(exportedBundle?.manifest.suite.aiPersona?.soul.personality).toBe(personality);
		expect(exportedBundle?.manifest.suite.aiPersona?.soul).not.toHaveProperty("coreTraits");
		expect(exportedBundle?.manifest.suite.aiPersona).not.toHaveProperty("memorySummary");

		const result = await importPetSuitePackageArchiveWithResult(
			sanitizePetPreferences({}),
			archiveBytes,
			createDriver(),
			{ ...withPackageInstanceId("pkg-multiline-personality"), trustImportedPersona: true },
		);
		expect(result.status).toBe("imported");
		if (result.status !== "imported") {
			throw new Error("Expected synthetic personality import to succeed");
		}
		const importedSuite = result.preferences.suiteLibrary.suites.find(
			(suite) => suite.id === result.importedSuiteId,
		);
		expect(importedSuite?.aiPersona?.soul.personality).toBe(personality);
		expect(importedSuite?.aiPersona?.soul).not.toHaveProperty("coreTraits");
		expect(importedSuite?.aiPersona).not.toHaveProperty("memorySummary");
	});

	it("converts a trusted legacy coreTraits persona during v2 package import", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const baseBundle = createBundle();
		const legacyPersona = {
			schemaVersion: 1,
			identity: { name: "小火花" },
			soul: { coreTraits: ["有点嘴硬；会装作不在意。", "你忙时会安静陪着。"] },
			speechStyle: { tone: "轻快" },
		} as unknown as NonNullable<PetSuitePackageBundle["manifest"]["suite"]["aiPersona"]>;
		const legacyBundle: PetSuitePackageBundle = {
			...baseBundle,
			manifest: {
				...baseBundle.manifest,
				suite: { ...baseBundle.manifest.suite, aiPersona: legacyPersona },
			},
		};

		const result = await importPetSuitePackageBundleWithResult(
			preferences,
			legacyBundle,
			driver,
			{ ...withPackageInstanceId("pkg-legacy-persona"), trustImportedPersona: true },
		);
		const importedSuite = result.status === "imported"
			? result.preferences.suiteLibrary.suites.find((suite) => suite.id === result.importedSuiteId)
			: undefined;

		expect(importedSuite?.aiPersona?.soul.personality)
			.toBe("有点嘴硬；会装作不在意。\n你忙时会安静陪着。");
		expect(importedSuite?.aiPersona?.soul).not.toHaveProperty("coreTraits");
	});

	it("drops the package knowledge skill unless the reviewed import explicitly trusts it", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const baseBundle = createBundle();
		const bundleWithKnowledge: PetSuitePackageBundle = {
			...baseBundle,
			manifest: {
				...baseBundle.manifest,
				suite: {
					...baseBundle.manifest.suite,
					knowledgeSkill: {
						schemaVersion: 1,
						kind: "lore",
						text: "# 星穹列车\n\n流萤的虚构经历。",
						source: "作者手记",
						spoilerPolicy: "safe",
					},
				},
			},
		};

		const untrustedResult = await importPetSuitePackageBundleWithResult(
			preferences,
			bundleWithKnowledge,
			driver,
			withPackageInstanceId("pkg-1"),
		);
		const untrustedSuite = untrustedResult.status === "imported"
			? untrustedResult.preferences.suiteLibrary.suites.find(
					(suite) => suite.id === untrustedResult.importedSuiteId,
				)
			: undefined;

		expect(untrustedSuite).toMatchObject({ id: "suite-1" });
		expect(untrustedSuite).not.toHaveProperty("knowledgeSkill");

		const trustedResult = await importPetSuitePackageBundleWithResult(
			preferences,
			bundleWithKnowledge,
			driver,
			{
				...withPackageInstanceId("pkg-2"),
				trustImportedKnowledgeSkill: true,
			},
		);
		const trustedSuite = trustedResult.status === "imported"
			? trustedResult.preferences.suiteLibrary.suites.find(
					(suite) => suite.id === trustedResult.importedSuiteId,
				)
			: undefined;

		expect(trustedSuite?.knowledgeSkill).toEqual({
			schemaVersion: 1,
			kind: "lore",
			text: "# 星穹列车\n\n流萤的虚构经历。",
			source: "作者手记",
			spoilerPolicy: "safe",
		});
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
					requiredAppearanceSlots: ["idle", "free-activity"],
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
			asset: expect.objectContaining({
				assetId: "user:imported/pkg-1/idle",
				src: `asset://local/${driver.assetWrites[0]!.path}`,
			}),
			bytes: createWebpBytes(),
		});
	});

	it("reopens a transparent PNG imported through the normal package path with cached geometry", async () => {
		// 4×3 RGBA PNG, with two opaque pixels in the middle row and transparent margins.
		const bytes = Uint8Array.from(Buffer.from(
			"iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAYAAAC09K7GAAAAF0lEQVR4nGO4EZjHgIxhjP9QzMCArgIAJSEVE621HtsAAAAASUVORK5CYII=",
			"base64",
		));
		const bundle = createBundle();
		const assetFile = { path: "assets/idle.png", mime: "image/png" as const, size: bytes.byteLength };
		bundle.manifest.assets.idle = assetFile;
		bundle.assets.idle = { ...assetFile, bytes };
		const archiveBytes = await serializePetSuitePackageArchive(bundle);
		const driver = createDriver();

		// Vitest's Node environment supplies decoded RGBA at the browser Canvas boundary.
		const loadGeometry = vi.fn(async (input: Uint8Array, _mime: string, alphaThreshold: number) => {
			const imageSize = { width: 4, height: 3 };
			const png = Buffer.from(input);
			const scanlines = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
			const rgba = new Uint8ClampedArray(48);
			for (let row = 0; row < imageSize.height; row += 1) {
				rgba.set(scanlines.subarray(row * 17 + 1, (row + 1) * 17), row * 16);
			}
			const bounds = resolvePetVisualBoundsFromImageData(rgba, imageSize.width, imageSize.height, alphaThreshold);
			const visiblePixelRatio = resolvePetVisiblePixelRatioFromImageData(rgba, imageSize.width, imageSize.height, alphaThreshold);
			return bounds && visiblePixelRatio !== null ? { imageSize, bounds, visiblePixelRatio } : null;
		});
		const imported = await importPetSuitePackageArchiveWithResult(sanitizePetPreferences({}), archiveBytes, driver, {
			...withPackageInstanceId("pkg-1"),
			precomputeTransparentBounds: (store, request) =>
				precomputeAppDataAssetTransparentBounds(store, request, loadGeometry),
		});
		expect(imported.status).toBe("imported");

		const index = await loadAppDataAssetStoreIndex(driver);
		const [asset] = index.assets;
		const sha256 = createHash("sha256").update(bytes).digest("hex");
		const geometry = {
			imageSize: { width: 4, height: 3 },
			bounds: { left: 0.25, top: 1 / 3, right: 0.75, bottom: 2 / 3 },
			visiblePixelRatio: 1,
		};
		expect(asset).toMatchObject({
			sha256,
			imageSize: geometry.imageSize,
			transparentBounds: {
				imageSha256: sha256,
				alphaThreshold: 96,
				algorithmVersion: PET_ASSET_GEOMETRY_ALGORITHM_VERSION,
				bounds: geometry.bounds,
				visiblePixelRatio: geometry.visiblePixelRatio,
			},
		});

		const registry = buildInstalledUserAssetRegistry(index);
		await expect(createAppDataAssetGeometryResolver(driver, loadGeometry).resolve({
			imageUrl: asset.src,
			metadata: registry[asset.assetId].geometryMetadata,
			alphaThreshold: 96,
			stageBaseSize: { width: 320, height: 440 },
		})).resolves.toMatchObject({ status: "ready", source: "metadata-cache", geometry });
		expect(loadGeometry).toHaveBeenCalledTimes(1);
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
			{ path: expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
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
				src: `asset://local/${driver.assetWrites[0]!.path}`,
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
			{ path: expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
			{ path: expect.stringMatching(/^imported\/pkg-2\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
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
			{ path: expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
			{ path: expect.stringMatching(/^imported\/pkg-2\/idle\.[a-f0-9]{32}\.webp$/), bytes: createWebpBytes() },
		]);
	});

	it("keeps imported package assets resolvable after saving and switching to the imported suite", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createTauriLikeDriver();
		const archiveBytes = await serializePetSuitePackageArchive(createBundle());
		const writeAssetFile = vi.spyOn(driver, 'writeAssetFile');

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
		const expectedImportedSrc = driver.assetPathToSrc(await writeAssetFile.mock.results[0]!.value);
		expect(writeAssetFile).toHaveBeenCalledWith(
			expect.stringMatching(/^imported\/pkg-1\/idle\.[a-f0-9]{32}\.webp$/), createWebpBytes(),
		);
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

	it("refuses legacy v2 packages with a migration hint instead of projecting them", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const legacyBundle = createBundle();
		// v2 header alone must classify the archive as requiring offline upgrade;
		// the importer never silently upgrades the previous slot contract.
		const legacyManifest = {
			...legacyBundle.manifest,
			version: 2,
		} as unknown as typeof legacyBundle.manifest;
		const archiveBytes = await serializePetSuitePackageArchive({
			manifest: legacyManifest,
			assets: legacyBundle.assets,
		});

		await expect(
			importPetSuitePackageArchiveWithResult(preferences, archiveBytes, driver, withPackageInstanceId("pkg-1")),
		).resolves.toEqual({
			status: "failed",
			reason: "legacy-package-version",
		});
		expect(driver.assetWrites).toEqual([]);
	});

	it("does not direct newer archives to the legacy converter or write any assets", async () => {
		const driver = createDriver();
		const bundle = createBundle();
		const archive = await serializePetSuitePackageArchive({
			...bundle,
			manifest: { ...bundle.manifest, version: 5 } as unknown as typeof bundle.manifest,
		});
		await expect(importPetSuitePackageArchiveWithResult(
			sanitizePetPreferences({}), archive, driver, withPackageInstanceId("pkg-1"),
		)).resolves.toEqual({ status: "failed", reason: "newer-package-version" });
		expect(driver.assetWrites).toEqual([]);
	});

	it("refuses v3 packages that lack action routes", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		const manifest = {
			...bundle.manifest,
			suite: { ...bundle.manifest.suite } as typeof bundle.manifest.suite,
		};
		delete (manifest.suite as unknown as Record<string, unknown>).actionRoutes;
		const archiveBytes = await serializePetSuitePackageArchive({
			manifest,
			assets: bundle.assets,
		});

		await expect(
			importPetSuitePackageArchiveWithResult(preferences, archiveBytes, driver, withPackageInstanceId("pkg-1")),
		).resolves.toEqual({
			status: "failed",
			reason: "missing-action-routes",
		});
		expect(driver.assetWrites).toEqual([]);
	});

	it("refuses v3 packages whose routes point at missing action groups", async () => {
		const preferences = sanitizePetPreferences({});
		const driver = createDriver();
		const bundle = createBundle();
		const manifest = {
			...bundle.manifest,
			suite: {
				...bundle.manifest.suite,
				actionRoutes: createSanitizedFixtureActionRoutes([
					createFixtureActionRoute("pet-click.body", { type: "single", actionGroupId: "missing-group" }, "previous"),
				]),
			},
		};
		const archiveBytes = await serializePetSuitePackageArchive({
			manifest,
			assets: bundle.assets,
		});

		await expect(
			importPetSuitePackageArchiveWithResult(preferences, archiveBytes, driver, withPackageInstanceId("pkg-1")),
		).resolves.toEqual({
			status: "failed",
			reason: "invalid-action-routes",
		});
		expect(driver.assetWrites).toEqual([]);
	});

	it("keeps multi-entry touch routes and scheduler pool candidates alive across an export/import roundtrip", async () => {
		// ZP-2026-0068 acceptance invariants 1/2/4/5 in one roundtrip:
		// stable ids, multi-entry groups, declared-only pool candidates and
		// the shared route -> projection -> runtime chain.
		const preferences = sanitizePetPreferences({
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
			suiteLibrary: {
				activeSuiteId: "suite-rt",
				suites: [
					{
						id: "suite-rt",
						name: "Roundtrip Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						actionGroups: [],
						createdActionGroups: [],
						actionGroupMaterialPools: [],
						galleryItems: [],
						actionGroupsV2: {
							version: 2,
							groups: [
								{
									id: "feedback-shy-custom",
									source: "user",
									lifecycle: { state: "active" },
									display: { name: "Custom Shy" },
									behavior: {
										stateGroupId: "user-feedback",
										trigger: { triggerRef: "pet-click.body" },
										motion: { selectedAppliedActionId: null },
										duration: { type: "fixed", durationMs: 3_200 },
										returnTarget: { type: "previous" },
									},
									visual: {
										slotRef: "feedback-shy",
										materialPool: {
											coverMaterialId: "mat_shy_custom",
											materials: [
												{
													id: "mat_shy_custom",
													assetRef: { type: "user", assetId: "user:upload/custom-idle" },
													enabled: true,
													label: "Custom Shy Image",
												},
											],
										},
									},
								},
								{
									id: "rt-walk-a",
									source: "user",
									lifecycle: { state: "active" },
									display: { name: "Walk A" },
									behavior: {
										stateGroupId: "free-activity",
										trigger: { triggerRef: "scheduler.free-activity" },
										motion: { selectedAppliedActionId: null },
										duration: { type: "fixed", durationMs: 6_000 },
										returnTarget: { type: "idle" },
									},
									visual: {
										slotRef: "free-activity",
										materialPool: {
											coverMaterialId: "mat_walk_a",
											materials: [
												{
													id: "mat_walk_a",
													assetRef: { type: "user", assetId: "user:upload/custom-idle" },
													enabled: true,
												},
											],
										},
									},
								},
								{
									id: "rt-walk-b",
									source: "user",
									lifecycle: { state: "active" },
									display: { name: "Walk B" },
									behavior: {
										stateGroupId: "free-activity",
										trigger: { triggerRef: "scheduler.free-activity" },
										motion: { selectedAppliedActionId: null },
										duration: { type: "fixed", durationMs: 4_400 },
										returnTarget: { type: "idle" },
									},
									visual: {
										slotRef: "free-activity",
										materialPool: {
											coverMaterialId: "mat_walk_b",
											materials: [
												{
													id: "mat_walk_b",
													assetRef: { type: "user", assetId: "user:upload/v2-rest" },
													enabled: true,
												},
											],
										},
									},
								},
							],
						},
						actionRoutes: createSanitizedFixtureActionRoutes([
							createFixtureActionRoute("pet-click.body", { type: "single", actionGroupId: "feedback-shy-custom" }, "previous"),
							createFixtureActionRoute("ai.expression.shy", { type: "single", actionGroupId: "feedback-shy-custom" }, "previous"),
							createFixtureActionRoute("scheduler.free-activity", {
								type: "pool",
								actionGroupIds: ["rt-walk-a", "rt-walk-b"],
								policy: "shuffle-bag",
								avoidImmediateRepeat: true,
							}, "idle"),
						]),
					},
				],
			},
		});

		const archiveBytes = await exportActivePetSuitePackageArchive(preferences, createExportDriver());
		expect(archiveBytes).not.toBeNull();
		if (archiveBytes === null) {
			throw new Error("Expected roundtrip export archive bytes");
		}

		const importResult = await importPetSuitePackageArchiveWithResult(
			sanitizePetPreferences({}),
			archiveBytes,
			createDriver(),
			withPackageInstanceId("pkg-rt"),
		);
		expect(importResult.status).toBe("imported");
		if (importResult.status !== "imported") {
			throw new Error("Expected roundtrip import to succeed");
		}

		const service = createPetPreferencesService({
			storage: createStorageStub(),
		});
		service.replacePreferences(importResult.preferences);
		service.setActiveSuiteId(importResult.importedSuiteId);
		const active = service.getSnapshot();
		const importedSuite = active.suiteLibrary.suites.find(
			(suite) => suite.id === importResult.importedSuiteId,
		)!;

		// Invariant 1: group and material identities survive; only the local
		// user asset ids are rewritten to the freshly installed assets.
		expect(importedSuite.actionGroupsV2?.groups.map((group) => group.id)).toEqual([
			"feedback-shy-custom",
			"rt-walk-a",
			"rt-walk-b",
		]);
		expect(importedSuite.actionGroupsV2?.groups[0].visual.materialPool.materials[0]).toMatchObject({
			id: "mat_shy_custom",
			assetRef: { type: "user", assetId: "user:imported/pkg-rt/custom-idle" },
		});
		expect(importedSuite.actionRoutes?.routes.map((route) => route.trigger.token)).toEqual([
			"pet-click.body",
			"ai.expression.shy",
			"scheduler.free-activity",
		]);

		const projection = createPetRuntimeProjectionFromPreferences(active);

		// Invariant 2 + 5: the multi-entry feedback group answers both touch
		// entries through the same route -> projection chain.
		expect(projection.triggerBindings["pet-click.body"]).toMatchObject({
			actionGroupId: "feedback-shy-custom",
			completion: { type: "return", target: "previous" },
		});
		expect(projection.triggerBindings["ai.expression.shy"]).toMatchObject({
			actionGroupId: "feedback-shy-custom",
			completion: { type: "return", target: "previous" },
		});

		// Invariant 4: the scheduler pool contains exactly the declared
		// groups, never a default-borrowed candidate.
		expect(projection.triggerBindings["scheduler.free-activity"]).toMatchObject({
			poolActionGroupIds: ["rt-walk-a", "rt-walk-b"],
		});

		// Invariant 3: no route is silently unavailable after the roundtrip.
		expect(
			projection.actionRouteDiagnostics.filter(
				(diagnostic) => diagnostic.status !== "available",
			),
		).toEqual([]);
	});

	it("preserves removed action-group tombstones and material metadata across a portable roundtrip", async () => {
		const activeGroup = createFixtureActionGroup({
			id: "roundtrip-active",
			stateGroupId: "free-activity",
			slotRef: "free-activity",
			materials: [
				createSingleMaterial(
					{ type: "user", assetId: "user:upload/custom-idle" },
					{
						id: "mat-roundtrip-active",
						label: "Weighted active material",
						weight: 1.25,
						tags: ["featured", "active"],
					},
				),
			],
			durationMs: 6_000,
			returnTarget: "idle",
			source: "user",
		});
		const removedGroup = createFixtureActionGroup({
			id: "roundtrip-removed",
			stateGroupId: "free-activity",
			slotRef: "free-activity",
			materials: [
				createSingleMaterial(
					{ type: "user", assetId: "user:upload/custom-idle" },
					{
						id: "mat-roundtrip-removed",
						enabled: false,
						label: "Archived material",
						weight: 3.5,
						tags: ["archived", "legacy"],
					},
				),
			],
			lifecycle: "removed",
			source: "user",
		});
		const preferences = sanitizePetPreferences({
			restConfig: DEFAULT_PET_REST_CONFIG,
			appearanceSources: {},
			actionEditorActionGroupSettings: {},
			createdActionGroups: [],
			galleryItems: [],
			gallerySystemItemNames: {},
			dividerPercent: 35,
			suiteLibrary: {
				activeSuiteId: "suite-portable-metadata",
				suites: [
					{
						id: "suite-portable-metadata",
						name: "Portable Metadata Pet",
						restConfig: DEFAULT_PET_REST_CONFIG,
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						actionGroups: [],
						createdActionGroups: [],
						actionGroupMaterialPools: [],
						galleryItems: [],
						actionGroupsV2: {
							version: 2,
							groups: [activeGroup, removedGroup],
						},
						actionRoutes: createSanitizedFixtureActionRoutes([
							createFixtureActionRoute(
								"scheduler.free-activity",
								{ type: "single", actionGroupId: "roundtrip-active" },
								"idle",
							),
						]),
					},
				],
			},
		});

		const archiveBytes = await exportActivePetSuitePackageArchive(
			preferences,
			createExportDriver(),
		);
		expect(archiveBytes).not.toBeNull();
		if (archiveBytes === null) {
			throw new Error("Expected portable export archive bytes");
		}

		const exportedBundle = await parsePetSuitePackageArchive(archiveBytes);
		const exportedGroups = exportedBundle?.manifest.suite.actionGroups.groups ?? [];
		expect(exportedGroups.map((group) => [group.id, group.lifecycle.state])).toEqual([
			["roundtrip-active", "active"],
			["roundtrip-removed", "removed"],
		]);
		expect(exportedGroups.find((group) => group.id === "roundtrip-removed")).toMatchObject({
			lifecycle: { state: "removed" },
			visual: {
				materialPool: {
					materials: [
						{
							id: "mat-roundtrip-removed",
							assetRef: { type: "package", assetId: "custom-idle" },
							enabled: false,
							label: "Archived material",
							weight: 3.5,
							tags: ["archived", "legacy"],
						},
					],
				},
			},
		});
		expect(exportedGroups.find((group) => group.id === "roundtrip-active")?.visual.materialPool.materials[0]).toMatchObject({
			weight: 1.25,
			tags: ["featured", "active"],
		});

		const importResult = await importPetSuitePackageArchiveWithResult(
			sanitizePetPreferences({}),
			archiveBytes,
			createDriver(),
			withPackageInstanceId("pkg-portable-metadata"),
		);
		expect(importResult.status).toBe("imported");
		if (importResult.status !== "imported") {
			throw new Error("Expected portable metadata import to succeed");
		}

		const importedSuite = importResult.preferences.suiteLibrary.suites.find(
			(suite) => suite.id === importResult.importedSuiteId,
		)!;
		const importedGroups = importedSuite.actionGroupsV2?.groups ?? [];
		expect(importedGroups.find((group) => group.id === "roundtrip-removed")).toMatchObject({
			lifecycle: { state: "removed" },
			visual: {
				materialPool: {
					materials: [
						{
							id: "mat-roundtrip-removed",
							assetRef: {
								type: "user",
								assetId: "user:imported/pkg-portable-metadata/custom-idle",
							},
							enabled: false,
							label: "Archived material",
							weight: 3.5,
							tags: ["archived", "legacy"],
						},
					],
				},
			},
		});
		expect(importedGroups.find((group) => group.id === "roundtrip-active")?.visual.materialPool.materials[0]).toMatchObject({
			weight: 1.25,
			tags: ["featured", "active"],
		});
	});
});
