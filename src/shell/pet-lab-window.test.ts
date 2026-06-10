import { beforeEach, describe, expect, it, vi } from "vitest";

const { openPetConsoleWindowMock } = vi.hoisted(() => ({
	openPetConsoleWindowMock: vi.fn(async () => undefined),
}));

vi.mock("./pet-console-window", () => ({
	openPetConsoleWindow: openPetConsoleWindowMock,
}));

import { openPetLabWindow, PET_LAB_WINDOW_LABEL } from "./pet-lab-window";

describe("pet-lab-window", () => {
	beforeEach(() => {
		openPetConsoleWindowMock.mockClear();
	});

	it("routes the lab entry into the console lab section", async () => {
		await openPetLabWindow();

		expect(PET_LAB_WINDOW_LABEL).toBe("pet-console");
		expect(openPetConsoleWindowMock).toHaveBeenCalledTimes(1);
		expect(openPetConsoleWindowMock).toHaveBeenCalledWith({ section: "lab" });
	});
});
