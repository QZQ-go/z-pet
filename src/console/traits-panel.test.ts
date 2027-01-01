// @vitest-environment jsdom

import { PREFERENCES_SANDBOX_STORAGE_KEY } from "../state/pet-preferences-sandbox-keys";
import { getActiveSuite } from "../state/pet-preferences-service-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultPetAiPersona, PET_AI_PERSONA_LIMITS } from "../ai/pet-ai-persona";
import { BUILT_IN_ASSET_REGISTRY } from "../asset-store/pet-asset-registry";
import { mountPetConsoleApp } from "./app";
import * as avatarCropDialog from "./avatar-crop-dialog";
import { createStorageStub, createTestAppearance, seedEditableSuitePreferences } from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks } from "../pet-app/test-helpers";

const { createPetConsoleToastControllerMock, toastControllerShowMock } =
	vi.hoisted(() => {
		const toastControllerShowMock = vi.fn(() => "pet-console-toast-0");

		return {
			createPetConsoleToastControllerMock: vi.fn(() => ({
				show: toastControllerShowMock,
				dismiss: vi.fn(),
				clear: vi.fn(),
				destroy: vi.fn(),
			})),
			toastControllerShowMock,
		};
	});

vi.mock("./pet-console-toast", () => ({
	createPetConsoleToastController: createPetConsoleToastControllerMock,
}));

const readPetImageDataUrl = vi.hoisted(() =>
	vi.fn(async (_src: string): Promise<{
		mime: "image/png" | "image/webp";
		bytes: Uint8Array;
	} | null> => null),
);

vi.mock("../asset-store/pet-image-data-url", () => ({
	readPetImageDataUrl: (src: string) => readPetImageDataUrl(src),
}));

function openTraitsPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();
}

const TRAITS_FIELDS = [
	"name",
	"shortDescription",
	"personality",
	"relationshipToUser",
	"tone",
	"exampleLines",
	"memorySummary",
] as const;

type TraitsField = (typeof TRAITS_FIELDS)[number];

function getTraitsInputs(
	root: HTMLElement,
	field: TraitsField,
): (HTMLInputElement | HTMLTextAreaElement)[] {
	const inputs = Array.from(
		root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
			`[data-traits-setting="${field}"]`,
		),
	);
	if (inputs.length === 0) throw new Error(`Expected traits input to mount: ${field}`);
	return inputs;
}

function getTraitsInput(
	root: HTMLElement,
	field: TraitsField,
): HTMLInputElement | HTMLTextAreaElement {
	return getTraitsInputs(root, field)[0];
}

function getExampleLineInputs(root: HTMLElement): HTMLInputElement[] {
	return Array.from(
		root.querySelectorAll<HTMLInputElement>('[data-traits-setting="exampleLines"]'),
	);
}

function getTraitsEditButton(
	root: HTMLElement,
	field: TraitsField,
): HTMLButtonElement {
	const button = root.querySelector<HTMLButtonElement>(
		`[data-traits-edit-field="${field}"]`,
	);
	if (!button) throw new Error(`Expected traits edit button to mount: ${field}`);
	return button;
}

function expectTraitsFieldStates(
	root: HTMLElement,
	activeField: TraitsField | null,
): void {
	for (const field of TRAITS_FIELDS) {
		const editing = field === activeField;
		const row = root.querySelector<HTMLElement>(
			`[data-traits-field-row="${field}"]`,
		);
		const read = root.querySelector<HTMLElement>(
			`[data-traits-field-read="${field}"]`,
		);
		const editor = root.querySelector<HTMLElement>(
			`[data-traits-field-editor="${field}"]`,
		);

		expect(row, `${field} row`).not.toBeNull();
		expect(read, `${field} read`).not.toBeNull();
		expect(editor, `${field} editor`).not.toBeNull();
		expect(row?.dataset.traitsEditing, `${field} row state`).toBe(String(editing));
		expect(read?.hidden, `${field} read visibility`).toBe(editing);
		expect(editor?.hidden, `${field} editor visibility`).toBe(!editing);
		// 示例台词是一个字段多个行输入：所有行一起跟随字段编辑态。
		for (const input of getTraitsInputs(root, field)) {
			expect(input.disabled, `${field} disabled`).toBe(!editing);
		}
		const triggers = root.querySelectorAll<HTMLButtonElement>(
			`[data-traits-edit-field="${field}"]`,
		);
		expect(triggers.length, `${field} edit trigger`).toBeGreaterThan(0);
		triggers.forEach((trigger) => {
			expect(trigger.getAttribute("aria-expanded")).toBe(String(editing));
		});
	}
}

