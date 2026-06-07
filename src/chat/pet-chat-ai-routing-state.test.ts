import { describe, expect, it, vi } from "vitest";
import type {
	AiSettingsConfiguration,
	AiSettingsSnapshot,
	AiSettingsStore,
} from "../ai/ai-settings-store";
import {
	getActiveConnectionModel,
	getModelSwitchOptions,
	getRouteVisionCapabilityFromSettings,
	resolveCurrentAiSettings,
} from "./pet-chat-ai-routing-state";

function createSettingsStore(input: {
	snapshot: AiSettingsSnapshot;
	configurations?: AiSettingsConfiguration[];
	activeConfigurationId?: string | null;
}): AiSettingsStore {
	return {
		getSnapshot: () => input.snapshot,
		setSnapshot: vi.fn(),
		getConfigurations: () => input.configurations ?? [],
		getActiveConfigurationId: () => input.activeConfigurationId ?? null,
		getTitleTaskModel: () => null,
		setTitleTaskModel: vi.fn(),
		saveConfiguration: vi.fn(),
		activateConfiguration: vi.fn(),
		deactivateConfiguration: vi.fn(),
		deleteConfiguration: vi.fn(),
	};
}

describe("pet-chat-ai-routing-state", () => {
	it("resolves the current settings snapshot", () => {
		const snapshot: AiSettingsSnapshot = {
			providerId: "openai",
			modelId: "gpt-4.1-mini",
		};
		const store = createSettingsStore({ snapshot });

		expect(resolveCurrentAiSettings(store)).toBe(snapshot);
		expect(resolveCurrentAiSettings(undefined)).toBeUndefined();
	});

	it("dedupes model switch options from current, saved, and recommended models", () => {
		const snapshot: AiSettingsSnapshot = {
			providerId: "openai",
			modelId: "gpt-4.1-mini",
		};
		const store = createSettingsStore({
			snapshot,
			configurations: [
				{
					id: "config-1",
					providerId: "openai",
					modelId: "gpt-4.1-mini",
					credentialRef: "ai-connection:openai-default",
					modelIds: ["gpt-4.1-mini"],
					models: [],
				},
				{
					id: "config-2",
					providerId: "openai",
					modelId: "custom-model",
					credentialRef: "ai-connection:openai-custom",
					modelIds: ["custom-model"],
					models: [],
				},
			],
		});

		const options = getModelSwitchOptions(store, snapshot);

		expect(options[0]).toBe("gpt-4.1-mini");
		expect(options).toContain("custom-model");
		expect(options.filter((modelId) => modelId === "gpt-4.1-mini")).toHaveLength(1);
	});

	it("uses the active connection model for vision capability", () => {
		const snapshot: AiSettingsSnapshot = {
			providerId: "openai-compatible",
			modelId: "custom-vision-model",
			apiFormat: "openai-chat-completions",
		};
		const store = createSettingsStore({
			snapshot,
			activeConfigurationId: "config-1",
			configurations: [
				{
					id: "config-1",
					providerId: "openai-compatible",
					modelId: "custom-vision-model",
					apiFormat: "openai-chat-completions",
					credentialRef: "ai-connection:openai-default",
					modelIds: ["custom-vision-model"],
					models: [
						{
							id: "custom-vision-model",
							enabled: true,
							source: "manual",
							supportsVision: true,
						},
					],
				},
			],
		});

		expect(getActiveConnectionModel(store, snapshot)?.supportsVision).toBe(true);
		expect(getRouteVisionCapabilityFromSettings(store, snapshot)).toBe(true);
		expect(getRouteVisionCapabilityFromSettings(undefined, undefined)).toBe(false);
	});
});
