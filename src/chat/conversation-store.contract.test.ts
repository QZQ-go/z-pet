import { describe, expect, test } from 'vitest';

import { createConversationStoreFromPetChatHistoryStore } from './conversation-history-store-adapter';
import { createMemoryConversationStore } from './conversation-memory-store';
import {
	CHAT_DATABASE_SCHEMA_VERSION,
	getChatDatabaseMigrationStatements,
} from './conversation-sqlite-schema';
import type { ConversationStore } from './conversation-store';
import { createMemoryPetChatHistoryStore } from './pet-chat-history-store';

type ConversationStoreFactory = () => ConversationStore;

export function runConversationStoreContractTests(
	name: string,
	createStore: ConversationStoreFactory,
): void {
	describe(name, () => {
		test('creates, lists, renames, and deletes sessions through async domain operations', async () => {
			const store = createStore();
			const firstSession = await store.createSession({
				id: 'session-1',
				title: '  第一段对话  ',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			const secondSession = await store.createSession({
				id: 'session-2',
				title: '第二段对话',
				createdAt: '2026-05-25T02:00:00.000Z',
			});

			expect(firstSession).toMatchObject({
				id: 'session-1',
				title: '第一段对话',
				createdAt: '2026-05-25T01:00:00.000Z',
				updatedAt: '2026-05-25T01:00:00.000Z',
				messages: [],
			});
			expect(await store.getActiveSessionId()).toBe('session-1');
			expect(secondSession.id).toBe('session-2');
			expect(await store.listSessions()).toEqual([
				expect.objectContaining({
					id: 'session-2',
					title: '第二段对话',
					messageCount: 0,
				}),
				expect.objectContaining({
					id: 'session-1',
					title: '第一段对话',
					messageCount: 0,
				}),
			]);

			await store.renameSession({
				sessionId: 'session-1',
				title: '  改名后的对话  ',
				updatedAt: '2026-05-25T03:00:00.000Z',
			});

			expect(await store.listSessions()).toEqual([
				expect.objectContaining({ id: 'session-1', title: '改名后的对话' }),
				expect.objectContaining({ id: 'session-2', title: '第二段对话' }),
			]);

			await store.deleteSession({ sessionId: 'session-1' });

			expect(await store.getSession({ sessionId: 'session-1' })).toBeUndefined();
			expect(await store.getActiveSessionId()).toBeUndefined();
			expect((await store.listSessions()).map((session) => session.id)).toEqual(['session-2']);
		});

		test('appends messages, preserves branch pointers, and supports content updates', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '分支对话',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			const userMessage = await store.appendMessage({
				id: 'message-1',
				sessionId: 'session-1',
				role: 'user',
				content: '今天继续做数据库底座。',
				createdAt: '2026-05-25T01:01:00.000Z',
			});
			const assistantMessage = await store.appendMessage({
				id: 'message-2',
				sessionId: 'session-1',
				parentId: userMessage.id,
				role: 'assistant',
				content: '收到，我们先把 repository contract 稳住。',
				createdAt: '2026-05-25T01:02:00.000Z',
				metadata: {
					providerId: 'openai-compatible',
					modelId: 'gpt-5.5',
					apiFormat: 'openai-chat-completions',
					errorCode: '',
				},
			});
			const updatedAssistantMessage = await store.updateMessageContent({
				sessionId: 'session-1',
				messageId: assistantMessage.id,
				content: '收到，我们先把 repository contract 和 schema registry 稳住。',
				updatedAt: '2026-05-25T01:03:00.000Z',
			});

			await store.setCurrentMessage({
				sessionId: 'session-1',
				messageId: userMessage.id,
				updatedAt: '2026-05-25T01:04:00.000Z',
			});

			const session = await store.getSession({ sessionId: 'session-1' });

			expect(updatedAssistantMessage).toMatchObject({
				id: 'message-2',
				content: '收到，我们先把 repository contract 和 schema registry 稳住。',
				metadata: {
					providerId: 'openai-compatible',
					modelId: 'gpt-5.5',
					apiFormat: 'openai-chat-completions',
				},
			});
			expect(session?.currentMessageId).toBe('message-1');
			expect(session?.messages).toEqual([
				expect.objectContaining({
					id: 'message-1',
					sessionId: 'session-1',
					role: 'user',
					includeInAiHistory: true,
				}),
				expect.objectContaining({
					id: 'message-2',
					sessionId: 'session-1',
					parentId: 'message-1',
					role: 'assistant',
					content: '收到，我们先把 repository contract 和 schema registry 稳住。',
				}),
			]);
			expect(await store.listSessions()).toEqual([
				expect.objectContaining({
					id: 'session-1',
					currentMessageId: 'message-1',
					messageCount: 2,
					preview: '收到，我们先把 repository contract 和 schema registry 稳住。',
					updatedAt: '2026-05-25T01:04:00.000Z',
				}),
			]);
		});

		test('searches message content without exposing raw SQL to callers', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '数据库路线',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			await store.createSession({
				id: 'session-2',
				title: '素材路线',
				createdAt: '2026-05-25T02:00:00.000Z',
			});
			await store.appendMessage({
				id: 'message-1',
				sessionId: 'session-1',
				role: 'user',
				content: 'SQLite 迁移要保留 localStorage v1 回退。',
				createdAt: '2026-05-25T01:01:00.000Z',
			});
			await store.appendMessage({
				id: 'message-2',
				sessionId: 'session-2',
				role: 'user',
				content: '素材文件继续放在 app data 文件系统。',
				createdAt: '2026-05-25T02:01:00.000Z',
			});

			expect(await store.searchMessages({ query: 'sqlite' })).toEqual([
				{
					sessionId: 'session-1',
					sessionTitle: '数据库路线',
					message: expect.objectContaining({
						id: 'message-1',
						content: 'SQLite 迁移要保留 localStorage v1 回退。',
					}),
				},
			]);
			expect(await store.searchMessages({ query: '  ' })).toEqual([]);
		});

		test('returns defensive clones so callers cannot mutate persisted state by reference', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '防御性复制',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			await store.appendMessage({
				id: 'message-1',
				sessionId: 'session-1',
				role: 'user',
				content: '原始内容',
				createdAt: '2026-05-25T01:01:00.000Z',
			});

			const session = await store.getSession({ sessionId: 'session-1' });

			if (!session) {
				throw new Error('expected seeded session');
			}

			session.messages[0]!.content = '被外部改掉';
			session.messages.push({
				id: 'message-2',
				sessionId: 'session-1',
				role: 'assistant',
				content: '外部插入',
				includeInAiHistory: true,
				createdAt: '2026-05-25T01:02:00.000Z',
			});

			expect(await store.getSession({ sessionId: 'session-1' })).toMatchObject({
				messages: [
					{
						id: 'message-1',
						content: '原始内容',
					},
				],
			});
		});
	});
}

describe('conversation store contracts', () => {
	runConversationStoreContractTests('memory conversation store', () => createMemoryConversationStore());
	runConversationStoreContractTests('localStorage history adapter conversation store', () => (
		createConversationStoreFromPetChatHistoryStore(createMemoryPetChatHistoryStore())
	));

	test('declares the initial SQLite schema used by the future native store', () => {
		const migrationSql = getChatDatabaseMigrationStatements().join('\n');

		expect(CHAT_DATABASE_SCHEMA_VERSION).toBe(1);
		expect(getChatDatabaseMigrationStatements()).toHaveLength(1);
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_meta');
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_sessions');
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_messages');
		expect(migrationSql).toContain('provider_id TEXT');
		expect(migrationSql).toContain('model_id TEXT');
		expect(migrationSql).toContain('api_format TEXT');
		expect(migrationSql).toContain('error_code TEXT');
		expect(migrationSql).toContain('ON DELETE CASCADE');
		expect(migrationSql).not.toContain('api_key');
		expect(migrationSql).not.toContain('authorization');
		expect(migrationSql).not.toContain('raw_stream');
	});
});
