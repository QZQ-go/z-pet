// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryAiSettingsStore } from '../ai/ai-settings-store';
import * as attachmentDraft from './chat-attachment-draft';
import { createMemoryConversationStore } from './conversation-memory-store';
import type { ConversationSession } from './conversation-store';
import type { CompanionTarget, HostedChatClient, HostedChatTurnRequest, HostedTurn } from './hosted-chat';
import { mountPetChatApp, type PetChatAppController } from './pet-chat-app';

const date = '2026-12-25';
const suiteId = 'pet';
const selection = { configurationId: 'local', modelId: 'test' };
const mounted: PetChatAppController[] = [];

function row(id: string, day?: string, length = 2): ConversationSession {
	const createdAt = (day ?? date) + 'T06:00:00Z';
	return {
		id, suiteId, title: day ?? '照片整理', companionDay: day, createdAt, updatedAt: createdAt,
		titleSource: 'default', modelSelection: selection, currentMessageId: id + '-' + (length - 1),
		messages: Array.from({ length }, (_, sequence) => ({
			id: id + '-' + sequence, sequence, sessionId: id, role: sequence % 2 ? 'assistant' : 'user',
			createdAt, content: `消息 ${id} / ${sequence}`, includeInAiHistory: true,
		})),
	};
}

function turn(id: string, day?: string): HostedTurn {
	return {
		target: { conversationId: id, suiteId, attemptId: id + '-1' },
		companionDay: day, state: 'running', projectionPending: false, messageId: id + '-0',
		message: '正在运行', createdAt: date + 'T23:59:59Z', submissionId: 'submission',
	};
}

