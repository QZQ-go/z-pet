// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import * as avatarCropDialog from "./avatar-crop-dialog";
import { createStorageStub, createTestAppearance } from "./test-helpers";
import { readSandboxPreferences, flushMicrotasks, seedSandboxPreferences } from "../pet-app/test-helpers";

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

	it("switches to the pet-traits page and saves compact persona inputs to suite persona", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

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
		expect(
			root.querySelector(".pet-console-traits-preview__image"),
		).not.toBeNull();
		const idlePreviewStage = root.querySelector<HTMLElement>(
			'[data-traits-preview-stage="idle"]',
		);
		expect(idlePreviewStage?.getAttribute("data-pet-applied-action-id")).toBeNull();
		expect(idlePreviewStage?.getAttribute("data-pet-playback-mode")).toBeNull();
		expect(idlePreviewStage?.getAttribute("data-pet-effect-presets")).toBeNull();
		expect(idlePreviewStage?.getAttribute("data-pet-idle-motion")).toBe("active");
		expect(idlePreviewStage?.getAttribute("data-pet-idle-motion-mode")).toBe("idle");
		expect(
			root.querySelector(".pet-console-traits-form"),
		).not.toBeNull();
		expect(root.querySelector('[data-traits-setting="avatarSrc"]')).toBeNull();
		expect(root.querySelector('[data-traits-avatar-edit]')).not.toBeNull();
		expect(root.querySelector('[data-traits-avatar-use-idle]')).toBeNull();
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
		expect(
			root
				.querySelector<HTMLImageElement>("[data-traits-read-avatar]")
				?.getAttribute("src"),
		).toContain("pet-xiaoz-avatar");
		expect(
			root.querySelector<HTMLElement>("[data-traits-read]")?.getAttribute(
				"aria-hidden",
			),
		).toBe("false");
		expect(
			root.querySelector<HTMLElement>("[data-traits-form]")?.getAttribute(
				"aria-hidden",
			),
		).toBe("true");
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();
		expect(
			root.querySelector<HTMLElement>("[data-traits-read]")?.getAttribute(
				"aria-hidden",
			),
		).toBe("true");
		expect(
			root.querySelector<HTMLElement>("[data-traits-form]")?.getAttribute(
				"aria-hidden",
			),
		).toBe("false");

		const nameInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="name"]',
		);
		const identityInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="shortDescription"]',
		);
		const soulInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="coreTraits"]',
		);
		const preferenceInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="memorySummary"]',
		);

		if (
			!nameInput ||
			!identityInput ||
			!soulInput ||
			!preferenceInput
		) {
			throw new Error("Expected pet traits controls to mount");
		}
		expect(soulInput.rows).toBe(4);
		// ZP-2026-0097.5 批次 B：traits 编辑 textarea 直接消费共享 quiet 变体，
		// 领域尺寸改用 traits 页面命名；旧 pet-console-textarea--* 兼容 class 退役。
		for (const textarea of [identityInput, soulInput, preferenceInput]) {
			expect(textarea.classList.contains("pet-ui-textarea--quiet")).toBe(true);
			expect(textarea.className).not.toMatch(/pet-console-textarea--/);
		}
		expect(identityInput.classList.contains("pet-console-traits-textarea--compact")).toBe(true);
		expect(soulInput.classList.contains("pet-console-traits-textarea--large")).toBe(true);
		expect(preferenceInput.classList.contains("pet-console-traits-textarea--compact")).toBe(true);

		nameInput.value = "阿桃";
		identityInput.value = "一只桃子味的桌面陪伴者。";
		soulInput.value = "温柔但会接梗\n喜欢深夜聊天\n边界：不假装读取本机文件";
		preferenceInput.value = "喜欢深夜聊天和夸夸。";

		nameInput.dispatchEvent(new Event("input", { bubbles: true }));
		identityInput.dispatchEvent(new Event("input", { bubbles: true }));
		soulInput.dispatchEvent(new Event("input", { bubbles: true }));
		preferenceInput.dispatchEvent(new Event("input", { bubbles: true }));

		await flushMicrotasks(12);
		expect(root.querySelector("[data-traits-object-summary]")).toBeNull();
		expect(root.querySelector(".pet-console-traits-read .pet-ui-list-row"))
			.toBeNull();
		expect(root.querySelector("[data-traits-preview-name]")).toBeNull();
		expect(root.querySelector("[data-traits-object-header]")).toBeNull();
		expect(
			root.querySelector('[data-traits-read-value="name"]')?.textContent,
		).toContain("阿桃");
		expect(
			root.querySelector('[data-traits-read-value="shortDescription"]')?.textContent,
		).toContain("一只桃子味的桌面陪伴者。");
		expect(
			root.querySelector('[data-traits-read-value="coreTraits"]')?.textContent,
		).toContain("温柔但会接梗");

		const savedPreferences = readSandboxPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: {
				name: "阿桃",
				shortDescription: "一只桃子味的桌面陪伴者。",
			},
			soul: {
				coreTraits: [
					"温柔但会接梗",
					"喜欢深夜聊天",
					"边界：不假装读取本机文件",
				],
			},
			memorySummary: "喜欢深夜聊天和夸夸。",
		});
		expect(savedPreferences.suiteLibrary.suites[0]?.aiPersona).toEqual(
			savedPreferences.aiPersona,
		);

		const rerenderedRoot = document.createElement("div");
		await mountPetConsoleApp(rerenderedRoot, {
			appearance: createTestAppearance(),
			storage,
		});
		openTraitsPanel(rerenderedRoot);
		expect(
			rerenderedRoot.querySelector<HTMLInputElement>(
				'[data-traits-setting="name"]',
			)?.value,
		).toBe("阿桃");
	});

	it("copies the current persona text from the traits inspector", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const writeText = vi.fn<(text: string) => Promise<void>>(() =>
			Promise.resolve(),
		);
		vi.stubGlobal("navigator", { clipboard: { writeText } });

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		const copyAction = root.querySelector<HTMLButtonElement>(
			"[data-traits-copy-persona]",
		);
		expect(copyAction).not.toBeNull();
		expect(copyAction?.disabled).toBe(false);

		copyAction?.click();
		await flushMicrotasks(12);

		expect(writeText).toHaveBeenCalledWith(
			expect.stringContaining("名称：猫娘小Z"),
		);
		expect(writeText.mock.calls[0]?.[0]).toContain("身份简介：");
		expect(writeText.mock.calls[0]?.[0]).toContain("性格：");
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "已复制人设",
			message: "可以粘贴到聊天、提示词或备份文档里。",
			tone: "success",
		});

		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')
			?.click();
		expect(copyAction?.disabled).toBe(true);
	});

	it("renders full read-only persona fields and clamps them to the available row height", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const getBoundingClientRectSpy = vi
			.spyOn(HTMLElement.prototype, "getBoundingClientRect")
			.mockImplementation(function getMockRect(this: HTMLElement) {
				const classList = this.classList;
				if (classList.contains("pet-console-traits-read__row--identity")) {
					return { height: 63 } as DOMRect;
				}
				if (classList.contains("pet-console-traits-read__row--soul")) {
					return { height: 258 } as DOMRect;
				}
				if (classList.contains("pet-console-traits-read__row--memory")) {
					return { height: 102 } as DOMRect;
				}
				return { height: 0 } as DOMRect;
			});

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		const soulValue = root.querySelector<HTMLElement>(
			'[data-traits-read-value="coreTraits"]',
		);
		expect(soulValue?.textContent).not.toMatch(/\.\.\.$/u);
		expect(soulValue?.textContent).toContain("先给有用结论");
		expect(soulValue?.classList.contains(
			"pet-console-traits-read__value--clamped",
		)).toBe(false);
		expect(
			root
				.querySelector<HTMLElement>(".pet-console-traits-read__row--identity")
				?.style.getPropertyValue("--pet-console-traits-row-clamp"),
		).toBe("2");
		expect(
			root
				.querySelector<HTMLElement>(".pet-console-traits-read__row--soul")
				?.style.getPropertyValue("--pet-console-traits-row-clamp"),
		).toBe("12");
		expect(
			root
				.querySelector<HTMLElement>(".pet-console-traits-read__row--memory")
				?.style.getPropertyValue("--pet-console-traits-row-clamp"),
		).toBe("4");
		expect(getBoundingClientRectSpy).toHaveBeenCalled();

		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')
			?.click();
		const soulInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="coreTraits"]',
		);
		if (!soulInput) {
			throw new Error("Expected soul prompt input to mount");
		}

		soulInput.value = "短人设";
		soulInput.dispatchEvent(new Event("input", { bubbles: true }));

		await flushMicrotasks(12);
		expect(soulValue?.textContent).toBe("短人设");
	});

	it("does not expose alternate avatar image sources", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
		vi.stubGlobal("localStorage", storage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();

		expect(root.querySelector('[data-traits-setting="avatarSrc"]')).toBeNull();
		expect(root.querySelector('[data-traits-avatar-use-idle]')).toBeNull();
		expect(root.querySelector("[data-traits-avatar-edit]")).not.toBeNull();

		root.querySelector<HTMLButtonElement>("[data-traits-avatar-reset]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).aiPersona?.identity.avatarSrc).toBeUndefined();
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

		await seedSandboxPreferences(storage, {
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

		expect(
			root.querySelector<HTMLImageElement>(
				".pet-console-traits-preview__image",
			)?.src,
		).toContain("/ganyu-idle.webp");
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();
		root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.click();
		expect(openCrop).toHaveBeenCalledWith(expect.objectContaining({ src: "/ganyu-idle.webp" }));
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

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
			installedAssetRegistry: registry as never,
			appDataAssetStoreDriver: appDataAssetStoreDriver as never,
		});

		openTraitsPanel(root);
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();
		root.querySelector<HTMLButtonElement>("[data-traits-avatar-edit]")?.click();
		expect(openCrop).toHaveBeenCalled();
		await flushMicrotasks(16);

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

	it("writes only the edited field and keeps author example lines intact", async () => {
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedSandboxPreferences(storage, {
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
						coreTraits: ["机灵", "轻微毒舌"],
						relationshipToUser: "把用户当作一起巡逻的搭档。",
					},
					speechStyle: {
						tone: "轻快、警觉、偶尔吐槽",
						catchphrases: ["巡逻开始", "尾巴雷达启动"],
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
		expect(fieldValue("coreTraits")).toBe("机灵\n轻微毒舌");
		expect(fieldValue("relationshipToUser")).toBe("把用户当作一起巡逻的搭档。");
		expect(fieldValue("tone")).toBe("轻快、警觉、偶尔吐槽");
		expect(fieldValue("catchphrases")).toBe("巡逻开始\n尾巴雷达启动");
		expect(fieldValue("memorySummary")).toBe("用户喜欢被叫队长。");
		expect(root.querySelector('[data-traits-setting="exampleLines"]')).toBeNull();

		// 作者产出的示例台词在只读折叠区可见。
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
		const nameInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="name"]',
		);
		if (!nameInput) {
			throw new Error("Expected traits name input to mount");
		}
		nameInput.value = "夜巡狐!";
		nameInput.dispatchEvent(new Event("input", { bubbles: true }));

		await flushMicrotasks(12);
		const savedPersona = readSandboxPreferences(storage).aiPersona;
		expect(savedPersona).toMatchObject({
			identity: {
				name: "夜巡狐!",
				shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
			},
			soul: {
				coreTraits: ["机灵", "轻微毒舌"],
				relationshipToUser: "把用户当作一起巡逻的搭档。",
			},
			speechStyle: {
				tone: "轻快、警觉、偶尔吐槽",
				catchphrases: ["巡逻开始", "尾巴雷达启动"],
				exampleLines: [
					"我刚刚绕桌面巡了一圈，一切安全。",
					"要不要休息一下？",
				],
			},
			memorySummary: "用户喜欢被叫队长。",
		});
		expect(savedPersona).not.toHaveProperty("behaviorHints");
		expect(readSandboxPreferences(storage).suiteLibrary.suites[0]?.aiPersona).toEqual(
			savedPersona,
		);
	});

	it("refuses an over-limit draft and rolls it back when leaving edit mode", async () => {
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		await seedSandboxPreferences(storage, {
			petScale: 1,
			appearanceSources: {},
			dividerPercent: 50,
			aiPersona: {
				schemaVersion: 1,
				identity: { name: "夜巡狐" },
				soul: { coreTraits: ["机灵"] },
				speechStyle: { tone: "" },
			},
		});
		const root = document.createElement("div");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});
		openTraitsPanel(root);
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();

		const soulInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="coreTraits"]',
		);
		if (!soulInput) {
			throw new Error("Expected core traits input to mount");
		}
		const soulError = root.querySelector<HTMLElement>(
			'[data-traits-field-error="coreTraits"]',
		);

		soulInput.value = "一\n二\n三\n四\n五\n六\n七";
		soulInput.dispatchEvent(new Event("input", { bubbles: true }));
		await flushMicrotasks(12);

		// 超限拒绝保存：输入保留、就地报错、不写盘。
		expect(soulInput.value).toContain("七");
		expect(soulError?.hidden).toBe(false);
		expect(soulError?.textContent).toContain("最多 6 条");
		expect(readSandboxPreferences(storage).aiPersona?.soul.coreTraits).toEqual(["机灵"]);

		// 退出编辑模式时非法草稿回滚为已持久化的值。
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="done"]')?.click();
		await flushMicrotasks(12);
		expect(soulInput.value).toBe("机灵");
		expect(soulError?.hidden).toBe(true);
		expect(toastControllerShowMock).toHaveBeenCalledWith(
			expect.objectContaining({ title: "修改未保存" }),
		);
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
