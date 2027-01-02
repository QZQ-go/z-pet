import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { collectGalleryClips, type GalleryClip } from "./clip-catalog";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { isBuiltinPetSuite, type PetSuite, type SuiteAssetRef } from "../state/pet-preferences";
import {
	DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	type InstalledAssetStoreIndex,
	type InstalledUserAssetEntry,
	isUserAssetId,
} from "../asset-store/pet-installed-asset-store";

export interface PetSuiteCardSummary {
	suiteId: string;
	name: string;
	importedAt: string | null;
	isActive: boolean;
	provenanceLabel: string;
	previewSources: string[];
	primaryPreviewSrc: string | null;
	imageCount: number;
	clipCount: number;
	galleryItemCount: number;
	configuredSlotCount: number;
	actionGroupCount: number;
	createdActionGroupCount: number;
	hasKnowledgeSkill: boolean;
	totalAssetBytes: number | null;
	formatLabels: string[];
	maxImageSizeLabel: string | null;
	configuredCoreSlotLabels: string[];
	completeness: {
		configured: number;
		expected: number;
		ratio: number;
		label: string;
		tone: "neutral" | "warning" | "success";
	};
}

export const PET_SUITE_CARD_CORE_APPEARANCE_SLOTS = [
	"idle",
	"working",
	"free-activity",
] as const satisfies readonly PetVisualSlot[];

const CORE_SLOT_LABELS = {
	idle: "idle",
	working: "working",
	"free-activity": "自由活动",
} as const satisfies Record<(typeof PET_SUITE_CARD_CORE_APPEARANCE_SLOTS)[number], string>;

export function projectPetSuiteCardSummary({
	suite,
	activeSuiteId,
	installedAssetStoreIndex = DEFAULT_INSTALLED_ASSET_STORE_INDEX,
	installedAssetRegistry = {},
}: {
	suite: PetSuite;
	activeSuiteId: string;
	installedAssetStoreIndex?: InstalledAssetStoreIndex;
	installedAssetRegistry?: InstalledAssetRegistry;
}): PetSuiteCardSummary {
	const configuredSlots = collectConfiguredSlots(suite);
	const previewSources = collectPreviewSources(suite, installedAssetRegistry);
	const imageCount = collectImageKeys(suite, installedAssetStoreIndex, installedAssetRegistry).size;
	const clips = collectGalleryClips(suite);
	const assetStats = projectInstalledAssetStats(suite, clips, installedAssetStoreIndex);
	const createdActionGroupCount = suite.createdActionGroups.length;
	const configuredCoreSlotLabels = PET_SUITE_CARD_CORE_APPEARANCE_SLOTS
		.filter((slot) => configuredSlots.has(slot))
		.map((slot) => CORE_SLOT_LABELS[slot]);
	const completeness = projectCoreCompleteness(configuredCoreSlotLabels.length);

	return {
		suiteId: suite.id,
		name: suite.name,
		importedAt: formatSuiteImportedAt(suite.importedAt),
		isActive: suite.id === activeSuiteId,
		provenanceLabel: formatSuiteProvenanceLabel(suite),
		previewSources,
		primaryPreviewSrc: previewSources[0] ?? null,
		imageCount,
		clipCount: clips.length,
		galleryItemCount: suite.galleryItems.length,
		configuredSlotCount: configuredSlots.size,
		actionGroupCount: countActionGroups(suite),
		createdActionGroupCount,
		hasKnowledgeSkill: Boolean(suite.knowledgeSkill),
		totalAssetBytes: assetStats.totalAssetBytes,
		formatLabels: assetStats.formatLabels,
		maxImageSizeLabel: assetStats.maxImageSizeLabel,
		configuredCoreSlotLabels,
		completeness,
	};
}

export function formatSuiteImportedAt(value: string | undefined): string | null {
	if (!value || !Number.isFinite(Date.parse(value))) {
		return null;
	}

	const date = new Date(value);
	const parts = [
		date.getFullYear().toString().padStart(4, "0"),
		(date.getMonth() + 1).toString().padStart(2, "0"),
		date.getDate().toString().padStart(2, "0"),
	];
	const time = [
		date.getHours().toString().padStart(2, "0"),
		date.getMinutes().toString().padStart(2, "0"),
	].join(":");
	return `${parts.join("-")} ${time}`;
}

export function formatSuiteSizeLabel(totalAssetBytes: number | null): string {
	if (totalAssetBytes === null) {
		return "未估算大小";
	}

	if (totalAssetBytes < 1024) {
		return `${totalAssetBytes} B`;
	}

	if (totalAssetBytes < 1024 * 1024) {
		return `${(totalAssetBytes / 1024).toFixed(0)} KB`;
	}

	return `${(totalAssetBytes / (1024 * 1024)).toFixed(1)} MB`;
}

function collectConfiguredSlots(suite: PetSuite): Set<PetVisualSlot> {
	return new Set([
		...Object.keys(suite.appearanceRefs),
		...Object.keys(suite.appearanceSources),
	] as PetVisualSlot[]);
}

