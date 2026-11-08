import { describe, expect, it } from "vitest";
import { renderActionTemplateIcon } from "./action-template-icons";

describe("action template icons", () => {
	it("distinguishes builtin motion symbols and falls back safely for custom templates", () => {
		const breath = renderActionTemplateIcon("soft-breath");
		const thinking = renderActionTemplateIcon("thinking-tilt");
		const custom = renderActionTemplateIcon("user/custom-motion");

		expect(breath).toContain('class="console-action-templates__item-icon"');
		expect(breath).toContain('aria-hidden="true"');
		expect(breath).not.toBe(thinking);
		expect(custom).toBe(renderActionTemplateIcon("user/another-custom-motion"));
		expect(custom).toContain("<svg");
	});
});
