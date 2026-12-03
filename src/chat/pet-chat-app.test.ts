// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createDefaultPetAppearanceConfig } from "../asset-store/pet-appearance";
import { loadPetPreferences } from "../state/pet-preferences";
import type { ChatAttachmentStorageDriver, ChatAttachmentWriteInput } from "./chat-attachment-storage";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import type { ConversationStore, MessageSearchResult } from "./conversation-store";
import type { ConversationTitleGenerator } from "./conversation-title-generator";
import { createAiChatTraceStore } from "./pet-chat-observability";
import { mountPetChatApp, type PetChatResponder, type PetChatResponderInput } from "./pet-chat-app";
import type { AssistantClient } from "../assistant/assistant-client";
import { createMemoryPetChatHistoryStore } from "./pet-chat-history-store";
import { PET_CHAT_COMPANION_STAGE_READY_EVENT, PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT } from "../shell/pet-chat-handoff";
import { createTrackedMountRegistry } from "../test-mount-registry";

function createTestAppearance() {
	return createDefaultPetAppearanceConfig({
		idle: "/pet-idle.webp",
		working: "/pet-working.webp",
		"free-activity": "/pet-rest-phone.webp",
		"feedback-head-pat": "/pet-feedback-head-pat.webp",
		"feedback-shy": "/pet-feedback-shy.webp",
		"feedback-phone-call": "/pet-feedback-phone-call.webp",
		"feedback-thinking": "/pet-feedback-thinking.webp",
		expression: "/pet-expression.webp",
		"expression-singing": "/pet-expression-singing.webp",
		"expression-crying": "/pet-expression-crying.webp",
		"expression-angry": "/pet-expression-angry.webp",
		"expression-happy": "/pet-expression-happy.webp",
		"expression-sleepy": "/pet-expression-sleepy.webp",
		"expression-smug": "/pet-expression-smug.webp",
		"expression-confused": "/pet-expression-confused.webp",
	});
}

async function* streamEvents(
	events: readonly AiChatEvent[],
): AsyncIterable<AiChatEvent> {
	for (const event of events) {
		yield event;
	}
}

class MockFileReader {
	result: string | ArrayBuffer | null = null;
	error: DOMException | null = null;
	private listeners = new Map<string, Array<() => void>>();

	addEventListener(type: string, listener: () => void): void {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}

	readAsDataURL(file: File): void {
		this.result = `data:${file.type};base64,${btoa(file.name)}`;
		this.listeners.get("load")?.forEach((listener) => listener());
	}
}

class MockImage {
	naturalWidth = 640;
	naturalHeight = 480;
	width = 640;
	height = 480;
	private listeners = new Map<string, Array<() => void>>();

	addEventListener(type: string, listener: () => void): void {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}

	set src(_value: string) {
		this.listeners.get("load")?.forEach((listener) => listener());
	}
}

function setInputFiles(input: HTMLInputElement, files: readonly File[]): void {
	Object.defineProperty(input, "files", {
		value: files,
		configurable: true,
	});
}

async function selectChatAttachment(root: HTMLElement, files: readonly File[]): Promise<void> {
	const input = root.querySelector<HTMLInputElement>("[data-chat-attachment-input]");
	if (!input) {
		throw new Error("Expected chat attachment input to mount");
	}

	setInputFiles(input, files);
	input.dispatchEvent(new Event("change", { bubbles: true }));
	await vi.waitFor(() => {
		expect(root.querySelector("[data-chat-attachment-drafts], [data-chat-attachment-notice]")).not.toBeNull();
	});
}

function currentSessionId(root: HTMLElement): string {
	const id = root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId;
	if (!id) throw new Error("Expected an active session");
	return id;
}

function visibleMessageId(root: HTMLElement, index = 0): string {
	const id = root.querySelectorAll<HTMLElement>('[data-chat-message]')[index]?.dataset.chatMessageId;
	if (!id) throw new Error("Expected a visible message");
	return id;
}

function openSessionContextMenu(root: HTMLElement, sessionId: string, init: MouseEventInit = {}): MouseEvent {
	const row = root.querySelector<HTMLButtonElement>(
		`[data-chat-session-row][data-chat-session-id="${sessionId}"]`,
	);
	if (!row) {
		throw new Error(`Expected session row ${sessionId} to mount`);
	}

	const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, ...init });
	row.dispatchEvent(event);
	return event;
}

function createSingleConversationHistoryStore() {
	return createMemoryPetChatHistoryStore({
		schemaVersion: 1,
		activeSessionId: "session-1",
		sessions: [
			{
				id: "session-1",
				title: "工作搭子",
				createdAt: "2026-04-30T10:00:00.000Z",
				updatedAt: "2026-04-30T10:01:00.000Z",
				currentMessageId: "message-1",
				messages: [
					{
						id: "message-1",
						role: "user",
						content: "今天一起工作吗？",
						createdAt: "2026-04-30T10:00:00.000Z",
						includeInAiHistory: true,
					},
				],
			},
		],
	});
}

function createTwoConversationHistoryStore() {
	return createMemoryPetChatHistoryStore({
		schemaVersion: 1,
		activeSessionId: "session-1",
		sessions: [
			{
				id: "session-1",
				title: "工作搭子",
				createdAt: "2026-04-30T10:00:00.000Z",
				updatedAt: "2026-04-30T10:01:00.000Z",
				currentMessageId: "message-1",
				messages: [
					{
						id: "message-1",
						role: "user",
						content: "今天一起工作吗？",
						createdAt: "2026-04-30T10:00:00.000Z",
						includeInAiHistory: true,
					},
				],
			},
			{
				id: "session-2",
				title: "周末计划",
				createdAt: "2026-04-29T09:00:00.000Z",
				updatedAt: "2026-04-29T09:02:00.000Z",
				currentMessageId: "message-2",
				messages: [
					{
						id: "message-2",
						role: "user",
						content: "周末去哪里？",
						createdAt: "2026-04-29T09:00:00.000Z",
						includeInAiHistory: true,
					},
				],
			},
		],
	});
}

function findSessionRowByDataset(root: HTMLElement, sessionId: string): HTMLButtonElement {
	const row = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"))
		.find((candidate) => candidate.dataset.chatSessionId === sessionId);
	if (!row) throw new Error(`Expected session row ${sessionId} to mount`);
	return row;
}

function createMemoryChatAttachmentStorageDriver(): ChatAttachmentStorageDriver & {
	writes: ChatAttachmentWriteInput[];
	deletedSessionIds: string[];
} {
	const refsToSrc = new Map<string, string>();
	const writes: ChatAttachmentWriteInput[] = [];
	const deletedSessionIds: string[] = [];

	return {
		writes,
		deletedSessionIds,
		async writeImageAttachment(input) {
			writes.push(input);
			const extension = input.mediaType === "image/jpeg"
				? "jpg"
				: input.mediaType === "image/webp" ? "webp" : "png";
			const storageRef = `chat/attachments/${input.sessionId}/${input.attachmentId}.${extension}`;
			const src = `app-local://${storageRef}`;
			refsToSrc.set(storageRef, src);

			return {
				storageRef,
				filePath: `/app-local/${storageRef}`,
				src,
			};
		},
		async resolveAttachmentSrc(storageRef) {
			return refsToSrc.get(storageRef) ?? `app-local://${storageRef}`;
		},
		async deleteSessionAttachments(sessionId) {
			deletedSessionIds.push(sessionId);
		},
	};
}

function createDeferredSessionSearchFixture(): {
	store: ReturnType<typeof createMemoryConversationStore>;
	pendingResolvers: Array<(results: MessageSearchResult[]) => void>;
	result: MessageSearchResult;
} {
	const store = createMemoryConversationStore({
		activeSessionId: "session-1",
		sessions: [
			{
				id: "session-1",
				title: "当前会话",
				titleSource: "user-renamed",
				createdAt: "2026-04-30T10:00:00.000Z",
				updatedAt: "2026-04-30T10:01:00.000Z",
				currentMessageId: "message-1",
				messages: [{
					id: "message-1",
					sessionId: "session-1",
					role: "user",
					content: "当前正文",
					createdAt: "2026-04-30T10:00:00.000Z",
					includeInAiHistory: true,
				}],
			},
			{
				id: "session-2",
				title: "搜索结果会话",
				titleSource: "user-renamed",
				createdAt: "2026-04-30T09:00:00.000Z",
				updatedAt: "2026-04-30T09:01:00.000Z",
				currentMessageId: "message-2",
				messages: [{
					id: "message-2",
					sessionId: "session-2",
					role: "user",
					content: "工作结果正文",
					createdAt: "2026-04-30T09:00:00.000Z",
					includeInAiHistory: true,
				}],
			},
		],
	});
	const pendingResolvers: Array<(results: MessageSearchResult[]) => void> = [];
	vi.spyOn(store, "searchMessages").mockImplementation(() => new Promise((resolve) => {
		pendingResolvers.push(resolve);
	}));

	return {
		store,
		pendingResolvers,
		result: {
			sessionId: "session-2",
			sessionTitle: "搜索结果会话",
			message: {
				id: "message-2",
				sessionId: "session-2",
				role: "user",
				content: "工作结果正文",
				createdAt: "2026-04-30T09:00:00.000Z",
				includeInAiHistory: true,
			},
		},
	};
}

const chatMounts = createTrackedMountRegistry();

/**
 * 登记式 mount 包装（ZP-2026-0160）：登记每次 mount 的 dispose，afterEach 兜底
 * 逆序释放；返回的控制器保持原接口，手动 dispose 后不会重复清理。
 */
function mountChatApp(
	root: HTMLElement,
	options?: Parameters<typeof mountPetChatApp>[1],
) {
	const controller = mountPetChatApp(root, options);
	const dispose = chatMounts.track(() => controller.dispose());
	return { ...controller, dispose };
}

