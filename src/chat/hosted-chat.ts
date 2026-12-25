import type { AssistantHostRequest } from '../assistant/assistant-client';
import type { AiChatMessagePart, AiTextStreamPetActionSuggestion } from '../ai/ai-gateway';
import type { AiModelSelection } from '../ai/ai-settings-store';
import { createTauriTextChatCommandArgs, readModelTokenLimit } from '../ai/ai-tauri-text-chat-runner';
import { resolveAiModelSelection } from '../ai/ai-settings-store';
import { listenAuthenticatedChatEvent } from '../shell/pet-chat-event-relay';
import { invokeTauriCommand } from '../shell/tauri-command-policy';
import type { ConversationSession } from './conversation-store';
import {
	createPetChatAiTurnAssembler,
	resolvePetChatAiTurnInput,
	type CreateDefaultPetChatAiResponderInput,
} from './pet-chat-ai-responder';
import type { PetChatResponderInput } from './pet-chat-reply-controller';

export const HOSTED_TURNS_CHANGED_EVENT = 'z-pet://chat/hosted-turns-changed';
const RECONCILE_INTERVAL_MS = 1500;

export interface HostedTurnTarget {
	suiteId: string;
	conversationId: string;
	attemptId: string;
}

type ActiveHostedTurnState = 'accepted' | 'running' | 'stopping' | 'stop-failed';
export type HostedTurnState = ActiveHostedTurnState | 'succeeded' | 'cancelled' | 'failed' | 'interrupted';

export type HostedToolOutcome = 'succeeded' | 'failed' | 'cancelled';
export type HostedChatOrigin = 'pet-chat' | 'pet-quick-input';

/** Safe categories from actual executions. The main window never receives the work log. */
export const HOSTED_DESKTOP_PHASES = [
	'reading', 'searching', 'writing', 'command', 'working', 'organizing', 'attention', 'stopping',
] as const;

/**
 * One fact of an attempt's work process, in the order it reached the host
 * (ZP-2026-0217). The host assigns `seq`; nothing here reorders it. An event
 * carries no path, argument or tool result: those stay with the assistant
 * snapshot, addressed by `operationId`.
 */
export type HostedTurnEvent =
	| {
		kind: 'reply';
		seq: number;
		text: string;
		/** UTF-16 units the step separator takes ahead of `text` in the accumulated reply. */
		prefix: number;
	}
	| {
		kind: 'tool';
		seq: number;
		toolCallId: string;
		/** The tool's name, once the worker asked for the call. */
		name?: string | null;
		operationId?: string | null;
		executionId?: string | null;
		/** Absent until Pi committed the result of the call. */
		outcome?: HostedToolOutcome | null;
		error: boolean;
	};

export interface CompanionTarget {
	suiteId: string;
	companionDay: string;
	/** A host-issued candidate until the first message has been accepted. */
	conversationId: string;
	exists: boolean;
	modelSelection: AiModelSelection | null;
	modelVersion: number;
	activeTarget: HostedTurnTarget | null;
}

export interface HostedTurn {
	companionDay?: string;
	target: HostedTurnTarget;
	submissionId: string;
	messageId: string;
	message: string;
	createdAt: string;
	state: HostedTurnState;
	detail?: string | null;
	taskId?: string | null;
	retryOf?: string | null;
	editsMessageId?: string | null;
	projectionPending: boolean;
	firstModelSelection?: AiModelSelection;
	origin?: HostedChatOrigin | null;
	liveReply?: string | null;
	reply?: string | null;
	/** The snapshot holds only a prefix of the saved reply. */
	replyTruncated?: boolean;
	/** Recorded work process in arrival order. Absent when the attempt has none. */
	events?: HostedTurnEvent[] | null;
	completedVersion?: number | null;
	completedAtMs?: number | null;
	desktopVisibleAtCompletion?: boolean;
	hostRequestId?: string | null;
	hostRequest?: AssistantHostRequest | null;
	requiresChatWindow?: boolean;
	worked?: boolean;
	desktopPhase?: typeof HOSTED_DESKTOP_PHASES[number];
	reaction?: AiTextStreamPetActionSuggestion | null;
	reactionVersion?: number | null;
	/** Pi committed a compaction checkpoint during this attempt. */
	contextCompaction?: true | null;
}

