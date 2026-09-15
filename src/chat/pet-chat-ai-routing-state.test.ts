import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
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
	it("returns no runtime settings or models without an active connection", () => {
		const store = createMemoryAiSettingsStore();
		expect(resolveCurrentAiSettings(store)).toBeUndefined();
		expect(getModelSwitchOptions(store, store.getSnapshot())).toEqual([]);
		expect(resolveCurrentAiSettings(undefined)).toBeUndefined();
	});

	it("lists only enabled models from the active connection, preserving manual models", () => {
		const store = createMemoryAiSettingsStore();
		store.saveConfiguration({ providerId: 'openai', serviceName: 'Other account', modelId: 'other-account-model' });
		store.saveConfiguration({ providerId: 'openai', serviceName: 'Current account', modelId: 'custom-model', models: [
			{ id: 'custom-model', enabled: true, source: 'manual' },
			{ id: 'second-model', enabled: true, source: 'remote' },
			{ id: 'disabled-model', enabled: false, source: 'remote' },
		] });
		const settings = resolveCurrentAiSettings(store)!;
		expect(getModelSwitchOptions(store, settings)).toEqual(['custom-model', 'second-model']);
		store.deactivateConfiguration(store.getActiveConfigurationId()!);
		expect(resolveCurrentAiSettings(store)).toBeUndefined();
		expect(getModelSwitchOptions(store, settings)).toEqual([]);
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
