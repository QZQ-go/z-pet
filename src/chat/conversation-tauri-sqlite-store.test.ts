import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryConversationStore } from './conversation-memory-store';
import { runConversationStoreContractTests } from './conversation-store.contract.test';
import type {
	ActiveSessionInput,
	AppendMessageInput,
	CreateSessionInput,
	DeleteSessionInput,
	GetSessionInput,
	ListSessionsInput,
	RenameSessionInput,
	SearchMessagesInput,
	SetCurrentMessageInput,
	UpdateMessageContentInput,
} from './conversation-store';
import type { ConversationTauriSqliteInvoke } from './conversation-tauri-sqlite-store';

const { invokeMock } = vi.hoisted(() => ({
	invokeMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
	invoke: invokeMock,
}));

import {
	createConversationTauriSqliteDriver,
	createConversationTauriSqliteStore,
} from './conversation-tauri-sqlite-store';

describe('conversation-tauri-sqlite-store', () => {
	beforeEach(() => {
		vi.resetAllMocks();
	});

	it('initializes the native chat database through the Tauri command', async () => {
		invokeMock.mockResolvedValue({
			path: '/Users/qzq/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
			schemaVersion: 1,
		});

		const driver = createConversationTauriSqliteDriver();

		await expect(driver.initialize()).resolves.toEqual({
			path: '/Users/qzq/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
			schemaVersion: 1,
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
});

function createContractInvoke(): ConversationTauriSqliteInvoke {
	const memoryStore = createMemoryConversationStore();

	return async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
		const input = args?.input;

		switch (command) {
			case 'initialize_chat_database':
				return {
					path: '/Users/qzq/Library/Application Support/com.qzq.zpet/chat/chat.sqlite',
					schemaVersion: 1,
				} as T;
			case 'chat_get_local_storage_v1_imported_at':
				return undefined as T;
			case 'chat_mark_local_storage_v1_imported':
				return '2026-05-25T01:00:00.000Z' as T;
			case 'chat_list_sessions':
				return await memoryStore.listSessions(input as ListSessionsInput) as T;
			case 'chat_get_session':
				return await memoryStore.getSession(input as GetSessionInput) as T;
			case 'chat_create_session':
				return await memoryStore.createSession(input as CreateSessionInput) as T;
			case 'chat_rename_session':
				await memoryStore.renameSession(input as RenameSessionInput);
				return undefined as T;
			case 'chat_delete_session':
				await memoryStore.deleteSession(input as DeleteSessionInput);
				return undefined as T;
			case 'chat_append_message':
				return await memoryStore.appendMessage(input as AppendMessageInput) as T;
			case 'chat_update_message_content':
				return await memoryStore.updateMessageContent(input as UpdateMessageContentInput) as T;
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
			default:
				throw new Error(`Unexpected command: ${command}`);
		}
	};
}

runConversationStoreContractTests('tauri sqlite conversation store adapter', () =>
	createConversationTauriSqliteStore(createConversationTauriSqliteDriver(createContractInvoke())));
