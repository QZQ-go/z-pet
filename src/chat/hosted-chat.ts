import type { AssistantApproval, AssistantHostRequest } from '../assistant/assistant-client';
import type { AiChatMessagePart, AiTextStreamPetActionSuggestion } from '../ai/ai-gateway';
import { createTauriTextChatCommandArgs, readModelTokenLimit } from '../ai/ai-tauri-text-chat-runner';
import { resolveAiModelSelection } from '../ai/ai-settings-store';
import { listenAuthenticatedChatEvent } from '../shell/pet-chat-event-relay';
import { invokeTauriCommand } from '../shell/tauri-command-policy';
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

type ActiveHostedTurnState = 'accepted' | 'running' | 'awaiting-approval' | 'stopping' | 'stop-failed';
export type HostedTurnState = ActiveHostedTurnState | 'succeeded' | 'cancelled' | 'failed' | 'interrupted';

export interface HostedTurn {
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
	origin?: 'pet-chat' | 'pet-quick-input' | null;
	liveReply?: string | null;
	reply?: string | null;
	completedVersion?: number | null;
	completedAtMs?: number | null;
	desktopVisibleAtCompletion?: boolean;
	approvalId?: string | null;
	approval?: AssistantApproval | null;
	hostRequestId?: string | null;
	hostRequest?: AssistantHostRequest | null;
	worked?: boolean;
	reaction?: AiTextStreamPetActionSuggestion | null;
	reactionVersion?: number | null;
}

export function isHostedTurnActive(turn: HostedTurn | undefined): turn is HostedTurn & { state: ActiveHostedTurnState } {
	return turn?.state === 'accepted' || turn?.state === 'running' || turn?.state === 'awaiting-approval'
		|| turn?.state === 'stopping' || turn?.state === 'stop-failed';
}

export interface HostedChatSnapshot {
	revision: number;
	suiteId: string;
	turns: HostedTurn[];
}

export interface HostedChatSubmission {
	suiteId: string;
	conversationId: string;
	submissionId: string;
	message?: string;
	retryAttemptId?: string;
	editsMessageId?: string;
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
	| 'credentialRef' | 'credentialPolicy' | 'servicePresetId'>;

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

export async function prepareHostedChatTurn(
	input: CreateDefaultPetChatAiResponderInput,
	responderInput: PetChatResponderInput & { conversationId: string; messageId: string },
	messageText?: string,
): Promise<HostedChatTurnRequest> {
	const settings = input.aiSettings ?? resolveAiModelSelection(input.aiSettingsStore);
	if (!settings || !settings.models?.some((model) => model.enabled && model.id === (input.modelId ?? settings.modelId))) {
		throw new Error('AI connection or model is not configured');
	}
	const turn = await resolvePetChatAiTurnInput(input, structuredClone(settings));
	const assembled = createPetChatAiTurnAssembler(turn)(responderInput, 'pi');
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
		route: { providerId, modelId, apiFormat, baseUrl, credentialRef, credentialPolicy, servicePresetId },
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
	list(suiteId: string, conversationId?: string): Promise<HostedChatSnapshot>;
	subscribe(suiteId: string, receive: (snapshot: HostedChatSnapshot) => void, onError?: (error: unknown) => void): () => void;
	submit(input: HostedChatSubmission, request: HostedChatTurnRequest): Promise<{
		status: 'accepted' | 'replay' | 'busy';
		turn: HostedTurn;
	}>;
	stop(target: HostedTurnTarget): Promise<void>;
	delete(suiteId: string, conversationId: string, confirmedAttemptId?: string): Promise<void>;
	resolveApproval(target: HostedTurnTarget, taskId: string, approvalId: string, allow: boolean): Promise<void>;
}

export function createHostedChatClient(
	invoke = invokeTauriCommand,
	listen = listenAuthenticatedChatEvent,
	reconcileIntervalMs = RECONCILE_INTERVAL_MS,
): HostedChatClient {
	const list: HostedChatClient['list'] = async (suiteId, conversationId) => {
		const { version, turns } = await invoke<{ version: number; turns: HostedTurn[] }>('chat_turn_list', { suiteId, conversationId });
		return { revision: version, suiteId, turns };
	};
	return {
		list,
		subscribe(suiteId, receive, onError) {
			let disposed = false;
			let reading = false;
			let revision = -1;
			let signalledRevision = -1;
			let unlisten: (() => void) | undefined;
			let timer: ReturnType<typeof setInterval> | undefined;
			async function refresh(): Promise<void> {
				if (reading || disposed) return;
				reading = true;
				const requestedRevision = signalledRevision;
				try {
					const snapshot = await list(suiteId);
					if (disposed || snapshot.revision <= revision) return;
					revision = snapshot.revision;
					receive(snapshot);
				} catch (error) {
					if (!disposed) onError?.(error);
				} finally {
					reading = false;
					if (signalledRevision > Math.max(revision, requestedRevision)) void refresh();
				}
			}
			void (async () => {
				try {
					const stopListening = await listen(HOSTED_TURNS_CHANGED_EVENT, ({ payload }) => {
						const hint = payload as { suiteId?: string; version?: number } | null;
						if (hint?.suiteId !== suiteId || typeof hint.version !== 'number'
							|| hint.version <= Math.max(revision, signalledRevision)) return;
						signalledRevision = hint.version;
						void refresh();
					});
					if (disposed) { stopListening(); return; }
					unlisten = stopListening;
				} catch (error) {
					if (!disposed) onError?.(error);
				}
				if (disposed) return;
				timer = setInterval(() => { void refresh(); }, reconcileIntervalMs);
				await refresh();
			})();
			return () => {
				disposed = true;
				clearInterval(timer);
				unlisten?.();
			};
		},
		submit: (input, request) => invoke('chat_turn_submit', { input, ...request }),
		stop: (target) => invoke('chat_turn_stop', { target }),
		delete: (suiteId, conversationId, confirmedAttemptId) => invoke('chat_turn_delete', { suiteId, conversationId, confirmedAttemptId }),
		resolveApproval: (target, taskId, approvalId, allow) => invoke('chat_turn_resolve_approval', { target, taskId, approvalId, allow }),
	};
}

export async function getHostedChatClient(): Promise<HostedChatClient | null> {
	if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return null;
	return await invokeTauriCommand<boolean>('chat_turn_enabled') ? createHostedChatClient() : null;
}
