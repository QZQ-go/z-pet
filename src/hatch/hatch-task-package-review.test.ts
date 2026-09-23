import { beforeEach, describe, expect, it, vi } from "vitest";
import { openHatchTaskPackageForReview } from "./hatch-task-package-review";

const { parsePetSuitePackageArchiveMock, recordRendererDiagnosticMock } = vi.hoisted(() => ({
	parsePetSuitePackageArchiveMock: vi.fn(),
	recordRendererDiagnosticMock: vi.fn(),
}));

vi.mock("../suite/pet-suite-package-archive", () => ({
	parsePetSuitePackageArchive: parsePetSuitePackageArchiveMock,
}));

vi.mock("../diagnostics/local-diagnostic-producer", () => ({
	recordRendererDiagnostic: recordRendererDiagnosticMock,
}));

describe("hatch task package review", () => {
	beforeEach(() => {
		parsePetSuitePackageArchiveMock.mockReset();
		recordRendererDiagnosticMock.mockReset();
	});

	it("opens a private hatch task package as the shared suite review model", async () => {
		const archiveBytes = [1, 2, 3];
		parsePetSuitePackageArchiveMock.mockResolvedValue({
			manifest: {
				metadata: {
					id: "hatch-xiao-z",
					name: "Hatch 小Z",
					author: "Z-Pet",
					version: "1.0.0",
					description: "",
				},
				suite: {
					name: "Hatch 小Z",
					appearanceRefs: {
						idle: { type: "package", assetId: "asset-idle" },
						working: { type: "package", assetId: "asset-working" },
					},
					actionRoutes: {
						version: 1,
						routes: [
							{
								id: "route:pet-click.body",
								trigger: { token: "pet-click.body" },
								selection: { type: "single", actionGroupId: "idle" },
								completion: { type: "return", target: "previous" },
							},
						],
					},
					galleryItems: [],
				},
				assets: {
					"asset-idle": {},
					"asset-working": {},
				},
			},
			preview: {
				mime: "image/webp",
				bytes: new Uint8Array([9, 8, 7]),
				size: 3,
			},
		});

		const result = await openHatchTaskPackageForReview({
			taskId: "hatch-abc123",
			invoke: vi.fn(async () => ({
				packageId: "hatch-package-review123",
				bytes: archiveBytes,
			})),
			context: {
				requiredAppearanceSlots: ["idle", "working"],
			},
		});

		expect(result).toEqual({
			status: "opened",
			package: {
				packageId: "hatch-package-review123",
				bytes: new Uint8Array(archiveBytes),
				summary: {
					packageName: "Hatch 小Z",
					packageId: "hatch-xiao-z",
					author: "Z-Pet",
					version: "1.0.0",
					suiteName: "Hatch 小Z",
					assetCount: 2,
					galleryItemCount: 2,
					hasPreview: true,
					routeCount: 1,
					sourceKind: undefined,
				},
				preview: {
					kind: "package-preview",
					mime: "image/webp",
					bytes: new Uint8Array([9, 8, 7]),
					size: 3,
				},
			},
		});
		expect(JSON.stringify(recordRendererDiagnosticMock.mock.calls)).not.toContain(
			"/Users/example",
		);
	});

	it("fails safely when the native payload is not an opaque hatch package", async () => {
		const result = await openHatchTaskPackageForReview({
			taskId: "hatch-abc123",
			invoke: vi.fn(async () => ({
				packageId: "/Users/example/private/package.zpet",
				bytes: [1, 2, 3],
			})),
		});

		expect(result).toEqual({ status: "failed", reason: "open-failed" });
		expect(parsePetSuitePackageArchiveMock).not.toHaveBeenCalled();
	});
});
