// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	getByLabelMock,
	showMock,
	setFocusMock,
	webviewWindowConstructorMock,
} = vi.hoisted(() => ({
	getByLabelMock: vi.fn(),
	showMock: vi.fn(async () => undefined),
	setFocusMock: vi.fn(async () => undefined),
	webviewWindowConstructorMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
	WebviewWindow: class MockWebviewWindow {
		static getByLabel = getByLabelMock;
		once = vi.fn();

		constructor(label: string, options: unknown) {
			webviewWindowConstructorMock(label, options);
		}
	},
}));

import { openPetLabWindow, PET_LAB_WINDOW_LABEL } from "./pet-lab-window";

describe("pet-lab-window", () => {
	beforeEach(() => {
		vi.resetAllMocks();
	});

	it("focuses an existing lab window when one is already open", async () => {
		getByLabelMock.mockResolvedValue({
			show: showMock,
			setFocus: setFocusMock,
		});

		await openPetLabWindow();

		expect(getByLabelMock).toHaveBeenCalledWith(PET_LAB_WINDOW_LABEL);
		expect(showMock).toHaveBeenCalledOnce();
		expect(setFocusMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock).not.toHaveBeenCalled();
	});

	it("creates the lab window when it does not exist yet", async () => {
		getByLabelMock.mockResolvedValue(null);
		Object.defineProperty(window.screen, "availWidth", {
			configurable: true,
			value: 1440,
		});
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 900,
		});

		await openPetLabWindow();

		expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock.mock.calls[0]?.[0]).toBe(
			PET_LAB_WINDOW_LABEL,
		);
		expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
			url: "http://localhost:3000/?view=lab",
			title: "z-pet 桌宠实验室",
			width: 1181,
			height: 774,
			minWidth: 960,
			minHeight: 640,
			center: true,
			decorations: true,
			titleBarStyle: "overlay",
			hiddenTitle: true,
			transparent: false,
			trafficLightPosition: expect.objectContaining({
				x: 16,
				y: 18,
			}),
		});
	});

	it("keeps the lab window inside the minimum size floor on smaller screens", async () => {
		getByLabelMock.mockResolvedValue(null);
		Object.defineProperty(window.screen, "availWidth", {
			configurable: true,
			value: 980,
		});
		Object.defineProperty(window.screen, "availHeight", {
			configurable: true,
			value: 700,
		});

		await openPetLabWindow();

		expect(webviewWindowConstructorMock).toHaveBeenCalledOnce();
		expect(webviewWindowConstructorMock.mock.calls[0]?.[1]).toMatchObject({
			width: 960,
			height: 640,
			minWidth: 960,
			minHeight: 640,
		});
	});
});