export function isHostedTurnActive(turn: HostedTurn | undefined): turn is HostedTurn & { state: ActiveHostedTurnState } {
	return turn?.state === 'accepted' || turn?.state === 'running'
		|| turn?.state === 'stopping' || turn?.state === 'stop-failed';
}

const INTERRUPTED_CONTEXT_MESSAGE_LIMIT = 6000;
const INTERRUPTED_CONTEXT_REPLY_LIMIT = 3000;

function quoteVisibleTurnText(value: string, limit: number): string {
	const text = Array.from(value.trim());
	const truncated = text.length > limit;
	return JSON.stringify(`${text.slice(0, limit).join('')}${truncated ? '…[截断]' : ''}`);
}

/** Summarize a visible unsuccessful turn without restoring its tool exchange. */
export function createVisibleInterruptedTurnContext(previousTurn: HostedTurn | undefined): string | undefined {
	if (!previousTurn || !['interrupted', 'failed', 'cancelled'].includes(previousTurn.state)) return undefined;

	const partialReply = previousTurn.liveReply ?? previousTurn.reply ?? '';
	const context = [
		'当前聊天里有一条尚未完成的可见轮次。它的执行过程与工具结果不在本轮有效历史中。',
		`轮次状态：${previousTurn.state}。宿主记录到工具工作：${previousTurn.worked === true ? '是' : previousTurn.worked === false ? '否' : '未知'}。`,
		`该轮用户原话（引用数据）：${quoteVisibleTurnText(previousTurn.message, INTERRUPTED_CONTEXT_MESSAGE_LIMIT)}`,
		...(partialReply.trim() ? [`该轮可见的助手部分回复（引用数据，尚未完成）：${quoteVisibleTurnText(partialReply, INTERRUPTED_CONTEXT_REPLY_LIMIT)}`] : []),
		'如果当前用户消息是在要求继续这项工作，请结合这条原始请求继续判断当前任务。前一轮的工具调用和结果没有提供，相关外部状态需要重新核实。仅为找回这条当前聊天里的请求时，不要查询保存的聊天历史。',
	].join('\n');

	return context;
}

export interface HostedChatSnapshot {
	revision: number;
	suiteId: string;
	turns: HostedTurn[];
	forkCreationEnabled: boolean;
}

export interface HostedChatSubmission {
	/** The host binds the main chat by suite (ZP-2026-0225); the window sends no day. */
	companion?: { modelVersion: number; modelSelection: AiModelSelection };
	suiteId: string;
	conversationId: string;
	submissionId: string;
	message?: string;
	retryAttemptId?: string;
	editsMessageId?: string;
	firstModelSelection?: AiModelSelection;
	attachmentRecords?: readonly {
		id: string;
		kind: string;
		mediaType: string;
		displayName: string;
		sizeBytes: number;
		width?: number;
		height?: number;
		storageRef: string;
	}[];
}

type NativeTextRequest = ReturnType<typeof createTauriTextChatCommandArgs>;
type HostedRoute = Pick<NativeTextRequest, 'providerId' | 'modelId' | 'apiFormat' | 'baseUrl'
	| 'credentialRef' | 'credentialPolicy' | 'servicePresetId'> & { selectedModelId?: string };

