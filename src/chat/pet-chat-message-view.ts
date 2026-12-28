import { createMessageCopyFeedback } from './pet-chat-message-actions';
import type { createPetChatMessageOperations } from './pet-chat-message-operations';
import {
	renderMessage, renderPetChatMessageContent, type ResolvedPetChatCompanionIdentity,
} from './pet-chat-message-rendering';
import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';

export function createPetChatMessageView({
	root, isActiveSession, getCompanionIdentity, getActiveSession, getMessageOperations, render, scrollMessagesToLatest,
}: {
	root: HTMLElement;
	isActiveSession: (sessionId: string) => boolean;
	getCompanionIdentity: () => ResolvedPetChatCompanionIdentity;
	getActiveSession: () => PetChatSession;
	getMessageOperations: () => ReturnType<typeof createPetChatMessageOperations>;
	render: (options?: { preserveMessageScroll?: boolean }) => void;
	scrollMessagesToLatest: () => void;
}) {
	const messageCopyFeedback = createMessageCopyFeedback();
	let pendingStreamingMessage: { session: PetChatSession; message: PetChatMessage } | undefined;
	let streamingRenderTimer: unknown;

	function findRenderedMessage(messageId: string): HTMLElement | undefined {
		return [...root.querySelectorAll<HTMLElement>('[data-chat-message-id]')]
			.find((element) => element.dataset.chatMessageId === messageId);
	}

	function renderStreamingMessageNow(session: PetChatSession, message: PetChatMessage): void {
		if (!isActiveSession(session.id)) return;
		const messages = root.querySelector<HTMLElement>('[data-chat-messages]');
		if (!messages || messages.dataset.conversationId !== session.id) {
			render();
			return;
		}
		const shouldFollow = messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 48;
		const renderedMessage = findRenderedMessage(message.id);
		if (renderedMessage) {
			const content = renderedMessage.querySelector<HTMLElement>('.pet-chat-message__content');
			if (!content) {
				render();
				return;
			}
			content.innerHTML = renderPetChatMessageContent(message.text, { renderLocalFileLinks: message.role === 'pet' && message.metadata?.status !== 'streaming' });
			bindCodeCopyActions(content);
		} else {
			const template = root.ownerDocument.createElement('template');
			template.innerHTML = renderMessage(message, getCompanionIdentity(), { busy: true });
			const nextMessage = template.content.firstElementChild as HTMLElement | null;
			if (!nextMessage) return;
			const typing = messages.querySelector('[data-chat-typing]');
			if (typing) typing.replaceWith(nextMessage);
			else messages.append(nextMessage);
			bindMessageActions(nextMessage);
		}
		if (shouldFollow) scrollMessagesToLatest();
	}

	function cancelScheduledStreamingRender(sessionId?: string): void {
		if (sessionId && pendingStreamingMessage?.session.id !== sessionId) return;
		if (streamingRenderTimer !== undefined) {
			const view = root.ownerDocument.defaultView;
			if (view) view.clearTimeout(streamingRenderTimer as number);
			else globalThis.clearTimeout(streamingRenderTimer as ReturnType<typeof setTimeout>);
			streamingRenderTimer = undefined;
		}
		pendingStreamingMessage = undefined;
	}

	function scheduleStreamingMessageRender(session: PetChatSession, message: PetChatMessage): void {
		pendingStreamingMessage = { session, message };
		if (!findRenderedMessage(message.id)) {
			pendingStreamingMessage = undefined;
			renderStreamingMessageNow(session, message);
			return;
		}
		if (streamingRenderTimer !== undefined) return;
		const view = root.ownerDocument.defaultView;
		const renderLatest = () => {
			streamingRenderTimer = undefined;
			const pending = pendingStreamingMessage;
			pendingStreamingMessage = undefined;
			if (pending) renderStreamingMessageNow(pending.session, pending.message);
		};
		streamingRenderTimer = view ? view.setTimeout(renderLatest, 32) : globalThis.setTimeout(renderLatest, 32);
	}

  function bindCodeCopyActions(scope: ParentNode = root): void {
		scope.querySelectorAll<HTMLButtonElement>('[data-chat-copy-code]').forEach((button) => {
			button.addEventListener('click', () => {
				void messageCopyFeedback.copy(button, button.dataset.chatCopyText ?? '');
			});
		});
	}

  function bindMessageActions(scope: ParentNode = root): void {
    const messageOperations = getMessageOperations();
    if (scope === root) messageOperations.bindMessageEditor();
    scope.querySelectorAll<HTMLButtonElement>('[data-chat-copy-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const session = getActiveSession();
        const message = session.messages.find((candidate) => candidate.id === button.dataset.chatMessageId);
        if (message) {
          void messageCopyFeedback.copy(button, message.text);
        }
      });
    });

    bindCodeCopyActions(scope);

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-edit-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          messageOperations.startEditingMessage(messageId);
        }
      });
    });

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-regenerate-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          messageOperations.regenerateFromMessage(messageId);
        }
      });
    });

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message]').forEach((button) => {
      button.addEventListener('click', () => {
        const messageId = button.dataset.chatMessageId;
        if (messageId) {
          messageOperations.retryFromMessage(messageId);
        }
      });
    });

		scope.querySelectorAll<HTMLButtonElement>('[data-chat-fork-message]').forEach((button) => {
      button.addEventListener('click', () => { if (button.dataset.chatMessageId) void messageOperations.forkFromMessage(button.dataset.chatMessageId); });
    });
		scope.querySelector<HTMLButtonElement>('[data-chat-regenerate-confirm]')?.addEventListener('click', () => {
      messageOperations.confirmRegeneration();
    });
		scope.querySelector<HTMLButtonElement>('[data-chat-regenerate-cancel]')?.addEventListener('click', () => {
      const id = messageOperations.clearRegeneration();
      render({ preserveMessageScroll: true });
      Array.from(root.querySelectorAll<HTMLButtonElement>('[data-chat-regenerate-message], [data-chat-retry-message]'))
        .find((button) => button.dataset.chatMessageId === id)?.focus({ preventScroll: true });
    });
  }

	function syncActionControls(isDisabled: (messageId: string | undefined, retry: boolean) => boolean): void {
		root.querySelectorAll<HTMLButtonElement>('[data-chat-retry-message], [data-chat-regenerate-message]').forEach((button) => {
			button.disabled = isDisabled(button.dataset.chatMessageId, button.hasAttribute('data-chat-retry-message'));
		});
	}

	return {
		findRenderedMessage,
		scheduleStreamingMessageRender,
		cancelScheduledStreamingRender,
		bindMessageActions,
		syncActionControls,
		dispose(): void {
			cancelScheduledStreamingRender();
			messageCopyFeedback.dispose();
		},
	};
}
