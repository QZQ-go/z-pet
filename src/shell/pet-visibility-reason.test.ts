import { describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

import { tauriPetVisibilityReasonController } from "./pet-visibility-reason";

describe("tauriPetVisibilityReasonController", () => {
	it("normalizes native pet presence snapshots", async () => {
		invokeMock.mockResolvedValueOnce({
			activePresence: "chatDocked",
			visibilityReason: "hidden-by-user",
			mainWindowVisible: false,
			chatWindowOpen: true,
			chatPresenceFolded: true,
			nativeDesktopRendererVisible: true,
		});

		await expect(
			tauriPetVisibilityReasonController.readPresenceSnapshot(),
		).resolves.toEqual({
			activePresence: "chatDocked",
			visibilityReason: "hidden-by-user",
			mainWindowVisible: false,
			chatWindowOpen: true,
			chatPresenceFolded: true,
			nativeDesktopRendererVisible: true,
		});
		expect(invokeMock).toHaveBeenCalledWith("read_pet_presence_snapshot");
	});

	it("falls back to a desktop presence snapshot for malformed native payloads", async () => {
		invokeMock.mockResolvedValueOnce({
			activePresence: "main-window",
			visibilityReason: "surprise",
			mainWindowVisible: "no",
			chatWindowOpen: 1,
			chatPresenceFolded: "true",
		});

		await expect(
			tauriPetVisibilityReasonController.readPresenceSnapshot(),
		).resolves.toEqual({
			activePresence: "desktop",
			visibilityReason: "visible",
			mainWindowVisible: null,
			chatWindowOpen: false,
			chatPresenceFolded: false,
			nativeDesktopRendererVisible: false,
		});
	});
});
