import { describe, expect, test } from "vitest";

import {
	getEffectiveAiApiBaseURL,
	validateAiApiBaseURLInput,
} from "./ai-settings-render-utils";

describe("ai-settings-render-utils", () => {
	// ZP-2026-0087：保存/测试前的 API 地址校验与生效地址解析。
	test("validates API base URLs before save", () => {
		expect(validateAiApiBaseURLInput(undefined)).toBeNull();
		expect(validateAiApiBaseURLInput("   ")).toBeNull();
		expect(validateAiApiBaseURLInput("https://api.example.com/v1")).toBeNull();
		expect(validateAiApiBaseURLInput("http://localhost:8000/v1")).toBeNull();
		expect(validateAiApiBaseURLInput("api.example.com/v1")?.severity).toBe("error");
		expect(validateAiApiBaseURLInput("ftp://api.example.com/v1")?.severity).toBe("error");
		expect(validateAiApiBaseURLInput("file:///tmp/model")?.severity).toBe("error");
		expect(validateAiApiBaseURLInput("https://user:pass@api.example.com/v1")?.severity).toBe("error");
		expect(validateAiApiBaseURLInput("https://api.example.com/v1?api_key=secret")?.severity).toBe("error");
		expect(validateAiApiBaseURLInput("https://api.example.com/v1#responses")?.severity).toBe("error");
		expect(
			validateAiApiBaseURLInput("https://api.example.com/v1/chat/completions"),
		).toMatchObject({
			severity: "note",
			message: expect.stringContaining("自动去掉"),
		});
		expect(
			validateAiApiBaseURLInput("https://api.example.com/v1/"),
		).toMatchObject({ severity: "note" });
	});

	test("resolves the effective API address with the default fallback", () => {
		expect(getEffectiveAiApiBaseURL("https://a.example/v1", "https://b.example/v1"))
			.toBe("https://a.example/v1");
		expect(getEffectiveAiApiBaseURL("", "https://b.example/v1/"))
			.toBe("https://b.example/v1");
		expect(getEffectiveAiApiBaseURL(undefined, undefined)).toBeUndefined();
	});
});
