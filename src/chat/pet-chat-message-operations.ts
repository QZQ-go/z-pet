import { isHostedTurnActive, RECEIPT_PENDING, type HostedChatClient, type HostedTurn } from './hosted-chat';
import type { ChatOperationIdentity } from './pet-chat-history-navigation';
import { canForkChatReply, type PetChatMessageEditingState } from './pet-chat-message-rendering';
import type { PetChatPersistenceController } from './pet-chat-persistence-controller';
import type { createPetChatReadiness } from './pet-chat-readiness';
import { getChatRecoveryTarget, isRecoverableChatMessage } from './pet-chat-recovery';
import type { PetChatResponderTurnContext } from './pet-chat-reply-controller';
import { getEditableUserMessage } from './pet-chat-session-actions';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';
import type { createPetChatSubmission } from './pet-chat-submission';

const HOSTED_FORK_REQUEST_KEY = 'zpet.hosted-chat.fork-request';
const IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE = '当前模型还不能看图，图片会保留在草稿里；换成支持视觉的模型或配置图像理解模型后再发送。';

interface PetChatMessageOperationsOptions {
  root: HTMLElement;
  hostedChat: HostedChatClient | undefined;
  usesHostedChat: boolean;
  readiness: Pick<ReturnType<typeof createPetChatReadiness>, 'get' | 'isCheckingSubmission' | 'prepareSubmission' | 'settingsKey'>;
  persistence: Pick<PetChatPersistenceController, 'replaceTail' | 'flush' | 'forkSession' | 'persistActiveSession'>;
  getActiveSession: () => PetChatSession;
  getActiveSessionId: () => string;
  isDisposed: () => boolean;
  isSessionThinking: () => boolean;
  isHistoryMutationPending: () => boolean;
  isConnectionPending: () => boolean;
  hasConnectionFailure: () => boolean;
  isSessionUsableForCurrentSuite: (session: PetChatSession) => boolean;
  isLegacyConversation: (session: PetChatSession) => boolean;
  captureChatOperationIdentity: (id: string) => ChatOperationIdentity;
  isCurrentChatOperation: (identity: ChatOperationIdentity) => boolean;
  captureResponderContext: (session: PetChatSession, text: string) => PetChatResponderTurnContext | undefined;
  allowsImages: () => boolean;
  getLatestHostedTurn: (id: string) => HostedTurn | undefined;
  canForkHosted: (id: string, attempt: string) => boolean;
  getActiveCompanionTurn: () => HostedTurn | undefined;
  getLiveHostedTurn: (id: string) => HostedTurn | undefined;
  beginHistoryMutation: (owner: object) => void;
  ownsHistoryMutation: (owner: object) => boolean;
  finishHistoryMutationOperation: (owner: object) => boolean;
  setHistoryNotice: (notice: string | undefined) => void;
  submitHosted: ReturnType<typeof createPetChatSubmission>['submitHosted'];
  resolveSessionAttachmentSources: (session: PetChatSession) => Promise<PetChatSession>;
  replaceSession: (session: PetChatSession) => void;
  startLocalReply: (session: PetChatSession, id: string | undefined, context: PetChatResponderTurnContext | undefined) => void;
  loadConversationSession: (id: string) => Promise<PetChatSession | undefined>;
  switchActiveSession: (id: string) => void;
  clearSessionDraft: (id: string) => void;
  resetRuntimeStatus: () => void;
  hasWork: (id: string) => boolean;
  createMessageId: () => string;
  createAttachmentId: () => string;
  maybeApplyFirstUserMessageFallbackTitle: (session: PetChatSession, message: PetChatMessage) => void;
  stopLocalReply: (id: string) => void;
  render: (options?: { preserveMessageScroll: boolean }) => void;
}

