import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, saveMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
	saveMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
	invoke: invokeMock,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
	save: saveMock,
}));

import { savePetSuitePackageArchive } from "./pet-suite-package-save";

describe("pet-suite-package-save", () => {
	beforeEach(() => {
		invokeMock.mockReset();
		saveMock.mockReset();
	});

	it("asks the user where to save the zpet package before writing archive bytes", async () => {
		saveMock.mockResolvedValue("/Users/example/Downloads/棉花兔.zpet");
		invokeMock.mockResolvedValue(undefined);
		const bytes = new Uint8Array([1, 2, 3]);

		await expect(savePetSuitePackageArchive(bytes, "棉花兔.zpet")).resolves.toBe(
			"/Users/example/Downloads/棉花兔.zpet",
		);

		expect(saveMock).toHaveBeenCalledWith({
			defaultPath: "棉花兔.zpet",
			filters: [{ name: "z-pet suite", extensions: ["zpet"] }],
		});
		expect(invokeMock).toHaveBeenCalledWith("write_suite_package_file", {
			path: "/Users/example/Downloads/棉花兔.zpet",
			bytes: [1, 2, 3],
		});
	});

	it("does not write bytes when the save dialog is cancelled", async () => {
		saveMock.mockResolvedValue(null);

		await expect(savePetSuitePackageArchive(new Uint8Array([1]), "pet.zpet")).resolves.toBeNull();

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it('preserves the structured native policy error when write access is denied', async () => {
		saveMock.mockResolvedValue('/tmp/pet.zpet');
		invokeMock.mockRejectedValue(JSON.stringify({ code: 'ipc-denied', stage: 'authorization', retryable: false, message: 'Denied window' }));
		await expect(savePetSuitePackageArchive(new Uint8Array([1]), 'pet.zpet')).rejects.toMatchObject({
			code: 'ipc-denied', stage: 'authorization', retryable: false, message: 'Denied window',
		});
	});
});