function collectPreviewSources(
	suite: PetSuite,
	installedAssetRegistry: InstalledAssetRegistry,
): string[] {
	const previewSources = new Set<string>();
	const pushPreview = (src: string | null | undefined): void => {
		const normalizedSrc = typeof src === "string" ? src.trim() : "";
		if (normalizedSrc.length > 0) {
			previewSources.add(normalizedSrc);
		}
	};

	// A legacy inline idle still takes precedence over other configured slots.
	pushPreview(
		resolveAppearanceRefSource(suite.appearanceRefs.idle, installedAssetRegistry)
			?? suite.appearanceSources.idle,
	);

	for (const slot of PET_SUITE_CARD_CORE_APPEARANCE_SLOTS) {
		pushPreview(resolveAppearanceRefSource(suite.appearanceRefs[slot], installedAssetRegistry));
	}

	for (const slot of PET_SUITE_CARD_CORE_APPEARANCE_SLOTS) {
		pushPreview(suite.appearanceSources[slot]);
	}

	for (const src of Object.values(suite.appearanceSources)) {
		pushPreview(src);
	}

	for (const item of suite.galleryItems) {
		pushPreview(item.src);
	}

	return [...previewSources].slice(0, 6);
}

function resolveAppearanceRefSource(
	ref: SuiteAssetRef | undefined,
	installedAssetRegistry: InstalledAssetRegistry,
): string | null {
	if (!ref) {
		return null;
	}

	const entry = ref.type === "system"
		? BUILT_IN_ASSET_REGISTRY[ref.assetId]
		: installedAssetRegistry[ref.assetId];

	if (!entry || entry.type !== ref.type) {
		return null;
	}

	return entry.src;
}

function collectImageKeys(
	suite: PetSuite,
	installedAssetStoreIndex: InstalledAssetStoreIndex,
	installedAssetRegistry: InstalledAssetRegistry,
): Set<string> {
	// A persisted suite can carry both an asset reference and its resolved URL.
	// Use one identity across appearances, the gallery and action materials.
	const assetIdBySrc = new Map<string, string>();
	const sourceByAssetId = new Map<string, string>();
	for (const asset of [
		...Object.values(BUILT_IN_ASSET_REGISTRY),
		...Object.values(installedAssetRegistry),
		...installedAssetStoreIndex.assets,
		...suite.galleryItems,
	]) {
		if (asset.src?.trim() && asset.assetId?.trim()) {
			assetIdBySrc.set(asset.src.trim(), asset.assetId.trim());
			if (!sourceByAssetId.has(asset.assetId.trim())) {
				sourceByAssetId.set(asset.assetId.trim(), asset.src.trim());
			}
		}
	}
	const imageKeys = new Set<string>();
	const assetKey = (assetId: string): string => {
		const src = sourceByAssetId.get(assetId);
		return src ? `src:${src}` : `asset:${assetId}`;
	};
	const addAsset = (assetId: string | undefined): void => {
		if (assetId?.trim()) imageKeys.add(assetKey(assetId.trim()));
	};
	const addSource = (src: string | undefined): void => {
		const normalizedSrc = src?.trim();
		if (!normalizedSrc) return;
		const assetId = assetIdBySrc.get(normalizedSrc);
		imageKeys.add(assetId ? assetKey(assetId) : `src:${normalizedSrc}`);
	};
	Object.values(suite.appearanceRefs).forEach((ref) => addAsset(ref?.assetId));
	Object.values(suite.appearanceSources).forEach(addSource);
	suite.galleryItems.forEach((item) => {
		if (item.assetId?.trim()) addAsset(item.assetId);
		else addSource(item.src);
	});

	if (suite.actionGroupsV2) {
		for (const group of suite.actionGroupsV2.groups) {
			if (group.lifecycle.state === "removed") continue;
			group.visual.materialPool.materials.forEach((material) => addAsset(material.assetRef.assetId));
		}
	} else {
		const removedIds = new Set(suite.removedActionEditorActionGroupIds);
		for (const group of [...(suite.actionGroups ?? []), ...suite.createdActionGroups]) {
			if (removedIds.has(group.id)) continue;
			addAsset(group.assetRef?.assetId);
			addSource(group.imageSrc);
		}
		for (const pool of suite.actionGroupMaterialPools ?? []) {
			if (removedIds.has(pool.actionGroupId)) continue;
			addAsset(pool.coverAssetRef?.assetId);
			pool.materialRefs.forEach((material) => addAsset(material.assetRef.assetId));
		}
	}
	return imageKeys;
}

