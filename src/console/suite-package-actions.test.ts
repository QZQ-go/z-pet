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
	openPetSuitePackageArchiveMock,
	openPetSuitePackageDirectoryMock,
	parsePetSuitePackageArchiveMock,
	createPetSuitePackageBundleFromEntriesMock,
	savePetSuitePackageArchiveMock,
	recordRendererDiagnosticMock,
	createPackageInstallServiceMock,
	createTauriInstallJobClientMock,
} = vi.hoisted(() => ({
	exportActivePetSuitePackageArchiveMock: vi.fn(),
	openPetSuitePackageArchiveMock: vi.fn(),
	openPetSuitePackageDirectoryMock: vi.fn(),
	parsePetSuitePackageArchiveMock: vi.fn(),
	createPetSuitePackageBundleFromEntriesMock: vi.fn(),
	savePetSuitePackageArchiveMock: vi.fn(),
	recordRendererDiagnosticMock: vi.fn(),
	createPackageInstallServiceMock: vi.fn(),
	createTauriInstallJobClientMock: vi.fn(() => ({})),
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

function createJobSummary(overrides: Record<string, unknown> = {}) {
	return {
		operationId: "op-1",
		requestId: "install-abcdef0123456789",
		instanceId: "instance-1",
		origin: "console",
		sourceKind: "zpet" as const,
		payloadSha256: "a".repeat(64),
		payloadBytes: 12,
		contentPolicyVersion: 1,
		plannedSuiteId: "suite-2",
		packageInstanceId: "install-op-1",
		status: "queued" as const,
		attempt: 0,
		createdAt: 1,
		updatedAt: 1,
		...overrides,
	};
}

function createInstallService(outcome: unknown) {
	return { submit: vi.fn(async () => outcome) };
}

vi.mock("../suite/pet-suite-package-export", () => ({
	exportActivePetSuitePackageArchive: exportActivePetSuitePackageArchiveMock,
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

vi.mock("../suite/pet-install-job-client", () => ({
	createTauriInstallJobClient: createTauriInstallJobClientMock,
}));

vi.mock("../suite/pet-suite-package-install-service", () => ({
	createPackageInstallService: createPackageInstallServiceMock,
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

import {
	createDefaultSuitePackageExporter,
	createDefaultSuitePackageImporter,
	createOpenedPetSuitePackageReviewFromArchive,
	createOpenedPetSuitePackageReviewFromEntries,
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
		const service = createInstallService({ status: "failed", reason: "invalid-manifest" });

		const result = await createDefaultSuitePackageImporter({ installService: service as never })
			.importSuitePackage(createDefaultPetPreferences());

		expect(result).toEqual({ status: "failed", reason: "open-failed" });
		expect(service.submit).not.toHaveBeenCalled();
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

	it("submits the selected archive to the app-owned install job and reports the committed suite", async () => {
		const preferences = createDefaultPetPreferences();
		const latestPreferences = { ...preferences, petScale: 1.4 };
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
			sourceKind: "zpet",
		});
		const service = createInstallService({
			status: "committed",
			job: createJobSummary({ status: "committed" }),
			suiteId: "suite-2",
			suiteName: "Hatch 小Z",
			assetCount: 2,
			committedRevision: 7,
		});

		const result = await createDefaultSuitePackageImporter({ installService: service as never })
			.importSuitePackage(preferences, {
				refreshPreferences: async () => latestPreferences,
				requiredAppearanceSlots: ["idle", "working"],
			});

		expect(service.submit).toHaveBeenCalledWith(
			{ path: "/Users/example/Desktop/secret.zpet" },
			{ origin: "console", waitMs: 0, requiredAppearanceSlots: ["idle", "working"] },
		);
		expect(result).toEqual({
			status: "imported",
			importedSuiteId: "suite-2",
			preferences: latestPreferences,
			summary: {
				suiteName: "Hatch 小Z",
				assetCount: 2,
				galleryItemCount: 2,
				sourceKind: "zpet",
				hasPreview: false,
			},
		});
		// The console never commits locally: the executor's preferences are only re-read.
		expect(preferences.suiteLibrary.suites).toHaveLength(1);
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-imported",
			severity: "info",
			message: "pet suite package import installed a new suite",
			payload: {
				packageId: "install-op-1",
				suiteName: "Hatch 小Z",
				assetCount: 2,
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("reports an accepted but unfinished install as pending with its job id", async () => {
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
			sourceKind: "zpet",
		});
		const service = createInstallService({
			status: "pending",
			job: createJobSummary({ status: "installing", operationId: "op-42" }),
		});

		const result = await createDefaultSuitePackageImporter({ installService: service as never })
			.importSuitePackage(createDefaultPetPreferences());

		expect(result).toEqual({ status: "pending", job: createJobSummary({ status: "installing", operationId: "op-42" }) });
	});

	it("maps install failures to bounded reasons", async () => {
		openPetSuitePackageArchiveMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/secret.zpet",
			bytes: new Uint8Array([1]),
			packageId: "imported-123-secret",
			sourceKind: "zpet",
		});
		const queueFull = createInstallService({ status: "failed", reason: "install-queue-full" });

		const queued = await createDefaultSuitePackageImporter({ installService: queueFull as never })
			.importSuitePackage(createDefaultPetPreferences());
		expect(queued).toEqual({ status: "failed", reason: "install-queue-full" });
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "pet suite package install failed",
			payload: { reason: "install-queue-full" },
		});

		const unknown = createInstallService({ status: "failed", reason: "something-new" });
		const fallback = await createDefaultSuitePackageImporter({ installService: unknown as never })
			.importSuitePackage(createDefaultPetPreferences());
		expect(fallback).toEqual({ status: "failed", reason: "archive-invalid" });
	});

	it("submits package directories through the same install job", async () => {
		openPetSuitePackageDirectoryMock.mockResolvedValue({
			status: "opened",
			path: "/Users/example/Desktop/source-pet",
			entries: { "manifest.json": new Uint8Array([1, 2, 3]) },
			packageId: "imported-123-source-pet",
		});
		const service = createInstallService({
			status: "committed",
			job: createJobSummary({ status: "committed", sourceKind: "directory", packageInstanceId: "install-op-dir" }),
			suiteId: "suite-3",
			suiteName: "Hatch 小Z",
			assetCount: 2,
			committedRevision: 8,
		});

		const result = await createDefaultSuitePackageImporter({ installService: service as never })
			.importSuitePackageDirectory?.(createDefaultPetPreferences(), {
				requiredAppearanceSlots: ["idle"],
			});

		expect(service.submit).toHaveBeenCalledWith(
			{ path: "/Users/example/Desktop/source-pet" },
			{ origin: "console", waitMs: 0, requiredAppearanceSlots: ["idle"] },
		);
		expect(result).toMatchObject({ status: "imported", importedSuiteId: "suite-3" });
		expect(createPetSuitePackageBundleFromEntriesMock).not.toHaveBeenCalled();
		expect(parsePetSuitePackageArchiveMock).not.toHaveBeenCalled();
	});

	it("reports failed package directory opens without leaking paths", async () => {
		openPetSuitePackageDirectoryMock.mockResolvedValue({
			status: "failed",
			reason: "read-failed",
			packageId: "imported-123-source-pet",
		});
		const service = createInstallService({ status: "failed", reason: "invalid-manifest" });

		const result = await createDefaultSuitePackageImporter({ installService: service as never })
			.importSuitePackageDirectory?.(createDefaultPetPreferences());

		expect(result).toEqual({ status: "failed", reason: "open-failed" });
		expect(service.submit).not.toHaveBeenCalled();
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

	it("installs a hatch task through the same job with the hatch origin", async () => {
		const service = createInstallService({
			status: "committed",
			job: createJobSummary({ status: "committed", origin: "hatch" }),
			suiteId: "suite-4",
			suiteName: "Hatch 小Z",
			assetCount: 2,
			committedRevision: 9,
		});

		const result = await createDefaultSuitePackageImporter({ installService: service as never })
			.installHatchTask?.(createDefaultPetPreferences(), "hatch-abc123", {
				requiredAppearanceSlots: ["idle", "working"],
			});

		expect(service.submit).toHaveBeenCalledWith(
			{ hatchTaskId: "hatch-abc123" },
			{ origin: "hatch", waitMs: 0, requiredAppearanceSlots: ["idle", "working"] },
		);
		expect(result).toMatchObject({ status: "imported", importedSuiteId: "suite-4" });
	});

	it("never creates a second install service when one is injected", async () => {
		await createDefaultSuitePackageImporter({ installService: createInstallService({ status: "failed", reason: "x" }) as never })
			.installHatchTask?.(createDefaultPetPreferences(), "hatch-abc123");
		expect(createPackageInstallServiceMock).not.toHaveBeenCalled();
	});
});

describe("suite package review helpers", () => {
	afterEach(() => {
		vi.resetAllMocks();
	});

	it("opens suite packages for review with preview summaries", async () => {
		parsePetSuitePackageArchiveMock.mockResolvedValue(createParsedReviewBundle());

		const result = await createOpenedPetSuitePackageReviewFromArchive(
			{ packageId: "hatch-package-abc123", bytes: new Uint8Array([1, 2, 3]), sourceKind: "zpet" },
			{ requiredAppearanceSlots: ["idle", "working"] },
		);

		expect(result).toEqual({
			status: "opened",
			package: {
				packageId: "hatch-package-abc123",
				bytes: new Uint8Array([1, 2, 3]),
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
	});

	it("falls back to the first package asset when no preview thumbnail exists", async () => {
		const { preview: _preview, ...bundleWithoutPreview } = createParsedReviewBundle();
		parsePetSuitePackageArchiveMock.mockResolvedValue(bundleWithoutPreview);

		const result = await createOpenedPetSuitePackageReviewFromArchive({
			packageId: "hatch-package-abc123",
			bytes: new Uint8Array([1, 2, 3]),
		});

		expect(result).toEqual(
			expect.objectContaining({
				status: "opened",
				package: expect.objectContaining({
					summary: expect.objectContaining({ hasPreview: false }),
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

	it("rejects incomplete packages before a hatch review", async () => {
		parsePetSuitePackageArchiveMock.mockResolvedValue(createParsedReviewBundle());

		const result = await createOpenedPetSuitePackageReviewFromArchive(
			{ packageId: "hatch-package-abc123", bytes: new Uint8Array([1, 2, 3]) },
			{ requiredAppearanceSlots: ["idle", "expression-confused"] },
		);

		expect(result).toEqual({ status: "failed", reason: "required-appearance-missing" });
		expect(recordRendererDiagnosticMock).toHaveBeenCalledWith({
			surface: "console",
			category: "suite-package-import-failed",
			severity: "warn",
			message: "failed to inspect pet suite package archive",
			payload: {
				packageId: "hatch-package-abc123",
				reason: "required-appearance-missing",
			},
		});
	});

	it("rejects an unreadable archive", async () => {
		parsePetSuitePackageArchiveMock.mockResolvedValue(null);

		const result = await createOpenedPetSuitePackageReviewFromArchive({
			packageId: "hatch-package-abc123",
			bytes: new Uint8Array([1]),
		});

		expect(result).toEqual({ status: "failed", reason: "archive-invalid" });
	});

	it("opens package directories for review with source metadata", () => {
		const entries = {
			"manifest.json": new Uint8Array([1, 2, 3]),
			"assets/idle.webp": new Uint8Array([4, 5, 6]),
		};
		createPetSuitePackageBundleFromEntriesMock.mockReturnValue(createParsedReviewBundle());

		const result = createOpenedPetSuitePackageReviewFromEntries({
			packageId: "imported-123-source-pet",
			entries,
		});

		expect(createPetSuitePackageBundleFromEntriesMock).toHaveBeenCalledWith(entries);
		expect(result).toEqual(
			expect.objectContaining({
				status: "opened",
				package: expect.objectContaining({
					entries,
					summary: expect.objectContaining({
						sourceKind: "directory",
						packageName: "Hatch 小Z",
					}),
				}),
			}),
		);
	});

	it("rejects invalid package directory entries", () => {
		createPetSuitePackageBundleFromEntriesMock.mockReturnValue(null);

		const result = createOpenedPetSuitePackageReviewFromEntries({
			packageId: "imported-123-source-pet",
			entries: { "manifest.json": new Uint8Array([1]) },
		});

		expect(result).toEqual({ status: "failed", reason: "archive-invalid" });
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
});
