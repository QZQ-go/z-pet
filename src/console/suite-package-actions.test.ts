// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetPreferences } from "../state/pet-preferences-defaults";
import {
	createFixtureActionGroup,
	createFixtureActionRoute,
	createPetSuitePackageManifestFixture,
	createSanitizedFixtureActionRoutes,
	createSingleMaterial,
} from "../suite/pet-suite-package-manifest-fixture";

const {
	exportActivePetSuitePackageArchiveMock,
	importPetSuitePackageArchiveWithResultMock,
	importPetSuitePackageBundleWithResultMock,
	diagnosePetSuitePackageBundleEntriesFailureReasonMock,
	openPetSuitePackageArchiveMock,
	openPetSuitePackageDirectoryMock,
	parsePetSuitePackageArchiveMock,
	createPetSuitePackageBundleFromEntriesMock,
	savePetSuitePackageArchiveMock,
	recordRendererDiagnosticMock,
} = vi.hoisted(() => ({
	exportActivePetSuitePackageArchiveMock: vi.fn(),
	importPetSuitePackageArchiveWithResultMock: vi.fn(),
	importPetSuitePackageBundleWithResultMock: vi.fn(),
	diagnosePetSuitePackageBundleEntriesFailureReasonMock: vi.fn(),
	openPetSuitePackageArchiveMock: vi.fn(),
	openPetSuitePackageDirectoryMock: vi.fn(),
	parsePetSuitePackageArchiveMock: vi.fn(),
	createPetSuitePackageBundleFromEntriesMock: vi.fn(),
	savePetSuitePackageArchiveMock: vi.fn(),
	recordRendererDiagnosticMock: vi.fn(),
}));

function createParsedReviewBundle() {
	return {
		manifest: createPetSuitePackageManifestFixture({
			metadata: {
				id: "hatch-xiao-z",
				name: "Hatch 小Z",
				author: "Z-Pet",
				version: "1.0.0",
			},
			suiteName: "Hatch 小Z",
			schedulerConfig: {
				freeActivityDelayMs: 20_000,
				freeActivityDelayJitterMs: 2_000,
			},
			appearanceRefs: {
				idle: { type: "package", assetId: "idle" },
				working: { type: "package", assetId: "working" },
			},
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
						id: "working",
						stateGroupId: "working",
						slotRef: "working",
						materials: [createSingleMaterial({ type: "package", assetId: "working" }, { label: "Working" })],
						source: "system",
						returnTarget: "idle",
						durationMs: 6_000,
					}),
				],
			},
			actionRoutes: createSanitizedFixtureActionRoutes([
				createFixtureActionRoute("pet-click.body", { type: "single", actionGroupId: "idle" }, "previous"),
				createFixtureActionRoute("ai.presence.working", { type: "single", actionGroupId: "working" }, "idle"),
			]),
			galleryItems: [
				{ id: "gallery-idle", name: "Idle", originalImageName: "idle.webp", assetRef: { type: "package", assetId: "idle" } },
				{ id: "gallery-working", name: "Working", originalImageName: "working.webp", assetRef: { type: "package", assetId: "working" } },
			],
			assets: {
				idle: { path: "assets/idle.webp", mime: "image/webp", size: 4 },
				working: { path: "assets/working.webp", mime: "image/webp", size: 4 },
			},
		}),
		assets: {
			idle: {
				path: "assets/idle.webp",
				mime: "image/webp",
				size: 4,
				bytes: new Uint8Array([1, 2, 3, 4]),
			},
			working: {
				path: "assets/working.webp",
				mime: "image/webp",
				size: 4,
				bytes: new Uint8Array([4, 3, 2, 1]),
			},
		},
		preview: {
			path: "thumbnails/preview.webp",
			mime: "image/webp",
			size: 3,
			bytes: new Uint8Array([9, 8, 7]),
		},
	};
}

vi.mock("../suite/pet-suite-package-export", () => ({
	exportActivePetSuitePackageArchive: exportActivePetSuitePackageArchiveMock,
}));

vi.mock("../suite/pet-suite-package-import", () => ({
	importPetSuitePackageArchiveWithResult: importPetSuitePackageArchiveWithResultMock,
	importPetSuitePackageBundleWithResult: importPetSuitePackageBundleWithResultMock,
	diagnosePetSuitePackageBundleEntriesFailureReason: diagnosePetSuitePackageBundleEntriesFailureReasonMock,
}));

