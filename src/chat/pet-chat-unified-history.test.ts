// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import type { CompanionTarget, HostedChatClient, HostedChatSnapshot, HostedTurn } from './hosted-chat';
import { mountPetChatApp, type PetChatAppController } from './pet-chat-app';

const suiteId = 'pet';
const day = '2026-12-24';
let view: PetChatAppController;

function row(id: string, length = 2): ConversationSession {
	const createdAt = new Date(2026, 11, 24, 10).toISOString();
	return {
		id, suiteId, title: id === 'main' ? '主聊天' : '照片整理', companionDay: id === 'main' ? day : undefined,
		titleSource: 'default', createdAt, updatedAt: createdAt, currentMessageId: id + '-' + (length - 1),
		messages: Array.from({ length }, (_, sequence) => ({
			id: id + '-' + sequence, sequence, sessionId: id, role: sequence % 2 ? 'assistant' : 'user',
			createdAt, content: `消息 ${id} / ${sequence}`, includeInAiHistory: true,
		})),
	};
}

function turnsFor(session: ConversationSession): HostedTurn[] {
	return session.messages.filter((message) => message.role === 'assistant').map((reply, i) => {
		const user = session.messages[2 * i];
		return {
			target: { conversationId: session.id, suiteId, attemptId: reply.id }, companionDay: session.companionDay,
			state: 'succeeded', projectionPending: false, messageId: user.id, message: user.content,
			createdAt: user.createdAt, submissionId: user.id, reply: reply.content,
		};
	});
}

