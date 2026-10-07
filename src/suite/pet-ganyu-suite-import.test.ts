import { describe, expect, it, vi } from "vitest";
import { loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import {
	applyGanyuSuiteImport,
	createGanyuSuiteImportPlan,
	decodeGalleryItemDataUrl,
	installGanyuSuiteAssets,
} from "./pet-ganyu-suite-import";
import { loadPetPreferences, type PetGalleryItem } from "../state/pet-preferences";
import { createDefaultPetAiPersona } from "../ai/pet-ai-persona";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";

const GANYU_FILE_NAMES = [
	"Q版甘雨.webp",
	"Q版甘雨（休息态-吃冰棍-2）.webp",
	"Q版甘雨（休息态-吃冰棍-3）.webp",
	"Q版甘雨（休息态-吃冰棍）.webp",
	"Q版甘雨（休息态-张望-2）.webp",
	"Q版甘雨（休息态-玩手机）.webp",
	"Q版甘雨（休息态-踮脚观察【Hephaestu】-3）.webp",
	"Q版甘雨（休息态-踮脚观察【Hephaestu】）.webp",
	"Q版甘雨（工作态-3）.webp",
	"Q版甘雨（工作态-认真查资料【Hephaestu】-3）.webp",
	"Q版甘雨（工作态）.webp",
	"Q版甘雨（表情-唱歌-3）.webp",
	"Q版甘雨（表情-困倦打哈欠【Hephaestu】-3）.webp",
	"Q版甘雨（表情-困倦打哈欠【Hephaestu】）.webp",
	"Q版甘雨（表情-大哭-2）.webp",
	"Q版甘雨（表情-得意叉腰【Hephaestu】-2）.webp",
	"Q版甘雨（表情-得意叉腰【Hephaestu】-3）.webp",
	"Q版甘雨（表情-得意叉腰【Hephaestu】）.webp",
	"Q版甘雨（表情-星星眼-2）.webp",
	"Q版甘雨（表情-生气）.webp",
	"Q版甘雨（表情-疑惑歪头【Hephaestu】-2）.webp",
	"Q版甘雨（表情-疑惑歪头【Hephaestu】-3）.webp",
	"Q版甘雨（触发态-害羞-3）.webp",
	"Q版甘雨（触发态-害羞）.webp",
	"Q版甘雨（触发态-开心回应【Hephaestu】-2）.webp",
	"Q版甘雨（触发态-开心回应【Hephaestu】-3）.webp",
	"Q版甘雨（触发态-打招呼-2）.webp",
	"Q版甘雨（触发态-打招呼-3）.webp",
	"Q版甘雨（触发态-打招呼）.webp",
	"Q版甘雨（触发态-打电话-3）.webp",
	"Q版甘雨（触发态-打电话）.webp",
	"Q版甘雨（触发态-摸头-3）.webp",
	"Q版甘雨（触发态-收到提醒【Hephaestu】-2）.webp",
	"Q版甘雨（触发态-收到提醒【Hephaestu】-3）.webp",
];

function createGalleryItem(fileName: string): PetGalleryItem {
	return {
		id: `gallery-import-${fileName}`,
		name: fileName.replace(/\.webp$/u, ""),
		originalImageName: fileName,
		userImageName: "",
		src: "data:image/webp;base64,AQID",
	};
}

function createStorage(): Storage {
	const map = new Map<string, string>();
	return {
		get length() {
			return map.size;
		},
		clear() {
			map.clear();
		},
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		key(index: number) {
			return Array.from(map.keys())[index] ?? null;
		},
		removeItem(key: string) {
			map.delete(key);
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
	};
}

function createDriver(): AppDataAssetStoreDriver & { indexWrites: string[] } {
	const indexWrites: string[] = [];
	let indexJson: string | null = null;

	return {
		async readIndexJson() {
			return indexJson;
		},
		async writeIndexJson(json) {
			indexJson = json;
			indexWrites.push(json);
		},
		async writeAssetFile(path) {
			return path;
		},
		async deleteAssetFile() {},
		assetPathToSrc(path) {
			return `asset://local/${path}`;
		},
		indexWrites,
	};
}

function createWebpDataUrl(): string {
	const bytes = createWebpBytes();
	return `data:image/webp;base64,${Buffer.from(bytes).toString("base64")}`;
}

function createWebpBytes(width = 1, height = 1): Uint8Array {
	return new Uint8Array([
		0x52, 0x49, 0x46, 0x46,
		0x16, 0x00, 0x00, 0x00,
		0x57, 0x45, 0x42, 0x50,
		0x56, 0x50, 0x38, 0x58,
		0x0a, 0x00, 0x00, 0x00,
		0x00, 0x00, 0x00, 0x00,
		(width - 1) & 0xff,
		((width - 1) >> 8) & 0xff,
		((width - 1) >> 16) & 0xff,
		(height - 1) & 0xff,
		((height - 1) >> 8) & 0xff,
		((height - 1) >> 16) & 0xff,
	]);
}

function expectActiveDefaultSuiteGalleryProjection(
	galleryItems: readonly PetGalleryItem[] | undefined,
): void {
	expect(galleryItems?.map((item) => item.assetId)).toEqual(
		Object.values(DEFAULT_SYSTEM_ASSET_IDS),
	);
}

describe("pet-ganyu-suite-import", () => {
	it("classifies all source images and binds primary files to runtime slots", () => {
		const plan = createGanyuSuiteImportPlan(
			GANYU_FILE_NAMES.map(createGalleryItem),
		);

		expect(plan.galleryItems).toHaveLength(34);
		expect(plan.boundSlots).toMatchObject({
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
		});
		expect(plan.unboundItems).toHaveLength(21);
	});

	it("generates unique gallery and asset ids for Chinese source file names", () => {
		const plan = createGanyuSuiteImportPlan(
			GANYU_FILE_NAMES.map(createGalleryItem),
		);
		const galleryIds = plan.galleryItems.map((item) => item.id);
		const assetIds = plan.galleryItems.map((item) => item.assetId);

		expect(new Set(galleryIds).size).toBe(plan.galleryItems.length);
		expect(new Set(assetIds).size).toBe(plan.galleryItems.length);
		expect(plan.galleryItems.find((item) =>
			item.originalImageName === "Q版甘雨（休息态-玩手机）.webp"
		)?.id).toMatch(/^ganyu-gallery-q-[a-z0-9]+$/u);
	});

	it("decodes webp data URLs into installable bytes", () => {
		const decoded = decodeGalleryItemDataUrl("data:image/webp;base64,AQID");

		expect(decoded?.mime).toBe("image/webp");
		expect(Array.from(decoded?.bytes ?? [])).toEqual([1, 2, 3]);
	});

	it("adds a reusable Ganyu suite without replacing the active suite", () => {
		const storage = createStorage();
		const previousPreferences = loadPetPreferences(storage);
		const plan = createGanyuSuiteImportPlan(
			GANYU_FILE_NAMES.map(createGalleryItem),
		);
		const installedAssets = Object.fromEntries(
			plan.galleryItems.map((item) => [
				item.originalImageName,
				{
					assetId: item.assetId,
					src: `/uploads/${item.assetId.replace("user:upload/", "")}.webp`,
				},
			]),
		);

		const nextPreferences = applyGanyuSuiteImport(
			previousPreferences,
			plan,
			installedAssets,
		);
		storage.setItem("z-pet:preferences", JSON.stringify(nextPreferences));
		const sanitizedPreferences = loadPetPreferences(storage);
		const ganyuSuite = sanitizedPreferences.suiteLibrary.suites.find(
			(suite) => suite.name === "Q版甘雨",
		);

		expect(ganyuSuite).toBeDefined();
		expect(sanitizedPreferences.suiteLibrary.activeSuiteId).toBe(
			previousPreferences.suiteLibrary.activeSuiteId,
		);
		expect(ganyuSuite?.appearanceRefs.idle).toEqual({
			type: "user",
			assetId: "user:upload/ganyu-idle",
		});
		expect(ganyuSuite?.appearanceRefs["feedback-head-pat"]).toEqual({
			type: "user",
			assetId: "user:upload/ganyu-feedback-head-pat",
		});
		expect(ganyuSuite?.appearanceRefs.expression).toEqual({
			type: "user",
			assetId: "user:upload/ganyu-expression",
		});
		expect(ganyuSuite?.appearanceRefs["expression-singing"]).toEqual({
			type: "user",
			assetId: "user:upload/ganyu-expression-singing",
		});
		expect(ganyuSuite?.appearanceRefs["expression-crying"]).toEqual({
			type: "user",
			assetId: "user:upload/ganyu-expression-crying",
		});
		expect(ganyuSuite?.appearanceRefs["expression-angry"]).toEqual({
			type: "user",
			assetId: "user:upload/ganyu-expression-angry",
		});
		expect(ganyuSuite?.appearanceSources.expression).toBe(
			"/uploads/ganyu-expression.webp",
		);
		expect(ganyuSuite?.appearanceSources["expression-crying"]).toBe(
			"/uploads/ganyu-expression-crying.webp",
		);
		expect(ganyuSuite?.appearanceSources["expression-angry"]).toBe(
			"/uploads/ganyu-expression-angry.webp",
		);
		expect(ganyuSuite?.galleryItems).toHaveLength(34);
		expect(ganyuSuite).not.toHaveProperty("aiPersona");
		expectActiveDefaultSuiteGalleryProjection(sanitizedPreferences.galleryItems);
	});

	it("clears legacy default persona pollution when reimporting the Ganyu suite", () => {
		const previousPreferences = loadPetPreferences(createStorage());
		const pollutedPreferences = {
			...previousPreferences,
			suiteLibrary: {
				activeSuiteId: "user-ganyu-suite",
				suites: [
					...previousPreferences.suiteLibrary.suites,
					{
						id: "user-ganyu-suite",
						name: "Q版甘雨",
						provenance: { type: "user" as const },
						appearanceSources: {},
						appearanceRefs: {},
						actionEditorActionGroupSettings: {},
						createdActionGroups: [],
						galleryItems: [],
						aiPersona: createDefaultPetAiPersona(),
					},
				],
			},
		};
		const plan = createGanyuSuiteImportPlan(
			GANYU_FILE_NAMES.map(createGalleryItem),
		);
		const installedAssets = Object.fromEntries(
			plan.galleryItems.map((item) => [
				item.originalImageName,
				{
					assetId: item.assetId,
					src: `/uploads/${item.assetId.replace("user:upload/", "")}.webp`,
				},
			]),
		);

		const nextPreferences = applyGanyuSuiteImport(
			pollutedPreferences,
			plan,
			installedAssets,
			{ activate: true },
		);

		expect(nextPreferences.aiPersona).toBeUndefined();
		expect(
			nextPreferences.suiteLibrary.suites.find(
				(suite) => suite.id === "user-ganyu-suite",
			),
		).not.toHaveProperty("aiPersona");
	});

	it("precomputes transparent bounds for installed Ganyu assets", async () => {
		const driver = createDriver();
		const writeAssetFile = vi.spyOn(driver, 'writeAssetFile');
		const precomputeTransparentBounds = vi.fn(async () => true);
		const plan = createGanyuSuiteImportPlan([
			{
				...createGalleryItem("Q版甘雨.webp"),
				src: createWebpDataUrl(),
			},
		]);

		await installGanyuSuiteAssets(plan, driver, { precomputeTransparentBounds });
		const installed = (await loadAppDataAssetStoreIndex(driver)).assets[0]!;
		expect(installed.assetId).toBe('user:upload/ganyu-idle');
		expect(installed.installedPath).toMatch(/^uploads\/ganyu-idle\.[a-f0-9]{32}\.webp$/);
		expect(installed.src).toBe(driver.assetPathToSrc(installed.installedPath!));
		expect(writeAssetFile).toHaveBeenCalledWith(installed.installedPath, createWebpBytes());

		expect(precomputeTransparentBounds).toHaveBeenCalledWith(driver, {
			assetId: "user:upload/ganyu-idle",
			src: installed.src,
		});
		expect(JSON.parse(driver.indexWrites[0] ?? "")).toMatchObject({
			assets: [
				{
					assetId: "user:upload/ganyu-idle",
					sha256: "4a5d3458dfeabd63090fe08fdc8224ae61d45f0c430eee3c0544a92891af3b69",
				},
			],
		});
	});
});
