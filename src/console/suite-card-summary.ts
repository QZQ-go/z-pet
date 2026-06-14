import type { InstalledAssetRegistry } from "../asset-store/pet-asset-registry";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import type { PetSuite, SuiteAssetRef } from "../state/pet-preferences";

export interface PetSuiteCardSummary {
	suiteId: string;
	name: string;
	isActive: boolean;
	provenanceLabel: string;
	previewSources: string[];
	primaryPreviewSrc: string | null;
	imageCount: number;
	galleryItemCount: number;
	configuredSlotCount: number;
	actionGroupCount: number;
	createdActionGroupCount: number;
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
	"rest-phone",
	"rest-tiptoe",
	"rest-popsicle",
	"rest-looking",
] as const satisfies readonly PetVisualSlot[];

const CORE_SLOT_LABELS = {
	idle: "idle",
	working: "working",
	"rest-phone": "rest-phone",
	"rest-tiptoe": "rest-tiptoe",
	"rest-popsicle": "rest-popsicle",
	"rest-looking": "rest-looking",
} as const satisfies Record<(typeof PET_SUITE_CARD_CORE_APPEARANCE_SLOTS)[number], string>;

export function projectPetSuiteCardSummary({
	suite,
	activeSuiteId,
	installedAssetRegistry = {},
}: {
	suite: PetSuite;
	activeSuiteId: string;
	installedAssetRegistry?: InstalledAssetRegistry;
}): PetSuiteCardSummary {
	const configuredSlots = collectConfiguredSlots(suite);
	const previewSources = collectPreviewSources(suite, installedAssetRegistry);
	const imageCount = collectImageKeys(suite).size;
	const createdActionGroupCount = suite.createdActionGroups.length;
	const configuredCoreSlotLabels = PET_SUITE_CARD_CORE_APPEARANCE_SLOTS
		.filter((slot) => configuredSlots.has(slot))
		.map((slot) => CORE_SLOT_LABELS[slot]);
	const completeness = projectCoreCompleteness(configuredCoreSlotLabels.length);

	return {
		suiteId: suite.id,
		name: suite.name,
		isActive: suite.id === activeSuiteId,
		provenanceLabel: formatSuiteProvenanceLabel(suite),
		previewSources,
		primaryPreviewSrc: previewSources[0] ?? null,
		imageCount,
		galleryItemCount: suite.galleryItems.length,
		configuredSlotCount: configuredSlots.size,
		actionGroupCount: countActionGroups(suite),
		createdActionGroupCount,
		totalAssetBytes: null,
		formatLabels: [],
		maxImageSizeLabel: null,
		configuredCoreSlotLabels,
		completeness,
	};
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

function collectImageKeys(suite: PetSuite): Set<string> {
	const imageKeys = new Set<string>();

	Object.values(suite.appearanceRefs).forEach((ref) => {
		if (ref) {
			imageKeys.add(`${ref.type}:${ref.assetId}`);
		}
	});

	Object.values(suite.appearanceSources).forEach((src) => {
		const normalizedSrc = src?.trim();
		if (normalizedSrc) {
			imageKeys.add(`src:${normalizedSrc}`);
		}
	});

	suite.galleryItems.forEach((item) => {
		if (item.assetId?.trim()) {
			imageKeys.add(`gallery-asset:${item.assetId.trim()}`);
			return;
		}

		const normalizedSrc = item.src.trim();
		if (normalizedSrc) {
			imageKeys.add(`gallery-src:${normalizedSrc}`);
		}
	});

	return imageKeys;
}

function countActionGroups(suite: PetSuite): number {
	return new Set([
		...Object.keys(suite.actionEditorActionGroupSettings),
		...(suite.actionGroups ?? []).map((group) => group.id),
		...suite.createdActionGroups.map((group) => group.id),
	]).size;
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
	if (!suite.provenance) {
		return "本地创建";
	}

	if (suite.provenance.type === "template-seeded") {
		return "默认套组";
	}

	if (suite.provenance.type === "user") {
		return "本地创建";
	}

	return suite.provenance.packageId ? "导入包" : "导入套组";
}
