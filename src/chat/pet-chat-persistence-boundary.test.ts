// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession, ConversationStore } from './conversation-store';
import { mountPetChatApp, type PetChatAppController, type PetChatResponder } from './pet-chat-app';

const controllers: PetChatAppController[] = [];
const date = '2026-10-07T00:00:00.000Z';

afterEach(() => {
	controllers.splice(0).forEach(controller => controller.dispose());
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function session(id: string, suiteId: string, content: string): ConversationSession {
	return {
		id, suiteId, title: id, titleSource: 'user-renamed',
		linearHistory: true, historyRevision: 0, createdAt: date, updatedAt: date,
		currentMessageId: `${id}-user`,
		messages: [{
			id: `${id}-user`, sessionId: id, sequence: 0,
			role: 'user', content, includeInAiHistory: true, createdAt: date,
		}],
	};
}

function rootElement(): HTMLElement {
	const root = document.createElement('div');
	document.body.append(root);
	return root;
}

function mount(root: HTMLElement, options: Parameters<typeof mountPetChatApp>[1]): PetChatAppController {
	const controller = mountPetChatApp(root, options);
	controllers.push(controller);
	return controller;
}

async function ready(root: HTMLElement): Promise<void> {
	await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready'));
}

function click(root: HTMLElement, selector: string): void {
	const button = root.querySelector<HTMLButtonElement>(selector);
	expect(button, selector).not.toBeNull();
	button!.click();
}

function activeSessionId(root: HTMLElement): string {
	const id = root.querySelector<HTMLElement>('[data-chat-session-row][aria-current="page"]')?.dataset.chatSessionId;
	if (!id) throw new Error('Expected an active session');
	return id;
}

function submit(root: HTMLElement, text: string): void {
	const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
	input.value = text;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	click(root, '[data-chat-send]');
}

function responder() {
	return vi.fn<PetChatResponder>(async function* (input) {
		const text = input.messages[input.messages.length - 1]?.content;
		yield { type: 'chat-text-delta', conversationId: input.conversationId!, messageId: input.messageId!, delta: `Reply to ${text}` };
		yield { type: 'chat-completed', conversationId: input.conversationId!, messageId: input.messageId! };
	});
}

async function sendAndPersist(root: HTMLElement, store: ConversationStore, text: string): Promise<string> {
	const id = activeSessionId(root);
	submit(root, text);
	await vi.waitFor(async () => {
		const saved = await store.getSession({ sessionId: id });
		expect(saved?.messages.map(message => message.content)).toEqual([text, `Reply to ${text}`]);
		expect(root.querySelector('[data-chat-stop]')).toBeNull();
	});
	return id;
}

describe('chat persistence boundary UI contracts with an injected canonical memory store', () => {
	it.each(['resolve', 'reject'] as const)('ignores %s of a disposed hydrate after a new controller mounts', async outcome => {
		const root = rootElement();
		const oldStore = createMemoryConversationStore();
		let resolveRead!: (id: string | undefined) => void;
		let rejectRead!: (error: Error) => void;
		const pendingRead = new Promise<string | undefined>((resolve, reject) => {
			resolveRead = resolve;
			rejectRead = reject;
		});
		vi.spyOn(oldStore, 'getActiveSessionId').mockReturnValue(pendingRead);
		const createOldSession = vi.spyOn(oldStore, 'createSession');
		const oldController = mount(root, {
			conversationStore: oldStore, companionIdentity: { suiteId: 'old-suite' }, initialDraftText: 'Old draft',
		});
		oldController.dispose();

		const currentStore = createMemoryConversationStore({
			activeSessionId: 'current', sessions: [session('current', 'current-suite', 'Current saved message')],
		});
		mount(root, {
			conversationStore: currentStore, companionIdentity: { suiteId: 'current-suite' }, initialDraftText: 'Current draft',
		});
		await ready(root);
		const currentMarkup = root.innerHTML;
		const currentInput = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
		if (outcome === 'resolve') resolveRead(undefined);
		else rejectRead(new Error('Old read failed'));
		await new Promise(resolve => setTimeout(resolve, 0));

		expect(createOldSession).not.toHaveBeenCalled();
		expect(root.innerHTML).toBe(currentMarkup);
		expect(root.querySelector('[data-chat-input]')).toBe(currentInput);
		expect(currentInput?.value).toBe('Current draft');
		expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('Current saved message');
	});

	it('keeps suite histories isolated through A to B to A and controller restarts', async () => {
		const root = rootElement();
		const store = createMemoryConversationStore();
		const respond = responder();
		const controller = mount(root, { conversationStore: store, respond, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		const firstA = await sendAndPersist(root, store, 'A first turn');
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		const sessionB = await sendAndPersist(root, store, 'B only turn');
		controller.setCompanionIdentity({ suiteId: 'suite-a' });
		const secondA = await sendAndPersist(root, store, 'A return turn');
		expect(new Set([firstA, sessionB, secondA]).size).toBe(3);
		expect((await store.getSession({ sessionId: firstA }))?.suiteId).toBe('suite-a');
		expect((await store.getSession({ sessionId: sessionB }))?.suiteId).toBe('suite-b');
		expect((await store.getSession({ sessionId: secondA }))?.suiteId).toBe('suite-a');
		expect(respond.mock.calls.map(([input]) => input.messages.map(message => message.content))).toEqual([
			['A first turn'], ['B only turn'], ['A return turn'],
		]);
		controller.dispose();

		const restartedA = mount(root, { conversationStore: store, respond, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		expect(activeSessionId(root)).toBe(secondA);
		expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('A return turn');
		expect(root.querySelector('[data-chat-messages]')?.textContent).not.toContain('B only turn');
		restartedA.dispose();
		mount(root, { conversationStore: store, respond, companionIdentity: { suiteId: 'suite-b' } });
		await ready(root);
		expect(activeSessionId(root)).toBe(sessionB);
		expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('B only turn');
		expect(root.querySelector('[data-chat-messages]')?.textContent).not.toContain('A return turn');
		expect((await store.listSessions()).map(summary => summary.id).sort()).toEqual([firstA, sessionB, secondA].sort());
	});

	it('scopes the session sidebar to the current suite across mounts and live suite switches', async () => {
		const root = rootElement();
		const unassigned = (id: string, content: string): ConversationSession => ({ ...session(id, 'suite-dropped', content), suiteId: undefined });
		const store = createMemoryConversationStore({
			activeSessionId: 'ganyu-1',
			sessions: [
				session('liuying-1', 'suite-liuying', '流萤的星穹列车回忆'),
				session('ganyu-1', 'suite-ganyu', '甘雨的月海亭备忘'),
				unassigned('legacy-1', '无主的遗留记录'),
			],
		});
		const controller = mount(root, { conversationStore: store, respond: responder(), companionIdentity: { suiteId: 'suite-ganyu' } });
		await ready(root);
		const rowIds = () => Array.from(root.querySelectorAll<HTMLElement>('[data-chat-session-row]')).map(row => row.dataset.chatSessionId);
		expect(rowIds()).toContain('ganyu-1');
		expect(rowIds()).toContain('legacy-1');
		expect(rowIds()).not.toContain('liuying-1');

		controller.setCompanionIdentity({ suiteId: 'suite-liuying' });
		await vi.waitFor(() => {
			expect(rowIds()).toContain('liuying-1');
			expect(rowIds()).not.toContain('ganyu-1');
		});
		expect(rowIds()).toContain('legacy-1');
		controller.dispose();
	});

	it('retains A unsaved warnings after successfully reloading a different session B', async () => {
		const root = rootElement();
		const store = createMemoryConversationStore({
			activeSessionId: 'session-a',
			sessions: [session('session-a', 'suite-a', 'Saved A message'), session('session-b', 'suite-a', 'Saved B message')],
		});
		const update = store.updateMessageContent.bind(store);
		vi.spyOn(store, 'updateMessageContent').mockImplementation(async input => {
			if (input.sessionId === 'session-a' && input.metadata?.status === 'completed') throw new Error('A disk write failed');
			return update(input);
		});
		const respond = responder();
		mount(root, { conversationStore: store, respond, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		submit(root, 'A unsaved reply');
		await vi.waitFor(() => {
			expect(root.querySelector('[data-chat-stop]')).toBeNull();
			expect(root.querySelector('.pet-chat-history-notice[role="alert"]')).not.toBeNull();
			expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('Reply to A unsaved reply');
		});
		expect((await store.getSession({ sessionId: 'session-a' }))?.messages.some(message => message.metadata?.status === 'completed')).toBe(false);

		const getSession = store.getSession.bind(store);
		vi.spyOn(store, 'getSession').mockImplementationOnce(async input => {
			if (input.sessionId === 'session-b') throw new Error('B read temporarily failed');
			return getSession(input);
		});
		click(root, '[data-chat-session-row][data-chat-session-id="session-b"]');
		await vi.waitFor(() => expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('failed'));
		click(root, '[data-chat-history-reload]');
		await ready(root);
		expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('Saved B message');
		expect(root.querySelector('.pet-chat-history-notice[role="alert"]')).toBeNull();

		click(root, '[data-chat-session-row][data-chat-session-id="session-a"]');
		expect(root.querySelector('[data-chat-messages]')?.textContent).toContain('Reply to A unsaved reply');
		expect(root.querySelector('.pet-chat-history-notice[role="alert"]')).not.toBeNull();
		expect((await store.getSession({ sessionId: 'session-a' }))?.messages.some(message => message.metadata?.status === 'completed')).toBe(false);
	});
});
