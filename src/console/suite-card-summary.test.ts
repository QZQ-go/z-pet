import { describe, expect, it } from "vitest";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import { sanitizePetPreferences, type PetSuite } from "../state/pet-preferences";
import { createBuiltinPetSuite } from "../state/pet-system-suite-template";
import {
	formatSuiteImportedAt,
	formatSuiteSizeLabel,
	projectPetSuiteCardSummary,
} from "./suite-card-summary";

function createSuite(overrides: Partial<PetSuite> = {}): PetSuite {
	return {
		id: "suite-default",
		name: "猫娘小Z",
		provenance: { type: "user" },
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
	it("shows legacy idle before other slots with installed refs", () => {
		const idleSrc = "data:image/png;base64,idle";
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				appearanceRefs: {
					working: { type: "system", assetId: "default-pet/working" },
				},
				appearanceSources: { idle: idleSrc },
			}),
			activeSuiteId: "suite-default",
		});
		expect(summary.primaryPreviewSrc).toBe(idleSrc);
	});

	it("formats a local suite import timestamp for the card summary", () => {
		expect(formatSuiteImportedAt("2026-09-25T14:01:00.000Z")).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
		expect(formatSuiteImportedAt(undefined)).toBeNull();
	});

	it("summarizes the builtin pet as a complete system-backed suite", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createBuiltinPetSuite(),
			activeSuiteId: "suite-imported",
		});

		expect(summary.primaryPreviewSrc).toBe("/src/assets/pet-xiaoz-idle.webp");
		expect(summary.imageCount).toBe(16);
		expect(summary.clipCount).toBe(7);
		expect(summary.actionGroupCount).toBe(21);
		expect(summary.galleryItemCount).toBe(15);
		expect(summary.completeness).toMatchObject({
			configured: 3,
			expected: 3,
			label: "3 / 3 核心素材",
			tone: "success",
		});
	});

	it("counts installed clip bytes once without treating the sheet as an image", () => {
		const suite = createBuiltinPetSuite();
		const assetId = "user:imported/test/sheet";
		suite.clips!.butterfly.pages[0] = { type: "user", assetId };
		suite.clips!.ice.pages[0] = { type: "user", assetId };
		const summary = projectPetSuiteCardSummary({
			suite, activeSuiteId: suite.id,
			installedAssetStoreIndex: {
				version: 1,
				assets: [{
					assetId, src: "asset://sheet.webp", mime: "image/webp", size: 4096,
					imageSize: { width: 1374, height: 1224 }, source: "imported", packageId: "test",
				}],
			},
		});
		expect(summary).toMatchObject({ imageCount: 16, clipCount: 7, totalAssetBytes: 4096, maxImageSizeLabel: null });
	});

	it("keeps image counts stable after persistence resolves duplicate source URLs", () => {
		const suite = createBuiltinPetSuite();
		const persisted = sanitizePetPreferences({ suiteLibrary: { activeSuiteId: suite.id, suites: [suite] } });
		const summary = projectPetSuiteCardSummary({ suite: persisted.suiteLibrary.suites[0], activeSuiteId: suite.id });

		expect(summary.provenanceLabel).toBe("官方内置");
		expect(summary.imageCount).toBe(16);
		expect(summary.actionGroupCount).toBe(21);
	});

	it("counts active V2 groups and pool-only images without reviving removed legacy groups", () => {
		const template = createBuiltinPetSuite();
		const active = structuredClone(template.actionGroupsV2!.groups[0]);
		active.visual.materialPool.materials = [{
			id: "pool-only", assetRef: { type: "user", assetId: "user:upload/pool-only" }, enabled: true,
		}];
		const removed = structuredClone(template.actionGroupsV2!.groups[1]);
		removed.lifecycle.state = "removed";
		const suite = createSuite({
			actionGroupsV2: { version: 2, groups: [active, removed] },
			actionGroups: template.actionGroups,
			actionEditorActionGroupSettings: template.actionEditorActionGroupSettings,
		});
		const summary = projectPetSuiteCardSummary({ suite, activeSuiteId: suite.id });

		expect(summary.actionGroupCount).toBe(1);
		expect(summary.imageCount).toBe(1);
	});

	it("flags suites that carry a knowledge skill", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				knowledgeSkill: {
					schemaVersion: 1,
					kind: "lore",
					text: "# 星穹列车\n\n流萤的虚构经历。",
				},
			}),
			activeSuiteId: "suite-default",
		});

		expect(summary.hasKnowledgeSkill).toBe(true);
		expect(projectPetSuiteCardSummary({
			suite: createSuite(),
			activeSuiteId: "suite-default",
		}).hasKnowledgeSkill).toBe(false);
	});

	it("summarizes a user suite with system preview refs", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				appearanceRefs: {
					idle: { type: "system", assetId: "default-pet/idle" },
					working: { type: "system", assetId: "default-pet/working" },
					"free-activity": { type: "system", assetId: "default-pet/rest-phone" },
				},
			}),
			activeSuiteId: "suite-default",
		});

		expect(summary).toMatchObject({
			suiteId: "suite-default",
			name: "猫娘小Z",
			isActive: true,
			provenanceLabel: "本地创建",
			imageCount: 3,
			galleryItemCount: 0,
			configuredSlotCount: 3,
			createdActionGroupCount: 0,
			totalAssetBytes: null,
			formatLabels: [],
			maxImageSizeLabel: null,
			completeness: {
				configured: 3,
				expected: 3,
				label: "3 / 3 核心素材",
				tone: "success",
			},
		});
		expect(summary.primaryPreviewSrc).toBe("/src/assets/pet-xiaoz-idle.webp");
		expect(summary.configuredCoreSlotLabels).toEqual([
			"idle",
			"working",
			"自由活动",
		]);
	});

	it("summarizes imported suites from installed refs, legacy sources, and gallery items", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				id: "suite-imported",
				name: "导入狐",
				provenance: { type: "imported", packageId: "pkg-fox" },
				appearanceRefs: {
					idle: { type: "user", assetId: "user:imported/pkg-fox/idle" },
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
						assetId: "user:imported/pkg-fox/idle",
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
				"user:imported/pkg-fox/idle": {
					type: "user",
					assetId: "user:imported/pkg-fox/idle",
					src: "asset://idle.webp",
					hitTestSrc: "asset://idle.webp",
				},
			},
			installedAssetStoreIndex: {
				version: 1,
				assets: [
					{
						assetId: "user:imported/pkg-fox/idle",
						src: "asset://idle.webp",
						mime: "image/webp",
						size: 2048,
						imageSize: { width: 512, height: 384 },
						source: "imported",
						packageId: "pkg-fox",
					},
				],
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
		expect(summary.imageCount).toBe(3);
		expect(summary.galleryItemCount).toBe(2);
		expect(summary.createdActionGroupCount).toBe(1);
		expect(summary.totalAssetBytes).toBe(2048);
		expect(summary.formatLabels).toEqual(["WebP"]);
		expect(summary.maxImageSizeLabel).toBe("最大 512px");
		expect(summary.completeness.label).toBe("2 / 3 核心素材");
	});

	it("deduplicates installed assets and combines format and size labels", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				id: "suite-mixed",
				name: "混合素材",
				provenance: { type: "imported", packageId: "pkg-mixed" },
				appearanceRefs: {
					idle: { type: "user", assetId: "user:imported/pkg-mixed/idle" },
				},
				createdActionGroups: [
					{
						id: "created-wave",
						name: "挥手",
						stateGroupId: "user-feedback",
						visualSlot: "feedback-shy",
						assetRef: { type: "user", assetId: "user:imported/pkg-mixed/alt" },
						durationMs: 1200,
						selectedAppliedActionId: null,
					},
				],
				galleryItems: [
					{
						id: "gallery-idle",
						assetId: "user:imported/pkg-mixed/idle",
						name: "Idle",
						originalImageName: "idle.webp",
						userImageName: "idle.webp",
						src: "asset://idle.webp",
					},
					{
						id: "gallery-alt",
						assetId: "user:imported/pkg-mixed/alt",
						name: "Alt",
						originalImageName: "alt.png",
						userImageName: "alt.png",
						src: "asset://alt.png",
					},
				],
			}),
			activeSuiteId: "suite-default",
			installedAssetStoreIndex: {
				version: 1,
				assets: [
					{
						assetId: "user:imported/pkg-mixed/idle",
						src: "asset://idle.webp",
						mime: "image/webp",
						size: 2048,
						imageSize: { width: 512, height: 384 },
						source: "imported",
						packageId: "pkg-mixed",
					},
					{
						assetId: "user:imported/pkg-mixed/alt",
						src: "asset://alt.png",
						mime: "image/png",
						size: 1024,
						imageSize: { width: 128, height: 768 },
						source: "imported",
						packageId: "pkg-mixed",
					},
				],
			},
		});

		expect(summary.totalAssetBytes).toBe(3072);
		expect(formatSuiteSizeLabel(summary.totalAssetBytes)).toBe("3 KB");
		expect(summary.formatLabels).toEqual(["PNG", "WebP"]);
		expect(summary.maxImageSizeLabel).toBe("最大 768px");
	});

	it("keeps size unknown when a referenced installed asset is missing", () => {
		const summary = projectPetSuiteCardSummary({
			suite: createSuite({
				id: "suite-missing",
				name: "缺失素材",
				appearanceRefs: {
					idle: { type: "user", assetId: "user:imported/pkg-missing/idle" },
				},
			}),
			activeSuiteId: "suite-default",
			installedAssetStoreIndex: {
				version: 1,
				assets: [],
			},
		});

		expect(summary.totalAssetBytes).toBeNull();
		expect(summary.formatLabels).toEqual([]);
		expect(summary.maxImageSizeLabel).toBeNull();
		expect(formatSuiteSizeLabel(summary.totalAssetBytes)).toBe("未估算大小");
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
			expected: 3,
			label: "未配置核心素材",
			tone: "neutral",
		});
		expect(formatSuiteSizeLabel(summary.totalAssetBytes)).toBe("未估算大小");
	});
});