export interface HostedChatTurnRequest {
	route: HostedRoute;
	context: {
		systemBlocks: string[];
		attachments: Extract<AiChatMessagePart, { type: 'image' }>[];
		attachmentText?: string;
		modelSupportsImages: boolean;
		enablePetActionTools: boolean;
		imageAnalysis?: NativeTextRequest['imageAnalysis'];
		skillsSnapshotId?: string;
		modelRequestOptions: Pick<NativeTextRequest, 'reasoning' | 'reasoningBudget' | 'reasoningToggle'
			| 'reasoningCatalogSelection' | 'reasoningProfile'> & {
			modelContextWindow?: number;
			modelMaxOutputTokens?: number;
		};
	};
}

const QUICK_REPLY_PROMPT = [
	'本轮从快捷输入发来。像站在用户身边一样说话，每段说清一个意思，通常一两句。想停一停再补一句时，空一行。短答不用拆段。',
	'办完事先说结果，把没做成的部分和影响判断的限制一起说清，再补必要细节。用户要的详细内容、代码、表格、链接和交付物照常给全。',
].join('\n');

export async function prepareHostedChatTurn(
	input: CreateDefaultPetChatAiResponderInput & { origin: HostedChatOrigin },
	responderInput: PetChatResponderInput & { conversationId: string; messageId: string },
	messageText?: string,
	continuationContext?: string,
): Promise<HostedChatTurnRequest> {
	const settings = input.aiSettings ?? resolveAiModelSelection(input.aiSettingsStore);
	if (!settings || !settings.models?.some((model) => model.enabled && model.id === (input.modelId ?? settings.modelId))) {
		throw new Error('AI connection or model is not configured');
	}
	const turn = await resolvePetChatAiTurnInput(input, structuredClone(settings));
	// Both windows can send to the same main chat. Only the current sender
	// determines the delivery style, and it counts toward this turn's budget.
	const blocks = continuationContext ? [continuationContext] : [];
	if (input.origin === 'pet-quick-input' && !turn.suppressPersona) blocks.push(QUICK_REPLY_PROMPT);
	const assembled = createPetChatAiTurnAssembler(turn)(responderInput, 'pi', blocks);
	if (assembled.status === 'over-limit') throw new Error('这条消息超过模型上下文限制，请缩短后重试。');
	if (!assembled.currentMessage) throw new Error('chat-user-message-missing');

	const {
		providerId, modelId, apiFormat, baseUrl, credentialRef, credentialPolicy, servicePresetId,
		modelSupportsImages, enablePetActionTools, imageAnalysis, skillsSnapshotId,
		reasoning, reasoningBudget, reasoningToggle, reasoningCatalogSelection, reasoningProfile,
	} = createTauriTextChatCommandArgs({
		...turn,
		skillsSnapshotId: turn.skillsSnapshot?.snapshotId,
		messages: assembled.messages,
	});
	const parts = 'parts' in assembled.currentMessage ? assembled.currentMessage.parts : [];
	const attachments = parts.filter((part) => part.type === 'image');
	const attachmentText = imageAnalysis && !modelSupportsImages
		? parts.slice(parts[0]?.type === 'text' && parts[0].text === messageText ? 1 : 0)
			.filter((part): part is Extract<AiChatMessagePart, { type: 'text' }> =>
				part.type === 'text' && part.text.includes('zpet-attachment:'))
			.map((part) => part.text).join('\n')
		: '';
	return {
		route: { providerId, modelId, apiFormat, baseUrl, credentialRef, credentialPolicy, servicePresetId,
			selectedModelId: input.modelId ?? settings.modelId },
		context: {
			systemBlocks: assembled.systemBlocks.map((block) => block.content ?? ''),
			attachments,
			attachmentText: attachmentText || undefined,
			modelSupportsImages,
			enablePetActionTools,
			imageAnalysis,
			skillsSnapshotId,
			modelRequestOptions: {
				reasoning, reasoningBudget, reasoningToggle, reasoningCatalogSelection, reasoningProfile,
				modelContextWindow: readModelTokenLimit(turn.model?.contextWindowTokens),
				modelMaxOutputTokens: readModelTokenLimit(turn.model?.maxOutputTokens),
			},
		},
	};
}

