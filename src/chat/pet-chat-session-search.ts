import type { ConversationStore, MessageSearchResult } from './conversation-store';
import {
	getSessionSearchText,
	normalizeSessionSearch,
	type PetChatSession,
	type PetChatSessionSearchStatus,
} from './pet-chat-session-state';

export interface PetChatSessionSearchController {
	readonly query: string;
	readonly isOpen: boolean;
	readonly status: PetChatSessionSearchStatus;
	readonly results: readonly MessageSearchResult[];
	open(): void;
	close(options?: ClosePetChatSessionSearchOptions): void;
	commitQuery(query: string, options?: CommitPetChatSessionSearchOptions): void;
	getOrderedSessions(input: GetSessionSearchOrderedSessionsInput): PetChatSession[];
	getPreview(session: PetChatSession): string | undefined;
	getSummary(): string | undefined;
}

export interface CreatePetChatSessionSearchControllerOptions {
	conversationStore?: ConversationStore;
	/** Resolves the current suite; when defined, message search stays scoped to that suite's sessions. */
	getSuiteId?: () => string | undefined;
	onResultsChanged: () => void;
}

export interface ClosePetChatSessionSearchOptions {
	clearQuery?: boolean;
}

export interface CommitPetChatSessionSearchOptions {
	suppressSearch?: boolean;
}

export interface GetSessionSearchOrderedSessionsInput {
	orderedSessions: readonly PetChatSession[];
	activeSessionId: string;
}

export function createPetChatSessionSearchController({
	conversationStore,
	getSuiteId,
	onResultsChanged,
}: CreatePetChatSessionSearchControllerOptions): PetChatSessionSearchController {
	let query = '';
	let isOpen = false;
	let status: PetChatSessionSearchStatus = 'idle';
	let requestId = 0;
	let results: MessageSearchResult[] = [];

	function queueSearch(): void {
		const normalizedQuery = normalizeSessionSearch(query);
		requestId += 1;
		const currentRequestId = requestId;
		results = [];

		if (!conversationStore || !normalizedQuery) {
			status = 'idle';
			return;
		}

		status = 'loading';
		const suiteId = getSuiteId?.()?.trim() || undefined;
		void conversationStore.searchMessages({ query: normalizedQuery, limit: 40, ...(suiteId ? { suiteId } : {}) }).then((nextResults) => {
			if (currentRequestId !== requestId) {
				return;
			}

			results = nextResults;
			status = 'ready';
			onResultsChanged();
		}).catch(() => {
			if (currentRequestId !== requestId) {
				return;
			}

			results = [];
			status = 'failed';
			onResultsChanged();
		});
	}

	return {
		get query() {
			return query;
		},

		get isOpen() {
			return isOpen;
		},

		get status() {
			return status;
		},

		get results() {
			return results;
		},

		open() {
			isOpen = true;
		},

		close(options = {}) {
			isOpen = false;
			if (options.clearQuery) {
				query = '';
				requestId += 1;
				status = 'idle';
				results = [];
			}
		},

		commitQuery(nextQuery, options = {}) {
			query = nextQuery;
			isOpen = true;
			if (!options.suppressSearch) {
				queueSearch();
			}
		},

		getOrderedSessions({
			orderedSessions,
			activeSessionId,
		}) {
			const normalizedQuery = normalizeSessionSearch(query);

			if (!normalizedQuery) {
				return [...orderedSessions];
			}

			const matchedSessionIds = new Set(
				results
					.filter((result) => result.message.content.toLocaleLowerCase().includes(normalizedQuery))
					.map((result) => result.sessionId),
			);

			return orderedSessions.filter((session) => (
				getSessionSearchText(session, activeSessionId).includes(normalizedQuery)
				|| matchedSessionIds.has(session.id)
			));
		},

		getPreview(session) {
			const normalizedQuery = normalizeSessionSearch(query);
			if (!normalizedQuery) {
				return undefined;
			}

			const searchResult = results.find((result) => (
				result.sessionId === session.id
				&& result.message.content.toLocaleLowerCase().includes(normalizedQuery)
			));

			return searchResult?.message.content;
		},

		getSummary() {
			const normalizedQuery = normalizeSessionSearch(query);
			if (!normalizedQuery || !conversationStore) {
				return undefined;
			}

			if (status === 'loading') {
				return '正在搜索本机消息…';
			}
			if (status === 'failed') {
				return '消息搜索暂不可用，已显示当前加载的会话匹配';
			}

			return results.length > 0
				? `命中 ${results.length} 条消息`
				: '没有更多消息命中';
		},
	};
}