async function setup(sessions = [row('main'), row('work')]) {
	const root = document.createElement('div');
	document.body.replaceChildren(root);
	const store = createMemoryConversationStore({ activeSessionId: 'work', sessions });
	const read = vi.spyOn(store, 'getSession');
	const settings = createMemoryAiSettingsStore({
		configurations: [{
			id: 'local', providerId: 'openai-compatible', baseURL: 'http://127.0.0.1:12345/v1',
			apiFormat: 'openai-chat-completions', modelId: 'test', models: [{ id: 'test', enabled: true, source: 'manual' }],
		}],
	});
	const target: CompanionTarget = {
		suiteId, exists: sessions.some((s) => s.id === 'main'), conversationId: 'main',
		companionDay: day, activeTarget: null, modelVersion: 1,
		modelSelection: { configurationId: settings.getConfigurations()[0].id, modelId: 'test' },
	};
	const remove = vi.fn<HostedChatClient['delete']>(async (_suite, id) => {
		await store.deleteSession({ sessionId: id });
		if (target.conversationId === id) {
			target.exists = false;
			target.conversationId = 'replacement';
		}
	});
	const snapshot = { suiteId, revision: 1, forkCreationEnabled: true, turns: [] };
	const turns = sessions.flatMap(turnsFor);
	let receive!: (snapshot: HostedChatSnapshot) => void;
	const hostedChat: HostedChatClient = {
		resolveCompanion: async () => ({ ...target }), submit: vi.fn(), stop: vi.fn(), delete: remove, fork: vi.fn(),
		list: async (_suite, id, ids) => ({
			...snapshot, turns: turns.filter((turn) => turn.target.conversationId === id && (!ids || ids.includes(turn.target.attemptId))),
		}),
		subscribe(_suiteId, handler) { receive = handler; handler(snapshot); return () => {}; },
	};
	view = mountPetChatApp(root, {
		conversationStore: store, hostedChat, aiSettingsStore: settings, companionIdentity: { suiteId, name: '小Z' },
	});
	await vi.waitFor(() => expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
	const input = () => root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
	const write = (text: string) => {
		input().value = text;
		input().dispatchEvent(new Event('input', { bubbles: true }));
	};
	const click = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!.click();
	const active = () => root.querySelector<HTMLElement>('[data-chat-messages]')?.dataset.conversationId;
	const rows = () => [...root.querySelectorAll<HTMLElement>('[data-chat-session-list] [data-chat-session-row]')].map((item) => item.dataset.chatSessionId);
	const select = async (id: string) => {
		click(`[data-chat-session-row][data-chat-session-id="${id}"]`);
		await vi.waitFor(() => expect(active()).toBe(id));
	};
	const deleteMain = () => {
		root.querySelector('[data-chat-session-row][data-chat-session-id="main"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
		click('[data-chat-session-delete]');
		expect(root.querySelector('[data-chat-delete-dialog]')?.textContent).toContain('所有日期');
		expect(root.querySelector('[data-chat-delete-confirm]')?.textContent).toBe('删除全部记录');
		click('[data-chat-delete-confirm]');
	};
	return { root, store, active, rows, select, input, write, click, deleteMain, remove, read, receive, snapshot, turns };
}

afterEach(() => {
	view?.dispose();
	document.body.replaceChildren();
	vi.restoreAllMocks();
	window.localStorage.clear();
	window.sessionStorage.clear();
});

describe('unified main chat and independent conversations', () => {
	it('switches to a still-unbound main row without looking it up as a deleted message and retains both drafts', async () => {
		const f = await setup([row('work')]);
		expect(f.rows()).toEqual(['main', 'work']);
		f.write('主聊天草稿');
		await f.select('work');
		f.write('照片草稿');
		await f.select('main');
		expect(f.input().value).toBe('主聊天草稿');
		expect(f.read.mock.calls.some(([input]) => input.sessionId === 'main')).toBe(false);
		await f.select('work');
		expect(f.input().value).toBe('照片草稿');
	});

	it('lists each hit with its date, targets the selected message, and does not allow rewriting from a partial page', async () => {
		const main = row('main', 104);
		main.messages[2].content = '杭州的第一版行程';
		main.messages[5].content = '这段答复内容很长，'.repeat(6) + '杭州第二版行程';
		main.messages[5].createdAt = new Date(2026, 11, 25, 10).toISOString();
		main.messages[16].metadata = { contextBudget: 'summarized' };
		const work = row('work');
		work.messages[0].content = '<b>杭州</b>的照片';
		const f = await setup([main, work]);
		const edits = () => [...f.root.querySelectorAll<HTMLElement>('[data-chat-edit-message]')].map((el) => el.dataset.chatMessageId);
		expect(edits()).toEqual(['main-102']);
		f.click('[data-chat-search-toggle]');
		const search = f.root.querySelector<HTMLInputElement>('[data-chat-session-search]')!;
		search.value = '杭州';
		search.dispatchEvent(new Event('input', { bubbles: true }));
		await vi.waitFor(() => expect(f.root.querySelectorAll('[data-chat-search-message-id]')).toHaveLength(3));
		const hit = f.root.querySelector<HTMLButtonElement>('[data-chat-search-message-id="main-5"]')!;
		const workHit = f.root.querySelector('[data-chat-search-message-id="work-0"]')!;
		expect(workHit.querySelector('mark')?.textContent).toBe('杭州');
		expect(workHit.querySelector('b')).toBeNull();
		expect(workHit.textContent).toContain('<b>杭州</b>');
		expect(hit.textContent).toContain('杭州第二版行程');
		expect(hit.textContent).toContain('2026-12-25');
		hit.click();
		await vi.waitFor(() => expect(f.root.querySelector('[data-chat-session-search-dialog]')).toBeNull());
		expect(f.root.querySelector<HTMLElement>('[data-chat-located]')?.dataset.chatMessageId).toBe('main-5');
		expect(document.activeElement).toBe(f.root.querySelector('[data-chat-located]'));
		expect(f.read).toHaveBeenCalledWith({ sessionId: 'main', messageLimit: 48, beforeSequence: 17 });
		expect([...f.root.querySelectorAll<HTMLElement>('article[data-chat-message-id]')].map((el) => el.dataset.chatMessageId))
			.toEqual(Array.from({ length: 17 }, (_, i) => 'main-' + i));
		expect(edits()).toEqual([]);
		expect(f.root.querySelector('[data-chat-context-budget-notice]')).toBeNull();
		expect(f.root.querySelector('[data-chat-regenerate-message],[data-chat-retry-message],[data-chat-fork-message]')).toBeNull();
		expect(f.root.querySelector<HTMLButtonElement>('[data-chat-latest]')!.hidden).toBe(false);
		f.click('[data-chat-latest]');
		await vi.waitFor(() => expect(edits()).toEqual(['main-102']));
	});

	it('keeps the newest locate selection when an older history read resolves later', async () => {
		const f = await setup();
		const getSession = f.read.getMockImplementation()!;
		let release!: () => void;
		const held = new Promise<void>((resolve) => { release = resolve; });
		f.read.mockImplementationOnce(async (input) => {
			await held;
			return getSession(input);
		});

		const earlier = view.locateMessage({ sessionId: 'work', messageId: 'work-1' });
		await vi.waitFor(() => expect(f.read).toHaveBeenLastCalledWith({ sessionId: 'work' }));
		await view.locateMessage({ sessionId: 'main', messageId: 'main-1' });
		release();
		await earlier;

		expect(f.active()).toBe('main');
		expect(f.root.querySelector<HTMLElement>('[data-chat-located]')?.dataset.chatMessageId).toBe('main-1');
	});

	it('keeps an opened earlier page when a hosted snapshot refreshes the current tail', async () => {
		const f = await setup([row('main', 104), row('work')]);
		const rendered = (id: string) => f.root.querySelector(`article[data-chat-message-id="${id}"]`);
		expect(rendered('main-9')).toBeNull();
		f.click('[data-chat-earlier]');
		await vi.waitFor(() => expect(rendered('main-9')).not.toBeNull());

		const nextUser = {
			id: 'main-104', sessionId: 'main', role: 'user' as const, content: '窗口外发送', includeInAiHistory: true,
		};
		const nextReply = {
			id: 'main-105', sessionId: 'main', role: 'assistant' as const, content: '后台完成的回复', includeInAiHistory: true,
		};
		await f.store.appendMessage({ ...nextUser, parentId: 'main-103' });
		await f.store.appendMessage({ ...nextReply, parentId: nextUser.id });
		f.receive({
			...f.snapshot, revision: 2,
			turns: [{
				...f.turns[0], state: 'succeeded', target: { suiteId, conversationId: 'main', attemptId: nextReply.id },
				messageId: nextUser.id, message: nextUser.content, submissionId: nextUser.id, reply: nextReply.content,
			}],
		});

		await vi.waitFor(() => expect(rendered(nextReply.id)?.textContent).toContain(nextReply.content));
		expect(rendered('main-9')).not.toBeNull();
	});

	it('keeps keyboard focus within search and returns to the opener on Escape', async () => {
		const f = await setup();
		f.click('[data-chat-search-toggle]');
		const input = f.root.querySelector('[data-chat-session-search]')!;
		expect(document.activeElement).toBe(input);
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
		const last = f.root.querySelector('[data-chat-session-search-list] [data-chat-session-id="work"]')!;
		expect(document.activeElement).toBe(last);
		last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(document.activeElement).toBe(input);
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(f.root.querySelector('[data-chat-session-search-dialog]')).toBeNull();
		expect(document.activeElement).toBe(f.root.querySelector('[data-chat-search-toggle]'));
		f.click('[data-chat-search-toggle]');
		f.click('button[data-chat-session-search-close]');
		expect(document.activeElement).toBe(f.root.querySelector('[data-chat-search-toggle]'));
	});

	it('keeps the selected independent draft when the main chat receives a quick-input turn', async () => {
		const f = await setup();
		f.click('[data-chat-new-session]');
		expect(f.root.querySelector('[data-chat-work-title]')?.textContent).toBe('新对话');
		expect(document.activeElement).toBe(f.input());
		const selected = f.active();
		f.write('独立草稿');
		f.receive({ ...f.snapshot, revision: 2, turns: [{ ...f.turns[0], origin: 'pet-quick-input', state: 'running' }] });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(f.active()).toBe(selected);
		expect(f.input().value).toBe('独立草稿');
		f.click('[data-chat-sidebar-toggle]');
		expect(f.root.querySelector('[data-chat-sidebar-toggle]')?.getAttribute('data-chat-sidebar-toggle-status')).toBe('running');
		f.receive({ ...f.snapshot, revision: 3, turns: [{ ...f.turns[0], state: 'running', hostRequestId: 'pending' }] });
		expect(f.root.querySelector('[data-chat-sidebar-toggle]')?.getAttribute('data-chat-sidebar-toggle-status')).toBe('handoff');
		expect(f.root.querySelector('[data-chat-session-id="main"] [data-chat-session-status-badge]')?.textContent).toBe('待接手');
	});

	it('deletes the active main chat without adding an unrelated empty conversation and keeps the draft', async () => {
		const f = await setup();
		f.write('未发出');
		f.deleteMain();
		await vi.waitFor(() => expect(f.active()).toBe('replacement'));
		expect(f.remove).toHaveBeenCalledWith(suiteId, 'main', undefined);
		expect(f.rows()).toEqual(['replacement', 'work']);
		expect(f.input().value).toBe('未发出');
	});

	it('deleting main history while reading a different conversation keeps that conversation active', async () => {
		const f = await setup();
		await f.select('work');
		f.write('保留当前位置');
		f.deleteMain();
		await vi.waitFor(() => expect(f.rows()).toEqual(['replacement', 'work']));
		expect(f.active()).toBe('work');
		expect(f.input().value).toBe('保留当前位置');
		await f.select('replacement');
		expect(f.input().value).toBe('');
	});
});