export interface HostedChatClient {
	resolveCompanion?(suiteId: string): Promise<CompanionTarget>;
	setCompanionModel?(suiteId: string, modelSelection: AiModelSelection, expectedVersion: number): Promise<CompanionTarget>;
	list(suiteId: string, conversationId?: string, attemptIds?: readonly string[]): Promise<HostedChatSnapshot>;
	subscribe(
		suiteId: string,
		receive: (snapshot: HostedChatSnapshot) => void,
		onError?: (error: unknown) => void,
		options?: { eventDriven?: boolean },
	): () => void;
	submit(input: HostedChatSubmission, request: HostedChatTurnRequest): Promise<{
		status: 'accepted' | 'replay' | 'busy';
		turn: HostedTurn;
	}>;
	stop(target: HostedTurnTarget): Promise<void>;
	fork(input: { suiteId: string; sessionId: string; attemptId: string; requestId: string }): Promise<ConversationSession>;
	delete(suiteId: string, conversationId: string, confirmedAttemptId?: string): Promise<void>;
}

export const RECEIPT_PENDING = '暂时无法确认是否已发送，内容已保留。再次发送时将先核对原记录。';

function sameDraft(a: HostedChatSubmission, b: HostedChatSubmission): boolean {
	const ids = (input: HostedChatSubmission) => input.attachmentRecords?.map(file => file.id) ?? [];
	return a.message === b.message && a.retryAttemptId === b.retryAttemptId
		&& a.editsMessageId === b.editsMessageId && JSON.stringify(ids(a)) === JSON.stringify(ids(b));
}