async function setup(days = [row('today', date), row('yesterday', '2026-12-24')], turns: HostedTurn[] = []) {
	const root = document.createElement('div');
	document.body.replaceChildren(root);
	const store = createMemoryConversationStore({ activeSessionId: 'work', sessions: [row('work'), ...days] });
	const create = vi.spyOn(store, 'createSession');
	const read = vi.spyOn(store, 'getSession');
	const list = vi.spyOn(store, 'listSessions');
	const search = vi.spyOn(store, 'searchMessages');
	const update = vi.spyOn(store, 'setActiveSession');
	const settings = createMemoryAiSettingsStore({
		configurations: [{
			id: 'local', providerId: 'openai-compatible', baseURL: 'http://127.0.0.1:12345/v1',
			apiFormat: 'openai-chat-completions', modelId: 'test', models: [{ id: 'test', enabled: true, source: 'manual' }],
		}],
	});
	selection.configurationId = settings.getConfigurations()[0].id;
	const target: CompanionTarget = {
		suiteId, exists: Boolean(days.some((day) => day.id === 'today')), conversationId: 'today',
		companionDay: date, activeTarget: null, modelSelection: selection, modelVersion: 1,
	};
	const prepareHosted = vi.fn(async () => ({} as HostedChatTurnRequest));
	const resolve = vi.fn(async (suite: string) => suite === suiteId ? { ...target }
		: { ...target, suiteId: suite, exists: false, conversationId: suite + '-new' });
	const remove = vi.fn<HostedChatClient['delete']>(async (_suite, id) => {
		await store.deleteSession({ sessionId: id });
		if (target.conversationId === id) {
			target.exists = false;
			target.conversationId = 'replacement';
		}
	});
	const submit = vi.fn<HostedChatClient['submit']>().mockResolvedValue({ status: 'accepted', turn: turn('today', date) });
	const stop = vi.fn<HostedChatClient['stop']>().mockResolvedValue(undefined);
	const save = vi.fn<NonNullable<HostedChatClient['setCompanionModel']>>().mockResolvedValue(target);
	const snapshot = { suiteId, revision: 1, forkCreationEnabled: true, turns };
	const hostedChat: HostedChatClient = {
		resolveCompanion: resolve, setCompanionModel: save, submit, stop, delete: remove, fork: vi.fn(),
		list: async (_suiteId, id) => ({ ...snapshot, turns: turns.filter((item) => item.target.conversationId === id) }),
		subscribe(_suiteId, receive) { receive(snapshot); return () => {}; },
	};
	const view = mountPetChatApp(root, {
		conversationStore: store, hostedChat, aiSettingsStore: settings, companionIdentity: { suiteId, name: '小Z' },
		captureResponderContext: () => ({ suiteId, prepareHosted }),
	});
	mounted.push(view);
	await vi.waitFor(() => expect(root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
	const input = () => root.querySelector<HTMLTextAreaElement>('[data-chat-input]')!;
	const write = (text: string) => {
		input().value = text;
		input().dispatchEvent(new Event('input', { bubbles: true }));
	};
	const click = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!.click();
	const mode = async (next: 'work' | 'companion') => {
		click('[data-chat-mode-trigger]');
		click(`[data-chat-mode="${next}"]`);
		await vi.waitFor(() => expect(root.querySelector('[data-chat-mode-trigger]')?.textContent).toContain(next === 'work' ? '让小Z干活' : '和小Z聊天'));
	};
	return { root, view, target, store, remove, create, read, list, update, search, prepareHosted, resolve, submit, stop, save, input, write, click, mode };
}

afterEach(() => {
	mounted.splice(0).forEach((view) => view.dispose());
	document.body.replaceChildren();
	vi.restoreAllMocks();
	window.localStorage.clear();
	window.sessionStorage.clear();
});

describe('companion timeline and independent work conversations', () => {
	it('does not create a day on open, keeps both drafts and routes a shortcut to the companion composer', async () => {
		const f = await setup([]);
		expect(f.root.querySelector('[data-chat-new-session], [data-chat-titlebar-new-session]')).toBeNull();
		expect(f.root.querySelector('[data-chat-session-row]')).toBeNull();
		f.write('陪伴草稿');
		await f.mode('work');
		expect(f.root.querySelector('[data-chat-new-session]')).not.toBeNull();
		f.write('工作草稿');
		await f.view.openCompanion!({ focus: true });
		expect(document.activeElement).toBe(f.input());
		expect(f.input().value).toBe('陪伴草稿');
		await f.mode('work');
		expect(f.input().value).toBe('工作草稿');
		expect(f.create).not.toHaveBeenCalled();
		expect(f.submit).not.toHaveBeenCalled();
	});

	it('locates an old reply read-only, sends to the host day and never overwrites the work pointer', async () => {
		const f = await setup();
		f.write('请整理昨天的路线');
		await f.view.locateMessage({ suiteId, sessionId: 'yesterday', messageId: 'yesterday-1' });
		expect(f.root.textContent).toContain('新消息发到今天');
		expect(f.root.querySelector('[data-chat-edit-message], [data-chat-regenerate-message], [data-chat-fork-message]')).toBeNull();
		expect(f.root.querySelector('[data-chat-copy-message]')).not.toBeNull();
		expect(f.input().value).toBe('请整理昨天的路线');
		f.click('[data-chat-send]');
		await vi.waitFor(() => expect(f.submit).toHaveBeenCalledOnce());
		expect(f.submit.mock.calls[0][0]).toMatchObject({
			suiteId, conversationId: 'today', message: '请整理昨天的路线',
			companion: { day: date, modelVersion: 1, modelSelection: selection },
		});
		expect(f.submit.mock.calls[0][0]).not.toHaveProperty('firstModelSelection');
		expect(f.update).not.toHaveBeenCalled();
		expect(f.root.querySelector('[data-chat-day]')?.textContent).toBe(date);
		expect(f.input().value).toBe('');
	});

	it('revalidates the day before preparing and rejects a same-model account change with draft intact', async () => {
		const f = await setup();
		f.write('明天继续');
		f.target.companionDay = '2026-12-26';
		f.target.conversationId = 'tomorrow';
		f.target.exists = false;
		f.click('[data-chat-send]');
		await vi.waitFor(() => expect(f.submit).toHaveBeenCalledOnce());
		expect(f.submit.mock.calls[0][0]).toMatchObject({ conversationId: 'tomorrow', companion: { day: '2026-12-26' } });
		f.write('下一句');
		f.target.modelVersion++;
		f.target.modelSelection = { ...selection, configurationId: 'other' };
		f.click('[data-chat-send]');
		await vi.waitFor(() => expect(f.root.textContent).toContain('请重新选择'));
		expect(f.prepareHosted).toHaveBeenCalledOnce();
		expect(f.input().value).toBe('下一句');
	});

	it('rebuilds exactly once after an admission day change with the same submission identity', async () => {
		const f = await setup();
		f.write('跨日');
		f.submit.mockImplementationOnce(async () => {
			f.target.companionDay = '2026-12-26';
			f.target.conversationId = 'tomorrow';
			f.target.exists = false;
			throw new Error('companion-day-changed');
		});
		f.click('[data-chat-send]');
		await vi.waitFor(() => expect(f.submit).toHaveBeenCalledTimes(2));
		const [first, second] = f.submit.mock.calls.map(([call]) => call);
		expect(first.conversationId).toBe('today');
		expect(second).toMatchObject({ submissionId: first.submissionId, conversationId: 'tomorrow', companion: { day: '2026-12-26' } });
		expect(f.prepareHosted).toHaveBeenCalledTimes(2);
		f.write('这次不能重发');
		f.submit.mockRejectedValueOnce(new Error('hosted-model-selection-changed'));
		f.click('[data-chat-send]');
		await vi.waitFor(() => expect(f.root.textContent).toContain('消息尚未受理'));
		expect(f.submit).toHaveBeenCalledTimes(3);
		expect(f.input().value).toBe('这次不能重发');
	});

	it('keeps a known model on the draft across refresh and rejects silently switching accounts', async () => {
		const f = await setup();
		f.write('尚未发送');
		f.target.modelSelection = { ...selection, configurationId: 'new-account' };
		f.target.modelVersion++;
		window.dispatchEvent(new Event('focus'));
		await vi.waitFor(() => expect(f.root.textContent).toContain('另一模型'));
		expect(f.input().value).toBe('尚未发送');
		expect(f.root.querySelector<HTMLButtonElement>('[data-chat-send]')?.disabled).toBe(true);
		expect(f.submit).not.toHaveBeenCalled();
	});

	it('limits initial reads to one date page and one message page, then prepends without duplicates', async () => {
		const days = [row('today', date, 104), ...Array.from({ length: 364 }, (_, i) =>
			row('archive' + i, new Date(Date.parse(date) - (i + 1) * 86400000).toISOString().slice(0, 10)))];
		const turns = days.slice(1).map((row) => ({ ...turn(row.id, row.companionDay), state: 'succeeded' as const, origin: 'pet-quick-input' as const }));
		const f = await setup(days, turns);
		expect(f.list).toHaveBeenCalledWith(expect.objectContaining({ suiteId, kind: 'companion', limit: 30 }));
		expect(f.read).toHaveBeenCalledTimes(1);
		expect(f.read).toHaveBeenCalledWith({ sessionId: 'today', messageLimit: 48 });
		expect(f.root.querySelectorAll('[data-chat-session-list] [data-chat-session-row]')).toHaveLength(30);
		expect(f.root.querySelectorAll('article[data-chat-message-id]')).toHaveLength(48);
		for (const count of [96, 104, 106]) {
			f.click('[data-chat-earlier]');
			await vi.waitFor(() => expect(f.root.querySelectorAll('article[data-chat-message-id]')).toHaveLength(count));
		}
		expect(new Set([...f.root.querySelectorAll<HTMLElement>('article[data-chat-message-id]')].map((row) => row.dataset.chatMessageId)).size).toBe(106);
		expect(f.root.querySelectorAll('[data-chat-day]')).toHaveLength(2);
		f.click('[data-chat-search-toggle]');
		const input = f.root.querySelector<HTMLInputElement>('[data-chat-session-search]')!;
		input.value = 'archive341';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await vi.waitFor(() => expect(f.root.querySelector('[data-chat-session-search-list] [data-chat-session-row]')).not.toBeNull());
		expect(f.search).toHaveBeenCalledWith(expect.objectContaining({ kind: 'companion', query: 'archive341' }));
		f.click('[data-chat-session-search-list] [data-chat-session-row]');
		await vi.waitFor(() => expect(f.root.querySelector('[data-chat-messages]')?.textContent).toContain('archive341'));
		expect(f.update).not.toHaveBeenCalled();
	});

	it('keeps an existing work attachment in work and isolates the companion draft when switching pets', async () => {
		const f = await setup();
		f.write('给小Z的草稿');
		await f.mode('work');
		vi.spyOn(attachmentDraft, 'appendChatImageAttachmentDrafts').mockResolvedValueOnce({
			attachments: [{ id: 'work-image', name: '工作图.png', mediaType: 'image/png', sizeBytes: 3, dataUrl: 'data:image/png;base64,AAEC' }],
			errors: [],
		});
		const upload = f.root.querySelector<HTMLInputElement>('[data-chat-attachment-input]')!;
		const image = new File([new Uint8Array([0, 1, 2])], '工作图.png', { type: 'image/png' });
		Object.defineProperty(upload, 'files', { value: [image] });
		upload.dispatchEvent(new Event('change', { bubbles: true }));
		await vi.waitFor(() => expect(f.view.getDraftState().attachments).toHaveLength(1));
		await f.view.openCompanion!({ focus: true });
		expect(f.view.getDraftState().attachments).toHaveLength(0);
		expect(f.input().value).toBe('给小Z的草稿');
		f.view.setCompanionIdentity({ suiteId: 'second', name: '小白' });
		await vi.waitFor(() => expect(f.root.querySelector('[data-chat-history-load-status="ready"]')).not.toBeNull());
		expect(f.input().value).toBe('');
		f.write('给小白的草稿');
		f.view.setCompanionIdentity({ suiteId, name: '小Z' });
		await vi.waitFor(() => expect(f.input().value).toBe('给小Z的草稿'));
		await f.mode('work');
		expect(f.view.getDraftState().attachments[0].name).toBe('工作图.png');
	});

	it('deletes only the requested day after confirmation and uses a fresh host ID for the next message', async () => {
		const f = await setup([row('today', date)]);
		f.write('保留草稿');
		const dateRow = f.root.querySelector<HTMLButtonElement>('[data-chat-session-row]')!;
		dateRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
		expect(f.root.querySelector('[data-chat-session-rename]')).toBeNull();
		f.click('[data-chat-session-delete]');
		expect(f.root.querySelector('[data-chat-delete-dialog]')?.textContent).toContain('无法撤销');
		expect(f.remove).not.toHaveBeenCalled();
		f.click('[data-chat-delete-confirm]');
		await vi.waitFor(() => expect(f.root.querySelector('[data-chat-messages]')?.getAttribute('data-conversation-id')).toBe('replacement'));
		expect(f.remove).toHaveBeenCalledWith(suiteId, 'today', undefined);
		expect(f.update).not.toHaveBeenCalled();
		expect(f.input().value).toBe('保留草稿');
		f.click('[data-chat-send]');
		await vi.waitFor(() => expect(f.submit).toHaveBeenCalledOnce());
		expect(f.submit.mock.calls[0][0].conversationId).toBe('replacement');
	});

	it('stops the running pre-midnight companion attempt when work is also busy', async () => {
		const old = turn('yesterday', '2026-12-24');
		const f = await setup(undefined, [turn('work'), old]);
		f.click('[data-chat-stop]');
		expect(f.stop).toHaveBeenCalledWith(old.target);
		expect(f.stop).toHaveBeenCalledTimes(1);
	});

	it('supersedes stale navigation and refuses a foreign target without changing the selected workspace', async () => {
		const f = await setup();
		let finish!: (value: CompanionTarget) => void;
		f.resolve.mockReturnValueOnce(new Promise((done) => { finish = done; }));
		const stale = f.view.openCompanion!({ focus: true });
		await Promise.resolve();
		await f.view.locateMessage({ sessionId: 'work', messageId: 'work-1' });
		finish(f.target);
		await stale;
		await f.view.locateMessage({ suiteId: 'other', sessionId: 'today' });
		expect(f.root.querySelector('[data-chat-mode-trigger]')?.textContent).toContain('让小Z干活');
		expect(f.root.textContent).toContain('消息已不可用');
		expect(f.submit).not.toHaveBeenCalled();
	});
});
