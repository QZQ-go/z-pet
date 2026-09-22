// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { PREFERENCES_KEY,
	savePetPreferences,
 } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";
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

function openTraitsPanel(root: HTMLElement): void {
	root.querySelector<HTMLElement>('[data-console-nav="traits"]')?.click();
}

describe("traits-panel", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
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
		expect(
			root.querySelector(".pet-console-traits-form"),
		).not.toBeNull();
		expect(
			root.querySelector('[data-traits-setting="avatarSrc"]'),
		).not.toBeNull();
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
			'[data-traits-setting="identityBrief"]',
		);
		const soulInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="soulPrompt"]',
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
			root.querySelector('[data-traits-read-value="identityBrief"]')?.textContent,
		).toContain("一只桃子味的桌面陪伴者。");
		expect(
			root.querySelector('[data-traits-read-value="soulPrompt"]')?.textContent,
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
		expect(writeText.mock.calls[0]?.[0]).toContain("灵魂设定：");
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
			'[data-traits-read-value="soulPrompt"]',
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
			'[data-traits-setting="soulPrompt"]',
		);
		if (!soulInput) {
			throw new Error("Expected soul prompt input to mount");
		}

		soulInput.value = "短人设";
		soulInput.dispatchEvent(new Event("input", { bubbles: true }));

		await flushMicrotasks(12);
		expect(soulValue?.textContent).toBe("短人设");
	});

	it("saves uploaded square avatars and rejects non-square images", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		const imageDimensions = new Map<string, { width: number; height: number }>();

		class MockFileReader {
			result: string | ArrayBuffer | null = null;
			private listeners = new Map<string, Array<() => void>>();

			addEventListener(type: string, listener: () => void): void {
				const existing = this.listeners.get(type) ?? [];
				existing.push(listener);
				this.listeners.set(type, existing);
			}

			readAsDataURL(file: File): void {
				this.result =
					file.name === "square.webp"
						? "data:image/webp;base64,SQUARE"
						: "data:image/webp;base64,WIDE";
				for (const listener of this.listeners.get("load") ?? []) {
					listener();
				}
			}
		}

		class MockImage {
			naturalWidth = 0;
			naturalHeight = 0;
			width = 0;
			height = 0;
			private listeners = new Map<string, Array<() => void>>();

			addEventListener(type: string, listener: () => void): void {
				const existing = this.listeners.get(type) ?? [];
				existing.push(listener);
				this.listeners.set(type, existing);
			}

			set src(value: string) {
				const dimensions = imageDimensions.get(value) ?? { width: 1, height: 1 };
				this.naturalWidth = dimensions.width;
				this.naturalHeight = dimensions.height;
				this.width = dimensions.width;
				this.height = dimensions.height;
				queueMicrotask(() => {
					for (const listener of this.listeners.get("load") ?? []) {
						listener();
					}
				});
			}
		}

		imageDimensions.set("data:image/webp;base64,SQUARE", {
			width: 128,
			height: 128,
		});
		imageDimensions.set("data:image/webp;base64,WIDE", {
			width: 128,
			height: 96,
		});
		vi.stubGlobal("FileReader", MockFileReader);
		vi.stubGlobal("Image", MockImage);

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();

		const avatarInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="avatarSrc"]',
		);

		if (!avatarInput) {
			throw new Error("Expected avatar upload input to mount");
		}

		Object.defineProperty(avatarInput, "files", {
			value: [new File(["wide"], "wide.webp", { type: "image/webp" })],
			configurable: true,
		});
		avatarInput.dispatchEvent(new Event("change", { bubbles: true }));
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(root.querySelector("[data-traits-avatar-status]")?.textContent).toBe(
			"头像必须是方形图片。",
		);
		expect(
			root.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")?.hidden,
		).toBe(false);
		expect(
			root.querySelector<HTMLElement>("[data-traits-avatar-preview-blank]")?.hidden,
		).toBe(true);

		Object.defineProperty(avatarInput, "files", {
			value: [new File(["square"], "square.webp", { type: "image/webp" })],
			configurable: true,
		});
		avatarInput.dispatchEvent(new Event("change", { bubbles: true }));
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(root.querySelector("[data-traits-avatar-status]")?.textContent).toBe(
			"",
		);
		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).aiPersona?.identity.avatarSrc).toBe(
			"data:image/webp;base64,SQUARE",
		);
		expect(
			root.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")?.src,
		).toBe("data:image/webp;base64,SQUARE");
		expect(
			root.querySelector<HTMLImageElement>("[data-traits-avatar-preview]")?.hidden,
		).toBe(false);
		expect(
			root.querySelector<HTMLElement>("[data-traits-avatar-preview-blank]")?.hidden,
		).toBe(true);

		root.querySelector<HTMLButtonElement>("[data-traits-avatar-reset]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).aiPersona?.identity.avatarSrc).toBeUndefined();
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
	});

	it("renders the active suite idle visual in the traits preview stage", async () => {
		const root = document.createElement("div");
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);

		savePetPreferences(storage, {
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
	});

	it("folds existing sectioned AI persona data into compact editable text", async () => {
		const storage = createStorageStub();
	  vi.stubGlobal("localStorage", storage);
		storage.setItem(
			PREFERENCES_KEY,
			JSON.stringify({
				aiPersona: {
					schemaVersion: 1,
					identity: {
						name: "夜巡狐",
						species: "狐狸",
						role: "夜间巡逻员",
						shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
					},
					soul: {
						coreTraits: ["机灵", "轻微毒舌"],
						relationshipToUser: "把用户当作一起巡逻的搭档。",
						boundaries: ["不假装能读取本机文件", "不替用户做危险决定"],
					},
					speechStyle: {
						tone: "轻快、警觉、偶尔吐槽",
						catchphrases: ["巡逻开始", "尾巴雷达启动"],
						exampleLines: [
							"我刚刚绕桌面巡了一圈，一切安全。",
							"要不要休息一下？",
						],
					},
					behaviorHints: {
						preferredEmotions: ["curious", "happy"],
						actionBiases: ["巡逻时更常看向屏幕", "开心时摇尾巴"],
						responseLength: "short",
					},
					memorySummary: "用户喜欢被叫队长。",
				},
			}),
		);
		const root = document.createElement("div");

		await mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		const identityInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="identityBrief"]',
		);
		const soulInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="soulPrompt"]',
		);
		const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="memorySummary"]',
		);

		if (
			!identityInput ||
			!soulInput ||
			!memorySummaryInput
		) {
			throw new Error("Expected compact persona fields to mount");
		}

		expect(identityInput.value).toBe(
			"狐狸；夜间巡逻员；总是在夜里守着桌面的机灵小狐狸。",
		);
		expect(soulInput.value).toContain("机灵");
		expect(soulInput.value).toContain("与用户关系：把用户当作一起巡逻的搭档。");
		expect(soulInput.value).toContain("边界：不假装能读取本机文件");
		expect(soulInput.value).toContain("说话风格：轻快、警觉、偶尔吐槽");
		expect(soulInput.value).toContain("口癖：巡逻开始");
		expect(soulInput.value).toContain("示例：我刚刚绕桌面巡了一圈，一切安全。");
		expect(soulInput.value).toContain("偏好情绪：curious");
		expect(soulInput.value).toContain("动作倾向：开心时摇尾巴");
		expect(soulInput.value).toContain("回复长短：short");
		expect(memorySummaryInput.value).toBe("用户喜欢被叫队长。");

		identityInput.value = "一只喜欢巡逻的桌面狐狸。";
		soulInput.value = "轻快、警觉、偶尔吐槽\n把用户当作巡逻搭档";
		memorySummaryInput.value = "用户喜欢被叫队长。";
		identityInput.dispatchEvent(new Event("input", { bubbles: true }));
		soulInput.dispatchEvent(new Event("input", { bubbles: true }));
		memorySummaryInput.dispatchEvent(new Event("input", { bubbles: true }));

		await flushMicrotasks(12);
		const savedPreferences = readSandboxPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: {
				name: "夜巡狐",
				shortDescription: "一只喜欢巡逻的桌面狐狸。",
			},
			soul: { coreTraits: ["轻快、警觉、偶尔吐槽", "把用户当作巡逻搭档"] },
			memorySummary: "用户喜欢被叫队长。",
		});
		expect(savedPreferences.suiteLibrary.suites[0]?.aiPersona).toEqual(
			savedPreferences.aiPersona,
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
