import { describe, expect, it, vi } from "vitest";

import { createMemoryAiCredentialStore } from "../ai/ai-credential-store";
import type { AiTextStreamRequest, AiTextStreamRunner } from "../ai/ai-gateway";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import {
	createAiConversationTitleGenerator,
	createConversationTitlePrompt,
	sanitizeGeneratedConversationTitle,
} from "./conversation-title-generator";

describe("conversation title generator", () => {
	it.each(["openai", "openai-compatible"] as const)("keeps explicit %s Responses titles tool-free and credentials in the host", async (providerId) => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId, serviceName: "Responses title", modelId: "title-alias",
			apiFormat: "openai-responses", baseURL: "https://responses.example.test/v1",
			models: [{ id: "title-alias", enabled: true, source: "manual", apiFormat: "openai-responses", upstreamModelId: "exact/title-id" }],
		});
		aiSettingsStore.setTitleTaskModel({ configurationId: configuration.id, modelId: "title-alias" });
		const credentialStore = createMemoryAiCredentialStore({ [configuration.credentialRef]: "stored-title-secret" });
		const readKey = vi.spyOn(credentialStore, "getCredential");
		const requests: AiTextStreamRequest[] = [];
		const runTextStream: AiTextStreamRunner = async function* (request) { requests.push(request); yield "Responses 标题"; };
		runTextStream.usesNativeCredentialBoundary = true;
		const generator = createAiConversationTitleGenerator({ aiSettingsStore, credentialStore, runTextStream });
		await expect(generator({ sessionId: "session-responses", fallbackTitle: "标题", userMessage: { role: "user", text: "给这次聊天起名" } })).resolves.toMatchObject({ status: "generated", modelId: "exact/title-id" });
		expect(requests[0]).toMatchObject({ providerId, credentialRef: configuration.credentialRef, disablePetActionTools: true, model: { apiFormat: "openai-responses", upstreamModelId: "exact/title-id" } });
		expect(requests[0]).not.toHaveProperty("apiKey");
		expect(readKey).not.toHaveBeenCalled();
	});
	it("does not read an empty non-setting-window ref set as a missing credential on the native boundary", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", serviceName: "Title Tasks",
			modelId: "main-chat", apiFormat: "openai-responses", baseURL: "https://title.example.test/v1",
			models: [{ id: "main-chat", enabled: true, source: "manual" }],
		});
		aiSettingsStore.setTitleTaskModel({ configurationId: configuration.id, modelId: "main-chat" });
		// pet-chat / pet-quick-input / pet-story cannot enumerate credential refs
		// by window policy, so their local ref set stays empty.
		const requests: AiTextStreamRequest[] = [];
		const runTextStream: AiTextStreamRunner = async function* (request) { requests.push(request); yield "素材导入路线"; };
		runTextStream.usesNativeCredentialBoundary = true;
		const generator = createAiConversationTitleGenerator({
			aiSettingsStore,
			credentialStore: createMemoryAiCredentialStore(),
			runTextStream,
		});

		await expect(generator({
			sessionId: "session-1",
			fallbackTitle: "帮我规划素材导入",
			userMessage: { role: "user", text: "帮我规划素材导入" },
		})).resolves.toMatchObject({ status: "generated", title: "素材导入路线" });
		expect(requests).toHaveLength(1);
	});

	it("still fails a missing credential when the route has no native boundary", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible", servicePresetId: "custom-openai-compatible", serviceName: "Title Tasks",
			modelId: "main-chat", apiFormat: "openai-responses", baseURL: "https://title.example.test/v1",
			models: [{ id: "main-chat", enabled: true, source: "manual" }],
		});
		aiSettingsStore.setTitleTaskModel({ configurationId: configuration.id, modelId: "main-chat" });
		const requests: AiTextStreamRequest[] = [];
		const runTextStream: AiTextStreamRunner = async function* (request) { requests.push(request); yield "不该调用"; };
		const generator = createAiConversationTitleGenerator({
			aiSettingsStore,
			credentialStore: createMemoryAiCredentialStore(),
			runTextStream,
		});

		await expect(generator({
			sessionId: "session-1",
			fallbackTitle: "帮我规划素材导入",
			userMessage: { role: "user", text: "帮我规划素材导入" },
		})).resolves.toMatchObject({ status: "failed", errorCode: "missing-credential" });
		expect(requests).toHaveLength(0);
	});

	it("skips without a configured title task model and does not call the runner", async () => {
		const runTextStream = vi.fn(async function* () {
			yield "不该调用";
		});
		const generator = createAiConversationTitleGenerator({
			aiSettingsStore: createMemoryAiSettingsStore(),
			credentialStore: createMemoryAiCredentialStore(),
			runTextStream,
		});

		await expect(generator({
			sessionId: "session-1",
			fallbackTitle: "兜底标题",
			userMessage: { role: "user", text: "帮我规划素材导入" },
		})).resolves.toEqual({
			status: "skipped",
			reason: "not-configured",
		});
		expect(runTextStream).not.toHaveBeenCalled();
	});

	it("runs the configured title task route with low-sensitive prompt content", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			serviceName: "Title Tasks",
			modelId: "main-chat",
			apiFormat: "openai-chat-completions",
			baseURL: "https://title.example.test/v1",
			models: [
				{ id: "main-chat", enabled: true, source: "manual" },
				{
					id: "mini-title",
					enabled: true,
					source: "manual",
					apiFormat: "anthropic-messages",
					upstreamModelId: "provider/mini-title",
				},
			],
		});
		aiSettingsStore.setTitleTaskModel({
			configurationId: configuration.id,
			modelId: "mini-title",
		});
		const credentialRef = configuration.credentialRef;
		const requests: AiTextStreamRequest[] = [];
		const runTextStream = vi.fn(async function* (request: AiTextStreamRequest) {
			requests.push(request);
			yield "素材导入路线";
		});
		const generator = createAiConversationTitleGenerator({
			aiSettingsStore,
			credentialStore: createMemoryAiCredentialStore({
				[credentialRef]: "stored-title-key",
			}),
			runTextStream,
			createId: () => "title-1",
		});

		await expect(generator({
			sessionId: "session-1",
			fallbackTitle: "帮我规划素材导入路线",
			userMessage: {
				role: "user",
				text: "帮我规划素材导入路线",
				attachments: [
					{
						id: "attachment-1",
						sessionId: "session-1",
						messageId: "message-1",
						kind: "image",
						mediaType: "image/png",
						displayName: "local-sketch.png",
						sizeBytes: 1200,
						storageRef: "/Users/example/secret/local-sketch.png",
						dataUrl: "data:image/png;base64,SECRET",
						aiDataUrl: "data:image/png;base64,SECRET",
						createdAt: "2026-06-02T01:00:00.000Z",
					},
				],
			},
			assistantMessage: {
				role: "assistant",
				text: "可以从抠图、缩放和导出三个步骤整理。",
			},
		})).resolves.toEqual({
			status: "generated",
			title: "素材导入路线",
			modelId: "provider/mini-title",
		});

		expect(runTextStream).toHaveBeenCalledTimes(1);
		expect(requests[0]).toMatchObject({
			providerId: "openai-compatible",
			servicePresetId: "custom-openai-compatible",
			modelId: "mini-title",
			apiFormat: "openai-chat-completions",
			model: {
				apiFormat: "anthropic-messages",
				upstreamModelId: "provider/mini-title",
			},
			credentialRef,
			baseURL: "https://title.example.test/v1",
			disablePetActionTools: true,
		});
		// ZP-2026-0129 retirement: title turns cross the native boundary, so the
		// stored plaintext key never reaches the runner.
		expect(requests[0].apiKey).toBeUndefined();
		const promptJson = JSON.stringify(requests[0]?.messages);
		expect(promptJson).toContain("[图片: 1 张]");
		expect(promptJson).not.toContain("SECRET");
		expect(promptJson).not.toContain("/Users/example");
		expect(promptJson).not.toContain("local-sketch.png");
	});

	it("passes local service credential policy to title task runner", async () => {
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai-compatible",
			servicePresetId: "ollama",
			serviceName: "Ollama",
			modelId: "llama3.2",
			apiFormat: "openai-chat-completions",
			baseURL: "http://localhost:11434/v1",
		});
		aiSettingsStore.setTitleTaskModel({
			configurationId: configuration.id,
			modelId: "llama3.2",
		});
		const requests: AiTextStreamRequest[] = [];
		const runTextStream: AiTextStreamRunner = vi.fn(async function* (request: AiTextStreamRequest) {
			requests.push(request);
			yield "本地模型聊天";
		});
		runTextStream.usesNativeCredentialBoundary = true;
		const generator = createAiConversationTitleGenerator({
			aiSettingsStore,
			credentialStore: createMemoryAiCredentialStore(),
			runTextStream,
			createId: () => "title-1",
		});

		await expect(generator({
			sessionId: "session-1",
			fallbackTitle: "本地模型聊天",
			userMessage: { role: "user", text: "帮我总结这段本地模型聊天" },
		})).resolves.toEqual({
			status: "generated",
			title: "本地模型聊天",
			modelId: "llama3.2",
		});

		expect(requests[0]).toMatchObject({
			providerId: "openai-compatible",
			modelId: "llama3.2",
			apiFormat: "openai-chat-completions",
			credentialRef: configuration.credentialRef,
			credentialPolicy: "none",
			baseURL: "http://localhost:11434/v1",
			disablePetActionTools: true,
		});
		expect(requests[0]).not.toHaveProperty("apiKey");
	});

	it("sanitizes generated titles and rejects sensitive-looking output", () => {
		expect(sanitizeGeneratedConversationTitle("## “素材导入路线”\n")).toBe("素材导入路线");
		expect(sanitizeGeneratedConversationTitle("https://example.test/title")).toBeUndefined();
		expect(sanitizeGeneratedConversationTitle("/Users/example/Project/secret")).toBeUndefined();
		expect(sanitizeGeneratedConversationTitle("Authorization: Bearer secret")).toBeUndefined();
	});

	it("builds a prompt from text and image counts only", () => {
		const messages = createConversationTitlePrompt({
			sessionId: "session-1",
			fallbackTitle: "图片对话",
			userMessage: {
				role: "user",
				text: "请看看这张图片。",
				attachments: [
					{
						id: "attachment-1",
						sessionId: "session-1",
						messageId: "message-1",
						kind: "image",
						mediaType: "image/png",
						displayName: "screenshot.png",
						sizeBytes: 1000,
						storageRef: "chat/attachments/session-1/attachment-1.png",
						dataUrl: "data:image/png;base64,SECRET",
						createdAt: "2026-06-02T01:00:00.000Z",
					},
				],
			},
		});
		const prompt = JSON.stringify(messages);

		expect(prompt).toContain("[图片: 1 张]");
		expect(prompt).toContain("兜底标题: 图片对话");
		expect(prompt).not.toContain("data:image");
		expect(prompt).not.toContain("screenshot.png");
		expect(prompt).not.toContain("chat/attachments");
	});
});