export function createPetChatMessageOperations({
  root, hostedChat, usesHostedChat, readiness, persistence, getActiveSession, getActiveSessionId, isDisposed, isSessionThinking,
  isHistoryMutationPending, isConnectionPending, hasConnectionFailure, isSessionUsableForCurrentSuite, isLegacyConversation,
  captureChatOperationIdentity, isCurrentChatOperation, captureResponderContext, allowsImages, getLatestHostedTurn,
  canForkHosted, getActiveCompanionTurn, getLiveHostedTurn, beginHistoryMutation, ownsHistoryMutation, finishHistoryMutationOperation,
  setHistoryNotice, submitHosted, resolveSessionAttachmentSources, replaceSession, startLocalReply, loadConversationSession,
  switchActiveSession, clearSessionDraft, resetRuntimeStatus, hasWork, createMessageId, createAttachmentId,
  maybeApplyFirstUserMessageFallbackTitle, stopLocalReply, render,
}: PetChatMessageOperationsOptions) {
  let pendingRegeneration: string | undefined;
  let messageEditing: PetChatMessageEditingState | undefined;

  function stopCurrentReply(): void {
    const sessionId = getActiveSession().companionDay ? getActiveCompanionTurn()?.target.conversationId ?? getActiveSessionId() : getActiveSessionId();
    const turn = getLiveHostedTurn(sessionId);
    if (hostedChat && isHostedTurnActive(turn)) {
      void hostedChat.stop(turn.target).catch(() => {
        if (isDisposed() || (sessionId !== getActiveSessionId() && !getActiveSession().companionDay)) return;
        setHistoryNotice('尚未确认停止本轮，请重试。');
        render({ preserveMessageScroll: true });
      });
      return;
    }
    stopLocalReply(sessionId);
  }

  async function retryFromMessage(messageId: string, confirmed = false): Promise<void> {
    if (messageEditing || isHistoryMutationPending() || isSessionThinking() || readiness.isCheckingSubmission() || isConnectionPending() || hasConnectionFailure()) return;
    const session = getActiveSession();
    const operationIdentity = captureChatOperationIdentity(session.id);
    const index = session.messages.findIndex((message) => message.id === messageId && message.role === 'pet');
    if (index < 0 || !isSessionUsableForCurrentSuite(session)) return;
    const recovery = getChatRecoveryTarget(session, messageId);
    const hosted = usesHostedChat;
    const hostedAttempt = getLatestHostedTurn(session.id);
    if (hosted && hostedAttempt?.target.attemptId !== messageId) return;
    if (!hosted && isRecoverableChatMessage(session.messages[index]) && !recovery) return;
    if (!hosted && (recovery ? recovery.followingCount > 0 : index < session.messages.length - 1) && !confirmed) {
      pendingRegeneration = messageId;
      render({ preserveMessageScroll: true });
      root.querySelector<HTMLButtonElement>('[data-chat-regenerate-confirm]')?.focus({ preventScroll: true });
      return;
    }
    const submittedSettings = readiness.settingsKey();
    if (!await readiness.prepareSubmission() || !isCurrentChatOperation(operationIdentity)
      || getActiveSessionId() !== session.id || getActiveSession() !== session || isHistoryMutationPending() || isSessionThinking() || submittedSettings !== readiness.settingsKey()) return;
    if ((recovery?.userMessage ?? session.messages[index - 1])?.attachments?.length && !allowsImages()) {
      setHistoryNotice('当前模型还不能看图，原对话已保留；请换成支持视觉的模型或配置图像理解模型后重试。');
      render({ preserveMessageScroll: true });
      return;
    }
    const userMessage = hosted
      ? session.messages.find((message) => message.id === hostedAttempt?.messageId)
      : (recovery?.userMessage ?? session.messages[index - 1]);
    const turnContext = captureResponderContext(session, userMessage?.text ?? '');
    const operationOwner = {};
    beginHistoryMutation(operationOwner);
    setHistoryNotice(undefined);
    render({ preserveMessageScroll: true });
    let retryFailed = false;
    try {
      if (hosted) {
        if (!userMessage) return;
        await submitHosted(session, userMessage, turnContext, { retryAttemptId: messageId });
        if (isCurrentChatOperation(operationIdentity)) pendingRegeneration = undefined;
        return;
      }
      let next = session;
      if (!recovery || recovery.followingMessageId) {
        const replaced = await persistence.replaceTail(session, recovery?.followingMessageId ?? messageId);
        if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
        next = await resolveSessionAttachmentSources(replaced);
        if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
        replaceSession(next);
      } else {
        await persistence.flush(session.id);
        if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
      }
      pendingRegeneration = undefined;
      if (isCurrentChatOperation(operationIdentity) && getActiveSessionId() === session.id) startLocalReply(next, recovery?.userMessage.id, turnContext);
    } catch (error) {
      if (isCurrentChatOperation(operationIdentity) && ownsHistoryMutation(operationOwner)) {
        retryFailed = true;
        setHistoryNotice(error instanceof Error && error.message === RECEIPT_PENDING ? RECEIPT_PENDING : '暂时无法更新这段对话，原记录已保留。请重试；若其他窗口修改了对话，请重新加载。');
      }
    } finally {
      if (finishHistoryMutationOperation(operationOwner) && isCurrentChatOperation(operationIdentity)) {
        render({ preserveMessageScroll: retryFailed });
      }
    }
  }

  async function regenerateFromMessage(messageId: string): Promise<void> {
    await retryFromMessage(messageId);
  }

  async function forkFromMessage(messageId: string): Promise<void> {
    if (messageEditing || isHistoryMutationPending() || isSessionThinking() || readiness.isCheckingSubmission() || isConnectionPending()) return;
    const session = getActiveSession();
    const message = session.messages.find((candidate) => candidate.id === messageId);
    if (!message || !canForkChatReply(message)) return;
    const hosted = usesHostedChat;
    if (hosted && !canForkHosted(session.id, messageId)) return;
    const operationIdentity = captureChatOperationIdentity(session.id);
    const operationOwner = {};
    beginHistoryMutation(operationOwner);
    setHistoryNotice(undefined);
    render({ preserveMessageScroll: true });
    let switchedToBranch = false;
    try {
      let next: PetChatSession | undefined;
      let acknowledge: (() => void) | undefined;
      if (hosted) {
        if (!hostedChat || !session.suiteId) throw new Error('hosted-chat-context-unavailable');
        await persistence.flush(session.id);
        if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
        const storage = root.ownerDocument.defaultView?.localStorage;
        if (!storage) throw new Error('hosted-fork-storage-unavailable');
        const key = `${HOSTED_FORK_REQUEST_KEY}:${JSON.stringify([session.suiteId, session.id, messageId])}`;
        const requestId = storage.getItem(key) ?? crypto.randomUUID();
        storage.setItem(key, requestId);
        const forked = await hostedChat.fork({ suiteId: session.suiteId, sessionId: session.id, attemptId: messageId, requestId });
        if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
        next = await loadConversationSession(forked.id);
        acknowledge = () => {
          if (storage.getItem(key) === requestId) storage.removeItem(key);
        };
      } else {
        const forked = await persistence.forkSession(session, messageId);
        if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
        next = await resolveSessionAttachmentSources(forked);
      }
      if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
      if (!next) throw new Error('forked-session-unavailable');
      replaceSession(next);
      switchActiveSession(next.id);
      switchedToBranch = true;
      persistence.persistActiveSession(next.id);
      pendingRegeneration = undefined;
      clearSessionDraft(next.id);
      resetRuntimeStatus();
      setHistoryNotice('已创建独立分支，可以从这里继续。');
      if (acknowledge) void persistence.flush(next.id).then(acknowledge).catch(() => {});
    } catch {
      if (isCurrentChatOperation(operationIdentity) && ownsHistoryMutation(operationOwner)) {
        setHistoryNotice('创建分支失败，原对话和草稿已保留，请重试。');
      }
    } finally {
      const released = finishHistoryMutationOperation(operationOwner);
      if (!isDisposed() && (released || switchedToBranch)) {
        render({ preserveMessageScroll: !switchedToBranch });
        if (switchedToBranch) {
          root.querySelector<HTMLTextAreaElement>('[data-chat-input]')?.focus();
        }
      }
    }
  }

  function startEditingMessage(messageId: string): void {
    if (isSessionThinking() || messageEditing || readiness.isCheckingSubmission() || isHistoryMutationPending() || isConnectionPending()) return;
    if (isLegacyConversation(getActiveSession())) return;
    const message = getEditableUserMessage(getActiveSession(), messageId);
    if (!message) return;
    const messages = getActiveSession().messages;
    const index = messages.findIndex((candidate) => candidate.id === messageId);
    messageEditing = { messageId, text: message.text, submitting: false,
      followingCount: messages.length - index - 1,
      hasWork: messages.slice(index).some((candidate) => candidate.role === 'user' && hasWork(candidate.id)),
    };
    setHistoryNotice(undefined);
    render({ preserveMessageScroll: true });
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(input.value.length, input.value.length);
    input?.scrollIntoView?.({ block: 'nearest' });
  }

  function cancelMessageEditing(): void {
    if (!messageEditing || messageEditing.submitting) return;
    const messageId = messageEditing.messageId;
    messageEditing = undefined;
    render({ preserveMessageScroll: true });
    Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-edit-message]'))
      .find((button) => button.dataset.chatMessageId === messageId)?.focus({ preventScroll: true });
  }

  async function saveMessageEditing(): Promise<void> {
    const editing = messageEditing;
    if (!editing || editing.submitting || !editing.text.trim() || isSessionThinking() || isHistoryMutationPending() || isConnectionPending() || hasConnectionFailure()) return;
    const session = getActiveSession();
    const operationIdentity = captureChatOperationIdentity(session.id);
    const message = isLegacyConversation(session) ? undefined : getEditableUserMessage(session, editing.messageId);
    if (!message) return;
    editing.submitting = true;
    editing.notice = undefined;
    const submittedSettings = readiness.settingsKey();
    render();
    const ready = await readiness.prepareSubmission();
    if (messageEditing !== editing || !isCurrentChatOperation(operationIdentity) || getActiveSessionId() !== session.id || isDisposed()) return;
    if (!ready || submittedSettings !== readiness.settingsKey() || (message.attachments?.length && !allowsImages())) {
      editing.submitting = false;
      editing.notice = !ready ? readiness.get().message || '暂时无法发送，请重试' : submittedSettings !== readiness.settingsKey()
        ? '模型配置已变化，请重新保存' : IMAGE_ATTACHMENT_UNSUPPORTED_MESSAGE;
      render();
      root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.focus({ preventScroll: true });
      return;
    }
    const editedMessage: PetChatMessage = {
      id: createMessageId(), role: 'user', text: editing.text.trim(),
      includeInAiHistory: true, createdAt: Date.now(), parentId: message.parentId,
    };
    editedMessage.attachments = message.attachments?.map((attachment) => ({
      ...attachment, id: createAttachmentId(), messageId: editedMessage.id,
      createdAt: new Date(editedMessage.createdAt).toISOString(),
    }));
    const turnContext = captureResponderContext(session, editedMessage.text);
    const operationOwner = {};
    beginHistoryMutation(operationOwner);
    try {
      if (usesHostedChat) {
        await submitHosted(session, editedMessage, turnContext, { editsMessageId: message.id });
        if (isCurrentChatOperation(operationIdentity)) messageEditing = undefined;
        return;
      }
      const replaced = await persistence.replaceTail(session, message.id, editedMessage);
      if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
      const next = await resolveSessionAttachmentSources(replaced);
      if (!isCurrentChatOperation(operationIdentity) || !ownsHistoryMutation(operationOwner)) return;
      replaceSession(next);
      messageEditing = undefined;
      maybeApplyFirstUserMessageFallbackTitle(next, next.messages[next.messages.length - 1]!);
      if (isCurrentChatOperation(operationIdentity) && getActiveSessionId() === session.id) startLocalReply(next, undefined, turnContext);
    } catch (error) {
      if (isCurrentChatOperation(operationIdentity) && ownsHistoryMutation(operationOwner)) {
        editing.submitting = false;
        editing.notice = error instanceof Error && error.message === RECEIPT_PENDING ? RECEIPT_PENDING : '保存失败，原对话和编辑内容已保留。请重试；若对话已在其他窗口变更，请重新加载。';
      }
    } finally {
      if (finishHistoryMutationOperation(operationOwner) && isCurrentChatOperation(operationIdentity)) {
        render({ preserveMessageScroll: Boolean(messageEditing) });
        if (messageEditing) root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]')?.focus({ preventScroll: true });
      }
    }
  }

  function bindMessageEditor(): void {
    const form = root.querySelector<HTMLFormElement>('[data-chat-message-editor]');
    const input = root.querySelector<HTMLTextAreaElement>('[data-chat-edit-input]');
    if (!form || !input) return;
    const resize = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(240, Math.max(72, input.scrollHeight))}px`;
    };
    resize();
    let composing = false;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('input', () => {
      if (!messageEditing) return;
      messageEditing.text = input.value;
      const save = form.querySelector<HTMLButtonElement>('[data-chat-edit-save]');
      if (save) save.disabled = messageEditing.submitting || !input.value.trim();
      resize();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!composing) void saveMessageEditing();
    });
    form.addEventListener('keydown', (event) => {
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelMessageEditing();
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        void saveMessageEditing();
      }
    });
    form.querySelector('[data-chat-edit-cancel]')?.addEventListener('click', cancelMessageEditing);
    form.querySelector('[data-chat-edit-save]')?.addEventListener('click', () => {
      if (!composing) void saveMessageEditing();
    });
  }

  function renderRegenerationNotice(messageId: string): string {
    if (pendingRegeneration !== messageId) return '';
    const messages = getActiveSession().messages;
    const recovery = getChatRecoveryTarget(getActiveSession(), messageId);
    const count = messages.length - messages.findIndex((message) => message.id === messageId) - 1;
    const effect = recovery
      ? `重试会移除后续 ${recovery.followingCount} 条消息，保留本轮未完成回复。`
      : `重新生成会移除这条回复和之后的 ${count} 条消息。`;
    return `<div class="pet-chat-history-notice" role="region" aria-label="重新生成确认">${effect}已执行的操作不会撤销。<div class="pet-chat-history-notice__actions"><button class="pet-ui-pill-action" data-chat-regenerate-cancel type="button">取消</button><button class="pet-ui-pill-action" data-chat-regenerate-confirm type="button"${isHistoryMutationPending() ? ' disabled' : ''}>${recovery ? '重试' : '重新生成'}</button></div></div>`;
  }


  return {
    retryFromMessage,
    regenerateFromMessage,
    forkFromMessage,
    stopCurrentReply,
    startEditingMessage,
    bindMessageEditor,
    renderRegenerationNotice,
    confirmRegeneration() {
      if (pendingRegeneration) void retryFromMessage(pendingRegeneration, true);
    },
    clearRegeneration() {
      const previous = pendingRegeneration;
      pendingRegeneration = undefined;
      return previous;
    },
    get editing(): Readonly<PetChatMessageEditingState> | undefined { return messageEditing; },
    clearEditing() { messageEditing = undefined; },
    takeEditingTextIfMissing(session: PetChatSession): string | undefined {
      const editing = messageEditing;
      if (!editing || session.messages.some((message) => message.id === editing.messageId)) return undefined;
      messageEditing = undefined;
      return editing.text;
    },
  };
}
