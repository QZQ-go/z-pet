import { describe, expect, it, vi } from "vitest";
import { loadAppDataAssetStoreIndex, type AppDataAssetStoreDriver } from "../asset-store/pet-app-data-asset-store";
import {
	applyFireflySuiteImport,
	createFireflySuiteImportPlan,
	decodeFireflyGalleryItemDataUrl,
	installFireflySuiteAssets,
	validateFireflySuiteImportPlan,
} from "./pet-firefly-suite-import";
import { loadPetPreferences, type PetGalleryItem } from "../state/pet-preferences";
import { DEFAULT_SYSTEM_ASSET_IDS } from "../asset-store/pet-asset-registry";

const FIREFLY_FILE_NAMES = [
	"Q版流萤.webp",
	"Q版流萤（休息态-吃冰棍-3）.webp",
	"Q版流萤（休息态-吃冰棍）.webp",
	"Q版流萤（休息态-张望-2）.webp",
	"Q版流萤（休息态-玩手机-2）.webp",
	"Q版流萤（休息态-玩手机）.webp",
	"Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp",
	"Q版流萤（休息态-踮脚观察【Hephaestu】-3）.webp",
	"Q版流萤（工作态-2）.webp",
	"Q版流萤（工作态-3）.webp",
	"Q版流萤（工作态-认真查资料【Hephaestu】-2）.webp",
	"Q版流萤（工作态）.webp",
	"Q版流萤（表情-唱歌-2）.webp",
	"Q版流萤（表情-唱歌）.webp",
	"Q版流萤（表情-困倦打哈欠【Hephaestu】-2）.webp",
	"Q版流萤（表情-困倦打哈欠【Hephaestu】）.webp",
	"Q版流萤（表情-大哭）.webp",
	"Q版流萤（表情-得意叉腰【Hephaestu】-3）.webp",
	"Q版流萤（表情-星星眼-2）.webp",
	"Q版流萤（表情-星星眼）.webp",
	"Q版流萤（表情-生气）.webp",
	"Q版流萤（表情-疑惑歪头【Hephaestu】-2）.webp",
	"Q版流萤（表情-疑惑歪头【Hephaestu】）.webp",
	"Q版流萤（触发态-害羞-2）.webp",
	"Q版流萤（触发态-害羞-3）.webp",
	"Q版流萤（触发态-开心回应【Hephaestu】-2）.webp",
	"Q版流萤（触发态-开心回应【Hephaestu】-3）.webp",
	"Q版流萤（触发态-开心回应【Hephaestu】）.webp",
	"Q版流萤（触发态-打招呼-2）.webp",
	"Q版流萤（触发态-打电话-3）.webp",
	"Q版流萤（触发态-摸头）.webp",
	"Q版流萤（触发态-收到提醒【Hephaestu】-2）.webp",
	"Q版流萤（触发态-收到提醒【Hephaestu】-3）.webp",
	"Q版流萤（触发态-收到提醒【Hephaestu】）.webp",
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

describe("pet-firefly-suite-import", () => {
	it("classifies all source images and binds primary files to runtime slots", () => {
		const plan = createFireflySuiteImportPlan(
			FIREFLY_FILE_NAMES.map(createGalleryItem),
		);

		expect(plan.galleryItems).toHaveLength(34);
		expect(plan.boundSlots).toMatchObject({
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
		});
		expect(plan.unboundItems).toHaveLength(21);
	});

	it("assigns unique gallery ids and asset ids to every source image", () => {
		const plan = createFireflySuiteImportPlan(
			FIREFLY_FILE_NAMES.map(createGalleryItem),
		);

		expect(new Set(plan.galleryItems.map((item) => item.id))).toHaveLength(34);
		expect(new Set(plan.galleryItems.map((item) => item.assetId))).toHaveLength(34);
	});

	it("reports missing required runtime slot files before import", () => {
		const plan = createFireflySuiteImportPlan(
			FIREFLY_FILE_NAMES.filter(
				(fileName) => fileName !== "Q版流萤（触发态-摸头）.webp",
			).map(createGalleryItem),
		);

		expect(validateFireflySuiteImportPlan(plan)).toEqual([
			"Q版流萤（触发态-摸头）.webp",
		]);
	});

	it("decodes webp data URLs into installable bytes", () => {
		const decoded = decodeFireflyGalleryItemDataUrl(
			"data:image/webp;base64,AQID",
		);

		expect(decoded?.mime).toBe("image/webp");
		expect(Array.from(decoded?.bytes ?? [])).toEqual([1, 2, 3]);
	});

	it("adds a reusable Firefly suite without replacing the active suite", () => {
		const storage = createStorage();
		const previousPreferences = loadPetPreferences(storage);
		const plan = createFireflySuiteImportPlan(
			FIREFLY_FILE_NAMES.map(createGalleryItem),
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

		const nextPreferences = applyFireflySuiteImport(
			previousPreferences,
			plan,
			installedAssets,
		);
		storage.setItem("z-pet:preferences", JSON.stringify(nextPreferences));
		const sanitizedPreferences = loadPetPreferences(storage);
		const fireflySuite = sanitizedPreferences.suiteLibrary.suites.find(
			(suite) => suite.name === "Q版流萤",
		);

		expect(fireflySuite).toBeDefined();
		expect(sanitizedPreferences.suiteLibrary.activeSuiteId).toBe(
			previousPreferences.suiteLibrary.activeSuiteId,
		);
		expect(fireflySuite?.appearanceRefs.idle).toEqual({
			type: "user",
			assetId: "user:upload/firefly-idle",
		});
		expect(fireflySuite?.appearanceRefs["feedback-head-pat"]).toEqual({
			type: "user",
			assetId: "user:upload/firefly-feedback-head-pat",
		});
		expect(fireflySuite?.appearanceRefs.expression).toEqual({
			type: "user",
			assetId: "user:upload/firefly-expression",
		});
		expect(fireflySuite?.appearanceRefs["expression-singing"]).toEqual({
			type: "user",
			assetId: "user:upload/firefly-expression-singing",
		});
		expect(fireflySuite?.appearanceRefs["expression-crying"]).toEqual({
			type: "user",
			assetId: "user:upload/firefly-expression-crying",
		});
		expect(fireflySuite?.appearanceRefs["expression-angry"]).toEqual({
			type: "user",
			assetId: "user:upload/firefly-expression-angry",
		});
		expect(fireflySuite?.appearanceSources.expression).toBe(
			"/uploads/firefly-expression.webp",
		);
		expect(fireflySuite?.appearanceSources["expression-crying"]).toBe(
			"/uploads/firefly-expression-crying.webp",
		);
		expect(fireflySuite?.appearanceSources["expression-angry"]).toBe(
			"/uploads/firefly-expression-angry.webp",
		);
		expect(fireflySuite?.aiPersona).toMatchObject({
			identity: {
				name: "Q版流萤",
			},
		});
		expect(fireflySuite?.aiPersona?.identity.avatarSrc).toBeUndefined();
		expect(fireflySuite?.galleryItems).toHaveLength(34);
		expectActiveDefaultSuiteGalleryProjection(sanitizedPreferences.galleryItems);
	});

	it("precomputes transparent bounds for installed Firefly assets", async () => {
		const driver = createDriver();
		const writeAssetFile = vi.spyOn(driver, 'writeAssetFile');
		const precomputeTransparentBounds = vi.fn(async () => true);
		const plan = createFireflySuiteImportPlan([
			{
				...createGalleryItem("Q版流萤.webp"),
				src: createWebpDataUrl(),
			},
		]);

		await installFireflySuiteAssets(plan, driver, { precomputeTransparentBounds });
		const installed = (await loadAppDataAssetStoreIndex(driver)).assets[0]!;
		expect(installed.assetId).toBe('user:upload/firefly-idle');
		expect(installed.installedPath).toMatch(/^uploads\/firefly-idle\.[a-f0-9]{32}\.webp$/);
		expect(installed.src).toBe(driver.assetPathToSrc(installed.installedPath!));
		expect(writeAssetFile).toHaveBeenCalledWith(installed.installedPath, createWebpBytes());

		expect(precomputeTransparentBounds).toHaveBeenCalledWith(driver, {
			assetId: "user:upload/firefly-idle",
			src: installed.src,
		});
		expect(JSON.parse(driver.indexWrites[0] ?? "")).toMatchObject({
			assets: [
				{
					assetId: "user:upload/firefly-idle",
					sha256: "4a5d3458dfeabd63090fe08fdc8224ae61d45f0c430eee3c0544a92891af3b69",
				},
			],
		});
	});
});
