// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { mountPetLabApp } from "./app";

describe("pet lab app", () => {
	it("renders the desktop pet lab creation shell", () => {
		const root = document.createElement("div");

		mountPetLabApp(root);

		expect(root.querySelector(".pet-lab-shell")).not.toBeNull();
		expect(
			root.querySelector(".pet-lab-shell > .pet-shell-titlebar-drag-region")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(
			root.querySelector(".pet-lab-sidebar__intro")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(root.textContent).toContain("桌宠实验室");
		expect(root.textContent).toContain("生成新的桌宠草稿");
		expect(root.textContent).toContain("安装为套组");
		expect(root.querySelector('[data-lab-step="concept"]')).not.toBeNull();
		expect(root.querySelectorAll(".pet-lab-slot")).toHaveLength(15);
	});
});
