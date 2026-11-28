// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";
import {
	groupAiConfigurations,
	renderAiConfigurationCard,
	renderAiConfigurationDeleteDialog,
} from "./ai-settings-configuration-card";

function configuration(id: string, overrides: Partial<AiSettingsConfiguration> = {}): AiSettingsConfiguration {
	return {
		id,
		credentialRef: `ai-connection:${id}`,
		providerId: "openai-compatible",
		servicePresetId: "custom-openai-compatible",
		serviceName: id,
		authPolicy: "none",
		modelId: "saved",
		modelIds: ["saved"],
		models: [{ id: "saved", enabled: true, source: "manual" }],
		testRevision: 0,
		...overrides,
	};
}

/** ZP-2026-0182：每个服务商配置渲染为独立一行，凭据存在性决定是否出现缺 Key 提示。 */
function renderRows(configurations: AiSettingsConfiguration[], credentials: Record<string, string> = {}): HTMLElement {
	const root = document.createElement("div");
	const aiCredentialStore = createMemoryAiCredentialStore(credentials);
	root.innerHTML = groupAiConfigurations(configurations)
		.map((group) => renderAiConfigurationCard({ group, aiCredentialStore }))
		.join("");
	return root;
}

/** 认证策略为必填（预设默认），未保存任何 Key。 */
function keyRequired(id: string, overrides: Partial<AiSettingsConfiguration> = {}): AiSettingsConfiguration {
	return configuration(id, { authPolicy: undefined, ...overrides });
}

