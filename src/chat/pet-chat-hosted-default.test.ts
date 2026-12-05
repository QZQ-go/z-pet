// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createFakePreferencesRepository } from '../state/pet-preferences-repository-fake';
import { createPetPreferencesRepositoryService } from '../state/pet-preferences-repository-service';
import { createPetPreferencesOperations } from '../state/pet-preferences-service-operations';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import type { ConversationTitleGenerator } from './conversation-title-generator';
import type { HostedChatClient, HostedChatSnapshot, HostedChatTurnRequest, HostedTurn } from './hosted-chat';
import { mountPetChatApp, type PetChatAppController } from './pet-chat-app';

const date = '2026-12-05T00:00:00.000Z';
const running: HostedTurn = {
	target: { conversationId: 'chat', suiteId: 'pet', attemptId: 'attempt' },
	submissionId: 'submit-1', messageId: 'message', message: '第一条消息',
	createdAt: date, state: 'running', taskId: null, projectionPending: false,
};
const succeeded: HostedTurn = { ...running, state: 'succeeded', reply: '首条完整回复', completedAtMs: Date.parse(date) };
const userRow = { id: 'message', sessionId: 'chat', createdAt: date, role: 'user' as const, content: '第一条消息', includeInAiHistory: true };
const replyRow = {
	id: 'attempt', sessionId: 'chat', createdAt: date, role: 'assistant' as const, content: '首条完整回复',
	metadata: { status: 'completed' as const }, includeInAiHistory: true,
};
const mounted: PetChatAppController[] = [];

afterEach(() => {
	mounted.splice(0).forEach((view) => view.dispose());
	document.body.replaceChildren();
	window.localStorage.clear();
});

