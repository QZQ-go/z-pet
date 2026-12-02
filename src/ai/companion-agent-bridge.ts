import { getAiChatAbortReason, isAiChatAbortError, withAiChatCancellation } from './ai-chat-cancellation';
import type { AiChatEvent, PetActionIntent } from './ai-chat-events';
import { createChatCancelledEvent, createChatFailedEvent } from './ai-chat-events';
import type { AiChatStreamMessage, AiChatTraceAppender } from './ai-gateway';

export type CompanionAgentTurn = {
  turnId: string;
  conversationId: string;
  messageId: string;
  suiteId: string;
};

export type CompanionAgentRequest = {
  turn: CompanionAgentTurn;
  // Already projected from the selected branch, including persona and current image parts.
  signal?: AbortSignal;
  messages: readonly AiChatStreamMessage[];
  traceId?: string;
  appendTrace?: AiChatTraceAppender;
};

export type CompanionAgentEvent = {
  turnId: string;
  event: AiChatEvent;
};

// An in-process contract. External adapters must validate their wire input before emitting here.
export type CompanionAgentAdapter = {
  readonly backendId: string;
  streamTurn(request: CompanionAgentRequest): AsyncIterable<CompanionAgentEvent>;
};

export type CompanionAgentBridge = {
  streamTurn(request: CompanionAgentRequest): AsyncIterable<AiChatEvent>;
};

export function createCompanionAgentBridge(adapter: CompanionAgentAdapter): CompanionAgentBridge {
  return {
    async *streamTurn(request) {
      const turn = { ...request.turn };
      if (Object.values(turn).some((id) => !id.trim())) {
        throw new Error('Companion turn identifiers must not be empty');
      }

      let started = false;
      let terminated = false;
      try {
        for await (const envelope of withAiChatCancellation(adapter.streamTurn({ ...request, turn: { ...turn } }), request.signal)) {
          if (envelope.turnId !== turn.turnId) continue;
          const event = normalizeTurnEvent(envelope.event, turn);
          if (!event) continue;
          if (event.type === 'chat-started') {
            if (started) continue;
            started = true;
          }
          terminated = event.type === 'chat-completed' || event.type === 'chat-failed' || event.type === 'chat-cancelled';
          yield { ...event, turnId: turn.turnId };
          if (terminated) return;
        }
      } catch (error) {
        // A completed turn stays terminal even if adapter iterator cleanup throws.
        if (terminated) return;
        if (request.signal?.aborted || isAiChatAbortError(error)) {
          const reason = getAiChatAbortReason(error);
          yield createChatCancelledEvent({ ...turn, ...(reason ? { reason } : {}) });
          return;
        }
      }

      // Exhaustion without a terminal event is an interrupted reply, not successful completion.
      yield createChatFailedEvent({
        turnId: turn.turnId,
        conversationId: turn.conversationId,
        messageId: turn.messageId,
        error: 'unknown',
      });
    },
  };
}

function normalizeTurnEvent(event: AiChatEvent, turn: CompanionAgentTurn): AiChatEvent | undefined {
  if (event.conversationId !== turn.conversationId) return undefined;
  if ('messageId' in event && event.messageId !== undefined && event.messageId !== turn.messageId) {
    return undefined;
  }

  const conversationId = turn.conversationId;
  const messageId = turn.messageId;
  switch (event.type) {
    case 'chat-started':
      if (event.suiteId !== turn.suiteId) return undefined;
      return { type: event.type, conversationId, messageId, suiteId: turn.suiteId, providerId: event.providerId, modelId: event.modelId };
    case 'chat-text-delta':
      return event.delta.length ? { type: event.type, conversationId, messageId, delta: event.delta } : undefined;
    case 'chat-execution-started':
      return normalizeExecutionId(event.executionId) && event.category === 'work'
        ? { type: event.type, conversationId, messageId, executionId: normalizeExecutionId(event.executionId)!, category: 'work' }
        : undefined;
    case 'chat-execution-ended':
      return normalizeExecutionId(event.executionId)
        && event.category === 'work'
        && (event.outcome === 'succeeded' || event.outcome === 'failed' || event.outcome === 'cancelled')
        ? {
            type: event.type,
            conversationId,
            messageId,
            executionId: normalizeExecutionId(event.executionId)!,
            category: 'work',
            outcome: event.outcome,
          }
        : undefined;
    case 'chat-cancelled':
      return { type: event.type, conversationId, messageId, ...(event.reason ? { reason: event.reason } : {}) };
    case 'chat-completed':
      return { type: event.type, conversationId, messageId };
    case 'chat-failed': {
      const summary = event.diagnosticSummary;
      return createChatFailedEvent({
        conversationId,
        messageId,
        error: event.error,
        recoverable: event.recoverable,
        providerId: event.providerId,
        modelId: event.modelId,
        apiFormat: event.apiFormat,
        diagnosticSummary: summary ? {
          providerId: summary.providerId,
          modelId: summary.modelId,
          ...(summary.apiFormat !== undefined ? { apiFormat: summary.apiFormat } : {}),
          ...(summary.endpointKind !== undefined ? { endpointKind: summary.endpointKind } : {}),
          ...(summary.baseURLOrigin !== undefined ? { baseURLOrigin: summary.baseURLOrigin } : {}),
          ...(summary.credentialSource !== undefined ? { credentialSource: summary.credentialSource } : {}),
          ...(summary.statusCode !== undefined ? { statusCode: summary.statusCode } : {}),
          ...(summary.requestId !== undefined ? { requestId: summary.requestId } : {}),
          ...(summary.causeCode !== undefined ? { causeCode: summary.causeCode } : {}),
          errorKind: summary.errorKind,
          failureStage: summary.failureStage,
        } : undefined,
      });
    }
    case 'pet-emotion-suggested':
      return { type: event.type, conversationId, emotion: event.emotion, intensity: event.intensity, reason: event.reason };
    case 'pet-action-suggested':
      if (event.intent.schemaVersion !== 1 || event.intent.conversationId !== conversationId || event.intent.suiteId !== turn.suiteId) {
        return undefined;
      }
      return { type: event.type, conversationId, messageId, intent: normalizePetActionIntent(event.intent) };
  }
}

function normalizeExecutionId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 128 ? normalized : undefined;
}

function normalizePetActionIntent(intent: PetActionIntent): PetActionIntent {
  const normalized: PetActionIntent = {
    schemaVersion: 1,
    conversationId: intent.conversationId,
    suiteId: intent.suiteId,
    source: intent.source,
    reason: intent.reason,
  };
  if (intent.actionToken !== undefined) normalized.actionToken = intent.actionToken;
  if (intent.emotion !== undefined) normalized.emotion = intent.emotion;
  if (intent.intensity !== undefined) normalized.intensity = intent.intensity;
  if (intent.durationHintMs !== undefined) normalized.durationHintMs = intent.durationHintMs;
  if (intent.interruptPolicy !== undefined) normalized.interruptPolicy = intent.interruptPolicy;
  if (intent.fallbackEmotion !== undefined) normalized.fallbackEmotion = intent.fallbackEmotion;
  if (intent.confidence !== undefined) normalized.confidence = intent.confidence;
  return normalized;
}
