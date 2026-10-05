import {
	type AppDataAssetStoreDriver,
	installUploadedAppDataAsset,
} from "../asset-store/pet-app-data-asset-store";
import {
	precomputeAppDataAssetTransparentBounds,
	type PrecomputeAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-geometry";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { reimportGanyuGalleryItemsFromDirectory } from "../gallery/pet-gallery-import";
import {
	type PetGalleryItem,
	type PetPreferences,
	type PetSuite,
	type SuiteAppearanceRefs,
	sanitizePetPreferences,
} from "../state/pet-preferences";
import type { BundledSuiteImportPreferencesPort } from "./bundled-suite-import-preferences-port";
import { sha256Hex } from "../asset-store/pet-sha256";
import { createTauriAppDataAssetStoreDriver } from "../asset-store/pet-tauri-app-data-asset-store";

export interface GanyuImportGalleryItem extends PetGalleryItem {
	assetId: string;
}

export interface GanyuSuiteImportPlan {
	galleryItems: GanyuImportGalleryItem[];
	boundSlots: Partial<Record<PetVisualSlot, string>>;
	unboundItems: GanyuImportGalleryItem[];
}

export interface InstalledGanyuAsset {
	assetId: string;
	src: string;
}

export interface DecodedGalleryItemDataUrl {
	mime: "image/webp";
	bytes: Uint8Array;
}

const GANYU_SUITE_ID = "user-ganyu-suite";
const GANYU_SUITE_NAME = "Q版甘雨";

const SLOT_FILE_NAMES = {
	idle: "Q版甘雨.webp",
	working: "Q版甘雨（工作态）.webp",
	"rest-phone": "Q版甘雨（休息态-玩手机）.webp",
	"rest-popsicle": "Q版甘雨（休息态-吃冰棍）.webp",
	"rest-looking": "Q版甘雨（休息态-张望-2）.webp",
	"rest-tiptoe": "Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp",
	"feedback-shy": "Q版甘雨（触发态-害羞）.webp",
	"feedback-phone-call": "Q版甘雨（触发态-打电话）.webp",
	"feedback-head-pat": "Q版甘雨（触发态-摸头-3）.webp",
	expression: "Q版甘雨（表情-星星眼-2）.webp",
	"expression-singing": "Q版甘雨（表情-唱歌-3）.webp",
	"expression-crying": "Q版甘雨（表情-大哭-2）.webp",
	"expression-angry": "Q版甘雨（表情-生气）.webp",
} as const satisfies Partial<Record<PetVisualSlot, string>>;

const SLOT_ASSET_IDS = {
	idle: "user:upload/ganyu-idle",
	working: "user:upload/ganyu-working",
	"rest-phone": "user:upload/ganyu-rest-phone",
	"rest-popsicle": "user:upload/ganyu-rest-popsicle",
	"rest-looking": "user:upload/ganyu-rest-looking",
	"rest-tiptoe": "user:upload/ganyu-rest-tiptoe",
	"feedback-shy": "user:upload/ganyu-feedback-shy",
	"feedback-phone-call": "user:upload/ganyu-feedback-phone-call",
	"feedback-head-pat": "user:upload/ganyu-feedback-head-pat",
	expression: "user:upload/ganyu-expression",
	"expression-singing": "user:upload/ganyu-expression-singing",
	"expression-crying": "user:upload/ganyu-expression-crying",
	"expression-angry": "user:upload/ganyu-expression-angry",
} as const satisfies Partial<Record<PetVisualSlot, string>>;

export function createGanyuSuiteImportPlan(
	items: PetGalleryItem[],
): GanyuSuiteImportPlan {
	const slotByFileName = new Map<string, keyof typeof SLOT_ASSET_IDS>(
		Object.entries(SLOT_FILE_NAMES).map(([slot, fileName]) => [
			fileName,
			slot as keyof typeof SLOT_ASSET_IDS,
		]),
	);
	const galleryItems = items
		.filter((item) => item.originalImageName.endsWith(".webp"))
		.map<GanyuImportGalleryItem>((item) => {
			const slot = slotByFileName.get(item.originalImageName);
			return {
				...item,
				id: `ganyu-gallery-${stableFragment(item.originalImageName)}`,
				assetId: slot
					? SLOT_ASSET_IDS[slot]
					: `user:upload/ganyu-gallery-${stableFragment(item.originalImageName)}`,
			};
		});
	const galleryItemByFileName = new Map(
		galleryItems.map((item) => [item.originalImageName, item]),
	);
	const boundSlots = Object.entries(SLOT_FILE_NAMES).reduce<
		Partial<Record<PetVisualSlot, string>>
	>((bindings, [slot, fileName]) => {
		if (galleryItemByFileName.has(fileName)) {
			bindings[slot as PetVisualSlot] = fileName;
		}
		return bindings;
	}, {});
	const boundFileNames = new Set(Object.values(boundSlots));

	return {
		galleryItems,
		boundSlots,
		unboundItems: galleryItems.filter(
			(item) => !boundFileNames.has(item.originalImageName),
		),
	};
}

export function decodeGalleryItemDataUrl(
	source: string,
): DecodedGalleryItemDataUrl | null {
	const match = /^data:(image\/webp);base64,([a-z0-9+/=_-]+)$/iu.exec(source);
	if (!match) {
		return null;
	}

	return {
		mime: "image/webp",
		bytes: base64ToBytes(match[2]),
	};
}

export function applyGanyuSuiteImport(
	preferences: PetPreferences,
	plan: GanyuSuiteImportPlan,
	installedAssetsByFileName: Record<string, InstalledGanyuAsset>,
	options: { activate?: boolean } = {},
): PetPreferences {
	const appearanceRefs = Object.entries(
		SLOT_FILE_NAMES,
	).reduce<SuiteAppearanceRefs>((refs, [slot, fileName]) => {
		const installedAsset = installedAssetsByFileName[fileName];
		if (installedAsset) {
			refs[slot as PetVisualSlot] = {
				type: "user",
				assetId: installedAsset.assetId,
			};
		}
		return refs;
	}, {});
	const existingSuite = preferences.suiteLibrary.suites.find(
		(suite) => suite.id === GANYU_SUITE_ID,
	);
	const sourceSuite = existingSuite ?? preferences.suiteLibrary.suites[0];
	const ganyuSuite: PetSuite = {
		id: GANYU_SUITE_ID,
		name: GANYU_SUITE_NAME,
		schedulerConfig: sourceSuite.schedulerConfig ? { ...sourceSuite.schedulerConfig } : undefined,
		appearanceSources: Object.entries(SLOT_FILE_NAMES).reduce<
			PetSuite["appearanceSources"]
		>((sources, [slot, fileName]) => {
			const installedAsset = installedAssetsByFileName[fileName];
			if (installedAsset) {
				sources[slot as PetVisualSlot] = installedAsset.src;
			}
			return sources;
		}, {}),
		appearanceRefs,
		actionEditorActionGroupSettings: {},
		actionTemplatePlaybackVersion: 2,
		createdActionGroups: [],
		removedActionEditorActionGroupIds: [],
		galleryItems: [],
	};
	const existingGalleryIds = new Set(
		preferences.galleryItems.map((item) => item.id),
	);
	const galleryItems = [
		...preferences.galleryItems.filter(
			(item) =>
				!plan.galleryItems.some((ganyuItem) => ganyuItem.id === item.id),
		),
		...plan.galleryItems.map<PetGalleryItem>((item) => ({
			id: item.id,
			assetId: item.assetId,
			name: item.name,
			originalImageName: item.originalImageName,
			userImageName: item.userImageName,
			src: installedAssetsByFileName[item.originalImageName]?.src ?? item.src,
			suiteId: GANYU_SUITE_ID,
		})),
	].filter(
		(item, index, allItems) =>
			!existingGalleryIds.has(item.id) ||
			allItems.findIndex((candidate) => candidate.id === item.id) === index,
	);
	const ganyuSuiteGalleryItems = galleryItems
		.filter((item) => item.suiteId === GANYU_SUITE_ID)
		.map((item) => ({ ...item }));
	const suiteWithGallery: PetSuite = {
		...ganyuSuite,
		galleryItems: ganyuSuiteGalleryItems,
	};
	const suites = [
		...preferences.suiteLibrary.suites.filter(
			(suite) => suite.id !== GANYU_SUITE_ID,
		),
		suiteWithGallery,
	];

	return sanitizePetPreferences({
		...preferences,
		galleryItems,
		localAppState: {
			...preferences.localAppState,
			galleryItems,
		},
		suiteLibrary: {
			activeSuiteId: options.activate
				? GANYU_SUITE_ID
				: preferences.suiteLibrary.activeSuiteId,
			suites,
		},
	});
}

export async function installGanyuSuiteAssets(
	plan: GanyuSuiteImportPlan,
	driver: AppDataAssetStoreDriver,
	options: {
		precomputeTransparentBounds?: PrecomputeAppDataAssetTransparentBounds;
	} = {},
): Promise<Record<string, InstalledGanyuAsset> | null> {
	const installedAssets: Record<string, InstalledGanyuAsset> = {};
	const precomputeTransparentBounds =
		options.precomputeTransparentBounds ??
		precomputeAppDataAssetTransparentBounds;

	for (const item of plan.galleryItems) {
		const decoded = decodeGalleryItemDataUrl(item.src);
		if (!decoded) {
			return null;
		}

		const installedAsset = await installUploadedAppDataAsset(driver, {
			assetId: item.assetId,
			bytes: decoded.bytes,
			mime: decoded.mime,
			originalName: item.originalImageName,
			sha256: await sha256Hex(decoded.bytes) ?? undefined,
		});

		if (!installedAsset) {
			return null;
		}

		installedAssets[item.originalImageName] = {
			assetId: installedAsset.assetId,
			src: installedAsset.src,
		};

		await precomputeTransparentBounds(driver, {
			assetId: installedAsset.assetId,
			src: installedAsset.src,
		});
	}

	return installedAssets;
}

export async function runGanyuSuiteImport({
	preferences,
	dryRun = false,
	activate = false,
	driver = createTauriAppDataAssetStoreDriver(),
}: {
	preferences: BundledSuiteImportPreferencesPort;
	dryRun?: boolean;
	activate?: boolean;
	driver?: AppDataAssetStoreDriver;
}): Promise<string> {
	const sourceItems = await reimportGanyuGalleryItemsFromDirectory();
	const plan = createGanyuSuiteImportPlan(sourceItems);

	if (dryRun) {
		return formatGanyuSuiteImportSummary(plan, "dry-run");
	}

	const installedAssets = await installGanyuSuiteAssets(plan, driver);
	if (!installedAssets) {
		return "Q版甘雨套组导入失败：素材无法安装。";
	}

	const nextPreferences = applyGanyuSuiteImport(
		preferences.getCurrent(),
		plan,
		installedAssets,
		{ activate },
	);
	const outcome = await preferences.commit(nextPreferences);
	if (outcome.status !== "committed" && outcome.status !== "unchanged") {
		return "Q版甘雨套组导入失败：偏好未保存（提交冲突或存储失败），请重试。";
	}

	return formatGanyuSuiteImportSummary(
		plan,
		activate ? "imported-active" : "imported",
	);
}

function formatGanyuSuiteImportSummary(
	plan: GanyuSuiteImportPlan,
	status: "dry-run" | "imported" | "imported-active",
): string {
	const boundSlots = Object.entries(plan.boundSlots)
		.map(([slot, fileName]) => `${slot}: ${fileName}`)
		.join(", ");
	return `Q版甘雨套组${status === "dry-run" ? "预检" : "导入"}完成：${plan.galleryItems.length} 张图片，绑定 ${Object.keys(plan.boundSlots).length} 个槽位。${boundSlots}`;
}

function stableFragment(value: string): string {
	const normalized = value
		.replace(/\.webp$/iu, "")
		.normalize("NFKD")
		.replace(/【[^】]*】/gu, "")
		.replace(/[^A-Za-z0-9]+/gu, "-")
		.replace(/^-+|-+$/gu, "")
		.toLowerCase();

	const readablePrefix = normalized.length > 0 ? normalized : "asset";
	return `${readablePrefix}-${hashString(value)}`;
}

function hashString(value: string): string {
	let hash = 0;
	for (const character of value) {
		hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
	}
	return hash.toString(36);
}

function base64ToBytes(value: string): Uint8Array {
	if (typeof globalThis.atob === "function") {
		return Uint8Array.from(globalThis.atob(value), (character) =>
			character.charCodeAt(0),
		);
	}
	return Uint8Array.from(Buffer.from(value, "base64"));
}