function harness(turns: HostedTurn[], session: Partial<ConversationSession> = {}, titleGenerator?: ConversationTitleGenerator) {
	const listeners = new Set<(snapshot: HostedChatSnapshot) => void>();
	let snapshot: HostedChatSnapshot = { revision: 1, suiteId: 'pet', turns, forkCreationEnabled: true };
	const submit = vi.fn<HostedChatClient['submit']>().mockResolvedValue({ status: 'accepted', turn: running });
	const hostedChat: HostedChatClient = {
		list: async (_suite, sessionId) => sessionId === undefined ? snapshot
			: { ...snapshot, turns: snapshot.turns.filter((item) => item.target.conversationId === sessionId) },
		subscribe(_suite, receive) {
			listeners.add(receive);
			receive(snapshot);
			return () => { listeners.delete(receive); };
		},
		submit, stop: vi.fn().mockResolvedValue(undefined), fork: vi.fn(), delete: vi.fn(),
	};
	const full: ConversationSession = {
		id: 'chat', suiteId: 'pet', title: '', titleSource: 'default', createdAt: date, updatedAt: date,
		linearHistory: true, historyRevision: 0, messages: [], ...session,
	};
	const store = createMemoryConversationStore({ activeSessionId: 'chat', sessions: [full] });
	const updateSessionTitle = vi.spyOn(store, 'updateSessionTitle');
	const legacyRespond = vi.fn();
	const aiSettingsStore = createMemoryAiSettingsStore({
		configurations: [{
			id: 'test', providerId: 'openai-compatible', baseURL: 'http://127.0.0.1:12345/v1',
			apiFormat: 'openai-chat-completions', modelId: 'test', models: [{ id: 'test', enabled: true, source: 'manual' }],
		}],
	});
	aiSettingsStore.setDefaultChatModel({ configurationId: aiSettingsStore.getConfigurations()[0].id, modelId: 'test' });
	return {
		submit, store, updateSessionTitle, legacyRespond,
		publish(next: HostedTurn[]) {
			snapshot = { ...snapshot, revision: snapshot.revision + 1, turns: next };
			listeners.forEach((receive) => receive(snapshot));
		},
		async send(root: HTMLElement, text: string) {
			const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
			input.value = text;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
			root.querySelector<HTMLButtonElement>('[data-chat-send]')!.click();
		},
		async mount() {
			const preferences = createPetPreferencesRepositoryService({ repository: createFakePreferencesRepository() });
			const root = document.createElement('div');
			document.body.append(root);
			const view = mountPetChatApp(root, {
				hostedChat, aiSettingsStore, conversationStore: store, titleGenerator,
				petPreferencesRepositoryService: preferences, petPreferencesOperations: createPetPreferencesOperations(preferences),
				companionIdentity: { suiteId: 'pet' }, respond: legacyRespond, layoutVariant: 'classic',
				captureResponderContext: () => ({ suiteId: 'pet', prepareHosted: async () => ({}) as HostedChatTurnRequest }),
			});
			mounted.push(view);
			await vi.waitFor(() => expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
			return { root, view };
		},
	};
}

describe('hosted chat as the only desktop chat path', () => {
	it('keeps a conversation the window path wrote readable and starts a hosted one for a new message', async () => {
		const fixture = harness([], {
			title: '旧版本会话标题', titleSource: 'ai-generated',
			messages: [userRow, { ...replyRow, id: 'old-reply' }],
		});
		const { root } = await fixture.mount();
		await vi.waitFor(() => expect(root.querySelector('[data-chat-legacy-conversation]')?.textContent).toContain('仅可查看'));
		expect(root.querySelector('[data-chat-fork-message]')).toBeNull();
		for (const action of ['edit', 'regenerate']) {
			expect(root.querySelector<HTMLButtonElement>(`[data-chat-${action}-message]`)?.disabled, action).toBe(true);
		}

		await fixture.send(root, '接着旧话题问');
		await vi.waitFor(() => expect(fixture.submit).toHaveBeenCalledOnce());
		const submission = fixture.submit.mock.calls[0][0];
		expect(submission.conversationId).not.toBe('chat');
		expect(submission).toMatchObject({ suiteId: 'pet', message: '接着旧话题问' });
		expect(await fixture.store.getActiveSessionId()).toBe(submission.conversationId);
		expect(await fixture.store.getSession({ sessionId: submission.conversationId }))
			.toMatchObject({ suiteId: 'pet', messages: [] });
		expect((await fixture.store.getSession({ sessionId: 'chat' }))?.messages).toHaveLength(2);
		expect(root.querySelector('[data-chat-legacy-conversation]')).toBeNull();
		expect(fixture.legacyRespond).not.toHaveBeenCalled();
	});

	it('keeps editing and forking on a conversation the host owns', async () => {
		const fixture = harness([succeeded], { title: '已命名', titleSource: 'user-renamed', messages: [userRow, replyRow] });
		const { root } = await fixture.mount();
		expect(root.querySelector('[data-chat-legacy-conversation]')).toBeNull();
		expect(root.querySelector('[data-chat-edit-message][data-chat-message-id="message"]')).not.toBeNull();
		expect(root.querySelector('[data-chat-fork-message][data-chat-message-id="attempt"]')).not.toBeNull();
	});

	it('stores the first message as the fallback title and replaces it once the first reply finishes', async () => {
		const titleGenerator = vi.fn<ConversationTitleGenerator>()
			.mockResolvedValue({ status: 'generated', title: '生成的标题', modelId: 'test' });
		const fixture = harness([], {}, titleGenerator);
		const { root } = await fixture.mount();
		await fixture.send(root, '第一条消息');
		await vi.waitFor(() => expect(fixture.submit).toHaveBeenCalledOnce());
		expect(titleGenerator).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(fixture.updateSessionTitle).toHaveBeenCalledWith({
			sessionId: 'chat', title: '第一条消息', titleSource: 'first-user-message', expectedTitleSources: ['default'],
		}));

		await fixture.store.appendMessage(userRow);
		await fixture.store.appendMessage({ ...replyRow, parentId: userRow.id });
		fixture.publish([succeeded]);
		await vi.waitFor(() => expect(titleGenerator).toHaveBeenCalledOnce());
		expect(titleGenerator.mock.calls[0][0]).toMatchObject({
			sessionId: 'chat', fallbackTitle: '第一条消息',
			userMessage: { text: '第一条消息' }, assistantMessage: { text: '首条完整回复' },
		});
		await vi.waitFor(async () => expect(await fixture.store.getSession({ sessionId: 'chat' }))
			.toMatchObject({ title: '生成的标题', titleSource: 'ai-generated' }));
		await vi.waitFor(() => expect(root.querySelector('[data-chat-session-row][data-chat-session-id="chat"]')?.textContent).toContain('生成的标题'));
	});

	it('titles a reply that finished while no window was watching', async () => {
		const titleGenerator = vi.fn<ConversationTitleGenerator>()
			.mockResolvedValue({ status: 'generated', title: '后台完成的标题', modelId: 'test' });
		const fixture = harness([succeeded], { title: '第一条消息', titleSource: 'first-user-message', messages: [userRow, replyRow] }, titleGenerator);
		await fixture.mount();
		await vi.waitFor(() => expect(titleGenerator).toHaveBeenCalledOnce());
		await vi.waitFor(async () => expect(await fixture.store.getSession({ sessionId: 'chat' }))
			.toMatchObject({ title: '后台完成的标题', titleSource: 'ai-generated' }));
		expect(fixture.submit).not.toHaveBeenCalled();
	});

	it('does not repeat a title generation that already failed', async () => {
		const titleGenerator = vi.fn<ConversationTitleGenerator>();
		const fixture = harness([succeeded], {
			title: '第一条消息', titleSource: 'first-user-message', titleGenerationErrorCode: 'provider-unavailable',
			messages: [userRow, replyRow],
		}, titleGenerator);
		await fixture.mount();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(titleGenerator).not.toHaveBeenCalled();
		expect(fixture.updateSessionTitle).not.toHaveBeenCalled();
	});
});
