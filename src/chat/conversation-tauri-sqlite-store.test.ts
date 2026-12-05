import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryConversationStore } from './conversation-memory-store';
import { runConversationStoreContractTests } from './conversation-store.contract.test';
import type {
	ActiveSessionInput,
	AppendActionEventInput,
	AppendMessageInput,
	CreateSessionInput,
	DeleteSessionInput,
	GetAiFailureDiagnosticsInput,
	GetSessionInput,
	ListActionEventsInput,
	ListSessionsInput,
	RenameSessionInput,
	SearchMessagesInput,
	SetCurrentMessageInput,
	SetSessionModelInput,
	UpdateSessionTitleInput,
} from './conversation-store';
import type { ConversationTauriSqliteInvoke } from './conversation-tauri-sqlite-store';

const { invokeMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
	invoke: invokeMock,
	convertFileSrc: (path: string) => `asset://${path}`,
}));

import {
	createConversationTauriSqliteDriver,
	createConversationTauriSqliteStore,
} from './conversation-tauri-sqlite-store';
import { createTauriChatAttachmentStorageDriver } from './chat-attachment-storage';

describe('conversation-tauri-sqlite-store', () => {
	beforeEach(() => {
		vi.resetAllMocks();
	});

	it('initializes the native chat database through the Tauri command', async () => {
		invokeMock.mockResolvedValue({
			path: '/Users/example/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
			schemaVersion: 8,
		});

		const driver = createConversationTauriSqliteDriver();

		await expect(driver.initialize()).resolves.toEqual({
			path: '/Users/example/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
			schemaVersion: 8,
		});
		expect(invokeMock).toHaveBeenCalledWith('initialize_chat_database');
	});

	it('maps store calls to native chat domain commands', async () => {
		invokeMock.mockResolvedValueOnce([
			{
				id: 'session-1',
				title: '数据库路线',
				createdAt: '2026-05-25T01:00:00.000Z',
				updatedAt: '2026-05-25T01:00:00.000Z',
				messageCount: 0,
			},
		]);
		const store = createConversationTauriSqliteStore(createConversationTauriSqliteDriver());

		await expect(store.listSessions({ limit: 10, offset: 2 })).resolves.toEqual([
			expect.objectContaining({ id: 'session-1' }),
		]);
		expect(invokeMock).toHaveBeenCalledWith('chat_list_sessions', {
			input: { limit: 10, offset: 2 },
		});
	});

	it('maps conditional title updates to the native chat domain command', async () => {
		invokeMock.mockResolvedValueOnce({ applied: true });
		const store = createConversationTauriSqliteStore(createConversationTauriSqliteDriver());
		const input: UpdateSessionTitleInput = {
			sessionId: 'session-1',
			title: '首条消息标题',
			titleSource: 'first-user-message',
			expectedTitleSources: ['default'],
			expectedUpdatedAt: '2026-05-25T01:01:00.000Z',
			updatedAt: '2026-05-25T01:02:00.000Z',
		};

		await expect(store.updateSessionTitle(input)).resolves.toEqual({ applied: true });
		expect(invokeMock).toHaveBeenCalledWith('chat_update_session_title', { input });
	});

	it('maps diagnostic summary calls to the native low-sensitivity metadata command', async () => {
		invokeMock.mockResolvedValueOnce([
			{
				errorCode: 'missing-credential',
				providerId: 'openai-compatible',
				modelId: 'gpt-5.5',
				apiFormat: 'openai-chat-completions',
				count: 2,
				latestCreatedAt: '2026-05-25T01:03:00.000Z',
			},
		]);
		const store = createConversationTauriSqliteStore(createConversationTauriSqliteDriver());

		await expect(store.getAiFailureDiagnostics({ limit: 5 })).resolves.toEqual([
			expect.objectContaining({ errorCode: 'missing-credential', count: 2 }),
		]);
		expect(invokeMock).toHaveBeenCalledWith('chat_get_ai_failure_diagnostics', {
			input: { limit: 5 },
		});
	});

	it('maps action event calls to native chat domain commands', async () => {
		const input = {
			id: 'event-1',
			sessionId: 'session-1',
			messageId: 'message-1',
			eventKind: 'pet-action-suggested' as const,
			actionToken: 'expression-happy',
			emotion: 'happy',
			status: 'suggested' as const,
			createdAt: '2026-05-25T01:04:00.000Z',
		};
		invokeMock.mockResolvedValueOnce(input);
		invokeMock.mockResolvedValueOnce([]);
		const store = createConversationTauriSqliteStore(createConversationTauriSqliteDriver());

		await expect(store.appendActionEvent(input)).resolves.toEqual(expect.objectContaining({ id: 'event-1' }));
		await expect(store.listActionEvents({ sessionId: 'session-1' })).resolves.toEqual([]);
		expect(invokeMock).toHaveBeenNthCalledWith(1, 'chat_append_action_event', { input });
		expect(invokeMock).toHaveBeenNthCalledWith(2, 'chat_list_action_events', {
			input: { sessionId: 'session-1' },
		});
	});

	it('retires the window history writes without invoking a retired command', async () => {
		const store = createConversationTauriSqliteStore(createConversationTauriSqliteDriver());
		const message: AppendMessageInput = { sessionId: 'session-1', role: 'user', content: '旧路径写入' };

		await expect(store.appendMessage(message)).rejects.toThrow('window-history-write-retired: appendMessage');
		await expect(store.updateMessageContent({ sessionId: 'session-1', messageId: 'message-1', content: '改写' }))
			.rejects.toThrow('window-history-write-retired: updateMessageContent');
		const guard = { expectedHistoryRevision: 0, expectedMessageIds: ['message-1'] };
		await expect(store.replaceTail({ ...guard, sessionId: 'session-1', fromMessageId: 'message-1' }))
			.rejects.toThrow('window-history-write-retired: replaceTail');
		await expect(store.forkSession({ ...guard, sessionId: 'session-1', messageId: 'message-1' }))
			.rejects.toThrow('window-history-write-retired: forkSession');
		expect(invokeMock).not.toHaveBeenCalled();
	});

	it('maps chat attachment file operations to native chat attachment commands', async () => {
		invokeMock.mockResolvedValueOnce({
			storageRef: 'chat/attachments/session-1/attachment-1.png',
			filePath: '/Users/example/Library/Application Support/z-pet/chat/attachments/session-1/attachment-1.png',
		});
		invokeMock.mockResolvedValueOnce(
			'/Users/example/Library/Application Support/z-pet/chat/attachments/session-1/attachment-1.png',
		);
		invokeMock.mockResolvedValueOnce(undefined);
		const driver = createTauriChatAttachmentStorageDriver();

		await expect(driver.writeImageAttachment({
			sessionId: 'session-1',
			attachmentId: 'attachment-1',
			mediaType: 'image/png',
			dataUrl: 'data:image/png;base64,AAAA',
		})).resolves.toEqual(expect.objectContaining({
			storageRef: 'chat/attachments/session-1/attachment-1.png',
			filePath: '/Users/example/Library/Application Support/z-pet/chat/attachments/session-1/attachment-1.png',
			src: expect.stringContaining('asset://'),
		}));
		await expect(driver.resolveAttachmentSrc('chat/attachments/session-1/attachment-1.png')).resolves.toEqual(expect.stringContaining('asset://'));
		await expect(driver.deleteSessionAttachments('session-1')).resolves.toBeUndefined();

		expect(invokeMock).toHaveBeenNthCalledWith(1, 'chat_write_image_attachment_file', {
			input: {
				sessionId: 'session-1',
				attachmentId: 'attachment-1',
				mediaType: 'image/png',
				dataUrl: 'data:image/png;base64,AAAA',
			},
		});
		expect(invokeMock).toHaveBeenNthCalledWith(2, 'chat_resolve_attachment_file_path', {
			storageRef: 'chat/attachments/session-1/attachment-1.png',
		});
		expect(invokeMock).toHaveBeenNthCalledWith(3, 'chat_delete_session_attachment_files', {
			sessionId: 'session-1',
		});
	});
});

