// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPetPreferences, PREFERENCES_KEY } from "../state/pet-preferences";
import { mountPetConsoleApp } from "./app";
import { createStorageStub, createTestAppearance } from "./test-helpers";

const { createPetConsoleToastControllerMock } = vi.hoisted(() => ({
	createPetConsoleToastControllerMock: vi.fn(() => ({
		show: vi.fn(() => "pet-console-toast-0"),
		dismiss: vi.fn(),
		clear: vi.fn(),
		destroy: vi.fn(),
	})),
}));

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
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("switches to the pet-traits page and saves compact persona inputs to suite persona", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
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
		expect(root.querySelector<HTMLElement>("[data-traits-read]")?.hidden).toBe(
			false,
		);
		expect(root.querySelector<HTMLElement>("[data-traits-form]")?.hidden).toBe(
			true,
		);
		root.querySelector<HTMLButtonElement>('[data-traits-mode-action="edit"]')?.click();
		expect(root.querySelector<HTMLElement>("[data-traits-read]")?.hidden).toBe(
			true,
		);
		expect(root.querySelector<HTMLElement>("[data-traits-form]")?.hidden).toBe(
			false,
		);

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

		nameInput.value = "阿桃";
		identityInput.value = "一只桃子味的桌面陪伴者。";
		soulInput.value = "温柔但会接梗\n喜欢深夜聊天\n边界：不假装读取本机文件";
		preferenceInput.value = "喜欢深夜聊天和夸夸。";

		nameInput.dispatchEvent(new Event("input", { bubbles: true }));
		identityInput.dispatchEvent(new Event("input", { bubbles: true }));
		soulInput.dispatchEvent(new Event("input", { bubbles: true }));
		preferenceInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(
			root.querySelector('[data-traits-display="name"]')?.textContent,
		).toContain("阿桃");
		expect(
			root.querySelector('[data-traits-display="identity"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-traits-display="preference"]'),
		).toBeNull();
		expect(
			root.querySelector('[data-traits-read-value="identityBrief"]')?.textContent,
		).toContain("一只桃子味的桌面陪伴者。");
		expect(
			root.querySelector('[data-traits-read-value="soulPrompt"]')?.textContent,
		).toContain("温柔但会接梗");

		const savedPreferences = loadPetPreferences(storage);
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
		mountPetConsoleApp(rerenderedRoot, {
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

	it("folds existing sectioned AI persona data into compact editable text", () => {
		const storage = createStorageStub();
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

		mountPetConsoleApp(root, {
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

		const savedPreferences = loadPetPreferences(storage);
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

	it("honors the requested pet-traits section from the url", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		window.history.replaceState(
			{},
			"",
			"http://localhost:3000/?view=console&section=traits",
		);

		mountPetConsoleApp(root, {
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
