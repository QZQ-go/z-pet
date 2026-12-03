// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssistantClient } from '../assistant/assistant-client';
import { createMemoryConversationStore } from './conversation-memory-store';
import {
	createPetChatExecutionOwner,
	mountPetChatApp,
	type PetChatResponder,
} from './pet-chat-app';

function createDeferred<T = void>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

describe('pet-chat-execution-owner', () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it('keeps concurrent turns streaming and persisting across view detach/remount without resending', async () => {
		const store = createMemoryConversationStore();
		const sA = await store.createSession({
			id: 'owner-session-a',
			suiteId: 'pet-1',
			title: '会话 A',
			titleSource: 'user-renamed',
			createdAt: '2026-12-03T01:00:00.000Z',
		});
		const sB = await store.createSession({
			id: 'owner-session-b',
			suiteId: 'pet-1',
			title: '会话 B',
			titleSource: 'user-renamed',
			createdAt: '2026-12-03T02:00:00.000Z',
		});
		await store.setActiveSession({ sessionId: sA.id });

		const gateA = createDeferred<void>();
		const gateB1 = createDeferred<void>();
		const gateB2 = createDeferred<void>();
		const abortedSessions: string[] = [];
		const startedRequests: string[] = [];

		const respond: PetChatResponder = (input) => ({
			async *[Symbol.asyncIterator]() {
				const conversationId = input.conversationId ?? 'missing';
				const messageId = input.messageId ?? 'missing';
				startedRequests.push(conversationId);
				input.signal?.addEventListener('abort', () => abortedSessions.push(conversationId), { once: true });
				yield { type: 'chat-started', conversationId, messageId, suiteId: 'pet-1', providerId: 'openai', modelId: 'gpt-4o' };
				if (conversationId === sA.id) {
					yield { type: 'chat-text-delta', conversationId, messageId, delta: 'A-前半段' };
					await gateA.promise;
					if (input.signal?.aborted) return;
					yield { type: 'chat-text-delta', conversationId, messageId, delta: '+A-离线完成' };
					yield { type: 'chat-completed', conversationId, messageId };
					return;
				}
				yield { type: 'chat-text-delta', conversationId, messageId, delta: 'B-第一段' };
				await gateB1.promise;
				if (input.signal?.aborted) return;
				yield { type: 'chat-text-delta', conversationId, messageId, delta: '+B-卸载期增量' };
				await gateB2.promise;
				if (input.signal?.aborted) return;
				yield { type: 'chat-text-delta', conversationId, messageId, delta: '+B-重建后完成' };
				yield { type: 'chat-completed', conversationId, messageId };
			},
		});

		const stopTask = vi.fn(async () => {});
		const assistantClient: AssistantClient = {
			snapshot: vi.fn(async () => ({
				suiteId: 'pet-1',
				workspacePath: '/tmp/ws',
				workspaceBinding: 'shared' as const,
				permission: 'approval' as const,
				files: [],
				tasks: [],
			})),
			setPermission: vi.fn(async () => ({
				suiteId: 'pet-1',
				workspacePath: '/tmp/ws',
				workspaceBinding: 'shared' as const,
				permission: 'approval' as const,
				files: [],
				tasks: [],
			})),
			resolveApproval: vi.fn(async () => {}),
			stopTask,
			openWorkspace: vi.fn(async () => {}),
			openResult: vi.fn(async () => {}),
			revealResult: vi.fn(async () => {}),
			chooseResource: vi.fn(async () => null),
		};

		const executionOwner = createPetChatExecutionOwner({
			conversationStore: store,
			assistantClient,
			companionIdentity: { suiteId: 'pet-1', name: '小Z' },
		});

		const firstRoot = document.createElement('div');
		document.body.append(firstRoot);
		const firstView = mountPetChatApp(firstRoot, {
			executionOwner,
			conversationStore: store,
			assistantClient,
			companionIdentity: { suiteId: 'pet-1', name: '小Z' },
			layoutVariant: 'classic',
			respond,
		});

		await vi.waitFor(() => {
			expect(firstRoot.querySelector(`[data-chat-session-row][data-chat-session-id="${sA.id}"]`)).not.toBeNull();
			expect(firstRoot.querySelector(`[data-chat-session-row][data-chat-session-id="${sB.id}"]`)).not.toBeNull();
		});

		// Start turns in A and B.
		const inputA = firstRoot.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		inputA.value = '在 A 执行';
		inputA.dispatchEvent(new Event('input', { bubbles: true }));
		firstRoot.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		await vi.waitFor(() => expect(firstRoot.querySelector('[data-chat-messages]')?.textContent).toContain('A-前半段'));

		firstRoot.querySelector<HTMLButtonElement>(`[data-chat-session-row][data-chat-session-id="${sB.id}"]`)!.click();
		await vi.waitFor(() => expect(firstRoot.querySelector('[data-chat-messages]')?.getAttribute('data-conversation-id')).toBe(sB.id));
		const inputB = firstRoot.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		inputB.value = '在 B 执行';
		inputB.dispatchEvent(new Event('input', { bubbles: true }));
		firstRoot.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		await vi.waitFor(() => expect(firstRoot.querySelector('[data-chat-messages]')?.textContent).toContain('B-第一段'));

		// Unmount the first view while preserving execution owner.
		firstView.dispose({ preserveExecution: true });
		firstRoot.remove();
		expect(abortedSessions).toEqual([]);
		expect(stopTask).not.toHaveBeenCalled();

		// While detached (zero DOM mounted): A completes, B streams another delta.
		gateA.resolve();
		gateB1.resolve();
		await vi.waitFor(async () => {
			const persistedA = await store.getSession({ sessionId: sA.id });
			const lastA = persistedA?.messages[persistedA.messages.length - 1];
			expect(lastA?.content).toBe('A-前半段+A-离线完成');
			expect(lastA?.metadata?.status).toBe('completed');
		});
		await vi.waitFor(() => {
			const liveB = executionOwner.getSessionById(sB.id);
			const lastB = liveB?.messages[liveB.messages.length - 1];
			expect(lastB?.text).toContain('+B-卸载期增量');
		});

		// Mount a brand-new view against the same executionOwner.
		const secondRoot = document.createElement('div');
		document.body.append(secondRoot);
		const secondView = mountPetChatApp(secondRoot, {
			executionOwner,
			conversationStore: store,
			assistantClient,
			companionIdentity: { suiteId: 'pet-1', name: '小Z' },
			layoutVariant: 'classic',
			respond,
		});

		// Re-attached view shows B still running with its Stop button and accumulated deltas,
		// plus A's unread completion badge — with zero resent requests.
		expect(secondRoot.querySelector('[data-chat-messages]')?.getAttribute('data-conversation-id')).toBe(sB.id);
		expect(secondRoot.querySelector('[data-chat-messages]')?.textContent).toContain('B-第一段+B-卸载期增量');
		expect(secondRoot.querySelector('[data-chat-stop]')).not.toBeNull();
		expect(secondRoot.querySelector(`[data-chat-session-item][data-chat-session-status="unread"] [data-chat-session-id="${sA.id}"]`)).not.toBeNull();
		expect(startedRequests).toEqual([sA.id, sB.id]);

		// Complete B and verify final content streams right into the remounted DOM and persists.
		gateB2.resolve();
		await vi.waitFor(() => {
			expect(secondRoot.querySelector('[data-chat-messages]')?.textContent).toContain('B-第一段+B-卸载期增量+B-重建后完成');
			expect(secondRoot.querySelector('[data-chat-stop]')).toBeNull();
		});
		await vi.waitFor(async () => {
			const persistedB = await store.getSession({ sessionId: sB.id });
			const lastB = persistedB?.messages[persistedB.messages.length - 1];
			expect(lastB?.metadata?.status).toBe('completed');
		});

		secondView.dispose();
		expect(executionOwner.isDisposed()).toBe(true);
	});

	it('interrupts active execution and flushes partial content on host pagehide/dispose (ZP-2026-0186)', async () => {
		const store = createMemoryConversationStore();
		const session = await store.createSession({
			id: 'owner-exit-session',
			suiteId: 'pet-1',
			title: '退出恢复',
			titleSource: 'user-renamed',
			createdAt: '2026-12-03T01:00:00.000Z',
		});
		await store.setActiveSession({ sessionId: session.id });

		const aborted = vi.fn();
		const respond: PetChatResponder = (input) => ({
			async *[Symbol.asyncIterator]() {
				const conversationId = input.conversationId ?? 'missing';
				const messageId = input.messageId ?? 'missing';
				yield { type: 'chat-started', conversationId, messageId, suiteId: 'pet-1', providerId: 'openai', modelId: 'gpt-4o' };
				yield { type: 'chat-text-delta', conversationId, messageId, delta: '退出前已收到' };
				await new Promise<void>((resolve) => {
					input.signal?.addEventListener('abort', () => {
						aborted();
						resolve();
					}, { once: true });
				});
			},
		});

		const executionOwner = createPetChatExecutionOwner({
			conversationStore: store,
			companionIdentity: { suiteId: 'pet-1', name: '小Z' },
		});
		const root = document.createElement('div');
		document.body.append(root);
		mountPetChatApp(root, {
			executionOwner,
			conversationStore: store,
			companionIdentity: { suiteId: 'pet-1', name: '小Z' },
			layoutVariant: 'classic',
			respond,
		});

		await vi.waitFor(() => expect(root.querySelector(`[data-chat-session-row][data-chat-session-id="${session.id}"]`)).not.toBeNull());
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = '模拟应用退出';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		await vi.waitFor(() => expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('退出前已收到'));

		// Real pagehide terminates execution and persists interrupted partial reply.
		window.dispatchEvent(new Event('pagehide'));
		expect(aborted).toHaveBeenCalledOnce();
		expect(executionOwner.isDisposed()).toBe(true);
		await vi.waitFor(async () => {
			const saved = await store.getSession({ sessionId: session.id });
			const last = saved?.messages[saved.messages.length - 1];
			expect(last?.content).toBe('退出前已收到');
			expect(last?.metadata).toMatchObject({ status: 'interrupted', interruptionReason: 'disposed' });
		});
	});
});
