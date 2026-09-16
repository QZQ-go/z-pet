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
				titleSource: 'user-renamed',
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
					titleSource: 'user-renamed',
					messageCount: 0,
				}),
				expect.objectContaining({
					id: 'session-1',
					title: '第一段对话',
					titleSource: 'user-renamed',
					messageCount: 0,
				}),
			]);

			await store.renameSession({
				sessionId: 'session-1',
				title: '  改名后的对话  ',
				updatedAt: '2026-05-25T03:00:00.000Z',
			});

			expect(await store.listSessions()).toEqual([
				expect.objectContaining({ id: 'session-1', title: '改名后的对话', titleSource: 'user-renamed' }),
				expect.objectContaining({ id: 'session-2', title: '第二段对话' }),
			]);

			await store.deleteSession({ sessionId: 'session-1' });

			expect(await store.getSession({ sessionId: 'session-1' })).toBeUndefined();
			expect(await store.getActiveSessionId()).toBeUndefined();
			expect((await store.listSessions()).map((session) => session.id)).toEqual(['session-2']);
		});

		test('keeps model selections independent per session and preserves unavailable references', async () => {
			const store = createStore();
			const firstSelection = { configurationId: 'removed-connection', modelId: 'retired-model' };
			const first = await store.createSession({ id: 'session-1', modelSelection: firstSelection });
			await store.createSession({ id: 'session-2' });
			firstSelection.modelId = 'mutated-input';
			first.modelSelection!.modelId = 'mutated-output';
			expect((await store.getSession({ sessionId: 'session-1' }))?.modelSelection).toEqual({
				configurationId: 'removed-connection', modelId: 'retired-model',
			});
			expect((await store.getSession({ sessionId: 'session-2' }))?.modelSelection).toBeUndefined();
			const nextSelection = { configurationId: 'another-connection', modelId: 'another-model' };
			await store.setSessionModel({ sessionId: 'session-2', modelSelection: nextSelection, updatedAt: '2026-09-16T02:00:00.000Z' });
			nextSelection.modelId = 'mutated-input';
			const summaries = await store.listSessions();
			expect(summaries.find((session) => session.id === 'session-2')).toMatchObject({
				modelSelection: { configurationId: 'another-connection', modelId: 'another-model' },
				updatedAt: '2026-09-16T02:00:00.000Z',
			});
			summaries.find((session) => session.id === 'session-1')!.modelSelection!.modelId = 'mutated-summary';
			expect((await store.getSession({ sessionId: 'session-1' }))?.modelSelection?.modelId).toBe('retired-model');
		});

		test('conditionally updates automatic session titles without overriding user-renamed titles', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				createdAt: '2026-05-25T01:00:00.000Z',
				titleSource: 'default',
			});

			await expect(store.updateSessionTitle({
				sessionId: 'session-1',
				title: '第一条消息标题',
				titleSource: 'first-user-message',
				expectedTitleSources: ['default'],
				updatedAt: '2026-05-25T01:01:00.000Z',
			})).resolves.toEqual({
				applied: true,
				session: expect.objectContaining({
					id: 'session-1',
					title: '第一条消息标题',
					titleSource: 'first-user-message',
					updatedAt: '2026-05-25T01:01:00.000Z',
				}),
			});

			await store.renameSession({
				sessionId: 'session-1',
				title: '用户自己的标题',
				updatedAt: '2026-05-25T01:02:00.000Z',
			});

			await expect(store.updateSessionTitle({
				sessionId: 'session-1',
				title: '自动标题不该覆盖',
				titleSource: 'first-user-message',
				expectedTitleSources: ['default', 'first-user-message'],
				updatedAt: '2026-05-25T01:03:00.000Z',
			})).resolves.toEqual({
				applied: false,
				session: expect.objectContaining({
					title: '用户自己的标题',
					titleSource: 'user-renamed',
				}),
			});
			expect(await store.getSession({ sessionId: 'session-1' })).toEqual(expect.objectContaining({
				title: '用户自己的标题',
				titleSource: 'user-renamed',
				updatedAt: '2026-05-25T01:02:00.000Z',
			}));
		});

		test('stores low-sensitive title generation failure metadata without changing fallback title ownership', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '第一条消息标题',
				titleSource: 'first-user-message',
				createdAt: '2026-05-25T01:00:00.000Z',
			});

			await expect(store.updateSessionTitle({
				sessionId: 'session-1',
				title: '第一条消息标题',
				titleSource: 'first-user-message',
				titleGenerationModelId: 'title-mini',
				titleGenerationErrorCode: 'provider-unavailable',
				expectedTitleSources: ['first-user-message'],
				updatedAt: '2026-05-25T01:01:00.000Z',
			})).resolves.toEqual({
				applied: true,
				session: expect.objectContaining({
					title: '第一条消息标题',
					titleSource: 'first-user-message',
					titleGenerationModelId: 'title-mini',
					titleGenerationErrorCode: 'provider-unavailable',
				}),
			});

			expect(await store.getSession({ sessionId: 'session-1' })).toEqual(expect.objectContaining({
				title: '第一条消息标题',
				titleSource: 'first-user-message',
				titleGenerationModelId: 'title-mini',
				titleGenerationErrorCode: 'provider-unavailable',
			}));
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

		test('persists image attachment metadata on user messages without putting image data in content', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '图片对话',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			const message = await store.appendMessage({
				id: 'message-1',
				sessionId: 'session-1',
				role: 'user',
				content: '看看这张图。',
				createdAt: '2026-05-25T01:01:00.000Z',
				attachments: [
					{
						id: 'attachment-1',
						kind: 'image',
						mediaType: 'image/png',
						displayName: ' sketch.png ',
						sizeBytes: 2048,
						width: 640,
						height: 480,
						storageRef: 'chat/attachments/session-1/attachment-1.png',
						dataUrl: 'data:image/png;base64,PREVIEW',
						createdAt: '2026-05-25T01:01:00.000Z',
					},
				],
			});
			const session = await store.getSession({ sessionId: 'session-1' });

			expect(message.content).toBe('看看这张图。');
			expect(message.attachments).toEqual([
				{
					id: 'attachment-1',
					sessionId: 'session-1',
					messageId: 'message-1',
					kind: 'image',
					mediaType: 'image/png',
					displayName: 'sketch.png',
					sizeBytes: 2048,
					width: 640,
					height: 480,
					storageRef: 'chat/attachments/session-1/attachment-1.png',
					dataUrl: 'data:image/png;base64,PREVIEW',
					createdAt: '2026-05-25T01:01:00.000Z',
				},
			]);
			expect(session?.messages[0]?.attachments).toEqual(message.attachments);
			expect(JSON.stringify(session?.messages[0]?.content)).not.toContain('data:image');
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

		test('summarizes low-sensitivity AI failure metadata without returning message content', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '失败诊断',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			await store.appendMessage({
				id: 'message-1',
				sessionId: 'session-1',
				role: 'assistant',
				content: '凭据缺失，请先配置 provider。',
				includeInAiHistory: false,
				createdAt: '2026-05-25T01:01:00.000Z',
				metadata: {
					providerId: 'openai-compatible',
					modelId: 'gpt-5.5',
					apiFormat: 'openai-chat-completions',
					errorCode: 'missing-credential',
				},
			});
			await store.appendMessage({
				id: 'message-2',
				sessionId: 'session-1',
				role: 'assistant',
				content: '普通回复不应进入失败诊断。',
				createdAt: '2026-05-25T01:02:00.000Z',
				metadata: {
					providerId: 'openai-compatible',
					modelId: 'gpt-5.5',
					apiFormat: 'openai-chat-completions',
				},
			});
			await store.appendMessage({
				id: 'message-3',
				sessionId: 'session-1',
				role: 'assistant',
				content: '仍然缺少凭据。',
				includeInAiHistory: false,
				createdAt: '2026-05-25T01:03:00.000Z',
				metadata: {
					providerId: 'openai-compatible',
					modelId: 'gpt-5.5',
					apiFormat: 'openai-chat-completions',
					errorCode: 'missing-credential',
				},
			});

			expect(await store.getAiFailureDiagnostics()).toEqual([
				{
					errorCode: 'missing-credential',
					providerId: 'openai-compatible',
					modelId: 'gpt-5.5',
					apiFormat: 'openai-chat-completions',
					count: 2,
					latestCreatedAt: '2026-05-25T01:03:00.000Z',
				},
			]);
			expect(JSON.stringify(await store.getAiFailureDiagnostics())).not.toContain('凭据缺失');
		});

		test('appends and lists controlled action events without raw tool payloads', async () => {
			const store = createStore();

			await store.createSession({
				id: 'session-1',
				title: '动作事件',
				createdAt: '2026-05-25T01:00:00.000Z',
			});
			await store.createSession({
				id: 'session-2',
				title: '其他会话',
				createdAt: '2026-05-25T02:00:00.000Z',
			});
			await store.appendMessage({
				id: 'message-1',
				sessionId: 'session-1',
				role: 'assistant',
				content: '来个开心表情。',
				createdAt: '2026-05-25T01:01:00.000Z',
			});
			const event = await store.appendActionEvent({
				id: 'event-1',
				sessionId: 'session-1',
				messageId: 'message-1',
				eventKind: 'pet-action-suggested',
				actionToken: 'expression-happy',
				emotion: 'happy',
				status: 'suggested',
				errorCode: 'action-unavailable',
				createdAt: '2026-05-25T01:02:00.000Z',
			});
			const emotionEvent = await store.appendActionEvent({
				id: 'event-2',
				sessionId: 'session-2',
				eventKind: 'pet-emotion-suggested',
				emotion: 'shy',
				status: 'suggested',
				createdAt: '2026-05-25T02:02:00.000Z',
			});

			expect(event).toEqual({
				id: 'event-1',
				sessionId: 'session-1',
				messageId: 'message-1',
				eventKind: 'pet-action-suggested',
				actionToken: 'expression-happy',
				emotion: 'happy',
				status: 'suggested',
				errorCode: 'action-unavailable',
				createdAt: '2026-05-25T01:02:00.000Z',
			});
			expect(await store.listActionEvents({ sessionId: 'session-1' })).toEqual([event]);
			expect(await store.listActionEvents({ messageId: 'message-1' })).toEqual([event]);
			expect(await store.listActionEvents({ eventKind: 'pet-emotion-suggested' })).toEqual([
				expect.objectContaining({ id: 'event-2', emotion: 'shy', status: 'suggested' }),
			]);
			expect(emotionEvent.actionToken).toBeUndefined();
			expect(JSON.stringify(await store.listActionEvents())).not.toContain('tool_call_id');
			expect(JSON.stringify(await store.listActionEvents())).not.toContain('Authorization');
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

	test('localStorage history adapter persists title source metadata across adapter lifetimes', async () => {
		const historyStore = createMemoryPetChatHistoryStore();
		const firstAdapter = createConversationStoreFromPetChatHistoryStore(historyStore);

		await firstAdapter.createSession({
			id: 'session-1',
			title: '第一条消息标题',
			titleSource: 'first-user-message',
			createdAt: '2026-05-25T01:00:00.000Z',
		});
		await firstAdapter.updateSessionTitle({
			sessionId: 'session-1',
			title: 'AI 优化标题',
			titleSource: 'ai-generated',
			titleGeneratedAt: '2026-05-25T01:01:00.000Z',
			titleGenerationModelId: 'title-mini',
			expectedTitleSources: ['first-user-message'],
			updatedAt: '2026-05-25T01:01:00.000Z',
		});

		const secondAdapter = createConversationStoreFromPetChatHistoryStore(historyStore);

		await expect(secondAdapter.getSession({ sessionId: 'session-1' })).resolves.toEqual(expect.objectContaining({
			title: 'AI 优化标题',
			titleSource: 'ai-generated',
			titleGeneratedAt: '2026-05-25T01:01:00.000Z',
			titleGenerationModelId: 'title-mini',
		}));
	});

	test('declares the initial SQLite schema used by the future native store', () => {
		const migrationSql = getChatDatabaseMigrationStatements().join('\n');

		expect(CHAT_DATABASE_SCHEMA_VERSION).toBe(6);
		expect(getChatDatabaseMigrationStatements()).toHaveLength(6);
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_meta');
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_sessions');
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_messages');
		expect(migrationSql).toContain('provider_id TEXT');
		expect(migrationSql).toContain('model_id TEXT');
		expect(migrationSql).toContain('api_format TEXT');
		expect(migrationSql).toContain('error_code TEXT');
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_action_events');
		expect(migrationSql).toContain('event_kind TEXT NOT NULL');
		expect(migrationSql).toContain('action_token TEXT');
		expect(migrationSql).toContain('emotion TEXT');
		expect(migrationSql).toContain('status TEXT');
		expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS chat_attachments');
		expect(migrationSql).toContain('storage_ref TEXT NOT NULL');
		expect(migrationSql).toContain('idx_chat_attachments_message_id');
		expect(migrationSql).toContain('title_source TEXT NOT NULL DEFAULT');
		expect(migrationSql).toContain('title_generated_at TEXT');
		expect(migrationSql).toContain('title_generation_model_id TEXT');
		expect(migrationSql).toContain('title_generation_error_code TEXT');
		expect(migrationSql).toContain('ON DELETE CASCADE');
		expect(migrationSql).not.toContain('api_key');
		expect(migrationSql).not.toContain('authorization');
		expect(migrationSql).not.toContain('raw_stream');
		expect(migrationSql).not.toContain('raw_payload');
		expect(migrationSql).not.toContain('request_payload');
		expect(migrationSql).not.toContain('response_payload');
	});
});
