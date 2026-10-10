import { describe, expect, it } from "vitest";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { getAiCredentialPolicyForSettings } from "../ai/ai-service-preset-catalog";
import { createAiSettingsConnectionTestSnapshot } from "./ai-settings-connection-test-actions";

describe("createAiSettingsConnectionTestSnapshot", () => {
	it("retains explicit no-key authentication for model tests and isolates metadata from the saved connection", () => {
		const store = createMemoryAiSettingsStore();
		const configuration = store.saveConfiguration({
			providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", authPolicy: "none",
			modelId: "primary", modelIds: ["primary", "secondary"], baseURL: "http://127.0.0.1:11434/v1",
			models: [{ id: "primary", enabled: true, source: "manual" }, { id: "secondary", enabled: true, source: "manual", apiFormat: "openai-chat-completions" }],
		});
		const snapshot = createAiSettingsConnectionTestSnapshot(configuration, "secondary");
		expect(snapshot.modelId).toBe("secondary");
		expect(getAiCredentialPolicyForSettings(snapshot)).toBe("none");
		expect(snapshot.credentialRef).toBe(configuration.credentialRef);
		snapshot.models![1].apiFormat = "anthropic-messages";
		expect(configuration.models[1].apiFormat).toBe("openai-chat-completions");
		expect(store.getConfigurations()[0].modelId).toBe("primary");
	});
});
