# Q版流萤 Suite Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a local-only `Q版流萤` desktop pet suite importer that installs prepared `.webp` assets into the app data asset store and creates a reusable user suite.

**Architecture:** Follow the existing `Q版甘雨` import path instead of introducing a generic framework. Add a focused TypeScript importer for testable preference/suite behavior, plus an ops script for the real local WebKit/localStorage import workflow.

**Tech Stack:** TypeScript, Vitest, Node.js ESM ops script, Tauri app data asset URLs, existing preferences and app-data asset-store boundaries.

---

## File Structure

- Create `src/pet-firefly-suite-import.ts`: pure importer functions and Tauri-driver orchestration for the running app path.
- Create `src/pet-firefly-suite-import.test.ts`: unit tests mirroring the Ganyu importer tests with Firefly file names and expected bindings.
- Create `ops/import-firefly-suite.mjs`: local one-shot Node script for importing from `/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出` into the real app data/localStorage locations.
- Modify `package.json`: add `ops:import-firefly-suite` script.

## Task 1: Add Firefly importer tests

**Files:**
- Create: `src/pet-firefly-suite-import.test.ts`
- Reference: `src/pet-ganyu-suite-import.test.ts`

- [ ] **Step 1: Create the failing test file**

Create `src/pet-firefly-suite-import.test.ts` with:

```ts
import { describe, expect, it } from "vitest";
import {
	applyFireflySuiteImport,
	createFireflySuiteImportPlan,
	decodeFireflyGalleryItemDataUrl,
} from "./pet-firefly-suite-import";
import { loadPetPreferences, type PetGalleryItem } from "./pet-preferences";

const FIREFLY_FILE_NAMES = [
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

describe("pet-firefly-suite-import", () => {
	it("classifies all source images and binds primary files to runtime slots", () => {
		const plan = createFireflySuiteImportPlan(
			FIREFLY_FILE_NAMES.map(createGalleryItem),
		);

		expect(plan.galleryItems).toHaveLength(33);
		expect(plan.boundSlots).toMatchObject({
			idle: "Q版流萤（表情-星星眼）.webp",
			working: "Q版流萤（工作态）.webp",
			"rest-phone": "Q版流萤（休息态-玩手机）.webp",
			"rest-popsicle": "Q版流萤（休息态-吃冰棍）.webp",
			"rest-looking": "Q版流萤（休息态-张望-2）.webp",
			"rest-tiptoe": "Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp",
			"feedback-shy": "Q版流萤（触发态-害羞-2）.webp",
			"feedback-phone-call": "Q版流萤（触发态-打电话-3）.webp",
			"feedback-head-pat": "Q版流萤（触发态-摸头）.webp",
		});
		expect(plan.unboundItems).toHaveLength(24);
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
		expect(fireflySuite?.galleryItems).toHaveLength(33);
		expect(sanitizedPreferences.galleryItems).toEqual([]);
	});
});
```

- [ ] **Step 2: Run the new test to verify it fails**

Run:

```bash
npx vitest run src/pet-firefly-suite-import.test.ts
```

Expected: FAIL because `./pet-firefly-suite-import` does not exist yet.

## Task 2: Add Firefly TypeScript importer

**Files:**
- Create: `src/pet-firefly-suite-import.ts`
- Test: `src/pet-firefly-suite-import.test.ts`

- [ ] **Step 1: Create the importer implementation**

Create `src/pet-firefly-suite-import.ts` with:

