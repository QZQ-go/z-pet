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

import {
	createImportedSuitePackageId,
	openPetSuitePackageArchive,
} from "./pet-suite-package-open";

describe("pet-suite-package-open", () => {
	beforeEach(() => {
		invokeMock.mockReset();
		openMock.mockReset();
	});

	it("asks the user for one zpet package and reads archive bytes", async () => {
		openMock.mockResolvedValue("/Users/qzq/Downloads/棉花兔.zpet");
		invokeMock.mockResolvedValue([1, 2, 3]);

		await expect(openPetSuitePackageArchive({ now: () => 1714200000000 })).resolves.toEqual({
			path: "/Users/qzq/Downloads/棉花兔.zpet",
			bytes: new Uint8Array([1, 2, 3]),
			packageId: "imported-1714200000000-zpet",
		});

		expect(openMock).toHaveBeenCalledWith({
			multiple: false,
			filters: [{ name: "z-pet suite", extensions: ["zpet"] }],
		});
		expect(invokeMock).toHaveBeenCalledWith("read_suite_package_file", {
			path: "/Users/qzq/Downloads/棉花兔.zpet",
		});
	});

	it("returns null without reading when the open dialog is cancelled", async () => {
		openMock.mockResolvedValue(null);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("returns null without reading when the dialog returns multiple paths", async () => {
		openMock.mockResolvedValue(["/Users/qzq/Downloads/a.zpet", "/Users/qzq/Downloads/b.zpet"]);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("normalizes ArrayBuffer bytes returned by Tauri", async () => {
		openMock.mockResolvedValue("/Users/qzq/Downloads/pet.zpet");
		invokeMock.mockResolvedValue(new Uint8Array([4, 5, 6]).buffer);

		const result = await openPetSuitePackageArchive({ now: () => 1714200000001 });

		expect(result?.bytes).toEqual(new Uint8Array([4, 5, 6]));
	});

	it("creates safe imported package ids from timestamps and file names", () => {
		expect(createImportedSuitePackageId("/Users/qzq/Downloads/棉花兔.zpet", 1714200000000)).toBe(
			"imported-1714200000000-zpet",
		);
		expect(createImportedSuitePackageId("/tmp/Default Pet.zpet", 1714200000000)).toBe(
			"imported-1714200000000-default-pet",
		);
	});
});
