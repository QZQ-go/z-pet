// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiSettingsConfiguration } from "../ai/ai-settings-store";
import {
	groupAiConfigurations,
	renderAiConfigurationCard,
	renderAiConfigurationDeleteDialog,
	renderAiConfigurationOverviewDialog,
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

function renderCard(saved: AiSettingsConfiguration, configurations = [saved]): HTMLElement {
	const root = document.createElement("div");
	root.innerHTML = renderAiConfigurationCard({
		group: groupAiConfigurations(configurations).find((group) => group.key === saved.id)!,
		isTestingAiConnection: false,
		aiCredentialStore: createMemoryAiCredentialStore(),
		openMenuId: saved.id,
	});
	return root;
}

describe("AI service configuration cards", () => {
	it("renders auth status line and manual check action", () => {
		const root = renderCard(configuration("auth"));
		expect(root.querySelector("[data-ai-auth-status]")?.textContent).toContain("未检查认证");
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-auth-status]"))?.toBeTruthy();
	});

	it("exposes independent edit and delete actions outside the service menu", () => {
		const saved = configuration("personal");
		const root = renderCard(saved);
		const edit = root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")!;
		const remove = root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete]")!;
		expect(edit.textContent).toBe("编辑服务商");
		expect(remove.textContent).toBe("删除服务商");
		expect(edit.dataset.aiConfigurationEdit).toBe(saved.id);
		expect(remove.dataset.aiConfigurationDelete).toBe(saved.id);
		expect(edit.closest('[role="menu"]')).toBeNull();
		expect(remove.closest('[role="menu"]')).toBeNull();
		expect(remove.dataset.destructive).toBe("true");
		expect(root.querySelector('[role="menu"] [data-ai-configuration-overview]')).not.toBeNull();
	});

	it("distinguishes same-named accounts in cards and delete confirmation", () => {
		const saved = [configuration("personal", { serviceName: "共享名称" }), configuration("work", { serviceName: "共享名称" })];
		expect(groupAiConfigurations(saved).map((group) => [group.key, group.serviceName])).toEqual([
			["personal", "共享名称 · 账号 1"], ["work", "共享名称 · 账号 2"],
		]);
		expect(renderCard(saved[1], saved).querySelector("h3")?.textContent).toBe("共享名称 · 账号 2");
		const dialog = renderAiConfigurationDeleteDialog({ configurationId: saved[1].id, aiConfigurations: saved, aiCredentialStore: createMemoryAiCredentialStore() });
		expect(dialog).toContain("删除「共享名称 · 账号 2」");
	});

	it("counts disabled members but excludes discovery candidates", () => {
		const saved = configuration("mixed", { models: [
			{ id: "saved", displayName: "已启用", enabled: true, source: "manual" },
			{ id: "paused", displayName: "已停用", added: true, enabled: false, source: "manual" },
			{ id: "candidate", displayName: "候选", added: false, enabled: false, source: "remote" },
		] });
		const root = renderCard(saved);
		expect(root.querySelector(".pet-ai-config-card__model-heading span")?.textContent).toBe("2 个模型");
		expect(root.querySelector(".pet-ai-config-card__model-summary")?.textContent).toBe("已启用、已停用");
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-chat]")?.disabled).toBe(false);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.disabled).toBe(false);
	});

	it.each([false, true])("keeps empty services editable and disables direct or menu chat when a Key is required: %s", (requiresKey) => {
		const saved = configuration("empty", { modelId: "deleted-model", modelIds: [], models: [], authPolicy: requiresKey ? undefined : "none" });
		const root = renderCard(saved);
		expect(root.querySelector(".pet-ai-config-card__model-heading span")?.textContent).toBe("0 个模型");
		expect(root.querySelector(".pet-ai-config-card__model-summary")?.textContent).toBe("暂无模型");
		expect(root.textContent).not.toContain("deleted-model");
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-chat]")?.disabled).toBe(true);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.disabled).toBe(true);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-edit]")?.disabled).toBe(false);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-delete]")?.disabled).toBe(false);
		const overview = renderAiConfigurationOverviewDialog({ configurationId: saved.id, aiConfigurations: [saved], aiCredentialStore: createMemoryAiCredentialStore() });
		expect(overview).toContain("0 个模型");
		expect(overview).toContain("暂无模型");
		expect(overview).not.toContain("deleted-model");
	});

	it("disables chat and test when every added model is disabled", () => {
		const saved = configuration("paused", { modelIds: [], models: [{ id: "saved", displayName: "停用模型", added: true, enabled: false, source: "manual" }] });
		const root = renderCard(saved);
		expect(root.querySelector(".pet-ai-config-card__model-heading span")?.textContent).toBe("1 个模型");
		expect(root.querySelector(".pet-ai-config-card__model-summary")?.textContent).toBe("停用模型");
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-chat]")?.disabled).toBe(true);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.disabled).toBe(true);
		expect(root.querySelector<HTMLButtonElement>("[data-ai-configuration-test]")?.title).toBe("先启用模型后测试");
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
