import { describe, expect, test, vi } from 'vitest';
import {
	createMemoryPetChatHistoryStore,
	createStoragePetChatHistoryStore,
	OBSOLETE_PET_CHAT_HISTORY_KEY,
	PET_CHAT_HISTORY_KEY,
	sanitizePetChatHistorySnapshot,
} from './pet-chat-history-store';

function createStorageStub(): Storage {
	const map = new Map<string, string>();
	return {
		get length() { return map.size; }, clear: () => map.clear(),
		getItem: (key) => map.get(key) ?? null,
		key: (index) => Array.from(map.keys())[index] ?? null,
		removeItem: (key) => { map.delete(key); }, setItem: (key, value) => { map.set(key, value); },
	};
}

function session(id = 'session-1') {
	return { id, title: 'Current chat', createdAt: '2026-09-19T10:00:00.000Z', updatedAt: '2026-09-19T10:00:00.000Z',
		messages: [{ id: 'u1', role: 'user', content: 'hello', createdAt: '2026-09-19T10:00:00.000Z', includeInAiHistory: true }],
	};
}

describe('pet chat history v2 store', () => {
	test('explicitly deletes v1 before loading v2 and never imports old conversations or backups', () => {
		const storage = createStorageStub();
		storage.setItem(OBSOLETE_PET_CHAT_HISTORY_KEY, JSON.stringify({ schemaVersion: 1, sessions: [session('old')], legacyBackups: [session('backup')] }));
		const remove = vi.spyOn(storage, 'removeItem');
		const read = vi.spyOn(storage, 'getItem');
		const store = createStoragePetChatHistoryStore(storage);
		expect(store.getSnapshot()).toEqual({ schemaVersion: 2, sessions: [] });
		expect(remove).toHaveBeenCalledWith(OBSOLETE_PET_CHAT_HISTORY_KEY);
		expect(read).not.toHaveBeenCalledWith(OBSOLETE_PET_CHAT_HISTORY_KEY);
		expect(storage.getItem(OBSOLETE_PET_CHAT_HISTORY_KEY)).toBeNull();
		store.setSnapshot({ schemaVersion: 2, activeSessionId: 'new', sessions: [session('new')] }, { strict: true });
		const reopened = createStoragePetChatHistoryStore(storage).getSnapshot();
		expect(reopened.sessions.map((value) => value.id)).toEqual(['new']);
		expect(reopened.activeSessionId).toBe('new');
		expect(reopened).not.toHaveProperty('legacyBackups');
	});

	test('rejects v1 payloads even if put under the v2 key', () => {
		const storage = createStorageStub();
		storage.setItem(PET_CHAT_HISTORY_KEY, JSON.stringify({ schemaVersion: 1, sessions: [session('old')] }));
		expect(createStoragePetChatHistoryStore(storage).getSnapshot()).toEqual({ schemaVersion: 2, sessions: [] });
	});

	test('never reads a previous generation if explicit deletion fails', () => {
		const getItem = vi.fn(() => JSON.stringify({ schemaVersion: 1, sessions: [session('old')] }));
		expect(() => createStoragePetChatHistoryStore({ getItem, setItem: vi.fn(), removeItem: () => { throw new Error('storage unavailable'); } })).toThrow('storage unavailable');
		expect(getItem).not.toHaveBeenCalled();
	});

	test('sanitizes private data while retaining new message provenance and work attempt IDs', () => {
		const storage = createStorageStub();
		const store = createStoragePetChatHistoryStore(storage);
		const value = session();
		store.setSnapshot({ sessions: [{ ...value, suiteId: 'pet-1', archivedAt: value.createdAt, forkedFrom: { sessionId: 'origin', messageId: 'm0' }, messages: [{ ...value.messages[0], origin: { sessionId: 'origin', messageId: 'm0' }, metadata: { provider: 'provider-1', workRequestId: 'request-1', apiKey: 'secret' } }] }], legacyBackups: [value] });
		const snapshot = store.getSnapshot();
		expect(snapshot.sessions[0]).toMatchObject({ linearHistory: true, historyRevision: 0, suiteId: 'pet-1', forkedFrom: { sessionId: 'origin', messageId: 'm0' }, currentMessageId: 'u1', messages: [{ sequence: 0, origin: { sessionId: 'origin', messageId: 'm0' }, metadata: { provider: 'provider-1', workRequestId: 'request-1' } }] });
		expect(storage.getItem(PET_CHAT_HISTORY_KEY)).not.toMatch(/secret|archivedAt|legacyBackups/);
	});

	test('normalizes in-memory fixtures as one ordered conversation and keeps all newly saved data', () => {
		const values = Array.from({ length: 55 }, (_, i) => ({ ...session(`s${i}`), messages: Array.from({ length: 205 }, (_, j) => ({ ...session().messages[0], id: `m${j}` })) }));
		const snapshot = sanitizePetChatHistorySnapshot({ sessions: values });
		expect(snapshot.sessions).toHaveLength(55);
		expect(snapshot.sessions[0].messages).toHaveLength(205);
		expect(snapshot.sessions[0].messages[204]).toMatchObject({ sequence: 204, parentId: 'm203' });
		expect(snapshot.sessions[0].currentMessageId).toBe('m204');
	});

	test('upserts and deletes current sessions and returns defensive copies', () => {
		const store = createMemoryPetChatHistoryStore();
		expect(store.getSnapshot()).toEqual({ schemaVersion: 2, sessions: [] });
		store.upsertSession(session());
		store.upsertSession({ ...session(), title: 'Updated' });
		const copy = store.getSnapshot();
		copy.sessions[0].messages[0].content = 'mutated';
		expect(store.getSnapshot().sessions[0].messages[0].content).toBe('hello');
		expect(store.getSnapshot().sessions).toHaveLength(1);
		expect(store.getSnapshot().sessions[0].title).toBe('Updated');
		store.deleteSession('session-1');
		expect(store.getSnapshot().sessions).toEqual([]);
	});

	test('surfaces strict write failures without exposing a candidate snapshot', () => {
		const store = createStoragePetChatHistoryStore({ getItem: () => null, removeItem: () => undefined, setItem: () => { throw new Error('quota exceeded'); } });
		expect(() => store.setSnapshot({ sessions: [session()] }, { strict: true })).toThrow('quota exceeded');
		expect(store.getSnapshot()).toEqual({ schemaVersion: 2, sessions: [] });
	});
});
