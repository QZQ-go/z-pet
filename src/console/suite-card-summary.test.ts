import { describe, expect, it } from "vitest";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import type { PetSuite } from "../state/pet-preferences";
import {
	formatSuiteSizeLabel,
	projectPetSuiteCardSummary,
} from "./suite-card-summary";

function createSuite(overrides: Partial<PetSuite> = {}): PetSuite {
	return {
		id: "suite-default",
		name: "猫娘小Z",
		provenance: {
			type: "template-seeded",
			templateId: "default-pet",
			templateVersion: 2,
		},
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		appearanceRefs: {},
		actionEditorActionGroupSettings: {},
		createdActionGroups: [],
		galleryItems: [],
		...overrides,
	};
}

describe("projectPetSuiteCardSummary", () => {
	it("summarizes a template-seeded suite with system preview refs", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				appearanceRefs: {
					idle: { type: "system", assetId: "default-pet/idle" },
					working: { type: "system", assetId: "default-pet/working" },
					"rest-phone": { type: "system", assetId: "default-pet/rest-phone" },
				},
			}),
			activeSuiteId: "suite-default",
		});

		expect(summary).toMatchObject({
			suiteId: "suite-default",
			name: "猫娘小Z",
			isActive: true,
			provenanceLabel: "默认套组",
			imageCount: 3,
			galleryItemCount: 0,
			configuredSlotCount: 3,
			createdActionGroupCount: 0,
			totalAssetBytes: null,
			formatLabels: [],
			maxImageSizeLabel: null,
			completeness: {
				configured: 3,
				expected: 6,
				label: "3 / 6 核心素材",
				tone: "warning",
			},
		});
		expect(summary.primaryPreviewSrc).toBe("/src/assets/pet-xiaoz-idle.webp");
		expect(summary.configuredCoreSlotLabels).toEqual([
			"idle",
			"working",
			"rest-phone",
		]);
	});

	it("summarizes imported suites from installed refs, legacy sources, and gallery items", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				id: "suite-imported",
				name: "导入狐",
				provenance: { type: "imported", packageId: "pkg-fox" },
				appearanceRefs: {
					idle: { type: "user", assetId: "user:pkg-fox/idle" },
				},
				appearanceSources: {
					working: "data:image/png;base64,working",
				},
				createdActionGroups: [
					{
						id: "created-wave",
						name: "挥手",
						stateGroupId: "user-feedback",
						visualSlot: "feedback-shy",
						durationMs: 1200,
						selectedAppliedActionId: null,
					},
				],
				galleryItems: [
					{
						id: "gallery-idle",
						assetId: "user:pkg-fox/idle",
						name: "Idle",
						originalImageName: "idle.png",
						userImageName: "idle.png",
						src: "blob:idle",
					},
					{
						id: "gallery-alt",
						name: "Alt",
						originalImageName: "alt.png",
						userImageName: "alt.png",
						src: "data:image/webp;base64,alt",
					},
				],
			}),
			activeSuiteId: "suite-default",
			installedAssetRegistry: {
				"user:pkg-fox/idle": {
					type: "user",
					assetId: "user:pkg-fox/idle",
					src: "asset://idle.webp",
					hitTestSrc: "asset://idle.webp",
				},
			},
		});

		expect(summary.isActive).toBe(false);
		expect(summary.provenanceLabel).toBe("导入包");
		expect(summary.previewSources).toEqual([
			"asset://idle.webp",
			"data:image/png;base64,working",
			"blob:idle",
			"data:image/webp;base64,alt",
		]);
		expect(summary.imageCount).toBe(4);
		expect(summary.galleryItemCount).toBe(2);
		expect(summary.createdActionGroupCount).toBe(1);
		expect(summary.completeness.label).toBe("2 / 6 核心素材");
	});

	it("keeps empty suites stable and labels unknown size", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				id: "suite-empty",
				name: "空套组",
				provenance: { type: "user" },
			}),
			activeSuiteId: "suite-default",
		});

		expect(summary.primaryPreviewSrc).toBeNull();
		expect(summary.previewSources).toEqual([]);
		expect(summary.imageCount).toBe(0);
		expect(summary.provenanceLabel).toBe("本地创建");
		expect(summary.completeness).toMatchObject({
			configured: 0,
			expected: 6,
			label: "未配置核心素材",
			tone: "neutral",
		});
		expect(formatSuiteSizeLabel(summary.totalAssetBytes)).toBe("未估算大小");
	});
});