describe("pet-chat-app", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("FileReader", MockFileReader);
		vi.stubGlobal("Image", MockImage);
	});

	afterEach(() => {
		// ZP-2026-0160：先逆序释放本用例登记的全部 mount 实例，再恢复 timers/globals；
		// 手动 dispose 过的实例不会重复执行清理。
		chatMounts.releaseAll();
		vi.useRealTimers();
		vi.unstubAllGlobals();
		document.body.replaceChildren();
	});

	it("renders the frontend-only chat shell with an empty new conversation", () => {
		const root = document.createElement("div");

		mountChatApp(root);

			expect(root.querySelector(".pet-chat-shell")).not.toBeNull();
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-layout-variant")).toBe("rail-stage");
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-rail-stage-view")).toBe("stage");
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-sidebar-collapsed")).toBe("false");
			const titlebarToolbar = root.querySelector("[data-chat-titlebar-toolbar]");
		expect(titlebarToolbar).not.toBeNull();
		expect(titlebarToolbar?.getAttribute("data-tauri-drag-region")).toBe("false");
		expect(root.querySelector("[data-chat-titlebar-new-session]")?.getAttribute("data-tauri-drag-region")).toBe("false");
		expect(root.querySelector("[data-chat-companion-avatar]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-name]")?.textContent).toContain(
			"猫娘小Z",
		);
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain(
			"今天想聊什么？",
		);
		expect(root.querySelector(".pet-chat-intro")).toBeNull();
		expect(root.querySelector("[data-chat-header-summary]")).toBeNull();
		expect(root.querySelector("[data-chat-composer] [data-chat-preview-mode]")).toBeNull();
		expect(root.querySelector("[data-chat-composer-surface] [data-assistant-capability]")).toBeNull();
		expect(root.querySelector("[data-chat-composer] [data-chat-context-budget-slot]")).toBeNull();
		expect(root.querySelector("[data-chat-model-label]")?.textContent).toBe("本地模拟 · 未连接 AI");
		expect(root.querySelector("[data-chat-status]")).toBeNull();
		expect(root.querySelector("[data-chat-runtime-status]")).toBeNull();
		expect(
			root.querySelector(".pet-chat-shell > .pet-shell-titlebar-drag-region")?.getAttribute("data-tauri-drag-region"),
		).toBe("");
		expect(root.querySelector("[data-chat-sidebar-brand]")).toBeNull();
		root.querySelectorAll("[data-chat-sidebar-toggle]").forEach((toggle) => {
			expect(toggle.getAttribute("data-tauri-drag-region")).toBe("false");
			expect(toggle.hasAttribute("aria-pressed")).toBe(false);
		});
		expect(root.querySelectorAll("[data-chat-sidebar-toggle]")).toHaveLength(1);
		expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
		const tabs = root.querySelectorAll<HTMLButtonElement>('[data-chat-rail-tabs] [role="tab"]');
		expect(tabs).toHaveLength(2);
		expect(Array.from(tabs, (tab) => tab.textContent)).toEqual(["桌宠舞台", "聊天记录"]);
		expect(tabs[0].getAttribute("aria-selected")).toBe("true");
		expect(tabs[0].tabIndex).toBe(0);
		expect(tabs[1].getAttribute("aria-selected")).toBe("false");
		expect(tabs[1].tabIndex).toBe(-1);
		for (const tab of tabs) {
			const panel = root.querySelector(`#${tab.getAttribute("aria-controls")}`);
			expect(panel?.getAttribute("role")).toBe("tabpanel");
			expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
		}
		expect(root.querySelector("[data-chat-rail-stage-panel]")?.contains(root.querySelector("[data-chat-companion-stage]"))).toBe(true);
		expect(
			root.querySelector(".pet-chat-header")?.getAttribute("data-tauri-drag-region"),
		).toBe("false");
		expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("猫娘小Z");
		expect(
			root.querySelector("[data-chat-messages]")?.getAttribute("role"),
		).toBe("log");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);
		expect(root.querySelector(".pet-ui-icon-button.pet-chat-sidebar__collapse")).toBeNull();
		expect(root.querySelector(".pet-ui-sidebar-action.pet-chat-sidebar__action")).not.toBeNull();
		expect(
			root.querySelector(".pet-ui-icon-button--quiet.pet-chat-titlebar-toolbar__button"),
		).not.toBeNull();
		expect(
			root.querySelector(".pet-ui-sidebar-row--quiet.pet-chat-history__row"),
		).not.toBeNull();
		expect(
			root.querySelector(
				".pet-ui-composer-surface.pet-ui-composer-surface--subtle.pet-chat-composer__surface",
			),
		).not.toBeNull();
		expect(root.querySelector(".pet-ui-borderless-textarea.pet-chat-input")).not.toBeNull();
		expect(
			root.querySelector(".pet-ui-route-chip.pet-ui-route-chip--quiet.pet-chat-composer__route-chip"),
		).not.toBeNull();
		expect(root.querySelector(".pet-ui-icon-button.pet-chat-send")).not.toBeNull();
		expect(
			root.querySelector(".pet-ui-icon-button.pet-ui-icon-button--solid.pet-chat-send"),
		).not.toBeNull();
		expect(root.querySelector(".pet-ui-menu.pet-chat-composer__attachment-menu")).not.toBeNull();
		expect(
			root.querySelector(".pet-chat-composer__attachment-menu .pet-ui-menu__item[data-chat-add-image]"),
		).not.toBeNull();
			expect(root.querySelector("[data-chat-companion-stage]")).not.toBeNull();
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-chat-companion-stage-enabled")).toBe("false");
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-chat-companion-stage-mode")).toBe("full");
			expect(root.querySelector("[data-chat-companion-stage-identity]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-stage-summary]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-menu-trigger]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-menu-button]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-action]")).toBeNull();
		expect(root.querySelector('[data-chat-companion-action="open-ai-settings"]')).toBeNull();
		expect(root.querySelector('[data-chat-companion-action="open-console"]')).toBeNull();
		expect(root.querySelector('[data-chat-companion-action="show-pet"]')).toBeNull();
		expect(root.textContent).not.toContain("你好呀，我在这里。");
	});

	it("shows required AI configuration beside the composer without advertising local preview", () => {
		const root = document.createElement("div");

		mountChatApp(root, { requireAiConfiguration: true });

		expect(root.querySelector("[data-chat-composer] [data-chat-readiness]")).not.toBeNull();
		expect(root.querySelector("[data-chat-configure-ai]")).not.toBeNull();
		expect(root.querySelector("[data-chat-preview-mode]")).toBeNull();
		expect(root.querySelector("[data-chat-model-label]")?.textContent).toBe("选择模型");
	});

	it("grows the composer with its content instead of drawing a native resize grip", () => {
		const root = document.createElement("div");
		mountChatApp(root, { aiSettingsStore: createMemoryAiSettingsStore(), conversationStore: createMemoryConversationStore() });
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const messages = root.querySelector<HTMLElement>("[data-chat-messages]");

		if (!input || !messages) {
			throw new Error("Expected chat composer controls to mount");
		}

		// jsdom 不做布局：用固定 scrollHeight 模拟内容高度，验证自增高、回落与底部跟随。
		Object.defineProperties(messages, {
			scrollHeight: { configurable: true, value: 1000 },
			clientHeight: { configurable: true, value: 200 },
		});

		messages.scrollTop = 800;
		Object.defineProperty(input, "scrollHeight", { configurable: true, value: 96 });
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(input.style.height).toBe("96px");
		// 贴在底部时，输入框增高不能把最新一条顶出视口。
		expect(messages.scrollTop).toBe(1000);

		// 回看历史时不抢用户的阅读位置。
		messages.scrollTop = 100;
		Object.defineProperty(input, "scrollHeight", { configurable: true, value: 0 });
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(input.style.height).toBe("auto");
		expect(messages.scrollTop).toBe(100);
	});

	it("shows only the readiness block while sending is blocked and restores the attachment error after recovery", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore();
		mountChatApp(root, { aiSettingsStore, conversationStore: createMemoryConversationStore() });

		await selectChatAttachment(root, [new File(["blocked"], "blocked.png", { type: "image/png" })]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "图片草稿不能丢";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-readiness]")?.textContent).toContain("尚未配置");
		expect(root.querySelector("[data-chat-attachment-notice]")).toBeNull();
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("blocked.png");

		aiSettingsStore.saveConfiguration({ providerId: "openai", modelId: "text-only-model" });

		await vi.waitFor(() => expect(root.querySelector("[data-chat-readiness]")).toBeNull());
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("blocked.png");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("图片草稿不能丢");
		expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(true);
	});

	it("lets a text-only model send attachments once the image-understanding purpose is configured (ZP-2026-0159 D)", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore();
		mountPetChatApp(root, { aiSettingsStore, conversationStore: createMemoryConversationStore() });

		await selectChatAttachment(root, [new File(["delegated"], "delegated.png", { type: "image/png" })]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "帮我看看这张图";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		const configuration = aiSettingsStore.saveConfiguration({
			providerId: "openai",
			modelId: "text-only-model",
			models: [
				{ id: "text-only-model", enabled: true, source: "manual" as const },
				{ id: "vision-model", enabled: true, source: "manual" as const, supportsVision: true },
			],
		});

		aiSettingsStore.setDefaultChatModel({ configurationId: configuration.id, modelId: "text-only-model" });

		await vi.waitFor(() => expect(root.querySelector("[data-chat-readiness]")).toBeNull());
		// Still blocked without the purpose: the draft and its reason stay.
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		expect(send.disabled).toBe(true);

		aiSettingsStore.setImageUnderstandingModel({ configurationId: configuration.id, modelId: "vision-model" });

		await vi.waitFor(() => expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("图像理解模型分析"));
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("delegated.png");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("帮我看看这张图");
		await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(false));
	});

	it("keeps the demo identity ahead of session and host model labels", () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [{
				id: "session-1",
				title: "演示会话",
				titleSource: "user-renamed",
				createdAt: "2026-05-01T09:00:00.000Z",
				updatedAt: "2026-05-01T09:00:00.000Z",
				currentMessageId: "message-1",
				modelSelection: { configurationId: "saved", modelId: "session-model" },
				messages: [{
					id: "message-1",
					sessionId: "session-1",
					role: "assistant",
					content: "先试试看。",
					createdAt: "2026-05-01T09:00:00.000Z",
					includeInAiHistory: true,
				}],
			}],
		});

		mountChatApp(root, { demoMode: true, modelLabel: "宿主标签", conversationStore });

		expect(root.querySelector("[data-chat-model-label]")?.textContent).toBe("演示模式 · 本地离线");
	});

	it("keeps the browser local simulation identity ahead of session and host model labels", () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [{
				id: "session-1",
				title: "本地会话",
				titleSource: "user-renamed",
				createdAt: "2026-05-01T09:00:00.000Z",
				updatedAt: "2026-05-01T09:00:00.000Z",
				currentMessageId: "message-1",
				modelSelection: { configurationId: "saved", modelId: "session-model" },
				messages: [{
					id: "message-1",
					sessionId: "session-1",
					role: "assistant",
					content: "先试试看。",
					createdAt: "2026-05-01T09:00:00.000Z",
					includeInAiHistory: true,
				}],
			}],
		});

		mountChatApp(root, { modelLabel: "宿主标签", conversationStore });

		expect(root.querySelector("[data-chat-model-label]")?.textContent).toBe("本地模拟 · 未连接 AI");
	});

	it("shows connection names while keeping endpoint and credentials out of the composer", () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible__gpt-5.5__",
			configurations: [
				{
					id: "openai-compatible__gpt-5.5__",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-5.5",
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			createResponder: async () => () => streamEvents([]),
		});

		expect(root.querySelector("[data-chat-provider-switch]")).toBeNull();
		expect(root.querySelector("[data-chat-provider-option]")).toBeNull();
		expect(root.textContent).not.toContain("http://localhost:11434/v1");
		expect(root.querySelector("[data-chat-model-label]")?.textContent).toContain("gpt-5.5");
	});

	it("selects a saved model for the session without rewriting the connection model", () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai__custom-openai-model__",
			configurations: [
				{
					id: "openai__custom-openai-model__",
					providerId: "openai",
					modelId: "custom-openai-model",
					modelIds: ["custom-openai-model", "gpt-4o-mini"],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			createResponder: async () => () => streamEvents([]),
		});

		const modelSwitch = root.querySelector<HTMLButtonElement>("[data-chat-model-switch]");
		expect(modelSwitch?.textContent).toContain("custom-openai-model");

		modelSwitch?.click();
		Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-model-option]'))
      .find((button) => button.textContent?.includes('gpt-4o-mini'))?.click();

		expect(aiSettingsStore.getLastUsedModel()?.modelId).toBe("gpt-4o-mini");
    expect(aiSettingsStore.getConfigurations()[0].modelId).toBe("custom-openai-model");
		expect(root.querySelector("[data-chat-model-label]")?.textContent).toContain(
			"gpt-4o-mini",
		);
	});

	it("keeps the companion identity accessible without rendering configured avatars", async () => {
		const root = document.createElement("div");
		const avatarSrc = "data:image/png;base64,AVATAR";
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							role: "assistant",
							content: "阿桃在这里。",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			companionIdentity: {
				name: "阿桃",
				avatarSrc,
			},
		});

		expect(root.querySelector("[data-chat-companion-name]")?.textContent).toContain(
			"阿桃",
		);
		expect(root.querySelector("[data-chat-workspace]")?.getAttribute("aria-label")).toBe("与阿桃聊天");
		await vi.waitFor(() => {
			expect(
				root
					.querySelector('[data-chat-message="pet"]')
					?.getAttribute("aria-label"),
			).toBe("阿桃的消息");
		});
		expect(root.querySelector("[data-chat-companion-avatar], .pet-chat-message__avatar")).toBeNull();
	});

	it("updates the heading and message accessible names when companion identity changes", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							role: "assistant",
							content: "我在这里。",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const controller = mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			companionIdentity: {
				name: "阿桃",
				avatarSrc: "data:image/png;base64,AVATAR",
			},
		});

		await vi.waitFor(() => {
			expect(
				root
					.querySelector('[data-chat-message="pet"]')
					?.getAttribute("aria-label"),
			).toBe("阿桃的消息");
		});

		controller.setCompanionIdentity({
			name: "Q版流萤",
			avatarSrc: "",
		});

		expect(root.querySelector("[data-chat-companion-name]")?.textContent).toContain(
			"Q版流萤",
		);
		expect(root.querySelector("[data-chat-workspace]")?.getAttribute("aria-label")).toBe("与Q版流萤聊天");
		expect(
			root
				.querySelector('[data-chat-message="pet"]')
				?.getAttribute("aria-label"),
		).toBe("Q版流萤的消息");
		expect(root.querySelector('[data-chat-message="pet"]')?.textContent).toContain("我在这里。");
	});


	it("starts a fresh session when the companion suite changes", () => {
		const root = document.createElement("div");
		const controller = mountChatApp(root, {
			companionIdentity: { name: "A", suiteId: "suite-a" },
		});

		const firstSession = root.querySelector<HTMLElement>("[data-chat-session-row]")?.dataset.chatSessionId;
		expect(firstSession).toBeTruthy();
		controller.setCompanionIdentity({ name: "B", suiteId: "suite-b" });

		const sessionIds = [...root.querySelectorAll<HTMLElement>("[data-chat-session-row]")]
			.map((row) => row.dataset.chatSessionId)
			.filter((id): id is string => Boolean(id));
		expect(sessionIds).toHaveLength(1);
		expect(sessionIds[0]).not.toBe(firstSession);
	});

	it("cancels an active turn on suite change and rejects late text and actions", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const onPetEmotionSuggested = vi.fn();
		let observed: PetChatResponderInput | undefined;
		let release: (() => void) | undefined;
		let finished = false;
		const controller = mountChatApp(root, {
			conversationStore,
			companionIdentity: { name: "A", suiteId: "suite-a" },
			onPetEmotionSuggested,
			respond: (input) => (async function* () {
				observed = input;
				const ids = { conversationId: input.conversationId ?? "", messageId: input.messageId ?? "" };
				try {
					yield { type: "chat-started" as const, ...ids, suiteId: "suite-a", providerId: "mock", modelId: "mock" };
					await new Promise<void>((resolve) => { release = resolve; });
					yield { type: "chat-text-delta" as const, ...ids, delta: "LATE-SUITE-REPLY" };
					yield { type: "pet-emotion-suggested" as const, conversationId: ids.conversationId, emotion: "happy" as const, intensity: "low" as const, reason: "assistant-reply" as const };
					yield { type: "chat-completed" as const, ...ids };
				} finally { finished = true; }
			})(),
		});
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		input.value = "before suite switch";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();
		await vi.waitFor(() => expect(release).toBeTypeOf("function"));
		controller.setCompanionIdentity({ name: "B", suiteId: "suite-b" });
		expect(observed?.signal?.aborted).toBe(true);
		release?.();
		await vi.waitFor(() => expect(finished).toBe(true));
		expect(root.textContent).not.toContain("LATE-SUITE-REPLY");
		expect(onPetEmotionSuggested).not.toHaveBeenCalled();
		const sessions = await conversationStore.listSessions();
		for (const session of sessions) {
			const saved = await conversationStore.getSession({ sessionId: session.id });
			expect(JSON.stringify(saved)).not.toContain("LATE-SUITE-REPLY");
		}
		if (observed?.conversationId) {
			const interruptedSessionId = observed.conversationId;
			// The interrupted session belongs to suite A and returns with its history.
			controller.setCompanionIdentity({ name: "A", suiteId: "suite-a" });
			await vi.waitFor(() => findSessionRowByDataset(root, interruptedSessionId));
			findSessionRowByDataset(root, interruptedSessionId).click();
			await vi.waitFor(() => expect(root.querySelector('[data-chat-message="user"]')?.textContent).toContain("before suite switch"));
			expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
		}
		controller.dispose();
	});

	it("forks an untagged legacy session before sending and omits its history", async () => {
		const root = document.createElement("div");
		const observed: PetChatResponderInput[] = [];
		const responder = (input: PetChatResponderInput) => {
			observed.push(input);
			return streamEvents([
				{
					type: "chat-started",
					conversationId: input.conversationId ?? "",
					messageId: input.messageId ?? "reply-1",
					suiteId: "suite-b",
					providerId: "mock",
					modelId: "mock",
				},
				{ type: "chat-text-delta", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "reply-1", delta: "收到。" },
				{ type: "chat-completed", conversationId: input.conversationId ?? "", messageId: input.messageId ?? "reply-1" },
			]);
		};
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "legacy-session",
			sessions: [{
				id: "legacy-session",
				title: "旧会话",
				titleSource: "default",
				createdAt: "2026-05-01T00:00:00.000Z",
				updatedAt: "2026-05-01T00:01:00.000Z",
				messages: [{
					id: "legacy-message",
					sessionId: "legacy-session",
					role: "user",
					content: "不应带入新套组",
					createdAt: "2026-05-01T00:01:00.000Z",
					includeInAiHistory: true,
				}],
			}],
		});
		mountChatApp(root, {
			conversationStore,
			respond: responder,
			companionIdentity: { name: "B", suiteId: "suite-b" },
		});
		await vi.waitFor(() => expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("旧会话"));
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");
		input.value = "新套组消息";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();
		await vi.waitFor(() => expect(observed).toHaveLength(1));
		expect(observed[0]?.messages.map((message) => message.content)).toEqual(["新套组消息"]);
		expect(observed[0]?.conversationId).not.toBe("legacy-session");
	});

	it("does not make a foreign suite the active session after history hydration", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "suite-a-session",
			sessions: [{
				id: "suite-a-session",
				title: "A 套组历史",
				titleSource: "default",
				suiteId: "suite-a",
				createdAt: "2026-05-01T00:00:00.000Z",
				updatedAt: "2026-05-01T00:01:00.000Z",
				messages: [{
					id: "suite-a-message",
					sessionId: "suite-a-session",
					role: "user",
					content: "A 的历史",
					createdAt: "2026-05-01T00:01:00.000Z",
					includeInAiHistory: true,
				}],
			}],
		});
		mountChatApp(root, { conversationStore, companionIdentity: { name: "B", suiteId: "suite-b" } });
		await vi.waitFor(() => expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready"));
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).not.toContain("A 套组历史");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("A 的历史");
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain("今天想聊什么？");
	});

	it("keeps an accessible companion heading while folding the classic stage without identity cards", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		const visibilityReasonController = {
			readReason: vi.fn(async () => "hidden-by-chat-handoff" as const),
			readPresenceSnapshot: vi.fn(),
			writeReason: vi.fn(async () => undefined),
			markHiddenByChatHandoff: vi.fn(async () => undefined),
			clearChatHandoffReason: vi.fn(async () => undefined),
			showMainPet: vi.fn(async () => undefined),
			writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		};

		mountChatApp(root, {
			layoutVariant: "classic",
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			visibilityReasonController,
			companionIdentity: {
				name: "阿桃",
				avatarSrc: "data:image/png;base64,AVATAR",
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
		expect(root.querySelector("[data-chat-companion-stage-identity], [data-chat-companion-stage-summary]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-avatar]")).toBeNull();

		root.querySelector<HTMLButtonElement>("[data-chat-companion-presence-toggle]")?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.writeReason).toHaveBeenCalledWith("hidden-by-user");
			expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
			expect(root.querySelector("[data-chat-companion-presence-toggle]")?.getAttribute("aria-label")).toBe("展开桌宠舞台");
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("true");
			expect(stage?.hasAttribute("inert")).toBe(true);
		});

		root.querySelector<HTMLButtonElement>("[data-chat-companion-presence-toggle]")?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.markHiddenByChatHandoff).toHaveBeenCalledOnce();
			expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
			expect(root.querySelector("[data-chat-companion-presence-toggle]")?.getAttribute("aria-label")).toBe("折叠桌宠舞台");
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("false");
			expect(stage?.hasAttribute("inert")).toBe(false);
		});
	});

	it("switches rail tabs by mouse and keyboard without remounting the stage or losing the draft", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = { getItem: vi.fn(() => null) };
		const visibilityReasonController = {
			readReason: vi.fn(async () => "hidden-by-chat-handoff" as const),
			readPresenceSnapshot: vi.fn(),
			writeReason: vi.fn(async () => undefined),
			markHiddenByChatHandoff: vi.fn(async () => undefined),
			clearChatHandoffReason: vi.fn(async () => undefined),
			showMainPet: vi.fn(async () => undefined),
			writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		};

		mountChatApp(root, {
			layoutVariant: "rail-stage",
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			visibilityReasonController,
			companionIdentity: {
				name: "阿桃",
				avatarSrc: "data:image/png;base64,AVATAR",
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const shell = root.querySelector("[data-chat-layout-variant]");
		const historyPanel = root.querySelector("[data-chat-history-panel]");
		const railStagePanel = root.querySelector("[data-chat-rail-stage-panel]");
		const stage = root.querySelector("[data-chat-companion-stage]");
		const historySection = root.querySelector("[data-chat-history-section]");
		const historyToggle = root.querySelector<HTMLButtonElement>('[data-chat-rail-tab][data-chat-companion-presence-target="history"]');

		expect(shell?.getAttribute("data-chat-layout-variant")).toBe("rail-stage");
		expect(shell?.getAttribute("data-chat-rail-stage-view")).toBe("stage");
		expect(railStagePanel?.contains(stage)).toBe(true);
		expect(historyPanel?.contains(stage)).toBe(true);
		expect(historyPanel?.children[0]?.getAttribute("data-chat-sidebar-actions")).toBe("");
		expect(historyPanel?.children[1]?.getAttribute("role")).toBe("tablist");
		expect(historyPanel?.children[2]?.getAttribute("data-chat-rail-stage-panel")).toBe("");
		expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
		expect(root.querySelector(".pet-chat-titlebar-toolbar--presence")).toBeNull();
		expect(root.querySelector("h1[data-chat-companion-name]")?.textContent).toBe("阿桃");
		expect(root.querySelector("[data-chat-header-summary]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-stage-identity]")).toBeNull();
		expect(root.querySelector("[data-chat-companion-stage-summary]")).toBeNull();
		expect(historySection?.getAttribute("aria-hidden")).toBe("true");
		expect(railStagePanel?.getAttribute("aria-hidden")).toBe("false");
		expect(stage?.getAttribute("aria-hidden")).toBe("false");
		expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
		expect(historyToggle?.getAttribute("data-chat-companion-presence-target")).toBe("history");
		expect(historyToggle?.getAttribute("aria-selected")).toBe("false");

		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = "还没发送的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		const stageTab = root.querySelector<HTMLButtonElement>('[data-chat-rail-tab][data-chat-companion-presence-target="stage"]')!;

		historyToggle?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.writeReason).toHaveBeenCalledWith("hidden-by-user");
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("aria-hidden")).toBe("true");
			expect(shell?.getAttribute("data-chat-rail-stage-view")).toBe("history");
			expect(root.querySelector("[data-chat-history-section]")?.getAttribute("aria-hidden")).toBe("false");
			expect(root.querySelector("[data-chat-rail-stage-panel]")?.getAttribute("aria-hidden")).toBe("true");
			expect(root.querySelector("[data-chat-rail-title]")).toBeNull();
			expect(historyToggle?.getAttribute("aria-selected")).toBe("true");
			expect(historyToggle?.tabIndex).toBe(0);
		});
		historyToggle?.click();
		expect(visibilityReasonController.writeReason).toHaveBeenCalledTimes(1);
		historyToggle?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
		expect(document.activeElement).toBe(stageTab);
		expect(stageTab.getAttribute("aria-selected")).toBe("true");
		expect(railStagePanel?.hasAttribute("inert")).toBe(false);
		expect(historySection?.hasAttribute("inert")).toBe(true);
		stageTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
		expect(document.activeElement).toBe(historyToggle);
		expect(historyToggle?.getAttribute("aria-selected")).toBe("true");
		historyToggle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
		expect(document.activeElement).toBe(stageTab);
		stageTab.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
		expect(document.activeElement).toBe(historyToggle);
		historyToggle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
		expect(document.activeElement).toBe(stageTab);
		expect(root.querySelector('[data-chat-companion-stage]')).toBe(stage);
		expect(root.querySelector('[data-chat-input]')).toBe(input);
		expect(input.value).toBe("还没发送的草稿");
		root.remove();

	});

	it("renders a chat history rail with new conversation and current session affordances", () => {
		const root = document.createElement("div");

		mountChatApp(root);

		const historyPanel = root.querySelector("[data-chat-history-panel]");
		const newSession = root.querySelector<HTMLButtonElement>(
			"[data-chat-new-session]",
		);
		const sessionRows = root.querySelectorAll("[data-chat-session-row]");

		expect(historyPanel).not.toBeNull();
		expect(historyPanel?.textContent).toContain("聊天记录");
		expect(historyPanel?.textContent).not.toContain("HISTORY");
		expect(root.querySelector("[data-chat-sidebar-brand]")).toBeNull();
		expect(root.querySelector("[data-chat-sidebar-actions]")?.textContent).toContain("新建对话");
		expect(newSession?.getAttribute("aria-label")).toBe("新建对话");
		expect(root.querySelector("[data-chat-session-search]")).toBeNull();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		expect(root.querySelector("[data-chat-session-search]")).not.toBeNull();
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")?.type).toBe("text");
		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("近期对话");
		expect(sessionRows).toHaveLength(1);
		expect(sessionRows[0]?.getAttribute("aria-current")).toBe("page");
		expect(sessionRows[0]?.textContent).toContain("当前会话");
		expect(sessionRows[0]?.textContent).not.toContain("条消息");
		expect(sessionRows[0]?.textContent).not.toContain("还没有消息");
		expect(sessionRows[0]?.textContent).not.toContain("⋯");
		expect(root.querySelector("[data-chat-session-menu-trigger]")).toBeNull();
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"1 / 1 段对话",
		);
	});

	it("hides the conversation history sidebar and leaves titlebar toolbar controls visible", () => {
		const root = document.createElement("div");

		mountChatApp(root);

		const shell = root.querySelector("[data-chat-sidebar-collapsed]");
		const historyPanel = root.querySelector("[data-chat-history-panel]");
		const titlebarToggle = root.querySelector<HTMLButtonElement>("[data-chat-titlebar-toolbar] [data-chat-sidebar-toggle]");
		expect(shell?.getAttribute("data-chat-sidebar-collapsed")).toBe("false");
		expect(historyPanel?.getAttribute("aria-hidden")).toBe("false");
		expect(historyPanel?.hasAttribute("inert")).toBe(false);
		expect(root.querySelector("[data-chat-history-section]")).not.toBeNull();
		expect(titlebarToggle).not.toBeNull();
		expect(root.querySelector("[data-chat-history-panel] [data-chat-sidebar-toggle]")).toBeNull();
		expect(root.querySelectorAll("[data-chat-sidebar-toggle]")).toHaveLength(1);
		expect(titlebarToggle?.hasAttribute("aria-pressed")).toBe(false);

		titlebarToggle?.click();

		expect(
			root.querySelector("[data-chat-sidebar-collapsed]")?.getAttribute(
				"data-chat-sidebar-collapsed",
			),
		).toBe("true");
		expect(historyPanel?.getAttribute("aria-hidden")).toBe("true");
		expect(historyPanel?.hasAttribute("inert")).toBe(true);
		root.querySelectorAll("[data-chat-sidebar-toggle]").forEach((toggle) => {
			expect(toggle.getAttribute("aria-label")).toBe("展开对话栏");
			expect(toggle.hasAttribute("aria-pressed")).toBe(false);
		});

		titlebarToggle?.click();
		expect(root.querySelector("[data-chat-sidebar-collapsed]")?.getAttribute("data-chat-sidebar-collapsed")).toBe("false");
		titlebarToggle?.click();
		expect(root.querySelector("[data-chat-sidebar-collapsed]")?.getAttribute("data-chat-sidebar-collapsed")).toBe("true");
	});

	it("closes the compact drawer with its content-header toggle and returns keyboard focus after Escape", () => {
		vi.stubGlobal("innerWidth", 560);
		vi.stubGlobal("innerHeight", 420);
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root, { layoutVariant: "rail-stage" });
		const shell = root.querySelector<HTMLElement>(".pet-chat-shell")!;
		const toggle = root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]")!;
		const clickToggle = () => {
			toggle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
			toggle.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
		};
		expect(shell.dataset.chatSidebarCollapsed).toBe("true");
		clickToggle();
		expect(shell.dataset.chatSidebarCollapsed).toBe("false");
		clickToggle();
		expect(shell.dataset.chatSidebarCollapsed).toBe("true");
		clickToggle();
		const sidebarAction = root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!;
		sidebarAction.focus();
		sidebarAction.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(shell.dataset.chatSidebarCollapsed).toBe("true");
		expect(document.activeElement).toBe(toggle);
	});

	it("lets users resize the conversation history sidebar within bounded widths", () => {
		const root = document.createElement("div");
		document.body.append(root);

		mountChatApp(root);

		const shell = root.querySelector<HTMLElement>("[data-chat-sidebar-collapsed]");
		const historyPanel = root.querySelector<HTMLElement>("[data-chat-history-panel]");
		const resizer = root.querySelector<HTMLElement>("[data-chat-sidebar-resizer]");
		if (!shell || !historyPanel || !resizer) {
			throw new Error("Expected chat sidebar resize controls to mount");
		}

		shell.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 820, bottom: 600, width: 820, height: 600, toJSON: () => ({}) });
		historyPanel.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 260, bottom: 600, width: 260, height: 600, toJSON: () => ({}) });

		resizer.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 260 }));
		document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, cancelable: true, clientX: 80 }));

		expect(shell.style.getPropertyValue("--pet-chat-sidebar-user-width")).toBe("216px");
		expect(resizer.getAttribute("aria-valuenow")).toBe("216");

		resizer.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: 216 }));
		document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, cancelable: true, clientX: 760 }));

		expect(shell.style.getPropertyValue("--pet-chat-sidebar-user-width")).toBe("300px");
		expect(resizer.getAttribute("aria-valuenow")).toBe("300");

		resizer.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "ArrowLeft" }));

		expect(shell.style.getPropertyValue("--pet-chat-sidebar-user-width")).toBe("284px");
	});

	it("disables the sidebar resize handle while the conversation history is collapsed", () => {
		const root = document.createElement("div");

		mountChatApp(root);

		const toggle = root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]");
		const resizer = root.querySelector<HTMLElement>("[data-chat-sidebar-resizer]");
		expect(resizer?.getAttribute("aria-disabled")).toBe("false");
		expect(resizer?.getAttribute("tabindex")).toBe("0");

		toggle?.click();

		expect(resizer?.getAttribute("aria-disabled")).toBe("true");
		expect(resizer?.getAttribute("tabindex")).toBe("-1");
	});

	it("removes pointer focus after collapsing the conversation sidebar", () => {
		const root = document.createElement("div");
		document.body.append(root);

		mountChatApp(root);

		const toggle = root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]");

		if (!toggle) {
			throw new Error("Expected sidebar toggle to mount");
		}

		toggle.focus();
		toggle.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));

		expect(root.querySelector("[data-chat-sidebar-collapsed]")?.getAttribute("data-chat-sidebar-collapsed")).toBe("true");
		expect(document.activeElement).not.toBe(toggle);
	});

	it("keeps keyboard focus visible after collapsing the conversation sidebar", () => {
		const root = document.createElement("div");
		document.body.append(root);

		mountChatApp(root);

		const toggle = root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]");

		if (!toggle) {
			throw new Error("Expected sidebar toggle to mount");
		}

		toggle.focus();
		toggle.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));

		expect(root.querySelector("[data-chat-sidebar-collapsed]")?.getAttribute("data-chat-sidebar-collapsed")).toBe("true");
		expect(document.activeElement).toBe(toggle);
	});

	it("marks conversation history as loading while an async store hydrates", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			sessions: [
				{
					id: "session-1",
					title: "稍后恢复的对话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:00:00.000Z",
					messages: [],
				},
			],
		});

		mountChatApp(root, { conversationStore });

		expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("loading");
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"正在加载历史",
		);

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
		});
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
			"稍后恢复的对话",
		);
	});

	it("keeps a temporary conversation mounted when async history loading fails", async () => {
		const root = document.createElement("div");
		const failingStore: ConversationStore = {
			...createMemoryConversationStore(),
			listSessions: async () => {
				throw new Error("database unavailable");
			},
			getSession: async () => undefined,
			createSession: async () => {
				throw new Error("database unavailable");
			},
			renameSession: async () => undefined,
			updateSessionTitle: async () => ({ applied: false }),
			setSessionModel: async () => undefined,
			deleteSession: async () => undefined,
			appendMessage: async () => {
				throw new Error("database unavailable");
			},
			updateMessageContent: async () => undefined,
			setCurrentMessage: async () => undefined,
			getActiveSessionId: async () => undefined,
			setActiveSession: async () => undefined,
			searchMessages: async () => [],
			getAiFailureDiagnostics: async () => [],
			appendActionEvent: async () => {
				throw new Error("database unavailable");
			},
			listActionEvents: async () => [],
		};

		mountChatApp(root, { conversationStore: failingStore });

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("failed");
		});
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"历史加载失败",
		);
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain(
			"今天想聊什么？",
		);
	});

	it("filters the conversation rail by title or message preview", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.value = "工作";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelectorAll("[data-chat-session-search-list] [data-chat-session-row]")).toHaveLength(1);
		expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain(
			"今天一起工作吗？",
		);
		expect(root.querySelector("[data-chat-history-summary]")?.textContent).toContain(
			"2 / 2 段对话",
		);

		const nextSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!nextSearch) {
			throw new Error("Expected session search to remount");
		}

		nextSearch.value = "不存在";
		nextSearch.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelectorAll("[data-chat-session-search-list] [data-chat-session-row]")).toHaveLength(0);
		expect(root.querySelector("[data-chat-session-search-list] [data-chat-session-empty]")?.textContent).toContain(
			"没有找到匹配的会话",
		);
	});

	it("closes the conversation search dialog with Escape after results are shown", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.value = "工作";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		const resultSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!resultSearch) {
			throw new Error("Expected session search to remount with results");
		}

		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("搜索结果");
		resultSearch.addEventListener("keydown", (event) => event.stopPropagation(), { once: true });
		resultSearch.dispatchEvent(new KeyboardEvent("keydown", {
			bubbles: true,
			key: "Escape",
		}));

		expect(root.querySelector("[data-chat-session-search-dialog]")).toBeNull();
		expect(root.querySelector("[data-chat-session-search]")).toBeNull();
	});

	it("closes the conversation search dialog with Escape when focus leaves the dialog", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.value = "工作";
		search.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("搜索结果");
		document.body.focus();
		document.body.dispatchEvent(new KeyboardEvent("keydown", {
			bubbles: true,
			key: "Escape",
		}));

		expect(root.querySelector("[data-chat-session-search-dialog]")).toBeNull();
	});

	it("keeps the conversation search input mounted during input method composition", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.advanceTimersByTimeAsync(650);
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();

		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.focus();
		search.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		search.value = "gong";
		const composingInput = new InputEvent("input", {
			bubbles: true,
			data: "gong",
			isComposing: true,
		});
		search.dispatchEvent(composingInput);

		expect(root.querySelector("[data-chat-session-search]")).toBe(search);
		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("近期对话");

		search.value = "工作";
		search.setSelectionRange(1, 2, "backward");
		search.dispatchEvent(new Event("compositionend", { bubbles: true }));

		const committedSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		expect(committedSearch).not.toBe(search);
		expect(document.activeElement).toBe(committedSearch);
		expect([committedSearch?.selectionStart, committedSearch?.selectionEnd, committedSearch?.selectionDirection]).toEqual([1, 2, "backward"]);
		expect(root.querySelector("[data-chat-session-search-dialog]")?.textContent).toContain("搜索结果");
		expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain(
			"今天一起工作吗？",
		);
	});

	it("defers an async session search result until composition is confirmed", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const { store, pendingResolvers, result } = createDeferredSessionSearchFixture();
		mountChatApp(root, { conversationStore: store });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("当前正文");
		});
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		const initialSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!initialSearch) throw new Error("Expected session search to mount");

		initialSearch.value = "工作";
		initialSearch.dispatchEvent(new Event("input", { bubbles: true }));
		expect(pendingResolvers).toHaveLength(1);
		const composingSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!composingSearch) throw new Error("Expected session search after query commit");
		composingSearch.focus();
		composingSearch.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		composingSearch.value = "工作jieguo";
		composingSearch.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));

		pendingResolvers.shift()?.([result]);
		await Promise.resolve();
		await Promise.resolve();
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).toBe(composingSearch);
		expect(composingSearch.value).toBe("工作jieguo");

		composingSearch.value = "工作结果";
		composingSearch.setSelectionRange(1, 3, "backward");
		composingSearch.dispatchEvent(new Event("compositionend", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).not.toBe(composingSearch);
		expect(pendingResolvers).toHaveLength(1);
		pendingResolvers.shift()?.([result]);
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("工作结果正文");
		});
	});

	it("flushes a deferred async session search result when composition is cancelled", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const { store, pendingResolvers, result } = createDeferredSessionSearchFixture();
		mountChatApp(root, { conversationStore: store });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("当前正文");
		});
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		const initialSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!initialSearch) throw new Error("Expected session search to mount");

		initialSearch.value = "工作";
		initialSearch.dispatchEvent(new Event("input", { bubbles: true }));
		expect(pendingResolvers).toHaveLength(1);
		const composingSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!composingSearch) throw new Error("Expected session search after query commit");
		composingSearch.focus();
		composingSearch.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		composingSearch.value = "工作中";
		composingSearch.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));

		pendingResolvers.shift()?.([result]);
		await Promise.resolve();
		await Promise.resolve();
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).toBe(composingSearch);

		composingSearch.value = "工作";
		composingSearch.dispatchEvent(new Event("compositionend", { bubbles: true }));
		expect(root.querySelector<HTMLInputElement>("[data-chat-session-search]")).not.toBe(composingSearch);
		expect(pendingResolvers).toHaveLength(0);
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("工作结果正文");
		});
	});

	it("starts a new conversation while keeping the previous chat selectable in history", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(650);

		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();

		const activeMessages = root.querySelector("[data-chat-messages]");
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain(
			"今天想聊什么？",
		);
		expect(activeMessages?.textContent).not.toContain("今天一起工作吗？");
		expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2);
		expect(
			root.querySelector("[data-chat-history-panel]")?.textContent,
		).toContain("今天一起工作吗？");

		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();
		expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2);

		const archivedSession = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		).find((row) => row.textContent?.includes("今天一起工作吗？"));
		archivedSession?.click();

		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
			"今天一起工作吗？",
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
			"我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
		);
	});

	it("loads existing conversations from a chat history store", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "今天一起工作吗？",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "今天一起工作吗？",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "当然，我们一起工作。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(
				root.querySelector("[data-chat-history-panel]")?.textContent,
			).toContain("今天一起工作吗？");
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"今天一起工作吗？",
			);
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"当然，我们一起工作。",
			);
		});
		expect(
			root.querySelector("[data-chat-messages]")?.textContent,
		).not.toContain("你好呀，我在这里。");
	});

	it("switches between conversations restored from a chat history store", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "第一段对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "第一段对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "第一段回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "第二段对话",
					createdAt: "2026-04-30T10:02:00.000Z",
					updatedAt: "2026-04-30T10:03:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							role: "user",
							content: "第二段对话",
							createdAt: "2026-04-30T10:02:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							role: "assistant",
							content: "第二段回复",
							createdAt: "2026-04-30T10:03:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第二段对话",
			);
		});
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第一段对话",
		);

		const firstConversation = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		).find((row) => row.textContent?.includes("第一段对话"));

		if (!firstConversation) {
			throw new Error("Expected first persisted conversation to be rendered");
		}

		firstConversation.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段对话",
			);
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段回复",
			);
		});
		const rowsAfterSwitch = Array.from(
			root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第二段对话",
		);
		expect(
			root
				.querySelector<HTMLButtonElement>('[data-chat-session-id="session-1"]')
				?.getAttribute("aria-current"),
		).toBe("page");
		expect(rowsAfterSwitch[0]?.dataset.chatSessionId).toBe("session-2");
		expect(rowsAfterSwitch[1]?.dataset.chatSessionId).toBe("session-1");
	});

	it("keeps the selected restored conversation when the chat app remounts", async () => {
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			sessions: [
				{
					id: "session-1",
					title: "第一段对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "第一段对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "第一段回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "第二段对话",
					createdAt: "2026-04-30T10:02:00.000Z",
					updatedAt: "2026-04-30T10:03:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							role: "user",
							content: "第二段对话",
							createdAt: "2026-04-30T10:02:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							role: "assistant",
							content: "第二段回复",
							createdAt: "2026-04-30T10:03:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const firstMount = document.createElement("div");

		mountChatApp(firstMount, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(firstMount.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"第一段对话",
			);
		});
		const firstConversation = Array.from(
			firstMount.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"),
		).find((row) => row.textContent?.includes("第一段对话"));

		if (!firstConversation) {
			throw new Error("Expected first persisted conversation to be rendered");
		}

		firstConversation.click();
		await vi.waitFor(() => {
			expect(chatHistoryStore.getSnapshot().activeSessionId).toBe("session-1");
		});

		const secondMount = document.createElement("div");
		mountChatApp(secondMount, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(secondMount.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段对话",
			);
		});
		expect(secondMount.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第二段对话",
		);
		expect(
			secondMount
				.querySelector<HTMLButtonElement>('[data-chat-session-id="session-1"]')
				?.getAttribute("aria-current"),
		).toBe("page");
	});

	it("restores the full composer draft snapshot when the chat app remounts", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [{
				id: "vision-openai-compatible",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				models: [{ id: "gpt-4o-mini", enabled: true, supportsVision: true }],
			}],
		});
		const first = mountChatApp(root, { aiSettingsStore });
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");
		input.value = "跨重挂载保留的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await selectChatAttachment(root, [new File(["image"], "remount.png", { type: "image/png" })]);
		await selectChatAttachment(root, [new File(["bad"], "notes.txt", { type: "text/plain" })]);
		const draft = first.getDraftState();
		first.dispose();

		mountChatApp(root, { aiSettingsStore, initialDraftState: draft });
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("跨重挂载保留的草稿");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("remount.png");
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");
	});

	it("resolves persisted image attachment refs when the chat app remounts", async () => {
		const root = document.createElement("div");
		const attachmentStorage = createMemoryChatAttachmentStorageDriver();
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "图片对话",
					titleSource: "user-renamed",
					createdAt: "2026-06-01T01:00:00.000Z",
					updatedAt: "2026-06-01T01:01:00.000Z",
					currentMessageId: "message-1",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "看看这张图。",
							includeInAiHistory: true,
							createdAt: "2026-06-01T01:01:00.000Z",
							attachments: [
								{
									id: "attachment-1",
									sessionId: "session-1",
									messageId: "message-1",
									kind: "image",
									mediaType: "image/png",
									displayName: "sketch.png",
									sizeBytes: 5,
									width: 640,
									height: 480,
									storageRef: "chat/attachments/session-1/attachment-1.png",
									createdAt: "2026-06-01T01:01:00.000Z",
								},
							],
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore, attachmentStorage });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-message-attachments]")).not.toBeNull();
		});
		expect(root.querySelector(".pet-chat-message-attachment__image")?.getAttribute("src")).toBe(
			"app-local://chat/attachments/session-1/attachment-1.png",
		);
	});

	it("saves new simulated conversations to the chat history store", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore();

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(650);

		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions).toHaveLength(1);
		expect(snapshot.sessions[0]?.title).toBe("今天一起工作吗？");
		expect(
			snapshot.sessions[0]?.messages.map((message) => ({
				role: message.role,
				content: message.content,
				includeInAiHistory: message.includeInAiHistory,
				parentId: message.parentId,
			})),
		).toEqual([
			{
				role: "user",
				content: "今天一起工作吗？",
				includeInAiHistory: true,
				parentId: undefined,
			},
			{
				role: "assistant",
				content: "我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
				includeInAiHistory: true,
				parentId: visibleMessageId(root),
			},
		]);
		expect(snapshot.sessions[0]?.currentMessageId).toBe(visibleMessageId(root, 1));
	});

	it("persists selected image attachments with the sent user message", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const attachmentStorage = createMemoryChatAttachmentStorageDriver();
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible__gpt-4o__",
			configurations: [
				{
					id: "openai-compatible__gpt-4o__",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-4o",
							label: "GPT-4o",
							enabled: true,
							supportsVision: true,
						},
					],
				},
			],
		});

		const controller = mountChatApp(root, { conversationStore, aiSettingsStore, attachmentStorage });
		await selectChatAttachment(root, [
			new File(["image"], "sketch.png", { type: "image/png" }),
		]);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "看看这张图。";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const sessions = await conversationStore.listSessions();
			const session = sessions[0] ? await conversationStore.getSession({ sessionId: sessions[0].id }) : undefined;
			expect(session?.messages[0]?.attachments).toEqual([
				expect.objectContaining({
					kind: "image",
					mediaType: "image/png",
					displayName: "sketch.png",
					sizeBytes: 5,
					width: 640,
					height: 480,
					storageRef: expect.stringMatching(/^chat\/attachments\/session-[a-f0-9-]+\/attachment-[a-f0-9-]+\.png$/),
				}),
			]);
			expect(session?.messages[0]?.attachments?.[0]?.dataUrl).toBeUndefined();
		});
		expect(attachmentStorage.writes).toEqual([
			expect.objectContaining({
				mediaType: "image/png",
				dataUrl: "data:image/png;base64,c2tldGNoLnBuZw==",
			}),
		]);
		expect(root.querySelector("[data-chat-message-attachments]")).not.toBeNull();
		expect(root.querySelector(".pet-chat-message-attachment__image")?.getAttribute("src")).toBe(
			"data:image/png;base64,c2tldGNoLnBuZw==",
		);
		await vi.waitFor(() => {
			expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
			expect(controller.getDraftState()).toMatchObject({ text: "", attachments: [] });
		});
	});

	it("sends the current image attachment as provider-neutral AI message parts", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];
		const attachmentStorage = createMemoryChatAttachmentStorageDriver();
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible__gpt-4o__",
			configurations: [
				{
					id: "openai-compatible__gpt-4o__",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-4o",
							label: "GPT-4o",
							enabled: true,
							supportsVision: true,
						},
					],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			attachmentStorage,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "session-1",
						messageId: input.messageId ?? "message-1",
					},
				]);
			},
		});
		await selectChatAttachment(root, [
			new File(["image"], "sketch.png", { type: "image/png" }),
		]);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "看看这张图。";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(submittedMessages).toHaveLength(1);
		});
		expect(submittedMessages[0]).toEqual([
			{
				role: "user",
				content: "看看这张图。",
				parts: [
					{ type: "text", text: "看看这张图。" },
					{
						type: "image",
						attachmentId: root.querySelector<HTMLElement>("[data-chat-message-attachment-id]")?.dataset.chatMessageAttachmentId,
						mediaType: "image/png",
						name: "sketch.png",
						sizeBytes: 5,
						width: 640,
						height: 480,
						dataUrl: "data:image/png;base64,c2tldGNoLnBuZw==",
					},
				],
			},
		]);
	});

	it("opens conversation management from the row context menu", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		expect(root.querySelector("[data-chat-session-rename]")).toBeNull();
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		const event = openSessionContextMenu(root, "session-1", {
			clientX: 244,
			clientY: 128,
		});
		const menu = root.querySelector<HTMLElement>(".pet-chat-history__menu");

		expect(event.defaultPrevented).toBe(true);
		expect(root.querySelector("[data-chat-session-rename]")).not.toBeNull();
		expect(root.querySelector("[data-chat-session-delete]")).not.toBeNull();
		expect(menu?.classList.contains("pet-ui-menu")).toBe(true);
		expect(
			root.querySelector("[data-chat-session-rename]")?.classList.contains("pet-ui-menu__item"),
		).toBe(true);
		expect(
			root.querySelector("[data-chat-session-delete]")?.classList.contains("pet-ui-menu__item--danger"),
		).toBe(true);
		expect(menu?.hasAttribute("hidden")).toBe(false);
		expect(menu?.closest("[data-chat-session-item]")).toBeNull();
		expect(menu?.closest(".pet-chat-shell")).not.toBeNull();
		expect(menu?.style.getPropertyValue("--pet-chat-history-menu-x")).toBe("244px");
		expect(menu?.style.getPropertyValue("--pet-chat-history-menu-y")).toBe("128px");
		expect(
			root
				.querySelector('[data-chat-session-row][data-chat-session-id="session-1"]')
				?.getAttribute("aria-expanded"),
		).toBe("true");
	});

	it("dismisses the row context menu on outside click, wheel, or Escape", async () => {
		const outsideDismissCases = [
			{
				name: "outside mousedown",
				dismiss: (root: HTMLElement) => {
					root
						.querySelector<HTMLElement>("[data-chat-workspace]")
						?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
				},
			},
			{
				name: "outside click",
				dismiss: (root: HTMLElement) => {
					root
						.querySelector<HTMLElement>("[data-chat-workspace]")
						?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
				},
			},
			{
				name: "wheel",
				dismiss: (root: HTMLElement) => {
					root
						.querySelector<HTMLElement>(".pet-chat-shell")
						?.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
				},
			},
			{
				name: "Escape",
				dismiss: (root: HTMLElement) => {
					root
						.querySelector<HTMLElement>(".pet-chat-shell")
						?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
				},
			},
		];

		for (const dismissCase of outsideDismissCases) {
			const root = document.createElement("div");
			const chatHistoryStore = createSingleConversationHistoryStore();
			mountChatApp(root, {
				conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			});

			await vi.waitFor(() => {
				expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
					"工作搭子",
				);
			});

			openSessionContextMenu(root, "session-1", {
				clientX: 244,
				clientY: 128,
			});
			expect(root.querySelector(".pet-chat-history__menu"), dismissCase.name).not.toBeNull();

			dismissCase.dismiss(root);

			expect(root.querySelector(".pet-chat-history__menu"), dismissCase.name).toBeNull();
			expect(
				root
					.querySelector('[data-chat-session-row][data-chat-session-id="session-1"]')
					?.getAttribute("aria-expanded"),
				dismissCase.name,
			).toBe("false");
		}
	});

	it("replaces the WebView context menu inside the message area", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createSingleConversationHistoryStore();
		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages] .pet-chat-message__content")?.textContent).toContain("今天一起工作吗？");
		});

		const content = root.querySelector<HTMLElement>("[data-chat-messages] .pet-chat-message__content")!;
		expect(content.isConnected).toBe(true);
		const range = document.createRange();
		range.selectNodeContents(content);
		document.getSelection()!.removeAllRanges();
		document.getSelection()!.addRange(range);

		// WKWebView 的右键 mousedown 会清掉选区；消息区在有选区时阻止默认以保住高亮。
		const rightPress = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2 });
		content.dispatchEvent(rightPress);
		expect(rightPress.defaultPrevented).toBe(true);

		const contextMenu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 320, clientY: 160 });
		content.dispatchEvent(contextMenu);

		// 消息区自己接管 right click，原生 Look Up / Inspect Element 菜单不再出现。
		expect(contextMenu.defaultPrevented).toBe(true);
		expect(document.querySelector("[data-chat-text-menu]")).not.toBeNull();

		// 会话行已经拥有自己的菜单，消息区绑定让位而不是叠加第二层菜单。
		findSessionRowByDataset(root, "session-1").dispatchEvent(
			new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 244, clientY: 128 }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();
		expect(document.querySelector("[data-chat-text-menu]")).toBeNull();

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
		document.getSelection()?.removeAllRanges();
		root.remove();
	});

	it("keeps menu actions clickable while outside interactions dismiss the row context menu", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		openSessionContextMenu(root, "session-1", {
			clientX: 244,
			clientY: 128,
		});
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")?.click();

		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		expect(root.querySelector("[data-chat-rename-dialog]")).not.toBeNull();
		expect(root.querySelector(".pet-ui-modal[data-chat-rename-dialog]")).not.toBeNull();
		expect(root.querySelector("[data-chat-rename-form]")?.classList.contains("pet-ui-dialog")).toBe(true);
		expect(
			root.querySelector("[data-chat-rename-input]")?.classList.contains("pet-ui-text-input"),
		).toBe(true);
		expect(
			root.querySelector("[data-chat-rename-input]")?.closest(".pet-ui-compact-field"),
		).not.toBeNull();
		expect(
			root.querySelector("button[data-chat-rename-cancel]")?.classList.contains("pet-ui-button--ghost"),
		).toBe(true);
		expect(
			root.querySelector("[data-chat-rename-save]")?.classList.contains("pet-ui-button--primary"),
		).toBe(true);
		expect(root.querySelector<HTMLInputElement>("[data-chat-rename-input]")?.value).toBe(
			"工作搭子",
		);
	});

	it("focuses the session menu after right-click and restores the row on Escape (ZP-2026-0097.5 keyboard)", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();
		expect(document.activeElement?.tagName).not.toBe("BODY");
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
		);
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-delete]"));
		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
		);
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));
		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
		);
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-delete]"));
		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }),
		);
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		const restoredRow = root.querySelector<HTMLButtonElement>(
			'[data-chat-session-row][data-chat-session-id="session-1"]',
		);
		expect(restoredRow).not.toBeNull();
		expect(document.activeElement).toBe(restoredRow);
	});

	it("closes the session menu on Tab without trapping focus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));

		const tabEvent = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
		document.activeElement!.dispatchEvent(tabEvent);
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-chat-session-row][data-chat-session-id="session-1"]'),
		);
		// Tab must keep its default focus movement from the restored row.
		expect(tabEvent.defaultPrevented).toBe(false);
	});

	it("opens the session menu from keyboard ContextMenu and Shift+F10 with first item focused", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		const row = root.querySelector<HTMLButtonElement>(
			'[data-chat-session-row][data-chat-session-id="session-1"]',
		)!;
		row.focus();
		row.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();

		const freshRow = root.querySelector<HTMLButtonElement>(
			'[data-chat-session-row][data-chat-session-id="session-1"]',
		)!;
		freshRow.focus();
		freshRow.dispatchEvent(
			new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));
	});

	it.each(["classic", "rail-stage"] as const)("returns focus to the session row after the rename and delete dialogs close in %s layout", async (layoutVariant) => {
		if (layoutVariant === "rail-stage") {
			vi.stubGlobal("innerWidth", 560);
			vi.stubGlobal("innerHeight", 420);
		}
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant,
		});
		if (layoutVariant === "rail-stage") {
			root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]")!.click();
			root.querySelector<HTMLButtonElement>('[data-chat-companion-presence-target="history"]')!.click();
		}

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")?.click();
		const renameInput = root.querySelector<HTMLInputElement>("[data-chat-rename-input]");
		expect(renameInput).not.toBeNull();
		expect(document.activeElement).toBe(renameInput);

		renameInput!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector("[data-chat-rename-dialog]")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-chat-session-row][data-chat-session-id="session-1"]'),
		);
		expect(root.querySelector<HTMLElement>(".pet-chat-shell")?.dataset.chatSidebarCollapsed).toBe("false");

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		const deletePanel = root.querySelector<HTMLElement>("[data-chat-delete-dialog] [role='dialog']");
		expect(deletePanel).not.toBeNull();

		deletePanel!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector("[data-chat-delete-dialog]")).toBeNull();
		expect(document.activeElement).toBe(
			root.querySelector('[data-chat-session-row][data-chat-session-id="session-1"]'),
		);
		expect(root.querySelector<HTMLElement>(".pet-chat-shell")?.dataset.chatSidebarCollapsed).toBe("false");
	});

	it("restores focus for session ids containing selector-breaking characters", async () => {
		const sessionId = 'sess"ion-1';
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			activeSessionId: sessionId,
			sessions: [
				{
					id: sessionId,
					title: "工作搭子",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					messages: [],
				},
			],
		});

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		// The shared openSessionContextMenu helper builds selectors from the id;
		// quote-bearing ids must go through dataset matching instead.
		const row = findSessionRowByDataset(root, sessionId);
		row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 244, clientY: 128 }));
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		expect((document.activeElement as HTMLElement).dataset.chatSessionId).toBe(sessionId);
	});

	it("prefers the search-list row for focus restore while the search dialog is open", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createSingleConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});
		const searchRow = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"))
			.find((candidate) => candidate.closest("[data-chat-session-search-dialog]"))!;

		searchRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 244, clientY: 128 }));
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();
		expect(document.activeElement).toBe(root.querySelector("[data-chat-session-rename]"));

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		expect(document.activeElement?.tagName).not.toBe("BODY");
		expect(document.activeElement?.closest("[data-chat-session-search-dialog]")).not.toBeNull();
		expect((document.activeElement as HTMLElement).dataset.chatSessionId).toBe("session-1");

		// The same restore must skip rows behind an inert (collapsed) sidebar.
		root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]")!.click();
		expect(root.querySelector("[data-chat-history-panel]")?.hasAttribute("inert")).toBe(true);

		const collapsedSearchRow = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"))
			.find((candidate) => candidate.closest("[data-chat-session-search-dialog]"))!;
		collapsedSearchRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 244, clientY: 128 }));
		expect(root.querySelector(".pet-chat-history__menu")).not.toBeNull();

		document.activeElement!.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
		expect(root.querySelector(".pet-chat-history__menu")).toBeNull();
		expect(document.activeElement?.closest("[data-chat-session-search-dialog]")).not.toBeNull();
		expect(document.activeElement?.closest("[inert]")).toBeNull();
	});

	it("removes the document search Escape capture on dispose so stale mounts stay inert", async () => {
		const staleRoot = document.createElement("div");
		document.body.append(staleRoot);
		const staleController = mountChatApp(staleRoot, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createSingleConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => {
			expect(staleRoot.querySelector("[data-chat-history-panel]")?.textContent).toContain("工作搭子");
		});
		staleRoot.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(staleRoot.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});

		// 重复 dispose 必须安全；此后旧实例不再响应 document 捕获的 Escape。
		staleController.dispose();
		staleController.dispose();

		const liveRoot = document.createElement("div");
		document.body.append(liveRoot);
		mountChatApp(liveRoot, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createSingleConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => {
			expect(liveRoot.querySelector("[data-chat-history-panel]")?.textContent).toContain("工作搭子");
		});
		liveRoot.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(liveRoot.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

		// 只有当前实例响应：live 关闭搜索对话框，已卸载实例的对话框保持原状。
		await vi.waitFor(() => {
			expect(liveRoot.querySelector("[data-chat-session-search-dialog]")).toBeNull();
		});
		expect(staleRoot.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
	});

	it("releases the document search Escape capture on pagehide", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createSingleConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("工作搭子");
		});
		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")!.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
		});

		window.dispatchEvent(new Event("pagehide"));

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
		expect(root.querySelector("[data-chat-session-search-dialog]")).not.toBeNull();
	});

	it("restores row focus after deleting a hydrated session", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createTwoConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"周末计划",
			);
		});

		openSessionContextMenu(root, "session-2", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		expect(root.querySelector("[data-chat-delete-dialog]")).toBeNull();
		await vi.waitFor(() => {
			expect(root.querySelector('[data-chat-session-row][data-chat-session-id="session-2"]')).toBeNull();
		});
		expect(document.activeElement?.tagName).not.toBe("BODY");
		expect((document.activeElement as HTMLElement).dataset.chatSessionId).toBe("session-1");
	});

	it("restores row focus after deleting the active session that needs async hydration", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createTwoConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"周末计划",
			);
		});

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		// The next active session hydrates asynchronously and re-renders; the
		// final render must leave focus on its row, not on <body>.
		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
			expect(document.activeElement?.tagName).not.toBe("BODY");
			expect((document.activeElement as HTMLElement).dataset.chatSessionId).toBe("session-2");
		});
	});

	it("does not steal row focus back after deferred hydration when the user focused another control", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createTwoConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"周末计划",
			);
		});

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		// The user moves into the composer while the next active session is
		// still hydrating; "focus fell to <body> after the final render" must
		// not be read as "nobody moved focus" and steal the row back.
		const composer = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		expect(composer).not.toBeNull();
		composer.focus();
		expect(document.activeElement).toBe(composer);

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
		});
		expect(
			root.querySelector('[data-chat-session-row][data-chat-session-id="session-2"]'),
		).not.toBeNull();
		expect((document.activeElement as HTMLElement).dataset.chatSessionId).not.toBe("session-2");
	});

	it("does not restore the deleted-flow row when another session becomes active during deferred hydration", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const chatHistoryStore = createTwoConversationHistoryStore();

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			layoutVariant: "classic",
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"周末计划",
			);
		});

		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		// The user starts a new session while the deleted flow's next session
		// is still hydrating; the restore must not pull focus to that row.
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")!.click();

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
		});
		expect(
			root.querySelector('[data-chat-session-row][data-chat-session-id="session-2"]'),
		).not.toBeNull();
		expect((document.activeElement as HTMLElement).dataset.chatSessionId).not.toBe("session-2");
	});

	it("does not repaint a disposed chat after delete hydration settles", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const controller = mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(createTwoConversationHistoryStore()),
			layoutVariant: "classic",
		});
		await vi.waitFor(() => expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("周末计划"));
		openSessionContextMenu(root, "session-1", { clientX: 244, clientY: 128 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();
		controller.dispose();
		root.textContent = "next surface";
		await vi.advanceTimersByTimeAsync(0);
		expect(root.textContent).toBe("next surface");
	});

	it("renames a conversation title without changing its messages", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "工作搭子",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "今天一起工作吗？",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "当然，我们一起工作。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"工作搭子",
			);
		});

		openSessionContextMenu(root, "session-1");
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")?.click();

		const input = root.querySelector<HTMLInputElement>("[data-chat-rename-input]");
		if (!input) {
			throw new Error("Expected rename input to mount");
		}

		expect(input.value).toBe("工作搭子");
		input.value = "午后陪伴";
		root
			.querySelector<HTMLFormElement>("[data-chat-rename-form]")
			?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

		await vi.waitFor(() => {
			expect(chatHistoryStore.getSnapshot().sessions[0]?.title).toBe("午后陪伴");
		});
		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions[0]?.title).toBe("午后陪伴");
		expect(snapshot.sessions[0]?.messages.map((message) => message.content)).toEqual([
			"今天一起工作吗？",
			"当然，我们一起工作。",
		]);
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
			"午后陪伴",
		);
	});

	it("confirms deleting the current conversation and switches to the next recent one", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "第一段对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:04:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "第一段对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "第一段回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "第二段对话",
					createdAt: "2026-04-30T10:02:00.000Z",
					updatedAt: "2026-04-30T10:03:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							role: "user",
							content: "第二段对话",
							createdAt: "2026-04-30T10:02:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							role: "assistant",
							content: "第二段回复",
							createdAt: "2026-04-30T10:03:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"第一段对话",
			);
		});
		openSessionContextMenu(root, "session-1");
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		expect(root.querySelector("[data-chat-delete-dialog]")?.textContent).toContain(
			"第一段对话",
		);
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		await vi.waitFor(() => {
			expect(chatHistoryStore.getSnapshot().sessions.map((session) => session.id)).toEqual(["session-2"]);
		});
		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions.map((session) => session.id)).toEqual(["session-2"]);
		expect(snapshot.activeSessionId).toBe("session-2");
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第二段对话",
			);
		});
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第一段对话",
		);
	});

	it("deletes a non-current conversation without clearing the active draft", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "当前对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:04:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "当前对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "当前回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "旧对话",
					createdAt: "2026-04-30T09:00:00.000Z",
					updatedAt: "2026-04-30T09:01:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							role: "user",
							content: "旧对话",
							createdAt: "2026-04-30T09:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							role: "assistant",
							content: "旧回复",
							createdAt: "2026-04-30T09:01:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"旧对话",
			);
		});
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) {
			throw new Error("Expected chat input to mount");
		}

		input.value = "这条草稿还没发";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		openSessionContextMenu(root, "session-2");
		root
			.querySelector<HTMLButtonElement>(
				'[data-chat-session-delete][data-chat-session-id="session-2"]',
			)
			?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		await vi.waitFor(() => {
			expect(chatHistoryStore.getSnapshot().sessions.map((session) => session.id)).toEqual(["session-1"]);
		});
		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions.map((session) => session.id)).toEqual(["session-1"]);
		expect(snapshot.activeSessionId).toBe("session-1");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe(
			"这条草稿还没发",
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
			"当前对话",
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"旧对话",
		);
	});

	it("creates a fresh blank conversation after deleting the last one", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "最后一段对话",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "最后一段对话",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "最后一段回复",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
				"最后一段对话",
			);
		});
		openSessionContextMenu(root, "session-1");
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")?.click();

		await vi.waitFor(() => {
			const snapshot = chatHistoryStore.getSnapshot();
			expect(snapshot.sessions).toHaveLength(1);
			expect(snapshot.sessions[0]?.id).not.toBe("session-1");
		});
		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions).toHaveLength(1);
		expect(snapshot.sessions[0]?.id).not.toBe("session-1");
		expect(snapshot.sessions[0]?.title).toBe("未命名会话");
		expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(1);
		expect(root.querySelector("[data-chat-empty-note]")?.textContent).toContain(
			"今天想聊什么？",
		);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"最后一段对话",
		);
	});

	it("renders custom conversation titles as escaped text in menus and dialogs", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore({
			schemaVersion: 1,
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "安全标题",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							role: "user",
							content: "安全标题",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							role: "assistant",
							content: "收到。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore) });

		await vi.waitFor(() => expect(currentSessionId(root)).toBe("session-1"));
		openSessionContextMenu(root, "session-1");
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")?.click();

		const input = root.querySelector<HTMLInputElement>("[data-chat-rename-input]");
		if (!input) {
			throw new Error("Expected rename input to mount");
		}

		input.value = '<img src="x" onerror="alert(1)">';
		root
			.querySelector<HTMLFormElement>("[data-chat-rename-form]")
			?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

		expect(root.querySelector("[data-chat-history-section] img")).toBeNull();
		expect(root.querySelector("[data-chat-history-section]")?.textContent).toContain(
			'<img src="x" onerror="alert(1)">',
		);

		openSessionContextMenu(root, "session-1");
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")?.click();

		expect(root.querySelector("[data-chat-delete-dialog]")?.textContent).toContain(
			'<img src="x" onerror="alert(1)">',
		);
		expect(root.querySelector("[data-chat-delete-dialog] img")).toBeNull();
	});

	it("keeps the top intro focused without quick starter prompt buttons", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		expect(root.querySelector("[data-chat-suggestion]")).toBeNull();
		expect(root.querySelector("[data-chat-composer-surface]")).not.toBeNull();
		expect(root.querySelector("[data-chat-composer-toolbar]")).not.toBeNull();
		expect(root.querySelector("[data-chat-composer-context]")).toBeNull();
		expect(root.querySelector("[data-chat-composer-status]")).toBeNull();
		expect(root.querySelector("[data-chat-model-label]")?.textContent).toContain(
			"本地模拟 · 未连接 AI",
		);
		expect(root.querySelector(".pet-chat-composer__mode-mark")).toBeNull();
		expect(root.querySelector("[data-chat-attach]")?.getAttribute("aria-label")).toBe(
			"添加附件或资料",
		);
		expect(input.value).toBe("");
		expect(send.disabled).toBe(true);
		expect(send.getAttribute("aria-label")).toBe("发送消息");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);
	});

	it("keeps send disabled for blank input and enables it for text", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		expect(send.disabled).toBe(true);
		input.value = "   ";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(send.disabled).toBe(true);
		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(send.disabled).toBe(false);
	});

	it("selects image attachments, renders previews, and removes a draft", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [
				{
					id: "vision-openai-compatible",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o-mini",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-4o-mini",
							enabled: true,
							source: "manual",
							supportsVision: true,
						},
					],
				},
			],
		});
		mountChatApp(root, {
			aiSettingsStore,
			createResponder: async () => () => streamEvents([]),
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
			new File(["second"], "second.webp", { type: "image/webp" }),
		]);

		expect(root.querySelectorAll("[data-chat-attachment-id]")).toHaveLength(4);
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("first.png");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("second.webp");
		expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(false);

		root.querySelector<HTMLButtonElement>("[data-chat-remove-attachment]")?.click();

		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).not.toContain("first.png");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("second.webp");
	});

	it("retains each session's text, image drafts, and validation notice across session switches", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [{
				id: "vision-openai-compatible",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				models: [{ id: "gpt-4o-mini", enabled: true, supportsVision: true }],
			}],
		});
		mountChatApp(root, {
			aiSettingsStore,
			conversationStore: createConversationStoreFromPetChatHistoryStore(createTwoConversationHistoryStore()),
		});

		await vi.waitFor(() => expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2));
		const firstSessionId = currentSessionId(root);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");
		input.value = "A 会话的未发送草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await selectChatAttachment(root, [new File(["image"], "a.png", { type: "image/png" })]);
		await selectChatAttachment(root, [new File(["bad"], "notes.txt", { type: "text/plain" })]);
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("a.png");
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");

		const secondSessionId = firstSessionId === "session-1" ? "session-2" : "session-1";
		findSessionRowByDataset(root, secondSessionId).click();
		expect(currentSessionId(root)).toBe(secondSessionId);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
		expect(root.querySelector("[data-chat-attachment-drafts]")).toBeNull();
		input.value = "B 会话的未发送草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		findSessionRowByDataset(root, firstSessionId).click();
		expect(currentSessionId(root)).toBe(firstSessionId);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("A 会话的未发送草稿");
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("a.png");
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");
	});

	it("keeps an attachment that finishes reading after switching sessions", async () => {
		let releaseRead: (() => void) | undefined;
		class DeferredFileReader {
			result: string | ArrayBuffer | null = null;
			private listeners = new Map<string, Array<() => void>>();

			addEventListener(type: string, listener: () => void): void {
				this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
			}

			readAsDataURL(file: File): void {
				this.result = `data:${file.type};base64,${btoa(file.name)}`;
				releaseRead = () => this.listeners.get("load")?.forEach((listener) => listener());
			}
		}
		vi.stubGlobal("FileReader", DeferredFileReader);

		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [{
				id: "vision-openai-compatible",
				providerId: "openai-compatible",
				baseURL: "http://localhost:11434/v1",
				modelId: "gpt-4o-mini",
				apiFormat: "openai-responses",
				models: [{ id: "gpt-4o-mini", enabled: true, supportsVision: true }],
			}],
		});
		mountChatApp(root, {
			aiSettingsStore,
			conversationStore: createConversationStoreFromPetChatHistoryStore(createTwoConversationHistoryStore()),
		});
		await vi.waitFor(() => expect(root.querySelectorAll("[data-chat-session-row]")).toHaveLength(2));
		const firstSessionId = currentSessionId(root);
		const secondSessionId = firstSessionId === "session-1" ? "session-2" : "session-1";
		const input = root.querySelector<HTMLInputElement>("[data-chat-attachment-input]");
		if (!input) throw new Error("Expected attachment input");
		setInputFiles(input, [new File(["image"], "late.png", { type: "image/png" })]);
		input.dispatchEvent(new Event("change", { bubbles: true }));
		findSessionRowByDataset(root, secondSessionId).click();
		releaseRead?.();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-attachment-drafts]")).toBeNull());

		findSessionRowByDataset(root, firstSessionId).click();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("late.png"));
	});

	it("starts a blank session without discarding an unsent draft", async () => {
		const root = document.createElement("div");
		mountChatApp(root);
		const firstSessionId = currentSessionId(root);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) throw new Error("Expected chat input");

		input.value = "留在 A 会话里的草稿";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-new-session]")?.click();

		const secondSessionId = currentSessionId(root);
		expect(secondSessionId).not.toBe(firstSessionId);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
		findSessionRowByDataset(root, firstSessionId).click();
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("留在 A 会话里的草稿");
	});

	it("moves focus from the attachment button into its menu", () => {
		const root = document.createElement("div");
		document.body.append(root);
		mountChatApp(root);

		const attach = root.querySelector<HTMLButtonElement>("[data-chat-attach]");
		if (!attach) {
			throw new Error("Expected attachment button to mount");
		}

		attach.focus();
		expect(document.activeElement).toBe(attach);

		attach.click();

		expect(document.activeElement).toBe(root.querySelector('[data-chat-add-image]'));
	});

	it("traces image request assembly without exposing attachment data URLs", async () => {
		const root = document.createElement("div");
		let traceEventId = 0;
		const traceStore = createAiChatTraceStore({
			createId: () => `trace-event-${++traceEventId}`,
			now: () => new Date("2026-06-01T00:00:00.000Z"),
		});
		const submittedMessages: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "vision-openai-compatible",
			configurations: [
				{
					id: "vision-openai-compatible",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o-mini",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-4o-mini",
							enabled: true,
							source: "manual",
							supportsVision: true,
						},
					],
				},
			],
		});
		mountChatApp(root, {
			aiSettingsStore,
			traceStore,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "看看这张图";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(submittedMessages).toHaveLength(1);
		});
		expect(JSON.stringify(submittedMessages)).toContain("data:image/png;base64,Zmlyc3QucG5n");
		expect(traceStore.listRecent()).toContainEqual(
			expect.objectContaining({
				traceId: `chat:${currentSessionId(root)}:${visibleMessageId(root)}`,
				step: "request-assembly",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				result: "ok",
				payloadSummary: expect.objectContaining({
					visibleMessageCount: 1,
					userImagePartCount: 1,
					imageMediaTypes: ["image/png"],
					imageSizeBytes: [5],
					imageDimensions: ["640x480"],
					imageHasDataUrl: [true],
				}),
			}),
		);
		expect(JSON.stringify(traceStore.listRecent())).not.toContain("Zmlyc3QucG5n");
	});

	it("keeps image draft recoverable when the active model lacks vision support", async () => {
		const root = document.createElement("div");
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "text-openai",
			configurations: [
				{
					id: "text-openai",
					providerId: "openai",
					modelId: "gpt-4o-mini",
					models: [
						{
							id: "gpt-4o-mini",
							enabled: true,
							source: "manual",
							supportsVision: false,
						},
					],
				},
			],
		});
		const respond = vi.fn(() => streamEvents([]));
		mountChatApp(root, {
			aiSettingsStore,
			respond,
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这张图能看吗";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		expect(send.disabled).toBe(true);
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		send.click();

		expect(respond).not.toHaveBeenCalled();
		expect(root.querySelector("[data-chat-attachment-drafts]")?.textContent).toContain("first.png");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("这张图能看吗");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);
	});

	it("keeps image drafts blocked for multimodal-looking model ids without verified vision metadata (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const respond = vi.fn(() => streamEvents([]));
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible-gpt-55",
			configurations: [
				{
					id: "openai-compatible-gpt-55",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-5.5",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-5.5",
							enabled: true,
							source: "remote",
						},
					],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			respond,
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这张图怎么处理？";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		// 能力未知（远端发现未报告 supportsVision）不再按模型名猜测放行图片。
		expect(send.disabled).toBe(true);
		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("当前模型还不能看图");
		send.click();
		expect(respond).not.toHaveBeenCalled();
	});

	it("sends image drafts once discovery metadata verifies vision support (ZP-2026-0088)", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible-gpt-55",
			configurations: [
				{
					id: "openai-compatible-gpt-55",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-5.5",
					apiFormat: "openai-responses",
					models: [
						{
							id: "gpt-5.5",
							enabled: true,
							source: "remote",
							supportsVision: true,
						},
					],
				},
			],
		});

		mountChatApp(root, {
			aiSettingsStore,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "session-1",
						messageId: input.messageId ?? "message-1",
					},
				]);
			},
		});

		await selectChatAttachment(root, [
			new File(["first"], "first.png", { type: "image/png" }),
		]);
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这张图怎么处理？";
		input.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-attachment-notice]")).toBeNull();
		expect(send.disabled).toBe(false);
		send.click();

		await vi.waitFor(() => {
			expect(submittedMessages).toHaveLength(1);
		});
		expect(submittedMessages[0]).toEqual([
			{
				role: "user",
				content: "这张图怎么处理？",
				parts: [
					{ type: "text", text: "这张图怎么处理？" },
					expect.objectContaining({
						type: "image",
						mediaType: "image/png",
						name: "first.png",
						dataUrl: "data:image/png;base64,Zmlyc3QucG5n",
					}),
				],
			},
		]);
	});

	it("shows recoverable validation feedback for unsupported image attachments", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		await selectChatAttachment(root, [
			new File(["not-image"], "motion.gif", { type: "image/gif" }),
		]);

		expect(root.querySelector("[data-chat-attachment-notice]")?.textContent).toContain("只支持 PNG、JPEG 或 WebP 图片");
		expect(root.querySelector("[data-chat-attachment-drafts]")).toBeNull();
		expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(true);
	});

	it("adds a user message, typing state, and simulated pet reply", async () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		expect(input.value).toBe("");
		expect(send.disabled).toBe(true);
		expect(root.querySelector("[data-chat-send]")?.textContent).toContain(
			"思考中",
		);
		expect(root.textContent).toContain("今天一起工作吗？");
		expect(root.querySelector('[data-chat-message="user"]')?.getAttribute("aria-label")).toBe("你的消息");
		expect(root.querySelector("[data-chat-typing]")?.getAttribute("aria-label")).toBe("猫娘小Z正在回复");
		expect(root.querySelector(".pet-chat-message__avatar")).toBeNull();
		expect(root.querySelector("[data-chat-typing]")?.textContent).toContain(
			"正在想怎么回答",
		);

		await vi.advanceTimersByTimeAsync(650);

		expect(root.querySelector("[data-chat-typing]")).toBeNull();
		expect(root.textContent).toContain(
			"我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
		);
	});

	it("routes user messages through an injected AI chat responder", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];
		const onPresenceFeedback = vi.fn();

		mountChatApp(root, {
			onPresenceFeedback,
			respond(input) {
				submittedMessages.push(input.messages);
				return streamEvents([
					{
						type: "chat-started",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						suiteId: "current-suite",
						providerId: "openai",
						modelId: "gpt-4o-mini",
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "当然，",
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "我们一起工作。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "今天一起工作吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		expect(root.querySelector("[data-chat-typing]")?.textContent).toContain(
			"正在想怎么回答",
		);

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
			expect(root.textContent).toContain("当然，我们一起工作。");
		});
		expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
			type: "presence-started",
			slot: "thinking",
			conversationId: currentSessionId(root),
			messageId: visibleMessageId(root),
			turnId: expect.any(String),
		}));
		expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
			type: "presence-ended",
			slot: "thinking",
			conversationId: currentSessionId(root),
			messageId: visibleMessageId(root),
			reason: "first-text-delta",
			turnId: expect.any(String),
		}));
		expect(submittedMessages).toEqual([
			[
				{
					role: "user",
					content: "今天一起工作吗？",
				},
			],
		]);
		expect(root.querySelector("[data-chat-header-summary], [data-chat-preview-mode]")).toBeNull();
		expect(root.querySelector("[data-chat-status]")).toBeNull();
		expect(root.querySelector("[data-chat-runtime-status]")).toBeNull();
	});

	it("keeps replies independent when switching sessions and stops only the selected session", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-a",
			sessions: ["session-a", "session-b"].map((id, index) => ({
				id,
				suiteId: "suite",
				title: id.toUpperCase(),
				titleSource: "user-renamed" as const,
				createdAt: new Date(1_700_000_000_000 + index).toISOString(),
				updatedAt: new Date(1_700_000_000_000 + index).toISOString(),
				currentMessageId: `${id}-seed`,
				messages: [{
					id: `${id}-seed`,
					sessionId: id,
					role: "user" as const,
					content: `prior ${id}`,
					createdAt: new Date(1_700_000_000_000 + index).toISOString(),
					includeInAiHistory: true,
				}],
			})),
		});
		const releases = new Map<string, () => void>();
		const signals = new Map<string, AbortSignal>();
		const submittedConversationIds: string[] = [];
		const controller = mountChatApp(root, {
			conversationStore,
			companionIdentity: { name: "Test pet", suiteId: "suite" },
			respond: (input) => (async function* () {
				const conversationId = input.conversationId!;
				submittedConversationIds.push(conversationId);
				signals.set(conversationId, input.signal!);
				yield { type: "chat-started" as const, conversationId, messageId: input.messageId!, suiteId: "suite", providerId: "mock", modelId: "mock" };
				yield { type: "chat-text-delta" as const, conversationId, messageId: input.messageId!, delta: `${conversationId}-partial` };
				await new Promise<void>((resolve) => releases.set(conversationId, resolve));
				yield { type: "chat-text-delta" as const, conversationId, messageId: input.messageId!, delta: `${conversationId}-final` };
				yield { type: "chat-completed" as const, conversationId, messageId: input.messageId! };
			})(),
		});

		await vi.waitFor(() => expect(root.querySelectorAll("[data-chat-session-row]").length).toBeGreaterThanOrEqual(2));
		const firstInput = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		firstInput.value = "first work";
		firstInput.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		const firstSessionId = currentSessionId(root);
		await vi.waitFor(() => expect(releases.has(firstSessionId)).toBe(true));
		expect(signals.get(firstSessionId)?.aborted).toBe(false);

		const secondSessionId = "session-b";
		findSessionRowByDataset(root, secondSessionId).click();
		expect(currentSessionId(root)).toBe(secondSessionId);
		await vi.waitFor(() => expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("prior session-b"));
		expect(root.querySelector("[data-chat-stop]")).toBeNull();
		const secondInput = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		secondInput.value = "second work";
		secondInput.dispatchEvent(new Event("input", { bubbles: true }));
		await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>("[data-chat-send]")?.disabled).toBe(false));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(submittedConversationIds).toContain(secondSessionId));
		await vi.waitFor(() => expect(releases.has(secondSessionId)).toBe(true));
		expect(signals.get(firstSessionId)?.aborted).toBe(false);
		expect(root.querySelector("[data-chat-stop]")).not.toBeNull();

		const nextDraft = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		nextDraft.value = "work to send later";
		nextDraft.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-stop]")!.click();
		await vi.waitFor(() => expect(signals.get(secondSessionId)?.aborted).toBe(true));
		expect(signals.get(firstSessionId)?.aborted).toBe(false);
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("work to send later");

		findSessionRowByDataset(root, firstSessionId).click();
		expect(root.querySelector("[data-chat-typing]")).not.toBeNull();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-stop]")).not.toBeNull());
		expect(root.textContent).toContain(`${firstSessionId}-partial`);
		expect(root.textContent).not.toContain(`${secondSessionId}-partial`);
		releases.get(firstSessionId)?.();
		await vi.waitFor(() => expect(root.textContent).toContain(`${firstSessionId}-final`));
		controller.dispose();
	});

	it("serializes working presence cleanup before the round's final expression", async () => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const dispatchOrder: string[] = [];

		mountChatApp(root, {
			onPresenceFeedback(signal) {
				dispatchOrder.push(`${signal.type}:${signal.slot}`);
			},
			onPetActionSuggested(event) {
				dispatchOrder.push(`action:${event.intent.actionToken}`);
			},
			respond(input) {
				const conversationId = input.conversationId ?? "missing-conversation";
				const messageId = input.messageId ?? "missing-message";
				return streamEvents([
					{ type: "chat-execution-started", conversationId, messageId, executionId: "work-1", category: "work" },
					{ type: "chat-execution-ended", conversationId, messageId, executionId: "work-1", category: "work", outcome: "succeeded" },
					{ type: "chat-execution-started", conversationId, messageId, executionId: "work-2", category: "work" },
					{ type: "chat-execution-ended", conversationId, messageId, executionId: "work-2", category: "work", outcome: "succeeded" },
					{
						type: "pet-action-suggested",
						conversationId,
						messageId,
						intent: {
							schemaVersion: 1,
							conversationId,
							suiteId: "default-suite",
							source: "llm-tool-call",
							reason: "assistant-reply",
							actionToken: "expression-happy",
						},
					},
					{ type: "chat-text-delta", conversationId, messageId, delta: "完成啦" },
					{ type: "chat-completed", conversationId, messageId },
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) throw new Error("Expected chat composer controls to mount");

		input.value = "完成后做个表情";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(0);
		expect(root.textContent).toContain("完成啦");
		expect(dispatchOrder).toEqual([
			"presence-started:thinking", "presence-ended:thinking", "presence-started:working",
		]);
		await vi.advanceTimersByTimeAsync(1381);
		await vi.waitFor(() => {
			expect(dispatchOrder).toEqual([
				"presence-started:thinking",
				"presence-ended:thinking",
				"presence-started:working",
				"presence-ended:working",
				"action:expression-happy",
			]);
		});
		expect(root.textContent).toContain("完成啦");
	});

	it.each(["cancel", "suite", "dispose", "pagehide"] as const)("%s clears working between tools and round completion", async (operation) => {
		vi.useFakeTimers();
		const root = document.createElement("div");
		const onPresenceFeedback = vi.fn();
		const onPetActionSuggested = vi.fn();
		let releaseReply!: () => void;
		const replyGate = new Promise<void>((resolve) => { releaseReply = resolve; });
		const controller = mountChatApp(root, {
			onPresenceFeedback,
			onPetActionSuggested,
			async *respond(input) {
				const conversationId = input.conversationId!;
				const messageId = input.messageId!;
				yield { type: "chat-execution-started", conversationId, messageId, executionId: "work", category: "work" };
				yield { type: "chat-execution-ended", conversationId, messageId, executionId: "work", category: "work", outcome: "succeeded" };
				yield { type: "chat-text-delta", conversationId, messageId, delta: "文件完成" };
				await replyGate;
				yield { type: "chat-completed", conversationId, messageId };
			},
		});
		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		input.value = "创建文件";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.advanceTimersByTimeAsync(36);
		expect(root.textContent).toContain("文件完成");
		expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: "presence-started", slot: "working" }));
		if (operation === "cancel") controller.cancelReply();
		if (operation === "suite") controller.setCompanionIdentity({ suiteId: "next-suite" });
		if (operation === "dispose") controller.dispose();
		if (operation === "pagehide") window.dispatchEvent(new Event("pagehide"));
		await vi.advanceTimersByTimeAsync(0);
		expect(onPresenceFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ type: "presence-ended", slot: "working" }));
		const callCount = onPresenceFeedback.mock.calls.length;
		releaseReply();
		await vi.advanceTimersByTimeAsync(2000);
		expect(onPresenceFeedback).toHaveBeenCalledTimes(callCount);
		expect(onPetActionSuggested).not.toHaveBeenCalled();
		controller.dispose();
	});

	it("emits thinking presence as soon as a user message enters the local reply lifecycle", async () => {
		const root = document.createElement("div");
		const onPresenceFeedback = vi.fn();
		let traceEventId = 0;
		const traceStore = createAiChatTraceStore({
			createId: () => `trace-event-${++traceEventId}`,
			now: () => new Date("2026-06-01T00:00:00.000Z"),
		});
		let releaseResponder: (() => void) | undefined;
		const responderCanContinue = new Promise<void>((resolve) => {
			releaseResponder = resolve;
		});

		mountChatApp(root, {
			onPresenceFeedback,
			traceStore,
			async *respond(input) {
				await responderCanContinue;
				yield {
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				};
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "先想一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(onPresenceFeedback).toHaveBeenCalledWith(expect.objectContaining({
				type: "presence-started",
				slot: "thinking",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				turnId: expect.any(String),
			}));
		});
		expect(traceStore.listRecent()).toEqual(expect.arrayContaining([
			expect.objectContaining({
				traceId: `chat:${currentSessionId(root)}:${visibleMessageId(root)}`,
				step: "chat-lifecycle",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				result: "ok",
				payloadSummary: expect.objectContaining({
					eventType: "chat-started",
					providerId: "local",
					modelId: "local",
				}),
			}),
			expect.objectContaining({
				traceId: `chat:${currentSessionId(root)}:${visibleMessageId(root)}`,
				step: "presence-routed",
				conversationId: currentSessionId(root),
				messageId: visibleMessageId(root),
				result: "ok",
				payloadSummary: expect.objectContaining({
					eventType: "chat-started",
					signalType: "presence-started",
					slot: "thinking",
				}),
			}),
		]));

		releaseResponder?.();
	});

	it("routes thinking presence to the embedded companion stage before falling back to the main window callback", async () => {
		const root = document.createElement("div");
		const onPresenceFeedback = vi.fn();
		const traceStore = createAiChatTraceStore();
		const storage = { getItem: vi.fn(() => null) };
		let releaseResponder: (() => void) | undefined;
		const responderCanContinue = new Promise<void>((resolve) => {
			releaseResponder = resolve;
		});

		mountChatApp(root, {
			onPresenceFeedback,
			traceStore,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			async *respond(input) {
				await responderCanContinue;
				yield {
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				};
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "先想一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(traceStore.listRecent().some((event) => event.step === "adapter-dispatch")).toBe(true);
		});
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage] .pet-stage")?.getAttribute("data-pet-applied-action-id")).toBe("thinking-tilt");
		});
		expect(traceStore.listRecent()).toEqual(expect.arrayContaining([
			expect.objectContaining({
				sourceWindow: "chat",
				step: "adapter-dispatch",
				result: "ok",
				payloadSummary: expect.objectContaining({
					status: "accepted",
					targetWindow: "pet-chat",
				}),
			}),
			expect.objectContaining({
				sourceWindow: "chat",
				step: "runtime-command",
				result: "ok",
				payloadSummary: expect.objectContaining({
					actionToken: "feedback-thinking",
					targetWindow: "pet-chat",
				}),
			}),
		]));
		expect(onPresenceFeedback).not.toHaveBeenCalled();
		releaseResponder?.();
	});

	it("routes companion stage touch through the runtime adapter and trigger bindings", async () => {
		const root = document.createElement("div");
		const traceStore = createAiChatTraceStore();
		const storage = { getItem: vi.fn(() => null) };

		const controller = mountChatApp(root, {
			traceStore,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: {
					...loadPetPreferences(storage),
					dividerPercent: 25,
				},
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-stage");
		const stageHost = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		const card = root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-card");

		if (!stage || !stageHost || !card) {
			throw new Error("Expected chat companion stage to mount");
		}

		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		for (let index = 0; index < 5; index += 1) {
			controller.setCompanionIdentity({ name: `小 Z ${index}` });
		}
		stageHost.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, clientX: 60, clientY: 10 }));

		await vi.waitFor(() => {
			expect(stage.classList.contains("pet--feedback-head-pat")).toBe(true);
		});
		await vi.waitFor(() => {
			expect(traceStore.listRecent().some((event) => event.step === "adapter-dispatch")).toBe(true);
		});
		expect(traceStore.listRecent()).toEqual(expect.arrayContaining([
			expect.objectContaining({
				sourceWindow: "chat",
				step: "adapter-dispatch",
				result: "ok",
				payloadSummary: expect.objectContaining({
					eventType: "user-touch",
					triggerToken: "pet-click.head",
					actionToken: "feedback-head-pat",
					targetPresence: "chatDocked",
					targetWindow: "pet-chat",
				}),
			}),
			expect.objectContaining({
				sourceWindow: "chat",
				step: "runtime-command",
				result: "ok",
				payloadSummary: expect.objectContaining({
					actionToken: "feedback-head-pat",
					actionGroupId: "feedback-head-pat",
					targetWindow: "pet-chat",
				}),
			}),
		]));
		expect(traceStore.listRecent().filter((event) => event.step === "adapter-dispatch"
			&& event.payloadSummary?.eventType === "user-touch")).toHaveLength(1);
		controller.dispose();
	});

	it.each(["classic", "rail-stage"] as const)("keeps the %s stage and its ancestors connected across streamed replies", async (layoutVariant) => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = { getItem: vi.fn(() => null) };
		let releaseResponder: (() => void) | undefined;
		const responderCanContinue = new Promise<void>((resolve) => {
			releaseResponder = resolve;
		});

		const controller = mountChatApp(root, {
			layoutVariant,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			async *respond(input) {
				yield {
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "收到",
				};
				await responderCanContinue;
				yield {
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				};
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});
		const initialStageHost = root.querySelector("[data-chat-companion-stage]")!;
		const ancestors = new Set<Node>();
		for (let node: Node | null = initialStageHost; node && node !== root; node = node.parentNode) ancestors.add(node);
		const removedAncestors: Node[] = [];
		const observer = new MutationObserver((records) => {
			for (const record of records) {
				removedAncestors.push(...Array.from(record.removedNodes).filter((node) => ancestors.has(node)));
			}
		});
		observer.observe(root, { childList: true, subtree: true });

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "说句话";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("收到");
		});
		expect(root.querySelector("[data-chat-companion-stage]")).toBe(initialStageHost);
		expect(initialStageHost.isConnected).toBe(true);
		expect(removedAncestors).toEqual([]);

		releaseResponder?.();
		observer.disconnect();
		controller.dispose();
		root.remove();
	});

	it("emits ready for a new handoff request when reusing an already mounted chat stage", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		const emit = vi.fn(async () => undefined);
		let requestHandler: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
			if (eventName === PET_CHAT_COMPANION_STAGE_REQUESTED_EVENT) {
				requestHandler = handler;
			}
			return vi.fn();
		});

		mountChatApp(root, {
			companionStageSnapshot: {
				handoffId: "handoff-1",
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: emit,
			companionStageRequestListen: listen,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		if (!requestHandler) {
			throw new Error("Expected companion stage request listener to be registered");
		}
		emit.mockClear();

		requestHandler({
			payload: {
				handoffId: "handoff-2",
				sourceWindow: "main",
				targetWindow: "pet-chat",
				createdAt: "2026-06-02T00:00:00.000Z",
			},
		});

		await vi.waitFor(() => {
			expect(emit).toHaveBeenCalledWith(PET_CHAT_COMPANION_STAGE_READY_EVENT, {
				handoffId: "handoff-2",
				sourceWindow: "pet-chat",
				targetWindow: "main",
				stage: "companion",
				supports: ["idle", "thinking", "emotion", "action", "error"],
			});
		});
	});

	it("folds and expands the companion presence from system presence commands", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		let presenceCommandHandler: ((event: { payload: unknown }) => void) | undefined;
		const listen = vi.fn(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
			if (eventName === "z-pet://presence/command") {
				presenceCommandHandler = handler;
			}
			return vi.fn();
		});

		mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			presenceCommandListen: listen,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});
		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]");
		menuButton?.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).not.toBeNull();
			expect(menuButton?.getAttribute("aria-expanded")).toBe("true");
		});

		if (!presenceCommandHandler) {
			throw new Error("Expected presence command listener to be registered");
		}

		presenceCommandHandler({
			payload: {
				command: "hide",
				targetPresence: "chatDocked",
				source: "system-presence",
			},
		});

		await vi.waitFor(() => {
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("true");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("true");
			expect(stage?.hasAttribute("inert")).toBe(true);
			expect(stage?.getAttribute("data-chat-companion-stage-folded")).toBe("true");
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
			expect(menuButton?.hasAttribute("aria-controls")).toBe(false);
		});

		presenceCommandHandler({
			payload: {
				command: "show",
				targetPresence: "chatDocked",
				source: "system-presence",
			},
		});

		await vi.waitFor(() => {
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("false");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("false");
			expect(stage?.hasAttribute("inert")).toBe(false);
			expect(stage?.getAttribute("data-chat-companion-stage-folded")).toBe("false");
		});
	});

	it("opens a chat-docked pet context menu from the companion stage", async () => {
		const root = document.createElement("div");
		const storage = { getItem: vi.fn(() => null) };
		const visibilityReasonController = {
			readReason: vi.fn(async () => "hidden-by-chat-handoff" as const),
			readPresenceSnapshot: vi.fn(),
			writeReason: vi.fn(async () => undefined),
			markHiddenByChatHandoff: vi.fn(async () => undefined),
			clearChatHandoffReason: vi.fn(async () => undefined),
			showMainPet: vi.fn(async () => undefined),
			writeNativeDesktopRendererPresence: vi.fn(async () => undefined),
		};

		mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
			visibilityReasonController,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		stage?.dispatchEvent(new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: 720,
			clientY: 180,
		}));

		await vi.waitFor(() => {
			const menu = root.querySelector<HTMLElement>("[data-chat-companion-menu]");
			expect(menu).not.toBeNull();
			expect(menu?.textContent).toContain("关闭聊天");
			expect(menu?.textContent).toContain("折叠桌宠");
			expect(menu?.textContent).not.toContain("打开聊天");
			expect(menu?.textContent).not.toContain("调整大小");
			expect(menu?.querySelector('[data-chat-companion-action="open-chat"]')).toBeNull();
			expect(menu?.querySelector('[data-chat-companion-action="resize"]')).toBeNull();
		});

		root.querySelector<HTMLButtonElement>('[data-chat-companion-action="hide-pet"]')?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.writeReason).toHaveBeenCalledWith("hidden-by-user");
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("true");
			expect(stage?.hasAttribute("inert")).toBe(true);
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("true");
		});

		stage?.dispatchEvent(new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
			clientX: 720,
			clientY: 180,
		}));

		await vi.waitFor(() => {
			expect(root.querySelector<HTMLElement>("[data-chat-companion-menu]")?.textContent).toContain("展开桌宠");
		});

		root.querySelector<HTMLButtonElement>('[data-chat-companion-action="show-pet"]')?.click();

		await vi.waitFor(() => {
			expect(visibilityReasonController.markHiddenByChatHandoff).toHaveBeenCalledOnce();
			const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
			expect(stage?.hidden).toBe(false);
			expect(stage?.getAttribute("aria-hidden")).toBe("false");
			expect(stage?.hasAttribute("inert")).toBe(false);
			expect(root.querySelector("[data-chat-companion-presence-folded]")?.getAttribute("data-chat-companion-presence-folded")).toBe("false");
		});
	});

	it("opens the chat-docked pet menu from the stage menu button and toggles it closed", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const storage = { getItem: vi.fn(() => null) };

		mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences(storage),
			},
			companionStageEmit: async () => undefined,
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]");
		expect(menuButton).not.toBeNull();
		expect(menuButton?.classList.contains("pet-ui-menu-trigger")).toBe(true);
		expect(menuButton?.getAttribute("aria-haspopup")).toBe("menu");
		expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
		expect(menuButton?.hasAttribute("aria-controls")).toBe(false);
		expect(menuButton?.textContent).toBe("");
		expect(menuButton?.querySelector("svg")).not.toBeNull();

		// A real pointer click sends mousedown before click; the shell dismiss
		// handler must not close the menu the button is about to toggle.
		const pressMenuButton = (): void => {
			menuButton?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
			menuButton?.click();
		};

		pressMenuButton();

		await vi.waitFor(() => {
			const menu = root.querySelector<HTMLElement>("[data-chat-companion-menu]");
			expect(menu?.id).toBe("pet-chat-companion-menu");
			expect(menu?.textContent).toContain("关闭聊天");
			expect(menu?.textContent).toContain("折叠桌宠");
			expect(menu?.querySelector('[data-chat-companion-action="open-chat"]')).toBeNull();
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("true");
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-controls")).toBe("pet-chat-companion-menu");
		});

		pressMenuButton();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("false");
			expect(root.querySelector("[data-chat-companion-menu-button]")?.hasAttribute("aria-controls")).toBe(false);
		});

		pressMenuButton();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).not.toBeNull();
		});

		// Clicking the stage itself still dismisses the menu.
		root.querySelector<HTMLElement>("[data-chat-companion-stage]")?.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("false");
		});

		root.remove();
	});

	it.each([
		["button", 1100, 760], ["stage", 1100, 760], ["button", 560, 420], ["stage", 560, 420],
	] as const)("returns focus to the %s after Escape closes its companion menu at %ix%i", async (source, width, height) => {
		vi.stubGlobal("innerWidth", width);
		vi.stubGlobal("innerHeight", height);
		const root = document.createElement("div");
		document.body.append(root);
		const controller = mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences({ getItem: vi.fn(() => null) }),
			},
			companionStageEmit: async () => undefined,
		});
		try {
			await vi.waitFor(() => {
				expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
			});
			if (width === 560) root.querySelector<HTMLButtonElement>("[data-chat-sidebar-toggle]")!.click();
			const sourceSelector = source === "button" ? "[data-chat-companion-menu-button]" : "[data-chat-companion-stage]";
			const trigger = root.querySelector<HTMLElement>(sourceSelector)!;
			trigger.focus();
			if (source === "button") trigger.click();
			else trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true }));
			expect(document.activeElement).toBe(root.querySelector("[data-chat-companion-action]"));
			document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
			expect(document.activeElement).toBe(root.querySelectorAll("[data-chat-companion-action]")[1]);
			document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
			expect(document.activeElement).toBe(root.querySelector(sourceSelector));
			expect(root.querySelector("[data-chat-companion-menu-button]")?.getAttribute("aria-expanded")).toBe("false");
			expect(root.querySelector<HTMLElement>(".pet-chat-shell")?.dataset.chatSidebarCollapsed).toBe("false");
		} finally {
			controller.dispose();
			root.remove();
		}
	});

	it("keeps pet context-menu state separate from the stage menu button", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const controller = mountChatApp(root, {
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: loadPetPreferences({ getItem: vi.fn(() => null) }),
			},
			companionStageEmit: async () => undefined,
		});
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});
		const stage = root.querySelector<HTMLElement>("[data-chat-companion-stage]")!;
		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]")!;
		const openPetMenu = (): void => {
			stage.dispatchEvent(new MouseEvent("contextmenu", {
				bubbles: true, cancelable: true, clientX: 120, clientY: 220,
			}));
		};
		const expectPetMenu = (): void => {
			const menu = root.querySelector<HTMLElement>("[data-chat-companion-menu]");
			expect(menu).not.toBeNull();
			expect(menu?.style.left).toBe("120px");
			expect(menu?.style.top).toBe("220px");
			expect(menuButton.getAttribute("aria-expanded")).toBe("false");
			expect(menuButton.hasAttribute("aria-controls")).toBe(false);
			expect(document.activeElement).not.toBe(menuButton);
		};

		openPetMenu();
		expectPetMenu();

		// The visible entry takes over the open menu at its own anchor; it must
		// not toggle closed a menu that was opened from the pet.
		vi.spyOn(menuButton, "getBoundingClientRect").mockReturnValue(new DOMRect(190, 30, 28, 28));
		menuButton.click();
		expect(root.querySelector<HTMLElement>("[data-chat-companion-menu]")?.style.top).toBe("64px");
		expect(menuButton.getAttribute("aria-expanded")).toBe("true");
		expect(menuButton.getAttribute("aria-controls")).toBe("pet-chat-companion-menu");

		// Switching back to a pet context menu clears only the button's open state.
		openPetMenu();
		expectPetMenu();

		stage.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true }));
		expect(document.activeElement).toBe(root.querySelector("[data-chat-companion-action]"));
		expect(menuButton.getAttribute("aria-expanded")).toBe("false");
		expect(menuButton.hasAttribute("aria-controls")).toBe(false);

		controller.dispose();
		root.remove();
	});

	it("does not read a stage menu button click as a pet tap when the pet card sits under the button", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const traceStore = createAiChatTraceStore();
		const storage = { getItem: vi.fn(() => null) };

		const controller = mountChatApp(root, {
			traceStore,
			companionStageSnapshot: {
				appearance: createTestAppearance(),
				preferences: {
					...loadPetPreferences(storage),
					dividerPercent: 25,
				},
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-stage]")?.getAttribute("data-companion-stage-status")).toBe("ready");
		});

		const stageHost = root.querySelector<HTMLElement>("[data-chat-companion-stage]");
		const card = root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-card");
		const menuButton = root.querySelector<HTMLButtonElement>("[data-chat-companion-menu-button]");

		if (!stageHost || !card || !menuButton) {
			throw new Error("Expected chat companion stage and its menu button to mount");
		}

		// The card covers the button corner: the click coordinates alone would
		// resolve to a head tap, so only the event target may exclude the pet.
		vi.spyOn(card, "getBoundingClientRect").mockReturnValue({
			x: 0,
			y: 0,
			width: 120,
			height: 300,
			top: 0,
			right: 120,
			bottom: 300,
			left: 0,
			toJSON: () => ({}),
		});

		menuButton.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, clientX: 60, clientY: 10 }));

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).not.toBeNull();
		});
		expect(traceStore.listRecent().filter((event) => event.payloadSummary?.eventType === "user-touch")).toEqual([]);

		root.querySelector<HTMLElement>("[data-chat-companion-stage] .pet-stage")?.dispatchEvent(
			new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
		);
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-companion-menu]")).toBeNull();
		});

		// The pet body itself still reports a head tap at the same coordinates.
		stageHost.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, clientX: 60, clientY: 10 }));

		await vi.waitFor(() => {
			expect(traceStore.listRecent().filter((event) => event.payloadSummary?.eventType === "user-touch")).toEqual([
				expect.objectContaining({
					sourceWindow: "chat",
					step: "adapter-dispatch",
					result: "ok",
					payloadSummary: expect.objectContaining({
						eventType: "user-touch",
						triggerToken: "pet-click.head",
						targetPresence: "chatDocked",
					}),
				}),
			]);
		});

		controller.dispose();
		root.remove();
	});

	it("keeps a configured text-only route quiet with its model available in the composer", () => {
		const root = document.createElement("div");

		mountChatApp(root, {
			routeCapability: "text-only",
			respond() {
				return streamEvents([]);
			},
		});

		expect(root.querySelector("[data-chat-header-summary], [data-chat-preview-mode]")).toBeNull();
		expect(root.querySelector("[data-chat-model-label]")?.textContent).toContain(
			"当前模型",
		);
		expect(root.querySelector("[data-chat-composer-capability]")).toBeNull();
		expect(root.querySelector("[data-chat-runtime-status]")).toBeNull();
	});

	it("copies message and code block text through the clipboard", async () => {
		const root = document.createElement("div");
		const writeText = vi.fn();
		vi.stubGlobal("navigator", { clipboard: { writeText } });

		mountChatApp(root, {
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "当然。\n```ts\nconst answer = 42;\n```",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "给我一个答案";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => expect(root.textContent).toContain("const answer = 42;"));

		root
			.querySelector<HTMLButtonElement>(
				'[data-chat-message="user"] [data-chat-copy-message]',
			)
			?.click();
		expect(writeText).toHaveBeenCalledWith("给我一个答案");

		root.querySelector<HTMLButtonElement>("[data-chat-copy-code]")?.click();
		expect(writeText).toHaveBeenCalledWith("const answer = 42;");
	});

	it("replaces an edited user message and its reply in the same linear conversation", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore();
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			respond(input) {
				submittedMessages.push(input.messages);

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: submittedMessages.length === 1 ? "旧回复" : "新回复",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "旧问题";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("旧回复"));
		const originalSessionId = currentSessionId(root);
		const originalMessageIds = [visibleMessageId(root), visibleMessageId(root, 1)];

		const draft = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		draft.value = "尚未发送的草稿";
		draft.dispatchEvent(new Event("input", { bubbles: true }));
		root
			.querySelector<HTMLButtonElement>(
				'[data-chat-message="user"] [data-chat-edit-message]',
			)
			?.click();

		const editInput = root.querySelector<HTMLTextAreaElement>("[data-chat-edit-input]");
		const editSend = root.querySelector<HTMLButtonElement>("[data-chat-edit-save]");

		if (!editInput || !editSend) {
			throw new Error("Expected chat composer controls to remount");
		}

		expect(editInput.value).toBe("旧问题");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("尚未发送的草稿");
		editInput.value = "新问题";
		editInput.dispatchEvent(new Event("input", { bubbles: true }));
		editSend.click();

		await vi.waitFor(() => expect(root.textContent).toContain("新回复"));

		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("新问题");
		expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("新回复");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("旧问题");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("旧回复");
		expect(submittedMessages).toEqual([
			[{ role: "user", content: "旧问题" }],
			[{ role: "user", content: "新问题" }],
		]);

		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("尚未发送的草稿");
		const snapshot = chatHistoryStore.getSnapshot();
		expect(snapshot.sessions).toHaveLength(1);
		expect(snapshot.sessions[0]?.id).toBe(originalSessionId);
		expect(snapshot.sessions[0]?.messages.map((message) => ({
			role: message.role,
			content: message.content,
			parentId: message.parentId,
		}))).toEqual([
			{
				role: "user",
				content: "新问题",
				parentId: undefined,
			},
			{
				role: "assistant",
				content: "新回复",
				parentId: snapshot.sessions[0]?.messages[0]?.id,
			},
		]);
		expect(new Set(snapshot.sessions[0]?.messages.map((message) => message.id)).size).toBe(2);
		expect(snapshot.sessions[0]?.messages.some((message) => originalMessageIds.includes(message.id))).toBe(false);
		expect(snapshot.sessions[0]?.currentMessageId).toBe(snapshot.sessions[0]?.messages[1]?.id);
		expect(root.querySelector("[data-chat-branch-switcher]")).toBeNull();
		expect(root.querySelector('[data-chat-message="user"] [data-chat-fork-message]')).not.toBeNull();
	});

	it("regenerates the latest assistant reply from the same model context", async () => {
		const root = document.createElement("div");
		const chatHistoryStore = createMemoryPetChatHistoryStore();
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			conversationStore: createConversationStoreFromPetChatHistoryStore(chatHistoryStore),
			respond(input) {
				submittedMessages.push(input.messages);

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: submittedMessages.length === 1 ? "第一版回复" : "第二版回复",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "再说一次";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("第一版回复"));
		const originalUserMessageId = visibleMessageId(root);
		const originalReplyMessageId = visibleMessageId(root, 1);

		root
			.querySelector<HTMLButtonElement>(
				'[data-chat-message="pet"] [data-chat-regenerate-message]',
			)
			?.click();

		await vi.waitFor(() => expect(root.textContent).toContain("第二版回复"));

		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain(
			"第一版回复",
		);
		expect(submittedMessages).toEqual([
			[{ role: "user", content: "再说一次" }],
			[{ role: "user", content: "再说一次" }],
		]);
		expect(chatHistoryStore.getSnapshot().sessions[0]?.messages.map((message) => ({
			role: message.role,
			content: message.content,
			parentId: message.parentId,
		}))).toEqual([
			{ role: "user", content: "再说一次", parentId: undefined },
			{ role: "assistant", content: "第二版回复", parentId: visibleMessageId(root) },
		]);
		expect(visibleMessageId(root)).toBe(originalUserMessageId);
		expect(visibleMessageId(root, 1)).not.toBe(originalReplyMessageId);
		expect(chatHistoryStore.getSnapshot().sessions[0]?.messages.some((message) => message.id === originalReplyMessageId)).toBe(false);
		expect(root.querySelector("[data-chat-branch-switcher]")).toBeNull();
	});

	it("forwards pet emotion suggestions without adding chat history messages", async () => {
		const root = document.createElement("div");
		const onPetEmotionSuggested = vi.fn();

		mountChatApp(root, {
			onPetEmotionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-started",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						suiteId: "current-suite",
						providerId: "openai",
						modelId: "gpt-4o-mini",
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "当然可以。",
					},
					{
						type: "pet-emotion-suggested",
						conversationId: input.conversationId ?? "missing-conversation",
						emotion: "happy",
						intensity: "medium",
						reason: "assistant-reply",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "陪我一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(onPetEmotionSuggested).toHaveBeenCalledWith(expect.objectContaining({
				type: "pet-emotion-suggested",
				conversationId: currentSessionId(root),
				emotion: "happy",
				intensity: "medium",
				reason: "assistant-reply",
				turnId: expect.any(String),
			}));
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
		});

		expect(root.textContent).toContain("当然可以。");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
		expect(root.querySelector("[data-chat-status]")).toBeNull();
	});

	it("forwards pet action suggestions without adding chat history messages", async () => {
		const root = document.createElement("div");
		const onPetActionSuggested = vi.fn();

		mountChatApp(root, {
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "当然可以。",
					},
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "assistant-reply",
							actionToken: "feedback-shy",
							emotion: "shy",
							intensity: "low",
							fallbackEmotion: "shy",
							confidence: 0.7,
						},
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "陪我一下";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(onPetActionSuggested).toHaveBeenCalledWith(expect.objectContaining({
				type: "pet-action-suggested",
				conversationId: expect.any(String),
				messageId: expect.any(String),
				turnId: expect.any(String),
				intent: {
					schemaVersion: 1,
					conversationId: expect.any(String),
					suiteId: "default-suite",
					source: "classifier",
					reason: "assistant-reply",
					actionToken: "feedback-shy",
					emotion: "shy",
					intensity: "low",
					fallbackEmotion: "shy",
					confidence: 0.7,
				},
			}));
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
		});

		expect(root.textContent).toContain("当然可以。");
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
		expect(root.querySelector("[data-chat-status]")).toBeNull();
	});

	it("persists low-sensitivity pet suggestion event summaries through the conversation store", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const onPetEmotionSuggested = vi.fn();
		const onPetActionSuggested = vi.fn();

		mountChatApp(root, {
			conversationStore,
			onPetEmotionSuggested,
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "当然可以。",
					},
					{
						type: "pet-emotion-suggested",
						conversationId: input.conversationId ?? "missing-conversation",
						emotion: "happy",
						intensity: "medium",
						reason: "assistant-reply",
					},
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "assistant-reply",
							actionToken: "feedback-shy",
							emotion: "shy",
							intensity: "low",
							fallbackEmotion: "shy",
							confidence: 0.7,
						},
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "做个动作";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const events = await conversationStore.listActionEvents();
			expect(events).toEqual([
				expect.objectContaining({
					sessionId: currentSessionId(root),
					messageId: visibleMessageId(root, 1),
					eventKind: "pet-emotion-suggested",
					emotion: "happy",
					status: "suggested",
				}),
				expect.objectContaining({
					sessionId: currentSessionId(root),
					messageId: visibleMessageId(root, 1),
					eventKind: "pet-action-suggested",
					actionToken: "feedback-shy",
					emotion: "shy",
					status: "suggested",
				}),
			]);
		});

		const persistedEventsJson = JSON.stringify(await conversationStore.listActionEvents());
		expect(persistedEventsJson).not.toContain("current-suite");
		expect(persistedEventsJson).not.toContain("classifier");
		expect(persistedEventsJson).not.toContain("confidence");
		expect(onPetEmotionSuggested).toHaveBeenCalledTimes(1);
		expect(onPetActionSuggested).toHaveBeenCalledTimes(1);
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
	});

	it("keeps pet suggestion callbacks and chat UI working when action event persistence fails", async () => {
		const root = document.createElement("div");
		const onPetActionSuggested = vi.fn();
		const backingStore = createMemoryConversationStore();
		const flakyStore: ConversationStore = {
			...backingStore,
			listSessions: (input) => backingStore.listSessions(input),
			getSession: (input) => backingStore.getSession(input),
			createSession: (input) => backingStore.createSession(input),
			renameSession: (input) => backingStore.renameSession(input),
			updateSessionTitle: (input) => backingStore.updateSessionTitle(input),
			setSessionModel: (input) => backingStore.setSessionModel(input),
			deleteSession: (input) => backingStore.deleteSession(input),
			appendMessage: (input) => backingStore.appendMessage(input),
			updateMessageContent: (input) => backingStore.updateMessageContent(input),
			setCurrentMessage: (input) => backingStore.setCurrentMessage(input),
			getActiveSessionId: () => backingStore.getActiveSessionId(),
			setActiveSession: (input) => backingStore.setActiveSession(input),
			searchMessages: (input) => backingStore.searchMessages(input),
			getAiFailureDiagnostics: (input) => backingStore.getAiFailureDiagnostics(input),
			appendActionEvent: async () => {
				throw new Error("action event persistence failed");
			},
			listActionEvents: (input) => backingStore.listActionEvents(input),
		};

		mountChatApp(root, {
			conversationStore: flakyStore,
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "动作照常转发。",
					},
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "assistant-reply",
							actionToken: "feedback-shy",
							emotion: "shy",
							intensity: "low",
							fallbackEmotion: "shy",
							confidence: 0.7,
						},
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "做个动作";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"动作照常转发。",
			);
			expect(onPetActionSuggested).toHaveBeenCalledTimes(1);
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
		});
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
	});

	it("persists session-level pet suggestion summaries before an assistant message exists", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const onPetActionSuggested = vi.fn();

		mountChatApp(root, {
			conversationStore,
			onPetActionSuggested,
			respond(input) {
				return streamEvents([
					{
						type: "pet-action-suggested",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						intent: {
							schemaVersion: 1,
							conversationId: input.conversationId ?? "chat-1",
							suiteId: "default-suite",
							source: "classifier",
							reason: "user-message",
							actionToken: "expression-happy",
							emotion: "happy",
							intensity: "medium",
							fallbackEmotion: "happy",
							confidence: 0.8,
						},
					},
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
						delta: "动作完成。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "chat-1",
						messageId: input.messageId ?? "reply-1",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "先做个动作";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const events = await conversationStore.listActionEvents();
			expect(events).toEqual([
				expect.objectContaining({
					sessionId: currentSessionId(root),
					eventKind: "pet-action-suggested",
					actionToken: "expression-happy",
					emotion: "happy",
					status: "suggested",
				}),
			]);
			expect(events[0]).not.toHaveProperty("messageId");
		});
		expect(onPetActionSuggested).toHaveBeenCalledTimes(1);
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(2);
	});

	it("renders a recoverable AI chat failure without leaking raw provider details", async () => {
		const root = document.createElement("div");

		mountChatApp(root, {
			respond(input) {
				return streamEvents([
					{
						type: "chat-started",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						suiteId: "current-suite",
						providerId: "openai",
						modelId: "gpt-4o-mini",
					},
					{
						type: "chat-failed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						error: "missing-credential",
						recoverable: true,
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "在吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-typing]")).toBeNull();
			expect(root.textContent).toContain("需要先补充本机 AI 连接设置");
		});
		expect(root.textContent).not.toContain("api-key");
		expect(root.textContent).not.toContain("Authorization");
		expect(root.querySelector("[data-chat-status]")).toBeNull();
		expect(root.querySelector('[data-chat-message="user"]')?.textContent).toContain("在吗？");
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("");
	});

	it("persists AI chat failure diagnostics as low-sensitivity metadata", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		mountChatApp(root, {
			conversationStore,
			respond(input) {
				return streamEvents([
					{
						type: "chat-failed",
						conversationId: input.conversationId!,
						messageId: input.messageId!,
						error: "missing-credential",
						recoverable: true,
						providerId: "openai-compatible",
						modelId: "gpt-5.5",
						apiFormat: "openai-chat-completions",
						diagnosticSummary: {
							providerId: "openai-compatible",
							modelId: "gpt-5.5",
							apiFormat: "openai-chat-completions",
							endpointKind: "chat-completions",
							baseURLOrigin: "https://api.example.com/v1",
							credentialSource: "z-pet-local-file",
							statusCode: 401,
							errorKind: "missing-credential",
							failureStage: "credential",
						},
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "在吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			expect(await conversationStore.getAiFailureDiagnostics()).toEqual([
				{
					errorCode: "missing-credential",
					providerId: "openai-compatible",
					modelId: "gpt-5.5",
					apiFormat: "openai-chat-completions",
					endpointKind: "chat-completions",
					baseURLOrigin: "https://api.example.com/v1",
					credentialSource: "z-pet-local-file",
					statusCode: 401,
					failureStage: "credential",
					count: 1,
					latestCreatedAt: expect.any(String),
				},
			]);
		});
		expect(JSON.stringify(await conversationStore.getAiFailureDiagnostics())).not.toContain(
			"需要先补充",
		);
	});

	it("keeps recoverable AI failure copy out of the next model request", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			respond(input) {
				submittedMessages.push(input.messages);

				if (submittedMessages.length === 1) {
					return streamEvents([
						{
							type: "chat-failed",
							conversationId: input.conversationId ?? "missing-conversation",
							messageId: input.messageId ?? "missing-message",
							error: "missing-credential",
							recoverable: true,
						},
					]);
				}

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "重新连接后可以继续。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "第一次";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() =>
			expect(root.textContent).toContain("需要先补充本机 AI 连接设置"),
		);

		const nextInput =
			root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const nextSend = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!nextInput || !nextSend) {
			throw new Error("Expected chat composer controls to remount");
		}

		nextInput.value = "第二次";
		nextInput.dispatchEvent(new Event("input", { bubbles: true }));
		nextSend.click();

		await vi.waitFor(() =>
			expect(root.textContent).toContain("重新连接后可以继续。"),
		);
		expect(submittedMessages[1]).toEqual([
			{ role: "user", content: "第一次" },
			{ role: "user", content: "第二次" },
		]);
	});

	it("retries a recoverable AI failure without sending the failure copy", async () => {
		const root = document.createElement("div");
		const submittedMessages: unknown[] = [];

		mountChatApp(root, {
			respond(input) {
				submittedMessages.push(input.messages);

				if (submittedMessages.length === 1) {
					return streamEvents([
						{
							type: "chat-failed",
							conversationId: input.conversationId ?? "missing-conversation",
							messageId: input.messageId ?? "missing-message",
							error: "provider-unavailable",
							recoverable: true,
						},
					]);
				}

				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta: "这次连上了。",
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "在吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("现在暂时连不上 AI 服务"));

		root.querySelector<HTMLButtonElement>("[data-chat-retry-message]")?.click();

		await vi.waitFor(() => expect(root.textContent).toContain("这次连上了。"));

  expect(root.textContent).toContain("现在暂时连不上 AI 服务");
		expect(submittedMessages).toEqual([
			[{ role: "user", content: "在吗？" }],
			[{ role: "user", content: "在吗？" }],
		]);
	});

	it("renders safe markdown without injecting raw HTML", async () => {
		const root = document.createElement("div");
		const repeatedMailto = "mailto:".repeat(256);

		mountChatApp(root, {
			respond(input) {
				return streamEvents([
					{
						type: "chat-text-delta",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
						delta:
							`段落里有 **重点** 和 \`inline\`。\n\n1. 第一项\n2. **第二项**\n\n- <img src=x onerror=alert(1)>\n- ![坏图](https://example.com/pet.png)\n\n[安全链接](https://example.com)\n[报告](file:///local/pet-a/report%20final.pdf)\n[javascript 链接](javascript:alert(1))\n\n${repeatedMailto}\n\n\`\`\`html\n<script>alert(1)</script>\n\`\`\``,
					},
					{
						type: "chat-completed",
						conversationId: input.conversationId ?? "missing-conversation",
						messageId: input.messageId ?? "missing-message",
					},
				]);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "渲染 markdown";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => expect(root.querySelector(".pet-chat-code-block")).not.toBeNull());

		expect(root.querySelector("script")).toBeNull();
		expect(root.querySelector(".pet-chat-message__content img")).toBeNull();
		expect(root.querySelector(".pet-chat-message__content code")?.textContent).toBe(
			"inline",
		);
		expect(root.querySelector(".pet-chat-message__content strong")?.textContent).toBe(
			"重点",
		);
		expect(root.querySelector(".pet-chat-message__content ol li")?.textContent).toBe(
			"第一项",
		);
		expect(root.querySelectorAll(".pet-chat-message__content ol li")).toHaveLength(2);
		expect(root.querySelector(".pet-chat-message__content ul li")?.textContent).toBe(
			"<img src=x onerror=alert(1)>",
		);
		const safeLink = root.querySelector<HTMLAnchorElement>(
			'.pet-chat-message__content a[href="https://example.com"]',
		);
		expect(safeLink?.textContent).toBe("安全链接");
		expect(safeLink?.getAttribute("target")).toBe("_blank");
		expect(safeLink?.getAttribute("rel")).toBe("noreferrer");
		const fileLink = root.querySelector<HTMLAnchorElement>('.pet-chat-message--pet a[data-chat-file-link]');
		expect(fileLink?.textContent).toBe('报告');
		expect(fileLink?.dataset.chatFileLink).toBe('/local/pet-a/report final.pdf');
		expect(fileLink?.getAttribute('href')).toBe('#');
		expect(root.querySelector('.pet-chat-message__content a[href^="javascript:"]')).toBeNull();
		expect(root.querySelector('.pet-chat-message--pet .pet-chat-message__content a[href^="mailto:"]')).toBeNull();
		expect(root.querySelector(".pet-chat-message--pet .pet-chat-message__content")?.textContent).toContain(
			repeatedMailto,
		);
		expect(root.querySelector(".pet-chat-code-block code")?.textContent).toContain(
			"<script>alert(1)</script>",
		);
	});

	it("keeps the composer node, focus, and draft stable across 1000 streamed deltas", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const traceStore = createAiChatTraceStore();
		let releaseDeltaBurst: (() => void) | undefined;
		let releaseCompletion: (() => void) | undefined;

		async function* delayedStream(conversationId: string, messageId: string): AsyncIterable<AiChatEvent> {
			yield {
				type: "chat-text-delta",
				conversationId,
				messageId,
				delta: "第一段",
			};
			await new Promise<void>((resolve) => { releaseDeltaBurst = resolve; });
			for (let index = 1; index < 1_000; index += 1) {
				yield { type: "chat-text-delta", conversationId, messageId, delta: "段" };
			}
			await new Promise<void>((resolve) => { releaseCompletion = resolve; });
			yield {
				type: "chat-completed",
				conversationId,
				messageId,
			};
		}

		const controller = mountChatApp(root, {
			traceStore,
			respond(input) {
				return delayedStream(
					input.conversationId ?? "missing-conversation",
					input.messageId ?? "missing-message",
				);
			},
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "发出的消息";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => expect(root.textContent).toContain("第一段"));

		const streamingInput =
			root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!streamingInput) {
			throw new Error("Expected chat input during streaming");
		}

		streamingInput.value = "下一条草稿";
		streamingInput.dispatchEvent(new Event("input", { bubbles: true }));
		streamingInput.focus();
		streamingInput.setSelectionRange(2, 5);
		releaseDeltaBurst?.();

		await vi.waitFor(() => expect(root.querySelector(".pet-chat-message--pet .pet-chat-message__content")?.textContent?.trim())
			.toBe(`第一段${"段".repeat(999)}`));
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")).toBe(streamingInput);
		expect(document.activeElement).toBe(streamingInput);
		expect(streamingInput.value).toBe("下一条草稿");
		expect([streamingInput.selectionStart, streamingInput.selectionEnd]).toEqual([2, 5]);
		expect(traceStore.listRecent().filter((event) =>
			event.step === "chat-lifecycle" && event.payloadSummary?.eventType === "chat-text-delta")).toHaveLength(1);
		expect(traceStore.listRecent().filter((event) =>
			event.step === "presence-routed"
				&& event.result === "ok"
				&& event.payloadSummary?.eventType === "chat-text-delta")).toHaveLength(1);
		expect(traceStore.listRecent().filter((event) =>
			event.step === "presence-routed"
				&& event.result === "ignored"
				&& event.payloadSummary?.eventType === "chat-text-delta")).toHaveLength(0);

		releaseCompletion?.();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-typing]")).toBeNull());
		const completedInput = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		expect(completedInput?.value).toBe("下一条草稿");
		expect(document.activeElement).toBe(completedInput);
		expect([completedInput?.selectionStart, completedInput?.selectionEnd]).toEqual([2, 5]);
		controller.dispose();
	});

	it("sends with Enter and preserves newlines with Shift+Enter", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) {
			throw new Error("Expected chat input to mount");
		}

		input.value = "第一行";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				shiftKey: true,
				bubbles: true,
			}),
		);
		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);

		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(root.textContent).toContain("第一行");
	});

	it("does not send when Enter confirms input method composition", () => {
		const root = document.createElement("div");
		mountChatApp(root);

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		if (!input) {
			throw new Error("Expected chat input to mount");
		}

		input.value = "你是gpt";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				isComposing: true,
				bubbles: true,
			}),
		);

		expect(root.querySelectorAll("[data-chat-message]")).toHaveLength(0);
		expect(input.value).toBe("你是gpt");
	});

	it("hydrates existing conversations from an async conversation store", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "异步会话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:01:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "从 ConversationStore 读取",
							createdAt: "2026-04-30T10:00:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							sessionId: "session-1",
							role: "assistant",
							content: "异步历史已恢复。",
							createdAt: "2026-04-30T10:01:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
			],
		});

		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"异步历史已恢复。",
			);
		});
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain(
			"异步会话",
		);
	});

	it("loads only the active conversation body from an async conversation store until switching sessions", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "当前会话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:02:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "当前正文",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							sessionId: "session-1",
							role: "assistant",
							content: "只应先加载当前会话。",
							createdAt: "2026-04-30T10:02:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "稍后再读",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T09:00:00.000Z",
					updatedAt: "2026-04-30T09:02:00.000Z",
					currentMessageId: "message-4",
					messages: [
						{
							id: "message-3",
							sessionId: "session-2",
							role: "user",
							content: "非当前正文",
							createdAt: "2026-04-30T09:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							sessionId: "session-2",
							role: "assistant",
							content: "切换后才加载这一段。",
							createdAt: "2026-04-30T09:02:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const getSession = vi.spyOn(conversationStore, "getSession");

		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("只应先加载当前会话。");
		});
		expect(getSession).toHaveBeenCalledTimes(1);
		expect(getSession).toHaveBeenCalledWith({ sessionId: "session-1" });
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).toContain("稍后再读");
		expect(root.querySelector("[data-chat-history-panel]")?.textContent).not.toContain("切换后才加载这一段。");
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("切换后才加载这一段。");

		const laterSessionButton = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"))
			.find((button) => button.dataset.chatSessionId === "session-2");

		if (!laterSessionButton) {
			throw new Error("Expected second session row to render");
		}

		laterSessionButton.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("切换后才加载这一段。");
		});
		expect(getSession).toHaveBeenCalledTimes(2);
		expect(getSession).toHaveBeenLastCalledWith({ sessionId: "session-2" });
	});

	it("searches database messages without hydrating every conversation body", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const conversationStore = createMemoryConversationStore({
			activeSessionId: "session-1",
			sessions: [
				{
					id: "session-1",
					title: "当前会话",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T10:00:00.000Z",
					updatedAt: "2026-04-30T10:02:00.000Z",
					currentMessageId: "message-2",
					messages: [
						{
							id: "message-1",
							sessionId: "session-1",
							role: "user",
							content: "当前正文",
							createdAt: "2026-04-30T10:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-2",
							sessionId: "session-1",
							role: "assistant",
							content: "活动会话回复",
							createdAt: "2026-04-30T10:02:00.000Z",
							parentId: "message-1",
							includeInAiHistory: true,
						},
					],
				},
				{
					id: "session-2",
					title: "稍后再读",
					titleSource: "user-renamed",
					createdAt: "2026-04-30T09:00:00.000Z",
					updatedAt: "2026-04-30T09:03:00.000Z",
					currentMessageId: "message-5",
					messages: [
						{
							id: "message-3",
							sessionId: "session-2",
							role: "user",
							content: "这条旧消息包含 sqlite 迁移线索",
							createdAt: "2026-04-30T09:01:00.000Z",
							includeInAiHistory: true,
						},
						{
							id: "message-4",
							sessionId: "session-2",
							role: "assistant",
							content: "中间回复",
							createdAt: "2026-04-30T09:02:00.000Z",
							parentId: "message-3",
							includeInAiHistory: true,
						},
						{
							id: "message-5",
							sessionId: "session-2",
							role: "assistant",
							content: "最近普通回复",
							createdAt: "2026-04-30T09:03:00.000Z",
							parentId: "message-4",
							includeInAiHistory: true,
						},
					],
				},
			],
		});
		const getSession = vi.spyOn(conversationStore, "getSession");
		const searchMessages = vi.spyOn(conversationStore, "searchMessages");

		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("活动会话回复");
		});
		expect(getSession).toHaveBeenCalledTimes(1);

		root.querySelector<HTMLButtonElement>("[data-chat-search-toggle]")?.click();
		const search = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		if (!search) {
			throw new Error("Expected session search to mount");
		}

		search.focus();
		search.value = "sqlite";
		search.setSelectionRange(2, 5, "backward");
		search.dispatchEvent(new Event("input", { bubbles: true }));

		expect(root.querySelector("[data-chat-session-search-summary]")?.textContent).toContain(
			"正在搜索本机消息",
		);

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("稍后再读");
			expect(root.querySelector("[data-chat-session-search-list]")?.textContent).toContain("sqlite 迁移线索");
		});
		const resultSearch = root.querySelector<HTMLInputElement>("[data-chat-session-search]");
		expect(document.activeElement).toBe(resultSearch);
		expect([resultSearch?.selectionStart, resultSearch?.selectionEnd, resultSearch?.selectionDirection]).toEqual([2, 5, "backward"]);
		expect(root.querySelectorAll("[data-chat-session-search-list] [data-chat-session-row]")).toHaveLength(1);
		expect(root.querySelector("[data-chat-session-search-summary]")?.textContent).toContain(
			"命中 1 条消息",
		);
		expect(searchMessages).toHaveBeenCalledWith({ query: "sqlite", limit: 40 });
		expect(getSession).toHaveBeenCalledTimes(1);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("sqlite 迁移线索");
	});

	it("persists simulated conversations through async conversation store operations", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		mountChatApp(root, { conversationStore });

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "异步 store 会保存吗？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.advanceTimersByTimeAsync(650);
		await vi.waitFor(async () => {
			const summaries = await conversationStore.listSessions();
			expect(summaries).toHaveLength(1);
			expect(summaries[0]).toMatchObject({
				title: "异步 store 会保存吗？",
				messageCount: 2,
			});
		});

		const [summary] = await conversationStore.listSessions();
		const session = summary
			? await conversationStore.getSession({ sessionId: summary.id })
			: undefined;

		expect(await conversationStore.getActiveSessionId()).toBe(summary?.id);
		expect(session?.messages.map((message) => ({
			role: message.role,
			content: message.content,
			parentId: message.parentId,
		}))).toEqual([
			{
				role: "user",
				content: "异步 store 会保存吗？",
				parentId: undefined,
			},
			{
				role: "assistant",
				content: "我听到啦。等接上模型后，我就能更认真地陪你聊天了。",
				parentId: visibleMessageId(root),
			},
		]);
		expect(session?.currentMessageId).toBe(visibleMessageId(root, 1));
	});

	it("promotes a persisted empty conversation to a first-message fallback title", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		await conversationStore.createSession({
			id: "session-1",
			title: "未命名会话",
			titleSource: "default",
			createdAt: "2026-06-01T01:00:00.000Z",
		});
		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status")).toBe("ready");
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "未命名会话",
				titleSource: "default",
			});
		});

		input.value = "帮我整理今天的素材导入路线";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "帮我整理今天的素材导入路线",
				titleSource: "first-user-message",
			});
		});
		expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
			"帮我整理今天的素材导入路线",
		);
	});

	it("uses a non-empty fallback title for image-only first messages", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const attachmentStorage = createMemoryChatAttachmentStorageDriver();
		const aiSettingsStore = createMemoryAiSettingsStore({
			activeConfigurationId: "openai-compatible__gpt-4o__",
			configurations: [
				{
					id: "openai-compatible__gpt-4o__",
					providerId: "openai-compatible",
					baseURL: "http://localhost:11434/v1",
					modelId: "gpt-4o",
					apiFormat: "openai-responses",
					models: [{ id: "gpt-4o", label: "GPT-4o", enabled: true, supportsVision: true }],
				},
			],
		});

		mountChatApp(root, { conversationStore, aiSettingsStore, attachmentStorage });
		await selectChatAttachment(root, [
			new File(["image"], "sketch.png", { type: "image/png" }),
		]);
		root.querySelector<HTMLButtonElement>("[data-chat-send]")?.click();

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "图片对话",
				titleSource: "first-user-message",
			});
		});
	});

	it("does not replace a user-renamed title with later first-message fallback", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();

		await conversationStore.createSession({
			id: "session-1",
			title: "我的固定标题",
			titleSource: "user-renamed",
			createdAt: "2026-06-01T01:00:00.000Z",
		});
		mountChatApp(root, { conversationStore });

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain("我的固定标题");
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "这条消息不该覆盖标题";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const session = await conversationStore.getSession({ sessionId: "session-1" });
			expect(session?.messages.some((message) => message.content === "这条消息不该覆盖标题")).toBe(true);
		});
		expect(await conversationStore.getSession({ sessionId: "session-1" })).toMatchObject({
			title: "我的固定标题",
			titleSource: "user-renamed",
		});
	});

	it("persists streamed assistant deltas by appending once and updating content", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const appendMessage = vi.spyOn(conversationStore, "appendMessage");
		const updateMessageContent = vi.spyOn(conversationStore, "updateMessageContent");

		mountChatApp(root, {
			conversationStore,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "第一段",
				},
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "，第二段",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "请流式回答";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"第一段，第二段",
			);
		});
		await vi.waitFor(() => {
			expect(updateMessageContent).toHaveBeenCalledWith(expect.objectContaining({
				content: "第一段，第二段",
				messageId: visibleMessageId(root, 1),
			}));
		});

		const summaries = await conversationStore.listSessions();
		const session = summaries[0]
			? await conversationStore.getSession({ sessionId: summaries[0].id })
			: undefined;

		expect(appendMessage).toHaveBeenCalledTimes(2);
		expect(updateMessageContent).toHaveBeenCalledTimes(1);
		expect(session?.messages.map((message) => message.content)).toEqual([
			"请流式回答",
			"第一段，第二段",
		]);
		expect(session?.messages[1]?.metadata).toMatchObject({ status: "completed" });
	});

	it("generates an AI title after the first assistant reply without adding chat messages", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const titleGenerator = vi.fn<ConversationTitleGenerator>(async () => ({
			status: "generated",
			title: "素材导入路线",
			modelId: "title-mini",
		}));

		mountChatApp(root, {
			conversationStore,
			titleGenerator,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "可以先整理导入、抠图和导出步骤。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "帮我整理素材导入路线";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
				"素材导入路线",
			);
		});
		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "素材导入路线",
				titleSource: "ai-generated",
				titleGenerationModelId: "title-mini",
			});
		});
		const [summary] = await conversationStore.listSessions();
		const session = summary
			? await conversationStore.getSession({ sessionId: summary.id })
			: undefined;

		expect(titleGenerator).toHaveBeenCalledWith(expect.objectContaining({
			fallbackTitle: "帮我整理素材导入路线",
			userMessage: expect.objectContaining({
				text: "帮我整理素材导入路线",
			}),
			assistantMessage: expect.objectContaining({
				text: "可以先整理导入、抠图和导出步骤。",
			}),
		}));
		expect(session?.messages.map((message) => message.content)).toEqual([
			"帮我整理素材导入路线",
			"可以先整理导入、抠图和导出步骤。",
		]);
	});

	it("does not apply a stale generated title after the user renames the session", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		let resolveTitle: ((value: Awaited<ReturnType<ConversationTitleGenerator>>) => void) | undefined;
		const titleGenerator = vi.fn<ConversationTitleGenerator>(() => new Promise((resolve) => {
			resolveTitle = resolve;
		}));

		mountChatApp(root, {
			conversationStore,
			titleGenerator,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "好的，我来整理。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "帮我写项目复盘";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(titleGenerator).toHaveBeenCalledTimes(1);
		});

		const [summary] = await conversationStore.listSessions();
		if (!summary) {
			throw new Error("Expected persisted session");
		}
		openSessionContextMenu(root, summary.id);
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")?.click();
		const renameInput = root.querySelector<HTMLInputElement>("[data-chat-rename-input]");
		const renameForm = root.querySelector<HTMLFormElement>("[data-chat-rename-form]");
		if (!renameInput || !renameForm) {
			throw new Error("Expected rename form to mount");
		}
		renameInput.value = "我的手动标题";
		renameInput.dispatchEvent(new Event("input", { bubbles: true }));
		renameForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

		resolveTitle?.({
			status: "generated",
			title: "AI 复盘标题",
			modelId: "title-mini",
		});

		await vi.waitFor(async () => {
			expect(await conversationStore.getSession({ sessionId: summary.id })).toMatchObject({
				title: "我的手动标题",
				titleSource: "user-renamed",
			});
		});
		expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
			"我的手动标题",
		);
		expect(root.querySelector("[data-chat-session-list]")?.textContent).not.toContain(
			"AI 复盘标题",
		);
	});

	it("keeps the fallback title and records a low-sensitive error code when title generation fails", async () => {
		const root = document.createElement("div");
		const conversationStore = createMemoryConversationStore();
		const titleGenerator = vi.fn<ConversationTitleGenerator>(async () => ({
			status: "failed",
			errorCode: "provider-unavailable",
			modelId: "title-mini",
		}));

		mountChatApp(root, {
			conversationStore,
			titleGenerator,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "我先给你列一版。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");
		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "整理今天的复盘";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(async () => {
			const [summary] = await conversationStore.listSessions();
			expect(summary).toMatchObject({
				title: "整理今天的复盘",
				titleSource: "first-user-message",
				titleGenerationErrorCode: "provider-unavailable",
				titleGenerationModelId: "title-mini",
			});
		});
		const [summary] = await conversationStore.listSessions();
		const session = summary
			? await conversationStore.getSession({ sessionId: summary.id })
			: undefined;

		expect(session?.messages.map((message) => message.content)).toEqual([
			"整理今天的复盘",
			"我先给你列一版。",
		]);
		expect(root.querySelector("[data-chat-session-list]")?.textContent).toContain(
			"整理今天的复盘",
		);
		expect(root.querySelector("[data-chat-session-list]")?.textContent).not.toContain(
			"provider-unavailable",
		);
	});

	it("keeps the composer draft and does not request a reply when saving the user message fails", async () => {
		const root = document.createElement("div");
		const failingStore: ConversationStore = {
			...createMemoryConversationStore(),
			listSessions: async () => [],
			getSession: async () => undefined,
			createSession: async () => {
				throw new Error("database unavailable");
			},
			renameSession: async () => undefined,
			updateSessionTitle: async () => ({ applied: false }),
			setSessionModel: async () => undefined,
			deleteSession: async () => undefined,
			appendMessage: async () => {
				throw new Error("database unavailable");
			},
			updateMessageContent: async () => {
				throw new Error("database unavailable");
			},
			setCurrentMessage: async () => undefined,
			getActiveSessionId: async () => undefined,
			setActiveSession: async () => undefined,
			searchMessages: async () => [],
			getAiFailureDiagnostics: async () => [],
			appendActionEvent: async () => {
				throw new Error("database unavailable");
			},
			listActionEvents: async () => [],
		};

		mountChatApp(root, {
			conversationStore: failingStore,
			respond: (input) => streamEvents([
				{
					type: "chat-text-delta",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
					delta: "持久化失败也能显示。",
				},
				{
					type: "chat-completed",
					conversationId: input.conversationId ?? "missing-conversation",
					messageId: input.messageId ?? "missing-message",
				},
			]),
		});

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "数据库临时失败怎么办？";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();

		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(
				"消息尚未保存",
			);
		});
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("数据库临时失败怎么办？");
		expect(root.querySelectorAll("article[data-chat-message]")).toHaveLength(0);
		expect(root.querySelector("[data-chat-messages]")?.textContent).not.toContain("持久化失败也能显示。");
	});

	it("retries session creation after a recoverable persistence failure", async () => {
		const root = document.createElement("div");
		const backingStore = createMemoryConversationStore();
		let createAttempts = 0;
		const flakyStore: ConversationStore = {
			...backingStore,
			listSessions: (input) => backingStore.listSessions(input),
			getSession: (input) => backingStore.getSession(input),
			async createSession(input) {
				createAttempts += 1;
				if (createAttempts === 1) {
					throw new Error("database temporarily unavailable");
				}
				return backingStore.createSession(input);
				},
			renameSession: (input) => backingStore.renameSession(input),
			updateSessionTitle: (input) => backingStore.updateSessionTitle(input),
			setSessionModel: (input) => backingStore.setSessionModel(input),
			deleteSession: (input) => backingStore.deleteSession(input),
			appendMessage: (input) => backingStore.appendMessage(input),
			updateMessageContent: (input) => backingStore.updateMessageContent(input),
			setCurrentMessage: (input) => backingStore.setCurrentMessage(input),
			getActiveSessionId: () => backingStore.getActiveSessionId(),
			setActiveSession: (input) => backingStore.setActiveSession(input),
			searchMessages: (input) => backingStore.searchMessages(input),
			getAiFailureDiagnostics: (input) => backingStore.getAiFailureDiagnostics(input),
			appendActionEvent: (input) => backingStore.appendActionEvent(input),
			listActionEvents: (input) => backingStore.listActionEvents(input),
		};

		mountChatApp(root, { conversationStore: flakyStore });

		const input = root.querySelector<HTMLTextAreaElement>("[data-chat-input]");
		const send = root.querySelector<HTMLButtonElement>("[data-chat-send]");

		if (!input || !send) {
			throw new Error("Expected chat composer controls to mount");
		}

		input.value = "第一次保存会失败";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		send.click();
		await vi.waitFor(() => expect(root.textContent).toContain("消息尚未保存"));
		expect(root.querySelector<HTMLTextAreaElement>("[data-chat-input]")?.value).toBe("第一次保存会失败");
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.advanceTimersByTimeAsync(650);

		await vi.waitFor(async () => {
			const summaries = await backingStore.listSessions();
			expect(summaries).toHaveLength(1);
			expect(summaries[0]).toMatchObject({
				id: currentSessionId(root),
				messageCount: 2,
			});
		});
		const restored = await backingStore.getSession({ sessionId: currentSessionId(root) });
		expect(restored?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
		expect(restored?.messages[0]?.content).toBe("第一次保存会失败");
		expect(restored?.messages[1]?.parentId).toBe(restored?.messages[0]?.id);
		expect(createAttempts).toBeGreaterThanOrEqual(2);
	});

	it("confirms native stop before deleting a busy session, keeps other running sessions alive, and supports retry on stop failure", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryConversationStore();
		const s1 = await store.createSession({ id: "session-busy-a", suiteId: "pet-1", title: "会话 A", titleSource: "user-renamed", createdAt: "2026-12-03T01:00:00.000Z" });
		const s2 = await store.createSession({ id: "session-busy-b", suiteId: "pet-1", title: "会话 B", titleSource: "user-renamed", createdAt: "2026-12-03T02:00:00.000Z" });
		await store.setActiveSession({ sessionId: s1.id });

		const abortedSessions: string[] = [];
		const resolvers = new Map<string, () => void>();
		const respond: PetChatResponder = (input) => ({
			async *[Symbol.asyncIterator]() {
				const conversationId = input.conversationId ?? "missing";
				const messageId = input.messageId ?? "missing";
				yield { type: "chat-started", conversationId, messageId, suiteId: "pet-1", providerId: "openai", modelId: "gpt-4o" };
				await new Promise<void>((resolve) => {
					resolvers.set(conversationId, resolve);
					input.signal?.addEventListener("abort", () => {
						abortedSessions.push(conversationId);
						resolve();
					}, { once: true });
				});
				if (!input.signal?.aborted) {
					yield { type: "chat-text-delta", conversationId, messageId, delta: `来自 ${conversationId} 的回复` };
					yield { type: "chat-completed", conversationId, messageId };
				}
			},
		});

		let failFirstStop = true;
		const stoppedTasks: string[] = [];
		const activeTasks = [
			{ id: "task-a", suiteId: "pet-1", conversationId: s1.id, messageId: "msg-a", title: "在 A 工作", status: "waiting-approval" as const, startedAt: 1, finishedAt: null, operations: [], approval: { id: "ap-a", taskId: "task-a", operation: "read" as const, path: "/tmp/a.txt", scope: "/tmp/a.txt", directory: false, remoteContent: false } },
			{ id: "task-b", suiteId: "pet-1", conversationId: s2.id, messageId: "msg-b", title: "在 B 工作", status: "running" as const, startedAt: 2, finishedAt: null, operations: [], approval: null },
		];
		const assistantClient: AssistantClient = {
			snapshot: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				permission: "approval" as const,
				files: [],
				tasks: activeTasks.map((task) => ({ ...task })),
			})),
			setPermission: vi.fn(async () => ({ suiteId: "pet-1", workspacePath: "/tmp/ws", workspaceBinding: "shared" as const, permission: "approval" as const, files: [], tasks: [] })),
			resolveApproval: vi.fn(async () => {}),
			stopTask: vi.fn(async (_suiteId: string, taskId: string) => {
				stoppedTasks.push(taskId);
				if (failFirstStop) {
					failFirstStop = false;
					throw new Error("request-stop-timeout");
				}
				const target = activeTasks.find((task) => task.id === taskId);
				if (target) (target as { status: string }).status = "cancelled";
			}),
			openWorkspace: vi.fn(async () => {}),
			openResult: vi.fn(async () => {}),
			revealResult: vi.fn(async () => {}),
			chooseResource: vi.fn(async () => null),
		};

		mountChatApp(root, {
			conversationStore: store,
			companionIdentity: { suiteId: "pet-1", name: "小Z" },
			layoutVariant: "classic",
			respond,
			assistantClient,
		});

		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${s1.id}"]`)).not.toBeNull();
			expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${s2.id}"]`)).not.toBeNull();
		});

		// Start turns in both A and B.
		const inputA = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputA.value = "在 A 工作";
		inputA.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(resolvers.has(s1.id)).toBe(true));

		root.querySelector<HTMLButtonElement>(`[data-chat-session-row][data-chat-session-id="${s2.id}"]`)!.click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(s2.id));
		const inputB = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputB.value = "在 B 工作";
		inputB.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(resolvers.has(s2.id)).toBe(true));

		// Rename running session B without interrupting it.
		openSessionContextMenu(root, s2.id, { clientX: 200, clientY: 120 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-rename]")!.click();
		const renameInput = root.querySelector<HTMLInputElement>("[data-chat-rename-input]")!;
		expect(renameInput).not.toBeNull();
		renameInput.value = "会话 B（运行中改名）";
		root.querySelector<HTMLFormElement>("[data-chat-rename-form]")!.dispatchEvent(new Event("submit", { cancelable: true }));
		expect(abortedSessions).toEqual([]);
		expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${s2.id}"]`)?.textContent).toContain("会话 B（运行中改名）");

		// Open delete dialog for busy background session A.
		openSessionContextMenu(root, s1.id, { clientX: 200, clientY: 100 });
		root.querySelector<HTMLButtonElement>("[data-chat-session-delete]")!.click();
		const deleteDialog = root.querySelector("[data-chat-delete-dialog]")!;
		expect(deleteDialog.textContent).toContain("停止该对话的当前轮次");
		expect(deleteDialog.querySelector("[data-chat-delete-confirm]")?.textContent).toBe("停止并删除对话");

		// First attempt fails native stop confirmation: session A and its reply remain intact.
		deleteDialog.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")!.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-delete-error]")?.textContent).toContain("尚未确认停止");
		});
		expect(stoppedTasks).toEqual(["task-a"]);
		expect(abortedSessions).toEqual([]);
		expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${s1.id}"]`)).not.toBeNull();
		expect(root.querySelector("[data-chat-delete-confirm]")?.textContent).toBe("重试停止并删除");

		// Retry succeeds: only session A is stopped and deleted; session B continues and completes.
		root.querySelector<HTMLButtonElement>("[data-chat-delete-confirm]")!.click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-delete-dialog]")).toBeNull();
			expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${s1.id}"]`)).toBeNull();
		});
		expect(stoppedTasks).toEqual(["task-a", "task-a"]);
		expect(abortedSessions).toEqual([s1.id]);

		resolvers.get(s2.id)?.();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain(`来自 ${s2.id} 的回复`);
		});
	});

	it("projects cross-session running, waiting-approval, unread completion, failure, and suite-switch interruption in sidebar without stealing focus", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryConversationStore();
		const sA = await store.createSession({ id: "session-status-a", suiteId: "pet-1", title: "会话 A", titleSource: "user-renamed", createdAt: "2026-12-03T01:00:00.000Z" });
		const sB = await store.createSession({ id: "session-status-b", suiteId: "pet-1", title: "会话 B", titleSource: "user-renamed", createdAt: "2026-12-03T02:00:00.000Z" });
		const sC = await store.createSession({ id: "session-status-c", suiteId: "pet-1", title: "会话 C", titleSource: "user-renamed", createdAt: "2026-12-03T03:00:00.000Z" });
		await store.setActiveSession({ sessionId: sA.id });

		const resolvers = new Map<string, (mode: "complete" | "fail") => void>();
		const respond: PetChatResponder = (input) => ({
			async *[Symbol.asyncIterator]() {
				const conversationId = input.conversationId ?? "missing";
				const messageId = input.messageId ?? "missing";
				yield { type: "chat-started", conversationId, messageId, suiteId: "pet-1", providerId: "openai", modelId: "gpt-4o" };
				const outcome = await new Promise<"complete" | "fail">((resolve) => {
					resolvers.set(conversationId, resolve);
					input.signal?.addEventListener("abort", () => resolve("fail"), { once: true });
				});
				if (input.signal?.aborted) return;
				if (outcome === "fail") {
					yield { type: "chat-failed", conversationId, messageId, error: "provider-unavailable", recoverable: true };
					return;
				}
				yield { type: "chat-text-delta", conversationId, messageId, delta: `完成：${conversationId}` };
				yield { type: "chat-completed", conversationId, messageId };
			},
		});

		const assistantClient: AssistantClient = {
			snapshot: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				permission: "approval" as const,
				files: [],
				tasks: [
					{
						id: "task-approval-b",
						suiteId: "pet-1",
						conversationId: sB.id,
						messageId: "msg-b",
						title: "等待 B 授权",
						status: "waiting-approval" as const,
						startedAt: 2,
						finishedAt: null,
						operations: [],
						approval: {
							id: "approval-b",
							taskId: "task-approval-b",
							operation: "read" as const,
							path: "/tmp/secret.md",
							scope: "/tmp/secret.md",
							directory: false,
							remoteContent: false,
						},
					},
				],
			})),
			setPermission: vi.fn(async () => ({ suiteId: "pet-1", workspacePath: "/tmp/ws", workspaceBinding: "shared" as const, permission: "approval" as const, files: [], tasks: [] })),
			resolveApproval: vi.fn(async () => {}),
			stopTask: vi.fn(async () => {}),
			openWorkspace: vi.fn(async () => {}),
			openResult: vi.fn(async () => {}),
			revealResult: vi.fn(async () => {}),
			chooseResource: vi.fn(async () => null),
		};

		const presenceSignals: Array<{ type: string; conversationId: string; slot: string }> = [];
		const controller = mountChatApp(root, {
			conversationStore: store,
			companionIdentity: { suiteId: "pet-1", name: "小Z" },
			layoutVariant: "rail-stage",
			respond,
			assistantClient,
			onPresenceFeedback: (signal) => {
				presenceSignals.push({ type: signal.type, conversationId: signal.conversationId, slot: signal.slot });
			},
		});

		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="waiting-approval"] [data-chat-session-id="${sB.id}"]`)).not.toBeNull();
		});
		// While on rail-stage 'stage' tab, the history tab surfaces the background waiting-approval dot.
		expect(root.querySelector('[data-chat-history-tab-status="waiting-approval"]')).not.toBeNull();

		// Switch to history tab to verify sidebar badges directly.
		root.querySelector<HTMLButtonElement>("#pet-chat-rail-tab-history")!.click();

		// Start a turn in A, then switch to C and start a turn in C.
		const inputA = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputA.value = "A 正在运行";
		inputA.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(resolvers.has(sA.id)).toBe(true));
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="running"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();

		// Switch to B: B shows its own approval entry in composer; A remains running in sidebar.
		findSessionRowByDataset(root, sB.id).click();
		await vi.waitFor(() => {
			expect(currentSessionId(root)).toBe(sB.id);
			expect(root.querySelector('[data-assistant-approval="approval-b"]')).not.toBeNull();
		});
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="running"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();

		// Complete A in the background: must NOT steal active session B, and marks A as unread completed.
		resolvers.get(sA.id)?.("complete");
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="unread"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();
		});
		expect(currentSessionId(root)).toBe(sB.id);

		// Start C, switch back to A (clearing A's unread badge), then fail C in the background.
		findSessionRowByDataset(root, sC.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sC.id));
		const inputC = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputC.value = "C 会失败";
		inputC.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(resolvers.has(sC.id)).toBe(true));

		findSessionRowByDataset(root, sA.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sA.id));
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="unread"] [data-chat-session-id="${sA.id}"]`)).toBeNull();

		// Hiding chat transfers active background session C onto desktop presence.
		controller.setWindowHidden(true);
		await vi.waitFor(() => {
			expect(presenceSignals.some((signal) => signal.type === "presence-started" && signal.conversationId === sC.id)).toBe(true);
		});
		controller.setWindowHidden(false);

		resolvers.get(sC.id)?.("fail");
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="failed"] [data-chat-session-id="${sC.id}"]`)).not.toBeNull();
		});
		expect(currentSessionId(root)).toBe(sA.id);

		// Start another turn in A and switch pet suite: fallback marks suite-switch interruption.
		const inputA2 = root.querySelector<HTMLTextAreaElement>("[data-chat-input]")!;
		inputA2.value = "切宠会被中断";
		inputA2.dispatchEvent(new Event("input", { bubbles: true }));
		root.querySelector<HTMLButtonElement>("[data-chat-send]")!.click();
		await vi.waitFor(() => expect(root.querySelector("[data-chat-stop]")).not.toBeNull());

		controller.setCompanionIdentity({ suiteId: "pet-2", name: "小Q" });
		await vi.waitFor(async () => {
			const savedA = await store.getSession({ sessionId: sA.id });
			const lastMsgA = savedA?.messages[savedA.messages.length - 1];
			expect(lastMsgA?.metadata).toMatchObject({ status: "interrupted", interruptionReason: "suite-switch" });
		});
		controller.setCompanionIdentity({ suiteId: "pet-1", name: "小Z" });
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${sA.id}"]`)).not.toBeNull();
		});
		findSessionRowByDataset(root, sA.id).click();
		await vi.waitFor(() => {
			expect(root.querySelector("[data-chat-messages]")?.textContent).toContain("本轮中断（切换桌宠）");
		});
		controller.dispose();
	});

	it("isolates concurrent pending approvals across multiple sessions and resolves each independently", async () => {
		const root = document.createElement("div");
		document.body.append(root);
		const store = createMemoryConversationStore();
		const sA = await store.createSession({ id: "session-multi-a", suiteId: "pet-1", title: "待授权 A", titleSource: "user-renamed", createdAt: "2026-12-03T01:00:00.000Z" });
		const sB = await store.createSession({ id: "session-multi-b", suiteId: "pet-1", title: "待授权 B", titleSource: "user-renamed", createdAt: "2026-12-03T02:00:00.000Z" });
		const sC = await store.createSession({ id: "session-multi-c", suiteId: "pet-1", title: "空闲 C", titleSource: "user-renamed", createdAt: "2026-12-03T03:00:00.000Z" });
		await store.setActiveSession({ sessionId: sA.id });

		type MockTask = {
			id: string;
			suiteId: string;
			conversationId: string;
			messageId: string;
			title: string;
			status: "waiting-approval" | "running" | "completed";
			startedAt: number;
			finishedAt: number | null;
			operations: never[];
			approval: {
				id: string;
				taskId: string;
				operation: "read";
				path: string;
				scope: string;
				directory: boolean;
				remoteContent: boolean;
			} | null;
		};
		const tasks: MockTask[] = [
			{
				id: "task-multi-a",
				suiteId: "pet-1",
				conversationId: sA.id,
				messageId: "msg-multi-a",
				title: "读取 A 文件",
				status: "waiting-approval",
				startedAt: 1,
				finishedAt: null,
				operations: [],
				approval: {
					id: "approval-a",
					taskId: "task-multi-a",
					operation: "read",
					path: "/tmp/alpha.md",
					scope: "/tmp/alpha.md",
					directory: false,
					remoteContent: false,
				},
			},
			{
				id: "task-multi-b",
				suiteId: "pet-1",
				conversationId: sB.id,
				messageId: "msg-multi-b",
				title: "读取 B 文件",
				status: "waiting-approval",
				startedAt: 2,
				finishedAt: null,
				operations: [],
				approval: {
					id: "approval-b",
					taskId: "task-multi-b",
					operation: "read",
					path: "/tmp/beta.md",
					scope: "/tmp/beta.md",
					directory: false,
					remoteContent: false,
				},
			},
		];

		const resolveApproval = vi.fn(async (_suiteId: string, taskId: string, _approvalId: string, allow: boolean) => {
			const target = tasks.find((task) => task.id === taskId);
			if (target) {
				target.status = allow ? "running" : "completed";
				target.approval = null;
				target.finishedAt = allow ? null : 10;
			}
		});
		const assistantClient: AssistantClient = {
			snapshot: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				permission: "approval" as const,
				files: [],
				tasks: tasks.map((task) => ({ ...task, approval: task.approval ? { ...task.approval } : null })),
			})),
			setPermission: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				permission: "approval" as const,
				files: [],
				tasks: [],
			})),
			resolveApproval,
			stopTask: vi.fn(async () => {}),
			openWorkspace: vi.fn(async () => {}),
			openResult: vi.fn(async () => {}),
			revealResult: vi.fn(async () => {}),
			chooseResource: vi.fn(async () => null),
		};

		const controller = mountChatApp(root, {
			conversationStore: store,
			companionIdentity: { suiteId: "pet-1", name: "小Z" },
			layoutVariant: "classic",
			assistantClient,
		});

		// Both A and B show waiting-approval in the sidebar simultaneously; A's composer shows only approval-a.
		await vi.waitFor(() => {
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="waiting-approval"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="waiting-approval"] [data-chat-session-id="${sB.id}"]`)).not.toBeNull();
			expect(root.querySelector('[data-assistant-approval="approval-a"]')).not.toBeNull();
		});
		expect(root.querySelector('[data-assistant-approval="approval-b"]')).toBeNull();
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status] [data-chat-session-id="${sC.id}"]`)).toBeNull();

		// Switching to idle session C hides all approval cards in composer while keeping both sidebar badges.
		findSessionRowByDataset(root, sC.id).click();
		await vi.waitFor(() => expect(currentSessionId(root)).toBe(sC.id));
		expect(root.querySelector("[data-assistant-approval]")).toBeNull();
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="waiting-approval"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();
		expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="waiting-approval"] [data-chat-session-id="${sB.id}"]`)).not.toBeNull();

		// Switching to B shows only approval-b.
		findSessionRowByDataset(root, sB.id).click();
		await vi.waitFor(() => {
			expect(currentSessionId(root)).toBe(sB.id);
			expect(root.querySelector('[data-assistant-approval="approval-b"]')).not.toBeNull();
		});
		expect(root.querySelector('[data-assistant-approval="approval-a"]')).toBeNull();

		// Return to A and approve ONLY A: A moves to running while B remains waiting-approval.
		findSessionRowByDataset(root, sA.id).click();
		await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval="approval-a"]')).not.toBeNull());
		root.querySelector<HTMLButtonElement>('[data-assistant-approve="task-multi-a"]')!.click();
		await vi.waitFor(() => {
			expect(resolveApproval).toHaveBeenCalledWith("pet-1", "task-multi-a", "approval-a", true);
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="running"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();
			expect(root.querySelector(`[data-chat-session-item][data-chat-session-status="waiting-approval"] [data-chat-session-id="${sB.id}"]`)).not.toBeNull();
		});

		// Switch back to B and independently deny B.
		findSessionRowByDataset(root, sB.id).click();
		await vi.waitFor(() => expect(root.querySelector('[data-assistant-approval="approval-b"]')).not.toBeNull());
		root.querySelector<HTMLButtonElement>('[data-assistant-deny="task-multi-b"]')!.click();
		await vi.waitFor(() => {
			expect(resolveApproval).toHaveBeenCalledWith("pet-1", "task-multi-b", "approval-b", false);
			expect(root.querySelector('[data-assistant-approval="approval-b"]')).toBeNull();
		});

		controller.dispose();
	});
});
