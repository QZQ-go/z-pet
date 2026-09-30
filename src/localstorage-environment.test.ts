// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

// Node >= 25 暴露的残缺 `localStorage` 全局会遮蔽 jsdom 的真实 Storage
// （修复见根目录 vitest.setup.ts）。这里守住 DOM 测试环境的 ambient localStorage 可用，
// 避免再出现难定位的 `storage.getItem is not a function`。
describe("vitest jsdom localStorage environment", () => {
	it("provides a functional ambient window.localStorage", () => {
		expect(typeof window.localStorage.getItem).toBe("function");
		expect(typeof window.localStorage.setItem).toBe("function");
		window.localStorage.setItem("zpet:env-probe", "ok");
		expect(window.localStorage.getItem("zpet:env-probe")).toBe("ok");
		window.localStorage.removeItem("zpet:env-probe");
	});
});
