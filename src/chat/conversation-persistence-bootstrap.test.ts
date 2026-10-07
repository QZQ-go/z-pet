// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryPetChatHistoryStore, PET_CHAT_HISTORY_KEY } from './pet-chat-history-store';
import { resolveConversationPersistence } from './conversation-persistence-bootstrap';
import { createMemoryConversationStore } from './conversation-memory-store';

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

afterEach(() => {
	Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
	Reflect.deleteProperty(window, '__TAURI__');
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	invokeMock.mockReset();
});

describe('conversation persistence ownership', () => {
	it.each(['__TAURI_INTERNALS__', '__TAURI__'])('uses only SQLite for %s, even with a history adapter injected', async marker => {
		Object.defineProperty(window, marker, { configurable: true, value: {} });
		const history = createMemoryPetChatHistoryStore();
		const read = vi.spyOn(history, 'getSnapshot');
		invokeMock.mockRejectedValue(new Error('private path must not become UI state'));
		expect(await resolveConversationPersistence({ chatHistoryStore: history })).toEqual({ state: { status: 'unavailable', backend: 'sqlite' } });
		expect(read).not.toHaveBeenCalled();
		expect(invokeMock).toHaveBeenCalledWith('initialize_chat_database');
	});

	it('uses the current browser history only outside the desktop runtime', async () => {
		const snapshot = { schemaVersion: 2, sessions: [{ id: 'browser', title: 'Browser history', createdAt: '2026-10-07T00:00:00Z', updatedAt: '2026-10-07T00:00:00Z', messages: [] }] };
		const storage = { getItem: vi.fn((key: string) => key === PET_CHAT_HISTORY_KEY ? JSON.stringify(snapshot) : null), setItem: vi.fn(), removeItem: vi.fn() };
		vi.stubGlobal('localStorage', storage);
		const resolution = await resolveConversationPersistence();
		expect(resolution.state).toEqual({ status: 'ready', backend: 'browser-local' });
		expect((await resolution.store!.listSessions()).map(session => session.id)).toEqual(['browser']);
		expect(invokeMock.mock.calls.some(([command]) => command.startsWith('chat_') || command === 'initialize_chat_database')).toBe(false);
	});

	it('never treats inaccessible browser storage as a persistent memory store', async () => {
		const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
		Object.defineProperty(window, 'localStorage', { configurable: true, get: () => { throw new Error('storage denied'); } });
		try {
			expect(await resolveConversationPersistence()).toEqual({ state: { status: 'unavailable', backend: 'browser-local' } });
		} finally {
			if (descriptor) Object.defineProperty(window, 'localStorage', descriptor);
			else Reflect.deleteProperty(window, 'localStorage');
		}
	});

	it('keeps explicit test or host stores under caller ownership', async () => {
		const store = createMemoryConversationStore();
		expect(await resolveConversationPersistence({ conversationStore: store })).toEqual({ state: { status: 'ready', backend: 'injected' }, store });
	});

	it('blocks failed browser reads without overwriting inaccessible history', async () => {
		const storage = { getItem: vi.fn(() => { throw new Error('disk unavailable'); }), setItem: vi.fn(), removeItem: vi.fn() };
		vi.stubGlobal('localStorage', storage);
		expect(await resolveConversationPersistence()).toEqual({ state: { status: 'unavailable', backend: 'browser-local' } });
		expect(storage.setItem).not.toHaveBeenCalledWith(PET_CHAT_HISTORY_KEY, expect.anything());
	});
});