function projectInstalledAssetStats(
	suite: PetSuite,
	clips: readonly GalleryClip[],
	installedAssetStoreIndex: InstalledAssetStoreIndex,
): Pick<PetSuiteCardSummary, "totalAssetBytes" | "formatLabels" | "maxImageSizeLabel"> {
	const installedAssetsById = new Map(
		installedAssetStoreIndex.assets.map((asset) => [asset.assetId, asset]),
	);
	const installedAssetIdBySrc = new Map(
		installedAssetStoreIndex.assets.map((asset) => [asset.src, asset.assetId]),
	);
	const referencedAssetIds = collectReferencedUserAssetIds(suite, installedAssetIdBySrc);
	// A sheet contributes its installed bytes once, but its tiled dimensions are not a portrait size.
	const pageIds = new Set<string>();
	for (const { clip } of clips) {
		for (const page of clip.pages) {
			if (page.type === "user") pageIds.add(page.assetId);
		}
	}
	const installedAssets: InstalledUserAssetEntry[] = [];

	for (const assetId of new Set([...referencedAssetIds, ...pageIds])) {
		const installedAsset = installedAssetsById.get(assetId);
		if (!installedAsset) {
			return {
				totalAssetBytes: null,
				formatLabels: [],
				maxImageSizeLabel: null,
			};
		}

		installedAssets.push(installedAsset);
	}

	if (installedAssets.length === 0) {
		return {
			totalAssetBytes: null,
			formatLabels: [],
			maxImageSizeLabel: null,
		};
	}

	const totalAssetBytes = installedAssets.reduce(
		(total, asset) => total + asset.size,
		0,
	);
	const formatLabels = Array.from(new Set(
		installedAssets.map((asset) => formatInstalledAssetMime(asset.mime)),
	)).sort();
	const maxImageEdge = installedAssets.reduce<number | null>((maxEdge, asset) => {
		if (!asset.imageSize || pageIds.has(asset.assetId)) {
			return maxEdge;
		}

		const assetMaxEdge = Math.max(asset.imageSize.width, asset.imageSize.height);
		return maxEdge === null ? assetMaxEdge : Math.max(maxEdge, assetMaxEdge);
	}, null);

	return {
		totalAssetBytes,
		formatLabels,
		maxImageSizeLabel: maxImageEdge === null ? null : `最大 ${maxImageEdge}px`,
	};
}

function collectReferencedUserAssetIds(
	suite: PetSuite,
	installedAssetIdBySrc: Map<string, string>,
): Set<string> {
	const assetIds = new Set<string>();
	const addRef = (ref: SuiteAssetRef | null | undefined): void => {
		if (ref?.type === "user") {
			assetIds.add(ref.assetId);
		}
	};
	const addSrc = (src: string | null | undefined): void => {
		const normalizedSrc = typeof src === "string" ? src.trim() : "";
		const assetId = normalizedSrc.length > 0 ? installedAssetIdBySrc.get(normalizedSrc) : undefined;
		if (assetId) {
			assetIds.add(assetId);
		}
	};

	Object.values(suite.appearanceRefs).forEach(addRef);
	Object.values(suite.appearanceSources).forEach(addSrc);
	suite.createdActionGroups.forEach((group) => {
		addRef(group.assetRef);
		addSrc(group.imageSrc);
	});
	(suite.actionGroups ?? []).forEach((group) => {
		addRef(group.assetRef);
		addSrc(group.imageSrc);
	});
	(suite.actionGroupMaterialPools ?? []).forEach((pool) => {
		addRef(pool.coverAssetRef);
		pool.materialRefs.forEach((materialRef) => addRef(materialRef.assetRef));
	});
	suite.galleryItems.forEach((item) => {
		const assetId = item.assetId?.trim();
		if (assetId && isUserAssetId(assetId)) {
			assetIds.add(assetId);
			return;
		}

		addSrc(item.src);
	});

	return assetIds;
}

function formatInstalledAssetMime(mime: InstalledUserAssetEntry["mime"]): string {
	return mime === "image/png" ? "PNG" : "WebP";
}

function countActionGroups(suite: PetSuite): number {
	if (suite.actionGroupsV2) {
		return suite.actionGroupsV2.groups.filter((group) => group.lifecycle.state === "active").length;
	}
	const removedIds = new Set(suite.removedActionEditorActionGroupIds);
	return new Set([
		...(suite.actionGroups !== undefined
			? suite.actionGroups.map((group) => group.id)
			: Object.keys(suite.actionEditorActionGroupSettings)),
		...suite.createdActionGroups.map((group) => group.id),
	].filter((id) => !removedIds.has(id))).size;
}

function projectCoreCompleteness(configured: number): PetSuiteCardSummary["completeness"] {
	const expected = PET_SUITE_CARD_CORE_APPEARANCE_SLOTS.length;
	const ratio = configured / expected;
	const label = configured === 0
		? "未配置核心素材"
		: `${configured} / ${expected} 核心素材`;
	const tone = configured === expected ? "success" : configured > 0 ? "warning" : "neutral";

	return {
		configured,
		expected,
		ratio,
		label,
		tone,
	};
}

function formatSuiteProvenanceLabel(suite: PetSuite): string {
	if (isBuiltinPetSuite(suite)) {
		return "官方内置";
	}

	if (suite.provenance?.type !== "imported") {
		return "本地创建";
	}

	return suite.provenance.packageId ? "导入包" : "导入套组";
}
