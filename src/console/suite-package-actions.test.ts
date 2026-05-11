// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadSuitePackageArchive } from "./suite-package-actions";

describe("suite-package-actions", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("defers suite package blob cleanup until after the download click", async () => {
		vi.useFakeTimers();

		try {
			const objectUrl = "blob:zpet-export";
			const createObjectUrl = vi.fn(() => objectUrl);
			const revokeObjectUrl = vi.fn();
			const clickAnchor = vi
				.spyOn(HTMLAnchorElement.prototype, "click")
				.mockImplementation(() => undefined);
			const OriginalURL = URL;
			class MockURL extends OriginalURL {
				static createObjectURL = createObjectUrl;
				static revokeObjectURL = revokeObjectUrl;
			}

			vi.stubGlobal("URL", MockURL);

			downloadSuitePackageArchive(new Uint8Array([1, 2, 3]), "pet.zpet");

			expect(createObjectUrl).toHaveBeenCalledTimes(1);
			expect(clickAnchor).toHaveBeenCalledTimes(1);
			expect(revokeObjectUrl).not.toHaveBeenCalled();

			vi.runOnlyPendingTimers();

			expect(revokeObjectUrl).toHaveBeenCalledWith(objectUrl);
		} finally {
			vi.useRealTimers();
		}
	});
});
