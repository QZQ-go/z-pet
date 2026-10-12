import type { PetChatMessage, PetChatSession } from './pet-chat-session-state';

export function isRecoverableChatMessage(message: Pick<PetChatMessage, 'role' | 'metadata' | 'errorKind'>): boolean {
  return message.role === 'pet' && (Boolean(message.errorKind)
    || ['failed', 'cancelled', 'interrupted'].includes(message.metadata?.status ?? ''));
}

export function getChatRecoveryTarget(session: PetChatSession, messageId: string): {
  userMessage: PetChatMessage;
  followingMessageId?: string;
  followingCount: number;
} | undefined {
  const index = session.messages.findIndex(message => message.id === messageId);
  if (index < 0 || !isRecoverableChatMessage(session.messages[index])) return;
  let userIndex = index - 1;
  while (userIndex >= 0 && session.messages[userIndex].role !== 'user') userIndex -= 1;
  if (userIndex < 0) return;
  const nextUser = session.messages.findIndex((message, cursor) => cursor > userIndex && message.role === 'user');
  const end = nextUser < 0 ? session.messages.length : nextUser;
  // An earlier failed attempt remains readable after this user turn succeeds.
  if (session.messages.slice(userIndex + 1, end).some(message =>
    message.metadata?.status === 'completed' || (message.includeInAiHistory && !message.metadata?.status && !message.errorKind))) return;
  return {
    userMessage: session.messages[userIndex],
    followingMessageId: nextUser < 0 ? undefined : session.messages[nextUser].id,
    followingCount: nextUser < 0 ? 0 : session.messages.length - nextUser,
  };
}