vi.mock("../suite/pet-suite-package-open", () => ({
	openPetSuitePackageArchiveWithResult: openPetSuitePackageArchiveMock,
}));

vi.mock("../suite/pet-suite-package-open-directory", () => ({
	openPetSuitePackageDirectoryWithResult: openPetSuitePackageDirectoryMock,
}));

vi.mock("../suite/pet-suite-package-archive", () => ({
	parsePetSuitePackageArchive: parsePetSuitePackageArchiveMock,
}));

vi.mock("../suite/pet-suite-package-source", () => ({
	createPetSuitePackageBundleFromEntries: createPetSuitePackageBundleFromEntriesMock,
}));

vi.mock("../suite/pet-suite-package-save", () => ({
	savePetSuitePackageArchive: savePetSuitePackageArchiveMock,
}));

vi.mock("../asset-store/pet-tauri-app-data-asset-store", () => ({
	createTauriAppDataAssetStoreDriver: () => ({}),
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

import {
	createDefaultSuitePackageExporter,
	createDefaultSuitePackageImporter,
	downloadSuitePackageArchive,
} from "./suite-package-actions";

describe("suite-package-actions", () => {
	afterEach(() => {
		vi.resetAllMocks();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("defers suite package blob cleanup until after the download click", async () => {
		vi.useFakeTimers();

		try {
			const objectUrl = "blob:zpet-export";
			const createObjectUrl = vi.fn(() => objectUrl);
			const revokeObjectUrl = vi.fn();
			const clickAnchor = vi
				.spyOn(HTMLAnchorElement.prototype, "click")
				.mockImplementation(() => undefined);
			const OriginalURL = URL;
			class MockURL extends OriginalURL {
				static createObjectURL = createObjectUrl;
				static revokeObjectURL = revokeObjectUrl;
			}

			vi.stubGlobal("URL", MockURL);

			downloadSuitePackageArchive(new Uint8Array([1, 2, 3]), "pet.zpet");

			expect(createObjectUrl).toHaveBeenCalledTimes(1);
			expect(clickAnchor).toHaveBeenCalledTimes(1);
			expect(revokeObjectUrl).not.toHaveBeenCalled();

			vi.runOnlyPendingTimers();

			expect(revokeObjectUrl).toHaveBeenCalledWith(objectUrl);
		} finally {
			vi.useRealTimers();
		}
	});

	it("records a low-sensitivity diagnostic when suite export archive creation fails", async () => {
		const preferences = createDefaultPetPreferences();
		const suiteId = preferences.suiteLibrary.activeSuiteId;
		exportActivePetSuitePackageArchiveMock.mockResolvedValue(null);

		const result = await createDefaultSuitePackageExporter().exportSuite(
			preferences,
			suiteId,
		);

		expect(result).toEqual({ status: "failed" });
		expect(exportActivePetSuitePackageArchiveMock).toHaveBeenCalledWith(
			preferences,
			expect.anything(),
			suiteId,
		);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-export-failed",
			severity: "warn",
			message: "failed to create pet suite package archive",
			payload: {
				suiteId,
			},
		});
	});

	it("records a low-sensitivity diagnostic when suite export save is cancelled", async () => {
		const preferences = createDefaultPetPreferences();
		const suiteId = preferences.suiteLibrary.activeSuiteId;
		exportActivePetSuitePackageArchiveMock.mockResolvedValue(new Uint8Array([1]));
		savePetSuitePackageArchiveMock.mockResolvedValue(null);

		const result = await createDefaultSuitePackageExporter().exportSuite(
			preferences,
			suiteId,
		);

		expect(result).toEqual({ status: "cancelled" });
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-export-cancelled",
			severity: "info",
			message: "pet suite package export save was cancelled",
			payload: {
				suiteId,
			},
		});
	});

	it("fails suite export when the requested suite does not exist", async () => {
		const preferences = createDefaultPetPreferences();

		const result = await createDefaultSuitePackageExporter().exportSuite(
			preferences,
			"missing-suite",
		);

		expect(result).toEqual({ status: "failed" });
		expect(exportActivePetSuitePackageArchiveMock).not.toHaveBeenCalled();
		expect(savePetSuitePackageArchiveMock).not.toHaveBeenCalled();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-export-failed",
			severity: "warn",
			message: "failed to create pet suite package archive",
			payload: {
				suiteId: "missing-suite",
			},
		});
	});

	it("records a low-sensitivity diagnostic when suite import open is cancelled", async () => {
		openPetSuitePackageArchiveMock.mockResolvedValue({ status: "cancelled" });

		const result = await createDefaultSuitePackageImporter().importSuitePackage(
			createDefaultPetPreferences(),
		);

		expect(result).toEqual({ status: "cancelled" });
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-cancelled",
			severity: "info",
			message: "pet suite package import open was cancelled",
		});
	});

	it("reports failed package open results as import failures without leaking paths", async () => {
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "failed",
			reason: "empty-archive",
			packageId: "imported-123-secret",
		});

		const result = await createDefaultSuitePackageImporter().importSuitePackage(
			createDefaultPetPreferences(),
		);

		expect(result).toEqual({ status: "failed", reason: "open-failed" });
		expect(importPetSuitePackageArchiveWithResultMock).not.toHaveBeenCalled();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-open-failed",
			severity: "warn",
			message: "failed to open pet suite package archive",
			payload: {
				packageId: "imported-123-secret",
				reason: "empty-archive",
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("records a low-sensitivity diagnostic when suite import fails", async () => {
		const preferences = createDefaultPetPreferences();
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
		});
		importPetSuitePackageArchiveWithResultMock.mockResolvedValue({ status: "failed" });

		const result = await createDefaultSuitePackageImporter().importSuitePackage(
			preferences,
		);

		expect(result).toEqual({ status: "failed", reason: "archive-invalid" });
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to import pet suite package archive",
			payload: {
				packageId: "imported-123-secret",
				reason: "archive-invalid",
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("passes through required appearance failures from package import", async () => {
		const preferences = createDefaultPetPreferences();
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
		});
		importPetSuitePackageArchiveWithResultMock.mockResolvedValue({
			status: "failed",
			reason: "required-appearance-missing",
		});

		const result = await createDefaultSuitePackageImporter().importSuitePackage(
			preferences,
			{
				requiredAppearanceSlots: ["idle", "working"],
			},
		);

		expect(result).toEqual({
			status: "failed",
			reason: "required-appearance-missing",
		});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to import pet suite package archive",
			payload: {
				packageId: "imported-123-secret",
				reason: "required-appearance-missing",
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("opens suite packages for review with preview summaries", async () => {
		const archiveBytes = new Uint8Array([1, 2, 3]);
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: archiveBytes,
			packageId: "imported-123-secret",
			sourceKind: "zpet",
		});
		parsePetSuitePackageArchiveMock.mockResolvedValue(createParsedReviewBundle());

		const result = await createDefaultSuitePackageImporter().openSuitePackageForReview?.({
			requiredAppearanceSlots: ["idle", "working"],
		});

		expect(result).toEqual({
			status: "opened",
			package: {
				packageId: "imported-123-secret",
				bytes: archiveBytes,
				summary: {
					sourceKind: "zpet",
					packageName: "Hatch 小Z",
					packageId: "hatch-xiao-z",
					author: "Z-Pet",
					version: "1.0.0",
					suiteName: "Hatch 小Z",
					assetCount: 2,
					galleryItemCount: 2,
					routeCount: 2,
					hasPreview: true,
				},
				preview: {
					kind: "package-preview",
					mime: "image/webp",
					bytes: new Uint8Array([9, 8, 7]),
					size: 3,
				},
			},
		});
		expect(importPetSuitePackageArchiveWithResultMock).not.toHaveBeenCalled();
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("opens suite package reviews with the first package asset when no preview thumbnail exists", async () => {
		const archiveBytes = new Uint8Array([1, 2, 3]);
		const { preview: _preview, ...bundleWithoutPreview } = createParsedReviewBundle();
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: archiveBytes,
			packageId: "imported-123-secret",
			sourceKind: "zpet",
		});
		parsePetSuitePackageArchiveMock.mockResolvedValue(bundleWithoutPreview);

		const result = await createDefaultSuitePackageImporter().openSuitePackageForReview?.();

		expect(result).toEqual(
			expect.objectContaining({
				status: "opened",
				package: expect.objectContaining({
					summary: expect.objectContaining({
						hasPreview: false,
					}),
					preview: {
						kind: "asset-fallback",
						mime: "image/webp",
						bytes: new Uint8Array([1, 2, 3, 4]),
						size: 4,
						assetId: "idle",
					},
				}),
			}),
		);
	});

	it("opens zip suite packages for review with source metadata", async () => {
		const archiveBytes = new Uint8Array([1, 2, 3]);
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/pet.zip",
			bytes: archiveBytes,
			packageId: "imported-123-pet",
			sourceKind: "zip",
		});
		parsePetSuitePackageArchiveMock.mockResolvedValue(createParsedReviewBundle());

		const result = await createDefaultSuitePackageImporter().openSuitePackageForReview?.();

		expect(result).toEqual(
			expect.objectContaining({
				status: "opened",
				package: expect.objectContaining({
					bytes: archiveBytes,
					summary: expect.objectContaining({
						sourceKind: "zip",
						packageName: "Hatch 小Z",
						author: "Z-Pet",
						version: "1.0.0",
					}),
				}),
			}),
		);
	});

	it("rejects incomplete suite packages before hatch review", async () => {
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1, 2, 3]),
			packageId: "imported-123-secret",
			sourceKind: "zpet",
		});
		parsePetSuitePackageArchiveMock.mockResolvedValue(createParsedReviewBundle());

		const result = await createDefaultSuitePackageImporter().openSuitePackageForReview?.({
			requiredAppearanceSlots: ["idle", "expression-confused"],
		});

		expect(result).toEqual({
			status: "failed",
			reason: "required-appearance-missing",
		});
		expect(importPetSuitePackageArchiveWithResultMock).not.toHaveBeenCalled();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package archive",
			payload: {
				packageId: "imported-123-secret",
				reason: "required-appearance-missing",
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("imports an opened suite package after review confirmation", async () => {
		const preferences = createDefaultPetPreferences();
		const latestPreferences = {
			...preferences,
			petScale: 1.4,
		};
		const archiveBytes = new Uint8Array([1, 2, 3]);
		importPetSuitePackageArchiveWithResultMock.mockResolvedValue({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				hasPreview: true,
			},
		});

		const result = await createDefaultSuitePackageImporter().importOpenedSuitePackage?.(
			preferences,
			{
				packageId: "imported-123-secret",
				bytes: archiveBytes,
				summary: {
					suiteName: "Hatch 小Z",
					assetCount: 2,
					galleryItemCount: 2,
					hasPreview: true,
				},
			},
			{
				refreshPreferences: async () => latestPreferences,
				requiredAppearanceSlots: ["idle", "working"],
			},
		);

		expect(importPetSuitePackageArchiveWithResultMock).toHaveBeenCalledWith(
			latestPreferences,
			archiveBytes,
			expect.anything(),
			expect.objectContaining({
				createPackageInstanceId: expect.any(Function),
				requiredAppearanceSlots: ["idle", "working"],
			}),
		);
		expect(result).toEqual({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				hasPreview: true,
			},
		});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-imported",
			severity: "info",
			message: "pet suite package import installed a new suite",
			payload: {
				packageId: "imported-123-secret",
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				hasPreview: true,
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("passes through imported package summaries", async () => {
		const preferences = createDefaultPetPreferences();
		const latestPreferences = {
			...preferences,
			petScale: 1.4,
		};
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
		});
		importPetSuitePackageArchiveWithResultMock.mockResolvedValue({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
		});

		const result = await createDefaultSuitePackageImporter().importSuitePackage(
			preferences,
			{
				refreshPreferences: async () => latestPreferences,
				requiredAppearanceSlots: ["idle", "working"],
			},
		);

		expect(importPetSuitePackageArchiveWithResultMock).toHaveBeenCalledWith(
			latestPreferences,
			new Uint8Array([1]),
			expect.anything(),
			expect.objectContaining({
				createPackageInstanceId: expect.any(Function),
				requiredAppearanceSlots: ["idle", "working"],
			}),
		);
		expect(result).toEqual({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
		});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-imported",
			severity: "info",
			message: "pet suite package import installed a new suite",
			payload: {
				packageId: "imported-123-secret",
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("imports package directories through the shared bundle import service", async () => {
		const preferences = createDefaultPetPreferences();
		const latestPreferences = {
			...preferences,
			petScale: 1.3,
		};
		const entries = {
			"manifest.json": new Uint8Array([1, 2, 3]),
			"assets/idle.webp": new Uint8Array([4, 5, 6]),
		};
		const bundle = createParsedReviewBundle();
		openPetSuitePackageDirectoryMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/source-pet",
			entries,
			packageId: "imported-123-source-pet",
		});
		createPetSuitePackageBundleFromEntriesMock.mockReturnValue(bundle);
		importPetSuitePackageBundleWithResultMock.mockResolvedValue({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				hasPreview: true,
			},
		});

		const result = await createDefaultSuitePackageImporter().importSuitePackageDirectory?.(
			preferences,
			{
				refreshPreferences: async () => latestPreferences,
				requiredAppearanceSlots: ["idle"],
			},
		);

		expect(createPetSuitePackageBundleFromEntriesMock).toHaveBeenCalledWith(entries);
		expect(importPetSuitePackageBundleWithResultMock).toHaveBeenCalledWith(
			latestPreferences,
			bundle,
			expect.anything(),
			expect.objectContaining({
				createPackageInstanceId: expect.any(Function),
				requiredAppearanceSlots: ["idle"],
				sourceKind: "directory",
			}),
		);
		expect(importPetSuitePackageArchiveWithResultMock).not.toHaveBeenCalled();
		expect(parsePetSuitePackageArchiveMock).not.toHaveBeenCalled();
		expect(result).toEqual({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				hasPreview: true,
			},
		});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-imported",
			severity: "info",
			message: "pet suite package import installed a new suite",
			payload: {
				packageId: "imported-123-source-pet",
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				hasPreview: true,
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("opens package directories for review with source metadata", async () => {
		const entries = {
			"manifest.json": new Uint8Array([1, 2, 3]),
			"assets/idle.webp": new Uint8Array([4, 5, 6]),
		};
		openPetSuitePackageDirectoryMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/source-pet",
			entries,
			packageId: "imported-123-source-pet",
		});
		createPetSuitePackageBundleFromEntriesMock.mockReturnValue(createParsedReviewBundle());

		const result = await createDefaultSuitePackageImporter().openSuitePackageDirectoryForReview?.();

		expect(createPetSuitePackageBundleFromEntriesMock).toHaveBeenCalledWith(entries);
		expect(result).toEqual(
			expect.objectContaining({
				status: "opened",
				package: expect.objectContaining({
					entries,
					summary: expect.objectContaining({
						sourceKind: "directory",
						packageName: "Hatch 小Z",
						author: "Z-Pet",
						version: "1.0.0",
					}),
				}),
			}),
		);
	});

	it("reports failed package directory opens without leaking paths", async () => {
		openPetSuitePackageDirectoryMock.mockResolvedValue({
			status: "failed",
			reason: "read-failed",
			packageId: "imported-123-source-pet",
		});

		const result = await createDefaultSuitePackageImporter().importSuitePackageDirectory?.(
			createDefaultPetPreferences(),
		);

		expect(result).toEqual({ status: "failed", reason: "open-failed" });
		expect(createPetSuitePackageBundleFromEntriesMock).not.toHaveBeenCalled();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-open-failed",
			severity: "warn",
			message: "failed to open pet suite package directory",
			payload: {
				packageId: "imported-123-source-pet",
				reason: "read-failed",
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("rejects invalid package directory entries before installing assets", async () => {
		openPetSuitePackageDirectoryMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/source-pet",
			entries: { "manifest.json": new Uint8Array([1]) },
			packageId: "imported-123-source-pet",
		});
		createPetSuitePackageBundleFromEntriesMock.mockReturnValue(null);

		const result = await createDefaultSuitePackageImporter().importSuitePackageDirectory?.(
			createDefaultPetPreferences(),
		);

		expect(result).toEqual({ status: "failed", reason: "archive-invalid" });
		expect(importPetSuitePackageBundleWithResultMock).not.toHaveBeenCalled();
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package directory",
			payload: {
				packageId: "imported-123-source-pet",
				reason: "archive-invalid",
			},
		});
	});

	it("records a low-sensitivity diagnostic when repeated suite imports create a new copy", async () => {
		const preferences = createDefaultPetPreferences();
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
		});
		importPetSuitePackageArchiveWithResultMock.mockResolvedValue({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
		});

		const result = await createDefaultSuitePackageImporter().importSuitePackage(
			preferences,
		);

		expect(result).toEqual({
			status: "imported",
			preferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
		});
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-imported",
			severity: "info",
			message: "pet suite package import installed a new suite",
			payload: {
				packageId: "imported-123-secret",
				suiteName: "Hatch 小Z",
				assetCount: 17,
				galleryItemCount: 18,
				hasPreview: true,
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});
});