function createContractInvoke(): ConversationTauriSqliteInvoke {
	const memoryStore = createMemoryConversationStore();

	return async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
		const input = args?.input;

		switch (command) {
			case 'initialize_chat_database':
				return {
					path: '/Users/example/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
					schemaVersion: 8,
				} as T;
			case 'chat_list_sessions':
				return await memoryStore.listSessions(input as ListSessionsInput) as T;
			case 'chat_get_session':
				return await memoryStore.getSession(input as GetSessionInput) as T;
			case 'chat_create_session':
				return await memoryStore.createSession(input as CreateSessionInput) as T;
			case 'chat_set_session_model':
				await memoryStore.setSessionModel(input as SetSessionModelInput);
				return undefined as T;
			case 'chat_rename_session':
				await memoryStore.renameSession(input as RenameSessionInput);
				return undefined as T;
			case 'chat_update_session_title':
				return await memoryStore.updateSessionTitle(input as UpdateSessionTitleInput) as T;
			case 'chat_delete_session':
				await memoryStore.deleteSession(input as DeleteSessionInput);
				return undefined as T;
			case 'chat_set_current_message':
				await memoryStore.setCurrentMessage(input as SetCurrentMessageInput);
				return undefined as T;
			case 'chat_get_active_session_id':
				return await memoryStore.getActiveSessionId() as T;
			case 'chat_set_active_session':
				await memoryStore.setActiveSession(input as ActiveSessionInput);
				return undefined as T;
			case 'chat_search_messages':
				return await memoryStore.searchMessages(input as SearchMessagesInput) as T;
			case 'chat_get_ai_failure_diagnostics':
				return await memoryStore.getAiFailureDiagnostics(input as GetAiFailureDiagnosticsInput) as T;
			case 'chat_append_action_event':
				return await memoryStore.appendActionEvent(input as AppendActionEventInput) as T;
			case 'chat_list_action_events':
				return await memoryStore.listActionEvents(input as ListActionEventsInput) as T;
			default:
				throw new Error(`Unexpected command: ${command}`);
		}
	};
}

runConversationStoreContractTests('tauri sqlite conversation store adapter', () =>
	createConversationTauriSqliteStore(createConversationTauriSqliteDriver(createContractInvoke())), { messageWrites: false });