```ts
import {
	type AppDataAssetStoreDriver,
	installUploadedAppDataAsset,
} from "./pet-app-data-asset-store";
import type { PetVisualSlot } from "./pet-appearance";
import { reimportGanyuGalleryItemsFromDirectory } from "./pet-gallery-import";
import {
	loadPetPreferences,
	type PetGalleryItem,
	type PetPreferences,
	type PetSuite,
	type SuiteAppearanceRefs,
	sanitizePetPreferences,
	savePetPreferences,
} from "./pet-preferences";
import { createTauriAppDataAssetStoreDriver } from "./pet-tauri-app-data-asset-store";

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
	idle: "Q版流萤（表情-星星眼）.webp",
	working: "Q版流萤（工作态）.webp",
	"rest-phone": "Q版流萤（休息态-玩手机）.webp",
	"rest-popsicle": "Q版流萤（休息态-吃冰棍）.webp",
	"rest-looking": "Q版流萤（休息态-张望-2）.webp",
	"rest-tiptoe": "Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp",
	"feedback-shy": "Q版流萤（触发态-害羞-2）.webp",
	"feedback-phone-call": "Q版流萤（触发态-打电话-3）.webp",
	"feedback-head-pat": "Q版流萤（触发态-摸头）.webp",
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
} as const satisfies Partial<Record<PetVisualSlot, string>>;

export function createFireflySuiteImportPlan(
	items: PetGalleryItem[],
): FireflySuiteImportPlan {
	const slotByFileName = new Map<string, PetVisualSlot>(
		Object.entries(SLOT_FILE_NAMES).map(([slot, fileName]) => [
			fileName,
			slot as PetVisualSlot,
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
		restConfig: { ...sourceSuite.restConfig },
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
		createdActionGroups: [],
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
): Promise<Record<string, InstalledFireflyAsset> | null> {
	const installedAssets: Record<string, InstalledFireflyAsset> = {};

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
		});

		if (!installedAsset) {
			return null;
		}

		installedAssets[item.originalImageName] = {
			assetId: installedAsset.assetId,
			src: installedAsset.src,
		};
	}

	return installedAssets;
}

export async function runFireflySuiteImport({
	storage,
	dryRun = false,
	activate = false,
	driver = createTauriAppDataAssetStoreDriver(),
}: {
	storage: Pick<Storage, "getItem" | "setItem">;
	dryRun?: boolean;
	activate?: boolean;
	driver?: AppDataAssetStoreDriver;
}): Promise<string> {
	const sourceItems = await reimportGanyuGalleryItemsFromDirectory();
	const plan = createFireflySuiteImportPlan(sourceItems);

	if (dryRun) {
		return formatFireflySuiteImportSummary(plan, "dry-run");
	}

	const installedAssets = await installFireflySuiteAssets(plan, driver);
	if (!installedAssets) {
		return "Q版流萤套组导入失败：素材无法安装。";
	}

	const nextPreferences = applyFireflySuiteImport(
		loadPetPreferences(storage),
		plan,
		installedAssets,
		{ activate },
	);
	savePetPreferences(storage, nextPreferences);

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

	return normalized.length > 0 ? normalized : `asset-${hashString(value)}`;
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
```

- [ ] **Step 2: Run the Firefly importer test**

Run:

```bash
npx vitest run src/pet-firefly-suite-import.test.ts
```

Expected: PASS.

## Task 3: Add local ops import script and package command

**Files:**
- Create: `ops/import-firefly-suite.mjs`
- Modify: `package.json`

- [ ] **Step 1: Create the ops script**

Create `ops/import-firefly-suite.mjs` by copying `ops/import-ganyu-suite.mjs` and applying these exact Firefly replacements:

