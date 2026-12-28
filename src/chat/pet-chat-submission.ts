import type { AiModelSelection, AiSettingsConfiguration } from '../ai/ai-settings-store';
import type { ChatAttachmentStorageDriver } from './chat-attachment-storage';
import { companionSubmission, resolveCompanionForSend } from './companion-chat';
import { createVisibleInterruptedTurnContext, RECEIPT_PENDING, type CompanionTarget, type HostedChatClient, type HostedTurn } from './hosted-chat';
import { createAiMessage } from './pet-chat-ai-message-projection';
import { createMessageAttachmentsFromDrafts } from './pet-chat-attachment-flow';
import type { PetChatDraftState, PetChatDraftStateStore } from './pet-chat-draft-state';
import type { ChatOperationIdentity } from './pet-chat-history-navigation';
import type { PetChatPersistenceController } from './pet-chat-persistence-controller';
import type { createPetChatReadiness } from './pet-chat-readiness';
import type { PetChatResponderTurnContext } from './pet-chat-reply-controller';
import { getCurrentMessageId, markSessionMessageAppended, type PetChatMessage, type PetChatSession } from './pet-chat-session-state';

const IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE = '当前模型还不能看图，图片会保留在草稿里；换成支持视觉的模型或配置图像理解模型后再发送。';
const IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE = '图片保存失败，草稿还在；请稍后再试一次。';

interface PetChatSubmissionOptions {
  root: HTMLElement;
  hostedChat: HostedChatClient | undefined;
  usesHostedChat: boolean;
  hasConversationStore: boolean;
  attachmentStorage: ChatAttachmentStorageDriver | undefined;
  draftState: PetChatDraftStateStore;
  readiness: Pick<ReturnType<typeof createPetChatReadiness>, 'get' | 'prepareSubmission' | 'settingsKey'>;
  persistence: Pick<PetChatPersistenceController, 'retryFailedWrites' | 'ensureSessionPersisted' | 'flush' | 'appendUserMessage' | 'persistSessionModel'>;
  failedPersistenceSessions: Set<string | undefined>;
  draftKey: (id: string) => string;
  currentDraft: () => PetChatDraftState;
  getSessionById: (id: string) => PetChatSession | undefined;
  getCompanionTarget: () => CompanionTarget | undefined;
  getCurrentAiSettings: () => AiSettingsConfiguration | undefined;
  getSessionModelSelection: (session: PetChatSession) => AiModelSelection | null | undefined;
  latestHostedTurn: (id: string) => HostedTurn | undefined;
  ensureCurrentSuiteSession: (session: PetChatSession) => PetChatSession;
  captureChatOperationIdentity: (id?: string) => ChatOperationIdentity;
  isCurrentChatOperation: (identity: ChatOperationIdentity) => boolean;
  isDisposed: () => boolean;
  requiresSubmissionRefresh: boolean;
  canSubmitDraft: (text: string) => boolean;
  hasBlockingAttachmentCapabilityWarning: () => boolean;
  captureResponderContext: (session: PetChatSession, query: string) => PetChatResponderTurnContext | undefined;
  createMessageId: () => string;
  clearSessionDraft: (id: string) => void;
  setHistoryNotice: (notice: string | undefined) => void;
  beginHistoryMutation: (owner: object) => void;
  finishHistoryMutation: (owner: object) => boolean;
  refreshCompanionTarget: () => Promise<void>;
  persistHostedFallbackTitle: (session: PetChatSession, message: PetChatMessage) => void;
  maybeApplyFirstUserMessageFallbackTitle: (session: PetChatSession, message: PetChatMessage) => void;
  startLocalReply: (session: PetChatSession, id: string, context: PetChatResponderTurnContext | undefined) => void;
  scrollMessagesToLatest: () => void;
  openCompanion: () => Promise<void>;
  render: (options?: { preserveMessageScroll: boolean }) => void;
}

