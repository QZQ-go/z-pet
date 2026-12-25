import { describe, expect, test } from 'vitest';

import { createConversationStoreFromPetChatHistoryStore } from './conversation-history-store-adapter';
import { createMemoryConversationStore } from './conversation-memory-store';
import {
	CHAT_DATABASE_SCHEMA_VERSION,
	getChatDatabaseMigrationStatements,
} from './conversation-sqlite-schema';
import type { ConversationSessionStore, ConversationStore } from './conversation-store';
import { createMemoryPetChatHistoryStore } from './pet-chat-history-store';

export function runConversationSessionStoreContractTests(
	name: string,
	createStore: () => ConversationSessionStore,
): void {
	describe(name, () => {
		test('restores each pet’s own work selection and clears only the deleted selection', async () => {
			const store = createStore();
			await store.createSession({ id: 'a', suiteId: 'pet' });
			await store.createSession({ id: 'b', suiteId: 'other' });
			await store.createSession({ id: 'c', suiteId: 'pet' });
			await store.setActiveSession({ sessionId: 'c' });
			await store.setActiveSession({ sessionId: 'b' });
			expect(await store.getActiveSessionId('pet')).toBe('c');
			expect(await store.getActiveSessionId('other')).toBe('b');
			await expect(store.setActiveSession({ sessionId: 'b', suiteId: 'pet' })).rejects.toThrow();
			await store.deleteSession({ sessionId: 'c' });
			expect(await store.getActiveSessionId('pet')).toBeUndefined();
			expect(await store.getActiveSessionId('other')).toBe('b');
		});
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
	});
}

test('preserves suite, main-chat and message cursors across memory and browser snapshots', async () => {
	// `companionDay` only marks the main chat (ZP-2026-0225): the older marker sorts first because it was updated later.
	const seed = ['2026-12-22', '2026-12-24', '2026-12-24', undefined].map((companionDay, index) => ({
		id: String(index), title: 'title', titleSource: 'default' as const,
		companionDay, suiteId: index === 2 ? 'other' : 'pet',
		createdAt: '2026-12-22T01:02:03Z', updatedAt: `2026-12-${25 - index}T01:02:03Z`,
		messages: Array.from({ length: 6 }, (_, sequence) => ({
			id: `m${index}-${sequence}`, sequence, sessionId: String(index), role: 'user' as const,
			content: 'needle', includeInAiHistory: true, createdAt: '2026-12-22T01:02:03Z',
		})),
	}));
	for (const store of [
		createMemoryConversationStore({ sessions: seed }),
		createConversationStoreFromPetChatHistoryStore(createMemoryPetChatHistoryStore({ schemaVersion: 2, sessions: seed })),
	]) {
		await store.setActiveSession({ sessionId: '3' });
		const filter = { suiteId: 'pet', kind: 'companion' } as const;
		expect((await store.listSessions(filter)).map((session) => session.id)).toEqual(['0', '1']);
		expect((await store.listSessions({ ...filter, kind: 'work' })).map((session) => session.id)).toEqual(['3']);
		const page = await store.getSession({ sessionId: '1', messageLimit: 2, beforeSequence: 4 });
		expect(page?.messages.map((message) => message.sequence)).toEqual([2, 3]);
		const hits = await store.searchMessages({ ...filter, query: 'needle' });
		expect(hits).toHaveLength(12);
		expect(hits.every((hit) => hit.companionDay && hit.message.sequence !== undefined)).toBe(true);
		await expect(store.setActiveSession({ sessionId: '1' })).rejects.toThrow();
		await expect(store.renameSession({ sessionId: '1', title: 'invalid' })).rejects.toThrow();
		expect(await store.getActiveSessionId('pet')).toBe('3');
	}
});

