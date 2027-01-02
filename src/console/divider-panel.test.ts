// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { mountPetConsoleApp } from "./app";
import { DEFAULT_PET_REST_CONFIG } from "../runtime/pet-runtime-contract";
import {
	createStorageStub,
	createTestAppearance,
	openDividerPanel,
} from "./test-helpers";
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

function mockDividerPreviewFrameRect(previewFrame: HTMLElement): void {
	previewFrame.getBoundingClientRect = () =>
		({
			x: 0,
			y: 100,
			left: 0,
			top: 100,
			right: 320,
			bottom: 300,
			width: 320,
			height: 200,
			toJSON: () => ({}),
		}) satisfies DOMRect;
}

async function mountConsoleWithDivider(
	root: HTMLElement,
	dividerPercent = 50,
): Promise<Storage> {
	const storage = createStorageStub();
	vi.stubGlobal("localStorage", storage);
	await seedSandboxPreferences(storage, {
		petScale: 1,
		restConfig: DEFAULT_PET_REST_CONFIG,
		appearanceSources: {},
		actionEditorActionGroupSettings: {},
		dividerPercent,
	});
	await mountPetConsoleApp(root, {
		appearance: createTestAppearance(),
		storage,
	});
	return storage;
}

describe("divider-panel", () => {
	afterEach(() => {
		// 窗口打开时会注册 window 级 Escape 处理（并 stopImmediatePropagation）：
		// 残留窗口会挡住后续用例的 Escape，先按 modal 自身的委托关闭。
		document
			.querySelectorAll<HTMLElement>("[data-divider-modal]")
			.forEach((modal) => {
				modal
					.querySelector<HTMLButtonElement>("[data-divider-cancel]")
					?.click();
			});
		document.body.innerHTML = "";
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		createPetConsoleToastControllerMock.mockClear();
		toastControllerShowMock.mockClear();
		window.history.replaceState({}, "", "http://localhost:3000/");
	});

	it("reaches divider calibration from the advanced settings row", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		await mountConsoleWithDivider(root, 35);

		root.querySelector<HTMLElement>('[data-console-nav="advanced"]')?.click();

		const workspace = root.querySelector<HTMLElement>("[data-divider-workspace]");
		const openAction = root.querySelector<HTMLButtonElement>("[data-divider-open]");

		expect(workspace?.textContent).toContain("桌宠交互");
		expect(workspace?.textContent).toContain("点击区域划分");
		expect(
			root.querySelector<HTMLElement>("[data-divider-summary]")?.textContent,
		).toBe("头部 35%，其余归身体");
		expect(openAction?.textContent).toBe("调整");
		expect(root.querySelector("[data-divider-handle]")).toBeNull();
		expect(root.querySelector("[data-console-panel='traits']")).toBeNull();

		openAction?.click();

		const dialog = root.querySelector<HTMLElement>("[role=dialog]");
		expect(dialog).not.toBeNull();
		expect(dialog?.getAttribute("aria-modal")).toBe("true");
		expect(root.querySelector("[data-console-panel='advanced']")).not.toBeNull();
		expect(
			root.querySelector<HTMLImageElement>(".pet-console-divider-preview__image")
				?.getAttribute("src"),
		).toContain("idle");
		expect(
			root.querySelector<HTMLElement>("[data-console-markup-host]")?.hasAttribute("inert"),
		).toBe(true);

		const dividerHandle = root.querySelector<HTMLElement>("[data-divider-handle]");
		expect(dividerHandle?.getAttribute("role")).toBe("slider");
		expect(dividerHandle?.getAttribute("aria-orientation")).toBe("vertical");
		expect(dividerHandle?.getAttribute("aria-valuenow")).toBe("35");
		expect(dividerHandle?.getAttribute("aria-valuetext")).toBe(
			"头部区域 35%，身体区域 65%",
		);
		expect(dividerHandle?.getAttribute("aria-describedby")).toBe(
			"pet-console-divider-hint",
		);
		expect(
			root.querySelector<HTMLElement>("#pet-console-divider-hint")?.textContent,
		).toContain("拖动横线可调整分界");
		expect(root.querySelector("#pet-console-divider-hint")?.textContent).toContain("交互蓝图中的绑定");
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("35");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")?.textContent,
		).toContain("35%");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")?.textContent,
		).toContain("65%");
		expect(root.textContent).not.toContain("Head pat");
		expect(document.activeElement).toBe(dialog);
	});

	it("updates touch bounce readouts on input, saves only on change, and resets both values together", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = await mountConsoleWithDivider(root, 35);
		root.querySelector<HTMLButtonElement>('[data-console-nav="advanced"]')!.click();

		const strength = root.querySelector<HTMLInputElement>("[data-touch-bounce-strength]")!;
		const duration = root.querySelector<HTMLInputElement>("[data-touch-bounce-duration]")!;
		const strengthValue = root.querySelector<HTMLOutputElement>("[data-touch-bounce-strength-value]")!;
		const durationValue = root.querySelector<HTMLOutputElement>("[data-touch-bounce-duration-value]")!;
		const reset = root.querySelector<HTMLButtonElement>("[data-touch-bounce-reset]")!;
		const before = readSandboxPreferences(storage);
		expect([strength.min, strength.max, strength.step, strengthValue.value]).toEqual(["25", "200", "5", "100%"]);
		expect([duration.min, duration.max, duration.step, durationValue.value]).toEqual(["140", "460", "10", "260 ms"]);

		strength.focus();
		strength.value = "200";
		strength.dispatchEvent(new Event("input", { bubbles: true }));
		expect(strengthValue.value).toBe("200%");
		expect(strength.getAttribute("aria-valuetext")).toBe("200%");
		expect(readSandboxPreferences(storage)).toEqual(before);
		strength.dispatchEvent(new Event("change", { bubbles: true }));
		await vi.waitFor(() => {
			expect(strength.disabled).toBe(false);
			expect(readSandboxPreferences(storage)).toEqual({ ...before, touchBounceStrengthPercent: 200 });
		});
		expect(document.activeElement).toBe(strength);

		duration.value = "140";
		duration.dispatchEvent(new Event("input", { bubbles: true }));
		duration.dispatchEvent(new Event("change", { bubbles: true }));
		const changed = { ...before, touchBounceStrengthPercent: 200, touchBounceDurationMs: 140 };
		await vi.waitFor(() => {
			expect(duration.disabled).toBe(false);
			expect(readSandboxPreferences(storage)).toEqual(changed);
		});

		const write = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new Error("disk full"); });
		strength.value = "25";
		strength.dispatchEvent(new Event("input", { bubbles: true }));
		strength.dispatchEvent(new Event("change", { bubbles: true }));
		await vi.waitFor(() => {
			expect(strengthValue.value).toBe("200%");
			expect(toastControllerShowMock).toHaveBeenCalledWith(expect.objectContaining({ title: "保存失败" }));
		});
		expect(readSandboxPreferences(storage)).toEqual(changed);
		write.mockRestore();

		reset.click();
		await vi.waitFor(() => {
			expect(strengthValue.value).toBe("100%");
			expect(durationValue.value).toBe("260 ms");
			expect(readSandboxPreferences(storage)).toEqual(before);
		});
	});

	it("keeps keyboard divider changes as a draft until users save", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = await mountConsoleWithDivider(root, 35);

		openDividerPanel(root);

		const dividerHandle = root.querySelector<HTMLElement>("[data-divider-handle]");

		if (!dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		dividerHandle.dispatchEvent(
			new KeyboardEvent("keydown", { bubbles: true, key: "PageUp" }),
		);
		for (let stepIndex = 0; stepIndex < 5; stepIndex += 1) {
			dividerHandle.dispatchEvent(
				new KeyboardEvent("keydown", { bubbles: true, key: "ArrowUp" }),
			);
		}

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(35);
		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("20");
		expect(dividerHandle.getAttribute("aria-valuenow")).toBe("20");
		expect(dividerHandle.getAttribute("aria-valuetext")).toBe(
			"头部区域 20%，身体区域 80%",
		);
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-head]")?.textContent,
		).toContain("20%");
		expect(
			root.querySelector<HTMLElement>("[data-divider-preview-body]")?.textContent,
		).toContain("80%");

		root.querySelector<HTMLButtonElement>("[data-divider-save]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(20);
		expect(root.querySelector("[data-divider-modal]")).toBeNull();
		expect(
			root.querySelector<HTMLElement>("[data-console-markup-host]")?.hasAttribute("inert"),
		).toBe(false);
		expect(
			root.querySelector<HTMLElement>("[data-divider-summary]")?.textContent,
		).toBe("头部 20%，其余归身体");
		expect(document.activeElement).toBe(
			root.querySelector("[data-divider-open]"),
		);
	});

	it("lets users drag the divider line and persist the draft on save", async () => {
		const root = document.createElement("div");
		const storage = await mountConsoleWithDivider(root, 35);

		openDividerPanel(root);

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>("[data-divider-handle]");

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected draggable divider preview controls to mount");
		}

		mockDividerPreviewFrameRect(previewFrame);

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, button: 0, clientY: 200 }),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", { bubbles: true, clientY: 170 }),
		);
		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(35);
		expect(dividerHandle.getAttribute("aria-valuenow")).toBe("35");

		root.querySelector<HTMLButtonElement>("[data-divider-save]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(35);
	});

	it("cancels divider draft changes and reopens with the persisted ratio", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = await mountConsoleWithDivider(root, 50);

		openDividerPanel(root);

		const dividerHandle = root.querySelector<HTMLElement>("[data-divider-handle]");

		if (!dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		dividerHandle.dispatchEvent(
			new KeyboardEvent("keydown", { bubbles: true, key: "PageUp" }),
		);

		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("40");

		root.querySelector<HTMLButtonElement>("[data-divider-cancel]")?.click();

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(50);
		expect(root.querySelector("[data-divider-modal]")).toBeNull();
		expect(
			root.querySelector<HTMLElement>("[data-console-markup-host]")?.hasAttribute("inert"),
		).toBe(false);
		expect(document.activeElement).toBe(
			root.querySelector("[data-divider-open]"),
		);

		openDividerPanel(root);

		expect(
			root
				.querySelector<HTMLElement>("[data-divider-preview]")
				?.style.getPropertyValue("--divider-percent"),
		).toBe("50");
		expect(
			root.querySelector<HTMLElement>("[data-divider-handle]")?.getAttribute(
				"aria-valuenow",
			),
		).toBe("50");
	});

	it("closes the calibration window with Escape and returns focus to the settings row", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		await mountConsoleWithDivider(root, 50);

		openDividerPanel(root);

		const dialog = root.querySelector<HTMLElement>("[role=dialog]");
		dialog?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);

		expect(root.querySelector("[data-divider-modal]")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector("[data-divider-open]"),
		);
	});

	it("shows a success toast when the divider ratio is committed with a new value", async () => {
		const root = document.createElement("div");
		const storage = await mountConsoleWithDivider(root, 50);

		openDividerPanel(root);

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>("[data-divider-handle]");

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected divider drag controls to mount");
		}

		mockDividerPreviewFrameRect(previewFrame);

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, button: 0, clientY: 200 }),
		);
		expect(dividerHandle.getAttribute("aria-grabbed")).toBe("true");
		window.dispatchEvent(
			new MouseEvent("mousemove", { bubbles: true, clientY: 170 }),
		);
		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
		expect(dividerHandle.getAttribute("aria-grabbed")).toBe("false");

		await flushMicrotasks(12);
		expect(readSandboxPreferences(storage).dividerPercent).toBe(50);
		root.querySelector<HTMLButtonElement>("[data-divider-save]")?.click();

		await flushMicrotasks(12);
		expect(toastControllerShowMock).toHaveBeenCalledWith({
			title: "分区比例已保存",
			message: "头部区域 35%",
			tone: "success",
		});
	});

	it("does not replace the active divider handle node while dragging", async () => {
		const root = document.createElement("div");
		await mountConsoleWithDivider(root, 50);

		openDividerPanel(root);

		const previewFrame = root.querySelector<HTMLElement>(
			"[data-divider-preview-frame]",
		);
		const dividerHandle = root.querySelector<HTMLElement>("[data-divider-handle]");

		if (!previewFrame || !dividerHandle) {
			throw new Error("Expected divider handle to mount");
		}

		mockDividerPreviewFrameRect(previewFrame);

		dividerHandle.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, button: 0, clientY: 200 }),
		);
		window.dispatchEvent(
			new MouseEvent("mousemove", { bubbles: true, clientY: 170 }),
		);

		expect(root.querySelector("[data-divider-handle]")).toBe(dividerHandle);
		expect(root.contains(dividerHandle)).toBe(true);

		window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
	});
});