export function createPetChatSubmission({
  root, hostedChat, usesHostedChat, hasConversationStore, attachmentStorage, draftState, readiness, persistence,
  failedPersistenceSessions, draftKey, currentDraft, getSessionById, getCompanionTarget, getCurrentAiSettings,
  getSessionModelSelection, latestHostedTurn, ensureCurrentSuiteSession, captureChatOperationIdentity, isCurrentChatOperation,
  isDisposed, requiresSubmissionRefresh, canSubmitDraft, hasBlockingAttachmentCapabilityWarning, captureResponderContext,
  createMessageId, clearSessionDraft, setHistoryNotice, beginHistoryMutation, finishHistoryMutation, refreshCompanionTarget,
  persistHostedFallbackTitle, maybeApplyFirstUserMessageFallbackTitle, startLocalReply, scrollMessagesToLatest, openCompanion, render,
}: PetChatSubmissionOptions) {
  let submissionOperationOwner: object | undefined;
  let isSavingAttachments = false;

  function finishSubmissionOperation(owner: object): void {
    if (submissionOperationOwner !== owner) return;
    submissionOperationOwner = undefined;
    isSavingAttachments = false;
    finishHistoryMutation(owner);
  }

  async function submitHostedChat(
    session: PetChatSession,
    message: PetChatMessage,
    context: PetChatResponderTurnContext | undefined,
    mutation: { retryAttemptId?: string; editsMessageId?: string; firstModelSelection?: AiModelSelection } = {},
    resolvedTarget?: CompanionTarget,
  ): Promise<void> {
    if (!hostedChat || !session.suiteId || context?.suiteId !== session.suiteId || !context.prepareHosted) {
      throw new Error('hosted-chat-context-unavailable');
    }
    const attachments = message.attachments?.map(({ id, kind, mediaType, displayName, sizeBytes, width, height, storageRef }) =>
      ({ id, kind, mediaType, displayName, sizeBytes, width, height, storageRef }));
    const operation = captureChatOperationIdentity(session.id);
    const submittedSettings = readiness.settingsKey();
    const selection = getSessionModelSelection(session);
    let mainTarget = resolvedTarget;
    if (session.companionDay) {
      const target = getCompanionTarget();
      if (!selection || !target) throw new Error('companion-target-changed');
      if (!mainTarget) {
        mainTarget = await resolveCompanionForSend(hostedChat, target, selection);
        if (mainTarget.conversationId !== session.id) throw new Error('companion-target-changed');
      }
    }
    const conversationId = mainTarget?.conversationId ?? session.id;
    const submissionId = mutation.retryAttemptId ? createMessageId() : message.id;
    const previousTurn = mutation.retryAttemptId || mutation.editsMessageId
      ? undefined
      : latestHostedTurn(conversationId);
    const continuationContext = createVisibleInterruptedTurnContext(previousTurn);
    const request = await context.prepareHosted({
      conversationId,
      messageId: submissionId,
      messages: [createAiMessage(message, true, context.attachmentProjection)],
    }, message.text, continuationContext);
    if (!mainTarget) {
      await persistence.ensureSessionPersisted(session);
      await persistence.flush(session.id);
    }
    if (!isCurrentChatOperation(operation) || submittedSettings !== readiness.settingsKey()
      || (mainTarget && (mainTarget.modelVersion !== getCompanionTarget()?.modelVersion || readiness.get().status !== 'ready'))) {
      throw new Error('hosted-chat-submission-superseded');
    }
    const result = await hostedChat.submit({
      ...(mainTarget && selection ? companionSubmission(mainTarget, selection) : { suiteId: session.suiteId, conversationId }),
      submissionId,
      message: mutation.retryAttemptId ? undefined : message.text,
      ...mutation,
      attachmentRecords: mutation.retryAttemptId ? undefined : attachments,
    }, request);
    if (result.status === 'busy') throw new Error('hosted-conversation-busy');
  }

  async function submitMessage(input: HTMLTextAreaElement): Promise<void> {
    const text = input.value.trim();
    if (!canSubmitDraft(input.value)) {
      if (hasBlockingAttachmentCapabilityWarning()) {
			draftState.setNotice(draftKey(captureChatOperationIdentity().sessionId), IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE);
        render();
      }
      return;
    }
    const initialIdentity = captureChatOperationIdentity();
    const submittedSessionId = initialIdentity.sessionId;
    const submittedSession = getSessionById(submittedSessionId);
    if (!submittedSession) return;
    const submittedDraft = input.value;
    const submittedAttachments = currentDraft().attachments;
    const submittedNotice = currentDraft().notice;
    const displayedSettings = readiness.settingsKey();
    if (requiresSubmissionRefresh) {
      const prepared = await readiness.prepareSubmission();
      if (!isCurrentChatOperation(initialIdentity)) return;
      if (!prepared || displayedSettings !== readiness.settingsKey()) { render(); return; }
    } else if (readiness.get().status !== 'ready') { render(); return; }
	if (!isCurrentChatOperation(initialIdentity)
		|| currentDraft().text !== submittedDraft
		|| currentDraft().attachments !== submittedAttachments) {
		render();
		return;
	}
    // The preflight may render the composer again. Preserve the submitted draft.
    const messageText = text || '请看看这张图片。';

    const submittedSettings = readiness.settingsKey();
    const resolvedSettings = getCurrentAiSettings();
    const actualSelection = resolvedSettings ? { configurationId: resolvedSettings.id, modelId: resolvedSettings.modelId } : undefined;
    const session = ensureCurrentSuiteSession(submittedSession);
	if (!getSessionById(session.id) || captureChatOperationIdentity().sessionId !== session.id) return;
	const operationIdentity = captureChatOperationIdentity(session.id);
	if (!isCurrentChatOperation(operationIdentity)) return;
	if (session.id !== submittedSessionId) {
		draftState.setText(draftKey(session.id), submittedDraft);
		draftState.setAttachments(draftKey(session.id), submittedAttachments);
		draftState.setNotice(draftKey(session.id), submittedNotice);
		draftState.setModelSelection(draftKey(session.id), actualSelection);
	}
	const operationOwner = {};
	submissionOperationOwner = operationOwner;
	const sessionDraft = draftState.read(draftKey(session.id));
	draftState.setText(draftKey(session.id), input.value);
	const sessionAttachments = sessionDraft.attachments;
    const hosted = usesHostedChat;
    if (hosted || hasConversationStore) {
      beginHistoryMutation(operationOwner);
      setHistoryNotice(undefined);
      render({ preserveMessageScroll: true });
      try {
        const recoveredSessionIds = await persistence.retryFailedWrites(session.id);
        for (const sessionId of recoveredSessionIds) failedPersistenceSessions.delete(sessionId);
      } catch {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) {
          setHistoryNotice('消息尚未保存，请重试。草稿已保留。');
          render({ preserveMessageScroll: true });
        }
        return;
      }
      if (!isCurrentChatOperation(operationIdentity)
        || currentDraft().text !== submittedDraft
        || currentDraft().attachments !== sessionAttachments
        || submittedSettings !== readiness.settingsKey()) {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
        return;
      }
    }
    let mainTarget: CompanionTarget | undefined;
    if (session.companionDay) {
      try {
        const target = getCompanionTarget();
        if (!hostedChat || !target || !actualSelection) throw new Error('companion-target-changed');
        mainTarget = await resolveCompanionForSend(hostedChat, target, actualSelection);
        if (mainTarget.activeTarget) throw new Error('hosted-conversation-busy');
      } catch {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) {
          setHistoryNotice('陪伴记录、模型或忙碌状态已变化，草稿已保留。请确认后再发送。');
          await refreshCompanionTarget();
          if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
        }
        return;
      }
      if (!isCurrentChatOperation(operationIdentity) || currentDraft().text !== submittedDraft
        || currentDraft().attachments !== sessionAttachments || submittedSettings !== readiness.settingsKey()) {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
        return;
      }
    }
    const message: PetChatMessage = {
      id: createMessageId(),
      role: 'user',
      text: messageText,
      includeInAiHistory: true,
      createdAt: Date.now(),
      parentId: getCurrentMessageId(session),
    };
	if (sessionAttachments.length > 0) {
      try {
        isSavingAttachments = true;
        render();
        message.attachments = await createMessageAttachmentsFromDrafts({
			drafts: sessionAttachments,
			sessionId: mainTarget?.conversationId ?? session.id,
			messageId: message.id,
			createdAt: message.createdAt,
			attachmentStorage,
		});
		if (!isCurrentChatOperation(operationIdentity)
			|| draftState.read(draftKey(session.id)).attachments !== sessionAttachments) {
			finishSubmissionOperation(operationOwner);
			return;
		}
      } catch {
		if (!isCurrentChatOperation(operationIdentity)) {
			finishSubmissionOperation(operationOwner);
			return;
		}
		finishSubmissionOperation(operationOwner);
		draftState.setNotice(draftKey(session.id), IMAGE_ATTACHMENT_SAVE_FAILED_MESSAGE);
        render();
        return;
      }
    }
	if (!isCurrentChatOperation(operationIdentity)
		|| draftState.read(draftKey(session.id)).text !== submittedDraft
		|| draftState.read(draftKey(session.id)).attachments !== sessionAttachments
		|| readiness.get().status !== 'ready'
		|| submittedSettings !== readiness.settingsKey()) {
	      finishSubmissionOperation(operationOwner);
      if (isCurrentChatOperation(operationIdentity)) render({ preserveMessageScroll: true });
      return;
    }
    const turnContext = captureResponderContext(session, message.text);
    if (hosted) {
      try {
        if (mainTarget && actualSelection && hostedChat) {
          try {
            await submitHostedChat(session, message, turnContext, {}, mainTarget);
          } catch (error) {
            // Only this explicit rejection proves that the host did not accept the
            // turn. An unbound main chat whose candidate the host has replaced
            // (never one with records) is readdressed once under the same identity.
            if (!String(error).includes('companion-target-changed') || !isCurrentChatOperation(operationIdentity)) throw error;
            const next = await resolveCompanionForSend(hostedChat, mainTarget, actualSelection);
            if (next.exists || next.activeTarget || !isCurrentChatOperation(operationIdentity)) throw error;
            message.attachments = await createMessageAttachmentsFromDrafts({
              drafts: sessionAttachments, sessionId: next.conversationId, messageId: message.id,
              createdAt: message.createdAt, attachmentStorage,
            });
            if (!isCurrentChatOperation(operationIdentity) || currentDraft().text !== submittedDraft
              || currentDraft().attachments !== sessionAttachments || submittedSettings !== readiness.settingsKey()) throw error;
            await submitHostedChat(session, message, captureResponderContext(session, message.text), {}, next);
          }
        } else {
          await submitHostedChat(session, message, turnContext, {
            ...(!session.modelSelection && actualSelection ? { firstModelSelection: actualSelection } : {}),
          });
          persistHostedFallbackTitle(session, message);
        }
      } catch (error) {
        finishSubmissionOperation(operationOwner);
        if (isCurrentChatOperation(operationIdentity)) {
          if (mainTarget) void refreshCompanionTarget();
          setHistoryNotice(error instanceof Error && error.message === RECEIPT_PENDING ? RECEIPT_PENDING : '消息尚未受理，草稿已保留。请检查当前轮次或重试。');
          render({ preserveMessageScroll: true });
        }
        return;
      }
    }
    if (hasConversationStore && !hosted) {
      try {
        await persistence.appendUserMessage(session, message);
      } catch {
	        finishSubmissionOperation(operationOwner);
	        if (isCurrentChatOperation(operationIdentity)) {
	          setHistoryNotice('消息尚未保存，请重试。若其他窗口更新了对话，请重新加载后发送；草稿已保留。');
	          render();
	        }
        return;
      }
    }
    if (!hosted) {
      session.messages.push(message);
      markSessionMessageAppended(session);
      maybeApplyFirstUserMessageFallbackTitle(session, message);
    }
    if (!mainTarget && !session.modelSelection && actualSelection) {
      session.modelSelection = { ...actualSelection };
      if (!hosted) persistence.persistSessionModel(session);
    }
	finishSubmissionOperation(operationOwner);
	if (isDisposed()) return;
	const currentSessionDraft = draftState.read(draftKey(session.id));
	if (currentSessionDraft.text === submittedDraft
		&& currentSessionDraft.attachments.length === sessionAttachments.length
		&& currentSessionDraft.attachments.every((attachment, index) => attachment === sessionAttachments[index])) {
		clearSessionDraft(session.id);
		if (isCurrentChatOperation(operationIdentity)) {
			const activeComposer = root.querySelector<HTMLTextAreaElement>('[data-chat-input]');
			if (activeComposer) activeComposer.value = '';
		}
	}
	if (!isCurrentChatOperation(operationIdentity)) return;
    if (hosted) {
      if (mainTarget) {
        await openCompanion();
        return;
      }
      render();
      scrollMessagesToLatest();
      return;
    }
	root.querySelector<HTMLButtonElement>('[data-chat-send]')?.setAttribute('disabled', '');
	startLocalReply(session, message.id, turnContext);
  }

  return {
    submit: submitMessage,
    submitHosted: submitHostedChat,
    isSubmitting: () => Boolean(submissionOperationOwner),
    isSavingAttachments: () => isSavingAttachments,
    invalidate() {
      submissionOperationOwner = undefined;
      isSavingAttachments = false;
    },
  };
}
