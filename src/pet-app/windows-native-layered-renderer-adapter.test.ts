// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createWindowsNativeLayeredRendererAdapter } from "./windows-native-layered-renderer-adapter";
import type { PetWindowController } from "../shell/pet-window";

const {
	attachNativePetSurfaceSpikeMock,
	closeNativePetSurfaceSpikeMock,
	closeNativePetDcompSurfaceSpikeMock,
	shouldOwnHostVisibilityForNativePetSurfaceSpikeMock,
} = vi.hoisted(() => ({
	attachNativePetSurfaceSpikeMock: vi.fn(async () => ({
		supported: true,
		visible: true,
		frameCount: 1,
		width: 160,
		height: 220,
		x: 20,
		y: 30,
		currentFrameIndex: 0,
		rightClickCount: 0,
		lastError: null,
	})),
	closeNativePetSurfaceSpikeMock: vi.fn(async () => ({})),
	closeNativePetDcompSurfaceSpikeMock: vi.fn(async () => ({})),
	shouldOwnHostVisibilityForNativePetSurfaceSpikeMock: vi.fn(() => true),
}));

vi.mock("../shell/native-pet-surface-spike", () => ({
	attachNativePetSurfaceSpike: attachNativePetSurfaceSpikeMock,
	closeNativePetSurfaceSpike: closeNativePetSurfaceSpikeMock,
	closeNativePetDcompSurfaceSpike: closeNativePetDcompSurfaceSpikeMock,
	shouldOwnHostVisibilityForNativePetSurfaceSpike:
		shouldOwnHostVisibilityForNativePetSurfaceSpikeMock,
}));

describe("windows native layered renderer adapter", () => {
	it("wraps the current native surface spike helpers behind the renderer adapter contract", async () => {
		const adapter = createWindowsNativeLayeredRendererAdapter();
		const root = document.createElement("div");
		const windowController = {} as PetWindowController;

		expect(adapter.backend).toBe("windows-native-layered");
		expect(adapter.ownsHostVisibility).toBe(true);

		const snapshot = await adapter.attach({
			root,
			windowController,
			suppressHostWindow: false,
		});

		expect(attachNativePetSurfaceSpikeMock).toHaveBeenCalledWith({
			root,
			windowController,
			suppressHostWindow: false,
		});
		expect(snapshot).toEqual(expect.objectContaining({
			supported: true,
			visible: true,
			frameCount: 1,
		}));

		await adapter.close();

		expect(closeNativePetSurfaceSpikeMock).toHaveBeenCalledOnce();
		expect(closeNativePetDcompSurfaceSpikeMock).toHaveBeenCalledOnce();
	});
});
