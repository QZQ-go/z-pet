import type { AiGatewayService, AiGatewayServiceTextChatInput } from './ai-gateway-service';
import type { CompanionAgentAdapter } from './companion-agent-bridge';

export type CompanionGatewayRoute = Omit<
  AiGatewayServiceTextChatInput,
  'conversationId' | 'messageId' | 'suiteId' | 'messages' | 'traceId' | 'appendTrace'
>;

export function createCompanionGatewayAdapter(
  service: AiGatewayService,
  route: CompanionGatewayRoute,
): CompanionAgentAdapter {
  return {
    backendId: 'z-pet-gateway',
    async *streamTurn({ turn, messages, traceId, appendTrace }) {
      for await (const event of service.streamTextChat({
        ...route,
        conversationId: turn.conversationId,
        messageId: turn.messageId,
        suiteId: turn.suiteId,
        messages,
        traceId,
        appendTrace,
      })) {
        yield { turnId: turn.turnId, event };
      }
    },
  };
}
