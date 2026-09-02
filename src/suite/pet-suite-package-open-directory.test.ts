import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, openMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
	openMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
	open: openMock,
}));

import { openPetSuitePackageDirectoryWithResult } from "./pet-suite-package-open-directory";

describe("pet-suite-package-open-directory", () => {
	beforeEach(() => {
		invokeMock.mockReset();
		openMock.mockReset();
	});

	it("asks the user for one package directory and reads source entries", async () => {
		openMock.mockResolvedValue("/Users/example/Packages/my-pet");
		invokeMock.mockResolvedValue([
			{ path: "manifest.json", bytes: [1, 2, 3] },
			{ path: "assets/idle.webp", bytes: new Uint8Array([4, 5, 6]).buffer },
		]);

		await expect(
			openPetSuitePackageDirectoryWithResult({ now: () => 1714200000000 }),
		).resolves.toEqual({
			status: "opened",
			path: "/Users/example/Packages/my-pet",
			packageId: "imported-1714200000000-my-pet",
			entries: {
				"manifest.json": new Uint8Array([1, 2, 3]),
				"assets/idle.webp": new Uint8Array([4, 5, 6]),
			},
		});

		expect(openMock).toHaveBeenCalledWith({
			multiple: false,
			directory: true,
		});
		expect(invokeMock).toHaveBeenCalledWith("read_suite_package_directory", {
			path: "/Users/example/Packages/my-pet",
		});
	});

	it("returns cancelled without reading when the directory dialog is cancelled", async () => {
		openMock.mockResolvedValue(null);

		await expect(openPetSuitePackageDirectoryWithResult()).resolves.toEqual({
			status: "cancelled",
		});
		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("returns failed when directory reading throws or returns no entries", async () => {
		openMock.mockResolvedValue("/Users/example/Packages/broken");
		invokeMock.mockRejectedValue(new Error("read failed"));

		await expect(
			openPetSuitePackageDirectoryWithResult({ now: () => 1714200000001 }),
		).resolves.toEqual({
			status: "failed",
			reason: "read-failed",
			packageId: "imported-1714200000001-broken",
		});

		openMock.mockResolvedValue("/Users/example/Packages/empty");
		invokeMock.mockResolvedValue([]);

		await expect(
			openPetSuitePackageDirectoryWithResult({ now: () => 1714200000002 }),
		).resolves.toEqual({
			status: "failed",
			reason: "empty-directory",
			packageId: "imported-1714200000002-empty",
		});
	});
});
