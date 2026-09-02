// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import type { TauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";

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
});