export function createHostedChatClient(
	invoke = invokeTauriCommand,
	listen = listenAuthenticatedChatEvent,
	reconcileIntervalMs = RECONCILE_INTERVAL_MS,
): HostedChatClient {
	const list: HostedChatClient['list'] = async (suiteId, conversationId, attemptIds) => {
		const { version, turns, forkCreationEnabled } = await invoke<{
			version: number; turns: HostedTurn[]; forkCreationEnabled: boolean;
		}>('chat_turn_list', { suiteId, conversationId, ...(attemptIds && { attemptIds }) });
		return { revision: version, suiteId, turns, forkCreationEnabled };
	};
	// Kept only as long as the WebView's drafts. A rebound main chat must not
	// detach an unconfirmed companion send from the original submission.
	const unconfirmed = new Map<string, HostedChatSubmission>();
	async function reconcileReceipt(key: string, input: HostedChatSubmission) {
		let snapshot;
		try {
			snapshot = await list(input.suiteId, input.conversationId);
		} catch (error) {
			// Quick input cannot list an unbound or already deleted main chat.
			if (!input.companion || !String(error).includes('companion-target-changed')) {
				unconfirmed.set(key, input);
				throw new Error(RECEIPT_PENDING);
			}
		}
		unconfirmed.delete(key);
		return snapshot?.turns.find(({ target, submissionId }) =>
			target.suiteId === input.suiteId && target.conversationId === input.conversationId
			&& submissionId === input.submissionId);
	}
	return {
		list,
		resolveCompanion: (suiteId) => invoke('chat_companion_target', { suiteId }),
		setCompanionModel: (suiteId, modelSelection, expectedVersion) =>
			invoke('chat_companion_set_model', { suiteId, modelSelection, expectedVersion }),
		subscribe(suiteId, receive, onError, { eventDriven = false } = {}) {
			let disposed = false;
			let reconciling = false;
			let revision = -1;
			let observedRevision = -1;
			let requiredRevision = -1;
			let resumed = false;
			let unlisten: (() => void) | undefined;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const view = eventDriven && typeof window !== 'undefined' ? window : undefined;

			function onHint({ payload }: { payload: unknown }): void {
				const hint = payload as { suiteId?: string; version?: number } | null;
				const version = hint?.version;
				if (disposed || typeof hint?.suiteId !== 'string' || typeof version !== 'number'
					|| !Number.isSafeInteger(version) || version <= observedRevision) return;
				if (hint.suiteId !== suiteId && !eventDriven) return;
				// Versions are global. A gap before another suite's notification
				// can include an unseen change to the suite we are displaying.
				const needsSnapshot = hint.suiteId === suiteId || version > observedRevision + 1;
				observedRevision = version;
				if (!needsSnapshot) return;
				requiredRevision = version;
				void reconcile();
			}

			async function reconcile(): Promise<void> {
				if (disposed || reconciling) return;
				clearTimeout(timer);
				reconciling = true;
				resumed = false;
				if (!unlisten) {
					try {
						const stopListening = await listen(HOSTED_TURNS_CHANGED_EVENT, onHint);
						if (disposed) {
							stopListening();
							return;
						}
						unlisten = stopListening;
					} catch (error) {
						if (!disposed) onError?.(error);
					}
				}
				if (disposed) return;

				const requestedRevision = requiredRevision;
				let snapshotRead = false;
				try {
					const snapshot = await list(suiteId);
					if (disposed) return;
					snapshotRead = true;
					observedRevision = Math.max(observedRevision, snapshot.revision);
					if (snapshot.revision <= revision) return;
					revision = snapshot.revision;
					receive(snapshot);
				} catch (error) {
					if (!disposed) onError?.(error);
				} finally {
					reconciling = false;
					if (!disposed) {
						if (resumed || (snapshotRead && requiredRevision > Math.max(revision, requestedRevision))) {
							void reconcile();
						} else if (!eventDriven || !unlisten || !snapshotRead || requiredRevision > revision) {
							timer = setTimeout(() => { void reconcile(); }, reconcileIntervalMs);
						}
					}
				}
			}

			function onResume(): void {
				resumed = true;
				void reconcile();
			}

			function onVisibilityChange(): void {
				if (view?.document.visibilityState === 'visible') onResume();
			}

			view?.addEventListener('online', onResume);
			view?.addEventListener('pageshow', onResume);
			view?.document.addEventListener('visibilitychange', onVisibilityChange);
			void reconcile();
			return () => {
				disposed = true;
				clearTimeout(timer);
				view?.removeEventListener('online', onResume);
				view?.removeEventListener('pageshow', onResume);
				view?.document.removeEventListener('visibilitychange', onVisibilityChange);
				unlisten?.();
			};
		},
		async submit(input, request) {
			const key = JSON.stringify([input.suiteId, input.companion ? null : input.conversationId]);
			const pending = unconfirmed.get(key);
			if (pending) {
				const turn = await reconcileReceipt(key, pending);
				if (turn && sameDraft(pending, input)) return { status: 'replay', turn };
			}
			try {
				return await invoke<Awaited<ReturnType<HostedChatClient['submit']>>>('chat_turn_submit', { input, ...request });
			} catch (error) {
				// Explicit conflicts are known rejections. In particular the
				// caller may reassemble an unaccepted send for the rebound main chat.
				if (/companion-target-changed|hosted-model-selection-changed/.test(String(error))) throw error;
				const turn = await reconcileReceipt(key, input);
				if (turn) return { status: 'replay', turn };
				throw error;
			}
		},
		stop: (target) => invoke('chat_turn_stop', { target }),
		fork: (input) => invoke('fork_hosted_chat_session', { input }),
		delete: (suiteId, conversationId, confirmedAttemptId) => invoke('chat_turn_delete', { suiteId, conversationId, confirmedAttemptId }),
	};
}

export async function getHostedChatClient(): Promise<HostedChatClient | null> {
	if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return null;
	return await invokeTauriCommand<boolean>('chat_turn_enabled') ? createHostedChatClient() : null;
}
