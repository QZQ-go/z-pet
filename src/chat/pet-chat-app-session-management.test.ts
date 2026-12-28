// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { createMemoryConversationStore } from "./conversation-memory-store";
import { createConversationStoreFromPetChatHistoryStore } from "./conversation-history-store-adapter";
import type { PetChatResponder } from "./pet-chat-app";
import type { AssistantClient } from "../assistant/assistant-client";
import { createMemoryPetChatHistoryStore } from "./pet-chat-history-store";
import {
	createSingleConversationHistoryStore,
	createTwoConversationHistoryStore,
	currentSessionId,
	findSessionRowByDataset,
	openSessionContextMenu,
	useChatAppTestHarness,
} from "./pet-chat-app-test-helpers";

describe("pet-chat-app", () => {
	const mountChatApp = useChatAppTestHarness();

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
			{ id: "task-a", suiteId: "pet-1", conversationId: s1.id, messageId: "msg-a", title: "在 A 工作", status: "waiting-host" as const, startedAt: 1, finishedAt: null, operations: [], hostRequest: { id: "confirmation", taskId: "task-a", tool: "ai_connection_list", createdAt: 1 } },
			{ id: "task-b", suiteId: "pet-1", conversationId: s2.id, messageId: "msg-b", title: "在 B 工作", status: "running" as const, startedAt: 2, finishedAt: null, operations: [] },
		];
		const assistantClient: AssistantClient = {
			snapshot: vi.fn(async () => ({
				suiteId: "pet-1",
				workspacePath: "/tmp/ws",
				workspaceBinding: "shared" as const,
				files: [],
				tasks: activeTasks.map((task) => ({ ...task })),
			})),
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
});