function runConversationStoreContractTests(name: string, createStore: () => ConversationStore): void {
	runConversationSessionStoreContractTests(name, createStore);
	describe(`${name} message writes`, () => {
		test('rejects an automatic title from an older history revision even when timestamps match', async () => {
			const store = createStore();
			await store.createSession({ id: 'title-history', titleSource: 'first-user-message', title: '原题' });
			await store.appendMessage({ id: 'title-user', sessionId: 'title-history', role: 'user', content: '旧问题' });
			const edited = await store.replaceTail({ sessionId: 'title-history', fromMessageId: 'title-user', expectedMessageIds: ['title-user'], expectedHistoryRevision: 0 });
			expect(await store.updateSessionTitle({ sessionId: 'title-history', title: '旧路线标题', titleSource: 'ai-generated', expectedUpdatedAt: edited.updatedAt, expectedHistoryRevision: 0 })).toMatchObject({ applied: false });
			expect((await store.getSession({ sessionId: 'title-history' }))?.title).toBe('原题');
		});

		test('appends ordered messages and supports content updates', async () => {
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
				messageId: assistantMessage.id,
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
			expect(session?.currentMessageId).toBe('message-2');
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
					currentMessageId: 'message-2',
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

		test('scopes session listing and message search to the requested suite while keeping unassigned sessions visible', async () => {
			const store = createStore();

			await store.createSession({ id: 'session-liuying', suiteId: 'suite-liuying', createdAt: '2026-05-25T01:00:00.000Z' });
			await store.createSession({ id: 'session-ganyu', suiteId: 'suite-ganyu', createdAt: '2026-05-25T02:00:00.000Z' });
			await store.createSession({ id: 'session-legacy', createdAt: '2026-05-25T03:00:00.000Z' });
			await store.appendMessage({
				id: 'message-liuying', sessionId: 'session-liuying', role: 'user',
				content: '流萤的星穹列车回忆', createdAt: '2026-05-25T01:01:00.000Z',
			});
			await store.appendMessage({
				id: 'message-ganyu', sessionId: 'session-ganyu', role: 'user',
				content: '甘雨的月海亭备忘', createdAt: '2026-05-25T02:01:00.000Z',
			});
			await store.appendMessage({
				id: 'message-legacy', sessionId: 'session-legacy', role: 'user',
				content: '无主的遗留记录', createdAt: '2026-05-25T03:01:00.000Z',
			});

			expect((await store.listSessions({ suiteId: 'suite-ganyu' })).map((session) => session.id))
				.toEqual(['session-legacy', 'session-ganyu']);
			expect((await store.listSessions()).map((session) => session.id)).toHaveLength(3);
			expect((await store.searchMessages({ query: '回忆', suiteId: 'suite-ganyu' }))).toEqual([]);
			expect((await store.searchMessages({ query: '记录', suiteId: 'suite-ganyu' })).map((result) => result.sessionId))
				.toEqual(['session-legacy']);
			expect((await store.searchMessages({ query: '回忆' })).map((result) => result.sessionId))
				.toEqual(['session-liuying']);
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
				parentId: 'message-1',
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
				parentId: 'message-2',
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

		test('replaces a linear tail atomically, rejects stale writes, and searches only retained messages', async () => {
			const store = createStore();
			await store.createSession({ id: 'linear' });
			await store.appendMessage({ sessionId: 'linear', id: 'u1', role: 'user', content: 'original', createdAt: '2026-09-19T10:00:00Z' });
			await store.appendMessage({ sessionId: 'linear', id: 'a1', parentId: 'u1', role: 'assistant', content: 'obsolete answer', createdAt: '2026-09-19T09:00:00Z' });
			const guard = { sessionId: 'linear', expectedHistoryRevision: 0, expectedMessageIds: ['u1', 'a1'] };
			await expect(store.replaceTail({ ...guard, expectedMessageIds: ['u1'], fromMessageId: 'u1' })).rejects.toThrow('CHAT_HISTORY_CONFLICT');
			await expect(store.replaceTail({ ...guard, fromMessageId: 'u1', replacement: { sessionId: 'linear', id: 'u1', role: 'user', content: 'reuse ID' } })).rejects.toThrow('CHAT_HISTORY_CONFLICT');
			expect((await store.getSession({ sessionId: 'linear' }))?.messages.map((message) => message.id)).toEqual(['u1', 'a1']);
			const next = await store.replaceTail({ ...guard, fromMessageId: 'u1', replacement: { sessionId: 'linear', id: 'u2', role: 'user', content: 'edited' } });
			expect(next).toMatchObject({ linearHistory: true, historyRevision: 1, currentMessageId: 'u2', messages: [{ id: 'u2', sequence: 0, content: 'edited' }] });
			await expect(store.appendMessage({ sessionId: 'linear', id: 'late', parentId: 'u2', expectedHistoryRevision: 0, role: 'assistant', content: 'late stream' })).rejects.toThrow('CHAT_HISTORY_CONFLICT');
			await expect(store.updateMessageContent({ sessionId: 'linear', messageId: 'u2', content: 'stale update', expectedHistoryRevision: 0 })).rejects.toThrow('CHAT_HISTORY_CONFLICT');
			await expect(store.searchMessages({ query: 'obsolete' })).resolves.toEqual([]);
			expect((await store.listSessions())[0]).toMatchObject({ messageCount: 1, preview: 'edited', historyRevision: 1 });
			await store.appendMessage({ sessionId: 'linear', id: 'a2', parentId: 'u2', expectedHistoryRevision: 1, role: 'assistant', content: 'new answer' });
			await expect(store.appendMessage({ sessionId: 'linear', parentId: 'u2', role: 'assistant', content: 'hidden sibling' })).rejects.toThrow('CHAT_HISTORY_CONFLICT');
			await expect(store.setCurrentMessage({ sessionId: 'linear', messageId: 'u2' })).rejects.toThrow('CHAT_HISTORY_CONFLICT');
			const retried = await store.replaceTail({ sessionId: 'linear', expectedHistoryRevision: 1, expectedMessageIds: ['u2', 'a2'], fromMessageId: 'a2' });
			expect(retried.messages.map((message) => message.id)).toEqual(['u2']);
			expect(retried.historyRevision).toBe(2);
		});

		test('forks an independent prefix with fresh IDs, inherited settings, and immutable work provenance', async () => {
			const store = createStore();
			await store.createSession({ id: 'source', suiteId: 'pet-1', modelSelection: { configurationId: 'provider-1', modelId: 'model-1' } });
			await store.appendMessage({ sessionId: 'source', id: 'source-u', role: 'user', content: 'look', attachments: [{ id: 'source-image', kind: 'image', mediaType: 'image/png', displayName: 'one.png', sizeBytes: 3, storageRef: 'data:image/png;base64,AAAA', dataUrl: 'data:image/png;base64,AAAA' }] });
			await store.appendMessage({ sessionId: 'source', id: 'source-a', parentId: 'source-u', role: 'assistant', content: 'done' });
			const fork = await store.forkSession({ sessionId: 'source', messageId: 'source-u', expectedHistoryRevision: 0, expectedMessageIds: ['source-u', 'source-a'] });
			expect(fork.id).not.toBe('source');
			expect(fork).toMatchObject({ suiteId: 'pet-1', linearHistory: true, historyRevision: 0, forkedFrom: { sessionId: 'source', messageId: 'source-u' }, modelSelection: { configurationId: 'provider-1', modelId: 'model-1' } });
			expect(fork.messages).toHaveLength(1);
			expect(fork.messages[0].id).not.toBe('source-u');
			expect(fork.messages[0].origin).toEqual({ sessionId: 'source', messageId: 'source-u' });
			expect(fork.messages[0].attachments?.[0].id).not.toBe('source-image');
			expect(fork.messages[0].attachments?.[0]).toMatchObject({ sessionId: fork.id, messageId: fork.messages[0].id, dataUrl: 'data:image/png;base64,AAAA' });
			expect(await store.getActiveSessionId()).toBe('source');
			const descendant = await store.forkSession({ sessionId: fork.id, messageId: fork.messages[0].id, expectedHistoryRevision: 0, expectedMessageIds: fork.messages.map((message) => message.id) });
			expect(descendant.messages[0].origin).toEqual({ sessionId: 'source', messageId: 'source-u' });
			await store.deleteSession({ sessionId: 'source' });
			expect((await store.getSession({ sessionId: fork.id }))?.messages[0].attachments?.[0].dataUrl).toBe('data:image/png;base64,AAAA');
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

		expect(CHAT_DATABASE_SCHEMA_VERSION).toBe(12);
		expect(getChatDatabaseMigrationStatements()).toHaveLength(12);
		expect(migrationSql).toContain('DROP INDEX IF EXISTS idx_chat_companion_day');
		expect(migrationSql).toContain('idx_chat_main_chat_per_suite');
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
