import { describe, expect, it, vi } from 'vitest';

import { createMemoryConversationStore } from './conversation-memory-store';
import { migrateLocalStorageV1ChatHistoryToSqlite } from './conversation-local-storage-v1-migration';
import { PET_CHAT_HISTORY_KEY } from './pet-chat-history-store';

function createStorageStub(seed?: string): Pick<Storage, 'getItem'> {
	return {
		getItem(key: string) {
			return key === PET_CHAT_HISTORY_KEY ? seed ?? null : null;
		},
	};
}

function createMigrationDriver(importedAt?: string) {
	return {
		getLocalStorageV1ImportedAt: vi.fn(async () => importedAt),
		markLocalStorageV1Imported: vi.fn(async () => '2026-05-25T08:00:00.000Z'),
	};
}

describe('localStorage v1 chat history migration', () => {
	it('sanitizes and imports legacy sessions into the conversation store once', async () => {
		const store = createMemoryConversationStore();
		const driver = createMigrationDriver();
		const storage = createStorageStub(JSON.stringify({
			schemaVersion: 1,
			activeSessionId: 'session-legacy',
			sessions: [
				{
					id: 'session-legacy',
					title: ' 旧历史 ',
					createdAt: '2026-05-25T01:00:00.000Z',
					updatedAt: '2026-05-25T01:05:00.000Z',
					currentMessageId: 'message-2',
					messages: [
						{
							id: 'message-1',
							role: 'user',
							text: '旧字段 text 也要导入。',
							createdAt: '2026-05-25T01:01:00.000Z',
							includeInAiHistory: true,
							metadata: {
								provider: 'openai-compatible',
								apiFormat: 'openai-chat-completions',
							},
						},
						{
							id: 'message-2',
							role: 'pet',
							content: '父节点会被迁移保留。',
							parentId: 'message-1',
							createdAt: '2026-05-25T01:02:00.000Z',
						},
					],
				},
			],
		}));

		await expect(migrateLocalStorageV1ChatHistoryToSqlite({
			storage,
			driver,
			store,
			historyKey: PET_CHAT_HISTORY_KEY,
		})).resolves.toEqual({
			status: 'imported',
			sessionsImported: 1,
			messagesImported: 2,
			importedAt: '2026-05-25T08:00:00.000Z',
		});

		const session = await store.getSession({ sessionId: 'session-legacy' });

		expect(session?.title).toBe('旧历史');
		expect(session?.modelSelection).toBeUndefined();
		expect(session?.currentMessageId).toBe('message-2');
		expect(session?.messages).toEqual([
			expect.objectContaining({
				id: 'message-1',
				role: 'user',
				content: '旧字段 text 也要导入。',
				metadata: {
					providerId: 'openai-compatible',
					apiFormat: 'openai-chat-completions',
				},
			}),
			expect.objectContaining({
				id: 'message-2',
				role: 'assistant',
				content: '父节点会被迁移保留。',
			}),
		]);
		expect(session?.messages[1].parentId).toBe('message-1');
		expect(session?.linearHistory).toBe(true);
		expect(await store.getActiveSessionId()).toBe('session-legacy');
		expect(driver.markLocalStorageV1Imported).toHaveBeenCalledTimes(1);
	});

	it('imports session model references while stripping unrelated selection fields', async () => {
		const store = createMemoryConversationStore();
		const modelSelection = { configurationId: 'deleted-connection', modelId: 'old/model' };
		const result = await migrateLocalStorageV1ChatHistoryToSqlite({
			storage: createStorageStub(JSON.stringify({ sessions: [{
				id: 'session-selected', title: '历史选择', messages: [],
				modelSelection: { ...modelSelection, apiKey: 'must-not-be-stored' },
			}] })),
			driver: createMigrationDriver(), store, historyKey: PET_CHAT_HISTORY_KEY,
		});
		expect(result.status).toBe('imported');
		expect((await store.getSession({ sessionId: 'session-selected' }))?.modelSelection).toEqual(modelSelection);
	});

	it('skips already imported and invalid snapshots without touching the store', async () => {
		const store = createMemoryConversationStore();
		const importedDriver = createMigrationDriver('2026-05-25T08:00:00.000Z');

		await expect(migrateLocalStorageV1ChatHistoryToSqlite({
			storage: createStorageStub('{not-json'),
			driver: importedDriver,
			store,
			historyKey: PET_CHAT_HISTORY_KEY,
		})).resolves.toEqual({ status: 'skipped', reason: 'already-imported' });
		expect(importedDriver.markLocalStorageV1Imported).not.toHaveBeenCalled();

		const emptyDriver = createMigrationDriver();
		await expect(migrateLocalStorageV1ChatHistoryToSqlite({
			storage: createStorageStub('{not-json'),
			driver: emptyDriver,
			store,
			historyKey: PET_CHAT_HISTORY_KEY,
		})).resolves.toEqual({ status: 'skipped', reason: 'empty' });
		expect(await store.listSessions()).toEqual([]);
	});

	it('reports recoverable migration failure without writing the import marker', async () => {
		const store = createMemoryConversationStore();
		const driver = createMigrationDriver();
		const storage = createStorageStub(JSON.stringify({
			schemaVersion: 1,
			sessions: [
				{
					id: 'session-legacy',
					title: '旧历史',
					createdAt: '2026-05-25T01:00:00.000Z',
					updatedAt: '2026-05-25T01:01:00.000Z',
					messages: [
						{
							id: 'message-1',
							role: 'user',
							content: '这条会触发写入失败。',
							createdAt: '2026-05-25T01:01:00.000Z',
							includeInAiHistory: true,
						},
					],
				},
			],
		}));
		const appendMessage = vi.spyOn(store, 'appendMessage').mockRejectedValueOnce(new Error('sqlite locked'));

		const result = await migrateLocalStorageV1ChatHistoryToSqlite({
			storage,
			driver,
			store,
			historyKey: PET_CHAT_HISTORY_KEY,
		});

		expect(result.status).toBe('failed');
		expect(appendMessage).toHaveBeenCalledTimes(1);
		expect(driver.markLocalStorageV1Imported).not.toHaveBeenCalled();
	});
	it('rejects corrupt routes before writing any destination session', async () => {
		const store = createMemoryConversationStore();
		const driver = createMigrationDriver();
		const result = await migrateLocalStorageV1ChatHistoryToSqlite({
			storage: createStorageStub(JSON.stringify({ sessions: [
				{ id: 'valid', title: 'valid', messages: [{ id: 'v1', role: 'user', content: 'valid' }] },
				{ id: 'broken', title: 'broken', messages: [{ id: 'b1', parentId: 'missing', role: 'user', content: 'broken' }] },
			] })), driver, store, historyKey: PET_CHAT_HISTORY_KEY,
		});
		expect(result.status).toBe('failed');
		expect(await store.listSessions({ includeArchived: true })).toEqual([]);
		expect(driver.markLocalStorageV1Imported).not.toHaveBeenCalled();
	});

	it('resumes an interrupted import without duplicating messages or archived alternatives', async () => {
		const store = createMemoryConversationStore();
		const driver = createMigrationDriver();
		const storage = createStorageStub(JSON.stringify({ activeSessionId: 'legacy', sessions: [{
			id: 'legacy', title: 'legacy', currentMessageId: 'a2', messages: [
				{ id: 'a1', parentId: 'u', role: 'assistant', content: 'original answer' },
				{ id: 'u', role: 'user', content: 'question' },
				{ id: 'a2', parentId: 'u', role: 'assistant', content: 'selected answer' },
			],
		}] }));
		await store.createSession({ id: 'legacy', legacyImport: true });
		await store.appendMessage({ sessionId: 'legacy', id: 'u', role: 'user', content: 'question' });
		const input = { storage, driver, store, historyKey: PET_CHAT_HISTORY_KEY };
		expect((await migrateLocalStorageV1ChatHistoryToSqlite(input)).status).toBe('imported');
		expect((await store.getSession({ sessionId: 'legacy' }))?.messages.map((message) => message.id)).toEqual(['u', 'a2']);
		expect(await store.listSessions({ includeArchived: true })).toHaveLength(2);
		expect((await migrateLocalStorageV1ChatHistoryToSqlite(input)).status).toBe('imported');
		expect(await store.listSessions({ includeArchived: true })).toHaveLength(2);
	});

});
