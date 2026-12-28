// Shared fixtures for the chat app integration tests. Each test owns its mounts and stores.
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { AiChatEvent } from "../ai/ai-chat-events";
import type { ChatAttachmentStorageDriver, ChatAttachmentWriteInput } from "./chat-attachment-storage";
import { mountPetChatApp } from "./pet-chat-app";
import { createMemoryPetChatHistoryStore } from "./pet-chat-history-store";
import { createTrackedMountRegistry } from "../test-mount-registry";

export async function* streamEvents(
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

export function setInputFiles(input: HTMLInputElement, files: readonly File[]): void {
	Object.defineProperty(input, "files", {
		value: files,
		configurable: true,
	});
}

export async function selectChatAttachment(root: HTMLElement, files: readonly File[]): Promise<void> {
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

export function currentSessionId(root: HTMLElement): string {
	const id = root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId;
	if (!id) throw new Error("Expected an active session");
	return id;
}

export function visibleMessageId(root: HTMLElement, index = 0): string {
	const id = root.querySelectorAll<HTMLElement>('[data-chat-message]')[index]?.dataset.chatMessageId;
	if (!id) throw new Error("Expected a visible message");
	return id;
}

export function openSessionContextMenu(root: HTMLElement, sessionId: string, init: MouseEventInit = {}): MouseEvent {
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

export function createSingleConversationHistoryStore() {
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

export function createTwoConversationHistoryStore() {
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

export function findSessionRowByDataset(root: HTMLElement, sessionId: string): HTMLButtonElement {
	const row = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-chat-session-row]"))
		.find((candidate) => candidate.dataset.chatSessionId === sessionId);
	if (!row) throw new Error(`Expected session row ${sessionId} to mount`);
	return row;
}

export function createMemoryChatAttachmentStorageDriver(): ChatAttachmentStorageDriver & {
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

/**
 * 历史水合落定前发送门禁会拦截提交（ZP-2026-0195.7）：带 conversationStore 挂载时
 * 首个会话只是占位，ready 之前发送会被丢弃。水合是纯 promise 链路，假定时器下
 * 逐拍推进直到壳层报告落定状态；failed 也算落定，发送按持久化重试路径恢复。
 */
export async function waitForHistoryHydration(root: HTMLElement): Promise<void> {
	for (let tick = 0; tick < 100; tick += 1) {
		const status = root.querySelector(".pet-chat-shell")?.getAttribute("data-chat-history-load-status");
		if (status === "ready" || status === "failed") return;
		await vi.advanceTimersByTimeAsync(0);
	}
	throw new Error("Expected chat history hydration to settle");
}

/** Registers a fresh mount registry for every test in the calling suite. */
export function useChatAppTestHarness() {
	let mounts: ReturnType<typeof createTrackedMountRegistry>;
	beforeEach(() => {
		mounts = createTrackedMountRegistry();
		vi.useFakeTimers();
		vi.stubGlobal("FileReader", MockFileReader);
		vi.stubGlobal("Image", MockImage);
	});
	afterEach(() => {
		// Release controller-owned listeners and subscriptions before restoring the test environment.
		try {
			mounts.releaseAll();
		} finally {
			vi.useRealTimers();
			vi.unstubAllGlobals();
			document.body.replaceChildren();
		}
	});

	return function mountChatApp(root: HTMLElement, options?: Parameters<typeof mountPetChatApp>[1]) {
		const controller = mountPetChatApp(root, options);
		const dispose = mounts.track(() => controller.dispose());
		return { ...controller, dispose };
	};
}
