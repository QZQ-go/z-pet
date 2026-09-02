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
	openPetSuitePackageArchiveWithResult,
} from "./pet-suite-package-open";

describe("pet-suite-package-open", () => {
	beforeEach(() => {
		invokeMock.mockReset();
		openMock.mockReset();
	});

	it("asks the user for one package file and reads archive bytes", async () => {
		openMock.mockResolvedValue("/Users/example/Downloads/棉花兔.zpet");
		invokeMock.mockResolvedValue([1, 2, 3]);

		await expect(openPetSuitePackageArchive({ now: () => 1714200000000 })).resolves.toEqual({
			path: "/Users/example/Downloads/棉花兔.zpet",
			bytes: new Uint8Array([1, 2, 3]),
			packageId: "imported-1714200000000-zpet",
			sourceKind: "zpet",
		});

		expect(openMock).toHaveBeenCalledWith({
			multiple: false,
			filters: [{ name: "z-pet package", extensions: ["zpet", "zip"] }],
		});
		expect(invokeMock).toHaveBeenCalledWith("read_suite_package_file", {
			path: "/Users/example/Downloads/棉花兔.zpet",
		});
	});

	it("returns an opened result with package metadata for a readable zip package", async () => {
		openMock.mockResolvedValue("/Users/example/Downloads/pet.zip");
		invokeMock.mockResolvedValue([1, 2, 3]);

		await expect(
			openPetSuitePackageArchiveWithResult({ now: () => 1714200000000 }),
		).resolves.toEqual({
			status: "opened",
			path: "/Users/example/Downloads/pet.zip",
			bytes: new Uint8Array([1, 2, 3]),
			packageId: "imported-1714200000000-pet",
			sourceKind: "zip",
		});
	});

	it("returns null without reading when the open dialog is cancelled", async () => {
		openMock.mockResolvedValue(null);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();
		await expect(openPetSuitePackageArchiveWithResult()).resolves.toEqual({
			status: "cancelled",
		});

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("returns null without reading when the dialog returns multiple paths", async () => {
		openMock.mockResolvedValue(["/Users/example/Downloads/a.zpet", "/Users/example/Downloads/b.zpet"]);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();

		expect(invokeMock).not.toHaveBeenCalled();
	});

	it("returns a failed result for empty package bytes while the legacy helper returns null", async () => {
		openMock.mockResolvedValue("/Users/example/Downloads/empty.zpet");
		invokeMock.mockResolvedValue([]);

		await expect(
			openPetSuitePackageArchiveWithResult({ now: () => 1714200000002 }),
		).resolves.toEqual({
			status: "failed",
			reason: "empty-archive",
			packageId: "imported-1714200000002-empty",
		});

		openMock.mockResolvedValue("/Users/example/Downloads/empty.zpet");
		invokeMock.mockResolvedValue([]);

		await expect(openPetSuitePackageArchive()).resolves.toBeNull();
	});

	it("returns a failed result when reading package bytes throws", async () => {
		openMock.mockResolvedValue("/Users/example/Downloads/broken.zpet");
		invokeMock.mockRejectedValue(new Error("read failed"));

		await expect(
			openPetSuitePackageArchiveWithResult({ now: () => 1714200000003 }),
		).resolves.toEqual({
			status: "failed",
			reason: "read-failed",
			packageId: "imported-1714200000003-broken",
		});
	});

	it("normalizes ArrayBuffer bytes returned by Tauri", async () => {
		openMock.mockResolvedValue("/Users/example/Downloads/pet.zpet");
		invokeMock.mockResolvedValue(new Uint8Array([4, 5, 6]).buffer);

		const result = await openPetSuitePackageArchive({ now: () => 1714200000001 });

		expect(result?.bytes).toEqual(new Uint8Array([4, 5, 6]));
	});

	it("creates safe imported package ids from timestamps and file names", () => {
		expect(createImportedSuitePackageId("/Users/example/Downloads/棉花兔.zpet", 1714200000000)).toBe(
			"imported-1714200000000-zpet",
		);
		expect(createImportedSuitePackageId("/tmp/Default Pet.zpet", 1714200000000)).toBe(
			"imported-1714200000000-default-pet",
		);
		expect(createImportedSuitePackageId("/tmp/Default Pet.zip", 1714200000000)).toBe(
			"imported-1714200000000-default-pet",
		);
	});
});
