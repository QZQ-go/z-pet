// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createMemoryAiSettingsStore } from "../ai/ai-settings-store";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import {
	createSingleConversationHistoryStore,
	findSessionRowByDataset,
	streamEvents,
	useChatAppTestHarness,
} from "./pet-chat-app-test-helpers";

describe("pet-chat-app", () => {
	const mountChatApp = useChatAppTestHarness();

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
});
