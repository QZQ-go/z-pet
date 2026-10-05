import {
	type AppDataAssetStoreDriver,
	installUploadedAppDataAsset,
} from "../asset-store/pet-app-data-asset-store";
import {
	precomputeAppDataAssetTransparentBounds,
	type PrecomputeAppDataAssetTransparentBounds,
} from "../asset-store/pet-app-data-asset-geometry";
import type { PetVisualSlot } from "../asset-store/pet-appearance";
import { reimportFireflyGalleryItemsFromDirectory } from "../gallery/pet-gallery-import";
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

export interface FireflyImportGalleryItem extends PetGalleryItem {
	assetId: string;
}

export interface FireflySuiteImportPlan {
	galleryItems: FireflyImportGalleryItem[];
	boundSlots: Partial<Record<PetVisualSlot, string>>;
	unboundItems: FireflyImportGalleryItem[];
}

export interface InstalledFireflyAsset {
	assetId: string;
	src: string;
}

export interface DecodedFireflyGalleryItemDataUrl {
	mime: "image/webp";
	bytes: Uint8Array;
}

const FIREFLY_SUITE_ID = "user-firefly-suite";
const FIREFLY_SUITE_NAME = "Q版流萤";

const SLOT_FILE_NAMES = {
	idle: "Q版流萤.webp",
	working: "Q版流萤（工作态）.webp",
	"rest-phone": "Q版流萤（休息态-玩手机）.webp",
	"rest-popsicle": "Q版流萤（休息态-吃冰棍）.webp",
	"rest-looking": "Q版流萤（休息态-张望-2）.webp",
	"rest-tiptoe": "Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp",
	"feedback-shy": "Q版流萤（触发态-害羞-2）.webp",
	"feedback-phone-call": "Q版流萤（触发态-打电话-3）.webp",
	"feedback-head-pat": "Q版流萤（触发态-摸头）.webp",
	expression: "Q版流萤（表情-星星眼-2）.webp",
	"expression-singing": "Q版流萤（表情-唱歌）.webp",
	"expression-crying": "Q版流萤（表情-大哭）.webp",
	"expression-angry": "Q版流萤（表情-生气）.webp",
} as const satisfies Partial<Record<PetVisualSlot, string>>;

const SLOT_ASSET_IDS = {
	idle: "user:upload/firefly-idle",
	working: "user:upload/firefly-working",
	"rest-phone": "user:upload/firefly-rest-phone",
	"rest-popsicle": "user:upload/firefly-rest-popsicle",
	"rest-looking": "user:upload/firefly-rest-looking",
	"rest-tiptoe": "user:upload/firefly-rest-tiptoe",
	"feedback-shy": "user:upload/firefly-feedback-shy",
	"feedback-phone-call": "user:upload/firefly-feedback-phone-call",
	"feedback-head-pat": "user:upload/firefly-feedback-head-pat",
	expression: "user:upload/firefly-expression",
	"expression-singing": "user:upload/firefly-expression-singing",
	"expression-crying": "user:upload/firefly-expression-crying",
	"expression-angry": "user:upload/firefly-expression-angry",
} as const satisfies Partial<Record<PetVisualSlot, string>>;

