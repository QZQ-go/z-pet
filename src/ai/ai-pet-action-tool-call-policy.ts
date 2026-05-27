import type { AiModelRoute } from "./ai-model-routing"

export const AI_PET_ACTION_TOOL_CALLS_ENABLED = false

export function isAiPetActionToolCallRuntimeEnabled(route: Pick<AiModelRoute, "toolCalls">): boolean {
  return route.toolCalls && AI_PET_ACTION_TOOL_CALLS_ENABLED
}
