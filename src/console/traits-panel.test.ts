// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPetPreferences } from "../state/pet-preferences";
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

vi.mock("../pet-console-toast", () => ({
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

	it("switches to the pet-traits page and saves trait inputs to suite persona", () => {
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

		const nameInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="name"]',
		);
		const gentleInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="gentle"]',
		);
		const sharpInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="sharp"]',
		);
		const humorInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="humor"]',
		);
		const talkativeInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="talkative"]',
		);
		const preferenceInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="memorySummary"]',
		);

		if (
			!nameInput ||
			!gentleInput ||
			!sharpInput ||
			!humorInput ||
			!talkativeInput ||
			!preferenceInput
		) {
			throw new Error("Expected pet traits controls to mount");
		}

		nameInput.value = "阿桃";
		gentleInput.value = "82";
		sharpInput.value = "18";
		humorInput.value = "73";
		talkativeInput.value = "91";
		preferenceInput.value = "喜欢深夜聊天和夸夸。";

		nameInput.dispatchEvent(new Event("input", { bubbles: true }));
		gentleInput.dispatchEvent(new Event("input", { bubbles: true }));
		sharpInput.dispatchEvent(new Event("input", { bubbles: true }));
		humorInput.dispatchEvent(new Event("input", { bubbles: true }));
		talkativeInput.dispatchEvent(new Event("input", { bubbles: true }));
		preferenceInput.dispatchEvent(new Event("input", { bubbles: true }));

		expect(
			root.querySelector('[data-traits-display="name"]')?.textContent,
		).toContain("阿桃");
		expect(
			root.querySelector('[data-traits-output="gentle"]')?.textContent?.trim(),
		).toBe("82");
		expect(
			root.querySelector('[data-traits-output="sharp"]')?.textContent?.trim(),
		).toBe("18");
		expect(
			root.querySelector('[data-traits-output="humor"]')?.textContent?.trim(),
		).toBe("73");
		expect(
			root
				.querySelector('[data-traits-output="talkative"]')
				?.textContent?.trim(),
		).toBe("91");
		expect(
			root.querySelector('[data-traits-display="preference"]')?.textContent,
		).toContain("喜欢深夜聊天和夸夸。");

		const savedPreferences = loadPetPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: { name: "阿桃" },
			soul: { coreTraits: ["温柔 82", "毒舌 18", "幽默 73", "话痨 91"] },
			speechStyle: { tone: "话痨 91 · 温柔 82" },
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

	it("renders and saves sectioned AI persona fields in the traits panel", () => {
		const root = document.createElement("div");
		const storage = createStorageStub();

		mountPetConsoleApp(root, {
			appearance: createTestAppearance(),
			storage,
		});

		openTraitsPanel(root);

		const speciesInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="species"]',
		);
		const roleInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="role"]',
		);
		const shortDescriptionInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="shortDescription"]',
		);
		const relationshipInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="relationshipToUser"]',
		);
		const boundariesInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="boundaries"]',
		);
		const speechToneInput = root.querySelector<HTMLInputElement>(
			'[data-traits-setting="speechTone"]',
		);
		const catchphrasesInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="catchphrases"]',
		);
		const exampleLinesInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="exampleLines"]',
		);
		const memorySummaryInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="memorySummary"]',
		);
		const preferredEmotionsInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="preferredEmotions"]',
		);
		const actionBiasesInput = root.querySelector<HTMLTextAreaElement>(
			'[data-traits-setting="actionBiases"]',
		);
		const responseLengthSelect = root.querySelector<HTMLSelectElement>(
			'[data-traits-setting="responseLength"]',
		);

		if (
			!speciesInput ||
			!roleInput ||
			!shortDescriptionInput ||
			!relationshipInput ||
			!boundariesInput ||
			!speechToneInput ||
			!catchphrasesInput ||
			!exampleLinesInput ||
			!memorySummaryInput ||
			!preferredEmotionsInput ||
			!actionBiasesInput ||
			!responseLengthSelect
		) {
			throw new Error("Expected sectioned persona fields to mount");
		}

		speciesInput.value = "狐狸";
		roleInput.value = "夜间巡逻员";
		shortDescriptionInput.value = "总是在夜里守着桌面的机灵小狐狸。";
		relationshipInput.value = "把用户当作一起巡逻的搭档。";
		boundariesInput.value = "不假装能读取本机文件\n不替用户做危险决定";
		speechToneInput.value = "轻快、警觉、偶尔吐槽";
		catchphrasesInput.value = "巡逻开始\n尾巴雷达启动";
		exampleLinesInput.value = "我刚刚绕桌面巡了一圈，一切安全。\n要不要休息一下？";
		memorySummaryInput.value = "用户喜欢被叫队长。";
		preferredEmotionsInput.value = "curious\nhappy";
		actionBiasesInput.value = "巡逻时更常看向屏幕\n开心时摇尾巴";
		responseLengthSelect.value = "short";

		for (const control of [
			speciesInput,
			roleInput,
			shortDescriptionInput,
			relationshipInput,
			boundariesInput,
			speechToneInput,
			catchphrasesInput,
			exampleLinesInput,
			memorySummaryInput,
			preferredEmotionsInput,
			actionBiasesInput,
			responseLengthSelect,
		]) {
			control.dispatchEvent(new Event("input", { bubbles: true }));
		}

		const savedPreferences = loadPetPreferences(storage);
		expect(savedPreferences.aiPersona).toMatchObject({
			identity: {
				species: "狐狸",
				role: "夜间巡逻员",
				shortDescription: "总是在夜里守着桌面的机灵小狐狸。",
			},
			soul: {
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