export function createFireflySuiteImportPlan(
	items: PetGalleryItem[],
): FireflySuiteImportPlan {
	const slotByFileName = new Map<string, keyof typeof SLOT_ASSET_IDS>(
		Object.entries(SLOT_FILE_NAMES).map(([slot, fileName]) => [
			fileName,
			slot as keyof typeof SLOT_ASSET_IDS,
		]),
	);
	const galleryItems = items
		.filter((item) => item.originalImageName.endsWith(".webp"))
		.map<FireflyImportGalleryItem>((item) => {
			const slot = slotByFileName.get(item.originalImageName);
			return {
				...item,
				id: `firefly-gallery-${stableFragment(item.originalImageName)}`,
				assetId: slot
					? SLOT_ASSET_IDS[slot]
					: `user:upload/firefly-gallery-${stableFragment(item.originalImageName)}`,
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

export function validateFireflySuiteImportPlan(
	plan: Pick<FireflySuiteImportPlan, "boundSlots">,
): string[] {
	return Object.entries(SLOT_FILE_NAMES).reduce<string[]>(
		(missingFileNames, [slot, fileName]) => {
			if (plan.boundSlots[slot as PetVisualSlot] !== fileName) {
				missingFileNames.push(fileName);
			}
			return missingFileNames;
		},
		[],
	);
}

export function decodeFireflyGalleryItemDataUrl(
	source: string,
): DecodedFireflyGalleryItemDataUrl | null {
	const match = /^data:(image\/webp);base64,([a-z0-9+/=_-]+)$/iu.exec(source);
	if (!match) {
		return null;
	}

	return {
		mime: "image/webp",
		bytes: base64ToBytes(match[2]),
	};
}

export function applyFireflySuiteImport(
	preferences: PetPreferences,
	plan: FireflySuiteImportPlan,
	installedAssetsByFileName: Record<string, InstalledFireflyAsset>,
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
		(suite) => suite.id === FIREFLY_SUITE_ID,
	);
	const sourceSuite = existingSuite ?? preferences.suiteLibrary.suites[0];
	const fireflySuite: PetSuite = {
		id: FIREFLY_SUITE_ID,
		name: FIREFLY_SUITE_NAME,
		aiPersona: {
			schemaVersion: 1,
			identity: {
				name: FIREFLY_SUITE_NAME,
				shortDescription: "一只来自当前流萤套组的桌面陪伴小宠物。",
			},
			soul: {
				coreTraits: [],
			},
			speechStyle: {
				tone: "",
			},
		},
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
				!plan.galleryItems.some((fireflyItem) => fireflyItem.id === item.id),
		),
		...plan.galleryItems.map<PetGalleryItem>((item) => ({
			id: item.id,
			assetId: item.assetId,
			name: item.name,
			originalImageName: item.originalImageName,
			userImageName: item.userImageName,
			src: installedAssetsByFileName[item.originalImageName]?.src ?? item.src,
			suiteId: FIREFLY_SUITE_ID,
		})),
	].filter(
		(item, index, allItems) =>
			!existingGalleryIds.has(item.id) ||
			allItems.findIndex((candidate) => candidate.id === item.id) === index,
	);
	const fireflySuiteGalleryItems = galleryItems
		.filter((item) => item.suiteId === FIREFLY_SUITE_ID)
		.map((item) => ({ ...item }));
	const suiteWithGallery: PetSuite = {
		...fireflySuite,
		galleryItems: fireflySuiteGalleryItems,
	};
	const suites = [
		...preferences.suiteLibrary.suites.filter(
			(suite) => suite.id !== FIREFLY_SUITE_ID,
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
				? FIREFLY_SUITE_ID
				: preferences.suiteLibrary.activeSuiteId,
			suites,
		},
	});
}

export async function installFireflySuiteAssets(
	plan: FireflySuiteImportPlan,
	driver: AppDataAssetStoreDriver,
	options: {
		precomputeTransparentBounds?: PrecomputeAppDataAssetTransparentBounds;
	} = {},
): Promise<Record<string, InstalledFireflyAsset> | null> {
	const installedAssets: Record<string, InstalledFireflyAsset> = {};
	const precomputeTransparentBounds =
		options.precomputeTransparentBounds ??
		precomputeAppDataAssetTransparentBounds;

	for (const item of plan.galleryItems) {
		const decoded = decodeFireflyGalleryItemDataUrl(item.src);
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

export async function runFireflySuiteImport({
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
	const sourceItems = await reimportFireflyGalleryItemsFromDirectory();
	const plan = createFireflySuiteImportPlan(sourceItems);
	const missingBindings = validateFireflySuiteImportPlan(plan);

	if (dryRun) {
		return formatFireflySuiteImportSummary(plan, "dry-run");
	}

	if (missingBindings.length > 0) {
		return `Q版流萤套组导入失败：缺少必需绑定素材：${missingBindings.join("、")}`;
	}

	const installedAssets = await installFireflySuiteAssets(plan, driver);
	if (!installedAssets) {
		return "Q版流萤套组导入失败：素材无法安装。";
	}

	const nextPreferences = applyFireflySuiteImport(
		preferences.getCurrent(),
		plan,
		installedAssets,
		{ activate },
	);
	const outcome = await preferences.commit(nextPreferences);
	if (outcome.status !== "committed" && outcome.status !== "unchanged") {
		return "Q版流萤套组导入失败：偏好未保存（提交冲突或存储失败），请重试。";
	}

	return formatFireflySuiteImportSummary(
		plan,
		activate ? "imported-active" : "imported",
	);
}

function formatFireflySuiteImportSummary(
	plan: FireflySuiteImportPlan,
	status: "dry-run" | "imported" | "imported-active",
): string {
	const boundSlots = Object.entries(plan.boundSlots)
		.map(([slot, fileName]) => `${slot}: ${fileName}`)
		.join(", ");
	return `Q版流萤套组${status === "dry-run" ? "预检" : "导入"}完成：${plan.galleryItems.length} 张图片，绑定 ${Object.keys(plan.boundSlots).length} 个槽位。${boundSlots}`;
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