```js
const SOURCE_DIRECTORY = '/Users/qzq/Pictures/Z-Pet图像资源/Q版流萤-素材导出';
const FIREFLY_SUITE_ID = 'user-firefly-suite';
const FIREFLY_SUITE_NAME = 'Q版流萤';

const SLOT_FILE_NAMES = {
  idle: 'Q版流萤（表情-星星眼）.webp',
  working: 'Q版流萤（工作态）.webp',
  'rest-phone': 'Q版流萤（休息态-玩手机）.webp',
  'rest-popsicle': 'Q版流萤（休息态-吃冰棍）.webp',
  'rest-looking': 'Q版流萤（休息态-张望-2）.webp',
  'rest-tiptoe': 'Q版流萤（休息态-踮脚观察【Hephaestu】-2）.webp',
  'feedback-shy': 'Q版流萤（触发态-害羞-2）.webp',
  'feedback-phone-call': 'Q版流萤（触发态-打电话-3）.webp',
  'feedback-head-pat': 'Q版流萤（触发态-摸头）.webp',
};

const SLOT_ASSET_IDS = {
  idle: 'user:upload/firefly-idle',
  working: 'user:upload/firefly-working',
  'rest-phone': 'user:upload/firefly-rest-phone',
  'rest-popsicle': 'user:upload/firefly-rest-popsicle',
  'rest-looking': 'user:upload/firefly-rest-looking',
  'rest-tiptoe': 'user:upload/firefly-rest-tiptoe',
  'feedback-shy': 'user:upload/firefly-feedback-shy',
  'feedback-phone-call': 'user:upload/firefly-feedback-phone-call',
  'feedback-head-pat': 'user:upload/firefly-feedback-head-pat',
};
```

Also replace every remaining `GANYU`, `Ganyu`, `ganyu`, and `甘雨` identifier/string in the copied script with the corresponding `FIREFLY`, `Firefly`, `firefly`, and `流萤` form. The generated script must keep the same helper logic: `createFireflyImportPlan`, `createInstalledAssetIndex`, `applyFireflySuiteToPreferences`, `copyAssets`, and `run`.

- [ ] **Step 2: Add the npm script**

Modify `package.json` `scripts` to include:

```json
"ops:import-firefly-suite": "node ops/import-firefly-suite.mjs"
```

Keep the existing `ops:import-ganyu-suite` script unchanged.

- [ ] **Step 3: Dry-run the ops script**

Run:

```bash
npm run ops:import-firefly-suite -- --dry-run
```

Expected: command prints `Q版流萤导入计划：33 张 webp，绑定 9 个槽位` and lists the 9 slot bindings. If the local WebKit localStorage DB is not present, run only the exported pure functions through tests and note that real import requires launching the Tauri app first.

## Task 4: Verify and execute local import

**Files:**
- Existing runtime data only; no source file changes expected in this task.

- [ ] **Step 1: Run focused tests**

Run:

```bash
npx vitest run src/pet-firefly-suite-import.test.ts src/pet-ganyu-suite-import.test.ts
```

Expected: PASS. This verifies the new importer and protects the existing Ganyu importer from accidental drift.

- [ ] **Step 2: Run full test suite**

Run:

```bash
npm test
```

Expected: PASS.

- [ ] **Step 3: Run TypeScript build**

Run:

```bash
npm run build
```

Expected: PASS with `tsc` and `vite build` completing successfully.

- [ ] **Step 4: Import and activate Firefly locally**

Run:

```bash
npm run ops:import-firefly-suite -- --activate
```

Expected: command prints `已导入并切换到 Q版流萤。` The app data asset root contains `uploads/firefly-*.webp` files and the WebKit localStorage preferences contain suite id `user-firefly-suite`.

- [ ] **Step 5: Manual app verification**

Run:

```bash
npm run tauri dev
```

Expected: the desktop pet launches using `Q版流萤`; control console suite state shows or consumes the active Firefly suite; runtime states render without missing image placeholders.

## Self-Review

- Spec coverage: Tasks cover TypeScript importer, tests, ops script, package command, dry-run, full verification, and local activation.
- Placeholder scan: No `TBD`, `TODO`, or vague “handle edge cases” steps remain.
- Type consistency: Firefly types and functions match test imports: `createFireflySuiteImportPlan`, `decodeFireflyGalleryItemDataUrl`, and `applyFireflySuiteImport`.
- Scope check: Plan does not modify runtime slots, system asset registry, `.zpet` schema, or Tauri window behavior.
