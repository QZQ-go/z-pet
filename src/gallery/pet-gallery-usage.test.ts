import { describe, expect, it } from "vitest";
import {
	collectGalleryAssetUsage,
	resolveGalleryItemUsage,
} from "./pet-gallery-usage";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";

describe("pet-gallery-usage", () => {
	it("marks active suite appearance refs as active and locked", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Imported Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {
						idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
					},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
			],
		});

		expect(usage.byAssetId["user:imported/pkg-1/idle"]).toEqual({
			active: true,
			locked: true,
			references: [
				{
					suiteId: "suite-1",
					suiteName: "Imported Pet",
					kind: "appearance",
					slot: "idle",
				},
			],
		});
	});

	it("marks legacy active suite appearance sources as active by src", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Imported Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {
						idle: "asset://local/imported/pkg-1/idle.webp",
					},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
			],
		});

		expect(usage.bySrc["asset://local/imported/pkg-1/idle.webp"]).toEqual({
			active: true,
			locked: true,
			references: [
				{
					suiteId: "suite-1",
					suiteName: "Imported Pet",
					kind: "appearance",
					slot: "idle",
				},
			],
		});
	});

	it("resolves gallery item usage by stable asset id before src", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Imported Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {
						idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
					},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
			],
		});

		expect(
			resolveGalleryItemUsage(
				{
					id: "suite-1-gallery-idle",
					name: "idle",
					originalImageName: "idle.webp",
					userImageName: "",
					src: "/stale-render-src.webp",
					assetId: "user:imported/pkg-1/idle",
					suiteId: "suite-1",
				},
				usage,
			),
		).toEqual({
			active: true,
			locked: true,
			references: [
				{
					suiteId: "suite-1",
					suiteName: "Imported Pet",
					kind: "appearance",
					slot: "idle",
				},
			],
		});
	});

	it("merges stable asset id and legacy src usage for gallery items", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Active Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {
						idle: "/idle.webp",
					},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
				{
					id: "suite-2",
					name: "Inactive Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {
						idle: { type: "user", assetId: "user:imported/pkg-1/idle" },
					},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
				},
			],
		});

		expect(
			resolveGalleryItemUsage(
				{
					id: "suite-1-gallery-idle",
					name: "idle",
					originalImageName: "idle.webp",
					userImageName: "",
					src: "/idle.webp",
					assetId: "user:imported/pkg-1/idle",
					suiteId: "suite-1",
				},
				usage,
			),
		).toEqual({
			active: true,
			locked: true,
			references: [
				{
					suiteId: "suite-2",
					suiteName: "Inactive Pet",
					kind: "appearance",
					slot: "idle",
				},
				{
					suiteId: "suite-1",
					suiteName: "Active Pet",
					kind: "appearance",
					slot: "idle",
				},
			],
		});
	});

	it("marks action group asset refs as locked usage", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Active Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [
						{
							id: "user-rest-phone-custom",
							stateGroupId: "free-activity",
							visualSlot: "free-activity",
							assetRef: {
								type: "user",
								assetId: "user:imported/pkg-1/rest-phone",
							},
							durationMs: 7000,
							selectedAppliedActionId: null,
						},
					],
					galleryItems: [],
				},
			],
		});

		expect(usage.byAssetId["user:imported/pkg-1/rest-phone"]).toEqual({
			active: true,
			locked: true,
			references: [
				{
					suiteId: "suite-1",
					suiteName: "Active Pet",
					kind: "action-group",
					slot: "free-activity",
					actionGroupId: "user-rest-phone-custom",
				},
			],
		});
	});

	it("marks actionGroupsV2 material pool refs as action group usage", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Active Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [],
					galleryItems: [],
					actionGroupsV2: {
						version: 2,
						groups: [
							{
								id: "feedback-shy",
								source: "system",
								lifecycle: { state: "active" },
								display: { name: "害羞反馈" },
								behavior: {
									stateGroupId: "user-feedback",
									trigger: { triggerRef: "pet-click.head" },
									motion: { selectedAppliedActionId: null },
									duration: { type: "fixed", durationMs: 5000 },
									returnTarget: { type: "previous" },
								},
								visual: {
									slotRef: "feedback-shy",
									materialPool: {
										materials: [
											{
												id: "mat-shy",
												assetRef: {
													type: "user",
													assetId: "user:gallery-shy",
												},
												enabled: true,
											},
										],
									},
								},
							},
						],
					},
				},
			],
		});

		expect(usage.byAssetId["user:gallery-shy"]).toEqual({
			active: true,
			locked: true,
			references: [
				{
					suiteId: "suite-1",
					suiteName: "Active Pet",
					kind: "action-group",
					slot: "feedback-shy",
					actionGroupId: "feedback-shy",
					actionGroupName: "害羞反馈",
				},
			],
		});
	});

	it("deduplicates references when stable asset id and legacy src point to the same action group", () => {
		const usage = collectGalleryAssetUsage({
			activeSuiteId: "suite-1",
			suites: [
				{
					id: "suite-1",
					name: "Active Pet",
					restConfig: DEFAULT_PET_REST_CONFIG,
					appearanceSources: {},
					appearanceRefs: {},
					actionEditorActionGroupSettings: {},
					createdActionGroups: [
						{
							id: "user-rest-phone-custom",
							name: "自定义手机",
							stateGroupId: "free-activity",
							visualSlot: "free-activity",
							assetRef: {
								type: "user",
								assetId: "user:imported/pkg-1/rest-phone",
							},
							imageSrc: "/rest-phone.webp",
							durationMs: 7000,
							selectedAppliedActionId: null,
						},
					],
					galleryItems: [],
				},
			],
		});

		expect(
			resolveGalleryItemUsage(
				{
					id: "suite-1-gallery-rest-phone",
					name: "rest-phone",
					originalImageName: "rest-phone.webp",
					userImageName: "",
					src: "/rest-phone.webp",
					assetId: "user:imported/pkg-1/rest-phone",
					suiteId: "suite-1",
				},
				usage,
			).references,
		).toEqual([
			{
				suiteId: "suite-1",
				suiteName: "Active Pet",
				kind: "action-group",
				slot: "free-activity",
				actionGroupId: "user-rest-phone-custom",
				actionGroupName: "自定义手机",
			},
		]);
	});
});