function openTraitsFieldEditor(
	root: HTMLElement,
	field: TraitsField,
): HTMLInputElement | HTMLTextAreaElement {
	getTraitsEditButton(root, field).click();
	expectTraitsFieldStates(root, field);
	return getTraitsInput(root, field);
}

function setTraitsInputValue(
	input: HTMLInputElement | HTMLTextAreaElement,
	value: string,
): void {
	input.value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("traits-panel", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		readPetImageDataUrl.mockReset();
		readPetImageDataUrl.mockImplementation(async () => null);
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("keeps the official persona and avatar read-only while editing its separate private memory", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const snapshot = {
			suiteId: "default-suite", content: "旧称呼", revision: 3, lastChangeId: "change-3",
			used: 3, limit: 4000, canUndo: true, initialized: true,
		};
		const memoryClient = {
			read: vi.fn(async () => snapshot),
			write: vi.fn(async ({ content }: { content: string }) => ({ ...snapshot, content, revision: 4 })),
			undo: vi.fn(),
		};
		const cleanup = await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage, memoryClient });
		const before = storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical);
		const official = getActiveSuite(readSandboxPreferences(storage));
		openTraitsPanel(root);
		await flushMicrotasks(12);
		expect(root.querySelector('[data-traits-read-value="name"]')?.textContent).toBe(official.aiPersona?.identity.name);
		expect(root.querySelector("[data-traits-avatar-preview]")).not.toBeNull();
		expect(root.querySelector("[data-traits-avatar-edit]")).toBeNull();
		expect(root.querySelectorAll("[data-traits-edit-field]")).toHaveLength(1);
		expect(root.querySelectorAll("[data-traits-setting]")).toHaveLength(1);
		expect(memoryClient.read).toHaveBeenCalledWith({ suiteId: "default-suite" });
		getTraitsEditButton(root, "memorySummary").click();
		await flushMicrotasks(12);
		const memory = getTraitsInput(root, "memorySummary");
		expect(memory.disabled).toBe(false);
		expect(memory.value).toBe("旧称呼");
		setTraitsInputValue(memory, "新称呼");
		await flushMicrotasks(12);
		expect(memoryClient.write).toHaveBeenCalledWith({ suiteId: "default-suite", content: "新称呼", expectedRevision: 3 });
		expect(storage.getItem(PREFERENCES_SANDBOX_STORAGE_KEY.canonical)).toBe(before);
		cleanup();
	});

	it("switches to the pet-traits page and auto-saves each field to suite persona", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		expect(
			root
				.querySelector('[data-console-nav="traits"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();
		// ZP-2026-0140：属性页只编辑 persona 字段，预览舞台与分割线入口都不在这里。
		expect(root.querySelector(".pet-console-traits-preview__stage")).toBeNull();
		expect(root.querySelector("[data-traits-preview-stage]")).toBeNull();
		expect(root.querySelector("[data-divider-handle]")).toBeNull();
		expect(root.querySelector(".pet-console-traits-form")).not.toBeNull();
		expect(root.querySelector("[data-traits-save-status]")).not.toBeNull();
		expect(root.querySelector("[data-traits-mode-action]")).toBeNull();
		expect(root.querySelector('[data-traits-setting="avatarSrc"]')).toBeNull();
		expect(root.querySelector('[data-traits-avatar-use-idle]')).toBeNull();
		expect(root.querySelectorAll("[data-traits-avatar-preview]")).toHaveLength(1);
		expect(root.querySelector("[data-traits-read-avatar]")).toBeNull();
		expect(
			root
				.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")
				?.getAttribute("src"),
		).toContain("pet-xiaoz-avatar");
		expect(
			root.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")?.hidden,
		).toBe(false);
		expect(
			root.querySelector<HTMLElement>("[data-traits-avatar-preview-blank]")?.hidden,
		).toBe(true);
		// 头像本身就是编辑入口：清除动作收进裁剪对话框，行内不再有独立按钮。
		expect(
			root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.disabled,
		).toBe(false);
		expect(
			root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.getAttribute("aria-label"),
		).toBe("编辑头像");
		expect(root.querySelector("[data-traits-avatar-reset]")).toBeNull();
		expectTraitsFieldStates(root, null);

		const identityInput = getTraitsInput(root, "shortDescription");
		const soulInput = getTraitsInput(root, "personality");
		const preferenceInput = getTraitsInput(root, "memorySummary");
		if (
			!(identityInput instanceof HTMLTextAreaElement) ||
			!(soulInput instanceof HTMLTextAreaElement) ||
			!(preferenceInput instanceof HTMLTextAreaElement)
		) {
			throw new Error("Expected pet traits textareas to mount");
		}
		expect(soulInput.rows).toBe(4);
		// ZP-2026-0097.5 批次 B：traits 编辑 textarea 直接消费共享 quiet 变体；
		// 编辑器最小高度统一为一行、实际高度由内容驱动，traits 域尺寸 class
		// 与旧 pet-console-textarea--* 兼容 class 一并退役。
		for (const textarea of [identityInput, soulInput, preferenceInput]) {
			expect(textarea.classList.contains("pet-ui-textarea--quiet")).toBe(true);
			expect(textarea.className).not.toMatch(/pet-console-textarea--/);
			expect(textarea.className).not.toMatch(/pet-console-traits-textarea--/);
		}

		const updates: { field: TraitsField; value: string }[] = [
			{ field: "name", value: "阿桃" },
			{ field: "shortDescription", value: "一只桃子味的桌面陪伴者。" },
			{
				field: "personality",
				value: "温柔但会接梗\n喜欢深夜聊天\n边界：不假装读取本机文件",
			},
			{ field: "relationshipToUser", value: "把用户当作一起熬夜的朋友。" },
			{ field: "tone", value: "温柔、简短、偶尔接梗" },
			{ field: "exampleLines", value: "要不要一起发会儿呆？" },
		];
		for (const { field, value } of updates) {
			const input = openTraitsFieldEditor(root, field);
			setTraitsInputValue(input, value);
			await flushMicrotasks(12);
			const saveStatus = root.querySelector<HTMLElement>("[data-traits-save-status]");
			expect(saveStatus?.dataset.state, `${field} save state`).toBe("saved");
			expect(saveStatus?.textContent, `${field} save status`).toBe("已保存");
		}

		expect(root.querySelector("[data-traits-object-summary]")).toBeNull();
		expect(root.querySelector(".pet-console-traits-read .pet-ui-list-row")).toBeNull();
		expect(root.querySelector("[data-traits-preview-name]")).toBeNull();
		expect(root.querySelector("[data-traits-object-header]")).toBeNull();
		expect(
			root.querySelector('[data-traits-read-value="name"]')?.textContent,
		).toContain("阿桃");
		expect(
			root.querySelector('[data-traits-read-value="shortDescription"]')?.textContent,
		).toContain("一只桃子味的桌面陪伴者。");
		expect(
			root.querySelector('[data-traits-read-value="personality"]')?.textContent,
		).toContain("温柔但会接梗");

		const savedPreferences = readSandboxPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: {
				name: "阿桃",
				shortDescription: "一只桃子味的桌面陪伴者。",
			},
			soul: {
				personality: "温柔但会接梗\n喜欢深夜聊天\n边界：不假装读取本机文件",
				relationshipToUser: "把用户当作一起熬夜的朋友。",
			},
			speechStyle: {
				tone: "温柔、简短、偶尔接梗",
			},
		});
		// 行列表只改被编辑的那一条，模板里其余示例台词保持原样。
		expect(savedPreferences.aiPersona?.speechStyle.exampleLines?.[0]).toBe(
			"要不要一起发会儿呆？",
		);
		expect(getActiveSuite(savedPreferences)?.aiPersona).toEqual(
			savedPreferences.aiPersona,
		);

		const rerenderedRoot = document.createElement("div");
		await mountPetConsoleApp(rerenderedRoot, {
			appearance: createTestAppearance(),
			storage,
		});
		openTraitsPanel(rerenderedRoot);
		expectTraitsFieldStates(rerenderedRoot, null);
		for (const { field, value } of updates) {
			expect(getTraitsInput(rerenderedRoot, field).value, `${field} remounted value`).toBe(value);
		}
	});

	it("renders full read-only persona fields without JS-driven line clamps", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		const soulValue = root.querySelector<HTMLElement>(
			'[data-traits-read-value="personality"]',
		);
		expect(soulValue?.textContent).not.toMatch(/\.\.\.$/u);
		// 绑定默认人格本身，而不是某句固定文案：内容重做时不应顺手改坏只读视图的断言。
		const defaultTraits = createDefaultPetAiPersona().soul.personality.split("\n");
		expect(soulValue?.textContent).toContain(defaultTraits[defaultTraits.length - 1]);
		expect(soulValue?.classList.contains(
			"pet-console-traits-read__value--clamped",
		)).toBe(false);
		// 长文截断由 CSS 静态行数上限兜底，JS 不再按行高回写 clamp 变量。
		for (const row of root.querySelectorAll<HTMLElement>(
			".pet-console-traits-read__row--block",
		)) {
			expect(row.style.getPropertyValue("--pet-console-traits-row-clamp")).toBe("");
		}

		const soulInput = openTraitsFieldEditor(root, "personality");
		setTraitsInputValue(soulInput, "短人设");

		await flushMicrotasks(12);
		expect(soulValue?.textContent).toBe("短人设");
	});

	it("does not expose alternate avatar image sources", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		expect(root.querySelector('[data-traits-setting="avatarSrc"]')).toBeNull();
		expect(root.querySelector('[data-traits-avatar-use-idle]')).toBeNull();
		expect(root.querySelector("[data-traits-avatar-edit]")).not.toBeNull();
		expect(root.querySelector("[data-traits-avatar-reset]")).toBeNull();

		// 清除头像收进裁剪对话框：点击头像打开对话框后由对话框内的入口清除。
		root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.click();
		const clearButton = document.body.querySelector<HTMLButtonElement>("[data-avatar-crop-clear]");
		expect(clearButton).not.toBeNull();
		clearButton?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).aiPersona?.identity.avatarSrc).toBeUndefined();
		// 清除完成后对话框自行关闭。
		expect(document.body.querySelector(".pet-console-avatar-crop-dialog")).toBeNull();
		expect(
			root
				.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")
				?.getAttribute("src"),
		).toBeNull();
		expect(
			root.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")?.hidden,
		).toBe(true);
		expect(
			root.querySelector<HTMLElement>("[data-traits-avatar-preview-blank]")?.hidden,
		).toBe(false);
	});

	it("uses the active suite idle visual for both the preview and avatar editor", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const openCrop = vi.spyOn(avatarCropDialog, "openAvatarCropDialog").mockResolvedValue();

		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {
				idle: "/ganyu-idle.webp",
			},
			dividerPercent: 50,
		});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.click();
		expect(openCrop).toHaveBeenCalledWith(expect.objectContaining({ src: "/ganyu-idle.webp" }));
	});

	it("reopens the saved avatar source and crop after the suite idle changes", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		const openCrop = vi.spyOn(avatarCropDialog, "openAvatarCropDialog").mockResolvedValue();
		const crop = { x: 0.1, y: 0.2, width: 0.4, height: 0.4 };
		const original = { type: "system" as const, assetId: "default-pet/idle" };
		await seedEditableSuitePreferences(storage, {
			petScale: 1, appearanceSources: { idle: "/changed-idle.webp" }, dividerPercent: 50,
			avatar: { schemaVersion: 1, assetRef: { type: "user", assetId: "user:upload/avatar" }, source: { assetRef: original, crop } },
		});
		await mountPetConsoleApp(root, { appearance: createTestAppearance(), storage });
		openTraitsPanel(root);
		root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.click();
		expect(openCrop).toHaveBeenCalledWith(expect.objectContaining({
			src: BUILT_IN_ASSET_REGISTRY[original.assetId].src, initialCrop: crop,
		}));
	});

	it("merges newly installed avatar assets into the runtime registry after saving a crop", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		// 回归场景（ZP-2026-0071 验收）：裁切保存把成品 / 裁切源安装为 upload 资产，
		// 但窗口 registry 快照不含它们；后续全量重渲染（切换套组后返回属性页）按
		// assetRef 解析头像会退化为未设置。保存路径必须就地合并新条目。
		const registry: Record<string, unknown> = {};
		let indexJson: string | null = null;
		const appDataAssetStoreDriver = {
			async readIndexJson() {
				return indexJson;
			},
			async writeIndexJson(json: string) {
				indexJson = json;
			},
			async writeAssetFile(path: string) {
				return path;
			},
			async deleteAssetFile() {},
			async resolveAssetFilePath(path: string) {
				return `/abs/${path}`;
			},
			assetPathToSrc: (path: string) => `asset://resolved${path}`,
		};

		const pngBytes = new Uint8Array(24);
		pngBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
		pngBytes.set([0x00, 0x00, 0x00, 0x0d], 8);
		pngBytes.set([0x49, 0x48, 0x44, 0x52], 12);
		pngBytes.set([0x00, 0x00, 0x01, 0x00], 16);
		pngBytes.set([0x00, 0x00, 0x01, 0x00], 20);

		readPetImageDataUrl.mockImplementation(async () => ({
			mime: "image/png" as const,
			bytes: pngBytes,
		}));

		const openCrop = vi
			.spyOn(avatarCropDialog, "openAvatarCropDialog")
			.mockImplementation(async ({ onSave }) => {
				await onSave?.({
					dataUrl: "data:image/png;base64,AAAA",
					crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
				});
			});

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			installedAssetRegistry: registry as never,
			appDataAssetStoreDriver: appDataAssetStoreDriver as never,
		});

		openTraitsPanel(root);
		root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.click();
		expect(openCrop).toHaveBeenCalled();
		await openCrop.mock.results[0]?.value;

		const mergedAssetIds = Object.keys(registry).filter((assetId) =>
			assetId.startsWith("user:upload/avatar-"),
		);
		expect(mergedAssetIds.length).toBeGreaterThanOrEqual(1);
		for (const assetId of mergedAssetIds) {
			const entry = registry[assetId] as { src: string; hitTestSrc: string };
			expect(entry.src).toMatch(/^asset:\/\/resolved\/abs\/uploads\/avatar-/);
			expect(entry.hitTestSrc).toBe(entry.src);
		}
		const saved = readSandboxPreferences(storage);
		const activeSuite = saved.suiteLibrary.suites.find(
			(suite) => suite.id === saved.suiteLibrary.activeSuiteId,
		);
		expect(activeSuite?.galleryItems.filter((item) => item.assetRef?.type === "user").length)
			.toBeGreaterThanOrEqual(1);
	});

	it("writes only the edited field and keeps untouched example lines intact", async () => {
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
					schemaVersion: 1,
					identity: {
						name: "夜巡狐",
						shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
					},
					soul: {
						personality: "机灵\n轻微毒舌",
						relationshipToUser: "把用户当作一起巡逻的搭档。",
					},
					speechStyle: {
						tone: "轻快、警觉、偶尔吐槽",
						exampleLines: [
							"我刚刚绕桌面巡了一圈，一切安全。",
							"要不要休息一下？",
						],
					},
					memorySummary: "用户喜欢被叫队长。",
				},
		});
		const root = document.createElement("div");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		const fieldValue = (field: string): string | undefined =>
			root.querySelector<HTMLTextAreaElement>(`[data-traits-setting="${field}"]`)?.value;

		// 每个输入只承载一个字段，不再折叠成带前缀的一段文本。
		expect(fieldValue("shortDescription")).toBe("总是在夜里守着桌面的机灵小狐狸。");
		expect(fieldValue("personality")).toBe("机灵\n轻微毒舌");
		expect(fieldValue("relationshipToUser")).toBe("把用户当作一起巡逻的搭档。");
		expect(fieldValue("tone")).toBe("轻快、警觉、偶尔吐槽");
		expect(fieldValue("memorySummary")).toBe("");
		expect(root.querySelector("[data-memory-status]")?.textContent).toContain("桌面应用");
		// 示例台词是逐条行输入，与已持久化的值逐条同步。
		expect(getExampleLineInputs(root).map((input) => input.value)).toEqual([
			"我刚刚绕桌面巡了一圈，一切安全。",
			"要不要休息一下？",
		]);
		// 已删除的口癖字段不再有编辑入口，旧数据在保存时被剥离。
		expect(root.querySelector('[data-traits-setting="catchphrases"]')).toBeNull();

		// 示例台词在读态折叠区逐条可见。
		const exampleBodies = Array.from(
			root.querySelectorAll<HTMLElement>("[data-traits-example-lines]"),
		);
		expect(exampleBodies.length).toBeGreaterThan(0);
		expect(
			exampleBodies.some((body) =>
				body.textContent?.includes("我刚刚绕桌面巡了一圈，一切安全。"),
			),
		).toBe(true);

		// 只改名称：其余字段与示例台词必须逐字保留。
		const nameInput = openTraitsFieldEditor(root, "name");
		setTraitsInputValue(nameInput, "夜巡狐!");

		await flushMicrotasks(12);
		const savedPersona = readSandboxPreferences(storage).aiPersona;
		expect(savedPersona).toMatchObject({
			identity: {
				name: "夜巡狐!",
				shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
			},
			soul: {
				personality: "机灵\n轻微毒舌",
				relationshipToUser: "把用户当作一起巡逻的搭档。",
			},
			speechStyle: {
				tone: "轻快、警觉、偶尔吐槽",
				exampleLines: [
					"我刚刚绕桌面巡了一圈，一切安全。",
					"要不要休息一下？",
				],
			},
			memorySummary: "用户喜欢被叫队长。",
		});
		expect(Object.keys(savedPersona?.speechStyle ?? {}).sort()).toEqual(["exampleLines", "tone"]);
		expect(savedPersona).not.toHaveProperty("behaviorHints");
		expect(getActiveSuite(readSandboxPreferences(storage))?.aiPersona).toEqual(
			savedPersona,
		);
	});

	it("edits example lines row by row from the always-visible list, and drops cleared rows", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐" },
				soul: { personality: "机灵" },
				speechStyle: {
					tone: "轻快",
					exampleLines: ["旧的一句。"],
				},
			},
		});
		const root = document.createElement("div");
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		document.body.append(root);
		openTraitsPanel(root);

		const exampleRow = root.querySelector<HTMLElement>(
			'[data-traits-field-row="exampleLines"]',
		);
		const readLine = exampleRow?.querySelector<HTMLButtonElement>(
			'[data-traits-example-lines] [data-traits-edit-field="exampleLines"]',
		);
		if (!exampleRow || !readLine) {
			throw new Error("Expected example lines row and read line to mount");
		}
		// ZP-2026-0157：示例台词常驻展开，读态列表直接可见，没有折叠入口。
		expect(root.querySelector("[data-traits-examples-disclosure]")).toBeNull();
		expect(
			root.querySelector('[data-traits-field-read="exampleLines"]')?.hasAttribute("hidden"),
		).toBe(false);
		expectTraitsFieldStates(root, null);

		readLine.click();
		expectTraitsFieldStates(root, "exampleLines");
		// 进入编辑的焦点落在被点击的那一行；focusField 走下一帧。
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(document.activeElement).toBe(getExampleLineInputs(root)[0]);
		expect(getExampleLineInputs(root).map((input) => input.value)).toEqual(["旧的一句。"]);

		// 句内的分号不切分：整句就是一条，Enter 在其下方新建空行并聚焦。
		setTraitsInputValue(getExampleLineInputs(root)[0], "先看一眼窗外；再看一眼你。");
		await flushMicrotasks(12);
		getExampleLineInputs(root)[0].dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
		);
		expect(getExampleLineInputs(root)).toHaveLength(2);
		expect(getExampleLineInputs(root).map((input) => input.value)).toEqual([
			"先看一眼窗外；再看一眼你。",
			"",
		]);
		expect(document.activeElement).toBe(getExampleLineInputs(root)[1]);

		// 空行 Backspace 删除该行，并把焦点移回上一行。
		getExampleLineInputs(root)[1].dispatchEvent(
			new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }),
		);
		expect(getExampleLineInputs(root)).toHaveLength(1);
		expect(document.activeElement).toBe(getExampleLineInputs(root)[0]);

		getExampleLineInputs(root)[0].dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
		);
		setTraitsInputValue(getExampleLineInputs(root)[1], "要不要一起发会儿呆？");
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).aiPersona?.speechStyle.exampleLines).toEqual([
			"先看一眼窗外；再看一眼你。",
			"要不要一起发会儿呆？",
		]);
		expect(
			exampleRow.querySelector("[data-traits-example-lines]")?.textContent,
		).toContain("要不要一起发会儿呆？");

		// 行尾删除按钮：删掉一条后数据随之减少，编辑态与焦点保持在行列表内。
		root
			.querySelectorAll<HTMLButtonElement>("[data-traits-example-remove]")[0]
			?.click();
		await flushMicrotasks(12);
		expect(getExampleLineInputs(root).map((input) => input.value)).toEqual([
			"要不要一起发会儿呆？",
		]);
		expect(readSandboxPreferences(storage).aiPersona?.speechStyle.exampleLines).toEqual([
			"要不要一起发会儿呆？",
		]);
		expectTraitsFieldStates(root, "exampleLines");
		expect(document.activeElement).toBe(getExampleLineInputs(root)[0]);

		// 清空最后一行后该字段整体退场，prompt 不再注入示例台词。
		setTraitsInputValue(getExampleLineInputs(root)[0], "");
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).aiPersona?.speechStyle).not.toHaveProperty(
			"exampleLines",
		);
		expect(
			exampleRow.querySelector("[data-traits-example-lines]")?.textContent,
		).toContain("还没有示例台词");

		cleanup();
		root.remove();
	});

	it("splits pasted multi-line text into one example line per row", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐" },
				soul: { personality: "机灵" },
				speechStyle: {
					tone: "轻快",
					exampleLines: ["旧的一句。"],
				},
			},
		});
		const root = document.createElement("div");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openTraitsPanel(root);

		openTraitsFieldEditor(root, "exampleLines");
		const pasteEvent = new Event("paste", { bubbles: true, cancelable: true });
		Object.defineProperty(pasteEvent, "clipboardData", {
			value: {
				getData: () => "第一句。\n第二句。\n第三句。",
			},
		});
		getExampleLineInputs(root)[0].dispatchEvent(pasteEvent);
		await flushMicrotasks(16);

		expect(pasteEvent.defaultPrevented).toBe(true);
		expect(getExampleLineInputs(root).map((input) => input.value)).toEqual([
			"第一句。",
			"第二句。",
			"第三句。",
		]);
		expect(readSandboxPreferences(storage).aiPersona?.speechStyle.exampleLines).toEqual([
			"第一句。",
			"第二句。",
			"第三句。",
		]);
	});

	it("blocks adding past the list limit, rejects an overlong row, and restores the saved draft on Escape", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐" },
				soul: { personality: "机灵" },
				speechStyle: {
					tone: "轻快",
					exampleLines: ["旧的一句。"],
				},
			},
		});
		const root = document.createElement("div");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openTraitsPanel(root);

		openTraitsFieldEditor(root, "exampleLines");
		const exampleLinesError = root.querySelector<HTMLElement>(
			'[data-traits-field-error="exampleLines"]',
		);
		const addButton = root.querySelector<HTMLButtonElement>("[data-traits-example-add]");

		// 行数上限就是条数上限：补到 6 行后添加与 Enter 都只提示，不再新建。
		while (getExampleLineInputs(root).length < 6) {
			const rows = getExampleLineInputs(root);
			rows[rows.length - 1].dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
			);
		}
		for (const [index, input] of getExampleLineInputs(root).entries()) {
			setTraitsInputValue(input, `第 ${index + 1} 句。`);
		}
		await flushMicrotasks(24);

		const savedLines = ["第 1 句。", "第 2 句。", "第 3 句。", "第 4 句。", "第 5 句。", "第 6 句。"];
		expect(getExampleLineInputs(root)).toHaveLength(6);
		expect(addButton?.disabled).toBe(true);
		expect(readSandboxPreferences(storage).aiPersona?.speechStyle.exampleLines).toEqual(
			savedLines,
		);

		getExampleLineInputs(root)[5].dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
		);
		expect(getExampleLineInputs(root)).toHaveLength(6);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "示例台词已达上限" }),
		);

		// 单条超长：就地指出是第几条，且不写盘。
		setTraitsInputValue(getExampleLineInputs(root)[0], "长".repeat(601));
		await flushMicrotasks(12);

		expect(getExampleLineInputs(root)[0].value).toBe("长".repeat(601));
		expect(exampleLinesError?.hidden).toBe(false);
		expect(exampleLinesError?.textContent).toContain("第 1 条");
		expect(readSandboxPreferences(storage).aiPersona?.speechStyle.exampleLines).toEqual(
			savedLines,
		);
		expectTraitsFieldStates(root, "exampleLines");

		getExampleLineInputs(root)[0].dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		await flushMicrotasks(12);
		expect(getExampleLineInputs(root).map((input) => input.value)).toEqual(savedLines);
		expect(exampleLinesError?.hidden).toBe(true);
		expectTraitsFieldStates(root, null);
		expect(readSandboxPreferences(storage).aiPersona?.speechStyle.exampleLines).toEqual(
			savedLines,
		);
	});

	it("keeps an invalid draft when switching fields or sections until Escape discards it", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐" },
				soul: { personality: "机灵" },
				speechStyle: { tone: "" },
			},
		});
		const root = document.createElement("div");
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		document.body.append(root);
		openTraitsPanel(root);

		const soulInput = openTraitsFieldEditor(root, "personality");
		const soulError = root.querySelector<HTMLElement>(
			'[data-traits-field-error="personality"]',
		);
		// 七行短文是合法草稿：性格只受总长度限制，条数与每行长短都不再拦截。
		const sevenLines = "一\n二\n三\n四\n五\n六\n七";
		setTraitsInputValue(soulInput, sevenLines);
		await flushMicrotasks(12);
		expect(soulError?.hidden).toBe(true);
		expect(readSandboxPreferences(storage).aiPersona?.soul.personality).toBe(sevenLines);

		// 超过总长度才拒绝保存：输入保留、就地报错、不写盘。
		const overLong = "喵".repeat(PET_AI_PERSONA_LIMITS.personality + 1);
		setTraitsInputValue(soulInput, overLong);
		await flushMicrotasks(12);

		expect(soulInput.value).toBe(overLong);
		expect(soulError?.hidden).toBe(false);
		expect(soulError?.textContent).toContain(`最多 ${PET_AI_PERSONA_LIMITS.personality} 字`);
		expect(readSandboxPreferences(storage).aiPersona?.soul.personality).toBe(sevenLines);

		getTraitsEditButton(root, "name").click();
		expectTraitsFieldStates(root, "personality");
		expect(soulInput.value).toBe(overLong);
		expect(soulError?.hidden).toBe(false);
		root.querySelector<HTMLButtonElement>('[data-console-nav="ai"]')?.click();
		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="ai"]')).toBeNull();
		expect(soulInput.value).toBe(overLong);
		expect(readSandboxPreferences(storage).aiPersona?.soul.personality).toBe(sevenLines);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "修改尚未保存" }),
		);

		soulInput.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		await flushMicrotasks(12);
		expect(soulInput.value).toBe(sevenLines);
		expect(soulError?.hidden).toBe(true);
		expectTraitsFieldStates(root, null);
		expect(document.activeElement).toBe(getTraitsEditButton(root, "personality"));

		cleanup();
		root.remove();
	});

	it("handles name and multiline keyboard completion and restores focus to the read button", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐", shortDescription: "第一行" },
				soul: { personality: "机灵" },
				speechStyle: { tone: "轻快" },
			},
		});
		const root = document.createElement("div");
		const cleanup = await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		document.body.append(root);
		openTraitsPanel(root);

		const nameInput = openTraitsFieldEditor(root, "name");
		setTraitsInputValue(nameInput, "夜巡狐二号");
		await flushMicrotasks(12);
		const nameEnter = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
		});
		expect(nameInput.dispatchEvent(nameEnter)).toBe(false);
		expect(nameEnter.defaultPrevented).toBe(true);
		expectTraitsFieldStates(root, null);
		expect(document.activeElement).toBe(getTraitsEditButton(root, "name"));

		const descriptionInput = openTraitsFieldEditor(root, "shortDescription");
		const multilineEnter = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
		});
		expect(descriptionInput.dispatchEvent(multilineEnter)).toBe(true);
		expect(multilineEnter.defaultPrevented).toBe(false);
		expectTraitsFieldStates(root, "shortDescription");
		setTraitsInputValue(descriptionInput, "第一行\n第二行");
		await flushMicrotasks(12);
		expect(descriptionInput.value).toBe("第一行\n第二行");
		expectTraitsFieldStates(root, "shortDescription");

		const commandEnter = new KeyboardEvent("keydown", {
			key: "Enter",
			metaKey: true,
			bubbles: true,
			cancelable: true,
		});
		expect(descriptionInput.dispatchEvent(commandEnter)).toBe(false);
		expectTraitsFieldStates(root, null);
		expect(document.activeElement).toBe(getTraitsEditButton(root, "shortDescription"));

		openTraitsFieldEditor(root, "shortDescription");
		const controlEnter = new KeyboardEvent("keydown", {
			key: "Enter",
			ctrlKey: true,
			bubbles: true,
			cancelable: true,
		});
		expect(descriptionInput.dispatchEvent(controlEnter)).toBe(false);
		expectTraitsFieldStates(root, null);
		expect(document.activeElement).toBe(getTraitsEditButton(root, "shortDescription"));

		cleanup();
		root.remove();
	});

	it("keeps a draft after a storage failure and retries saving on later input", async () => {
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);
		await seedEditableSuitePreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐" },
				soul: { personality: "机灵" },
				speechStyle: { tone: "轻快" },
			},
		});
		const root = document.createElement("div");
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openTraitsPanel(root);

		const nameInput = openTraitsFieldEditor(root, "name");
		vi.spyOn(storage, "setItem").mockImplementationOnce(() => {
			throw new Error("disk full");
		});
		setTraitsInputValue(nameInput, "尚未落盘的名字");
		await flushMicrotasks(12);

		expect(readSandboxPreferences(storage).aiPersona?.identity.name).toBe("夜巡狐");
		expect(nameInput.value).toBe("尚未落盘的名字");
		expectTraitsFieldStates(root, "name");
		expect(
			root.querySelector<HTMLElement>("[data-traits-save-status]")?.dataset.state,
		).toBe("error");
		expect(
			root.querySelector<HTMLElement>("[data-traits-save-status]")?.textContent,
		).toContain("草稿已保留");

		getTraitsEditButton(root, "tone").click();
		expectTraitsFieldStates(root, "name");
		expect(nameInput.value).toBe("尚未落盘的名字");

		setTraitsInputValue(nameInput, "恢复后保存的名字");
		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).aiPersona?.identity.name).toBe(
			"恢复后保存的名字",
		);
		expect(nameInput.value).toBe("恢复后保存的名字");
		expect(
			root.querySelector<HTMLElement>("[data-traits-save-status]")?.dataset.state,
		).toBe("saved");
		expect(
			root.querySelector<HTMLElement>("[data-traits-save-status]")?.textContent,
		).toBe("已保存");
	});

	it("honors the requested pet-traits section from the url", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=traits",
		);

		await seedEditableSuitePreferences(storage);
		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		expect(
			root
				.querySelector('[data-console-nav="traits"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(root.querySelector('[data-console-panel="traits"]')).not.toBeNull();
		expect(root.querySelector('[data-console-panel="overview"]')).toBeNull();
	});
});
