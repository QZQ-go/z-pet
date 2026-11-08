// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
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

function deferred<T = void>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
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

	it('keeps a delayed A submission bound to A and does not release B busy state', async () => {
		const root = rootElement();
		const store = createMemoryConversationStore();
		const backingAppend = store.appendMessage.bind(store);
		const aAppendStarted = deferred<void>();
		const releaseAAppend = deferred<void>();
		const bAppendStarted = deferred<void>();
		const releaseBAppend = deferred<void>();
		const appendCalls: string[] = [];
		vi.spyOn(store, 'appendMessage').mockImplementation(async input => {
			appendCalls.push(input.content);
			if (input.sessionId === suiteASessionId) {
				aAppendStarted.resolve();
				await releaseAAppend.promise;
			}
			if (input.sessionId === suiteBSessionId) {
				bAppendStarted.resolve();
				await releaseBAppend.promise;
			}
			return backingAppend(input);
		});
		let suiteASessionId = '';
		let suiteBSessionId = '';
		const respond = responder();
		const controller = mount(root, {
			conversationStore: store,
			respond,
			companionIdentity: { suiteId: 'suite-a' },
		});
		await ready(root);
		suiteASessionId = activeSessionId(root);
		submit(root, 'A pending message');
		await aAppendStarted.promise;

		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		suiteBSessionId = activeSessionId(root);
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = 'B draft';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		click(root, '[data-chat-send]');
		releaseAAppend.resolve();
		await releaseAAppend.promise;
		await bAppendStarted.promise;

		const savedA = await store.getSession({ sessionId: suiteASessionId });
		expect(savedA?.messages.map(message => message.content)).toContain('A pending message');
		expect(respond).not.toHaveBeenCalled();
		expect(input.value).toBe('B draft');
		expect(root.querySelector('[data-chat-stop]')).toBeNull();
		root.querySelector<HTMLFormElement>('[data-chat-composer]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
		expect(appendCalls.filter(content => content === 'B draft')).toHaveLength(1);

		releaseBAppend.resolve();
		await vi.waitFor(async () => {
			const savedB = await store.getSession({ sessionId: suiteBSessionId });
			expect(savedB?.messages.map(message => message.content)).toEqual(['B draft', 'Reply to B draft']);
		});
		expect(respond).toHaveBeenCalledTimes(1);
		expect(respond.mock.calls[0]?.[0].conversationId).toBe(suiteBSessionId);
		expect(root.querySelector('[data-chat-stop]')).toBeNull();
	});

	it('releases a stale suite submission-preparation lock without clearing B preparation', async () => {
		const root = rootElement();
		const store = createMemoryConversationStore();
		const aiSettingsStore = createMemoryAiSettingsStore();
		const configuration = aiSettingsStore.saveConfiguration({ providerId: 'openai', modelId: 'fixture-model' });
		aiSettingsStore.setDefaultChatModel({ configurationId: configuration.id, modelId: 'fixture-model' });
		const firstRefresh = deferred<void>();
		let refreshCalls = 0;
		let firstRefreshStarted = false;
		aiSettingsStore.refresh = vi.fn(async () => {
			refreshCalls += 1;
			if (refreshCalls === 1) {
				firstRefreshStarted = true;
				await firstRefresh.promise;
			}
		});
		const respond = responder();
		const controller = mount(root, {
			conversationStore: store,
			aiSettingsStore,
			respond,
			companionIdentity: { suiteId: 'suite-a' },
		});
		await ready(root);
		const suiteASessionId = activeSessionId(root);
		const inputA = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		inputA.value = 'A preparation';
		inputA.dispatchEvent(new Event('input', { bubbles: true }));
		click(root, '[data-chat-send]');
		await vi.waitFor(() => expect(firstRefreshStarted).toBe(true));

		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		const suiteBSessionId = activeSessionId(root);
		const inputB = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		inputB.value = 'B preparation';
		inputB.dispatchEvent(new Event('input', { bubbles: true }));
		click(root, '[data-chat-send]');
		await vi.waitFor(() => expect(respond).toHaveBeenCalledOnce());
		await vi.waitFor(async () => {
			const savedB = await store.getSession({ sessionId: suiteBSessionId });
			expect(savedB?.messages.map(message => message.content)).toEqual(['B preparation', 'Reply to B preparation']);
		});
		expect(refreshCalls).toBe(2);

		firstRefresh.resolve();
		await Promise.resolve();
		await Promise.resolve();
		expect(respond.mock.calls[0]?.[0].conversationId).toBe(suiteBSessionId);
		expect((await store.getSession({ sessionId: suiteASessionId }))?.messages.map(message => message.content)).toEqual([]);
		expect(activeSessionId(root)).toBe(suiteBSessionId);
		controller.dispose();
	});

	it('does not show an old suite append failure in the new suite', async () => {
		const root = rootElement();
		const store = createMemoryConversationStore();
		const appendStarted = deferred<void>();
		const rejectAppend = deferred<void>();
		vi.spyOn(store, 'appendMessage').mockImplementation(async input => {
			if (input.sessionId === suiteASessionId) {
				appendStarted.resolve();
				await rejectAppend.promise;
				throw new Error('old suite write failed');
			}
			return originalAppend(input);
		});
		const originalAppend = store.appendMessage.bind(store);
		let suiteASessionId = '';
		const controller = mount(root, { conversationStore: store, respond: responder(), companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		suiteASessionId = activeSessionId(root);
		submit(root, 'A failed message');
		await appendStarted.promise;
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = 'B draft survives';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		rejectAppend.resolve();
		await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(false));
		expect(input.value).toBe('B draft survives');
		expect(root.querySelector('[data-chat-history-reload]')).toBeNull();
		expect(root.querySelector('[data-chat-messages]')?.textContent).not.toContain('消息尚未保存');
	});

	it('does not activate a late A fork or release a pending B submission after switching suites', async () => {
		const root = rootElement();
		const source = session('suite-a-session', 'suite-a', 'A prompt');
		const answer: ConversationSession['messages'][number] = {
			id: 'suite-a-answer', sessionId: source.id, sequence: 1, parentId: source.messages[0]!.id,
			role: 'assistant', content: 'A answer', includeInAiHistory: true, createdAt: date,
		};
		const sourceSession: ConversationSession = {
			...source, currentMessageId: answer.id, messages: [...source.messages, answer],
		};
		const store = createMemoryConversationStore({ activeSessionId: source.id, sessions: [sourceSession] });
		const releaseFork = deferred<void>();
		const releaseBAppend = deferred<void>();
		let forkWasStarted = false;
		let bAppendWasStarted = false;
		let bAppendCalls = 0;
		const originalFork = store.forkSession.bind(store);
		const originalAppend = store.appendMessage.bind(store);
		let suiteBSessionId = '';
		vi.spyOn(store, 'forkSession').mockImplementation(async input => {
			forkWasStarted = true;
			await releaseFork.promise;
			return originalFork(input);
		});
		vi.spyOn(store, 'appendMessage').mockImplementation(async input => {
			if (input.sessionId === suiteBSessionId) {
				bAppendCalls += 1;
				bAppendWasStarted = true;
				await releaseBAppend.promise;
			}
			return originalAppend(input);
		});
		const respond = responder();
		const controller = mount(root, {
			conversationStore: store,
			respond,
			companionIdentity: { suiteId: 'suite-a' },
		});
		await ready(root);
		click(root, '[data-chat-fork-message][data-chat-message-id="suite-a-answer"]');
		await vi.waitFor(() => expect(forkWasStarted).toBe(true));

		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		suiteBSessionId = activeSessionId(root);
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = 'B pending';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		click(root, '[data-chat-send]');
		await vi.waitFor(() => expect(bAppendWasStarted).toBe(true));
		expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);

		try {
			releaseFork.resolve();
			await vi.waitFor(() => expect(activeSessionId(root)).toBe(suiteBSessionId));
			expect(root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId).toBe(suiteBSessionId);
			expect(root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.value).toBe('B pending');
			expect(root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
			root.querySelector<HTMLFormElement>('[data-chat-composer]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
			expect(bAppendCalls).toBe(1);
			expect(root.querySelector('[data-chat-session-row][data-chat-session-id="suite-a-session"]')).toBeNull();

			releaseBAppend.resolve();
			await vi.waitFor(async () => {
				const savedB = await store.getSession({ sessionId: suiteBSessionId });
				expect(savedB?.messages.map(message => message.content)).toEqual(['B pending', 'Reply to B pending']);
			});
			expect(respond).toHaveBeenCalledTimes(1);
		} finally {
			releaseFork.resolve();
			releaseBAppend.resolve();
		}
	});

	it('does not keep a stale A edit open or let its late save change suite B', async () => {
		const root = rootElement();
		const source = session('suite-a-session', 'suite-a', 'A prompt');
		const store = createMemoryConversationStore({ activeSessionId: source.id, sessions: [source] });
		const releaseReplace = deferred<void>();
		let replaceWasStarted = false;
		const originalReplace = store.replaceTail.bind(store);
		vi.spyOn(store, 'replaceTail').mockImplementation(async input => {
			replaceWasStarted = true;
			await releaseReplace.promise;
			return originalReplace(input);
		});
		const respond = responder();
		const controller = mount(root, {
			conversationStore: store,
			respond,
			companionIdentity: { suiteId: 'suite-a' },
		});
		await ready(root);
		click(root, '[data-chat-edit-message][data-chat-message-id="suite-a-session-user"]');
		const editInput = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')!;
		editInput.value = 'A edited prompt';
		editInput.dispatchEvent(new Event('input', { bubbles: true }));
		click(root, '[data-chat-edit-save]');
		await vi.waitFor(() => expect(replaceWasStarted).toBe(true));

		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		const suiteBSessionId = activeSessionId(root);
		expect(root.querySelector('[data-chat-message-editor]')).toBeNull();
		const input = root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
		input.value = 'B prompt';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		click(root, '[data-chat-send]');
		await vi.waitFor(() => expect(respond).toHaveBeenCalledOnce());
		await vi.waitFor(async () => {
			const savedB = await store.getSession({ sessionId: suiteBSessionId });
			expect(savedB?.messages.map(message => message.content)).toEqual(['B prompt', 'Reply to B prompt']);
		});

		releaseReplace.resolve();
		await vi.waitFor(async () => {
			const savedA = await store.getSession({ sessionId: source.id });
			expect(savedA?.messages.map(message => message.content)).toEqual(['A edited prompt']);
		});
		expect(activeSessionId(root)).toBe(suiteBSessionId);
		expect(root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId).toBe(suiteBSessionId);
		expect(root.querySelector('[data-chat-message-editor]')).toBeNull();
		controller.dispose();
	});

	it('does not merge a late suite query across A to B to A generations', async () => {
		const root = rootElement();
		const backingStore = createMemoryConversationStore({
			sessions: [session('suite-a-current', 'suite-a', 'A current'), session('suite-b-current', 'suite-b', 'B current')],
		});
		const lateB = deferred<Awaited<ReturnType<ConversationStore['listSessions']>>>();
		let suiteBQueries = 0;
		vi.spyOn(backingStore, 'listSessions').mockImplementation(async input => {
			if (input?.suiteId === 'suite-b' && ++suiteBQueries === 1) return lateB.promise;
			return createMemoryConversationStore({ sessions: [
				session('suite-a-current', 'suite-a', 'A current'),
				session('suite-b-current', 'suite-b', 'B current'),
			] }).listSessions(input);
		});
		const controller = mount(root, { conversationStore: backingStore, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(suiteBQueries).toBe(1));
		controller.setCompanionIdentity({ suiteId: 'suite-a' });
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(suiteBQueries).toBe(2));
		await vi.waitFor(() => expect(root.querySelector('[data-chat-session-id="suite-b-current"]')).not.toBeNull());
		const stale = session('suite-b-stale-row', 'suite-b', 'B stale result');
		lateB.resolve([{
			id: stale.id,
			suiteId: stale.suiteId,
			title: stale.title,
			titleSource: stale.titleSource,
			createdAt: stale.createdAt,
			updatedAt: stale.updatedAt,
			currentMessageId: stale.currentMessageId,
			messageCount: 1,
			preview: 'B stale result',
		}]);
		await Promise.resolve();
		await Promise.resolve();
		expect(root.querySelector('[data-chat-session-id="suite-b-stale-row"]')).toBeNull();
		controller.dispose();
	});

	it('does not merge a late B page after switching from A through B to C', async () => {
		const root = rootElement();
		const sessions = [
			session('suite-a-current', 'suite-a', 'A current'),
			session('suite-b-current', 'suite-b', 'B current'),
			session('suite-c-current', 'suite-c', 'C current'),
		];
		const store = createMemoryConversationStore({ sessions });
		const lateB = deferred<Awaited<ReturnType<ConversationStore['listSessions']>>>();
		let suiteBQueries = 0;
		let suiteCQueries = 0;
		vi.spyOn(store, 'listSessions').mockImplementation(async input => {
			if (input?.suiteId === 'suite-b' && ++suiteBQueries === 1) return lateB.promise;
			if (input?.suiteId === 'suite-c') suiteCQueries += 1;
			return createMemoryConversationStore({ sessions }).listSessions(input);
		});
		const controller = mount(root, { conversationStore: store, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(suiteBQueries).toBe(1));
		controller.setCompanionIdentity({ suiteId: 'suite-c' });
		await vi.waitFor(() => expect(suiteCQueries).toBeGreaterThan(0));
		const stale = session('suite-b-stale-row', 'suite-b', 'B stale result');
		lateB.resolve([{
			id: stale.id,
			suiteId: stale.suiteId,
			title: stale.title,
			titleSource: stale.titleSource,
			createdAt: stale.createdAt,
			updatedAt: stale.updatedAt,
			currentMessageId: stale.currentMessageId,
			messageCount: 1,
			preview: 'B stale result',
		}]);
		await Promise.resolve();
		await Promise.resolve();
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(suiteBQueries).toBe(2));
		await vi.waitFor(() => expect(root.querySelector('[data-chat-session-id="suite-b-current"]')).not.toBeNull());
		expect(root.querySelector('[data-chat-session-id="suite-b-stale-row"]')).toBeNull();
		controller.dispose();
	});

	it('does not merge a delayed second B page after switching to C', async () => {
		const root = rootElement();
		const suiteBSessions = Array.from({ length: 101 }, (_, index) => session(`suite-b-${index}`, 'suite-b', `B ${index}`));
		const sessions = [session('suite-a-current', 'suite-a', 'A current'), ...suiteBSessions, session('suite-c-current', 'suite-c', 'C current')];
		const store = createMemoryConversationStore({ sessions });
		const originalList = store.listSessions.bind(store);
		const lateSecondPage = deferred<Awaited<ReturnType<ConversationStore['listSessions']>>>();
		let bSecondPageCalls = 0;
		let cListCalls = 0;
		vi.spyOn(store, 'listSessions').mockImplementation(input => {
			if (input?.suiteId === 'suite-b' && input.offset === 100 && bSecondPageCalls++ === 0) return lateSecondPage.promise;
			if (input?.suiteId === 'suite-c') cListCalls += 1;
			return originalList(input);
		});
		const controller = mount(root, { conversationStore: store, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(bSecondPageCalls).toBe(1));
		controller.setCompanionIdentity({ suiteId: 'suite-c' });
		await vi.waitFor(() => expect(cListCalls).toBeGreaterThan(0));
		const stalePage = await createMemoryConversationStore({
			sessions: [session('suite-b-stale-second-page', 'suite-b', 'Stale B second page')],
		}).listSessions({ suiteId: 'suite-b' });
		lateSecondPage.resolve(stalePage);
		await Promise.resolve();
		await Promise.resolve();
		expect((await store.getSession({ sessionId: activeSessionId(root) }))?.suiteId).toBe('suite-c');
		expect(root.querySelector('[data-chat-session-id="suite-b-stale-second-page"]')).toBeNull();

		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(root.querySelector('[data-chat-session-id="suite-b-100"]')).not.toBeNull());
		expect(root.querySelector('[data-chat-session-id="suite-b-stale-second-page"]')).toBeNull();
		controller.dispose();
	});

	it('ignores a failed old suite list response and allows a later suite load', async () => {
		const root = rootElement();
		const sessions = [session('suite-a-current', 'suite-a', 'A current'), session('suite-b-current', 'suite-b', 'B current'), session('suite-c-current', 'suite-c', 'C current')];
		const store = createMemoryConversationStore({ sessions });
		const originalList = store.listSessions.bind(store);
		const failedSuiteBList = deferred<Awaited<ReturnType<ConversationStore['listSessions']>>>();
		let bListCalls = 0;
		let cListCalls = 0;
		vi.spyOn(store, 'listSessions').mockImplementation(input => {
			if (input?.suiteId === 'suite-b' && bListCalls++ === 0) return failedSuiteBList.promise;
			if (input?.suiteId === 'suite-c') cListCalls += 1;
			return originalList(input);
		});
		const controller = mount(root, { conversationStore: store, companionIdentity: { suiteId: 'suite-a' } });
		await ready(root);
		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(bListCalls).toBe(1));
		controller.setCompanionIdentity({ suiteId: 'suite-c' });
		await vi.waitFor(() => expect(cListCalls).toBeGreaterThan(0));
		failedSuiteBList.reject(new Error('old suite list failed'));
		await Promise.resolve();
		await Promise.resolve();
		expect((await store.getSession({ sessionId: activeSessionId(root) }))?.suiteId).toBe('suite-c');
		expect(root.querySelector('.pet-chat-shell')?.getAttribute('data-chat-history-load-status')).toBe('ready');
		expect(root.querySelector('[data-chat-session-id="suite-b-current"]')).toBeNull();

		controller.setCompanionIdentity({ suiteId: 'suite-b' });
		await vi.waitFor(() => expect(root.querySelector('[data-chat-session-id="suite-b-current"]')).not.toBeNull());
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
