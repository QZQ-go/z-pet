// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { compilePetClipPages } from "../asset-store/pet-clip-assets";
import type { TauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";
import type { PetSuite } from "../suite/pet-suite-model";
import { DEFAULT_SYSTEM_SUITE_TEMPLATE } from "../suite/pet-system-suite-template";

const { recordRendererDiagnosticMock } = vi.hoisted(() => ({
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

import { createDefaultPetBootstrapContext } from "./default-pet-context";

function createDriverStub(
	overrides: Partial<TauriAppDataAssetStoreDriver> = {},
): TauriAppDataAssetStoreDriver {
	return {
		readIndexJson: vi.fn(async () => null),
		writeIndexJson: vi.fn(async () => undefined),
		writeAssetFile: vi.fn(async () => "asset.webp"),
		createAssetStagingDirectory: vi.fn(async () => "staging"),
		writeStagedAssetFile: vi.fn(async () => undefined),
		commitStagedAssetFile: vi.fn(async () => "asset.webp"),
		deleteAssetStagingDirectory: vi.fn(async () => undefined),
		deleteAssetFile: vi.fn(async () => undefined),
		readAssetBytes: vi.fn(async () => null),
		resolveAssetFilePath: vi.fn(async (path) => `/Users/example/${path}`),
		assetPathToSrc: vi.fn((path) => `asset://${path}`),
		...overrides,
	};
}

describe("default pet bootstrap context", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		recordRendererDiagnosticMock.mockReset();
	});

	it("records a low-sensitivity diagnostic when the installed asset index fails to load", async () => {
		const error = new Error("index read failed");
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () => {
				throw error;
			}),
		});

		const context = await createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
		});

		expect(context.installedAssetStoreIndex).toEqual({
			version: 1,
			assets: [],
		});
		expect(context.installedAssetRegistry).toEqual({});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "main",
			category: "asset-registry-load-failed",
			severity: "warn",
			message: "failed to load installed asset registry",
			error,
		});
	});

	it("records stale installed asset entries without exposing resolved paths", async () => {
		const error = new Error("missing file at /Users/example/private/pet.webp");
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () =>
				JSON.stringify({
					version: 1,
					assets: [
						{
							assetId: "user:upload/pet",
							src: "asset://uploads/pet.webp",
							mime: "image/webp",
							size: 12,
							source: "upload",
						},
					],
				}),
			),
			resolveAssetFilePath: vi.fn(async () => {
				throw error;
			}),
		});

		await createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
		});

		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "main",
			category: "asset-registry-stale-entry",
			severity: "warn",
			message: "failed to resolve installed asset entry",
			error,
			payload: {
				assetId: "user:upload/pet",
				mime: "image/webp",
				source: "upload",
			},
		});
		expect(recordRendererDiagnosticMock.mock.calls[0]?.[0].payload).not.toHaveProperty(
			"path",
		);
	});

	it("keeps the sanitized installed asset index for console metadata", async () => {
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () =>
				JSON.stringify({
					version: 1,
					assets: [
						{
							assetId: "user:imported/pkg-1/idle",
							src: "asset://imported/pkg-1/idle.webp",
							mime: "image/webp",
							size: 2048,
							imageSize: { width: 512, height: 384 },
							source: "imported",
							packageId: "pkg-1",
						},
					],
				}),
			),
		});

		const context = await createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
		});

		expect(context.installedAssetStoreIndex.assets).toEqual([
			expect.objectContaining({
				assetId: "user:imported/pkg-1/idle",
				mime: "image/webp",
				size: 2048,
				imageSize: { width: 512, height: 384 },
			}),
		]);
		expect(context.installedAssetRegistry["user:imported/pkg-1/idle"]).toMatchObject({
			type: "user",
			assetId: "user:imported/pkg-1/idle",
			src: "asset:///Users/example/imported/pkg-1/idle.webp",
		});
	});

	it("resolves only active suite assets on the lazy main-window path", async () => {
		const assets = [
			{
				assetId: "user:imported/pkg-1/idle",
				src: "asset://imported/pkg-1/idle.webp",
				mime: "image/webp",
				size: 12,
				source: "imported",
				packageId: "pkg-1",
			},
			{
				assetId: "user:imported/pkg-action/pat",
				src: "asset://imported/pkg-action/pat.webp",
				mime: "image/webp",
				size: 12,
				source: "imported",
				packageId: "pkg-action",
			},
			...Array.from({ length: 1_000 }, (_, index) => ({
				assetId: `user:imported/pkg-${index + 2}/idle`,
				src: `asset://imported/pkg-${index + 2}/idle.webp`,
				mime: "image/webp",
				size: 12,
				source: "imported",
				packageId: `pkg-${index + 2}`,
			})),
		];
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () => JSON.stringify({ version: 1, assets })),
		});
		const context = await createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
			resolveInstalledAssets: false,
		});

		expect(context.installedAssetStoreIndex.assets).toHaveLength(1_002);
		expect(driver.resolveAssetFilePath).not.toHaveBeenCalled();
		expect(context.installedAssetRegistry).toEqual({});

		const suite = {
			appearanceRefs: { idle: { type: "user", assetId: "user:imported/pkg-1/idle" } },
			actionGroups: [],
			createdActionGroups: [],
			actionGroupMaterialPools: [{
				actionGroupId: "pat",
				coverAssetRef: null,
				materialRefs: [
					{ assetRef: { type: "user", assetId: "user:imported/pkg-action/pat" }, enabled: true },
				],
			}],
		} as unknown as PetSuite;
		await context.resolveSuiteAssets(suite);

		expect(driver.resolveAssetFilePath).toHaveBeenCalledTimes(2);
		expect(driver.resolveAssetFilePath).toHaveBeenCalledWith("imported/pkg-1/idle.webp");
		expect(driver.resolveAssetFilePath).toHaveBeenCalledWith("imported/pkg-action/pat.webp");
		expect(context.installedAssetRegistry["user:imported/pkg-1/idle"]?.src)
			.toBe("asset:///Users/example/imported/pkg-1/idle.webp");
		expect(Object.keys(context.installedAssetRegistry).sort()).toEqual([
			"user:imported/pkg-1/idle",
			"user:imported/pkg-action/pat",
		]);
		const firstSuiteCalls = vi.mocked(driver.resolveAssetFilePath).mock.calls.length;
		await context.resolveSuiteAssets({
			appearanceRefs: { idle: { type: "user", assetId: "user:imported/pkg-2/idle" } },
			actionGroups: [],
			createdActionGroups: [],
			actionGroupMaterialPools: [],
		} as unknown as PetSuite);
		expect(firstSuiteCalls).toBe(2);
		expect(driver.resolveAssetFilePath).toHaveBeenCalledTimes(3);
		expect(context.installedAssetRegistry["user:imported/pkg-2/idle"]?.src)
			.toBe("asset:///Users/example/imported/pkg-2/idle.webp");
	});

	it("hydrates installed clip pages on active suite changes and cold starts", async () => {
		const assets = ["first", "second"].flatMap(packageId => [0, 1].map(page => ({
			assetId: `user:imported/${packageId}/clip-${page}`,
			src: `asset://imported/${packageId}/clip-${page}.webp`,
			mime: "image/webp", size: 12, source: "imported", packageId,
		})));
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () => JSON.stringify({ version: 1, assets })),
		});
		const start = () => createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
			resolveInstalledAssets: false,
		});
		const suite = (id: string): PetSuite => ({
			...DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite({ id }),
			clips: { ice: {
				kind: "flip", width: 32, height: 32, frameCount: 7, fps: 24, columns: 3, rows: 2,
				alignment: { centerX: 16, baselineY: 32, scale: 1 },
				pages: [0, 1].map(page => ({ type: "user", assetId: `user:imported/${id}/clip-${page}` })),
			} },
		});
		const context = await start();
		const second = suite("second");
		await context.resolveSuiteAssets(suite("first"));
		expect(driver.resolveAssetFilePath).toHaveBeenCalledTimes(2);
		const compile = (ctx: typeof context) => compilePetClipPages(second.clips!.ice, ctx.installedAssetRegistry);
		expect(compile(context)).toBeNull();
		await context.resolveSuiteAssets(second);
		const expected = [0, 1].map(page => expect.objectContaining({
			src: `asset:///Users/example/imported/second/clip-${page}.webp`,
		}));
		expect(compile(context)).toEqual(expected);

		const restarted = await start();
		await restarted.resolveSuiteAssets(second);
		expect(compile(restarted)).toEqual(expected);
		expect(Object.keys(restarted.installedAssetRegistry)).toHaveLength(2);
	});

	it("refreshes a referenced asset when its installed version changes", async () => {
		const createIndex = (revision: number, pathVersion: string) => JSON.stringify({
			version: 1,
			revision,
			assets: [{
				assetId: "user:imported/pkg-1/idle",
				src: `asset://imported/pkg-1/idle.${pathVersion}.webp`,
				installedPath: `imported/pkg-1/idle.${pathVersion}.webp`,
				mime: "image/webp",
				size: 12,
				source: "imported",
				packageId: "pkg-1",
			}],
		});
		let indexReads = 0;
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () => {
				indexReads += 1;
				return indexReads === 1
					? createIndex(1, "a".repeat(32))
					: createIndex(2, "b".repeat(32));
			}),
		});
		const context = await createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
			resolveInstalledAssets: false,
		});
		const suite = {
			appearanceRefs: { idle: { type: "user", assetId: "user:imported/pkg-1/idle" } },
			actionGroups: [],
			createdActionGroups: [],
			actionGroupMaterialPools: [],
		} as unknown as PetSuite;

		await context.resolveSuiteAssets(suite);
		const initialSrc = context.installedAssetRegistry["user:imported/pkg-1/idle"]?.src;
		expect(initialSrc).toContain("a".repeat(32));

		await context.resolveSuiteAssets(suite);
		expect(context.installedAssetRegistry["user:imported/pkg-1/idle"]?.src)
			.toContain("b".repeat(32));
		expect(driver.resolveAssetFilePath).toHaveBeenCalledTimes(2);
	});

	it("keeps the suite path lookup within the startup timeout and refreshes after late resolution", async () => {
		vi.useFakeTimers();
		let finishPathResolution!: (path: string) => void;
		let finishLateCallback!: () => void;
		const lateCallback = new Promise<void>((resolve) => {
			finishLateCallback = resolve;
		});
		const driver = createDriverStub({
			readIndexJson: vi.fn(async () => JSON.stringify({
				version: 1,
				assets: [{
					assetId: "user:imported/pkg-1/idle",
					src: "asset://imported/pkg-1/idle.webp",
					mime: "image/webp",
					size: 12,
					source: "imported",
					packageId: "pkg-1",
				}],
			})),
			resolveAssetFilePath: vi.fn(() => new Promise<string>((resolve) => {
				finishPathResolution = resolve;
			})),
		});
		const context = await createDefaultPetBootstrapContext({
			appDataAssetStoreDriver: driver,
			resolveInstalledAssets: false,
		});
		const suite = {
			appearanceRefs: { idle: { type: "user", assetId: "user:imported/pkg-1/idle" } },
			actionGroups: [],
			createdActionGroups: [],
			actionGroupMaterialPools: [],
		} as unknown as PetSuite;
		expect(context.installedAssetStoreIndex.assets).toHaveLength(1);
		const resolution = context.resolveSuiteAssets(suite, finishLateCallback);

		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(1500);
		await expect(resolution).resolves.toBe(false);
		expect(driver.resolveAssetFilePath).toHaveBeenCalledTimes(1);

		finishPathResolution("/Users/example/imported/pkg-1/idle.webp");
		await lateCallback;
		expect(context.installedAssetRegistry["user:imported/pkg-1/idle"]?.src)
			.toBe("asset:///Users/example/imported/pkg-1/idle.webp");
		vi.useRealTimers();
	});
});
