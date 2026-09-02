// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

import { tauriPetVisibilityReasonController } from "./pet-visibility-reason";

describe("tauriPetVisibilityReasonController", () => {
	it("reads visibility reason via invoke", async () => {
		invokeMock.mockResolvedValue("visible");
		const reason = await tauriPetVisibilityReasonController.readReason();
		expect(reason).toBe("visible");
		expect(invokeMock).toHaveBeenCalledWith("read_pet_visibility_reason");
	});
});