describe("AI service configuration rows", () => {
	it("renders one compact row per configuration with only edit and delete actions", () => {
		const root = renderRows([configuration("personal"), configuration("work")]);
		const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-configuration-card]"));
		expect(rows.map((row) => row.dataset.aiConfigurationCard)).toEqual(["personal", "work"]);
		expect(rows.map((row) => row.querySelector("h3")?.textContent)).toEqual(["personal", "work"]);

		const [personal] = rows;
		const actions = Array.from(personal!.querySelectorAll<HTMLButtonElement>("button"));
		expect(actions.map((button) => button.textContent)).toEqual(["编辑", "删除服务商"]);
		expect(actions[0]!.dataset.aiConfigurationEdit).toBe("personal");
		expect(actions[0]!.getAttribute("aria-label")).toBe("编辑服务商 personal");
		expect(actions[1]!.dataset.aiConfigurationDelete).toBe("personal");
		expect(actions[1]!.dataset.destructive).toBe("true");

		// 服务商级聊天、测试、认证检查、概览菜单、管理模型链接与更多菜单均已下线。
		for (const selector of [
			"[data-ai-configuration-chat]",
			"[data-ai-configuration-repair]",
			"[data-ai-configuration-test]",
			"[data-ai-configuration-auth-status]",
			"[data-ai-auth-status]",
			"[data-ai-configuration-overview]",
			"[data-ai-configuration-menu-trigger]",
			"[data-ai-configuration-menu]",
			"[data-ai-configuration-add-model]",
			"[data-ai-connection-test-status]",
			"[data-ai-connection-repair-hint]",
			'[role="menu"]',
		]) {
			expect(root.querySelector(selector), selector).toBeNull();
		}
	});

	it("distinguishes same-named accounts in rows and delete confirmation", () => {
		const saved = [configuration("personal", { serviceName: "共享名称" }), configuration("work", { serviceName: "共享名称" })];
		expect(groupAiConfigurations(saved).map((group) => [group.key, group.serviceName])).toEqual([
			["personal", "共享名称 · 账号 1"], ["work", "共享名称 · 账号 2"],
		]);
		expect(renderRows(saved).querySelectorAll("h3")[1]?.textContent).toBe("共享名称 · 账号 2");
		const dialog = renderAiConfigurationDeleteDialog({ configurationId: saved[1]!.id, aiConfigurations: saved, aiCredentialStore: createMemoryAiCredentialStore() });
		expect(dialog).toContain("删除「共享名称 · 账号 2」");
	});

	it("counts disabled members but excludes discovery candidates and does not list models", () => {
		const saved = configuration("mixed", { models: [
			{ id: "saved", displayName: "已启用", enabled: true, source: "manual" },
			{ id: "paused", displayName: "已停用", added: true, enabled: false, source: "manual" },
			{ id: "candidate", displayName: "候选", added: false, enabled: false, source: "remote" },
		] });
		const row = renderRows([saved]).querySelector<HTMLElement>("[data-ai-configuration-card]")!;
		expect(row.querySelector("[data-ai-configuration-model-count]")?.textContent).toBe("2 个模型");
		// 模型池仍是逐模型查看的唯一设置表面，服务商行不展开模型。
		expect(row.textContent).not.toContain("已启用");
		expect(row.textContent).not.toContain("已停用");
		expect(row.textContent).not.toContain("候选");
	});

	it("keeps empty services editable and deletable", () => {
		const saved = configuration("empty", { modelId: "deleted-model", modelIds: [], models: [] });
		const row = renderRows([saved]).querySelector<HTMLElement>("[data-ai-configuration-card]")!;
		expect(row.querySelector("[data-ai-configuration-model-count]")?.textContent).toBe("0 个模型");
		expect(row.textContent).not.toContain("deleted-model");
		expect(row.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.disabled).toBe(false);
		expect(row.querySelector<HTMLButtonElement>("[data-ai-configuration-delete]")?.disabled).toBe(false);
	});

	it("flags a missing required API Key and stays silent once it is saved", () => {
		const saved = keyRequired("required");
		const missing = renderRows([saved]).querySelector<HTMLElement>("[data-ai-configuration-card]")!;
		expect(missing.querySelector("[data-ai-configuration-key-hint]")?.textContent).toBe("待填写 API Key");
		expect(missing.querySelector("[data-ai-configuration-key-hint]")?.hasAttribute("data-ai-credential-missing")).toBe(true);

		const configured = renderRows([saved], { [saved.credentialRef]: "private-secret" });
		expect(configured.querySelector("[data-ai-configuration-key-hint]")).toBeNull();
		// 已保存的 Key 不进入行内文案或属性。
		expect(configured.textContent).not.toContain("private-secret");
		expect(configured.innerHTML).not.toContain("private-secret");
	});

	it.each([
		["无需 Key 的自定义服务", configuration("no-auth", { authPolicy: "none" })],
		["Key 可选的自定义服务", configuration("optional", { authPolicy: "optional" })],
		["沿用服务商旧版共享 Key 的账号", keyRequired("legacy")],
	])("shows no missing Key hint for %s", (_label, saved) => {
		// 旧版共享 Key 存在 provider 级引用上，账号本身没有独立 Key。
		const credentials = saved.id === "legacy" ? { [saved.providerId]: "legacy-shared-key" } : {};
		const row = renderRows([saved], credentials).querySelector<HTMLElement>("[data-ai-configuration-card]")!;
		expect(row.querySelector("[data-ai-configuration-key-hint]")).toBeNull();
		expect(row.textContent).not.toContain("待填写");
		expect(row.textContent).not.toContain("密钥");
	});

	it("keeps model test results off the service row", () => {
		const saved = keyRequired("tested", {
			modelTests: [{ modelId: "saved", testedAt: "2026-09-27T08:00:00.000Z", ok: false, errorKind: "invalid-credential" }],
		});
		const row = renderRows([saved], { [saved.credentialRef]: "stored-key" }).querySelector<HTMLElement>("[data-ai-configuration-card]")!;
		// 测试状态只在模型池的对应模型行呈现。
		for (const label of ["最近测试失败", "已验证", "未验证", "已保存", "密钥已保存"]) {
			expect(row.textContent, label).not.toContain(label);
		}
		expect(row.querySelector("[role='status']")).toBeNull();
	});

	it("describes deleted model members and scopes Key cleanup without exposing secrets", async () => {
		const saved = configuration("target", { models: [
			{ id: "saved", displayName: "<b>模型一</b>", added: true, enabled: true, source: "manual" },
			{ id: "paused", displayName: "模型二", added: true, enabled: false, source: "manual" },
			{ id: "candidate", displayName: "候选", added: false, enabled: false, source: "remote" },
		] });
		const credentials = createMemoryAiCredentialStore();
		await credentials.setCredential(saved.credentialRef, "private-secret");
		const root = document.createElement("div");
		root.innerHTML = renderAiConfigurationDeleteDialog({ configurationId: saved.id, aiConfigurations: [saved, configuration("other")], aiCredentialStore: credentials });
		expect(root.querySelector("[data-ai-configuration-delete-models]")?.textContent).toContain("2 个模型：<b>模型一</b>、模型二");
		expect(root.querySelector("b")).toBeNull();
		expect(root.textContent).not.toContain("候选");
		expect(root.textContent).not.toContain("private-secret");
		expect(root.querySelector<HTMLInputElement>("[data-ai-configuration-delete-credential]")?.checked).toBe(true);
		expect(root.textContent).toContain("仅此账号的独立 Key");
		expect(root.textContent).toContain("最后一个同服务商账号删除时");
		root.innerHTML = renderAiConfigurationDeleteDialog({ configurationId: saved.id, aiConfigurations: [saved], aiCredentialStore: credentials });
		expect(root.textContent).toContain("含该服务商的旧版共享 Key");
		expect(root.textContent).toContain("这是该服务商的最后一个账号");
	});
});
