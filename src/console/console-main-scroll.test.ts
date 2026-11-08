// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { syncConsoleMainScrolled } from "./console-main-scroll";

describe("console-main-scroll", () => {
	it("marks the main scroll domain only while it is scrolled", () => {
		const main = document.createElement("main");

		syncConsoleMainScrolled(main);
		expect(main.dataset.consoleMainScrolled).toBe("false");

		Object.defineProperty(main, "scrollTop", { configurable: true, writable: true, value: 24 });
		syncConsoleMainScrolled(main);
		expect(main.dataset.consoleMainScrolled).toBe("true");

		main.scrollTop = 0;
		syncConsoleMainScrolled(main);
		expect(main.dataset.consoleMainScrolled).toBe("false");
	});
});
